import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const step = (id: string, heading: string, more: object[] = []) => ({
  id,
  placement: 'center',
  size: 'medium',
  dim: false,
  advance: { type: 'button' },
  onMissing: 'wait',
  blocks: [{ type: 'heading', id: 'head', text: heading }, ...more],
});
const button = { type: 'button', id: 'next', label: 'Next', style: 'primary', action: { type: 'next' } };

const open = async (page: Page, before: (backend: Backend, key: (path: string) => string) => void = () => {}) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const guide = backend.guides[0]!;
  guide.hasUnpublishedChanges = false;
  guide.draft = { targeting, content: { steps: [step('one', 'Welcome', [button]), step('two', 'Your boats')], showProgress: true, showBack: true } };
  backend.languages = [{ code: 'fr', direction: 'ltr' }, { code: 'ar', direction: 'rtl' }];
  const key = (path: string) => `flows.${guide.id}.content.steps.${path}`;
  before(backend, key);
  await page.goto(at(tidemark, `guides/${guide.id}/languages`));
  return { backend, guide, key };
};
const field = (page: Page, name: string) => page.getByRole('textbox', { name, exact: true });
const language = (page: Page, name: RegExp) => page.getByRole('group', { name: 'Language to translate to' }).getByRole('button', { name });
const patches = (backend: Backend) => backend.calls.filter((call) => call.startsWith('PATCH')).length;

test('translates line by line, right to left where the language is, and waits to be published', async ({ page }) => {
  const { backend, key } = await open(page);
  await expect(language(page, /French/)).toHaveText(/0 of 3 translated/);
  await field(page, 'Step 1, Title, French').fill('Bienvenue');
  await expect.poll(() => backend.translations['fr']).toEqual({ [key('one.blocks.head.text')]: { text: 'Bienvenue', source: 'Welcome' } });
  await expect(language(page, /French/)).toHaveText(/1 of 3 translated/);
  await expect(page.getByRole('button', { name: 'Publish changes' })).toBeVisible();
  await language(page, /Arabic/).click();
  const arabic = field(page, 'Step 1, Title, Arabic');
  await expect(arabic).toHaveValue('');
  await expect(arabic).toHaveAttribute('dir', 'rtl');
  await expect(arabic).toHaveAttribute('lang', 'ar');
  await expect(arabic).toHaveAccessibleDescription('Welcome');
  await arabic.fill('مرحبا');
  await expect.poll(() => backend.translations['ar']).toEqual({ [key('one.blocks.head.text')]: { text: 'مرحبا', source: 'Welcome' } });

  await page.reload();
  await expect(field(page, 'Step 1, Title, French')).toHaveValue('Bienvenue');
});

test('changing one text marks only that line outdated, until it is rewritten or still fits', async ({ page }) => {
  const { backend, key } = await open(page, (backend, key) => {
    backend.translations = {
      fr: {
        [key('one.blocks.head.text')]: { text: 'Bienvenue', source: 'Welcome' },
        [key('one.blocks.next.label')]: { text: 'Suivant', source: 'Next' },
        [key('two.blocks.head.text')]: { text: 'Vos bateaux', source: 'Your boats' },
      },
    };
  });
  await expect(language(page, /French/)).toHaveText(/3 of 3 translated$/);
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  await page.locator('app-block-editor li > button').first().click();
  await page.getByLabel('Title', { exact: true }).fill('Welcome aboard');
  await page.getByRole('link', { name: 'Languages', exact: true }).click();

  await expect(language(page, /French/)).toHaveText(/3 of 3 translated\s*1 outdated/);
  await expect(page.getByText('Outdated', { exact: true })).toHaveCount(1);
  const line = field(page, 'Step 1, Title, French');
  await expect(line).toHaveAccessibleDescription(/Welcome aboard\s+It was translated from: Welcome/);
  await page.getByRole('button', { name: 'It still fits: Step 1, Title' }).click();
  await expect(line).toBeFocused();
  await expect(language(page, /French/)).toHaveText(/translated$/);
  await expect.poll(() => backend.translations['fr']![key('one.blocks.head.text')]).toEqual({ text: 'Bienvenue', source: 'Welcome aboard' });
});

test('the filter keeps a line in sight while it is translated', async ({ page }) => {
  await open(page, (backend, key) => {
    backend.translations = { fr: { [key('one.blocks.head.text')]: { text: 'Salut', source: 'Hi' }, [key('one.blocks.next.label')]: { text: 'Suivant', source: 'Next' } } };
  });
  const filter = page.getByLabel('Only what is missing or outdated');
  await filter.check();
  await expect(page.getByRole('textbox', { name: /French$/ })).toHaveCount(2);
  const line = field(page, 'Step 1, Title, French');
  await line.fill('Bienvenue');
  // What it was translated from helps while it is rewritten.
  await expect(page.getByText('It was translated from: Hi')).toBeVisible();
  await field(page, 'Step 2, Title, French').fill('Vos bateaux');
  await expect(page.getByText('It was translated from: Hi')).toBeHidden();
  await expect(line).toBeVisible();
  await filter.uncheck();
  await filter.check();
  await expect(page.getByRole('heading', { name: 'Everything is translated' })).toBeVisible();
});

test('says when nothing can be saved, and saves it later', async ({ page }) => {
  const { backend } = await open(page);
  const line = field(page, 'Step 1, Title, French');
  await expect(line).toBeVisible();
  backend.down = true;
  await line.fill('Bienvenue');
  await expect(page.getByText('Your translations are not saved, so keep this page open.')).toBeVisible();
  // The other tabs keep them.
  await page.getByRole('link', { name: 'Audience and timing' }).click();
  await page.getByRole('link', { name: 'All guides' }).click();
  await expect(page.getByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  backend.down = false;
  await page.getByRole('button', { name: 'Save again' }).click();
  await expect.poll(() => Object.values(backend.translations['fr'] ?? {})).toEqual([{ text: 'Bienvenue', source: 'Welcome' }]);
  await expect(page.getByText('Your translations are not saved')).toBeHidden();
  await page.getByRole('link', { name: 'All guides' }).click();
  await expect(page.getByRole('heading', { name: 'Guides', exact: true })).toBeVisible();
});

test('saves what was typed before publishing, and when the page is left', async ({ page }) => {
  const { backend } = await open(page);
  await field(page, 'Step 1, Title, French').fill('Bienvenue');
  await page.getByRole('button', { name: 'Publish changes' }).click();
  await expect(page.getByRole('dialog')).toBeVisible();
  expect(Object.values(backend.translations['fr']!)).toHaveLength(1);
  await page.keyboard.press('Escape');
  const before = patches(backend);
  await field(page, 'Step 2, Title, French').pressSequentially('Vos bateaux');
  await page.getByRole('link', { name: 'All guides' }).click();
  await expect.poll(() => Object.values(backend.translations['fr']!).map(({ text }) => text)).toEqual(['Bienvenue', 'Vos bateaux']);
  expect(patches(backend)).toBeGreaterThan(before);
});

test('says when a teammate changed the guide in the meantime', async ({ page }) => {
  const { backend, guide } = await open(page);
  await expect(field(page, 'Step 2, Title, French')).toBeVisible();
  guide.draft = { targeting, content: { steps: [step('one', 'Welcome aboard', [button])], showProgress: true, showBack: true } };
  guide.revision++;
  guide.savedBy = 'Kim';
  await field(page, 'Step 2, Title, French').fill('Vos bateaux');
  await expect(page.getByText('Kim changed this guide. You now see the latest version.')).toBeVisible();
  await expect(field(page, 'Step 2, Title, French')).toHaveCount(0);
  await expect(page.getByText('Welcome aboard', { exact: true })).toBeVisible();
  await expect(language(page, /French/)).toHaveText(/0 of 2 translated$/);
  expect(backend.translations['fr']).toEqual({});
});

test('waits for the guide to be saved, and then saves too', async ({ page }) => {
  const { backend, guide } = await open(page);
  await expect(field(page, 'Step 1, Title, French')).toBeVisible();
  await page.getByRole('link', { name: 'Content', exact: true }).click();
  guide.revision++;
  await page.locator('app-block-editor li > button').first().click();
  await page.getByLabel('Title', { exact: true }).fill('Hello');
  await expect(page.getByText('Kim saved this guide after you opened it.')).toBeVisible();
  await page.getByRole('link', { name: 'Languages', exact: true }).click();
  await field(page, 'Step 1, Title, French').fill('Bonjour');
  await expect(page.getByText('The guide has to be saved first.')).toBeVisible();
  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await expect.poll(() => Object.values(backend.translations['fr'] ?? {})).toEqual([{ text: 'Bonjour', source: 'Hello' }]);
  await expect(page.getByText('The guide has to be saved first.')).toBeHidden();
});

test('a language that a teammate removed takes nothing more', async ({ page }) => {
  const { backend } = await open(page);
  await expect(language(page, /French/)).toBeVisible();
  backend.languages = backend.languages.slice(1);
  await field(page, 'Step 1, Title, French').fill('Bienvenue');
  await expect(page.getByText('This is not a language to translate to.')).toBeVisible();
  await expect(language(page, /French/)).toHaveCount(0);
  await expect(field(page, 'Step 1, Title, Arabic')).toHaveValue('');
});

test('leads to the settings when there is no other language', async ({ page }) => {
  await open(page, (backend) => (backend.languages = []));
  await expect(page.getByRole('heading', { name: 'No other languages yet' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Add a language' })).toHaveAttribute('href', /settings\/languages$/);
});

for (const width of [1280, 390]) {
  test(`is accessible and fits at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, (backend, key) => {
      backend.translations = { ar: { [key('one.blocks.head.text')]: { text: 'أهلا', source: 'Hi there' }, [key('one.blocks.next.label')]: { text: 'التالي', source: 'Next' } } };
    });
    await language(page, /Arabic/).click();
    await expect(page.getByText('Outdated', { exact: true })).toBeVisible();
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
  });
}
