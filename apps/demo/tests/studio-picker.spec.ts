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
    const types = ['pointerdown', 'pointerup', 'mousedown', 'mouseup', 'click', 'dblclick', 'contextmenu', 'submit', 'focusin', 'touchstart', 'touchend', 'touchcancel', 'keydown', 'keypress', 'keyup'];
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
  // At the top, clear of the bar with any font: a tap that is forced does not check what it lands on.
  await page.evaluate(() => document.querySelector('main')!.insertAdjacentHTML('afterbegin', '<button type="button" disabled>Not yet</button>'));
  await button(page, 'Pick element').tap();
  const heard = await listen(page);
  const disabled = page.getByRole('button', { name: 'Not yet' });
  const box = (await disabled.boundingBox())!;
  expect(box.y + box.height).toBeLessThan((await studioBar(page).boundingBox())!.y);

  await disabled.tap({ force: true });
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

test('a frame under the bar, and one that cannot be clicked, do not get in the way', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const frame = (style: string) => `<iframe title="chat" srcdoc="chat" style="position:fixed;left:0;width:100%;border:0;${style}"></iframe>`;
  await insert(page, frame('bottom:0;height:260px'));
  await insert(page, frame('top:0;height:100%;visibility:hidden'));
  await insert(page, frame('top:0;height:100%;pointer-events:none;opacity:0'));
  await picking(page);
  await newProject(page).click();
  await expect(chosen(page)).toHaveText('Chosen: Button “New project”');
  await button(page, 'Cancel').click({ timeout: 3000 });
  await expect(button(page, 'Pick element')).toBeVisible();
});

test('a large part of the page is named without reading all of it', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.evaluate(() => {
    const big = document.createElement('div');
    big.innerHTML = '<p>Row</p>'.repeat(200);
    document.body.prepend(big);
  });
  await page.keyboard.press('Alt+Shift+P');
  await expect(tag(page)).toHaveText('Area');
  await page.keyboard.press('ArrowDown');
  await expect(tag(page)).toHaveText(/^Header/);
});

test('a page that scrolls under a resting mouse does not take the outline from where the keys put it', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.evaluate(() => {
    const big = document.createElement('div');
    big.innerHTML = '<p style="margin:0">Row</p>'.repeat(200);
    document.body.prepend(big);
  });
  await picking(page);
  await page.mouse.move(300, 200);
  await expect(tag(page)).toHaveText('Paragraph “Row”');
  await page.keyboard.press('ArrowLeft');
  await expect(tag(page)).toHaveText('Area');
  // The header is far below, so the page scrolls, and other rows come under the mouse.
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => page.evaluate(() => scrollY)).toBeGreaterThan(1000);
  // The browser tells of what came under the mouse with the next frames.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(tag(page)).toHaveText(/^Header/);
});

test('nothing starts while a pick is being saved', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  let release = () => {};
  api.hold = new Promise<void>((resolve) => (release = resolve));
  api.save = 409;
  await picking(page);
  await newProject(page).click();
  await button(page, 'Save').click();
  await expect(button(page, 'Saving…')).toBeDisabled();
  await page.keyboard.press('Alt+Shift+P');
  await page.keyboard.press('Escape');
  await expect(button(page, 'Saving…')).toBeDisabled();
  await expect(button(page, 'Choose')).toBeHidden();
  release();
  await expect(note(page)).toContainText('removed or changed');
  await expect(chosen(page)).toHaveText('Chosen: Button “New project”');
});

test('a touch changes nothing while picking: a slider, a video, a list, a fold', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, baseURL: baseURL!, viewport: { width: 500, height: 900 } });
  const page = await context.newPage();
  await open(page, baseURL!);
  await page.evaluate(() => document.querySelector('header')!.remove());
  await insert(page, '<input type="range" aria-label="Volume" style="width:200px"><select aria-label="Size"><option>Small</option><option>Big</option></select><details><summary>More</summary>x</details>');
  await insert(page, '<video controls muted style="display:block;width:300px;height:150px"></video>');
  await page.evaluate(async () => {
    const canvas = document.createElement('canvas');
    canvas.getContext('2d')!.fillRect(0, 0, 1, 1);
    const video = document.querySelector('video')!;
    video.srcObject = canvas.captureStream(10);
    await video.play();
  });
  await button(page, 'Pick element').tap();

  const slider = page.getByRole('slider', { name: 'Volume' });
  await slider.scrollIntoViewIfNeeded();
  await slider.tap({ position: { x: 10, y: 8 } });
  await expect(chosen(page)).toHaveText('Chosen: Field “Volume”');
  await expect(slider).toHaveValue('50');
  await page.getByRole('combobox', { name: 'Size' }).tap();
  await expect(chosen(page)).toHaveText('Chosen: List box “Size”');
  await page.locator('summary').tap();
  await expect(page.locator('details')).not.toHaveAttribute('open');
  // The controls of a video act without the page hearing of it, so it has a cover: also where its play button is.
  const video = page.locator('video');
  await video.evaluate((element) => element.scrollIntoView({ block: 'start' }));
  const box = (await video.boundingBox())!;
  await expect.poll(async () => (await page.locator('#fnara-studio-root .shield').boundingBox())?.y).toBe(box.y);
  await page.touchscreen.tap(box.x + 30, box.y + box.height - 35);
  await expect(chosen(page)).toHaveText('Chosen: Element');
  await page.mouse.click(box.x + 30, box.y + box.height - 35);
  expect(await video.evaluate((element: HTMLVideoElement) => element.paused)).toBe(false);
  await context.close();
});

test('a press on the bar is heard by no listener of the site, also with the keyboard', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  // Closes on a press or a key outside, the way many menus do.
  await insert(page, '<div id="box"><button type="button">Alpha</button></div>');
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    for (const type of ['pointerdown', 'mousedown', 'click', 'keydown', 'keyup', 'touchstart']) {
      document.addEventListener(type, () => {
        heard.push(type);
        document.querySelector<HTMLElement>('#box')!.hidden = true;
      }, true);
    }
  });
  await button(page, 'Pick element').click();
  await button(page, 'Cancel').click();
  await button(page, 'Pick element').focus();
  await page.keyboard.press('Space');
  await expect(button(page, 'Choose')).toBeVisible();
  await button(page, 'Cancel').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Pick element')).toBeVisible();
  await expect(page.locator('#box')).toBeVisible();
  expect(await page.evaluate(() => (window as unknown as { heard: string[] }).heard)).toEqual([]);
});

test('a closed studio stays closed when the site opens something', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  page.on('dialog', (dialog) => void dialog.dismiss());
  await page.evaluate(() => addEventListener('beforeunload', (event) => event.preventDefault()));
  await insert(page, '<details><summary>More</summary>x</details><div popover id="pop">Help</div>');
  await button(page, 'End session').click();
  await button(page, 'Close').click();
  await expect(studioBar(page)).toHaveCount(0);
  await page.locator('summary').click();
  await page.evaluate(() => document.querySelector<HTMLElement>('#pop')!.showPopover());
  // Longer than the bar took to look for its place.
  await page.waitForTimeout(500);
  await expect(page.locator('#fnara-studio-root')).toHaveCount(0);
});

test('an element that leaves the page is said, before and after the choice', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  const status = studioBar(page).getByRole('status');
  await insert(page, '<div class="slot"><button type="button" data-testid="alpha">Alpha</button></div>');
  const alpha = page.getByTestId('alpha');
  await picking(page);
  await alpha.hover();
  await alpha.evaluate((element: HTMLElement) => (element.style.display = 'none'));
  await expect(note(page)).toContainText('The outlined element is gone');
  await expect(status).toContainText('The outlined element is gone');
  await button(page, 'Choose').click();
  await expect(button(page, 'Choose')).toBeVisible();
  await expect(button(page, 'Save')).toBeHidden();

  await alpha.evaluate((element: HTMLElement) => (element.style.display = ''));
  await alpha.click();
  // Rendered anew: the equal element takes its place, without a word.
  await page.evaluate(() => (document.querySelector('.slot')!.innerHTML += ''));
  await page.evaluate(() => (document.querySelector<HTMLElement>('.slot')!.style.marginTop = '40px'));
  await expect.poll(async () => page.locator('#fnara-studio-root .outline').boundingBox()).toEqual(await alpha.boundingBox());
  await expect(note(page)).toBeHidden();
  await page.evaluate(() => document.querySelector('.slot')!.replaceChildren());
  await expect(note(page)).toContainText('no longer shown on the page. Saving keeps it as it was found');
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
  expect((api.calls.at(-1)!.body.element as { selectors: unknown[] }).selectors[0]).toEqual({ kind: 'testid', value: 'alpha' });
});

test('a choice that writes words of the page into the draft says which', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const personal = studioBar(page).locator('.personal');
  await insert(page, '<article><canvas width="50" height="20"></canvas></article><button type="button" aria-label="Chat with Anna Berg">✉</button>');
  await picking(page);
  await page.locator('canvas').click();
  await expect(grade(page)).toHaveText(/^Fragile/);
  await expect(personal).toBeHidden();
  await page.getByRole('button', { name: 'Chat with Anna Berg' }).click();
  await expect(personal).toHaveText('Published with the guide: “Chat with Anna Berg”, “✉”. Pick something else if it names a person.');
  // A quiet line, and read after how reliable the choice is.
  await expect(personal).toHaveCSS('color', await grade(page).evaluate((line) => getComputedStyle(line).color));
  await expect(studioBar(page).getByRole('status')).toHaveText(/^Chosen: .*(Good|Stable|Fragile)[:].*Published with the guide: “Chat/);
});

test('the request holds every selector with the grade, also of a fragile pick', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await insert(page, '<article><canvas width="50" height="20"></canvas></article><a href="/x" id="help" data-testid="help">Get help</a>');
  const sent = () => api.calls.at(-1)!.body.element;
  await picking(page);
  await page.locator('canvas').click();
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved');
  expect(sent()).toEqual({ grade: 'fragile', selectors: [{ kind: 'css', value: 'html > body > main > article > canvas' }] });
  await button(page, 'Pick again').click();
  await page.getByTestId('help').click();
  await button(page, 'Save').click();
  await expect.poll(() => api.calls.filter(({ path }) => path === 'element').length).toBe(2);
  expect(sent()).toEqual({
    grade: 'stable',
    selectors: [
      { kind: 'testid', value: 'help' },
      { kind: 'css', value: '[id="help"]' },
      { kind: 'role', value: 'link', name: 'Get help' },
      { kind: 'text', value: 'Get help' },
      { kind: 'css', value: 'html > body > main > a' },
    ],
  });
});

test('a key that is held down moves once', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<div><button type="button">One</button><button type="button">Two</button><button type="button">Three</button></div>');
  await page.getByRole('button', { name: 'One' }).focus();
  await page.keyboard.press('Alt+Shift+P');
  await page.keyboard.down('ArrowDown');
  await page.keyboard.down('ArrowDown');
  await page.keyboard.up('ArrowDown');
  await expect(tag(page)).toHaveText('Button “Two”');
});

test('the outline follows its element when the page scrolls or moves it', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<div id="space" style="height:100px"></div><button type="button" data-testid="far">Far</button><div style="height:2000px"></div>');
  const far = page.getByTestId('far');
  const outline = page.locator('#fnara-studio-root .outline');
  const follows = async () => {
    const box = await far.boundingBox();
    await expect.poll(() => outline.boundingBox()).toEqual(box);
    return box!.y;
  };
  await picking(page);
  await far.click();
  const first = await follows();
  await page.mouse.wheel(0, 120);
  await expect.poll(async () => (await far.boundingBox())!.y).toBeLessThan(first);
  const scrolled = await follows();
  await page.evaluate(() => (document.querySelector<HTMLElement>('#space')!.style.height = '200px'));
  await expect.poll(async () => (await far.boundingBox())!.y).toBeGreaterThan(scrolled);
  await follows();
});

test('a menu of the style sheet closes when the pointer goes to the bar, and the pick can still be saved', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await page.addStyleTag({ content: '.css-menu ul{display:none;margin:0}.css-menu:hover ul{display:block}' });
  await insert(page, '<div class="css-menu" style="width:200px">Reports<ul><li><a href="/calendar">Yearly</a></li></ul></div>');
  await picking(page);
  await page.getByText('Reports').hover();
  await page.getByRole('link', { name: 'Yearly' }).click();
  await button(page, 'Save').hover();
  await expect(page.getByRole('link', { name: 'Yearly' })).toBeHidden();
  await expect(note(page)).toContainText('no longer shown on the page');
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Saved to the draft');
  expect(api.element).toMatchObject({ grade: 'usable' });
});

test('an element of the website whose id starts like ours is one of the website', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<div id="fnara-demo"><button type="button">Buy</button><input aria-label="Coupon" /></div>');
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    document.querySelector('#fnara-demo button')!.addEventListener('click', () => heard.push('click'));
    document.querySelector('#fnara-demo input')!.addEventListener('keydown', () => heard.push('key'));
  });
  const heard = () => page.evaluate(() => (window as unknown as { heard: string[] }).heard.splice(0));
  const use = async () => {
    await page.getByRole('button', { name: 'Buy' }).click();
    await page.getByRole('textbox', { name: 'Coupon' }).click();
    await page.keyboard.type('a');
    expect(await heard()).toEqual(['click', 'key']);
  };
  await use();
  await picking(page);
  await page.getByRole('button', { name: 'Buy' }).click();
  await expect(chosen(page)).toHaveText('Chosen: Button “Buy”');
  expect(await heard()).toEqual([]);
  await button(page, 'End session').click();
  await expect(studioBar(page)).toHaveCount(0);
  await insert(page, '<div id="fnara-demo"><button type="button">Buy</button><input aria-label="Coupon" /></div>');
  await page.evaluate(() => {
    const heard: string[] = [];
    Object.assign(window, { heard });
    document.querySelector('#fnara-demo button')!.addEventListener('click', () => heard.push('click'));
    document.querySelector('#fnara-demo input')!.addEventListener('keydown', () => heard.push('key'));
  });
  await use();
});

test('what has no box of its own is picked by what has one, with the mouse and the keyboard', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(
    page,
    '<section aria-label="Cards"><a href="/projects" style="display:contents"><div class="card" style="width:200px;height:60px">Open card</div></a></section>' +
      '<div class="plain" style="width:300px;height:40px"><span style="display:contents">Plain words</span></div>',
  );
  await picking(page);
  await page.locator('.card').click();
  await expect(chosen(page)).toHaveText('Chosen: Area “Open card”');
  await expect(page.locator('#fnara-studio-root .outline')).toBeVisible();
  await expect(button(page, 'Save')).toBeVisible();
  expect(page.url()).toBe(`${baseURL}/home`);
  await button(page, 'Up to the parent').click();
  await expect(chosen(page)).toHaveText('Chosen: Section “Cards”');
  await button(page, 'Pick again').click();
  await page.getByText('Plain words').click();
  await expect(chosen(page)).toHaveText('Chosen: Area “Plain words”');
  await button(page, 'Pick again').click();
  await page.getByText('Plain words').hover();
  await expect(tag(page)).toHaveText('Area “Plain words”');
  await button(page, 'Previous').click();
  await expect(tag(page)).toHaveText('Section “Cards”');
  await button(page, 'Child').click();
  await expect(tag(page)).toHaveText('Area “Open card”');
});

test('a look-alike does not take over the choice, an equal element that comes back later does', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<article><p>Invoice of Alice</p></article>');
  const article = page.locator('article');
  const outline = page.locator('#fnara-studio-root .outline');
  await picking(page);
  await page.getByText('Invoice of Alice').click();
  // Found the same way, as it is the only paragraph there, but it says something else.
  await article.evaluate((element) => (element.innerHTML = '<p>Delete everything</p>'));
  await expect(note(page)).toContainText('no longer shown on the page');
  await expect(outline).toBeHidden();
  await expect(chosen(page)).toHaveText('Chosen: Paragraph “Invoice of Alice”');
  await article.evaluate((element) => (element.innerHTML = '<p>Invoice of Alice</p>'));
  await expect(outline).toBeVisible();
  await expect(note(page)).toBeHidden();
});

test('a long name is compared as a whole, and a large part by its own marks', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const outline = page.locator('#fnara-studio-root .outline');
  const slot = page.locator('article');
  const put = (html: string) => slot.evaluate((element, markup) => (element.innerHTML = markup), html);
  await insert(page, '<article></article>');
  /** Chooses `first`, has `second` rendered in its place, and says whether that one took over. */
  const takesOver = async (first: string, second: string) => {
    await put(first);
    await picking(page);
    await slot.locator('> *').click({ position: { x: 3, y: 3 } });
    await expect(button(page, 'Save')).toBeVisible();
    await put(second);
    // Lower than before, so that the outline of the one that is gone cannot pass for one of the new one.
    await slot.evaluate((element) => (element.style.paddingTop = `${parseInt(element.style.paddingTop || '0') + 7}px`));
    const at = (await slot.locator('> *').boundingBox())!.y;
    const follows = async () => (await outline.isVisible()) && (await outline.boundingBox())?.y === at;
    await expect.poll(async () => (await follows()) || (await note(page).isVisible())).toBe(true);
    const took = await follows();
    await button(page, 'Cancel').click();
    return took;
  };
  const remove = (version: string) => `<button type="button" data-testid="remove">Delete the project called Alpha version number ${version}</button>`;
  expect(await takesOver(remove('one'), remove('two'))).toBe(false);
  expect(await takesOver(remove('one'), remove('one'))).toBe(true);

  const part = (marks: string, word: string) => `<section ${marks} style="padding:8px">${`<p>${word}</p>`.repeat(120)}</section>`;
  expect(await takesOver(part('', 'Invoice'), part('', 'Delete'))).toBe(false);
  for (const mark of ['aria-label="Invoices"', 'id="invoices"', 'data-testid="invoices"']) {
    expect(await takesOver(part(mark, 'Invoice'), part(mark, 'Invoice')), mark).toBe(true);
  }
  // An id that a framework makes anew at each render says nothing, and one written by hand does.
  const numbered = (id: string) => part(`aria-label="Invoices" id="${id}"`, 'Invoice');
  expect(await takesOver(numbered(':r1:'), numbered(':r2:'))).toBe(true);
  expect(await takesOver(numbered('open'), numbered('paid'))).toBe(false);
});

test('a page that replaces the chosen element all the time is searched twice a second, and at once after a quiet time', async ({ page, baseURL }) => {
  await page.clock.install();
  await open(page, baseURL!);
  await insert(page, '<div class="slot"><button type="button" data-testid="alpha">Alpha</button></div>');
  await picking(page);
  await page.getByTestId('alpha').click();
  await expect(button(page, 'Save')).toBeVisible();
  // From here the clock moves only when told to.
  await page.clock.pauseAt(Date.now() + 10_000);
  await page.evaluate(() => {
    const seen = { searches: 0, said: [] as string[] };
    // The finder asks for this once in each search: the element has a test id.
    const all = Document.prototype.querySelectorAll;
    Document.prototype.querySelectorAll = function (this: Document, css: string) {
      if (css === '[data-testid]') seen.searches++;
      return all.call(this, css);
    } as typeof all;
    const status = document.querySelector('#fnara-studio-root')!.shadowRoot!.querySelector('[role=status]')!;
    new MutationObserver(() => seen.said.push(status.textContent!)).observe(status, { childList: true, characterData: true, subtree: true });
    const slot = document.querySelector('.slot')!;
    Object.assign(window, { seen, replace: () => (slot.innerHTML += '') });
  });
  const seen = () => page.evaluate(() => (window as unknown as { seen: { searches: number; said: string[] } }).seen);

  await page.evaluate(() => (window as unknown as { replace(): void }).replace());
  await page.clock.runFor(100);
  expect((await seen()).searches).toBe(1);
  await expect(page.locator('#fnara-studio-root .outline')).toBeVisible();

  await page.evaluate(() => void setInterval((window as unknown as { replace(): void }).replace, 30));
  await page.clock.runFor(5000);
  const { searches, said } = await seen();
  expect(searches).toBeGreaterThan(5);
  expect(searches).toBeLessThanOrEqual(12);
  expect(said).toEqual([]);
  await expect(note(page)).toBeHidden();
});

/** A button is chosen, the clock stands still from here, and `replace` renders the button's part anew. */
async function chosenThenStill(page: Page, baseURL: string) {
  await page.clock.install();
  await open(page, baseURL);
  await insert(page, '<div class="slot"><section aria-label="Slot"><button type="button" data-testid="alpha">Alpha</button></section></div>');
  await picking(page);
  await page.getByTestId('alpha').click();
  await expect(button(page, 'Save')).toBeVisible();
  await page.clock.pauseAt(Date.now() + 10_000);
  return () => page.evaluate(() => void (document.querySelector('.slot')!.innerHTML += ''));
}

test('an arrow goes on from the equal element before it was looked for again, and keeps a choice that has none', async ({ page, baseURL }) => {
  const replace = await chosenThenStill(page, baseURL!);
  await replace();
  await page.clock.runFor(100);
  // Replaced again, too soon for the next search by the clock.
  await replace();
  await page.keyboard.press('ArrowLeft');
  await expect(chosen(page)).toHaveText(/“Slot”$/);
  await expect(note(page)).toBeHidden();

  await page.evaluate(() => (document.querySelector('.slot')!.innerHTML = ''));
  await page.keyboard.press('ArrowUp');
  await expect(note(page)).toContainText('The element you chose is no longer shown');
  await expect(chosen(page)).toHaveText(/“Slot”$/);
  await expect(button(page, 'Save')).toBeEnabled();
});

test('the outline stays where it was until the element is looked for again', async ({ page, baseURL }) => {
  const replace = await chosenThenStill(page, baseURL!);
  const outline = page.locator('#fnara-studio-root .outline');
  await replace();
  await page.clock.runFor(100);
  const box = await outline.boundingBox();
  await replace();
  await page.clock.runFor(200);
  await expect(outline).toBeVisible();
  expect(await outline.boundingBox()).toEqual(box);
  await expect(note(page)).toBeHidden();
  // Cancel does not wait.
  await replace();
  await page.keyboard.press('Escape');
  await expect(outline).toBeHidden();
});

/** A site button has the focus, and the keys start picking on it. What reaches the site is noted from then on. */
async function keysFromSite(page: Page) {
  await newProject(page).focus();
  await page.keyboard.press('Alt+Shift+P');
  await expect(button(page, 'Choose')).toBeVisible();
  return listen(page);
}

test('Enter that is held past the save presses nothing of the site', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const heard = await keysFromSite(page);
  await page.keyboard.press('Enter');
  await expect(button(page, 'Save')).toBeVisible();
  await page.keyboard.down('Enter');
  await expect(note(page)).toContainText('Saved to the draft');
  // Down again without a release: the key repeats.
  await page.keyboard.down('Enter');
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await heard()).toEqual([]);
  await expect(form(page)).toHaveCount(0);
  // The next press is the site's again.
  await page.keyboard.press('Enter');
  await expect(form(page)).toBeVisible();
});

test('Escape that is held does not go on to close a dialog of the site, also when its release was missed', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await insert(page, '<dialog><button type="button">In the dialog</button></dialog>');
  const dialog = page.locator('dialog');
  await dialog.evaluate((element: HTMLDialogElement) => element.showModal());
  await page.getByRole('button', { name: 'In the dialog' }).focus();
  await page.keyboard.press('Alt+Shift+P');
  await expect(button(page, 'Choose')).toBeVisible();
  const heard = await listen(page);
  await page.keyboard.down('Escape');
  await expect(button(page, 'Pick element')).toBeVisible();
  await page.keyboard.down('Escape');
  await page.keyboard.down('Escape');
  expect(await heard()).toEqual([]);
  await expect(dialog).toHaveAttribute('open', '');

  // As after another window took the focus: no release, and the key is pressed anew.
  const protocol = await page.context().newCDPSession(page);
  await protocol.send('Input.dispatchKeyEvent', { type: 'rawKeyDown', key: 'Escape', code: 'Escape', windowsVirtualKeyCode: 27 });
  expect(await heard()).toContain('keydown');
});

test('the release of a key that picking took is not heard by the site', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const heard = await keysFromSite(page);
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pick element')).toBeVisible();
  expect(await heard()).toEqual([]);
});

test('a key on the bar presses its button once, and its rest is not the site’s when the studio closes', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await button(page, 'Pick element').focus();
  await page.keyboard.down('Space');
  await page.keyboard.down('Space');
  await page.keyboard.up('Space');
  await expect(button(page, 'Choose')).toBeVisible();
  await button(page, 'Cancel').click();

  page.on('dialog', (dialog) => void dialog.dismiss());
  await page.evaluate(() => addEventListener('beforeunload', (event) => event.preventDefault()));
  await button(page, 'End session').click();
  await button(page, 'Close').focus();
  const heard = await listen(page);
  await page.keyboard.down('Enter');
  await expect(studioBar(page)).toHaveCount(0);
  await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  expect(await heard()).toEqual([]);
});

test('a mouse press that ends after the picking does not reach the website', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await picking(page);
  const heard = await listen(page);
  await newProject(page).hover();
  await page.mouse.down();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pick element')).toBeVisible();
  await page.mouse.up();
  expect(await heard()).toEqual([]);
  await expect(form(page)).toHaveCount(0);
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
});

test('a touch that the browser takes back is not heard by the website', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, baseURL: baseURL! });
  const page = await context.newPage();
  await open(page, baseURL!);
  await picking(page);
  const heard = await listen(page);
  const box = (await newProject(page).boundingBox())!;
  const protocol = await context.newCDPSession(page);
  await protocol.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 5, y: box.y + 5 }] });
  await protocol.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await heard()).toEqual([]);
  await context.close();
});

test('every word that is published is said whole: a long name, a test id, an id and a name', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  const personal = studioBar(page).locator('.personal');
  const long = 'Open the conversation with the support team about Anna Berg';
  await insert(page, `<button type="button" aria-label="${long}">?</button>`);
  await insert(page, '<button type="button" data-testid="chat-jane.secret@example.com" id="jane-doe" name="john-roe">Chat</button>');
  await picking(page);
  await page.getByRole('button', { name: long }).click();
  await expect(personal).toContainText(`“${long}”`);
  await page.getByRole('button', { name: 'Chat', exact: true }).click();
  for (const word of ['chat-jane.secret@example.com', 'jane-doe', 'john-roe']) await expect(personal).toContainText(`“${word}”`);
});

test('a form whose fields are named like properties of the DOM is picked like any other', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  const failed: string[] = [];
  page.on('pageerror', (error) => failed.push(error.message));
  const names = [
    'id', 'name', 'children', 'childNodes', 'closest', 'matches', 'parentElement', 'localName', 'nodeType', 'shadowRoot', 'assignedSlot',
    'getAttribute', 'getRootNode', 'getClientRects', 'getBoundingClientRect', 'getElementsByTagName', 'checkVisibility',
    'isConnected', 'isContentEditable', 'ownerDocument', 'scrollIntoView', 'append',
  ];
  const fields = names.map((name) => `<input type="hidden" name="${name}">`).join('');
  // At the corner, where the bar also looks for a modal dialog.
  await picking(page);
  // Playwright cannot search by role on a page with such a form, so the bar is found by CSS from here on.
  const bar = page.locator('#fnara-studio-root');
  await insert(page, `<form data-testid="trip" style="position:fixed;top:0;left:0;z-index:9;padding:20px;background:#eee">${fields}<button type="button">Book</button></form>`);
  await page.mouse.move(8, 8);
  await expect(tag(page)).toHaveText(/^Form/);
  await page.keyboard.press('ArrowRight');
  await expect(tag(page)).toHaveText('Button “Book”');
  await page.keyboard.press('ArrowLeft');
  await expect(tag(page)).toHaveText(/^Form/);
  await page.keyboard.press('ArrowDown');
  await page.keyboard.press('ArrowUp');
  await page.mouse.click(8, 8);
  await expect(bar.locator('.element')).toHaveText(/^Chosen: Form/);
  await bar.locator('button:text-is("Save")').click();
  await expect(bar.locator('.note')).toContainText('Saved to the draft');
  expect((api.calls.at(-1)!.body.element as { selectors: unknown[] }).selectors[0]).toEqual({ kind: 'testid', value: 'trip' });
  expect(failed).toEqual([]);
});

test('a failure while starting to pick leaves the page usable', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await page.evaluate(() => {
    Object.defineProperty(document, 'activeElement', {
      configurable: true,
      get: () => {
        throw new Error('not here');
      },
    });
  });
  await button(page, 'Pick element').click();
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
});

test('a save that fails unforeseen does not say “Saving…” for ever', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  await picking(page);
  await newProject(page).click();
  // The draft has an element without selectors.
  api.element = {};
  api.save = 500;
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Not saved: Fnara did not get it');
  await expect(button(page, 'Save')).toBeEnabled();
  // An answer that the studio cannot read at all.
  const draft = { name: 'Welcome tour', type: 'tour', draft: { content: { steps: 'none' } } };
  await page.route('**/sdk/studio/element', (route) =>
    route.fulfill({ headers: { 'access-control-allow-origin': baseURL! }, json: { guide: draft, slot: { kind: 'step', stepId: 'second', field: 'element' }, expiresInSeconds: 3600 } }),
  );
  await button(page, 'Save').click();
  await expect(note(page)).toContainText('Fnara did not answer, so it may not be saved.');
  await expect(button(page, 'Save')).toBeEnabled();
});

test('the focus stays on Save while saving, and then goes to what is next', async ({ page, baseURL }) => {
  const api = await open(page, baseURL!);
  let release = () => {};
  api.hold = new Promise<void>((resolve) => (release = resolve));
  await picking(page);
  await newProject(page).click();
  await button(page, 'Save').focus();
  await page.keyboard.press('Enter');
  await expect(button(page, 'Saving…')).toBeFocused();
  await page.keyboard.press('Enter');
  release();
  await expect(note(page)).toContainText('Saved to the draft');
  await expect(button(page, 'Pick again')).toBeFocused();
  expect(api.calls.filter(({ path }) => path === 'element')).toHaveLength(1);
});

/** What the site hears of the keys, with each key named. */
async function listenKeys(page: Page) {
  await page.evaluate(() => {
    const keys: string[] = [];
    Object.assign(window, { keys });
    for (const type of ['keydown', 'keyup']) document.addEventListener(type, (e) => keys.push(`${type} ${(e as KeyboardEvent).key}`), true);
  });
  return () => page.evaluate(() => (window as unknown as { keys: string[] }).keys.splice(0));
}

test('a key that the website heard go down is also heard going up', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await newProject(page).focus();
  const keys = await listenKeys(page);
  await page.keyboard.press('Alt+Shift+P');
  await expect(button(page, 'Choose')).toBeVisible();
  expect(await keys()).toEqual(['keydown Alt', 'keydown Shift', 'keyup Shift', 'keyup Alt']);
  await page.keyboard.press('Control+c');
  expect(await keys()).toEqual(['keydown Control', 'keydown c', 'keyup c', 'keyup Control']);
});

test('a press that began before picking ends for the website, and chooses nothing', async ({ page, baseURL }) => {
  await open(page, baseURL!);
  await newProject(page).focus();
  const heard = await listen(page);
  await newProject(page).hover();
  await page.mouse.down();
  await page.keyboard.press('Alt+Shift+P');
  await expect(button(page, 'Choose')).toBeVisible();
  await page.mouse.up();
  for (const type of ['pointerdown', 'pointerup', 'mouseup', 'click']) expect(await heard()).toContain(type);
  await expect(button(page, 'Choose')).toBeVisible();
  await expect(button(page, 'Save')).toBeHidden();
  // The next press is one of picking.
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(chosen(page)).toHaveText('Chosen: Link “Projects”');
});

test('a click without a press is the website’s after a choice by mouse', async ({ page, baseURL }) => {
  // Before the studio, so it can keep a `pointerdown` from it: as a screen reader or voice control, which send none.
  await page.addInitScript(() => addEventListener('pointerdown', (e) => 'silent' in window && e.stopImmediatePropagation(), true));
  await open(page, baseURL!);
  await picking(page);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(button(page, 'Save')).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pick element')).toBeVisible();
  await page.evaluate(() => Object.assign(window, { silent: true }));
  await newProject(page).click();
  await expect(form(page)).toBeVisible();
});

test('a touch that is taken back after the picking ended is not heard by the website', async ({ browser, baseURL }) => {
  const context = await browser.newContext({ hasTouch: true, baseURL: baseURL! });
  const page = await context.newPage();
  await open(page, baseURL!);
  await picking(page);
  const heard = await listen(page);
  const box = (await newProject(page).boundingBox())!;
  const protocol = await context.newCDPSession(page);
  await protocol.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: box.x + 5, y: box.y + 5 }] });
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pick element')).toBeVisible();
  await protocol.send('Input.dispatchTouchEvent', { type: 'touchCancel', touchPoints: [] });
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await heard()).toEqual([]);
  await context.close();
});

test('very long published words scroll, and Save and Cancel stay in view', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await open(page, baseURL!);
  const long = 'Open the conversation with the support team about Anna Berg. '.repeat(14).trim();
  // At the top, clear of the bar.
  await page.evaluate((label) => document.querySelector('main')!.insertAdjacentHTML('afterbegin', `<button type="button" aria-label="${label}">?</button>`), long);
  await picking(page);
  await page.getByRole('button', { name: long }).click();
  const personal = studioBar(page).getByRole('group', { name: 'Published words' });
  await expect(personal).toContainText(`“${long}”`);
  for (const name of ['Save', 'Cancel']) await expect(button(page, name)).toBeInViewport({ ratio: 1 });
  const words = await chosen(page).textContent();
  await personal.focus();
  await page.keyboard.press('ArrowDown');
  await expect.poll(() => personal.evaluate((element) => element.scrollTop)).toBeGreaterThan(0);
  await expect(chosen(page)).toHaveText(words!);
  expect((await new AxeBuilder({ page }).include('#fnara-studio-root').analyze()).violations).toEqual([]);
  // The focus does not get lost with the words.
  await page.keyboard.press('Escape');
  await expect(button(page, 'Pick element')).toBeFocused();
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
