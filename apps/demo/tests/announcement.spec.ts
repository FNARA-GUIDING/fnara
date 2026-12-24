import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { AnnouncementContent, AnnouncementFlow, Block, Release } from '@fnara/contracts';
import { expect, test, type Page } from '@playwright/test';

const release = fixture as Release;
type Modal = Extract<AnnouncementContent, { format: 'modal' }>;
type Banner = Extract<AnnouncementContent, { format: 'banner' }>;

const blocks: Block[] = [
  { type: 'heading', id: 'title', text: 'Planned work' },
  { type: 'text', id: 'body', text: 'We are away on Sunday from 8 to 9.' },
  { type: 'button', id: 'ok', label: 'Got it', style: 'primary', action: { type: 'done' } },
  { type: 'button', id: 'later', label: 'Later', style: 'secondary', action: { type: 'close' } },
];
const modal = (more: Partial<Modal> = {}): Modal => ({ format: 'modal', size: 'medium', dismissible: true, blocks, ...more });
const banner = (more: Partial<Banner> = {}): Banner => ({ format: 'banner', position: 'top', mode: 'push', color: 'info', dismissible: true, blocks, ...more });

const dialog = (page: Page) => page.locator('#fnara-overlay-root').getByRole('dialog');
const bar = (page: Page) => page.locator('#fnara-banner-root').getByRole('region');
const close = (page: Page) => page.getByRole('button', { name: 'Close', exact: true }).click();
const top = (page: Page, selector: string) => page.locator(selector).evaluate((element) => Math.round(element.getBoundingClientRect().top));
const height = async (page: Page) => Math.ceil((await bar(page).boundingBox())!.height);

/** Opens a page with only this announcement, and with styles and content added before the SDK draws. */
async function open(page: Page, content: AnnouncementContent, { path = '/projects', css = '', html = '', endsAt }: { path?: string; css?: string; html?: string; endsAt?: string } = {}) {
  const flow = release.flows.find((entry): entry is AnnouncementFlow => entry.type === 'announcement')!;
  const targeting = { ...flow.targeting };
  delete targeting.startsAt;
  delete targeting.endsAt;
  const mine = { ...flow, targeting: { ...targeting, repeat: 'until', ...(endsAt && { endsAt }) }, content };
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows: [mine] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.addInitScript(
    ([styles, extra]) => {
      addEventListener('DOMContentLoaded', () => {
        if (styles) {
          const sheet = new CSSStyleSheet();
          sheet.replaceSync(styles);
          document.adoptedStyleSheets = [sheet];
        }
        if (extra) document.body.insertAdjacentHTML('beforeend', extra);
      });
    },
    [css, html] as const,
  );
  await page.goto(path);
}

/** Nothing is left: no element, no style, and the page is where it was. */
async function expectNoTrace(page: Page) {
  await expect(page.locator('#fnara-overlay-root,#fnara-banner-root')).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull();
  expect(await page.locator('body [style]').count()).toBe(0);
  await page.getByRole('heading', { level: 1 }).click();
}

for (const [size, width] of [['small', 380], ['medium', 460], ['large', 640]] as const) {
  test(`a ${size} message is in the center, and keeps the keyboard and the mouse`, async ({ page }) => {
    await open(page, modal({ size }));
    await expect(dialog(page)).toHaveAccessibleName('Planned work');
    await expect(dialog(page)).toHaveAccessibleDescription(/away on Sunday/);
    await expect(dialog(page)).toBeFocused();
    const box = (await dialog(page).boundingBox())!;
    const view = page.viewportSize()!;
    expect(box.width).toBe(width);
    expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(1);
    expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(1);
    for (let i = 0; i < 8; i++) {
      await page.keyboard.press(i < 5 ? 'Tab' : 'Shift+Tab');
      expect(await page.evaluate(() => ['BODY', 'DIV'].includes(document.activeElement!.tagName))).toBe(true);
    }
    await expect(page.getByTestId('new-project').click({ timeout: 300 })).rejects.toThrow();
    await close(page);
    await expectNoTrace(page);
  });
}

test('Escape closes a message, and the focus goes back', async ({ page }) => {
  await page.goto('/home');
  // The tour of the example release.
  await expect(dialog(page)).toBeVisible();
  await close(page);
  const opener = page.getByRole('button', { name: 'Announcement' });
  await opener.focus();
  await page.keyboard.press('Enter');
  await expect(dialog(page)).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(dialog(page)).toHaveCount(0);
  await expect(opener).toBeFocused();
});

test('a message that cannot be closed stays until one of its buttons is used', async ({ page }) => {
  await open(page, modal({ dismissible: false }));
  await expect(dialog(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
  for (let i = 0; i < 4; i++) await page.keyboard.press('Escape');
  await page.waitForTimeout(500);
  await expect(dialog(page)).toBeVisible();
  expect(await dialog(page).evaluate((element) => element.matches(':modal'))).toBe(true);
  await page.getByRole('button', { name: 'Got it' }).click();
  await expectNoTrace(page);
});

test('a long message scrolls inside a small window', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 500 });
  await open(page, modal({ size: 'large', blocks: [...Array.from({ length: 30 }, (_, i): Block => ({ type: 'text', id: `t${i}`, text: `Line ${i}` })), blocks[2]!] }));
  await expect(dialog(page)).toBeInViewport({ ratio: 1 });
  await page.getByRole('button', { name: 'Got it' }).click();
  await expectNoTrace(page);
});

for (const position of ['top', 'bottom'] as const) {
  test(`a banner over the page at the ${position} leaves the page as it is`, async ({ page }) => {
    await open(page, banner({ position, mode: 'over' }));
    await expect(bar(page)).toHaveAccessibleName('Planned work');
    const box = (await bar(page).boundingBox())!;
    expect(box).toMatchObject({ x: 0, width: page.viewportSize()!.width });
    expect(Math.round(position === 'top' ? box.y : page.viewportSize()!.height - box.y - box.height)).toBe(0);
    expect(await top(page, 'body > header')).toBe(0);
    await close(page);
    await expectNoTrace(page);
  });

  test(`a banner that pushes at the ${position} makes room, also when the window gets narrow`, async ({ page }) => {
    await open(page, banner({ position }), { html: '<div style="height:2000px"></div><p id="last" class="last">Last</p>', css: '.last{margin:0}' });
    await expect(bar(page)).toBeVisible();
    const before = await height(page);
    const room = async () => {
      if (position === 'top') return top(page, 'body > header');
      return page.evaluate(() => {
        scrollTo(0, 1e6);
        return Math.round(innerHeight - document.querySelector('#last')!.getBoundingClientRect().bottom);
      });
    };
    await expect.poll(room).toBe(before);
    await page.setViewportSize({ width: 320, height: 700 });
    await expect.poll(() => height(page)).toBeGreaterThan(before);
    await expect.poll(async () => (await room()) - (await height(page))).toBe(0);
  });
}

const FIXED = `body>header{position:fixed;top:0;left:0;right:0;background:#fff}main{margin-top:80px}
  #side{position:fixed;top:70px;left:0;width:60px;bottom:0}#chat{position:fixed;right:10px;bottom:10px;width:50px;height:50px}
  #veil{position:fixed;inset:0;pointer-events:none}#menu{position:fixed;left:300px;width:80px}
  #box{height:100px;overflow:auto}#inner{position:sticky;top:0}#sticky{position:sticky;top:60px}`;
const PARTS = `<div id="side">Side</div><div id="chat">Chat</div><div id="veil"></div><div id="menu">Menu</div>
  <div id="box"><div id="inner">Inner</div><div style="height:500px"></div></div><div id="sticky">Sticky</div><div style="height:3000px"></div>`;

test('a banner that pushes moves a fixed header and what is fixed below it, and nothing else', async ({ page }) => {
  await open(page, banner(), { css: FIXED, html: PARTS });
  await page.locator('#menu').evaluate((element) => (element.style.top = '200px'));
  await expect(bar(page)).toBeVisible();
  const pushed = await height(page);
  await expect.poll(() => top(page, 'body > header')).toBe(pushed);
  expect(await top(page, '#side')).toBe(70 + pushed);
  // Put there by a script, behind a dialog, at the other edge, or in a box of its own.
  expect(await top(page, '#menu')).toBe(200);
  expect(await top(page, '#veil')).toBe(0);
  expect(await top(page, '#chat')).toBe(page.viewportSize()!.height - 60);
  expect((await top(page, '#inner')) - (await top(page, '#box'))).toBe(0);
  await page.evaluate(() => scrollTo(0, 1500));
  await expect.poll(() => top(page, 'body > header')).toBe(pushed);
  await expect.poll(() => top(page, '#sticky')).toBe(60 + pushed);

  await page.evaluate(() => scrollTo(0, 0));
  await close(page);
  await expect(page.locator('#fnara-banner-root')).toHaveCount(0);
  expect(await top(page, 'body > header')).toBe(0);
  expect(await top(page, '#side')).toBe(70);
  for (const id of ['side', 'chat', 'sticky', 'inner']) expect(await page.locator(`#${id}`).getAttribute('style')).toBeNull();
  expect(await page.evaluate(() => document.documentElement.getAttribute('style'))).toBeNull();
});

test('a banner that pushes moves a header that is fixed or added later', async ({ page }) => {
  await open(page, banner(), { css: '.stuck{position:fixed;top:0;left:0;right:0}#late{position:fixed;top:0;left:0;right:0;height:20px}', html: '<div style="height:3000px"></div>' });
  await expect(bar(page)).toBeVisible();
  const pushed = await height(page);
  const header = page.locator('body > header');
  await header.evaluate((element) => element.classList.add('stuck'));
  await expect.poll(() => top(page, 'body > header')).toBe(pushed);
  await header.evaluate((element) => element.classList.remove('stuck'));
  await expect.poll(() => header.getAttribute('style')).toBeNull();
  await page.evaluate(() => document.body.insertAdjacentHTML('beforeend', '<div id="late">Late</div>'));
  await expect.poll(() => top(page, '#late')).toBe(pushed);
});

test('a page as high as the window does not begin to scroll', async ({ page }) => {
  await open(page, banner(), { css: 'html,body{height:100%}body{display:flex;flex-direction:column;overflow:hidden}main{flex:1;overflow:auto}' });
  await expect(bar(page)).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBe(0);
  expect(await page.evaluate(() => Math.round(document.body.getBoundingClientRect().bottom - innerHeight))).toBe(0);
});

test('a banner without a close button has none, and goes away at its end date', async ({ page }) => {
  await open(page, banner({ dismissible: false }), { endsAt: new Date(Date.now() + 4000).toISOString() });
  await expect(bar(page)).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close', exact: true })).toHaveCount(0);
  await expect(page.locator('#fnara-banner-root')).toHaveCount(0, { timeout: 8000 });
  await expectNoTrace(page);
});

test('a banner stays while a single-page app changes its page', async ({ page }) => {
  await open(page, banner());
  await expect(bar(page)).toBeVisible();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await expect(bar(page)).toHaveCount(1);
  expect(await top(page, 'body > header')).toBe(await height(page));
});

test('a message and a tour do not start over each other', async ({ page }) => {
  // Without limits on how often guides start. Both are for this page, and the tour waits two seconds.
  const flows = release.flows.filter(({ id }) => ['welcome-tour', 'dark-mode-news'].includes(id)).map((flow) => {
    const targeting = { ...flow.targeting };
    delete targeting.startsAt;
    delete targeting.endsAt;
    return { ...flow, targeting };
  });
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, frequency: {}, flows }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto('/home');
  await expect(dialog(page)).toHaveAccessibleName('Dark mode is here');
  await page.waitForTimeout(2500);
  await expect(dialog(page)).toHaveCount(1);
  await expect(dialog(page)).toHaveAccessibleName('Dark mode is here');
  await close(page);
  await page.reload();
  await expect(dialog(page)).toHaveAccessibleName('Welcome to User Guider');
});

const looks: [string, AnnouncementContent][] = [
  ['message', modal()],
  ...(['brand', 'info', 'success', 'warning', 'danger'] as const).map((color): [string, AnnouncementContent] => [`${color} banner`, banner({ color })]),
];
for (const path of ['/projects', '/ar', '/strict']) {
  for (const [name, content] of path === '/projects' ? looks : [looks[0]!, looks[4]!]) {
    test(`axe finds nothing and no policy breaks: ${name} on ${path}`, async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await open(page, content, { path });
      const shown = content.format === 'modal' ? dialog(page) : bar(page);
      await expect(shown).toBeVisible();
      await expect(shown).toHaveCSS('opacity', '1');
      const { violations } = await new AxeBuilder({ page }).include(content.format === 'modal' ? '#fnara-overlay-root' : '#fnara-banner-root').analyze();
      expect(violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)])).toEqual([]);
      expect(problems).toEqual([]);
    });
  }
}

test('a message shows in one tab at a time, a banner in every tab', async ({ page, context }) => {
  for (const [content, times] of [[modal(), 0], [banner(), 1]] as const) {
    await page.unrouteAll();
    await page.evaluate(() => localStorage.clear()).catch(() => undefined);
    await open(page, content);
    const shown = (tab: Page) => (content.format === 'modal' ? dialog(tab) : bar(tab));
    await expect(shown(page)).toBeVisible();
    const other = await context.newPage();
    await open(other, content);
    await other.waitForTimeout(500);
    await expect(shown(other)).toHaveCount(times);
    await other.close();
  }
});

test('a message comes back at once on the next page of a single-page app', async ({ page }) => {
  await open(page, modal());
  await expect(dialog(page)).toBeVisible();
  for (const path of ['/calendar', '/settings/team', '/projects']) {
    await page.evaluate((to) => history.pushState(null, '', to), path);
    await page.waitForTimeout(300);
    await expect(dialog(page)).toHaveCount(1);
  }
});
