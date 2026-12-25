import AxeBuilder from '@axe-core/playwright';
import fixture from '@fnara/contracts/fixtures/release.json' with { type: 'json' };
import type { Hotspot, HotspotFlow, Release } from '@fnara/contracts';
import { devices, expect, test, type Page } from '@playwright/test';

const release = fixture as Release;

/** A hotspot on the element with this id. Its heading is `Tip <id>`. */
const spot = (id: string, more: Partial<Hotspot> = {}): Hotspot => ({
  id,
  element: { selectors: [{ kind: 'css', value: `#${id}` }], grade: 'stable' },
  style: 'dot',
  side: 'right',
  openOn: 'click',
  keepAfterOpen: false,
  blocks: [{ type: 'heading', id: 'title', text: `Tip ${id}` }, { type: 'text', id: 'body', text: 'What it does.' }],
  ...more,
});

const overlay = (page: Page) => page.locator('#fnara-overlay-root');
const beacon = (page: Page, id: string) => overlay(page).getByRole('button', { name: `Tip ${id}`, exact: true });
const tip = (page: Page) => overlay(page).getByRole('dialog');

/** The projects page with only these hotspots and this extra content. */
async function open(page: Page, hotspots: Hotspot[], html = '<button id="a">A</button>', { path = '/projects', targeting = {} }: { path?: string; targeting?: Partial<HotspotFlow['targeting']> } = {}) {
  const flow = release.flows.find((entry): entry is HotspotFlow => entry.type === 'hotspot')!;
  const mine = { ...flow, targeting: { ...flow.targeting, pages: [], repeat: 'until', ...targeting }, content: { hotspots } };
  await page.route('**/release.json*', (route) => route.fulfill({ json: { ...release, flows: [mine] }, headers: { 'access-control-allow-origin': '*' } }));
  await page.addInitScript((content) => {
    addEventListener('DOMContentLoaded', () => {
      const box = document.createElement('div');
      box.id = 'extra';
      box.style.padding = '80px';
      box.innerHTML = content;
      document.body.append(box);
    });
  }, html);
  await page.goto(path);
}

/** The SDK keeps a release by its address, so another one at the same address needs this. */
async function forgetRelease(page: Page) {
  await page.unroute('**/release.json*');
  await page.evaluate(() => localStorage.clear());
}

/** Far from the element by at most this, measured between the edges that face each other. */
async function gap(page: Page, id: string, side: Hotspot['side']) {
  const [dot, element] = await Promise.all([beacon(page, id).boundingBox(), page.locator(`#${id}`).boundingBox()]);
  if (!dot || !element) throw new Error('not on the page');
  return { left: element.x - dot.x - dot.width, right: dot.x - element.x - element.width, top: element.y - dot.y - dot.height, bottom: dot.y - element.y - element.height }[side];
}

for (const side of ['left', 'right', 'top', 'bottom'] as const) {
  test(`a beacon sits on the ${side} of its element, and follows it`, async ({ page }) => {
    await open(page, [spot('a', { side })], '<div style="height:200px"></div><button id="a">A</button><div style="height:2000px"></div>');
    await expect.poll(() => gap(page, 'a', side)).toBeCloseTo(2, 0);
    await page.evaluate(() => scrollTo(0, 150));
    await expect.poll(() => gap(page, 'a', side)).toBeCloseTo(2, 0);
    await page.locator('#a').evaluate((element) => (element.style.marginLeft = '90px'));
    await expect.poll(() => gap(page, 'a', side)).toBeCloseTo(2, 0);
  });
}

test('a click opens the tip and closes it, and an opened hotspot goes away', async ({ page }) => {
  await open(page, [spot('a'), spot('b', { keepAfterOpen: true, style: 'icon' }), spot('c')], '<button id="a">A</button><br><br><button id="b">B</button><br><br><button id="c">C</button>');
  await beacon(page, 'a').hover();
  await expect(tip(page)).toHaveCount(0);
  await beacon(page, 'a').click();
  await expect(tip(page)).toContainText('What it does.');
  // Only one is open.
  await beacon(page, 'b').click();
  await expect(tip(page)).toHaveAccessibleName('Tip b');
  await expect(beacon(page, 'a')).toHaveCount(0);
  await beacon(page, 'b').click();
  await expect(tip(page)).toHaveCount(0);
  await expect(beacon(page, 'b')).toBeVisible();
  await beacon(page, 'b').click();
  await page.getByRole('heading', { level: 1 }).click();
  await expect(tip(page)).toHaveCount(0);

  // Also after a page load. The guide is complete, and gone the next time, once all were opened.
  await page.reload();
  await expect(beacon(page, 'c')).toBeVisible();
  await expect(beacon(page, 'a')).toHaveCount(0);
  await beacon(page, 'c').click();
  await tip(page).getByRole('button', { name: 'Close' }).click();
  await page.reload();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem('fnara:pk_demo_local:progress')!).flows['calendar-tips'].state)).toBe('completed');
  await expect(overlay(page)).toHaveCount(0);
});

test('an opened hotspot stays away when another tab writes what it read before', async ({ page }) => {
  await open(page, [spot('a'), spot('b')], '<button id="a">A</button><br><br><button id="b">B</button>');
  await expect(beacon(page, 'a')).toBeVisible();
  const before = await page.evaluate(() => localStorage.getItem('fnara:pk_demo_local:opened') ?? '{}');
  await beacon(page, 'a').click();
  await tip(page).getByRole('button', { name: 'Close' }).click();
  await page.evaluate((before) => localStorage.setItem('fnara:pk_demo_local:opened', before), before);
  await page.reload();
  await expect(beacon(page, 'b')).toBeVisible();
  await expect(beacon(page, 'a')).toHaveCount(0);
});

test('two tabs that together open every hotspot complete the guide', async ({ page, context }) => {
  const spots = [spot('a'), spot('b')];
  const html = '<button id="a">A</button><br><br><button id="b">B</button>';
  const other = await context.newPage();
  await open(page, spots, html);
  await open(other, spots, html);
  await expect(beacon(page, 'a')).toBeVisible();
  await expect(beacon(other, 'b')).toBeVisible();
  await beacon(page, 'a').click();
  await beacon(other, 'b').click();
  await other.reload();
  await expect.poll(() => other.evaluate(() => JSON.parse(localStorage.getItem('fnara:pk_demo_local:progress')!).flows['calendar-tips'].state)).toBe('completed');
  await expect(other.locator('#b')).toBeVisible();
  await expect(overlay(other)).toHaveCount(0);
});

test('hovering opens a tip that can be used, and leaving closes it', async ({ page }) => {
  await open(page, [spot('a', { openOn: 'hover', keepAfterOpen: true })]);
  await beacon(page, 'a').hover();
  await expect(tip(page)).toBeVisible();
  await tip(page).getByText('What it does.').hover();
  // Longer than the pause before a tip closes.
  await page.waitForTimeout(500);
  await expect(tip(page)).toBeVisible();
  await page.mouse.move(2, 2);
  await expect(tip(page)).toHaveCount(0);
});

for (const openOn of ['click', 'hover'] as const) {
  test(`the keyboard opens a ${openOn} tip on focus, goes through it, and closes it`, async ({ page }) => {
    await open(page, [spot('a', { openOn, keepAfterOpen: true })]);
    await expect(beacon(page, 'a')).toBeVisible();
    await page.locator('#a').focus();
    await page.keyboard.press('Tab');
    await expect(beacon(page, 'a')).toBeFocused();
    await expect(tip(page)).toBeVisible();
    await expect(beacon(page, 'a')).toHaveAttribute('aria-expanded', 'true');
    await expect(beacon(page, 'a')).toHaveAccessibleDescription(/What it does\./);
    await page.keyboard.press('Tab');
    await expect(tip(page).getByRole('button', { name: 'Close' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(tip(page)).toHaveCount(0);
    await expect(beacon(page, 'a')).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(tip(page)).toBeFocused();
  });
}

test('the focus goes to the element when its hotspot is gone', async ({ page }) => {
  await open(page, [spot('a'), spot('b')], '<button id="a">A</button><br><br><button id="b">B</button>');
  await beacon(page, 'a').focus();
  await page.keyboard.press('Enter');
  await expect(tip(page)).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.locator('#a')).toBeFocused();
});

test('the focus brings back an element that is scrolled away', async ({ page }) => {
  await open(page, [spot('a')], '<div style="height:3000px"></div><button id="a">A</button>');
  await expect(beacon(page, 'a')).not.toBeInViewport();
  await beacon(page, 'a').focus();
  await expect(page.locator('#a')).toBeInViewport();
});

test('a beacon hides with its element: hidden, scrolled out of a box, or covered', async ({ page }) => {
  await open(
    page,
    [spot('a'), spot('b')],
    `<button id="a">A</button><div id="box" style="height:100px;width:300px;overflow:auto;margin:30px"><button id="b">B</button><div style="height:900px"></div></div>
     <div id="cover" role="dialog" aria-label="Cover" style="position:fixed;inset:0;background:#fff;display:none"></div>`,
  );
  await expect(beacon(page, 'a')).toBeVisible();
  await page.locator('#a').evaluate((element) => element.toggleAttribute('hidden', true));
  await expect(beacon(page, 'a')).toBeHidden();
  await page.locator('#a').evaluate((element) => element.toggleAttribute('hidden', false));
  await expect(beacon(page, 'a')).toBeVisible();

  await expect(beacon(page, 'b')).toHaveCSS('opacity', '1');
  await page.locator('#box').evaluate((element) => (element.scrollTop = 300));
  await expect(beacon(page, 'b')).toHaveCSS('opacity', '0');
  await page.locator('#box').evaluate((element) => (element.scrollTop = 0));
  await expect(beacon(page, 'b')).toHaveCSS('opacity', '1');

  await page.locator('#cover').evaluate((element) => (element.style.display = 'block'));
  await expect(beacon(page, 'a')).toBeHidden();
  await page.locator('#cover').evaluate((element) => (element.style.display = 'none'));
  await expect(beacon(page, 'a')).toBeVisible();
});

test('a tip without room on its side goes to another, and does not cover the element', async ({ page }) => {
  await open(page, [spot('a', { side: 'right' })], '<button id="a" style="float:right">A</button>');
  await beacon(page, 'a').click();
  await expect(tip(page)).toBeInViewport({ ratio: 1 });
  const [box, element] = await Promise.all([tip(page).boundingBox(), page.locator('#a').boundingBox()]);
  expect(box!.x + box!.width).toBeLessThanOrEqual(element!.x);
});

test('in a single-page app, the rules decide on each page', async ({ page }) => {
  await open(page, [spot('a')], undefined, { targeting: { pages: [{ op: 'path_is', value: '/projects', join: 'and' }] } });
  await expect(beacon(page, 'a')).toBeVisible();
  await page.getByRole('link', { name: 'Calendar' }).click();
  await expect(overlay(page)).toHaveCount(0);
  await page.getByRole('link', { name: 'Projects' }).click();
  await expect(beacon(page, 'a')).toBeVisible();
});

test('another person starts with every hotspot', async ({ page }) => {
  await open(page, [spot('a'), spot('b')], '<button id="a">A</button><br><br><button id="b">B</button>');
  await beacon(page, 'a').click();
  await tip(page).getByRole('button', { name: 'Close' }).click();
  await expect(beacon(page, 'a')).toHaveCount(0);
  await page.evaluate(() => (window as unknown as { Fnara: { identify(id: string): void } }).Fnara.identify('somebody-else'));
  await expect(beacon(page, 'a')).toBeVisible();
});

test('a tour and hotspots share the page', async ({ page }) => {
  await open(page, [spot('a')]);
  await forgetRelease(page);
  await page.goto('/calendar');
  const start = (id: string) => page.evaluate((flow) => (window as unknown as { Fnara: { start(id: string): void } }).Fnara.start(flow), id);
  await start('calendar-tips');
  await expect(overlay(page).getByRole('button', { name: 'Filter by person' })).toBeVisible();
  await start('welcome-tour');
  await expect(tip(page)).toBeVisible();
  await tip(page).getByRole('button', { name: 'Close' }).click();
  await expect(tip(page)).toHaveCount(0);
  await expect(overlay(page).getByRole('button', { name: 'Filter by person' })).toBeVisible();
});

test('twenty hotspots do not slow down scrolling', async ({ page }) => {
  const ids = Array.from({ length: 20 }, (_, i) => `h${i}`);
  // A page of a normal size around them.
  const rows = Array.from({ length: 1500 }, (_, i) => `<p>Row ${i} <button ${i >= 5 && i < 25 ? `id="h${i - 5}"` : ''}>Open</button></p>`).join('');
  const browser = await page.context().newCDPSession(page);
  await browser.send('Performance.enable');
  /** How often the browser works out styles and layout in a frame while the page scrolls. The same on a slow machine, unlike the time. */
  const measure = async () => {
    const counts = async () => {
      const { metrics } = await browser.send('Performance.getMetrics');
      const of = (name: string) => metrics.find((metric) => metric.name === name)!.value;
      return { layouts: of('LayoutCount'), styles: of('RecalcStyleCount') };
    };
    const frames = 90;
    const before = await counts();
    await page.evaluate(async (count) => {
      for (let i = 0; i < count; i++) {
        await new Promise((resolve) => requestAnimationFrame(resolve));
        scrollBy(0, i < count / 2 ? 40 : -40);
      }
    }, frames);
    const after = await counts();
    return { layouts: (after.layouts - before.layouts) / frames, styles: (after.styles - before.styles) / frames };
  };
  await open(page, [], rows, { targeting: { trigger: { type: 'manual' } } });
  const without = await measure();
  await forgetRelease(page);
  await open(page, ids.map((id) => spot(id)), '', {});
  await page.locator('#extra').first().evaluate((box, html) => (box.innerHTML = html), rows);
  await expect(beacon(page, 'h19')).toBeAttached();
  await expect(beacon(page, 'h0')).toBeVisible();
  const withThem = await measure();
  test.info().annotations.push({ type: 'frame', description: JSON.stringify({ without, withThem }) });
  // Placing them reads all positions first and then writes. One after the other would be a layout for each hotspot.
  expect(withThem.layouts - without.layouts).toBeLessThan(3);
  expect(withThem.styles - without.styles).toBeLessThan(3);
});

test.describe('on a phone', () => {
  const { viewport, userAgent, hasTouch, isMobile, deviceScaleFactor } = devices['Pixel 7'];
  test.use({ viewport, userAgent, hasTouch, isMobile, deviceScaleFactor });
  for (const openOn of ['click', 'hover'] as const) {
    test(`a tap opens a ${openOn} tip inside the window, and a tap elsewhere closes it`, async ({ page }) => {
      await open(page, [spot('a', { openOn, keepAfterOpen: true })], '<button id="a" style="float:right">A</button>');
      await beacon(page, 'a').tap();
      await expect(tip(page)).toBeInViewport({ ratio: 1 });
      await page.getByRole('heading', { level: 1 }).tap();
      await expect(tip(page)).toHaveCount(0);
    });
  }
});

for (const path of ['/projects', '/ar', '/strict']) {
  test(`has no accessibility problems and breaks no policy on ${path}`, async ({ page }) => {
    const problems: string[] = [];
    page.on('console', (message) => message.type() === 'error' && problems.push(message.text()));
    page.on('pageerror', (error) => problems.push(error.message));
    await open(page, [spot('a', { keepAfterOpen: true }), spot('b', { style: 'icon' })], '<button id="a">A</button><br><br><button id="b">B</button>', { path });
    await beacon(page, 'a').click();
    await expect(tip(page)).toBeVisible();
    // Its fade is over, or the colors are not the real ones yet.
    await expect(tip(page)).toHaveCSS('opacity', '1');
    const { violations } = await new AxeBuilder({ page }).include('#fnara-overlay-root').analyze();
    expect(violations.map((found) => [found.id, ...found.nodes.map((node) => node.html)])).toEqual([]);
    // The strict page forbids the inline style of this test, not anything of ours.
    expect(problems.filter((text) => path !== '/strict' || !/inline style/i.test(text))).toEqual([]);
  });
}
