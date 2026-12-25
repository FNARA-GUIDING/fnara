import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend } from './backend';

const API = 'http://localhost:3000/v1/updates-pages/tidemark';
const id = (number: number) => `00000000-0000-0000-0000-0000000000${number < 16 ? '0' : ''}${number.toString(16)}`;
const en = { code: 'en', direction: 'ltr' };
const ar = { code: 'ar', direction: 'rtl' };
const DARK_MODE = {
  id: id(1),
  title: 'Dark mode',
  summary: 'Work late without tired eyes.',
  cover: { url: 'https://files.example/cover.svg', alt: 'The dashboard in dark colors' },
  labels: [{ id: 'n', text: 'New', color: '#16a34a' }],
  publishAt: '2026-12-01T09:00:00.000Z',
};
const BLOCKS = [
  { type: 'heading', id: 'h', text: 'How to' },
  { type: 'text', id: 't', text: 'Open your settings.\nPick Dark.' },
  { type: 'image', id: 'i', url: 'https://files.example/b.svg', alt: 'The settings' },
  { type: 'video', id: 'v', url: 'https://youtu.be/dQw4w9WgXcQ' },
  { type: 'divider', id: 'd' },
  { type: 'button', id: 'b', label: 'Read more', style: 'primary', action: { type: 'open_page', url: 'https://tidemark.example/dark', newTab: true } },
  { type: 'button', id: 'c', label: 'Write to us', style: 'secondary', action: { type: 'open_page', url: 'mailto:hi@tidemark.example', newTab: false } },
];

/** The API of one public page. */
class PublicApi {
  isOn = true;
  isDown = false;
  refuses = false;
  languages = [en];
  updates = [DARK_MODE, ...Array.from({ length: 24 }, (_, i) => ({ ...DARK_MODE, id: id(i + 2), title: `Older ${i + 1}`, summary: undefined, cover: undefined, labels: [] }))];
  accentColor = '#5236c4';
  readonly reactions: unknown[] = [];
  readonly headers: Record<string, string>[] = [];

  async start(page: Page, path = '', options: { language?: string } = {}): Promise<this> {
    await page.route('https://files.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="600" height="300"><rect width="600" height="300" fill="#223"/></svg>' }));
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<html lang="en"><title>Video</title></html>' }));
    await page.route('http://localhost:3000/v1/**', async (route) => {
      const request = route.request();
      const url = new URL(request.url());
      this.headers.push(request.headers());
      if (this.isDown) return route.abort();
      const gone = () => route.fulfill({ status: 404, json: { code: 'not_found', message: 'No.', fields: [], requestId: 'r' } });
      if (!this.isOn || !request.url().startsWith(API)) return gone();
      const language = this.languages.find(({ code }) => code === url.searchParams.get('language')) ?? this.languages[0]!;
      if (url.pathname.endsWith('/reaction')) {
        if (this.refuses) return route.fulfill({ status: 429, json: { code: 'too_many_requests', message: 'No.', fields: [], requestId: 'r' } });
        this.reactions.push(request.postDataJSON());
        return route.fulfill({ status: 204 });
      }
      const updates = this.updates.map((one) => (language.code === 'ar' && one.id === id(1) ? { ...one, title: 'الوضع الداكن' } : one));
      const one = updates.find((update) => url.pathname.endsWith(`/updates/${update.id}`));
      if (one) return route.fulfill({ json: { ...one, blocks: BLOCKS } });
      if (url.pathname.includes('/updates/')) return gone();
      return route.fulfill({ json: { title: 'News from Tidemark', theme: { accentColor: this.accentColor, fontFamily: 'Georgia, serif', radius: 10 }, language, languages: this.languages, updates } });
    });
    await page.goto(`/updates/tidemark${path}${options.language ? `?language=${options.language}` : ''}`);
    return this;
  }
}
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const head = (page: Page, selector: string, attribute: string) => page.locator(`head ${selector}`).getAttribute(attribute);
const face = (page: Page, name: string) => page.getByRole('group', { name: 'What do you think?' }).getByRole('button', { name });

test('anyone reads the list without signing in, and opens an update', async ({ page, baseURL }) => {
  const api = await new PublicApi().start(page);
  await expect(heading(page, 'News from Tidemark')).toBeVisible();
  const items = page.getByRole('main').getByRole('listitem');
  await expect(items).toHaveCount(20);
  await expect(items.first()).toContainText(/Dec 1, 2026.*New.*Dark mode.*Work late/s);
  await page.getByRole('button', { name: 'Show older updates' }).click();
  await expect(items).toHaveCount(25);
  await expect(page.getByRole('button', { name: 'Show older updates' })).toHaveCount(0);
  // One language: nothing to choose.
  await expect(page.getByLabel('Language')).toHaveCount(0);
  await expect(page).toHaveTitle('News from Tidemark');
  expect(await head(page, 'link[rel=canonical]', 'href')).toBe(`${baseURL}/updates/tidemark`);
  expect(await head(page, 'link[rel=alternate]', 'href')).toBe(`${API}/feed.xml?language=en`);
  await expect(page.getByRole('link', { name: 'RSS feed' })).toHaveAttribute('href', `${API}/feed.xml?language=en`);

  await page.getByRole('link', { name: 'Dark mode' }).click();
  await expect(page).toHaveURL(`/updates/tidemark/${id(1)}`);
  await expect(heading(page, 'Dark mode')).toBeFocused();
  await expect(page).toHaveTitle('Dark mode · News from Tidemark');
  expect(await head(page, 'meta[name=description]', 'content')).toBe('Work late without tired eyes.');
  expect(await head(page, 'link[rel=canonical]', 'href')).toBe(`${baseURL}/updates/tidemark/${id(1)}`);
  await expect(page.locator('head meta[name=robots]')).toHaveCount(0);
  await expect(page.locator('head meta[name=description]')).toHaveCount(1);
  await expect(page.getByRole('article')).toContainText(/How to.*Open your settings\.\s+Pick Dark\./s);
  await expect(page.locator('iframe')).toHaveAttribute('src', 'https://www.youtube-nocookie.com/embed/dQw4w9WgXcQ?rel=0');
  await expect(page.getByRole('link', { name: 'Read more' })).toHaveAttribute('target', '_blank');
  await expect(page.getByRole('link', { name: 'Write to us' })).toHaveAttribute('href', 'mailto:hi@tidemark.example');
  await page.getByRole('link', { name: 'All updates' }).click();
  await expect(heading(page, 'News from Tidemark')).toBeVisible();
  expect(api.headers.filter((headers) => headers['authorization'])).toEqual([]);
});

test('somebody who is signed in to the dashboard reads it like everyone else', async ({ page }) => {
  await new Backend().signIn(page);
  const api = await new PublicApi().start(page);
  await expect(heading(page, 'News from Tidemark')).toBeVisible();
  expect(api.headers.filter((headers) => headers['authorization'])).toEqual([]);
});

test('a reaction is kept over a reload, taken back, and undone when it does not arrive', async ({ page }) => {
  const api = await new PublicApi().start(page, `/${id(1)}`);
  await face(page, 'Love it').click();
  await expect(face(page, 'Love it')).toHaveAttribute('aria-pressed', 'true');
  await expect(page.getByText('Thank you.')).toBeVisible();
  await expect.poll(() => api.reactions).toHaveLength(1);
  const { visitorId } = api.reactions[0] as { visitorId: string };
  await page.reload();
  await expect(face(page, 'Love it')).toHaveAttribute('aria-pressed', 'true');
  api.refuses = true;
  await face(page, 'Not for me').click();
  await expect(page.getByText('That did not work. Try again.')).toBeVisible();
  await expect(face(page, 'Love it')).toHaveAttribute('aria-pressed', 'true');
  api.refuses = false;
  await face(page, 'Love it').click();
  await expect(face(page, 'Love it')).toHaveAttribute('aria-pressed', 'false');
  await expect.poll(() => api.reactions).toEqual([{ visitorId, reaction: 'love' }, { visitorId, reaction: null }]);
});

test('a page that is off, an update that is gone, and no connection', async ({ page }) => {
  const api = new PublicApi();
  api.isOn = false;
  await api.start(page);
  await expect(heading(page, 'This page does not exist, or it is turned off.')).toBeVisible();
  // The web server cannot answer 404 for a page that is drawn in the browser.
  expect(await head(page, 'meta[name=robots]', 'content')).toBe('noindex');
  api.isOn = true;
  await page.goto(`/updates/tidemark/${id(99)}`);
  await expect(heading(page, 'This update does not exist. It may have been taken off the page.')).toBeVisible();
  expect(await head(page, 'meta[name=robots]', 'content')).toBe('noindex');
  api.isDown = true;
  await page.goto('/updates/tidemark');
  await expect(heading(page, 'This could not be loaded. Check your connection.')).toBeVisible();
  api.isDown = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(heading(page, 'News from Tidemark')).toBeVisible();
});

test('the language can be chosen, stays in the address, and turns the page around', async ({ page }) => {
  const api = new PublicApi();
  api.languages = [en, ar];
  await api.start(page);
  await page.getByLabel('Language').selectOption('ar');
  await expect(page).toHaveURL(/\?language=ar$/);
  await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  await expect(page.locator('html')).toHaveAttribute('lang', 'ar');
  await page.getByRole('link', { name: 'الوضع الداكن' }).click();
  await expect(page).toHaveURL(/\?language=ar$/);
  await expect(heading(page, 'الوضع الداكن')).toBeVisible();
  await expect(page.getByRole('link', { name: 'كل التحديثات' })).toBeVisible();
  // Not translated: it is read from the left.
  await expect(page.getByText('Work late without tired eyes.')).toHaveCSS('direction', 'ltr');
});

test.describe('in an Arabic browser', () => {
  test.use({ locale: 'ar-TN' });
  test('the page starts in that language', async ({ page }) => {
    const api = new PublicApi();
    api.languages = [en, ar];
    await api.start(page);
    await expect(page.getByRole('link', { name: 'الوضع الداكن' })).toBeVisible();
    await expect(page.locator('html')).toHaveAttribute('dir', 'rtl');
  });
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  for (const language of ['en', 'ar']) {
    test(`fits and has no accessibility problems at ${viewport.width} px in ${language}`, async ({ page }) => {
      await page.setViewportSize(viewport);
      const api = new PublicApi();
      api.languages = [en, ar];
      // A light color: the text on it has to turn black.
      api.accentColor = '#fde047';
      await api.start(page, '', { language });
      const check = async () => {
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id: rule, nodes }) => [rule, ...nodes.map((node) => node.html)])).toEqual([]);
      };
      await expect(heading(page, 'News from Tidemark')).toBeVisible();
      await check();
      await page.getByRole('main').getByRole('listitem').first().getByRole('link').click();
      await expect(page.getByRole('link', { name: 'Read more' })).toBeVisible();
      await check();
    });
  }
}
