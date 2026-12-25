import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { at, Backend, guides, tidemark } from './backend';

/** "Pick on your site" at the trigger: the dashboard opens the site with a link, and takes what the studio saved. */

const id = '00000000-0000-0000-0000-0000000000a1';
const app = 'https://app.tidemark.example';
const TOKEN = 'T0k3nT0k3nT0k3nT0k3nT0k3nT0k3nT0k3nT0k3nT0k';
const nothing = { selectors: [] as unknown[], grade: 'missing' };
const newTrip = { selectors: [{ kind: 'role', value: 'button', name: 'New trip' }, { kind: 'css', value: '#new-trip' }], grade: 'stable' };

interface Targeting {
  trigger: { type: string; element?: typeof nothing };
  delaySeconds: number;
}

class StudioBackend extends Backend {
  allowed = [app];
  /** Requests for a link, with the element that the saved draft had then. */
  readonly links: { body: { pageUrl: string; slot: unknown }; saved: unknown }[] = [];
  /** The link is refused with this answer. */
  refusal?: { status: number; json: unknown };
  /** Saves of the draft wait for this. */
  held?: Promise<void>;
  /** How often the guide itself was asked for. */
  looks = 0;

  targeting = () => this.guides[0]!.draft['targeting'] as Targeting;

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    await page.route(/\/v1\/projects\/[^/]+\/websites$/, (route) => route.fulfill({ json: { allowed: this.allowed.map((origin) => ({ origin, createdAt: '2026-01-01T00:00:00Z' })), turnedAway: [] } }));
    await page.route(/\/v1\/projects\/[^/]+\/guides\/[^/]+(\/(draft|studio-links))?$/, (route) => this.studio(route));
    // The website, also for the tab that opens.
    await page.context().route(`${app}/**`, (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Tidemark</title><h1>Trips</h1>' }));
    return this;
  }

  /** What the studio's save does: only the element, in the latest draft. */
  pick(element: unknown = newTrip): void {
    const found = this.guides[0]!;
    found.draft = { ...found.draft, targeting: { ...this.targeting(), trigger: { ...this.targeting().trigger, element } } };
    found.revision++;
  }

  private async studio(route: Route): Promise<void> {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    if (request.method() === 'GET') this.looks++;
    if (path.endsWith('/draft')) await this.held;
    if (!path.endsWith('/studio-links')) return route.fallback();
    this.links.push({ body: request.postDataJSON(), saved: structuredClone(this.targeting().trigger.element) });
    if (this.refusal) return route.fulfill(this.refusal);
    return route.fulfill({ status: 201, json: { url: `${request.postDataJSON().pageUrl}#fnara-studio=${TOKEN}` } });
  }
}

const open = async (page: Page, change: (backend: StudioBackend) => void = () => undefined, element: unknown = nothing) => {
  const backend = await new StudioBackend().signIn(page);
  backend.guides = guides();
  const found = backend.guides[0]!;
  found.draft = { ...found.draft, targeting: { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'click', element }, repeat: 'once', delaySeconds: 0, priority: 50 } };
  change(backend);
  await page.goto(at(tidemark, `guides/${id}/audience`));
  await expect(page.getByTestId('summary')).toBeVisible();
  return backend;
};

const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const waiting = (page: Page) => page.getByText('Waiting for your pick.');
const saved = (page: Page) => page.getByRole('status').filter({ hasText: /^Saved/ });
/** The person comes back to the dashboard. */
const comeBack = (page: Page) => page.evaluate(() => void dispatchEvent(new Event('focus')));

/** With a paused clock the page only draws when time moves: in steps far shorter than the autosave's wait. */
const drawn = (page: Page, check: () => Promise<void>) =>
  expect(async () => {
    await page.clock.runFor(20);
    await check();
  }).toPass();

async function openSite(page: Page, path = '/trips') {
  await button(page, 'Pick on your site').click();
  await page.getByLabel('Page', { exact: true }).fill(path);
  const popup = page.waitForEvent('popup');
  await button(page, 'Open in a new tab').click();
  return popup;
}

test('opens the site with a link, and takes the pick when the person comes back', async ({ page }) => {
  const console: string[] = [];
  page.on('console', (message) => console.push(message.text()));
  const backend = await open(page);
  const tab = await openSite(page);
  await tab.waitForURL(`${app}/trips#fnara-studio=${TOKEN}`);
  expect(backend.links).toEqual([{ body: { pageUrl: `${app}/trips`, slot: { kind: 'trigger' } }, saved: nothing }]);
  // No way back to the dashboard, and the token is nowhere in it.
  expect(await tab.evaluate(() => window.opener)).toBeNull();
  expect(await tab.evaluate(() => document.referrer)).not.toContain(TOKEN);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage, location.href, history.state]) + document.body.innerHTML)).not.toContain(TOKEN);
  expect(console.join()).not.toContain(TOKEN);
  await expect(page.getByRole('status').filter({ hasText: 'Waiting for your pick.' })).toBeVisible();
  await expect(button(page, 'Pick on your site')).toBeFocused();

  backend.pick();
  await comeBack(page);
  await expect(page.getByText('the “New trip” button', { exact: true })).toBeVisible();
  await expect(page.getByText('It should stay easy to find.')).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await expect(button(page, 'Pick again on your site')).toBeVisible();
  await expect(saved(page)).toBeVisible();

  await button(page, 'Undo').click();
  await expect.poll(() => backend.targeting().trigger.element).toEqual(nothing);
});

test('asks for the link only when the changes are saved', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void (it.held = new Promise((resolve) => (go = resolve))));
  const sent = page.waitForRequest((request) => request.method() === 'PUT');
  await page.getByLabel('Priority').fill('60');
  await page.getByLabel('Priority').press('Tab');
  await openSite(page);
  await sent;
  await expect(button(page, 'Opening…')).toBeVisible();
  expect(backend.links).toEqual([]);
  go();
  await expect(waiting(page)).toBeVisible();
  expect(backend.links).toHaveLength(1);
  expect(backend.targeting()).toMatchObject({ priority: 60 });
});

test('takes a second pick of the same session, and saves after it without a question', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  backend.pick();
  await comeBack(page);
  await expect(page.getByText('You can pick again in the studio')).toBeVisible();
  backend.pick({ selectors: [{ kind: 'role', value: 'link', name: 'Trips' }], grade: 'usable' });
  await comeBack(page);
  await expect(page.getByText('the “Trips” link', { exact: true })).toBeVisible();
  await expect(page.getByText('Element picked again.')).toBeVisible();
  await page.getByLabel('Priority').fill('60');
  await page.getByLabel('Priority').press('Tab');
  await expect.poll(() => backend.targeting()).toMatchObject({ priority: 60 });
  await expect(button(page, 'Load their version')).toHaveCount(0);

  await button(page, 'Stop waiting').press('Enter');
  await expect(button(page, 'Pick again on your site')).toBeFocused();
  const looks = backend.looks;
  await comeBack(page);
  await expect(page.getByText('You can pick again in the studio')).toHaveCount(0);
  expect(backend.looks).toBe(looks);
});

test('looks more slowly after a pick, and stops quietly when the session is over', async ({ page }) => {
  await page.clock.install();
  const backend = await open(page);
  await openSite(page);
  backend.pick();
  await comeBack(page);
  await drawn(page, () => expect(page.getByText('You can pick again in the studio')).toBeVisible({ timeout: 200 }));
  backend.pick({ selectors: [{ kind: 'role', value: 'link', name: 'Trips' }], grade: 'usable' });
  // Without the focus: the timer alone finds it.
  await page.clock.runFor(11_000);
  await drawn(page, () => expect(page.getByText('the “Trips” link', { exact: true })).toBeVisible({ timeout: 200 }));
  await page.clock.fastForward('01:06:00');
  await drawn(page, () => expect(page.getByText('You can pick again in the studio')).toHaveCount(0, { timeout: 200 }));
  await expect(page.getByText('The studio session is over')).toHaveCount(0);
});

test('says it when the element is not asked for any more', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  await page.getByLabel('What starts it').selectOption('When the page opens');
  await expect(page.getByText('The guide no longer asks for this element, so we stopped looking for a pick.')).toBeVisible();
  await expect.poll(() => backend.targeting().trigger.type).toBe('page_load');
  const looks = backend.looks;
  await comeBack(page);
  await page.getByLabel('What starts it').selectOption('When they click an element');
  await expect(waiting(page)).toHaveCount(0);
  expect(backend.looks).toBe(looks);
});

test('a link that is refused leaves the earlier session looked after', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  backend.refusal = { status: 429, json: { code: 'too_many_requests', message: 'Too many links. Try again later.', fields: [] } };
  await openSite(page);
  await expect(page.getByText('Too many links. Try again later.')).toBeVisible();
  backend.pick();
  await comeBack(page);
  await expect(button(page, 'Pick again on your site')).toBeVisible();
});

test('looks every few seconds without being asked, and remembers the page', async ({ page }) => {
  const backend = await open(page);
  await openSite(page, '/trips?week=2');
  await expect(waiting(page)).toBeVisible();
  backend.pick();
  await expect(button(page, 'Pick again on your site')).toBeVisible({ timeout: 10_000 });
  await button(page, 'Pick again on your site').click();
  await expect(page.getByLabel('Page', { exact: true })).toHaveValue('/trips?week=2');
});

test('the form works by keyboard, fits a phone and passes the accessibility check', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, (it) => void (it.allowed = ['https://*.tidemark.example', app]));
  await button(page, 'Pick on your site').press('Enter');
  await expect(page.getByLabel('Website')).toBeFocused();
  await button(page, 'Open in a new tab').press('Enter');
  await expect(page.getByRole('alert')).toHaveText('Write the subdomain, such as app.');
  await page.getByLabel('Subdomain').fill('app');
  const popup = page.waitForEvent('popup');
  await page.getByLabel('Page', { exact: true }).press('Enter');
  await (await popup).waitForURL(/fnara-studio/);
  await expect(waiting(page)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
});

test('says it when the browser blocks the tab, and asks for no link', async ({ page }) => {
  const backend = await open(page);
  await page.evaluate(() => void (window.open = () => null));
  await button(page, 'Pick on your site').click();
  await button(page, 'Open in a new tab').click();
  await expect(page.getByText('Your browser blocked the new tab.')).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  expect(backend.links).toEqual([]);
});

test('shows why an address is refused, and closes the empty tab', async ({ page }) => {
  await open(page, (it) => {
    it.refusal = { status: 400, json: { code: 'invalid_input', message: 'No.', fields: [{ path: 'pageUrl', message: 'This website is not allowed.' }] } };
  });
  const tab = await openSite(page);
  await expect(page.getByRole('alert').filter({ hasText: 'This website is not allowed.' })).toBeVisible();
  await expect.poll(() => tab.isClosed()).toBe(true);
  await expect(waiting(page)).toHaveCount(0);
  await expect(page.getByLabel('Page', { exact: true })).toHaveAttribute('aria-invalid', 'true');
});

test('shows any other refusal of the link', async ({ page }) => {
  await open(page, (it) => void (it.refusal = { status: 409, json: { code: 'conflict', message: 'The guide no longer asks for this element.', fields: [] } }));
  const tab = await openSite(page);
  await expect(page.getByText('The guide no longer asks for this element.')).toBeVisible();
  await expect.poll(() => tab.isClosed()).toBe(true);
});

test('does not open the site while changes cannot be saved', async ({ page }) => {
  const backend = await open(page);
  backend.guides[0]!.revision++;
  await page.getByLabel('Priority').fill('60');
  await page.getByLabel('Priority').press('Tab');
  await expect(button(page, 'Load their version')).toBeVisible();
  await button(page, 'Pick on your site').click();
  await button(page, 'Open in a new tab').click();
  await expect(page.getByText('Your changes are not saved, so your site cannot be opened yet.')).toBeVisible();
  expect(backend.links).toEqual([]);
});

test('without an allowed website it says where to add one', async ({ page }) => {
  await open(page, (it) => void (it.allowed = []));
  await button(page, 'Pick on your site').click();
  await expect(page.getByText('No website is allowed yet.')).toBeVisible();
  await page.getByRole('link', { name: 'Add the address of your app' }).click();
  await expect(page).toHaveURL(at(tidemark, 'settings/websites'));
});

test('a pick keeps what was typed and not saved yet', async ({ page }) => {
  await page.clock.install();
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  // From here on time stands still, so the autosave waits.
  await page.clock.pauseAt(Date.now() + 1000);
  await page.getByLabel('Wait before it shows, in seconds').fill('7');
  await page.getByLabel('Wait before it shows, in seconds').press('Tab');
  backend.pick();
  await comeBack(page);
  await drawn(page, () => expect(button(page, 'Pick again on your site')).toBeVisible({ timeout: 200 }));
  await expect(page.getByLabel('Wait before it shows, in seconds')).toHaveValue('7');
  expect(backend.targeting().delaySeconds).toBe(0);
  await page.clock.runFor(1000);
  await expect.poll(() => backend.targeting()).toMatchObject({ delaySeconds: 7, trigger: { element: newTrip } });
});

test('a pick that an autosave on its way runs into is kept, without a question', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  backend.held = new Promise((resolve) => (go = resolve));
  const sent = page.waitForRequest((request) => request.method() === 'PUT');
  await page.getByLabel('Wait before it shows, in seconds').fill('7');
  await page.getByLabel('Wait before it shows, in seconds').press('Tab');
  await sent;
  backend.pick();
  go();
  await expect.poll(() => backend.targeting()).toMatchObject({ delaySeconds: 7, trigger: { element: newTrip } });
  await expect(button(page, 'Pick again on your site')).toBeVisible();
  await expect(button(page, 'Load their version')).toHaveCount(0);
});

test('a teammate’s change at the same time is a question, as always', async ({ page }) => {
  await page.clock.install();
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  await page.clock.pauseAt(Date.now() + 1000);
  await page.getByLabel('Wait before it shows, in seconds').fill('7');
  await page.getByLabel('Wait before it shows, in seconds').press('Tab');
  backend.pick();
  (backend.targeting() as unknown as { priority: number }).priority = 90;
  await comeBack(page);
  await drawn(page, () => expect(page.getByText('saved this guide while you were picking.')).toBeVisible({ timeout: 200 }));
  await page.clock.resume();
  await button(page, 'Load their version').click();
  await expect(page.getByLabel('Priority')).toHaveValue('90');
  await expect(button(page, 'Pick again on your site')).toBeVisible();
});

test('"Stop waiting" and leaving the guide end the looking', async ({ page }) => {
  await page.clock.install();
  const backend = await open(page);
  await openSite(page);
  await button(page, 'Stop waiting').press('Enter');
  await expect(waiting(page)).toHaveCount(0);
  await expect(button(page, 'Pick on your site')).toBeFocused();
  const looks = backend.looks;
  await comeBack(page);
  await page.clock.runFor(10_000);
  expect(backend.looks).toBe(looks);

  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  await page.getByRole('link', { name: 'All guides' }).click();
  await expect(page.getByRole('heading', { name: 'Guides', exact: true })).toBeVisible();
  const after = backend.looks;
  await comeBack(page);
  await page.clock.runFor(10_000);
  expect(backend.looks).toBe(after);
});

test('the waiting goes on in another tab of the guide', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await page.getByRole('link', { name: 'History' }).click();
  await expect(page).toHaveURL(at(tidemark, `guides/${id}/history`));
  backend.pick();
  await comeBack(page);
  await expect(page.getByText('Element picked')).toBeVisible();
  await page.getByRole('link', { name: 'Audience and timing' }).click();
  await expect(button(page, 'Pick again on your site')).toBeVisible();
});

test('stops waiting when the session is over', async ({ page }) => {
  await page.clock.install();
  await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  await page.clock.fastForward('01:06:00');
  await comeBack(page);
  await expect(page.getByText('The studio session is over, so we stopped waiting.')).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
});

test('says when it cannot look for the pick, and goes on', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  backend.down = true;
  await comeBack(page);
  await expect(page.getByText('We could not reach the server.')).toBeVisible();
  backend.down = false;
  backend.pick();
  await comeBack(page);
  await expect(button(page, 'Pick again on your site')).toBeVisible();
});

test('an archived guide cannot be opened', async ({ page }) => {
  await open(page, (it) => void (it.guides[0]!.stage = 'archived'));
  await expect(button(page, 'Pick on your site')).toHaveAttribute('aria-disabled', 'true');
  await expect(page.getByText('This guide is archived. Unarchive it to change it.')).toBeVisible();
  await button(page, 'Pick on your site').click({ force: true });
  await expect(page.getByRole('button', { name: 'Open in a new tab' })).toHaveCount(0);
});

test('a second press on “Opening…” leaves the form as it is', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void (it.held = new Promise((resolve) => (go = resolve))));
  await page.getByLabel('Priority').fill('60');
  await page.getByLabel('Priority').press('Tab');
  await openSite(page);
  await button(page, 'Opening…').click({ force: true });
  // Drawn after the press.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  await expect(page.getByLabel('Page', { exact: true })).toBeVisible();
  go();
  await expect(waiting(page)).toBeVisible();
  expect(backend.links).toHaveLength(1);
});

test('a website that was removed since it was chosen is not asked for', async ({ page }) => {
  const other = 'https://old.tidemark.example';
  const backend = await open(page, (it) => void (it.allowed = [app, other]));
  await button(page, 'Pick on your site').click();
  await page.getByLabel('Website').selectOption(other);
  await button(page, 'Cancel').click();
  backend.allowed = [app];
  await button(page, 'Pick on your site').click();
  await expect(page.getByLabel('Website')).toHaveValue(app);
  const popup = page.waitForEvent('popup');
  await button(page, 'Open in a new tab').click();
  await (await popup).waitForURL(/fnara-studio/);
  expect(backend.links.map(({ body }) => body.pageUrl)).toEqual([`${app}/`]);
});

test('says after a pick too when it cannot look for the next one', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  backend.pick();
  await comeBack(page);
  await expect(page.getByText('You can pick again in the studio')).toBeVisible();
  backend.down = true;
  await comeBack(page);
  await expect(page.getByText('We could not reach the server.')).toBeVisible();
});

test('a pick that takes the typed field away leaves the focus where a key does nothing', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  await page.getByLabel('Element', { exact: true }).focus();
  backend.pick();
  await comeBack(page);
  await expect(page.getByText('the “New trip” button', { exact: true })).toBeVisible();
  await expect(page.locator('app-studio-pick [tabindex="-1"]')).toBeFocused();
  await page.keyboard.press('Enter');
  await page.keyboard.press('Space');
  await expect(page.getByLabel('Website')).toHaveCount(0);
});

test('while the person has to choose between two versions, it does not say that it waits for the pick', async ({ page }) => {
  const backend = await open(page);
  await openSite(page);
  await expect(waiting(page)).toBeVisible();
  backend.guides[0]!.revision++;
  await page.getByLabel('Priority').fill('60');
  await page.getByLabel('Priority').press('Tab');
  await expect(page.getByText('A pick is not put in until you choose')).toBeVisible();
  await expect(waiting(page)).toHaveCount(0);
  await button(page, 'Keep my changes').click();
  await expect(waiting(page)).toBeVisible();
});
