import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, tidemark } from './backend';

const start = {
  theme: { accentColor: '#6847f5', fontFamily: 'Inter, sans-serif', radius: 12 },
  frequency: {},
  languages: { main: { code: 'en', direction: 'ltr' }, others: [{ code: 'fr', direction: 'ltr' }] },
};

const open = async (page: Page, tab: string) => {
  await new Backend().signIn(page);
  const api = { settings: start as object, sent: [] as unknown[], down: false };
  await page.route('http://localhost:3000/v1/projects/*/release-settings', (route) => {
    if (api.down) return route.abort();
    const change = route.request().postDataJSON();
    if (change) {
      api.sent.push(change);
      api.settings = { ...api.settings, ...change };
    }
    return route.fulfill({ json: api.settings });
  });
  await page.goto(at(tidemark, `settings/${tab}`));
  await expect(page.getByRole('main').getByRole('heading', { level: 2 })).toBeVisible();
  return api;
};
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const dialog = (page: Page) => page.locator('dialog[open]');

test('the example follows the look, and warns about a color that is hard to see', async ({ page }) => {
  const api = await open(page, 'appearance');
  const next = page.getByTestId('example-button');
  await expect(next).toHaveCSS('background-color', 'rgb(104, 71, 245)');
  await expect(next).toHaveCSS('color', 'rgb(255, 255, 255)');

  const color = page.getByLabel('Color', { exact: true });
  await color.fill('#ffc62e');
  await expect(next).toHaveCSS('background-color', 'rgb(255, 198, 46)');
  await expect(next).toHaveCSS('color', 'rgb(0, 0, 0)');
  await expect(page.getByText('This color is hard to see on the white card.')).toBeVisible();
  // Half a color changes nothing.
  await color.fill('#ffc');
  await expect(next).toHaveCSS('background-color', 'rgb(255, 198, 46)');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Write a color as #')).toBeVisible();
  await expect(color).toBeFocused();
  expect(api.sent).toEqual([]);

  await color.fill('#1f7a4d');
  await expect(page.getByText('This color is hard to see on the white card.')).toHaveCount(0);
  await page.getByLabel('Font').fill('Georgia, serif');
  await page.getByLabel(/^Rounded corners/).focus();
  await page.keyboard.press('Home');
  await expect(page.getByTestId('example')).toHaveCSS('border-radius', '0px');
  await expect(page.getByTestId('example')).toHaveCSS('font-family', 'Georgia, serif');
  await button(page, 'Save look').click();
  await expect(page.getByRole('status')).toContainText('Look saved');
  expect(api.sent).toEqual([{ theme: { accentColor: '#1f7a4d', fontFamily: 'Georgia, serif', radius: 0 } }]);
});

test('what was typed stays when saving fails', async ({ page }) => {
  const api = await open(page, 'appearance');
  await page.getByLabel('Color', { exact: true }).fill('#1f7a4d');
  api.down = true;
  await button(page, 'Save look').click();
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  await expect(page.getByLabel('Color', { exact: true })).toHaveValue('#1f7a4d');
});

test('limits are whole numbers, and an empty field is no limit', async ({ page }) => {
  const api = await open(page, 'limits');
  const perDay = page.getByLabel('Guides per person in 24 hours');
  const hours = page.getByLabel('Hours between two guides');
  await perDay.fill('0');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Write a whole number from 1 to 1000, or nothing.')).toBeVisible();
  await expect(perDay).toBeFocused();
  await perDay.fill('3');
  await hours.fill('12');
  await page.keyboard.press('Enter');
  await expect.poll(() => api.sent.length).toBe(1);
  await expect(button(page, 'Save limits')).toBeEnabled();
  await perDay.fill('');
  await page.keyboard.press('Enter');
  await expect.poll(() => api.sent).toEqual([{ frequency: { maxPerDay: 3, hoursBetween: 12 } }, { frequency: { hoursBetween: 12 } }]);
});

test('languages are added, turned, made the main one and removed', async ({ page }) => {
  const api = await open(page, 'languages');
  const field = page.getByLabel('Add a language');
  await field.fill('FR');
  await page.keyboard.press('Enter');
  await expect(page.getByText('French is already in the list.')).toBeVisible();
  await field.fill('ar');
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Direction of Arabic')).toHaveValue('rtl');
  await expect(field).toHaveValue('');
  await expect(button(page, 'Remove English')).toHaveCount(0);

  await button(page, 'Make main: French').click();
  await expect(dialog(page)).toContainText('The texts you already wrote stay as they are, and count as French from now on');
  await dialog(page).getByRole('button', { name: 'Make French the main language' }).click();
  await expect(button(page, 'Remove English')).toBeVisible();

  await button(page, 'Remove Arabic').click();
  await expect(dialog(page)).toContainText('All Arabic translations of your guides, articles and updates are deleted. People who read Arabic get French instead.');
  await dialog(page).getByRole('button', { name: 'Remove Arabic' }).click();
  await expect(page.getByLabel('Direction of Arabic')).toHaveCount(0);

  api.down = true;
  await page.getByLabel('Direction of English').selectOption('rtl');
  await expect(page.getByRole('alert')).toContainText('We could not reach the server.');
  await expect(page.getByLabel('Direction of English')).toHaveValue('ltr');
  const [en, fr, ar] = [{ code: 'en', direction: 'ltr' }, { code: 'fr', direction: 'ltr' }, { code: 'ar', direction: 'rtl' }];
  expect(api.sent).toEqual([{ languages: { main: en, others: [fr, ar] } }, { languages: { main: fr, others: [en, ar] } }, { languages: { main: fr, others: [en] } }]);
});

test('a language that a teammate added in the meantime stays', async ({ page }) => {
  const api = await open(page, 'languages');
  const [en, fr, de] = ['en', 'fr', 'de'].map((code) => ({ code, direction: 'ltr' }));
  api.settings = { ...start, languages: { main: en, others: [fr, de] } };
  const field = page.getByLabel('Add a language');
  await field.fill('es');
  await page.keyboard.press('Enter');
  await expect(button(page, 'Remove Spanish')).toBeVisible();
  await expect(button(page, 'Remove German')).toBeVisible();
  api.settings = { ...api.settings, languages: { main: en, others: [fr, de, { code: 'es', direction: 'ltr' }, { code: 'it', direction: 'ltr' }] } };
  await field.fill('it');
  await page.keyboard.press('Enter');
  await expect(page.getByText('Italian is already in the list.')).toBeVisible();
  await expect(button(page, 'Remove Italian')).toBeVisible();
  await button(page, 'Remove French').click();
  await dialog(page).getByRole('button', { name: 'Remove French' }).click();
  await expect(button(page, 'Remove French')).toHaveCount(0);
  await expect(button(page, 'Remove Italian')).toBeVisible();
  expect(api.sent.map((change) => (change as typeof start).languages.others.map(({ code }) => code))).toEqual([['fr', 'de', 'es'], ['de', 'es', 'it']]);
});

test('a main language that a teammate changed in the meantime is not changed back', async ({ page }) => {
  const api = await open(page, 'languages');
  await button(page, 'Make main: French').click();
  api.settings = { ...start, languages: { main: { code: 'de', direction: 'ltr' }, others: [start.languages.main, ...start.languages.others] } };
  await dialog(page).getByRole('button', { name: 'Make French the main language' }).click();
  await expect(page.getByRole('alert')).toContainText('A teammate changed the languages in the meantime.');
  await expect(button(page, 'Make main: English')).toBeVisible();
  expect(api.sent).toEqual([]);
});

test('a language code is saved the usual way, however it was typed', async ({ page }) => {
  const api = await open(page, 'languages');
  await page.getByLabel('Add a language').fill('PT-br');
  await page.keyboard.press('Enter');
  await expect.poll(() => api.sent).toEqual([{ languages: { ...start.languages, others: [...start.languages.others, { code: 'pt-BR', direction: 'ltr' }] } }]);
});

for (const [tab, label, first, second, save] of [
  ['appearance', 'Color', '#1f7a4d', '#aa3300', 'Save look'],
  ['limits', 'Guides per person in 24 hours', '3', '5', 'Save limits'],
] as const) {
  test(`what is typed in ${tab} while it saves stays`, async ({ page }) => {
    const api = await open(page, tab);
    let answer = () => {};
    const waiting = new Promise<void>((resolve) => (answer = resolve));
    await page.route('**/release-settings', async (route) => {
      if (route.request().method() === 'PATCH') await waiting;
      return route.fallback();
    });
    const field = page.getByLabel(label, { exact: true });
    await field.fill(first);
    await page.keyboard.press('Enter');
    await field.fill(second);
    answer();
    await expect(page.getByRole('status')).toContainText('saved');
    await expect(field).toHaveValue(second);
    await expect(button(page, save)).toBeEnabled();
    await page.keyboard.press('Enter');
    await expect.poll(() => api.sent.length).toBe(2);
    expect(JSON.stringify(api.sent[1])).toContain(second);
  });
}

for (const width of [390, 1280]) {
  for (const tab of ['appearance', 'languages', 'limits']) {
    test(`settings/${tab} fits and has no accessibility problems at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height: 900 });
      await open(page, tab);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    });
  }
}
