import release from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import { expect, test, type Page } from '@playwright/test';

/** Loads the built SDK in a real browser. What a tour shows is tested in `tour.spec.ts`. */

/** The release the SDK accepted. It stores one only after checking it. */
const acceptedRelease = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('fnara:pk_demo_local:release') ?? 'null')?.release ?? null);

/** The checklist lives in a file of its own, which the SDK loads when a release has that flow. */
const checklistFileRan = (page: Page) => page.evaluate(() => 'checklist' in ((window as { FnaraParts?: object }).FnaraParts ?? {}));

/** What the policy blocked and what broke. */
function watchProblems(page: Page): string[] {
  const problems: string[] = [];
  page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
  page.on('pageerror', (error) => problems.push(error.message));
  return problems;
}

for (const path of ['/home', '/ar', '/strict']) {
  test(`${path} loads the SDK and the example release, and starts a flow from it`, async ({ page, baseURL }) => {
    const problems = watchProblems(page);
    // `server.mjs` has the articles itself.
    const served: unknown = JSON.parse(JSON.stringify(release).replaceAll('https://cdn.example.com/articles/', `${baseURL!.replace('localhost', '127.0.0.1')}/articles/`));
    await page.goto(path);
    await expect.poll(() => acceptedRelease(page)).toEqual(served);

    expect(await checklistFileRan(page)).toBe(false);
    await page.evaluate(() => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start('get-started'));
    await expect.poll(() => checklistFileRan(page)).toBe(true);
    expect(problems).toEqual([]);
  });
}

test('the SDK and the release come from another origin than the site', async ({ page, baseURL }) => {
  const origins = new Set<string>();
  page.on('request', (request) => /fnara|pointer|release/.test(request.url()) && origins.add(new URL(request.url()).origin));
  await page.goto('/home');
  await expect.poll(() => acceptedRelease(page)).not.toBeNull();
  expect([...origins]).toEqual([baseURL!.replace('localhost', '127.0.0.1')]);
});

test.describe('strict policy', () => {
  /** Opens the page with a part of its policy changed. */
  async function openWith(page: Page, change: (policy: string) => string) {
    // A page answered by a test does not count as local, and Chromium asks before such a page may read from this machine.
    await page.context().grantPermissions(['local-network-access']);
    await page.route('/strict', async (route) => {
      const response = await route.fetch();
      const headers = response.headers();
      const policy = change(headers['content-security-policy']!);
      expect(policy).not.toBe(headers['content-security-policy']);
      await route.fulfill({ response, headers: { ...headers, 'content-security-policy': policy } });
    });
    await page.goto('/strict');
  }

  test('refuses a script without the nonce', async ({ page }) => {
    await page.goto('/strict');
    const ran = await page.evaluate(() => {
      const script = document.createElement('script');
      script.textContent = 'window.intruder = true';
      document.head.append(script);
      return 'intruder' in window;
    });
    expect(ran).toBe(false);
  });

  test('without the CDN in connect-src, no release loads and the site still works', async ({ page }) => {
    const problems = watchProblems(page);
    await openWith(page, (policy) => policy.replace(/connect-src [^;]+/, "connect-src 'none'"));
    await expect.poll(() => problems.join()).toContain('connect-src');
    // The SDK itself did load: only the release is missing.
    expect(await page.evaluate(() => 'q' in (window as unknown as { Fnara: object }).Fnara)).toBe(false);
    expect(await acceptedRelease(page)).toBeNull();
    await page.getByRole('link', { name: 'Home' }).click();
    await expect(page.getByRole('heading', { level: 1 })).toHaveText('Home');
  });

  test('without the nonce in script-src, the SDK does not load', async ({ page }) => {
    const problems = watchProblems(page);
    await openWith(page, (policy) => policy.replace(/script-src [^;]+/, "script-src 'self'"));
    await expect.poll(() => problems.join()).toContain('script-src');
    expect(await page.evaluate(() => 'Fnara' in window)).toBe(false);
  });
});
