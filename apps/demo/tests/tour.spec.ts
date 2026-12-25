import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { Block, ButtonAction, ElementTarget, Release, TourFlow, TourStep } from '@fnara/contracts';
import { expect, test, type Locator, type Page } from '@playwright/test';

const release = fixture as Release;
const PICTURE = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg==', 'base64');
const DIM = 'rgba(20, 14, 44, 0.45)';

const css = (value: string): ElementTarget => ({ selectors: [{ kind: 'css', value }], grade: 'stable' });
const testid = (value: string): ElementTarget => ({ selectors: [{ kind: 'testid', value }], grade: 'stable' });
const button = (action: ButtonAction, label = 'Next'): Block => ({ type: 'button', id: `b-${label.replaceAll(' ', '-')}`, label, style: 'primary', action });

/** A step beside `element`, or in the center without one. Its heading is its id. */
function step(id: string, element?: ElementTarget, more: Partial<TourStep> = {}): TourStep {
  return {
    id,
    blocks: [{ type: 'heading', id: 'title', text: id }, button({ type: 'next' })],
    placement: element ? 'auto' : 'center',
    size: 'small',
    dim: true,
    advance: { type: 'button' },
    onMissing: 'wait',
    ...(element && { element }),
    ...more,
  };
}

const card = (page: Page, name?: string) => page.locator('#fnara-overlay-root').getByRole('dialog', name ? { name, exact: true } : {});
const spot = (page: Page) => page.locator('#fnara-overlay-root .spot');
const next = (page: Page) => card(page).getByRole('button', { name: 'Next' }).click();
const progressOf = (page: Page) =>
  page.evaluate(() => JSON.parse(localStorage.getItem('fnara:pk_demo_local:progress') ?? '{}').flows?.['welcome-tour']?.state);

/**
 * What the person gets from an ended tour: loaded anew, with rules that would start it, it stays away and the next
 * tour comes instead.
 */
async function expectGoneForGood(page: Page) {
  const tour = release.flows.find((flow) => flow.type === 'tour')!;
  const flows = [['gone', 90], ['other', 10]].map(([name, priority]) => ({
    ...tour,
    ...(name === 'other' && { id: 'other-tour' }),
    targeting: { ...tour.targeting, pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority },
    content: { ...tour.content, steps: [step(`${name}`)] },
  }));
  await page.route('**/release.json*', (route) =>
    route.fulfill({ json: { ...release, frequency: {}, flows }, headers: { 'access-control-allow-origin': '*' } }),
  );
  // The SDK keeps the release it has.
  await page.evaluate(() => localStorage.removeItem('fnara:pk_demo_local:release'));
  await page.reload();
  await expect(card(page, 'other')).toBeVisible();
  await expect(card(page, 'gone')).toHaveCount(0);
}

type Sdk = { Fnara: { start(id: string): void; reset(): void } };
const start = (page: Page) => page.evaluate(() => (window as unknown as Sdk).Fnara.start('welcome-tour'));

/** Nothing of the tour is left, and the page can be used. The buttons in the corners belong to other guides. */
async function expectNoTrace(page: Page) {
  await expect(page.locator('#fnara-overlay-root .layer:not(:has(.corner))')).toHaveCount(0);
  await page.getByRole('heading', { level: 1 }).click({ trial: true });
}

/** Puts a tour with these steps in the release, for everyone who asks for it. */
async function serve(page: Page, steps: TourStep[], content: Partial<TourFlow['content']> = {}) {
  const tour = release.flows.find((flow) => flow.type === 'tour')!;
  const targeting = { ...tour.targeting, trigger: { type: 'manual' } };
  const flow = { ...tour, targeting, content: { ...tour.content, ...content, steps } };
  await page.route('**/release.json*', (route) =>
    route.fulfill({ json: { ...release, flows: [flow] }, headers: { 'access-control-allow-origin': '*' } }),
  );
}

async function play(page: Page, steps: TourStep[], { path = '/home', ...content }: Partial<TourFlow['content']> & { path?: string } = {}) {
  await serve(page, steps, content);
  await page.goto(path);
  await start(page);
}

/** The usual menu button: opening puts the focus on the first item, and the menu closes when the focus leaves it or on a press outside. */
const addFocusMenu = (page: Page) =>
  page.evaluate(() => {
    document.querySelector('main')!.insertAdjacentHTML(
      'beforeend',
      `<div id="focus-menu"><button id="opener" aria-haspopup="menu">Open</button>
       <div role="menu" hidden><button role="menuitem" id="first">First</button><button role="menuitem" id="second">Second</button></div></div>`,
    );
    const box = document.querySelector<HTMLElement>('#focus-menu')!;
    const menu = box.querySelector<HTMLElement>('[role=menu]')!;
    const opener = box.querySelector<HTMLElement>('#opener')!;
    opener.dataset.clicks = '0';
    opener.addEventListener('click', () => {
      opener.dataset.clicks = `${Number(opener.dataset.clicks) + 1}`;
      menu.hidden = !menu.hidden;
      box.querySelector<HTMLElement>('#first')!.focus();
    });
    box.addEventListener('focusout', (event) => {
      if (!box.contains(event.relatedTarget as Node)) menu.hidden = true;
    });
    addEventListener('pointerdown', (event) => box.contains(event.target as Node) || (menu.hidden = true), true);
  });
/**
 * A popover that is not modal: opening puts the focus on its first field, and it closes when the focus or a press goes
 * elsewhere. `attributes` say what it is. Like most libraries, it is not next to its button.
 */
const addPopover = (page: Page, attributes: string) =>
  page.evaluate((attributes) => {
    document.querySelector('main')!.insertAdjacentHTML('beforeend', '<button id="opener">Filter</button>');
    document.body.insertAdjacentHTML(
      'beforeend',
      `<div id="pop" ${attributes} hidden><input id="first" aria-label="Name"><button id="second">Apply</button><button id="third">Clear</button></div>`,
    );
    const pop = document.querySelector<HTMLElement>('#pop')!;
    // The card must be placed in the window, not in this box.
    Object.assign(pop.style, { position: 'absolute', inset: '200px auto auto 40px', transform: 'translateX(10px)', overflow: 'hidden' });
    const opener = document.querySelector<HTMLElement>('#opener')!;
    opener.dataset.clicks = '0';
    opener.addEventListener('click', () => {
      opener.dataset.clicks = `${Number(opener.dataset.clicks) + 1}`;
      pop.hidden = false;
      if (pop.popover) pop.showPopover();
      document.querySelector<HTMLElement>('#first')!.focus();
    });
    const close = (event: Event) => pop.contains(event.target as Node) || (pop.hidden = true);
    document.addEventListener('focusin', close);
    document.addEventListener('pointerdown', close);
  }, attributes);
const clicksOnOpener = async (page: Page) => Number(await page.locator('#opener').getAttribute('data-clicks'));

/** Once it stopped moving. */
async function boxOf(page: Page, locator = card(page)) {
  let before = '';
  await expect(async () => {
    const now = JSON.stringify(await locator.boundingBox());
    const isSame = now === before;
    before = now;
    expect(isSame).toBe(true);
  }).toPass({ intervals: [60] });
  return JSON.parse(before) as { x: number; y: number; width: number; height: number };
}

async function expectInside(page: Page) {
  const box = await boxOf(page);
  const view = page.viewportSize()!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.y).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(view.width);
  expect(box.y + box.height).toBeLessThanOrEqual(view.height);
  return box;
}

/** The bright part is around this element. Asks the mouse, because browsers do not agree on the numbers of a zoomed page. */
async function expectSpotAround(page: Page, target: Locator) {
  const { x, y, width, height } = await boxOf(page, spot(page));
  const isHit = async (x: number, y: number) => {
    await page.mouse.move(x, y);
    return target.evaluate((element) => element.matches(':hover'));
  };
  // The bright part starts 6 pixels outside of the element.
  for (const [inside, isInside] of [[9, true], [3, false]] as const) {
    expect(await isHit(x + inside, y + height / 2), 'left').toBe(isInside);
    expect(await isHit(x + width - inside, y + height / 2), 'right').toBe(isInside);
    expect(await isHit(x + width / 2, y + inside), 'top').toBe(isInside);
    expect(await isHit(x + width / 2, y + height - inside), 'bottom').toBe(isInside);
  }
}

/** Plays a tour over a page that `root` zooms: at the top, far down, in an iframe, and in the center. */
async function checkZoomed(page: Page, root: 'html' | 'body', zoom: number) {
  await serve(page, [
    step('high', testid('new-project')),
    step('low', css('#low')),
    step('frame', css('#inner')),
    step('center', undefined, { dim: false }),
    step('dark'),
  ]);
  await page.goto('/home');
  await page.evaluate(
    ([root, zoom]) => {
      document.body.insertAdjacentHTML(
        'beforeend',
        `<div id="space"></div><button id="low">Low</button><br><iframe title="Inner" srcdoc="<button id=inner>Inner</button>"></iframe><div id="end"></div>`,
      );
      for (const id of ['space', 'end']) document.getElementById(id)!.style.height = '2000px';
      document.querySelector<HTMLElement>(root)!.style.zoom = `${zoom}`;
    },
    [root, zoom] as const,
  );
  await start(page);
  const targets: Record<string, Locator | undefined> = {
    high: page.getByTestId('new-project'),
    low: page.locator('#low'),
    frame: page.frameLocator('iframe[title=Inner]').locator('#inner'),
  };
  for (const name of ['high', 'low', 'frame', 'center', 'dark']) {
    await expect(card(page, name)).toBeVisible();
    const box = await expectInside(page);
    const view = await page.evaluate(() => ({ width: visualViewport!.width, height: visualViewport!.height }));
    expect(box.width).toBeCloseTo(Math.min(targets[name] ? 280 : 380, page.viewportSize()!.width - 24), 0);
    if (targets[name]) {
      expect(overlaps(box, await boxOf(page, spot(page)))).toBe(false);
      await expectSpotAround(page, targets[name]);
    } else {
      expect(Math.abs(box.x + box.width / 2 - view.width / 2)).toBeLessThan(1);
      expect(Math.abs(box.y + box.height / 2 - view.height / 2)).toBeLessThan(1);
    }
    await card(page).getByRole('button', { name: 'Close' }).click({ trial: true });
    await next(page);
  }
  await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
}

const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) =>
  a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;

test.beforeEach(async ({ page }) => {
  await page.route('https://www.youtube-nocookie.com/**', (route) =>
    route.fulfill({ contentType: 'text/html', body: '<!doctype html><html lang="en"><title>Video</title></html>' }),
  );
  await page.route('https://cdn.example.com/**', (route) => route.fulfill({ contentType: 'image/png', body: PICTURE }));
});

for (const [width, height] of [[1280, 800], [390, 844]] as const) {
  test.describe(`at ${width} px`, () => {
    test.use({ viewport: { width, height } });

    test('the example tour starts by itself and plays to the end, without accessibility problems', async ({ page }) => {
      const check = async () => {
        await expectInside(page);
        const { violations } = await new AxeBuilder({ page }).analyze();
        expect(violations.map(({ id, nodes }) => [id, nodes.map((node) => node.html)])).toEqual([]);
      };
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/home');

      await expect(card(page, 'Welcome to User Guider')).toBeVisible();
      await expect(card(page).locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/M7lc1UVf-VE/);
      expect(await progressOf(page)).toBe('started');
      await check();
      await card(page).getByRole('button', { name: 'Start' }).click();

      await expect(card(page, 'Create your first project')).toBeVisible();
      expect(overlaps(await boxOf(page), (await page.getByTestId('new-project').boundingBox())!)).toBe(false);
      await check();
      await page.getByTestId('new-project').click();

      await expect(card(page, 'Give it a name')).toBeVisible();
      const field = page.getByLabel('Project name');
      await expect(field).toBeFocused();
      await expect(page.getByRole('status')).toContainText('Give it a name');
      await check();
      await page.keyboard.type('Wi');
      await page.waitForTimeout(1500);
      await expect(card(page, 'Give it a name')).toBeVisible();
      await page.keyboard.type('n');

      await expect(card(page, 'Export your data')).toBeVisible();
      await expect(page.getByRole('menuitem', { name: 'Export' })).toBeVisible();
      await check();
      await page.getByRole('menuitem', { name: 'Export' }).hover();

      await expect(card(page, 'You are ready')).toBeVisible();
      await check();
      await card(page).getByRole('button', { name: 'Done' }).click();
      await expectNoTrace(page);
      expect(await progressOf(page)).toBe('completed');
    });

    test('the page is dark around the element, which stays bright and works', async ({ page }) => {
      await play(page, [step('one', testid('new-project')), step('two', testid('new-project'), { dim: false })]);
      await expect(spot(page)).toHaveCSS('box-shadow', new RegExp(`${DIM.replace(/[()]/g, '\\$&')} 0px 0px 0px 9999px`));
      const box = await boxOf(page, spot(page));
      const element = (await page.getByTestId('new-project').boundingBox())!;
      expect(box.x).toBeCloseTo(element.x - 6, 0);
      expect(box.width).toBeCloseTo(element.width + 12, 0);
      await page.getByTestId('new-project').click();
      await expect(page.locator('#project-form')).toBeVisible();
      await next(page);
      await expect(card(page, 'two')).toBeVisible();
      await expect(spot(page)).not.toHaveCSS('box-shadow', /9999px/);
    });

    test('the card flips and shifts near an edge, and follows scrolling and resizing', async ({ page }) => {
      await serve(page, [step('low', css('#low'), { placement: 'bottom' }), step('high', testid('new-project'), { placement: 'top' })]);
      await page.goto('/home');
      await page.evaluate(() => {
        document.body.insertAdjacentHTML('beforeend', '<div id="space"></div><button id="low">Low</button><div id="end"></div>');
        document.querySelector<HTMLElement>('#space')!.style.height = '2000px';
      });
      await start(page);
      // Brought into view, to the bottom of the window because the page ends there.
      const low = page.locator('#low');
      await expect(low).toBeInViewport();
      let box = await expectInside(page);
      let element = (await low.boundingBox())!;
      expect(box.y + box.height).toBeLessThan(element.y);

      await page.evaluate(() => (document.querySelector<HTMLElement>('#end')!.style.height = '2000px'));
      await page.mouse.wheel(0, 500);
      box = await expectInside(page);
      element = (await low.boundingBox())!;
      expect(box.y).toBeGreaterThan(element.y);

      await page.setViewportSize({ width: 320, height: 600 });
      await expectInside(page);
      await next(page);
      // No room above the header.
      box = await expectInside(page);
      element = (await page.getByTestId('new-project').boundingBox())!;
      expect(box.y).toBeGreaterThan(element.y);
    });

    for (const [name, style] of [
      ['moves', { transform: 'translateX(100px)', margin: '50px' }],
      ['filters', { filter: 'contrast(1.1)' }],
      ['is about to move', { willChange: 'transform' }],
    ] as const) {
      for (const hasTopLayer of [true, false]) {
        test(`the card and the bright part are right on a page that ${name} its body${hasTopLayer ? '' : ', in a browser without popovers'}`, async ({ page }) => {
          if (!hasTopLayer) await page.addInitScript(() => delete (HTMLElement.prototype as Partial<HTMLElement>).showPopover);
          await serve(page, [step('high', testid('new-project')), step('low', css('#low')), step('center', undefined, { dim: false }), step('dark')]);
          await page.goto('/home');
          await page.evaluate((style) => {
            document.body.insertAdjacentHTML('beforeend', '<div id="space"></div><button id="low">Low</button><div id="end"></div>');
            for (const id of ['space', 'end']) document.getElementById(id)!.style.height = '2000px';
            Object.assign(document.body.style, style);
          }, style);
          await start(page);
          for (const [name, target] of [['high', page.getByTestId('new-project')], ['low', page.locator('#low')]] as const) {
            await expect(card(page, name)).toBeVisible();
            // Again until the page has stopped scrolling: it is slow to draw here, and can stand still halfway.
            await expect(async () => {
              await expect(target).toBeInViewport({ ratio: 1, timeout: 100 });
              const box = await expectInside(page);
              const bright = await boxOf(page, spot(page));
              const element = (await target.boundingBox())!;
              expect(bright.x).toBeCloseTo(element.x - 6, 0);
              expect(bright.y).toBeCloseTo(element.y - 6, 0);
              expect(overlaps(box, element)).toBe(false);
            }).toPass({ timeout: 5000 });
            await next(page);
          }
          for (const name of ['center', 'dark']) {
            await expect(card(page, name)).toBeVisible();
            const box = await expectInside(page);
            expect(Math.abs(box.x + box.width / 2 - (await page.evaluate(() => visualViewport!.width)) / 2)).toBeLessThan(1);
            await next(page);
          }
          await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
        });
      }
    }

    for (const root of ['html', 'body'] as const) {
      for (const zoom of [1.25, 0.8]) {
        test(`the card and the bright part are right on a page that zooms its ${root} by ${zoom}`, ({ page }) => checkZoomed(page, root, zoom));

        test(`the same in a browser that measures zoomed elements the old way: ${root} by ${zoom}`, async ({ playwright, baseURL }) => {
          const browser = await playwright.chromium.launch({ args: ['--disable-features=StandardizedBrowserZoom'] });
          const page = await browser.newPage({ baseURL: baseURL!, viewport: { width, height } });
          await checkZoomed(page, root, zoom);
          expect(await page.evaluate(() => 'currentCSSZoom' in Element.prototype)).toBe(false);
          await browser.close();
        });
      }
    }

    test('a card that has no room beside the element gets less high and scrolls', async ({ page }) => {
      const blocks: Block[] = [{ type: 'heading', id: 'title', text: 'long' }, { type: 'text', id: 'body', text: 'Line\n'.repeat(80) }, button({ type: 'next' })];
      await play(page, [step('long', testid('new-project'), { blocks, placement: 'bottom', size: width < 500 ? 'large' : 'small' }), step('center', undefined, { blocks })]);
      await expect(card(page)).toBeVisible();
      expect(overlaps(await expectInside(page), (await page.getByTestId('new-project').boundingBox())!)).toBe(false);
      await next(page);
      await expectInside(page);
      await next(page);
      await expectNoTrace(page);
    });

    test('the keyboard gets to a text that has to scroll only later', async ({ page }) => {
      const blocks: Block[] = [{ type: 'heading', id: 'title', text: 'one' }, { type: 'text', id: 'body', text: 'Line\n'.repeat(12) }, button({ type: 'next' })];
      await play(page, [step('one', undefined, { blocks })]);
      const text = card(page, 'one').locator('.body');
      await expect(text).toHaveAttribute('tabindex', '-1');
      await page.setViewportSize({ width, height: 250 });
      await expect(text).toHaveAttribute('tabindex', '0');
      await page.setViewportSize({ width, height });
      await expect(text).toHaveAttribute('tabindex', '-1');
    });

    test('an Arabic page gets the Arabic tour, from right to left', async ({ page }) => {
      // axe would measure the contrast of a card that is still fading in.
      await page.emulateMedia({ reducedMotion: 'reduce' });
      await page.goto('/ar');
      await page.getByRole('button', { name: 'ابدأ الجولة' }).click();
      await expect(card(page, 'مرحبا بك في User Guider')).toBeVisible();
      const heading = card(page).getByRole('heading');
      await expect(heading).toHaveCSS('direction', 'rtl');
      const box = await expectInside(page);
      const close = (await card(page).getByRole('button', { name: 'إغلاق' }).boundingBox())!;
      const dots = (await card(page).getByRole('img', { name: 'الخطوة 1 من 5' }).boundingBox())!;
      const begin = (await card(page).getByRole('button', { name: 'ابدأ' }).boundingBox())!;
      expect(close.x).toBeLessThan(box.x + box.width / 2);
      expect(dots.x).toBeGreaterThan(begin.x);

      await card(page).getByRole('button', { name: 'ابدأ' }).click();
      await expect(card(page, 'أنشئ أول مشروع لك')).toBeVisible();
      // Not translated in the example: the main language, in its own direction.
      const body = card(page).getByText('Click the button to open the form.');
      await expect(body).toHaveAttribute('lang', 'en');
      await expect(body).toHaveCSS('direction', 'ltr');
      expect((await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze()).violations).toEqual([]);
    });

    test.describe('an element that is missing', () => {
      const gone = css('#not-there');

      test('is waited for, with nothing on the page meanwhile, and then the tour moves on', async ({ page }) => {
        await page.clock.install();
        await play(page, [step('one'), step('two', gone), step('three')]);
        await next(page);
        await expect(card(page)).toHaveCount(0);
        await page.clock.runFor(10_000);
        await expect(card(page)).toHaveCount(0);
        await expect(spot(page)).toHaveCount(0);
        await page.getByRole('heading', { level: 1 }).click({ trial: true });
        await page.clock.runFor(6000);
        await expect(card(page, 'three')).toBeVisible();
      });

      test('is found when it comes late', async ({ page }) => {
        await play(page, [step('late', css('#late'))]);
        await page.waitForTimeout(700);
        await page.evaluate(() => document.querySelector('main')!.insertAdjacentHTML('beforeend', '<p id="late">Late</p>'));
        await expect(card(page, 'late')).toBeVisible();
      });

      test('is skipped at once', async ({ page }) => {
        await play(page, [step('one'), step('two', gone, { onMissing: 'skip' }), step('three')]);
        await next(page);
        await expect(card(page, 'three')).toBeVisible({ timeout: 800 });
      });

      test('leaves the card in the center, with a button to go on', async ({ page }) => {
        await play(page, [step('one', gone, { onMissing: 'center', advance: { type: 'click' } }), step('two')]);
        await expect(card(page, 'one')).toBeVisible();
        const box = await boxOf(page);
        expect(box.x + box.width / 2).toBeCloseTo(width / 2, 0);
        await next(page);
        await expect(card(page, 'two')).toBeVisible();
      });

      test('ends the tour on the last step, and leaves no trace', async ({ page }) => {
        await page.clock.install();
        await play(page, [step('one'), step('two', gone)]);
        await next(page);
        await page.clock.runFor(16_000);
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('started');
      });

      test('that went away takes the dark page with it, and the step comes back with it', async ({ page }) => {
        await play(page, [step('one', testid('new-project'))]);
        await expect(card(page, 'one')).toBeVisible();
        const show = (isShown: boolean) =>
          page.evaluate((isShown) => (document.querySelector<HTMLElement>('[data-testid=new-project]')!.hidden = !isShown), isShown);
        await show(false);
        await expect(card(page)).toHaveCount(0);
        await expect(spot(page)).toHaveCount(0);
        await show(true);
        await expect(card(page, 'one')).toBeVisible();
      });

      test('that the site drew again keeps its step, without a blink', async ({ page }) => {
        await play(page, [step('one', testid('new-project'), { advance: { type: 'click' } }), step('two')]);
        await expect(card(page, 'one')).toBeVisible();
        const before = await card(page).elementHandle();
        await page.evaluate(() => {
          const old = document.querySelector('[data-testid=new-project]')!;
          old.replaceWith(old.cloneNode(true));
        });
        await page.waitForTimeout(100);
        expect(await before!.evaluate((element) => element.isConnected)).toBe(true);
        await page.getByTestId('new-project').click();
        await expect(card(page, 'two')).toBeVisible();
      });
    });

    test.describe('steps', () => {
      test('are skipped when an element is, or is not, on the page', async ({ page }) => {
        await play(page, [
          step('present', undefined, { skipWhen: { is: 'present', element: testid('new-project') } }),
          step('absent', undefined, { skipWhen: { is: 'absent', element: css('#not-there') } }),
          step('shown', undefined, { skipWhen: { is: 'absent', element: testid('new-project') } }),
          step('last', undefined, { skipWhen: { is: 'present', element: testid('new-project') } }),
        ]);
        await expect(card(page, 'shown')).toBeVisible();
        await next(page);
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('completed');
      });

      test('open a menu with a click first, and move on with a click in it', async ({ page }) => {
        const item: ElementTarget = { selectors: [{ kind: 'role', value: 'menuitem', name: 'Archive' }], grade: 'usable' };
        await play(page, [step('one', item, { reveal: { action: 'click', element: testid('more-menu') }, advance: { type: 'click' } }), step('two')]);
        await expect(card(page, 'one')).toBeVisible();
        await page.getByRole('menuitem', { name: 'Archive' }).click();
        await expect(card(page, 'two')).toBeVisible();
      });

      test('leave the focus in a menu that closes without it, also when the card is clicked', async ({ page }) => {
        await serve(page, [step('one', css('#second'), { reveal: { action: 'click', element: css('#opener') } }), step('two')]);
        await page.goto('/home');
        await addFocusMenu(page);
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.waitForTimeout(1000);
        await expect(card(page, 'one')).toBeVisible();
        await expect(page.locator('#first')).toBeFocused();
        await expect(page.getByRole('status')).toContainText('one');
        expect(await clicksOnOpener(page)).toBe(1);
        // The menu closes on this press.
        await next(page);
        await expect(card(page, 'two')).toBeVisible();
        expect(await clicksOnOpener(page)).toBe(1);
      });

      test('leave the focus in a menu that the step before opened', async ({ page }) => {
        await serve(page, [step('one', css('#opener'), { advance: { type: 'click' } }), step('two', css('#second'), { advance: { type: 'click' } }), step('three')]);
        await page.goto('/home');
        await addFocusMenu(page);
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.locator('#opener').click();
        await expect(card(page, 'two')).toBeVisible();
        await page.waitForTimeout(500);
        await expect(page.locator('#first')).toBeFocused();
        await page.locator('#second').click();
        await expect(card(page, 'three')).toBeVisible();
      });

      test('that wait for the mouse do not count the focus that a menu had already', async ({ page }) => {
        const hover = { advance: { type: 'hover' } } as const;
        await serve(page, [step('one', css('#opener'), { advance: { type: 'click' } }), step('two', css('#first'), hover), step('three')]);
        await page.goto('/home');
        await addFocusMenu(page);
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.locator('#opener').focus();
        await page.keyboard.press('Enter');
        await expect(card(page, 'two')).toBeVisible();
        await expect(page.locator('#first')).toBeFocused();
        await page.waitForTimeout(1500);
        await expect(card(page, 'two')).toBeVisible();
        // The person goes there with the keyboard.
        await page.keyboard.press('Tab');
        await expect(page.locator('#second')).toBeFocused();
        await expect(card(page, 'two')).toBeVisible();
        await page.keyboard.press('Shift+Tab');
        await expect(card(page, 'three')).toBeVisible();
      });

      for (const [kind, attributes] of [
        ['a dialog', 'role="dialog" aria-label="Filter"'],
        ['a popover of the browser', 'popover'],
        ['a box without a role', ''],
      ] as const) {
        test(`stay in a popover that the step before opened, and that closes without the focus: ${kind}`, async ({ page }) => {
          await serve(page, [step('one', css('#opener'), { advance: { type: 'click' } }), step('two', css('#second')), step('three', css('#third')), step('four')]);
          await page.goto('/home');
          await addPopover(page, attributes);
          await start(page);
          await expect(card(page, 'one')).toBeVisible();
          await page.locator('#opener').click();
          for (const name of ['two', 'three']) {
            await expect(card(page, name)).toBeVisible();
            await page.waitForTimeout(700);
            await expect(card(page, name)).toBeVisible();
            await expect(page.locator('#pop')).toBeVisible();
            await expect(page.locator('#first')).toBeFocused();
            await expect(page.getByRole('status')).toContainText(name);
            const element = page.locator(name === 'two' ? '#second' : '#third');
            expect((await boxOf(page, spot(page))).x).toBeCloseTo((await element.boundingBox())!.x - 6, 0);
            await expectInside(page);
            await next(page);
          }
          await expect(card(page, 'four')).toBeVisible();
          expect(await clicksOnOpener(page)).toBe(1);
          expect(await page.evaluate(() => document.querySelector('#fnara-overlay-root')!.parentElement!.tagName)).toBe('BODY');
        });
      }

      test('stay in a popover that keeps the focus on its button', async ({ page }) => {
        await serve(page, [step('one', css('#opener'), { advance: { type: 'click' } }), step('two', css('#second')), step('three', css('#third'))]);
        await page.goto('/home');
        await page.evaluate(() => {
          document.querySelector('main')!.insertAdjacentHTML(
            'beforeend',
            `<button id="opener" aria-expanded="false" aria-controls="panel">Filter</button>
             <div id="panel" hidden><button id="second">Apply</button><button id="third">Clear</button></div>`,
          );
          const [opener, panel] = ['#opener', '#panel'].map((id) => document.querySelector<HTMLElement>(id)!) as [HTMLElement, HTMLElement];
          const show = (isOpen: boolean) => {
            panel.hidden = !isOpen;
            opener.ariaExpanded = `${isOpen}`;
          };
          opener.addEventListener('click', () => show(true));
          document.addEventListener('focusin', ({ target }) => target === opener || panel.contains(target as Node) || show(false));
        });
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.locator('#opener').click();
        for (const name of ['two', 'three']) {
          await expect(card(page, name)).toBeVisible();
          await page.waitForTimeout(700);
          await expect(card(page, name)).toBeVisible();
          await expect(page.locator('#panel')).toBeVisible();
          await expect(page.locator('#opener')).toBeFocused();
          await next(page);
        }
        await expectNoTrace(page);
      });

      test('in a popover can be done with the keyboard alone', async ({ page }) => {
        await serve(page, [step('one', css('#opener'), { advance: { type: 'click' } }), step('two', css('#second')), step('three', css('#third'))]);
        await page.goto('/home');
        await addPopover(page, 'role="dialog" aria-label="Filter"');
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.locator('#opener').focus();
        await page.keyboard.press('Enter');
        const press = async (name: string) => {
          const button = card(page, name).getByRole('button', { name: 'Next' });
          await expect(button).toBeVisible();
          for (let i = 0; i < 6 && !(await button.evaluate((element) => element.matches(':focus'))); i++) await page.keyboard.press('Tab');
          await expect(button).toBeFocused();
          await page.keyboard.press('Enter');
        };
        await press('two');
        await expect(page.locator('#pop')).toBeVisible();
        await press('three');
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('completed');
        expect(await clicksOnOpener(page)).toBe(1);
      });

      test('give up on a menu that never stays open, after a few clicks', async ({ page }) => {
        await serve(page, [step('one', css('#second'), { reveal: { action: 'click', element: css('#opener') } }), step('two')]);
        await page.goto('/home');
        await addFocusMenu(page);
        await page.evaluate(() => {
          const menu = document.querySelector<HTMLElement>('#focus-menu [role=menu]')!;
          new MutationObserver(() => setTimeout(() => (menu.hidden = true), 150)).observe(menu, { attributes: true });
        });
        await start(page);
        await expect(card(page, 'two')).toBeVisible({ timeout: 15_000 });
        const clicks = await clicksOnOpener(page);
        expect(clicks).toBeLessThanOrEqual(5);
        await page.waitForTimeout(700);
        expect(await clicksOnOpener(page)).toBe(clicks);
      });

      test('work inside a modal dialog of the site, and Escape closes the tour first', async ({ page }) => {
        const inDialog = step('one', css('#in-dialog'));
        await serve(page, [inDialog, { ...inDialog, id: 'two', blocks: step('two').blocks }, step('three')]);
        await page.goto('/home');
        await page.evaluate(() => {
          document.body.insertAdjacentHTML('beforeend', '<dialog id="site-dialog"><button id="in-dialog">Save</button></dialog>');
          const dialog = document.querySelector<HTMLDialogElement>('#site-dialog')!;
          // The card must be placed in the window, not in this box.
          Object.assign(dialog.style, { transform: 'translateX(10px)', overflow: 'hidden' });
          dialog.onclick = ({ clientY }) => clientY > dialog.getBoundingClientRect().bottom && dialog.close();
          dialog.showModal();
        });
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        const box = await expectInside(page);
        expect(overlaps(box, (await page.locator('#in-dialog').boundingBox())!)).toBe(false);
        const bright = await boxOf(page, spot(page));
        expect(bright.x).toBeCloseTo((await page.locator('#in-dialog').boundingBox())!.x - 6, 0);
        await page.evaluate(() => document.querySelector<HTMLDialogElement>('#site-dialog')!.close());
        await expect(spot(page)).toHaveCount(0);
        await page.evaluate(() => document.querySelector<HTMLDialogElement>('#site-dialog')!.showModal());
        await expect(card(page, 'one')).toBeVisible();
        // So fast that no frame shows the page without it.
        await page.evaluate(() => {
          const dialog = document.querySelector<HTMLDialogElement>('#site-dialog')!;
          dialog.close();
          dialog.showModal();
        });
        await next(page);
        await expect(card(page, 'two')).toBeVisible();
        await page.keyboard.press('Escape');
        await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
        await expect(page.locator('#site-dialog')).toHaveAttribute('open');

        await start(page);
        await next(page);
        await expect(card(page, 'two')).toBeVisible();
        await next(page);
        await expect(card(page, 'three')).toBeVisible();
        await next(page);
        await expect(page.locator('#fnara-overlay-root')).toHaveCount(0);
      });

      for (const [name, first] of [
        ['a step without an element', step('one', undefined, { dim: false })],
        ['a step whose element is missing', step('one', css('#nothing'), { dim: false, onMissing: 'center' })],
        ['a step for an element behind the dialog', step('one', testid('new-project'))],
        ['a step for an element in an iframe in the dialog', step('one', css('#inner'))],
      ] as const) {
        test(`can be done with the mouse while a modal dialog of the site is open: ${name}`, async ({ page }) => {
          await serve(page, [first, step('two', undefined, { dim: false }), step('three', undefined, { dim: false })]);
          await page.goto('/home');
          await page.evaluate(() => {
            // The one that opened last is above the others, wherever it is in the page.
            document.body.insertAdjacentHTML('beforeend', '<dialog id="above"><iframe title="Inner" srcdoc="<button id=inner>Inner</button>"></iframe><button>Save</button></dialog><dialog id="below"><button>Below</button></dialog>');
            for (const id of ['below', 'above']) document.querySelector<HTMLDialogElement>(`#${id}`)!.showModal();
            (document.activeElement as HTMLElement).blur();
          });
          await start(page);
          await expect(card(page, 'one')).toBeVisible({ timeout: 8000 });
          await expectInside(page);
          await card(page).getByRole('button', { name: 'Close' }).click({ trial: true });
          await next(page);
          await expect(card(page, 'two')).toBeVisible();
          // The card stays when its dialog closes, and goes to the one below.
          for (const id of ['above', 'below']) {
            await page.evaluate((id) => document.querySelector<HTMLDialogElement>(`#${id}`)!.close(), id);
            await expect(card(page, 'two')).toBeVisible();
            await card(page).getByRole('button', { name: 'Next' }).click({ trial: true });
          }
          await next(page);
          await expect(card(page, 'three')).toBeVisible();
          await card(page).getByRole('button', { name: 'Close' }).click();
          await expectNoTrace(page);
        });
      }

      test('go back, over the ones that did not show', async ({ page }) => {
        await play(page, [step('one'), step('two', css('#not-there'), { onMissing: 'skip' }), step('three')]);
        await expect(card(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
        await next(page);
        await expect(card(page, 'three')).toBeVisible();
        await card(page).getByRole('button', { name: 'Back' }).click();
        await expect(card(page, 'one')).toBeVisible();
      });

      test('stay where they are when the step before is gone', async ({ page }) => {
        await play(page, [step('one', testid('new-project')), step('two')]);
        await next(page);
        await page.evaluate(() => document.querySelector('[data-testid=new-project]')!.remove());
        await card(page, 'two').getByRole('button', { name: 'Back' }).click();
        await expect(card(page, 'two')).toBeVisible();
        await expect(card(page).getByRole('button', { name: 'Back' })).toHaveCount(0);
      });

      test('that wait for typing can be closed after the field is filled', async ({ page }) => {
        await serve(page, [step('one', css('#project-form input'), { advance: { type: 'input', minLength: 3 } }), step('two')]);
        await page.goto('/home');
        await page.getByTestId('new-project').click();
        await start(page);
        await expect(card(page, 'one')).toBeVisible();
        await page.keyboard.type('Winter');
        await card(page).getByRole('button', { name: 'Close' }).click();
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('dismissed');
      });

      test('load a video only when they show', async ({ page }) => {
        const videos: string[] = [];
        page.on('request', (request) => request.url().includes('youtube') && videos.push(request.url()));
        const blocks: Block[] = [{ type: 'video', id: 'video', url: 'https://youtu.be/M7lc1UVf-VE?t=30' }, button({ type: 'next' })];
        await play(page, [step('one'), step('two', undefined, { blocks })]);
        await expect(card(page, 'one')).toBeVisible();
        expect(videos).toEqual([]);
        await next(page);
        await expect.poll(() => videos).toEqual(['https://www.youtube-nocookie.com/embed/M7lc1UVf-VE?rel=0&start=30']);
      });
    });

    test.describe('on the next page', () => {
      const link = css('nav a[href="/strict"]');
      const heading = css('main h1');

      test('the tour goes on after a click that leaves, and after a reload', async ({ page }) => {
        await play(page, [step('one', link, { advance: { type: 'click' } }), step('two', heading), step('three')]);
        await expect(card(page, 'one')).toBeVisible();
        await page.getByRole('link', { name: 'Strict policy' }).click();
        await expect(page).toHaveURL('/strict');
        await expect(card(page, 'two')).toBeVisible();
        await page.reload();
        await expect(card(page, 'two')).toBeVisible();
        await next(page);
        await expect(card(page, 'three')).toBeVisible();
        await next(page);
        await expectNoTrace(page);
        await page.reload();
        await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
        await page.waitForTimeout(500);
        await expect(card(page)).toHaveCount(0);
      });

      test('the tour goes on after a button that opens the page', async ({ page }) => {
        const blocks: Block[] = [{ type: 'heading', id: 'title', text: 'one' }, button({ type: 'open_page', url: '/strict', newTab: false }, 'Go')];
        await play(page, [step('one', undefined, { blocks }), step('two')]);
        await card(page).getByRole('button', { name: 'Go' }).click();
        await expect(page).toHaveURL('/strict');
        await expect(card(page, 'two')).toBeVisible();
      });

      test.describe('that is slow to answer', () => {
        test.beforeEach(({ page }) =>
          page.route('**/strict*', async (route) => {
            await new Promise((resolve) => setTimeout(resolve, 2500));
            await route.continue();
          }),
        );
        const first = step('one', link, { advance: { type: 'click' } });
        const leave = async (page: Page) => {
          await expect(card(page, 'one')).toBeVisible();
          await page.getByRole('link', { name: 'Strict policy' }).click({ noWaitAfter: true });
        };
        // Only the next page has this heading.
        const strictHeading: ElementTarget = { selectors: [{ kind: 'role', value: 'heading', name: 'Strict policy' }], grade: 'usable' };

        test('a step that skips a missing element shows there', async ({ page }) => {
          await play(page, [first, step('two', strictHeading, { onMissing: 'skip' }), step('three')]);
          await leave(page);
          await expect(card(page, 'two')).toBeVisible();
          await expect(page).toHaveURL('/strict');
        });

        test('so does the last step', async ({ page }) => {
          await play(page, [first, step('two', strictHeading, { onMissing: 'skip' })]);
          await leave(page);
          await expect(card(page, 'two')).toBeVisible();
        });

        test('`skipWhen` is asked there, and the tour is not completed before', async ({ page }) => {
          await play(page, [first, step('two', undefined, { skipWhen: { is: 'absent', element: strictHeading } })]);
          await leave(page);
          await expect(card(page, 'two')).toBeVisible();
          expect(await progressOf(page)).toBe('started');
        });

        for (const [name, more] of [
          ['a missing element', { onMissing: 'skip', element: strictHeading }],
          ['`skipWhen`', { skipWhen: { is: 'absent', element: strictHeading } }],
        ] as const) {
          test(`even after 7 seconds, for a last step with ${name}`, async ({ page }) => {
            await page.route('**/strict*', async (route) => {
              await new Promise((resolve) => setTimeout(resolve, 7000));
              await route.continue();
            });
            await play(page, [first, step('two', undefined, more)]);
            await leave(page);
            await expect(card(page, 'two')).toBeVisible({ timeout: 12_000 });
            await expect(page).toHaveURL('/strict');
            expect(await progressOf(page)).toBe('started');
          });
        }

        test('also after a form was sent', async ({ page }) => {
          await serve(page, [step('one', css('#go'), { advance: { type: 'click' } }), step('two', strictHeading, { onMissing: 'skip' })]);
          await page.goto('/home');
          await page.evaluate(() => {
            document.querySelector('main')!.insertAdjacentHTML('beforeend', '<form action="/strict"><button id="go">Go</button></form>');
            // The demo app handles every form itself.
            document.querySelector('main form[action]')!.addEventListener('submit', (event) => event.stopPropagation());
          });
          await start(page);
          await expect(card(page, 'one')).toBeVisible();
          await page.locator('#go').click({ noWaitAfter: true });
          await expect(card(page, 'two')).toBeVisible();
          await expect(page).toHaveURL(/\/strict/);
        });
      });

      test('a link that the site handles without a new page or address does not hold the tour up', async ({ page }) => {
        await play(page, [step('one', link, { advance: { type: 'click' } }), step('two')]);
        await expect(card(page, 'one')).toBeVisible();
        await page.evaluate(() => document.querySelector('nav')!.addEventListener('click', (event) => event.preventDefault()));
        await page.getByRole('link', { name: 'Strict policy' }).click();
        await expect(card(page, 'two')).toBeVisible({ timeout: 1000 });
      });

      test('the tour goes on without a page load', async ({ page }) => {
        await play(page, [step('one', css('nav a[href="/projects"]'), { advance: { type: 'click' } }), step('two', css('#projects li:nth-child(3)'))]);
        await expect(card(page, 'one')).toBeVisible();
        await page.getByRole('link', { name: 'Projects' }).click();
        await expect(card(page, 'two')).toBeVisible();
      });

      test('a new tab leaves the step as it is', async ({ page, context }) => {
        const blocks: Block[] = [{ type: 'heading', id: 'title', text: 'one' }, button({ type: 'open_page', url: '/calendar', newTab: true }, 'Docs'), button({ type: 'close' }, 'Stop')];
        await play(page, [step('one', undefined, { blocks }), step('two')]);
        const opened = context.waitForEvent('page');
        await card(page).getByRole('button', { name: 'Docs' }).click();
        await expect(await opened).toHaveURL('/calendar');
        await expect(card(page, 'one')).toBeVisible();
        await card(page).getByRole('button', { name: 'Stop' }).click();
        await expectNoTrace(page);
        // Not the stored progress: the new tab may be writing that right now, from what it read before the click.
        await expectGoneForGood(page);
      });

      test('a closed tour stays closed when another tab writes what it read before', async ({ page }) => {
        await play(page, [step('one')]);
        await expect(card(page, 'one')).toBeVisible();
        const before = await page.evaluate(() => localStorage.getItem('fnara:pk_demo_local:progress')!);
        await card(page).getByRole('button', { name: 'Close' }).click();
        await expectNoTrace(page);
        await page.evaluate((before) => localStorage.setItem('fnara:pk_demo_local:progress', before), before);
        await expectGoneForGood(page);
      });
    });

    test.describe('keyboard and screen reader', () => {
      test('focus stays in a card in the center, Escape closes it, and focus goes back', async ({ page }) => {
        await serve(page, [step('one')]);
        await page.goto('/home');
        await page.getByRole('button', { name: 'Tour' }).focus();
        await page.keyboard.press('Enter');
        await expect(card(page, 'one')).toBeFocused();
        for (let i = 0; i < 6; i++) {
          await page.keyboard.press('Tab');
          expect(await page.evaluate(() => [document.body, document.querySelector('#fnara-overlay-root')].includes(document.activeElement as HTMLElement))).toBe(true);
        }
        await page.keyboard.press('Escape');
        await expectNoTrace(page);
        await expect(page.getByRole('button', { name: 'Tour' })).toBeFocused();
        expect(await progressOf(page)).toBe('dismissed');
      });

      test('a step beside an element can be done with the keyboard alone', async ({ page }) => {
        await play(page, [step('one', testid('new-project'), { advance: { type: 'click' }, blocks: [{ type: 'heading', id: 'title', text: 'one' }] }), step('two')]);
        await expect(card(page, 'one')).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(card(page).getByRole('button', { name: 'Close' })).toBeFocused();
        await page.keyboard.press('Tab');
        await expect(page.getByTestId('new-project')).toBeFocused();
        await page.keyboard.press('Enter');
        await expect(card(page, 'two')).toBeFocused();
      });

      for (const reducedMotion of ['reduce', 'no-preference'] as const) {
        test(`motion: ${reducedMotion}`, async ({ page }) => {
          await page.emulateMedia({ reducedMotion });
          await page.addInitScript(() => {
            const { scrollIntoView } = Element.prototype;
            Element.prototype.scrollIntoView = function (options) {
              Object.assign(window, { scrolled: (options as ScrollIntoViewOptions).behavior });
              scrollIntoView.call(this, options);
            };
          });
          await play(page, [step('one', testid('new-project'))]);
          const isReduced = reducedMotion === 'reduce';
          await expect(card(page)).toHaveCSS('animation-name', isReduced ? 'none' : 'in');
          expect(await page.evaluate(() => (window as unknown as { scrolled: string }).scrolled)).toBe(isReduced ? 'instant' : 'smooth');
        });
      }
    });

    test('an element inside an iframe of the site is pointed at where it is', async ({ page }) => {
      await serve(page, [step('one', css('#inner'), { advance: { type: 'click' } }), step('two')]);
      await page.goto('/home');
      await page.evaluate(() => document.querySelector('main')!.insertAdjacentHTML('beforeend', '<iframe title="Inner" srcdoc="<button id=inner>Inner</button>"></iframe>'));
      await start(page);
      const inner = page.frameLocator('iframe[title=Inner]').locator('#inner');
      await expect(card(page, 'one')).toBeVisible();
      const box = await boxOf(page, spot(page));
      const element = (await inner.boundingBox())!;
      expect(box.x).toBeCloseTo(element.x - 6, 0);
      expect(box.y).toBeCloseTo(element.y - 6, 0);
      await inner.click();
      await expect(card(page, 'two')).toBeVisible();
    });

    test.describe('with the focus in a field inside an iframe', () => {
      test.beforeEach(async ({ page }) => {
        await serve(page, [step('zero'), step('one', css('#inner'), { advance: { type: 'input', minLength: 3 } }), step('two')]);
        await page.goto('/home');
        await page.evaluate(() => document.querySelector('main')!.insertAdjacentHTML('beforeend', '<iframe title="Inner" srcdoc="<input id=inner aria-label=Name>"></iframe>'));
        await start(page);
        await next(page);
        await expect(card(page, 'one')).toBeVisible();
        await expect(page.frameLocator('iframe[title=Inner]').locator('#inner')).toBeFocused();
        await page.keyboard.type('Winter');
      });

      test('Escape closes the tour', async ({ page }) => {
        await page.keyboard.press('Escape');
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('dismissed');
      });

      test('Close closes it', async ({ page }) => {
        await card(page).getByRole('button', { name: 'Close' }).click();
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('dismissed');
      });

      test('Back goes back', async ({ page }) => {
        await card(page).getByRole('button', { name: 'Back' }).click();
        await expect(card(page, 'zero')).toBeVisible();
      });
    });

    test('the tour stays when the site replaces the whole page', async ({ page }) => {
      await play(page, [step('one', testid('new-project')), step('two')]);
      await expect(card(page, 'one')).toBeVisible();
      await page.evaluate(() => {
        const body = document.createElement('body');
        body.innerHTML = '<main><h1>New</h1><button data-testid="new-project">New project</button></main>';
        document.body.replaceWith(body);
      });
      await expect(card(page, 'one')).toBeVisible();
      await next(page);
      await expect(card(page, 'two')).toBeVisible();
    });

    test('styles do not leak either way', async ({ page }) => {
      await serve(page, [step('one', testid('new-project'))]);
      await page.goto('/home');
      const look = () => page.getByTestId('new-project').evaluate((element) => JSON.stringify({ ...getComputedStyle(element) }));
      const before = await look();
      await page.evaluate(() => {
        const sheet = new CSSStyleSheet();
        sheet.replaceSync(`
          div:empty { display: none }
          ::backdrop { background: red }
          body > div { opacity: 0; transform: scale(2); z-index: -1 }
          #fnara-overlay-root { display: none; font-size: 40px }
          dialog, h2, .card, .button { background: red !important; font-size: 40px !important; padding: 99px !important }`);
        document.adoptedStyleSheets = [sheet];
      });
      await start(page);
      await expect(card(page)).toBeVisible();
      await expect(card(page)).toHaveCSS('background-color', 'rgb(255, 255, 255)');
      await expect(card(page).getByRole('heading')).toHaveCSS('font-size', '17px');
      await expect(card(page).getByRole('button', { name: 'Next' })).toHaveCSS('background-color', 'rgb(104, 71, 245)');
      await expect(page.locator('#fnara-overlay-root')).toHaveCSS('opacity', '1');
      await expect(page.locator('#fnara-overlay-root')).toHaveCSS('transform', 'none');
      expect(await page.evaluate(() => getComputedStyle(document.querySelector('#fnara-overlay-root')!, '::backdrop').display)).toBe('none');
      await page.evaluate(() => (document.adoptedStyleSheets = []));
      expect(await look()).toBe(before);
    });

    test('a strict content security policy blocks nothing of the example tour', async ({ page }) => {
      const problems: string[] = [];
      page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
      page.on('pageerror', (error) => problems.push(error.message));
      await page.goto('/strict');
      await page.getByRole('button', { name: 'Tour' }).click();
      await expect(card(page, 'Welcome to User Guider')).toBeVisible();
      await expect(card(page)).toHaveCSS('position', 'fixed');
      await expect(card(page).getByRole('button', { name: 'Start' })).toHaveCSS('background-color', 'rgb(104, 71, 245)');
      expect(problems).toEqual([]);
    });

    test('signing out removes the tour, also for the next page', async ({ page }) => {
      await play(page, [step('one'), step('two')]);
      await next(page);
      await expect(card(page, 'two')).toBeVisible();
      await page.evaluate(() => (window as unknown as Sdk).Fnara.reset());
      await expectNoTrace(page);
      await page.reload();
      await page.waitForTimeout(500);
      await expect(card(page)).toHaveCount(0);
    });
  });
}

test.describe('a page that the browser brings back as it was', () => {
  for (const isFinished of [true, false]) {
    test(`does not show an old step of a tour that ${isFinished ? 'was finished' : 'got further'} on the next page`, async ({ playwright, baseURL }) => {
      // Playwright turns that off, and its small headless browser does not have it.
      const browser = await playwright.chromium.launch({ channel: 'chromium', ignoreDefaultArgs: ['--disable-back-forward-cache'] });
      const page = await browser.newPage({ baseURL: baseURL! });
      await page.addInitScript(() => addEventListener('pageshow', (event) => (document.documentElement.dataset.kept = `${event.persisted}`)));
      await play(page, [step('one', css('nav a[href="/strict"]'), { advance: { type: 'click' } }), step('two'), step('three')]);
      await expect(card(page, 'one')).toBeVisible();
      await page.getByRole('link', { name: 'Strict policy' }).click();
      await expect(card(page, 'two')).toBeVisible();
      await expect(page).toHaveURL('/strict');
      await next(page);
      await expect(card(page, 'three')).toBeVisible();
      if (isFinished) await next(page);
      await page.evaluate(() => history.back());
      await expect(page.locator('html')).toHaveAttribute('data-kept', 'true');
      await expect(page).toHaveURL('/home');
      if (isFinished) {
        // Longer than a page that is left waits for the next one.
        await page.waitForTimeout(5500);
        await expectNoTrace(page);
        expect(await progressOf(page)).toBe('completed');
      } else {
        await expect(card(page, 'three')).toBeVisible();
        await page.waitForTimeout(5500);
        await expect(card(page, 'three')).toBeVisible();
      }
      await browser.close();
    });
  }
});
