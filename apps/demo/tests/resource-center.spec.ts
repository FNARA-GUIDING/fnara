import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { ChecklistFlow, Release, ResourceCenterFlow, ResourceSection } from '@fnara/contracts';
import { expect, test, type Page } from '@playwright/test';

const release = fixture as Release;
const center = release.flows.find((flow): flow is ResourceCenterFlow => flow.type === 'resource_center')!;
const list = release.flows.find((flow): flow is ChecklistFlow => flow.type === 'checklist')!;
const tour = release.flows.find((flow) => flow.type === 'tour')!;
const contactBy = (action: Extract<ResourceSection, { type: 'contact' }>['action']): ResourceSection => ({ type: 'contact', id: 'contact', title: 'Contact', buttonLabel: 'Chat with us', action });

const overlay = (page: Page) => page.locator('#fnara-overlay-root');
const help = (page: Page) => overlay(page).getByRole('button', { name: 'Help', exact: true });
const panel = (page: Page) => overlay(page).getByRole('dialog', { name: 'Help center' });
const tab = (page: Page, name: string) => panel(page).getByRole('tab', { name });
const start = (page: Page, id: string) => page.evaluate((flow) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(flow), id);
const panelFileRan = (page: Page) => page.evaluate(() => 'resource_panel' in ((window as { FnaraParts?: object }).FnaraParts ?? {}));

/** The example resource center. The tour and the checklist only start when something asks for them. */
async function open(page: Page, { path = '/projects', content = {}, checklist = 'manual' }: { path?: string; content?: Partial<ResourceCenterFlow['content']>; checklist?: 'manual' | 'page_load' } = {}) {
  const flows = [
    { ...tour, targeting: { ...tour.targeting, trigger: { type: 'manual' } } },
    { ...list, targeting: { ...list.targeting, trigger: { type: checklist } } },
    { ...center, content: { ...center.content, ...content } },
  ];
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(path);
}

test('the panel is loaded when the button is pressed, and again after it failed', async ({ page }) => {
  await open(page);
  await expect(help(page)).toHaveAttribute('aria-expanded', 'false');
  expect(await panelFileRan(page)).toBe(false);
  await page.route('**/fnara-resource-panel.js', (route) => route.abort(), { times: 1 });
  await help(page).click();
  await expect(help(page)).not.toHaveAttribute('aria-busy');
  await expect(panel(page)).toHaveCount(0);
  await help(page).click();
  await expect(panel(page)).toBeFocused();
  await expect(help(page)).toHaveAttribute('aria-expanded', 'true');
  await help(page).click();
  await expect(panel(page)).toHaveCount(0);
});

test('a guide starts from it, and a paused one is not in it', async ({ page }) => {
  await open(page, { path: '/home' });
  await help(page).click();
  // The survey is not in this release.
  await expect(panel(page).getByRole('listitem')).toHaveCount(1);
  await panel(page).getByRole('button', { name: 'Take the tour' }).click();
  await expect(panel(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' })).toBeVisible();
});

test('sections without anything to show are left out, and one alone has no tabs', async ({ page }) => {
  const sections = center.content.sections.filter(({ type }) => type !== 'checklist' && type !== 'flows' && type !== 'contact');
  await open(page, { content: { sections } });
  await help(page).click();
  await expect(panel(page).getByRole('tab')).toHaveCount(0);
  await expect(panel(page).getByRole('heading', { level: 3 })).toHaveText(['Links']);
});

test('without anything to show there is no button', async ({ page }) => {
  await open(page, { content: { sections: [{ type: 'flows', id: 'a', title: 'A', items: [{ id: 'x', flowId: 'paused', title: 'X' }] }] } });
  await page.waitForTimeout(500);
  await expect(overlay(page)).toHaveCount(0);
});

test('says how far the checklist is, also while it is open, and opens it', async ({ page }) => {
  await open(page, { path: '/settings/team' });
  await help(page).click();
  await tab(page, 'First tasks').click();
  const line = panel(page).getByRole('button', { name: /Get started/ });
  await expect(line).toContainText('0 of 4 done');
  await page.getByRole('button', { name: 'Invite a teammate' }).click();
  await expect(line).toContainText('1 of 4 done');
  await line.click();
  await expect(panel(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('dialog', { name: 'Get started' })).toBeFocused();
});

test('brings back a checklist that the person hid', async ({ page }) => {
  await open(page, { checklist: 'page_load' });
  const checklist = overlay(page).getByRole('dialog', { name: 'Get started' });
  await overlay(page).getByRole('button', { name: /^Get started/ }).click();
  await checklist.getByRole('button', { name: 'Hide this list' }).click();
  await expect(checklist).toHaveCount(0);
  await help(page).click();
  await tab(page, 'First tasks').click();
  await panel(page).getByRole('button', { name: /Get started/ }).click();
  await expect(checklist).toBeVisible();
});

test('its button is the lowest in the corner, and its panel lies over the checklist', async ({ page }) => {
  await open(page, { checklist: 'page_load' });
  const launcher = overlay(page).getByRole('button', { name: /^Get started/ });
  await expect(help(page)).toBeVisible();
  await expect(launcher).toBeVisible();
  const bottom = page.viewportSize()!.height;
  await expect.poll(async () => { const { y, height } = (await help(page).boundingBox())!; return Math.round(bottom - y - height); }).toBe(16);
  await expect.poll(async () => { const { y, height } = (await launcher.boundingBox())!; return y + height < (await help(page).boundingBox())!.y; }).toBe(true);
  await help(page).click();
  // Playwright refuses to click what is covered.
  await tab(page, 'Links').click();
  await expect(panel(page)).toBeInViewport({ ratio: 1 });
  const covered = await launcher.evaluate((element) => {
    const { x, y, width, height } = element.getBoundingClientRect();
    const top = (element.getRootNode() as ShadowRoot).elementFromPoint(x + width / 2, y + height / 2);
    return !!top?.closest('.panel');
  });
  expect(covered).toBe(true);
});

test('links are links', async ({ page }) => {
  await page.context().route('https://status.example.com/**', (route) => route.fulfill({ body: 'All fine' }));
  await open(page);
  await help(page).click();
  await tab(page, 'Links').click();
  const link = panel(page).getByRole('link', { name: 'Status page' });
  await expect(link).toHaveAttribute('href', 'https://status.example.com');
  const popup = page.waitForEvent('popup');
  await link.click();
  await expect((await popup).locator('body')).toHaveText('All fine');
  await expect(panel(page)).toBeVisible();
});

test('contact: an email, or an event that the site listens for', async ({ page }) => {
  await open(page);
  await help(page).click();
  await tab(page, 'Still need help?').click();
  await expect(panel(page)).toContainText('We answer within a day.');
  await expect(panel(page).getByRole('link', { name: 'Write to us' })).toHaveAttribute('href', 'mailto:support@example.com');
  await page.unrouteAll();

  await page.evaluate(() => localStorage.clear());
  await open(page, { content: { sections: [contactBy({ type: 'event', name: 'open-chat' })] } });
  await page.evaluate(() => addEventListener('open-chat', () => (document.title = 'Chat is open')));
  await help(page).click();
  await panel(page).getByRole('button', { name: 'Chat with us' }).click();
  await expect(page).toHaveTitle('Chat is open');
  await expect(panel(page)).toHaveCount(0);
});

test('works with the keyboard alone', async ({ page }) => {
  await open(page);
  await help(page).focus();
  await page.keyboard.press('Enter');
  await expect(panel(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(tab(page, 'Guides')).toBeFocused();
  await page.keyboard.press('ArrowLeft');
  await expect(tab(page, 'Still need help?')).toBeFocused();
  await expect(panel(page).getByRole('link', { name: 'Write to us' })).toBeVisible();
  await page.keyboard.press('ArrowRight');
  await page.keyboard.press('ArrowRight');
  await expect(tab(page, 'First tasks')).toHaveAttribute('aria-selected', 'true');
  await page.keyboard.press('Tab');
  await expect(panel(page).getByRole('button', { name: /Get started/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(panel(page)).toHaveCount(0);
  await expect(help(page)).toBeFocused();
});

test('stays open on its tab while a single-page app changes its page', async ({ page }) => {
  await open(page);
  await help(page).click();
  await tab(page, 'Links').click();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.waitForTimeout(400);
  await expect(tab(page, 'Links')).toHaveAttribute('aria-selected', 'true');
  await expect(help(page)).toHaveCount(1);
});

test('Fnara.start opens the panel, also when its button is there already', async ({ page }) => {
  await open(page);
  await expect(help(page)).toBeVisible();
  await start(page, center.id);
  await expect(panel(page)).toBeFocused();
  await expect(help(page)).toHaveCount(1);
});

test('counts as seen when it is opened, and tells what was clicked', async ({ page, request, baseURL }) => {
  const sent = async () => {
    const all = (await (await request.get(`${baseURL!.replace('localhost', '127.0.0.1')}/received`)).json()) as { path: string; body: { person: { id: string }; events?: { type: string; flowId?: string; sectionId?: string; itemId?: string }[] } }[];
    return all.filter(({ body }) => body.person.id === me).flatMap(({ body }) => body.events ?? []).filter(({ flowId }) => flowId === center.id).map(({ type, sectionId, itemId }) => [type, sectionId, itemId]);
  };
  const me = `reader-${Math.random()}`;
  await open(page, { path: '/home' });
  await page.evaluate((id) => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify(id), me);
  await expect(help(page)).toBeVisible();
  await help(page).click();
  await panel(page).getByRole('button', { name: 'Take the tour' }).click();
  await overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' }).getByRole('button', { name: 'Close' }).click();
  await help(page).click();
  await tab(page, 'First tasks').click();
  await panel(page).getByRole('button', { name: /Get started/ }).click();
  await page.goto('about:blank');
  await expect.poll(sent).toEqual([
    ['guide_shown', undefined, undefined],
    ['resource_clicked', 'guides', 'tour'],
    ['guide_shown', undefined, undefined],
    ['resource_clicked', 'tasks', undefined],
  ]);
});

test('the close button covers no text, also when a title runs the other way', async ({ page }) => {
  for (const path of ['/projects', '/ar']) {
    await open(page, { path });
    await help(page).click();
    const [title, close] = await Promise.all([
      panel(page).getByRole('heading', { name: 'Help center' }).boundingBox(),
      panel(page).getByRole('button').first().boundingBox(),
    ]);
    expect(title!.x + title!.width <= close!.x || close!.x + close!.width <= title!.x).toBe(true);
    await page.unrouteAll();
  }
});

test.describe('on a phone', () => {
  test.use({ viewport: { width: 320, height: 568 } });

  test('it is the whole screen, keeps the focus, and gives it back', async ({ page }) => {
    await open(page);
    await help(page).click();
    expect(await panel(page).boundingBox()).toEqual({ x: 0, y: 0, width: 320, height: 568 });
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Tab');
      expect(await page.evaluate(() => document.activeElement === document.body || document.activeElement?.id === 'fnara-overlay-root')).toBe(true);
    }
    await page.keyboard.press('Escape');
    await expect(panel(page)).toHaveCount(0);
    await expect(help(page)).toBeFocused();
    // What the back button of a phone does: the browser closes the dialog by itself.
    await help(page).click();
    await panel(page).evaluate((dialog: HTMLDialogElement) => dialog.close());
    await expect(help(page)).toBeFocused();
    await expect(help(page)).toHaveAttribute('aria-expanded', 'false');
    await help(page).click();
    await expect(panel(page)).toBeVisible();
  });
});

for (const path of ['/projects', '/ar', '/strict']) {
  for (const tabs of [true, false]) {
    test(`axe finds nothing and no policy breaks on ${path} ${tabs ? 'with' : 'without'} tabs`, async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await open(page, { path, content: { tabs } });
      const axe = async () =>
        (await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze()).violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)]);
      await help(page).click();
      await expect(panel(page)).toHaveCSS('opacity', '1');
      expect(await axe()).toEqual([]);
      if (tabs) {
        for (const each of await panel(page).getByRole('tab').all()) {
          await each.click();
          await expect(each).toHaveAttribute('aria-selected', 'true');
          expect(await axe()).toEqual([]);
        }
      }
      expect(problems).toEqual([]);
    });
  }
}
