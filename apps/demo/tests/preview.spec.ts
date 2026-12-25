/** The dashboard's preview (`fnara-preview.js`) must show a step the way the tour shows it on a site. */
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { Block, PreviewInput, Release, TourFlow, TourStep } from '@fnara/contracts';
import { expect, test, type Page, type PlaywrightWorkerArgs } from '@playwright/test';

const release = fixture as Release;
const tour = release.flows.find((flow): flow is TourFlow => flow.type === 'tour')!;
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const DIM = 'rgba(20, 14, 44, 0.45)';
const VIDEO = 'https://www.youtube.com/watch?v=M7lc1UVf-VE';

type Box = { left: number; top: number; width: number; height: number };
type Sdk = { Fnara: { start(id: string): void }; FnaraPreview: { show(input: PreviewInput): void } };

/** The blocks of the example tour, which the translations of the release belong to. */
const blocksOf = (id: string) => tour.content.steps.find((step) => step.id === id)!.blocks;
const everything: Block[] = [...blocksOf('finish'), { type: 'video', id: 'video', url: VIDEO }];

function step(id: string, more: Partial<TourStep> = {}): TourStep {
  return { id, blocks: blocksOf('hello'), placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', ...more };
}

const input = (steps: TourStep[], more: Partial<PreviewInput> = {}): PreviewInput => ({
  flow: { id: tour.id, type: 'tour', content: { steps, showBack: true, showProgress: true } },
  stepId: steps[steps.length - 1]!.id,
  theme: release.theme,
  languages: release.languages,
  language: 'en',
  ...more,
});

const show = (page: Page, value: PreviewInput) => page.evaluate((value) => (window as unknown as Sdk).FnaraPreview.show(value), value);
const card = (page: Page) => page.locator('#fnara-overlay-root .card');
const part = (page: Page, name: string) => page.locator(`#fnara-overlay-root .${name}`);

/** A blank page of its own, as the dashboard's frame will be. Returns what went wrong on it. */
async function openPreview(page: Page, baseURL: string): Promise<string[]> {
  const errors: string[] = [];
  page.on('pageerror', (error) => errors.push(error.message));
  page.on('console', (message) => message.type() === 'error' && errors.push(message.text()));
  const cdn = baseURL.replace('localhost', '127.0.0.1');
  // A real page first: Chromium lets a page that Playwright made up read nothing from this machine.
  await page.goto('/nothing');
  await page.setContent('<!doctype html><html lang="en"><title>Preview</title><link rel="icon" href="data:,"><body>');
  await page.addScriptTag({ url: `${cdn}/fnara-preview.js` });
  errors.length = 0;
  return errors;
}

/** Plays the tour on the site up to its last step, with a button where the preview has its box. */
async function playOnSite(page: Page, value: PreviewInput, box: Box | undefined, path: string) {
  const targeting = { ...tour.targeting, trigger: { type: 'manual' } };
  const flow = { ...tour, targeting, content: value.flow.content };
  await page.route('**/release.json*', (route) =>
    route.fulfill({ json: { ...release, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }),
  );
  await page.goto(path);
  if (box) {
    await page.evaluate((box) => {
      const target = document.body.appendChild(Object.assign(document.createElement('button'), { id: 'stand', textContent: 'x' }));
      const { left, top, width, height } = box;
      Object.assign(target.style, { position: 'fixed', margin: '0', padding: '0', boxSizing: 'border-box', left: `${left}px`, top: `${top}px`, width: `${width}px`, height: `${height}px` });
    }, box);
  }
  await page.evaluate((id) => (window as unknown as Sdk).Fnara.start(id), tour.id);
  for (let i = 1; i < value.flow.content.steps.length; i++) await card(page).getByRole('button', { name: 'Next' }).click();
}

/**
 * The card and the bright part as they are written, with their places. `preview`: without what only the preview adds,
 * which is that its buttons are not in the Tab order and are marked unavailable, and its video is inert.
 */
const markup = async (page: Page, preview = false) => {
  const written = [
    await card(page).evaluate((element, preview) => {
      const copy = element.cloneNode(true) as HTMLElement;
      if (preview) {
        for (const button of copy.querySelectorAll('button[tabindex="-1"][aria-disabled="true"]')) {
          button.removeAttribute('tabindex');
          button.removeAttribute('aria-disabled');
        }
        copy.querySelector('iframe')?.removeAttribute('inert');
      }
      return copy.outerHTML;
    }, preview),
  ];
  for (const spot of await part(page, 'spot').all()) written.push(await spot.evaluate((element) => element.outerHTML));
  return written;
};

/** The card reaches its place after pictures and fonts, and the player moves it every frame. */
async function settled(page: Page, preview = false) {
  let before: string[] = [];
  await expect(async () => {
    const now = await markup(page, preview);
    const isSame = JSON.stringify(now) === JSON.stringify(before);
    before = now;
    expect(isSame).toBe(true);
  }).toPass({ intervals: [100] });
  return before;
}

const boxOf = async (page: Page, name: string): Promise<Box> => {
  const { x: left, y: top, width, height } = (await part(page, name).boundingBox())!;
  return { left, top, width, height };
};

const element = { selectors: [{ kind: 'css' as const, value: '#stand' }], grade: 'stable' as const };
/** One step before it, so it has Back and two dots. */
const first = step('hello', { size: 'small', blocks: [{ type: 'button', id: 'go', label: 'Next', style: 'primary', action: { type: 'next' } }] });

const CASES: [string, TourStep, { language?: string; path?: string }?][] = [
  ...(['auto', 'top', 'right', 'bottom', 'left', 'center'] as const).map(
    (placement): [string, TourStep] => [`an element, ${placement}`, step('create', { element, placement, size: 'small', blocks: blocksOf('create') })],
  ),
  ['a large card with every block, not dimmed', step('finish', { element, placement: 'bottom', size: 'large', dim: false, blocks: everything })],
  ['the center, dimmed', step('finish', { blocks: everything })],
  ['the center, not dimmed', step('name', { dim: false, size: 'large', blocks: blocksOf('name') })],
  ['right to left', step('create', { element, placement: 'left', blocks: blocksOf('create') }), { language: 'ar', path: '/ar' }],
];

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Video</title></html>' }),
  );
  await page.route('https://cdn.example.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PICTURE }));
});

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height } });

    for (const [name, last, { language = 'en', path = '/home' } = {}] of CASES) {
      test(`the preview and the site show the same: ${name}`, async ({ page, context, baseURL }) => {
        const value = input([first, last], { language });
        const errors = await openPreview(page, baseURL!);
        await show(page, value);
        const preview = await settled(page, true);
        const hasElement = !!last.element;
        const box = hasElement ? await boxOf(page, 'stand-in') : undefined;
        if (!hasElement) await expect(part(page, 'dim')).toHaveCount(last.dim ? 1 : 0);
        if (!hasElement && last.dim) await expect(part(page, 'dim')).toHaveCSS('background-color', DIM);
        await expect(card(page).locator('.back')).toHaveCount(1);

        const site = await context.newPage();
        await site.emulateMedia({ reducedMotion: 'reduce' });
        await site.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
        await site.route('https://cdn.example.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PICTURE }));
        // The site has its own first button, in the language of the page.
        await playOnSite(site, value, box, path);
        await expect(card(site)).toHaveAttribute('style', /left/);
        await expect.poll(() => markup(site)).toEqual(preview);
        expect(errors).toEqual([]);
      });
    }

    test('the card goes to the side the step asks for', async ({ page, baseURL }) => {
      await openPreview(page, baseURL!);
      for (const placement of ['top', 'right', 'bottom', 'left'] as const) {
        await show(page, input([step('create', { element, placement, size: 'small', blocks: blocksOf('create') })]));
        const [box, bright] = [await boxOf(page, 'card'), await boxOf(page, 'stand-in')];
        const isThere = {
          top: box.top + box.height <= bright.top,
          bottom: box.top >= bright.top + bright.height,
          left: box.left + box.width <= bright.left,
          right: box.left >= bright.left + bright.width,
        };
        expect(isThere[placement], placement).toBe(true);
        await expect(part(page, 'arrow')).toBeVisible();
      }
    });
  });
}

for (const [width, height] of [[1280, 800], [390, 844], [600, 500]] as const) {
  test(`an element with its card in the center stays in sight at ${width} by ${height}`, async ({ page, baseURL }) => {
    await page.setViewportSize({ width, height });
    await openPreview(page, baseURL!);
    for (const [size, id] of [['small', 'create'], ['medium', 'finish'], ['large', 'hello']] as const) {
      await show(page, input([step(id, { element, placement: 'center', size, blocks: blocksOf(id) })]));
      await settled(page);
      const [over, bright, box] = [await boxOf(page, 'card'), await boxOf(page, 'spot'), await boxOf(page, 'stand-in')];
      const apart =
        bright.left + bright.width <= over.left || over.left + over.width <= bright.left || bright.top + bright.height <= over.top || over.top + over.height <= bright.top;
      expect(apart, size).toBe(true);
      expect(box.top, size).toBeGreaterThanOrEqual(0);
      expect(box.left, size).toBeGreaterThanOrEqual(0);
      expect(box.height, size).toBeGreaterThanOrEqual(12);
    }
  });
}

test('the keyboard passes the buttons of the preview by, and can still scroll a long card', async ({ page, baseURL }) => {
  await page.setViewportSize({ width: 600, height: 300 });
  await openPreview(page, baseURL!);
  const long: Block[] = [{ type: 'text', id: 'body', text: 'Line\n'.repeat(40) }, ...blocksOf('finish').filter((block) => block.type === 'button')];
  await show(page, input([first, step('finish', { blocks: long })]));
  const focused = () => page.evaluate(() => document.querySelector('#fnara-overlay-root')!.shadowRoot!.activeElement?.className);
  const seen = [];
  for (let i = 0; i < 6; i++) {
    await page.keyboard.press('Tab');
    seen.push(await focused());
  }
  expect(seen.filter((name) => name && name !== 'body')).toEqual([]);
  while ((await focused()) !== 'body') await page.keyboard.press('Tab');
  await page.keyboard.press('PageDown');
  await expect.poll(() => part(page, 'body').evaluate((body) => body.scrollTop)).toBeGreaterThan(0);
});

/** A browser whose scroll bars take up room, as most on Windows do. Playwright hides them. */
async function withScrollBars(
  playwright: PlaywrightWorkerArgs['playwright'],
  baseURL: string,
  viewport: { width: number; height: number },
  run: (page: Page, errors: string[]) => Promise<void>,
) {
  const browser = await playwright.chromium.launch({ ignoreDefaultArgs: ['--hide-scrollbars'] });
  try {
    const page = await browser.newPage({ baseURL, viewport, reducedMotion: 'reduce' });
    await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '' }));
    await run(page, await openPreview(page, baseURL));
  } finally {
    await browser.close();
  }
}

const barOf = (page: Page) => part(page, 'body').evaluate((body: HTMLElement) => body.offsetWidth - body.clientWidth);
const scrolled = (page: Page) => part(page, 'body').evaluate((body) => body.scrollTop);

for (const [name, url] of [['a video', VIDEO], ['a placeholder', '']] as const) {
  test(`a text that gets longer above ${name} leaves no scroll bar behind`, async ({ playwright, baseURL }) => {
    await withScrollBars(playwright, baseURL!, { width: 1280, height: 800 }, async (page, errors) => {
      const draw = (text: string) => show(page, input([step('hello', { blocks: [{ type: 'text', id: 'body', text }, { type: 'video', id: 'video', url }] })]));
      await draw('One line');
      await settled(page);
      await draw('One line\nand another');
      const changed = await settled(page);
      expect(await barOf(page)).toBe(0);

      await show(page, input([step('hello')], { stepId: 'gone' }));
      await draw('One line\nand another');
      expect(changed).toEqual(await settled(page));
      expect(errors).toEqual([]);
    });
  });
}

test('a long card stays where it was scrolled to, after a change and after a change of size', async ({ playwright, baseURL }) => {
  await withScrollBars(playwright, baseURL!, { width: 600, height: 300 }, async (page, errors) => {
    const draw = (title: string) =>
      show(page, input([step('hello', { blocks: [{ type: 'heading', id: 'title', text: title }, { type: 'video', id: 'video', url: VIDEO }, { type: 'text', id: 'body', text: 'Line\n'.repeat(30) }] })]));
    await draw('Before');
    await settled(page);
    expect(await barOf(page)).toBeGreaterThan(0);
    await part(page, 'body').evaluate((body) => (body.scrollTop = 120));
    await draw('After');
    expect(await scrolled(page)).toBe(120);
    const height = () => part(page, 'body').evaluate((body) => body.clientHeight);
    const before = await height();
    await page.setViewportSize({ width: 600, height: 340 });
    await expect.poll(height).toBeGreaterThan(before);
    expect(await scrolled(page)).toBe(120);
    expect(errors).toEqual([]);
  });
});

test('the preview follows a change of its size, and a picture that loads late', async ({ page, baseURL }) => {
  let load = () => {};
  const loading = new Promise<void>((resolve) => (load = resolve));
  await page.route('https://cdn.example.com/**', async (route) => {
    await loading;
    await route.fulfill({ contentType: 'image/png', body: PICTURE });
  });
  await openPreview(page, baseURL!);
  await show(page, input([step('finish', { blocks: blocksOf('finish') })]));
  const before = await boxOf(page, 'card');
  load();
  // The picture makes the card higher, and nothing of it is cut off.
  await expect.poll(async () => (await boxOf(page, 'card')).height).toBeGreaterThan(before.height + 50);
  await expect.poll(() => part(page, 'body').evaluate((body) => body.scrollHeight - body.clientHeight)).toBe(0);

  await page.setViewportSize({ width: 600, height: 500 });
  await expect
    .poll(async () => {
      const { left, top, width, height } = await boxOf(page, 'card');
      return [Math.round(left + width / 2), Math.round(top + height / 2)];
    })
    .toEqual([300, 250]);
});

test('an unfinished draft shows something, loads nothing and keeps nothing', async ({ page, baseURL }) => {
  const errors = await openPreview(page, baseURL!);
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  const halfway: Block[] = [
    { type: 'heading', id: 'title', text: '' },
    { type: 'text', id: 'body', text: '' },
    { type: 'image', id: 'none', url: '', alt: '' },
    { type: 'image', id: 'half', url: '/logout', alt: 'A list of projects' },
    { type: 'video', id: 'video', url: 'https://www.youtube.com/watch?v=M7l' },
    { type: 'button', id: 'go', label: '', style: 'primary', action: { type: 'open_page', url: 'htt', newTab: false } },
  ];
  for (const [blocks, placement] of [[halfway, 'center'], [halfway, 'right'], [[], 'auto']] as const) {
    await show(page, input([step('create', { blocks: [...blocks], placement })]));
    await expect(card(page)).toBeVisible();
    await expect(part(page, 'close')).toBeVisible();
  }
  await show(page, input([step('create', { blocks: halfway })]));
  await expect(part(page, 'placeholder')).toHaveText(['', 'A list of projects', 'Video']);
  expect(asked).toEqual([]);
  expect(await page.evaluate(() => localStorage.length + sessionStorage.length)).toBe(0);
  expect(errors).toEqual([]);
});

test('buttons and the video of the preview do nothing', async ({ page, context, baseURL }) => {
  await openPreview(page, baseURL!);
  await show(page, input([step('finish', { blocks: everything })]));
  const before = await settled(page);
  for (const name of ['Read the docs', 'Done', 'Close']) await card(page).getByRole('button', { name }).click({ force: true });
  await part(page, 'video').scrollIntoViewIfNeeded();
  const video = (await part(page, 'video').boundingBox())!;
  await page.mouse.click(video.x + video.width / 2, video.y + video.height / 2);
  expect(await page.evaluate(() => document.querySelector('#fnara-overlay-root')!.shadowRoot!.activeElement?.tagName)).not.toBe('IFRAME');
  expect(context.pages()).toHaveLength(1);
  expect(page.url()).toContain('/nothing');
  await expect(card(page)).toBeVisible();
  expect(await markup(page)).toEqual(before);
});

test('a change draws only what changed, and does not load the video again', async ({ page, baseURL }) => {
  await openPreview(page, baseURL!);
  let loads = 0;
  page.on('request', (request) => request.url().startsWith('https://www.youtube-nocookie.com/') && loads++);
  const video: Block = { type: 'video', id: 'video', url: VIDEO };
  const [title, body] = blocksOf('hello') as [Block, Block];
  const draw = (blocks: Block[], more: Partial<TourStep> = {}, language = 'en') => show(page, input([step('hello', { blocks, ...more })], { language }));

  await draw([title, video, body]);
  await expect.poll(() => loads).toBe(1);
  const frame = await part(page, 'video').elementHandle();
  const shown = await card(page).elementHandle();
  for (let i = 1; i <= 5; i++) await draw([{ type: 'heading', id: 'title', text: 'Typing'.slice(0, i) }, video, body]);
  await draw([video, title, body], { size: 'large' });
  await draw([body, title, video], { dim: false, placement: 'right' });
  await draw([title, video, body], {}, 'ar');
  await expect(part(page, 'body').locator('> *')).toHaveCount(3);
  await expect(card(page).getByRole('heading')).toHaveText('مرحبا بك في User Guider');
  // Long enough for another load to be asked for.
  await page.waitForTimeout(500);
  expect(loads).toBe(1);
  for (const kept of [frame!, shown!]) expect(await kept.evaluate((element) => element.isConnected)).toBe(true);

  await draw([{ ...video, url: `${VIDEO}&t=30` }]);
  await expect.poll(() => loads).toBe(2);
});

test('a visitor of a site does not download the preview', async ({ page }) => {
  const files: string[] = [];
  page.on('request', (request) => files.push(new URL(request.url()).pathname));
  await page.goto('/home');
  await expect(card(page)).toBeVisible();
  expect(files).toContain('/fnara-tour.js');
  expect(files.filter((file) => file.includes('preview'))).toEqual([]);
});
