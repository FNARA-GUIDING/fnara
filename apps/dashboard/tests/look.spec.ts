import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

const PAGES = ['/signin', '/signup', '/samples'];
const SIZES = [
  { width: 390, height: 844 },
  { width: 1280, height: 900 },
];

for (const path of PAGES) {
  for (const viewport of SIZES) {
    test(`${path} fits, reads well and has no accessibility problems at ${viewport.width} px`, async ({ page }) => {
      await page.setViewportSize(viewport);
      await page.goto(path);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

      // Includes text contrast of at least 4.5:1.
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    });
  }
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
