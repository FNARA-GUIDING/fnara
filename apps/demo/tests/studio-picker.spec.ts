import { readdir, readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { fakeApi, SESSION, studioBar, TOKEN } from './fake-studio.js';

/** Picking an element with the built studio on the demo site. */

const button = (page: Page, name: string) => studioBar(page).getByRole('button', { name, exact: true });
/** The words on the outline. */
const tag = (page: Page) => page.locator('#fnara-studio-root .tag');
const chosen = (page: Page) => studioBar(page).locator('.element');
const note = (page: Page) => studioBar(page).locator('.note');
const grade = (page: Page) => studioBar(page).locator('.grade');
const form = (page: Page) => page.locator('#project-form');
const newProject = (page: Page) => page.getByTestId('new-project');
const menu = (page: Page) => page.getByRole('menu', { name: 'More' });

async function open(page: Page, baseURL: string, path = '/home') {
  const api = await fakeApi(page, baseURL);
  await page.goto(`${path}#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('Welcome tour');
  return api;
}

const picking = async (page: Page) => {
  await button(page, 'Pick element').click();
  await expect(button(page, 'Choose')).toBeVisible();
};

/** Everything of a press that reaches the website. */
async function listen(page: Page) {
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'submit', 'focusin', 'touchstart', 'touchend', 'keydown', 'keyup'];
    // Not the studio's own elements: what happens in the bar stops there, and the page only hears of its focus.
    for (const type of types) document.addEventListener(type, (e) => (e.target as Element).id !== 'fnara-studio-root' && heard.push(type));
  });
  return () => page.evaluate(() => (window as unknown as { heard: string[] }).heard);
}

const insert = (page: Page, html: string) =>
  page.evaluate((markup) => {
    const box = document.createElement('div');
    box.innerHTML = markup;
    document.querySelector('main')!.append(...box.children);
  }, html);

test('pick mode outlines what is under the pointer, and a click chooses it without reaching the website', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await expect(button(page, 'Pick element')).toBeVisible();
  await picking(page);
  const heard = await listen(page);

  await newProject(page).hover();
  await expect(tag(page)).toHaveText('Button “New project”');
  const outline = await page.locator('#fnara-studio-root .outline').boundingBox();
  expect(outline).toEqual(await newProject(page).boundingBox());
  await newProject(page).click();
  await expect(chosen(page)).toHaveText('Chosen: Button “New project”');
  await expect(grade(page)).toHaveText(/^Stable: it has a test id of its own/);
  await expect(form(page)).toHaveCount(0);

  // A link, a check box and a form are no different.
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(chosen(page)).toHaveText('Chosen: Link “Projects”');
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
  expect(page.url()).toBe(`${baseURL}/home`);
  await insert(page, '<form id="f" action="/calendar"><label><input type="checkbox" /> Remember</label><input name="q" aria-label="Search" /><button>Send</button></form>');
  await page.getByRole('button', { name: 'Send' }).click();
  await page.getByRole('checkbox').click();
  await page.getByRole('textbox', { name: 'Search' }).click({ button: 'right' });
  await page.getByRole('textbox', { name: 'Search' }).dblclick();
  await expect(page.getByRole('checkbox')).not.toBeChecked();
  expect(page.url()).toBe(`${baseURL}/home`);
  expect(await heard()).toEqual([]);
  expect((await new AxeBuilder({ page }).include('#fnara-studio-root').analyze()).violations).toEqual([]);

  await button(page, 'Cancel').click();
  await expect(page.locator('#fnara-studio-root .outline')).toBeHidden();
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
});

test('a disabled button can be picked, and a tap picks on a touch screen', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, baseURL: baseURL!, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await open(page, baseURL!);
  await insert(page, '<button type="button" disabled>Not yet</button>');
  await button(page, 'Pick element').tap();
  const heard = await listen(page);

  await page.getByRole('button', { name: 'Not yet' }).tap({ force: true });
  await expect(chosen(page)).toHaveText('Chosen: Button “Not yet”');
  await newProject(page).tap();
  await expect(chosen(page)).toHaveText('Chosen: Button “New project”');
  await expect(form(page)).toHaveCount(0);
  expect(await heard()).toEqual([]);
  await context.close();
});

test('the parent and the way back, and a press on a part of a button means the button', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<section aria-label="Tools"><button type="button" data-testid="share"><svg width="20" height="20" aria-hidden="true"><path d="M0 0h20v20H0z"/></svg> <span>Share</span></button></section>');
  await picking(page);
  await page.locator('[data-testid=share] span').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Share”');

  await button(page, 'Up to the parent').click();
  await expect(chosen(page)).toHaveText('Chosen: Section “Tools”');
  await button(page, 'Pick again').click();
  await page.locator('[data-testid=share] span').hover();
  await button(page, 'Parent').click();
  await expect(tag(page)).toHaveText('Section “Tools”');
  await button(page, 'Child').click();
  await expect(tag(page)).toHaveText('Button “Share”');
  await button(page, 'Child').click();
  await expect(tag(page)).toHaveText(/^Text/);
});

test('saving sends the selectors and the grade, says so, and offers Pick again and End', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await picking(page);
  await newProject(page).click();
  await button(page, 'Save').click();

  await expect(note(page)).toContainText('Saved to the draft of the guide');
  const { body } = api.calls.at(-1)!;
  expect(body).toEqual({ session: SESSION, projectKey: 'pk_demo_local', element: expect.objectContaining({ grade: 'stable' }) });
  expect((body.element as { selectors: unknown[] }).selectors[0]).toEqual({ kind: 'testid', value: 'new-project' });
  await expect(button(page, 'Save')).toBeHidden();
  await expect(button(page, 'End session')).toBeVisible();
  // Saved: the page is an ordinary one again.
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
  await button(page, 'Pick again').click();
  await expect(button(page, 'Choose')).toBeVisible();
});

test('an answer about the pick leaves the session running', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await picking(page);
  await newProject(page).click();

  api.save = 400;
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('did not accept this element');
  api.save = 409;
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('removed or changed');
  await expect(studioBar(page)).toContainText('minutes left');

  // Fnara failed and the draft has no element: not saved, and the pick is kept.
  api.save = 503;
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Press Save to try again');
  await expect(chosen(page)).toHaveText('Chosen: Button “New project”');
  // The answer got lost on its way back: the draft has it, so it says saved.
  api.save = 'lost';
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
});

test('a session that ended before the save says so, and the page works again', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await picking(page);
  await newProject(page).click();
  api.ended = true;
  await button(page, 'Save').click();
  await expect(studioBar(page)).toContainText('This session has ended');
  await expect(button(page, 'Save')).toBeHidden();
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
});

test('a fragile element may be saved with a warning, one that cannot be found again may not', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<article><canvas class="plain" width="50" height="20"></canvas></article>');
  await picking(page);
  await page.locator('.plain').click();
  await expect(grade(page)).toHaveText(/^Fragile: .*You can save it\./);
  await expect(button(page, 'Save')).toBeVisible();

  // Two alike: nothing tells them apart, not even where they sit.
  await insert(page, '<aside><canvas class="twin" width="50" height="20"></canvas><canvas width="50" height="20"></canvas></aside>');
  await button(page, 'Pick again').click();
  await page.locator('.twin').click();
  await expect(grade(page)).toHaveText(/^Cannot be found again/);
  await expect(button(page, 'Save')).toBeHidden();
  await expect(button(page, 'Pick again')).toBeVisible();
  await expect(button(page, 'Up to the parent')).toBeVisible();
});

test('the elements of the studio and of the SDK are never picked or counted', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  // Like a guide of the SDK: in a shadow root of its own.
  await page.evaluate(() => {
    const host = document.createElement('div');
    host.id = 'fnara-overlay-root';
    host.style.cssText = 'position:fixed;top:200px;left:20px';
    host.attachShadow({ mode: 'open' }).innerHTML = '<button type="button">Guide</button>';
    document.body.append(host);
  });
  await insert(page, '<button type="button">Guide</button>');
  await picking(page);
  await page.locator('#fnara-overlay-root button').click();
  await expect(chosen(page)).not.toHaveText(/Chosen|Guide/);
  // The one of the website has the same words, and is found by them alone.
  await page.locator('main > button').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Guide”');
  await expect(grade(page)).toHaveText(/^Good/);
  await studioBar(page).locator('.what').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Guide”');
});

test('the whole of it works with the keyboard alone, and says each step to screen readers', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  const status = studioBar(page).getByRole('status');
  await insert(page, '<div style="height:2000px"></div><section aria-label="Far"><button type="button">First far</button><button type="button">Second far</button></section>');
  await newProject(page).focus();
  const heard = await listen(page);

  await page.keyboard.press('Alt+Shift+P');
  await expect(tag(page)).toHaveText('Button “New project”');
  await expect(status).toContainText('Escape cancels. Button “New project”');
  await page.keyboard.press('ArrowLeft');
  await expect(status).toHaveText(/^Header/);
  await page.keyboard.press('ArrowLeft');
  await expect(status).toHaveText('This element has no parent that can be picked.');
  await page.keyboard.press('ArrowDown');
  await expect(status).toHaveText(/^Main area/);
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowDown');
  await expect(status).toHaveText(/^Section “Far”/);
  // The page came along.
  await expect(page.getByRole('region', { name: 'Far' })).toBeInViewport();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowDown');
  await expect(status).toHaveText(/^Button “Second far”/);
  await page.keyboard.press('ArrowUp');
  await expect(status).toHaveText(/^Button “First far”/);
  await page.keyboard.press('Escape');
  await expect(status).toContainText('Use the page as usual');
  await expect(page.locator('#fnara-studio-root .outline')).toBeHidden();

  await newProject(page).focus();
  await page.keyboard.press('Alt+Shift+P');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Chosen: Button “New project” Stable:');
  await page.keyboard.press('Enter');
  await expect(status).toContainText('Saved to the draft');
  expect(api.calls.filter(({ path }) => path === 'element')).toHaveLength(1);
  // The keys that picked never reached the site.
  await expect(form(page)).toHaveCount(0);
  expect((await heard()).filter((type) => type === 'click')).toEqual([]);
});

test('every button of the bar is reached with Tab and pressed with Enter', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const press = async (name: string) => {
    for (let i = 0; i < 40 && !(await button(page, name).evaluate((b) => b === (b.getRootNode() as ShadowRoot).activeElement)); i++) {
      await page.keyboard.press('Tab');
    }
    await expect(button(page, name)).toBeFocused();
    await page.keyboard.press('Enter');
  };
  await press('Pick element');
  await expect(button(page, 'Choose')).toBeFocused();
  await press('Next');
  await press('Choose');
  // The focus goes on to what comes next.
  await expect(button(page, 'Save')).toBeFocused();
  await press('Cancel');
  await expect(button(page, 'Pick element')).toBeVisible();
});

test('a menu that opens on hover stays open and its items can be picked', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.getByRole('button', { name: 'More' }).hover();
  await expect(menu(page)).toBeVisible();
  await page.keyboard.press('Alt+Shift+P');
  await expect(tag(page)).toHaveText('Button “More”');
  // Away from the menu: for the page the pointer never left it.
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(tag(page)).toHaveText('Heading “Home”');
  await expect(menu(page)).toBeVisible();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(chosen(page)).toHaveText('Chosen: Menu item “Archive”');
  await button(page, 'Move bar up').click();
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
  await expect(menu(page)).toBeVisible();
});

test('a menu that opens on hover by the style sheet alone: its items can be picked with the pointer and the keys', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.addStyleTag({ content: '.css-menu ul{display:none;margin:0}.css-menu:hover ul{display:block}' });
  await insert(page, '<div class="css-menu" style="width:200px">Reports<ul><li><a href="/projects">Monthly</a></li><li><a href="/calendar">Yearly</a></li></ul></div>');
  await picking(page);
  await page.getByText('Reports').hover();
  await page.getByRole('link', { name: 'Yearly' }).click();
  await expect(chosen(page)).toHaveText('Chosen: Link “Yearly”');
  expect(page.url()).toBe(`${baseURL}/home`);
  // The pointer stays on the menu while the keys go through it.
  await button(page, 'Cancel').evaluate((b: HTMLElement) => b.click());
  await page.getByRole('link', { name: 'Monthly' }).hover();
  await page.keyboard.press('Alt+Shift+P');
  await expect(tag(page)).toHaveText('Link “Monthly”');
  await page.keyboard.press('Enter');
  await page.keyboard.press('Enter');
  await expect(note(page)).toContainText('Saved to the draft');
});

test('a menu that a script closes without the focus stays open while the bar is used', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.getByRole('button', { name: 'More' }).focus();
  await page.keyboard.press('Enter');
  await expect(menu(page)).toBeVisible();
  await button(page, 'Pick element').click();
  await button(page, 'Cancel').click();
  await expect(menu(page)).toBeVisible();
});

test("a site's modal dialog: the bar stays usable above it, and its content can be picked", async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<dialog aria-label="Invite"><p>Invite a teammate</p><button type="button" data-testid="send">Send invite</button></dialog>');
  await page.evaluate(() => document.querySelector('dialog')!.showModal());
  await expect(page.locator('dialog #fnara-studio-root')).toBeAttached();
  await picking(page);
  await page.getByTestId('send').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Send invite”');
  // Escape is for the picker first, and the dialog stays.
  await page.keyboard.press('Escape');
  await expect(page.getByRole('dialog')).toBeVisible();
  await page.evaluate(() => document.querySelector('dialog')!.close());
  await expect(page.locator('body > #fnara-studio-root')).toBeAttached();
  await picking(page);
});

test('also a dialog inside a web component: the bar goes into it', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.evaluate(() => {
    const host = document.createElement('x-dialog');
    host.attachShadow({ mode: 'open' }).innerHTML = '<dialog aria-label="Share"><button type="button" data-testid="copy">Copy link</button></dialog>';
    document.querySelector('main')!.append(host);
    host.shadowRoot!.querySelector('dialog')!.showModal();
  });
  await expect(page.locator('x-dialog dialog #fnara-studio-root')).toBeAttached();
  await picking(page);
  await page.getByTestId('copy').click();
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
});

test('a popover of the site stays open while the bar is used, and the bar stays above it', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<div popover aria-label="Help" role="group" style="inset:auto 0 0 0;width:100%;height:60vh;margin:0"><button type="button" data-testid="docs">Read the docs</button></div>');
  await page.evaluate(() => document.querySelector<HTMLElement>('[popover][role=group]')!.showPopover());
  await picking(page);
  await page.getByTestId('docs').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Read the docs”');
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
  await expect(page.getByRole('group', { name: 'Help' })).toBeVisible();
});

test('the session goes on after another page was reached, also by a full load', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.getByRole('link', { name: 'Projects' }).click();
  await picking(page);
  await page.getByRole('heading', { level: 1 }).click();
  await expect(chosen(page)).toHaveText('Chosen: Heading “Projects”');
  await page.goto('/calendar');
  await expect(studioBar(page)).toContainText('Welcome tour');
  await picking(page);
  await page.getByTestId('calendar-filter').click();
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
});

test('what is inside a frame cannot be picked, and frames show no bar and no guides', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await insert(page, '<iframe title="Calendar" src="/home" style="width:600px;height:300px"></iframe>');
  const frame = page.frameLocator('iframe');
  await expect(frame.getByRole('heading', { level: 1 })).toHaveText('Home');
  await expect.poll(() => page.frames()[1]!.evaluate(() => Array.isArray((window as unknown as { Fnara: unknown }).Fnara))).toBe(false);
  await page.frames()[1]!.evaluate(() => (window as unknown as { Fnara: { start(key: string): void } }).Fnara.start('welcome-tour'));
  await frame.getByTestId('new-project').click();
  await expect(frame.locator('#project-form')).toBeVisible();
  await expect(frame.locator('[id^="fnara-"]')).toHaveCount(0);
  expect(api.calls.map(({ path }) => path)).toEqual(['start']);

  await picking(page);
  await frame.getByRole('link', { name: 'Calendar' }).click({ force: true });
  await expect(chosen(page)).toHaveText(/^Chosen: Frame/);
  await expect(note(page)).toContainText('What is inside it cannot be picked');
  await expect(frame.getByRole('heading', { level: 1 })).toHaveText('Home');
});

test('an element in an open shadow root can be picked, and a closed one says why not', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.evaluate(() => {
    const open = document.createElement('x-open');
    open.attachShadow({ mode: 'open' }).innerHTML = '<button type="button" data-testid="inner">Inside</button>';
    const closed = document.createElement('x-closed');
    closed.style.cssText = 'display:block;width:100px;height:30px';
    closed.attachShadow({ mode: 'closed' }).innerHTML = '<button type="button">Hidden</button>';
    document.querySelector('main')!.append(open, closed);
  });
  await picking(page);
  await page.getByTestId('inner').click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Inside”');
  await expect(grade(page)).toHaveText(/^Stable/);
  await page.locator('x-closed').click();
  await expect(note(page)).toContainText('only the whole of it can be picked');
});

test('on a right-to-left page 390 px wide the bar leaves room, and left and right swap', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 640 });
  await open(page, baseURL!, '/ar');
  await picking(page);
  const box = (await studioBar(page).boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.width).toBeLessThanOrEqual(390);
  expect(box.height).toBeLessThanOrEqual(320);
  await newProject(page).hover();
  await expect(tag(page)).toHaveText('Button “مشروع جديد”');
  await page.keyboard.press('ArrowRight');
  await expect(tag(page)).not.toHaveText('Button “مشروع جديد”');
  await page.keyboard.press('ArrowLeft');
  await expect(tag(page)).toHaveText('Button “مشروع جديد”');

  // What the bar hides can be reached by moving it.
  await button(page, 'Move bar up').click();
  await expect.poll(async () => (await studioBar(page).boundingBox())!.y).toBeLessThan(20);
  await button(page, 'Move bar down').click();
  await expect.poll(async () => (await studioBar(page).boundingBox())!.y).toBeGreaterThan(200);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390);
});

test('the bar steps aside for an element it would hide', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<button type="button" style="position:fixed;bottom:4px;left:50%">Low</button>');
  await newProject(page).focus();
  await page.keyboard.press('Alt+Shift+P');
  await page.keyboard.press('ArrowLeft');
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowRight');
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await expect(tag(page)).toHaveText('Button “Low”');
  await expect.poll(async () => (await studioBar(page).boundingBox())!.y).toBeLessThan(20);
});

test('picking works under the strict policy of the SDK', async ({ page, baseURL }) => {
  const blocked: string[] = [];
  page.on('console', (message) => message.type() === 'error' && blocked.push(message.text()));
  await open(page, baseURL!, '/strict');
  await picking(page);
  await page.getByRole('heading', { level: 1 }).hover();
  const outline = page.locator('#fnara-studio-root .outline');
  await expect(outline).toHaveCSS('border-top-width', '2px');
  expect(await outline.boundingBox()).toEqual(await page.getByRole('heading', { level: 1 }).boundingBox());
  await page.getByRole('heading', { level: 1 }).click();
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
  expect(blocked).toEqual([]);
});

test('the files a visitor loads hold no code of the studio', async () => {
  const sdk = fileURLToPath(new URL('.', import.meta.resolve('@fnara/sdk/snippet.html')));
  const read = async (folder: string) =>
    (await Promise.all((await readdir(folder)).filter((name) => /\.m?js$/.test(name)).map((name) => readFile(folder + name, 'utf8')))).join('\n');
  const dist = `${sdk}dist/`;
  const studio = await readFile(fileURLToPath(import.meta.resolve('@fnara/studio/dist/fnara-studio.js')), 'utf8');
  const visitor = await read(dist);
  // What only the studio has: its bar, its words, and how a selector of an element is written.
  for (const mark of ['fnara-studio-root', 'Pick element', 'Up to the parent', '/sdk/studio/', '_r_']) {
    expect(studio, mark).toContain(mark);
    expect(visitor, mark).not.toContain(mark);
  }
});
