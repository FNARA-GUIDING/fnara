import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { ChecklistFlow, Release } from '@fnara/contracts';
import { expect, test, type Page } from '@playwright/test';

const release = fixture as Release;
const list = release.flows.find((flow): flow is ChecklistFlow => flow.type === 'checklist')!;
const tour = release.flows.find((flow) => flow.type === 'tour')!;

const overlay = (page: Page) => page.locator('#fnara-overlay-root');
const launcher = (page: Page) => overlay(page).getByRole('button', { name: /^(Get started|ابدأ هنا) .*4/ });
const card = (page: Page) => overlay(page).getByRole('dialog', { name: /^(Get started|ابدأ هنا)$/ });
const item = (page: Page, name: string) => card(page).getByRole('listitem').filter({ hasText: name });
const done = (page: Page, n: number) => expect(launcher(page)).toHaveAccessibleName(`Get started ${n} of 4 done`);
const start = (page: Page, id: string) => page.evaluate((flow) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(flow), id);

/** The example checklist, with the tour started only by hand, and nothing else. */
async function open(page: Page, { path = '/projects', content = {}, targeting = {} }: { path?: string; content?: Partial<ChecklistFlow['content']>; targeting?: Partial<ChecklistFlow['targeting']> } = {}) {
  const flows = [
    { ...tour, targeting: { ...tour.targeting, trigger: { type: 'manual' } } },
    { ...list, targeting: { ...list.targeting, ...targeting }, content: { ...list.content, ...content } },
  ];
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows }, headers: { 'access-control-allow-origin': '*' } }));
  await page.goto(path);
}

test('an item is ticked although its event came before the list was opened', async ({ page }) => {
  await open(page, { path: '/settings/team' });
  await done(page, 0);
  await expect(card(page)).toHaveCount(0);
  await page.getByRole('button', { name: 'Invite a teammate' }).first().click();
  await done(page, 1);
  await launcher(page).click();
  await expect(item(page, 'Invite a teammate')).toContainText('Done');
  await expect(item(page, 'Create a project')).not.toContainText('Done');
  await page.reload();
  await done(page, 1);
});

test('an item is ticked although its event came before the list was ever shown', async ({ page }) => {
  await open(page, { path: '/settings/team', targeting: { pages: [{ op: 'path_is', value: '/calendar', join: 'and' }] } });
  await page.waitForLoadState('networkidle');
  await page.getByRole('button', { name: 'Invite a teammate' }).click();
  await expect(overlay(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Calendar' }).click();
  await done(page, 1);
});

test('the whole list: a click, an event, a guide and an element, then the message', async ({ page }) => {
  // The docs of the example are not a real website.
  await page.context().route('https://docs.example.com/**', (route) => route.fulfill({ body: 'Docs' }));
  await open(page, { path: '/home' });
  await launcher(page).click();
  const popup = page.waitForEvent('popup');
  await card(page).getByRole('button', { name: /Read the docs/ }).click();
  await (await popup).close();
  await done(page, 1);

  await page.getByTestId('new-project').click();
  await done(page, 2);

  // A guide has the screen for itself.
  await card(page).getByRole('button', { name: /Take the tour/ }).click();
  await expect(overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' })).toBeVisible();
  await expect(card(page)).toHaveCount(0);
  await overlay(page).getByRole('dialog', { name: 'Welcome to User Guider' }).getByRole('button', { name: 'Close' }).click();
  await done(page, 2);
  await page.evaluate(() => {
    const key = 'fnara:pk_demo_local:progress';
    const progress = JSON.parse(localStorage.getItem(key)!);
    progress.flows['welcome-tour'].state = 'completed';
    localStorage.setItem(key, JSON.stringify(progress));
  });
  await page.reload();
  await done(page, 3);

  await launcher(page).click();
  await card(page).getByRole('button', { name: /Invite a teammate/ }).click();
  await expect(page).toHaveURL('/settings/team');
  await done(page, 3);
  await page.getByRole('button', { name: 'Invite a teammate', exact: true }).click();
  // With the list closed: it opens to say so.
  await expect(card(page)).toContainText('Well done! You know the basics.');
  await card(page).getByRole('button', { name: 'Close' }).click();
  await expect(overlay(page)).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(overlay(page)).toHaveCount(0);
});

test('works with the keyboard alone', async ({ page }) => {
  await open(page);
  await launcher(page).focus();
  await expect(launcher(page)).toHaveAttribute('aria-expanded', 'false');
  await page.keyboard.press('Enter');
  await expect(card(page)).toBeFocused();
  await expect(launcher(page)).toHaveAttribute('aria-expanded', 'true');
  await expect(card(page).getByRole('progressbar')).toHaveAttribute('aria-valuetext', '0 of 4 done');
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button', { name: 'Close' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(card(page).getByRole('button', { name: /Take the tour/ })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(card(page)).toHaveCount(0);
  await expect(launcher(page)).toBeFocused();
  // An item with nothing to click is no button.
  await page.keyboard.press('Enter');
  await expect(card(page).getByRole('button', { name: /Create a project/ })).toHaveCount(0);
});

test('hidden by the person it stays away, until something opens it again', async ({ page }) => {
  await open(page);
  await launcher(page).click();
  await card(page).getByRole('button', { name: 'Hide this list' }).click();
  await expect(overlay(page)).toHaveCount(0);
  await page.reload();
  await page.waitForTimeout(500);
  await expect(overlay(page)).toHaveCount(0);
  // As the resource center does.
  await start(page, list.id);
  await expect(card(page)).toBeFocused();
});

test('opens when something asks for it while its button is on the page', async ({ page }) => {
  await open(page);
  await expect(launcher(page)).toBeVisible();
  await start(page, list.id);
  await expect(card(page)).toBeFocused();
  await start(page, list.id);
  await expect(card(page)).toBeVisible();
  await expect(launcher(page)).toHaveCount(1);
});

test('stays open while a single-page app changes its page', async ({ page }) => {
  await open(page);
  await launcher(page).click();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Calendar');
  await page.waitForTimeout(400);
  await expect(card(page)).toBeVisible();
  await expect(launcher(page)).toHaveCount(1);
});

for (const corner of ['bottom-left', 'bottom-right'] as const) {
  test(`goes above the button of the resource center in the ${corner} corner`, async ({ page }) => {
    await open(page, { content: { corner } });
    const box = async () => (await launcher(page).boundingBox())!;
    const { width, height } = page.viewportSize()!;
    const alone = await box();
    expect(Math.round(height - alone.y - alone.height)).toBe(16);
    expect(Math.round(corner === 'bottom-left' ? alone.x : width - alone.x - alone.width)).toBe(16);
    // Stands in for the resource center, which is not built yet. It marks its button the same way.
    await page.evaluate((where) => {
      const other = document.createElement('div');
      other.dataset['corner'] = where;
      other.style.cssText = `position:fixed;bottom:16px;${where === 'bottom-left' ? 'left' : 'right'}:16px`;
      other.append(Object.assign(document.createElement('button'), { textContent: 'Help', id: 'help' }));
      document.querySelector('#fnara-overlay-root')!.shadowRoot!.prepend(other);
    }, corner);
    const help = (await page.locator('#help').boundingBox())!;
    await expect.poll(async () => (await box()).y + (await box()).height).toBeLessThan(help.y);
    await launcher(page).click();
    await page.locator('#help').click();
    await expect(card(page)).toBeInViewport({ ratio: 1 });
  });
}

for (const corner of ['bottom-left', 'bottom-right'] as const) {
  test(`the button stays where it is when the list opens in the ${corner} corner, also right to left`, async ({ page }) => {
    for (const path of ['/projects', '/ar']) {
      await open(page, { path, content: { corner } });
      const before = (await launcher(page).boundingBox())!;
      await launcher(page).click();
      await expect(card(page)).toBeVisible();
      expect(await launcher(page).boundingBox()).toEqual(before);
      const box = (await card(page).boundingBox())!;
      expect(Math.round(corner === 'bottom-left' ? box.x : page.viewportSize()!.width - box.x - box.width)).toBe(16);
      await page.unrouteAll();
    }
  });
}

test('another tab ticks it off here too', async ({ page, context }) => {
  await open(page);
  const other = await context.newPage();
  await open(other, { path: '/settings/team' });
  await other.getByRole('button', { name: 'Invite a teammate' }).first().click();
  await done(other, 1);
  await done(page, 1);
});

test('fits a small phone', async ({ page }) => {
  await page.setViewportSize({ width: 320, height: 480 });
  await open(page);
  await launcher(page).click();
  await expect(card(page)).toBeInViewport({ ratio: 1 });
  await expect(launcher(page)).toBeInViewport({ ratio: 1 });
});

for (const path of ['/projects', '/ar', '/strict']) {
  test(`axe finds nothing and no policy breaks on ${path}`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await open(page, { path });
    const axe = async () =>
      (await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze()).violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)]);
    await expect(launcher(page)).toBeVisible();
    expect(await axe()).toEqual([]);
    await page.evaluate(() => (window as unknown as { Fnara: { track(name: string): void } }).Fnara.track('teammate_invited'));
    await launcher(page).click();
    await expect(card(page)).toHaveCSS('opacity', '1');
    expect(await axe()).toEqual([]);
    expect(problems).toEqual([]);
  });
}
