import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { EventBatch, IdentifyRequest, Release, TourFlow } from '@fnara/contracts';
import { expect, test, type APIRequestContext, type BrowserContext, type Page } from '@playwright/test';

/** Sending, remembering and two tabs, in a real browser. `server.mjs` stands in for the API. */

const release = fixture as Release;
const PROJECT = 'fnara:pk_demo_local';

type Sdk = { Fnara: { start(id: string): void; identify(id: string): void; track(name: string): void } };
const sdk = (page: Page, name: keyof Sdk['Fnara'], value: string) =>
  page.evaluate(([name, value]) => (window as unknown as Sdk).Fnara[name as keyof Sdk['Fnara']](value!), [name, value] as const);

const card = (page: Page, name: string) => page.locator('#fnara-overlay-root').getByRole('dialog', { name, exact: true });
const press = (page: Page, name: string, label: string) => card(page, name).getByRole('button', { name: label }).click();

/** A tour of two steps in the release. `once`: a finished or closed one does not come back by itself. */
async function serve(context: BrowserContext, trigger: 'manual' | 'page_load' = 'manual') {
  const tour = release.flows.find((flow): flow is TourFlow => flow.type === 'tour')!;
  const step = (id: string, label: string, type: 'next' | 'done') => ({
    id,
    blocks: [
      { type: 'heading', id: 'title', text: id },
      { type: 'button', id: 'go', label, style: 'primary', action: { type } },
    ],
    placement: 'center',
    size: 'small',
    dim: true,
    advance: { type: 'button' },
    onMissing: 'wait',
  });
  const flow = {
    ...tour,
    targeting: { ...tour.targeting, trigger: { type: trigger }, repeat: 'once', pages: [], people: { match: 'all', rules: [] } },
    content: { ...tour.content, steps: [step('one', 'Next', 'next'), step('two', 'Done', 'done')] },
  };
  await context.route('**/release.json*', (route) =>
    route.fulfill({ json: { ...release, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }),
  );
}

type Received = { path: string; type: string; body: EventBatch & IdentifyRequest };
const cdn = (baseURL: string) => baseURL.replace('localhost', '127.0.0.1');
const received = async (request: APIRequestContext, baseURL: string) => (await (await request.get(`${cdn(baseURL)}/received`)).json()) as Received[];
/** The events the API got from this person, by type or name. */
const eventsOf = async (request: APIRequestContext, baseURL: string, person: string) =>
  (await received(request, baseURL))
    .filter(({ path, body }) => path === '/sdk/events' && body.person.id === person)
    .flatMap(({ body }) => body.events.map((event) => (event.type === 'custom' ? event.name : event.type)));

const anonymousId = (page: Page) => page.evaluate((key) => localStorage.getItem(key)!, `${PROJECT}:anonymous`);
const progressOf = (page: Page) =>
  page.evaluate((key) => JSON.parse(localStorage.getItem(key) ?? '{}').flows?.['welcome-tour'], `${PROJECT}:progress`);
const unsent = (page: Page) =>
  page.evaluate((prefix) => Object.keys(localStorage).filter((key) => key.startsWith(prefix)).length, `${PROJECT}:event:`);
/**
 * No request reaches the API. A route cannot stop what a page sends as it goes, so the browser is made to take
 * that and lose it, as it does when nobody answers.
 */
async function apiOff(context: BrowserContext) {
  await context.addInitScript(() => {
    const send = navigator.sendBeacon.bind(navigator);
    navigator.sendBeacon = (url, body) => !!localStorage.getItem('test:api-off') || send(url, body);
    const get = window.fetch.bind(window);
    window.fetch = (url, init) => (init?.keepalive && localStorage.getItem('test:api-off') ? new Promise(() => {}) : get(url, init));
  });
  await context.route('**/sdk/**', (route) => route.abort());
}
const setOff = (page: Page, off: boolean) =>
  page.evaluate((off) => (off ? localStorage.setItem('test:api-off', '1') : localStorage.removeItem('test:api-off')), off);
async function apiOn(context: BrowserContext, page: Page) {
  await setOff(page, false);
  await context.unroute('**/sdk/**');
}

// The demo site signs in a person of its own. These tests say themselves who is here.
test.beforeEach(({ context }) => context.route('**/app.js', (route) => route.fulfill({ contentType: 'text/javascript', body: '' })));

async function open(page: Page, path = '/home') {
  await page.goto(path);
  await page.waitForFunction(() => !('q' in (window as unknown as { Fnara: object }).Fnara));
}

test('closing the tab right after the last step still delivers that the tour was completed', async ({ page, context, request, baseURL }) => {
  await serve(context);
  await open(page);
  await sdk(page, 'start', 'welcome-tour');
  await press(page, 'one', 'Next');
  await expect(card(page, 'two')).toBeVisible();
  const person = await anonymousId(page);
  // Well before the first batch, which goes after 5 seconds.
  expect(await eventsOf(request, baseURL!, person)).toEqual([]);
  await press(page, 'two', 'Done');
  await page.close();
  await expect.poll(() => eventsOf(request, baseURL!, person)).toContain('guide_completed');
  const types = (await received(request, baseURL!)).filter(({ body }) => body.person.id === person).map(({ type }) => type);
  expect(types).toEqual(['text/plain;charset=UTF-8']);
});

for (const policy of ['no-referrer', 'same-origin']) {
  test(`with the referrer policy ${policy}, closing the tab after the last step still delivers it`, async ({ page, context, request, baseURL }) => {
    await serve(context);
    await open(page, `/home?referrer=${policy}`);
    await sdk(page, 'start', 'welcome-tour');
    await press(page, 'one', 'Next');
    await expect(card(page, 'two')).toBeVisible();
    const person = await anonymousId(page);
    expect(await eventsOf(request, baseURL!, person)).toEqual([]);
    await press(page, 'two', 'Done');
    await page.close();
    await expect.poll(() => eventsOf(request, baseURL!, person)).toContain('guide_completed');
  });
}

test('a tour that was finished does not come back in a copy of the tab', async ({ page, context }) => {
  await serve(context);
  await open(page);
  await sdk(page, 'start', 'welcome-tour');
  await press(page, 'one', 'Next');
  await expect(card(page, 'two')).toBeVisible();
  // `window.open` copies the session storage, and with it the place in the tour.
  const [copy] = await Promise.all([context.waitForEvent('page'), page.evaluate(() => void window.open('/home'))]);
  // At first the new window has no document of the site yet.
  await copy.waitForFunction(() => {
    const { Fnara } = window as unknown as { Fnara?: object };
    return !!Fnara && !('q' in Fnara);
  });
  await press(page, 'two', 'Done');
  await copy.waitForTimeout(1000);
  await expect(copy.locator('#fnara-overlay-root')).toHaveCount(0);
  await copy.reload();
  await copy.waitForTimeout(1000);
  await expect(copy.locator('#fnara-overlay-root')).toHaveCount(0);
});

test('with the API off the SDK works fully, and sends later', async ({ page, context, request, baseURL }) => {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  await serve(context);
  await apiOff(context);
  await open(page);
  await setOff(page, true);
  await sdk(page, 'identify', 'someone@example.com');
  await sdk(page, 'start', 'welcome-tour');
  await press(page, 'one', 'Next');
  await press(page, 'two', 'Done');
  await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
  expect((await progressOf(page)).state).toBe('completed');
  await page.reload();
  expect(await unsent(page)).toBeGreaterThan(0);
  // An id is often an email address: it is not written down.
  expect(await page.evaluate(() => JSON.stringify({ ...localStorage }))).not.toContain('someone');

  await apiOn(context, page);
  await open(page);
  await sdk(page, 'identify', 'someone@example.com');
  await expect.poll(() => eventsOf(request, baseURL!, 'someone@example.com')).toContain('guide_completed');
  await expect.poll(() => unsent(page)).toBe(0);
  expect((await progressOf(page)).state).toBe('completed');
  expect(errors).toEqual([]);
});

for (const path of ['/home', '/strict']) {
  test(`${path} fetches the tour file as soon as the release has a tour`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    await page.goto(path);
    await expect.poll(() => page.evaluate(() => 'tour' in ((window as { FnaraParts?: object }).FnaraParts ?? {}))).toBe(true);
    expect(problems).toEqual([]);
  });
}

test('a tour that is open in one tab does not open in another', async ({ page, context }) => {
  await serve(context);
  await open(page);
  await sdk(page, 'start', 'welcome-tour');
  await expect(card(page, 'one')).toBeVisible();

  const other = await context.newPage();
  await open(other);
  await sdk(other, 'start', 'welcome-tour');
  await other.waitForTimeout(1000);
  await expect(other.locator('#fnara-overlay-root')).toHaveCount(0);

  // Over a page load it goes on in its own tab.
  await page.reload();
  await expect(card(page, 'one')).toBeVisible();

  await page.close();
  // The browser frees the lock of a closed tab a moment later.
  await expect(async () => {
    await sdk(other, 'start', 'welcome-tour');
    await expect(card(other, 'one')).toBeVisible({ timeout: 500 });
  }).toPass();
});

test('a tour that was closed lets the other tab show it', async ({ page, context }) => {
  await serve(context);
  await open(page);
  const other = await context.newPage();
  await open(other);
  await sdk(page, 'start', 'welcome-tour');
  await press(page, 'one', 'Next');
  await press(page, 'two', 'Done');
  await sdk(other, 'start', 'welcome-tour');
  await expect(card(other, 'one')).toBeVisible();
});

/** Makes the last visit an hour old, so that the next page is a new one. */
const anHourLater = (page: Page) =>
  page.evaluate((key) => {
    const progress = JSON.parse(localStorage.getItem(key)!);
    for (const object of [progress, ...Object.values<Record<string, number>>(progress.flows)]) {
      for (const name of ['visitAt', 'seenAt', 'syncedAt', 'sentAt']) if (object[name]) object[name] -= 3_600_000;
    }
    localStorage.setItem(key, JSON.stringify(progress));
  }, `${PROJECT}:progress`);

test('a guide that was reset in the dashboard comes again', async ({ page, context }) => {
  await serve(context, 'page_load');
  await open(page);
  await sdk(page, 'identify', 'reset-me');
  await press(page, 'one', 'Next');
  await press(page, 'two', 'Done');
  // The API took the events: it is known to have the entry.
  await expect.poll(async () => (await progressOf(page)).synced, { timeout: 10_000 }).toBe(true);
  await anHourLater(page);

  // The stand-in answers with no progress, as after "Reset guide".
  await open(page);
  await page.waitForTimeout(500);
  await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
  await sdk(page, 'identify', 'reset-me');
  await expect.poll(() => progressOf(page)).toBeUndefined();
  // Later pages do not wait for the answer: it counts from the next look at the page.
  await page.reload();
  await expect(card(page, 'one')).toBeVisible();
});

test('a guide that the person finished in another browser does not show', async ({ page, context }) => {
  await serve(context, 'page_load');
  await context.route('**/sdk/identify', (route) =>
    route.fulfill({
      json: { progress: [{ flowId: 'welcome-tour', state: 'completed', stepId: null, completedItems: [], timesShown: 1, lastShownAt: Date.now() }] },
      headers: { 'access-control-allow-origin': '*' },
    }),
  );
  // The page says who the person is right after `init`, before the release is there.
  await page.addInitScript(() => {
    addEventListener('DOMContentLoaded', () => (window as unknown as Sdk).Fnara.identify('elsewhere'));
  });
  await open(page);
  await expect.poll(async () => (await progressOf(page))?.state).toBe('completed');
  await page.waitForTimeout(500);
  await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
});

test('what one person did is not sent, or remembered, for the next one', async ({ page, context, request, baseURL }) => {
  await serve(context);
  await apiOff(context);
  await open(page);
  await setOff(page, true);
  await sdk(page, 'identify', 'first-person');
  await sdk(page, 'start', 'welcome-tour');
  await press(page, 'one', 'Next');
  await press(page, 'two', 'Done');
  await sdk(page, 'track', 'of-the-first');

  // Left while the API is still off, so that its last beacon is lost.
  await page.goto('about:blank');
  await context.unroute('**/sdk/**');
  await open(page);
  await setOff(page, false);
  await sdk(page, 'identify', 'second-person');
  await sdk(page, 'track', 'of-the-second');
  expect(await progressOf(page)).toBeUndefined();
  await expect.poll(() => eventsOf(request, baseURL!, 'second-person'), { timeout: 10_000 }).toEqual(['of-the-second']);
  expect(await eventsOf(request, baseURL!, 'first-person')).toEqual([]);

  await open(page);
  await sdk(page, 'identify', 'first-person');
  await expect.poll(() => eventsOf(request, baseURL!, 'first-person'), { timeout: 10_000 }).toContain('of-the-first');
  expect(await eventsOf(request, baseURL!, 'second-person')).toEqual(['of-the-second']);
});
