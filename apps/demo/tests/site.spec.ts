import { get } from 'node:http';
import { expect, test } from '@playwright/test';

/** Guards the places the example release points at, and the behaviour the guides will be tried on. */

// The website alone: a tour that starts by itself would cover it halfway through a test.
test.beforeEach(({ page }) => page.route('**/fnara.js', (route) => route.abort()));

const PAGES = { Home: '/home', Projects: '/projects', Calendar: '/calendar', Team: '/settings/team', Look: '/settings/look' };

test('every page opens from the menu without a page load, and by its address', async ({ page }) => {
  await page.goto('/');
  await page.evaluate(() => Object.assign(window, { samePage: true }));
  for (const [name, path] of Object.entries(PAGES)) {
    await page.getByRole('link', { name, exact: true }).click();
    await expect(page).toHaveURL(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  }
  expect(await page.evaluate(() => 'samePage' in window)).toBe(true);
  await page.goBack();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText('Team');

  for (const [name, path] of Object.entries(PAGES)) {
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(name);
  }
});

test('the menu opens on hover and closes when the mouse leaves', async ({ page }) => {
  await page.goto('/home');
  const item = page.getByRole('menuitem', { name: 'Export' });
  await expect(item).toBeHidden();
  await page.getByTestId('more-menu').hover();
  await expect(item).toBeVisible();
  await item.hover();
  await expect(item).toBeVisible();
  await page.getByRole('heading', { level: 1 }).hover();
  await expect(item).toBeHidden();
});

test('a new project goes through the form into the list, which loads late', async ({ page }) => {
  await page.goto('/home');
  await expect(page.locator('#project-form')).toHaveCount(0);
  await page.getByTestId('new-project').click();
  await page.locator('#project-form input[name="project-name"]').fill('Winter sale');
  await page.keyboard.press('Enter');

  await expect(page).toHaveURL('/projects');
  const projects = page.getByRole('list', { name: 'Projects' }).getByRole('listitem');
  await expect(projects).toHaveText(['Loading…']);
  await expect(projects).toHaveText(['Website', 'Mobile app', 'Spring campaign', 'Winter sale']);
});

test('the calendar has the places the hotspots point at', async ({ page }) => {
  await page.goto('/calendar');
  await expect(page.getByTestId('calendar-filter')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Sync' })).toBeVisible();
});

test('the Arabic page reads from right to left', async ({ page }) => {
  await page.goto('/ar');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  const start = await page.getByRole('navigation').boundingBox();
  const end = await page.getByTestId('more-menu').boundingBox();
  expect(start!.x).toBeGreaterThan(end!.x);
  await expect(page.getByRole('listitem')).toHaveText(['الموقع', 'تطبيق الهاتف']);
});

for (const path of ['/home', '/projects', '/ar', '/strict']) {
  test(`${path} fits a phone`, async ({ page }) => {
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto(path);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  });
}

test('an address that cannot be parsed does not stop the server', async ({ request, baseURL }) => {
  // Sent with node:http, because a browser would clean up the address first.
  const status = await new Promise((resolve, reject) => {
    get(baseURL!, { path: '//' }, (response) => resolve(response.resume().statusCode)).on('error', reject);
  });
  expect(status).toBe(400);
  expect((await request.get('/home')).status()).toBe(200);
});
