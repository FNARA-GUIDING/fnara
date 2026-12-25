import type { StudioGuide } from '@fnara/contracts';
import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';

/** The built SDK starts the built studio from a link. The studio routes of the API are faked here. */

const TOKEN = 'one-time-token';
const SESSION = 'session-secret';
const STORAGE_KEY = 'fnara:pk_demo_local:studio';

const STUDIO_GUIDE = {
  guide: { name: 'Welcome tour', type: 'tour', draft: { content: { steps: [{ id: 'first' }, { id: 'second' }] } } },
  slot: { kind: 'step', stepId: 'second', field: 'element' },
  expiresInSeconds: 3600,
} as unknown as StudioGuide;

/** Behaves like `/sdk/studio/*` of the API, for one link. Change its fields to make it behave otherwise. */
async function fakeApi(page: Page, baseURL: string) {
  const api = {
    /** `never`: a website the workspace does not have. The API then answers without CORS headers. */
    website: baseURL as string | 'never',
    tokenUsed: false,
    ended: false,
    expiresInSeconds: 3600,
    calls: [] as { path: string; body: Record<string, unknown> }[],
  };
  await page.route('**/sdk/studio/*', async (route) => {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace('/sdk/studio/', '');
    const body = request.postDataJSON() as Record<string, unknown>;
    api.calls.push({ path, body });
    const origin = request.headers()['origin']!;
    if (api.website === 'never') return route.fulfill({ status: 403, json: {} });
    const answer = (status: number, json?: unknown) =>
      route.fulfill({ status, headers: { 'access-control-allow-origin': origin }, ...(json !== undefined && { json }) });
    if (origin !== api.website) return answer(401, {});
    const studio = { ...STUDIO_GUIDE, expiresInSeconds: api.expiresInSeconds };
    if (path === 'start') {
      if (body.token !== TOKEN || api.tokenUsed) return answer(401, {});
      api.tokenUsed = true;
      return answer(200, { session: SESSION, ...studio });
    }
    if (path === 'end') {
      api.ended = true;
      return answer(204);
    }
    return body.session === SESSION && !api.ended ? answer(200, studio) : answer(401, {});
  });
  return api;
}

/** Every request of the page, to tell what a visitor or a studio loads and sends. */
function watchRequests(page: Page): string[] {
  const paths: string[] = [];
  page.on('request', (request) => paths.push(new URL(request.url()).pathname));
  return paths;
}

const studioBar = (page: Page) => page.getByRole('region', { name: 'Fnara studio' });
const stored = (page: Page) => page.evaluate((key) => sessionStorage.getItem(key), STORAGE_KEY);
const fnara = (page: Page, call: 'start' | 'track', value: string) =>
  page.evaluate(([name, arg]) => (window as unknown as { Fnara: Record<string, (value: string) => void> }).Fnara[name!]!(arg!), [call, value]);

/** The page is an ordinary one again: its release loaded, and a guide can show. */
async function expectGuides(page: Page) {
  await expect(studioBar(page)).toHaveCount(0);
  await fnara(page, 'start', 'welcome-tour');
  await expect(page.locator('#fnara-overlay-root')).toBeAttached();
}

test('a link opens the studio: the token leaves the address, and nothing else of the SDK runs', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  const requests = watchRequests(page);
  await page.goto(`/home#fnara-studio=${TOKEN}`);

  await expect(studioBar(page)).toContainText('Welcome tour');
  await expect(studioBar(page)).toContainText('Step 2: the element it points at');
  await expect(studioBar(page)).toContainText('60 minutes left');
  expect(page.url()).toBe(`${baseURL}/home`);
  expect(api.calls).toEqual([{ path: 'start', body: { projectKey: 'pk_demo_local', token: TOKEN } }]);
  expect(await stored(page)).toBe(SESSION);
  expect(await page.evaluate(() => JSON.stringify([localStorage, sessionStorage]))).not.toContain(TOKEN);

  // The demo site calls `identify` on load, and these would show a guide and record an event.
  await fnara(page, 'start', 'welcome-tour');
  await fnara(page, 'track', 'teammate_invited');
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Projects');
  await expect(page.locator('#projects')).toContainText('Website');
  await expect(page.locator('[id^="fnara-"]:not(#fnara-studio-root)')).toHaveCount(0);
  expect(requests.filter((path) => /pointer|release|sdk\/events|sdk\/identify|fnara-(?!studio)/.test(path))).toEqual([]);
  expect((await new AxeBuilder({ page }).include('#fnara-studio-root').analyze()).violations).toEqual([]);
});

test('a hash router never sees the token, and keeps its own fragment', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  // The SDK arrives only after the router of the site has read the address.
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  await page.route('**/fnara.js', async (route) => {
    await held;
    await route.continue();
  });
  await page.goto(`/hash#/reports?tab=2&x=a%20b&fnara-studio=${TOKEN}`, { waitUntil: 'commit' });
  await page.waitForFunction(() => 'routes' in window);
  const own = `${baseURL}/hash#/reports?tab=2&x=a%20b`;
  expect(await page.evaluate(() => (window as unknown as { routes: string[] }).routes)).toEqual([own]);
  release();

  await expect(studioBar(page)).toContainText('Welcome tour');
  expect(page.url()).toBe(own);
  expect(api.calls[0]!.body.token).toBe(TOKEN);
  expect(await page.evaluate(() => (window as unknown as { routes: string[] }).routes)).toEqual([own]);
});

test('a used link says how to open a new one, and closing gives the guides back', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  api.tokenUsed = true;
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('This link does not work');
  await expect(studioBar(page)).toContainText('Open on your site');
  await expect(studioBar(page).getByRole('button', { name: 'Try again' })).toBeHidden();
  expect(await stored(page)).toBeNull();

  await studioBar(page).getByRole('button', { name: 'Close studio' }).click();
  await expectGuides(page);
  expect(api.calls.map(({ path }) => path)).toEqual(['start']);
});

test('a link made for another website does not work here', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  api.website = 'https://other.example.com';
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('made for another website');
  expect(api.tokenUsed).toBe(false);
});

test('a website that is not allowed cannot be told from an API that is away, and Try again starts it', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  api.website = 'never';
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('Cannot reach Fnara');
  await expect(studioBar(page)).toContainText('allowed websites');

  api.website = baseURL!;
  await studioBar(page).getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(studioBar(page)).toContainText('Welcome tour');
  expect(api.calls.map(({ path }) => path)).toEqual(['start', 'start']);
  // The button that had the focus is gone, and the focus stays in the bar.
  expect(await page.evaluate(() => document.activeElement?.id)).toBe('fnara-studio-root');
});

test('the session goes on after a reload, and ending it by keyboard gives the guides back', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('Welcome tour');

  await page.reload();
  await expect(studioBar(page)).toContainText('Welcome tour');
  expect(api.calls.map(({ path }) => path)).toEqual(['start', 'guide']);
  expect(api.calls[1]!.body.session).toBe(SESSION);

  const end = studioBar(page).getByRole('button', { name: 'End session' });
  await end.focus();
  expect(await end.evaluate((button) => getComputedStyle(button).outlineStyle)).toBe('solid');
  const loaded = page.waitForEvent('load');
  await end.press('Enter');
  await loaded;
  expect(api.calls.at(-1)).toEqual({ path: 'end', body: { projectKey: 'pk_demo_local', session: SESSION } });
  expect(await stored(page)).toBeNull();
  await expectGuides(page);
});

test('a session that the server ended says so when the person comes back to the tab', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('Welcome tour');

  api.ended = true;
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  await expect(studioBar(page)).toContainText('This session has ended');
  expect(await stored(page)).toBeNull();
  await studioBar(page).getByRole('button', { name: 'Close studio' }).click();
  await expectGuides(page);
});

test('warns before the end, and says when the time ran out', async ({ page, baseURL }) => {
  await page.clock.install();
  const api = await fakeApi(page, baseURL!);
  api.expiresInSeconds = 6 * 60;
  await page.goto(`/home#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('6 minutes left');
  await expect(studioBar(page)).not.toContainText('This session ends');

  // Each check answers with the time that is left then.
  api.expiresInSeconds = 4 * 60;
  await page.clock.runFor('01:00');
  await expect(studioBar(page)).toContainText('This session ends in 4 minutes');
  await expect(studioBar(page).getByRole('status')).toContainText('This session ends');

  api.expiresInSeconds = 1;
  await page.clock.runFor('01:00');
  await expect.poll(() => api.calls.length).toBe(3);
  await page.clock.runFor('00:10');
  await expect(studioBar(page)).toContainText('This session has ended');
  expect(await stored(page)).toBeNull();
});

test('on a right-to-left page 390 px wide, the bar fits and does not move for people who want less motion', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 390, height: 700 });
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await fakeApi(page, baseURL!);
  await page.goto(`/ar#fnara-studio=${TOKEN}`);
  const bar = studioBar(page);
  await expect(bar).toContainText('Welcome tour');
  await expect(bar).toHaveAttribute('dir', 'rtl');
  await expect(bar).toHaveCSS('animation-name', 'none');
  const box = (await bar.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(390);
  expect(box.y + box.height).toBeLessThanOrEqual(700);
  expect(await bar.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  // The page stays usable above the bar.
  expect(await page.evaluate(() => document.elementFromPoint(195, 20)?.id)).not.toBe('fnara-studio-root');
});

test('works under the strict policy of the SDK', async ({ page, baseURL }) => {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  await fakeApi(page, baseURL!);
  await page.goto(`/strict#fnara-studio=${TOKEN}`);
  await expect(studioBar(page)).toContainText('Welcome tour');
  // The styles came through.
  await expect(page.locator('#fnara-studio-root')).toHaveCSS('position', 'fixed');
  expect(problems).toEqual([]);
});

test('a visitor loads no studio code', async ({ page, baseURL }) => {
  const api = await fakeApi(page, baseURL!);
  const requests = watchRequests(page);
  await page.goto('/home#fnara-studio-is-not-a-link');
  await expectGuides(page);
  await expect.poll(() => requests).toContain('/fnara-tour.js');
  expect(requests).not.toContain('/fnara-studio.js');
  expect(await page.evaluate(() => 'FnaraStudio' in window)).toBe(false);
  expect(api.calls).toEqual([]);
  // Nor is any of it inside the files that visitors load.
  const cdn = baseURL!.replace('localhost', '127.0.0.1');
  for (const file of requests.filter((path) => path.startsWith('/fnara'))) {
    expect(await (await page.request.get(cdn + file)).text()).not.toContain('fnara-studio-root');
  }
});
