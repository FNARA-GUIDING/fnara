import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, staging, tidemark } from './backend';

const PAGES = ['/signin', '/signup', '/samples'];
const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
];

const problems = async (page: Page, { menu = false } = {}) => {
  // Includes text contrast of at least 4.5:1. An open menu lies over the page, so it is in none of its regions.
  const { violations } = await new AxeBuilder({ page }).disableRules(menu ? ['region'] : []).analyze();
  return violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)]);
};

for (const path of PAGES) {
  for (const viewport of SIZES) {
    test(`${path} fits, reads well and has no accessibility problems at ${viewport.width} px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

      expect(await problems(page)).toEqual([]);
    });
  }
}

for (const viewport of SIZES) {
  for (const path of ['/welcome', '/workspaces', at(tidemark), at({ id: '00000000-0000-0000-0000-000000000007' })]) {
    test(`${path} fits and has no accessibility problems at ${viewport.width} px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const backend = await new Backend().signIn(page);
      backend.waiting = 2;
      backend.workspaces = [{ ...tidemark, name: 'The dashboard of a company with a very long name', website: 'https://a-long-name.for-an-app.tidemark.example' }, staging];
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      if (path === at(tidemark)) await expect(page.getByRole('link', { name: 'Review 2 changes' })).toBeVisible();
      if (path === '/workspaces') await expect(page.getByRole('link', { name: 'Tidemark staging' })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      expect(await problems(page)).toEqual([]);
    });
  }

  test(`the menu, search box and new workspace have no accessibility problems at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await new Backend().signIn(page);
    await page.goto(at(tidemark));
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    if (viewport.width < 861) await page.getByRole('button', { name: 'Open navigation' }).click();
    expect(await problems(page)).toEqual([]);
    await page.getByRole('button', { name: /^Workspace:/ }).click();
    await expect(page.getByRole('menu')).toBeVisible();
    expect(await problems(page, { menu: true })).toEqual([]);
    await page.getByRole('menuitem', { name: 'New workspace' }).click();
    await expect(page.getByRole('dialog', { name: 'New workspace' })).toBeVisible();
    expect(await problems(page)).toEqual([]);
    await page.keyboard.press('Escape');
    await page.keyboard.press('Control+k');
    await expect(page.getByRole('option').first()).toBeVisible();
    expect(await problems(page)).toEqual([]);
  });
}

test('the picture beside the form is only there when there is room', async ({ page }) => {
  await page.goto('/signin');
  await expect(page.getByText('Ready to go')).toBeVisible();
  await page.setViewportSize(SIZES[0]!);
  await expect(page.getByText('Ready to go')).toBeHidden();
});

test('PrimeNG and Tailwind use the tokens', async ({ page }) => {
  await page.goto('/samples');
  const primary = page.getByRole('button', { name: 'Primary' });
  const waiting = page.getByRole('button', { name: 'Review 2 changes' });

  await expect(primary).toHaveCSS('background-color', 'rgb(82, 54, 196)');
  await expect(waiting).toHaveCSS('background-color', 'rgb(255, 198, 46)');
  await expect(waiting).toHaveCSS('color', 'rgb(36, 26, 0)');
  await expect(primary).toHaveCSS('height', '40px');
  await expect(primary).toHaveCSS('border-radius', '8px');
  await expect(page.locator('body')).toHaveCSS('background-color', 'rgb(243, 242, 248)');
});

test('the fonts come from our own site', async ({ page, baseURL }) => {
  const requests: string[] = [];
  page.on('request', (request) => request.resourceType() === 'font' && requests.push(request.url()));
  await page.goto('/samples');
  const loaded = () =>
    page.evaluate(() => [...document.fonts].filter((font) => font.status === 'loaded').map((font) => font.family.replaceAll('"', '')));
  await expect.poll(loaded).toEqual(expect.arrayContaining(['Overpass', 'Atkinson Hyperlegible Next', 'IBM Plex Sans Arabic']));
  expect(requests.every((url) => url.startsWith(baseURL!))).toBe(true);
});

test('the samples page shows the editor frame, and it works', async ({ page }) => {
  await page.setViewportSize(SIZES[0]!);
  await page.goto('/samples');
  const frame = page.locator('app-editor-frame');
  await frame.getByRole('button', { name: 'Create a trip' }).click();
  await expect(frame.getByRole('group', { name: 'Part 2 of 3' })).toBeFocused();
  await frame.getByRole('button', { name: 'Back to the parts' }).click();
  await expect(frame.getByRole('button', { name: 'Create a trip' })).toBeFocused();
});
