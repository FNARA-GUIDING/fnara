/**
 * The card of a tour in a browser whose scroll bars take up room, as most on Windows do. A scroll bar makes a picture or
 * video in the card narrower and so less high, which must not become the limit of the card.
 */
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { Block, Release, TourFlow } from '@fnara/contracts';
import { expect, test, type Browser, type Page } from '@playwright/test';

const release = fixture as Release;
const tour = release.flows.find((flow): flow is TourFlow => flow.type === 'tour')!;
const svg = (height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="${height}"><rect width="400" height="${height}"/></svg>`;

const video: Block = { type: 'video', id: 'video', url: 'https://www.youtube.com/watch?v=M7lc1UVf-VE' };
const picture: Block = { type: 'image', id: 'picture', url: 'https://cdn.example.com/a.svg', alt: '' };
/** High enough to be held back by `max-height: 40vh` in a short window. */
const tall: Block = { ...picture, url: 'https://cdn.example.com/tall.svg' };
const text = (value: string): Block => ({ type: 'text', id: 'text', text: value });
const sentences = text('This sentence is long enough to wrap onto more lines when the card gets narrower. '.repeat(3));

let browser: Browser;
test.beforeAll(async ({ playwright }) => (browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] })));
test.afterAll(() => browser.close());

/** Plays a tour of one step in the center. `picture`: what the answer for the picture waits for. */
async function play(baseURL: string, blocks: Block[], width: number, height: number, wait = Promise.resolve()) {
  const page = await browser.newPage({ baseURL, viewport: { width, height }, reducedMotion: 'reduce' });
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
  await page.route('https://cdn.example.com/**', async (route) => {
    await wait;
    await route.fulfill({ contentType: 'image/svg+xml', body: svg(route.request().url().endsWith('tall.svg') ? 300 : 100) });
  });
  const targeting = { ...tour.targeting, trigger: { type: 'manual' } };
  const steps = [{ id: 'one', blocks, placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait' }];
  const flow = { ...tour, targeting, content: { showBack: true, showProgress: true, steps } };
  await page.route('**/release.json*', (route) =>
    route.fulfill({ json: { ...release, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto('/home');
  await page.evaluate((id) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(id), tour.id);
  await expect(card(page)).toBeVisible();
  return page;
}

const card = (page: Page) => page.locator('#fnara-overlay-root .card');
const body = (page: Page) => page.locator('#fnara-overlay-root .body');
const barOf = (page: Page) => body(page).evaluate((body: HTMLElement) => body.offsetWidth - body.clientWidth);
const scrolled = (page: Page) => body(page).evaluate((body) => body.scrollTop);
const heightOf = (page: Page) => body(page).evaluate((body) => body.clientHeight);

/** The card as it is written, with its place, once it stopped changing. */
async function settled(page: Page) {
  let before = '';
  await expect(async () => {
    const now = await card(page).evaluate((element) => element.outerHTML);
    const isSame = now === before;
    before = now;
    expect(isSame).toBe(true);
  }).toPass({ intervals: [100] });
  return before;
}

const loaded = (page: Page) =>
  expect.poll(() => page.locator('#fnara-overlay-root img').evaluate((img: HTMLImageElement) => img.complete)).toBe(true);

/** The card looks like one that was drawn now, in a window of this size, and has no scroll bar. */
async function expectFresh(page: Page, baseURL: string, blocks: Block[]) {
  const changed = await settled(page);
  expect(await barOf(page)).toBe(0);
  const { width, height } = page.viewportSize()!;
  const fresh = await play(baseURL, blocks, width, height);
  if (blocks.some((block) => block.type === 'image')) await loaded(fresh);
  expect(changed).toEqual(await settled(fresh));
  await fresh.close();
  await page.close();
}

test('a picture that loads late above a video leaves no scroll bar behind', async ({ baseURL }) => {
  let load = () => {};
  const loading = new Promise<void>((resolve) => (load = resolve));
  const page = await play(baseURL!, [picture, video], 1280, 900, loading);
  await settled(page);
  const before = await heightOf(page);
  load();
  await expect.poll(() => heightOf(page)).toBeGreaterThan(before + 50);
  await expectFresh(page, baseURL!, [picture, video]);
});

test('a window that gets narrower leaves no scroll bar behind', async ({ baseURL }) => {
  const page = await play(baseURL!, [sentences, video], 1280, 900);
  await settled(page);
  await page.setViewportSize({ width: 340, height: 900 });
  await expectFresh(page, baseURL!, [sentences, video]);
});

test('a card that gets room again loses its scroll bar', async ({ baseURL }) => {
  const page = await play(baseURL!, [sentences, video], 600, 300);
  await settled(page);
  expect(await barOf(page)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 600, height: 900 });
  await expectFresh(page, baseURL!, [sentences, video]);
});

test('a window that gets taller leaves no scroll bar behind, when a picture was held back by its height', async ({ baseURL }) => {
  const blocks = [tall, text('Line\n'.repeat(20))];
  const page = await play(baseURL!, blocks, 600, 768);
  await loaded(page);
  await settled(page);
  expect(await barOf(page)).toBeGreaterThan(0);
  await page.setViewportSize({ width: 600, height: 900 });
  await expectFresh(page, baseURL!, blocks);
});

const long = [video, text('Line\n'.repeat(30))];

test('a long card stays where it was scrolled to, with the focus, when the window changes', async ({ baseURL }) => {
  const page = await play(baseURL!, long, 600, 300);
  await settled(page);
  await body(page).focus();
  await body(page).evaluate((body) => (body.scrollTop = 120));
  // Higher, then narrower: the second makes the card narrower too, so its parts are measured again.
  for (const [width, height] of [[600, 340], [340, 340]] as const) {
    const before = await card(page).evaluate((element) => element.outerHTML);
    await page.setViewportSize({ width, height });
    await expect.poll(() => card(page).evaluate((element) => element.outerHTML)).not.toBe(before);
    await settled(page);
    expect(await scrolled(page)).toBe(120);
    await expect(body(page)).toBeFocused();
  }
  await page.close();
});

test('nothing is measured again while the page or the card is scrolled', async ({ baseURL }) => {
  const page = await play(baseURL!, long, 600, 300);
  await page.evaluate(() => (document.body.appendChild(document.createElement('div')).style.height = '3000px'));
  await settled(page);
  // The limit is written only when it changes. Lifting it to measure would be a change.
  await body(page).evaluate((body) => {
    const writes: string[] = [];
    new MutationObserver((records) => writes.push(...records.map(() => 'style'))).observe(body, { attributeFilter: ['style'] });
    Object.assign(window, { writes });
  });
  await body(page).focus();
  for (let i = 0; i < 3; i++) await page.keyboard.press('ArrowDown');
  await page.mouse.move(5, 5);
  await page.mouse.wheel(0, 600);
  await page.keyboard.press('PageDown');
  await page.waitForTimeout(500);
  expect(await scrolled(page)).toBeGreaterThan(0);
  expect(await page.evaluate(() => (window as unknown as { writes: string[] }).writes)).toEqual([]);
  await page.close();
});
