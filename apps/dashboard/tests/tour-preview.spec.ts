import type { TourContent, TourStep } from '@fnara/contracts';
import { expect, test, type FrameLocator, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const tour = '00000000-0000-0000-0000-0000000000a1';
const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const element = { selectors: [{ kind: 'testid' as const, value: 'new-trip' }], grade: 'stable' as const };

const step = (id: string, title: string, more: Partial<TourStep> = {}): TourStep => ({
  id,
  placement: 'center',
  size: 'medium',
  dim: true,
  advance: { type: 'button' },
  onMissing: 'wait',
  blocks: [
    { type: 'heading', id: `${id}-title`, text: title },
    { type: 'button', id: `${id}-next`, label: 'Next', style: 'primary', action: { type: 'next' } },
  ],
  ...more,
});
const two = (): TourContent => ({ showProgress: true, showBack: true, steps: [step('one', 'Welcome'), step('two', 'Pick a boat', { element, placement: 'bottom' })] });

const open = async (page: Page, content: unknown = two(), prepare: (backend: Backend) => void | Promise<void> = () => {}) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  backend.guides[0]!.draft = { targeting, content } as Record<string, unknown>;
  await prepare(backend);
  await page.goto(at(tidemark, `guides/${tour}`));
  await expect(page.getByRole('heading', { name: 'Steps', exact: true })).toBeVisible();
  return backend;
};

const iframe = (page: Page) => page.locator('app-preview-frame iframe');
const preview = (page: Page) => page.frameLocator('app-preview-frame iframe');
const card = (page: Page) => preview(page).locator('#fnara-overlay-root .card');
const part = (frame: FrameLocator, name: string) => frame.locator(`#fnara-overlay-root .${name}`);
const stage = (page: Page) => page.locator('app-preview-frame [data-stage]');
const rows = (page: Page) => page.locator('app-tour-editor [data-step]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const title = async (page: Page) => {
  await page.locator('app-block-editor li > button').first().click();
  return page.getByRole('textbox', { name: 'Title', exact: true });
};
const boxOf = async (page: Page, name: string) => (await part(preview(page), name).boundingBox())!;

test('the chosen step is drawn with the look of the workspace, and follows each key without losing the focus', async ({ page }) => {
  const asked: string[] = [];
  page.on('request', (request) => asked.push(request.url()));
  const errors: string[] = [];
  page.on('pageerror', (error) => error.message.includes('ResizeObserver loop') || errors.push(error.message));
  const refused: string[] = [];
  page.on('console', (message) => message.text().includes('Content Security Policy') && refused.push(message.text()));
  await open(page);
  await expect(iframe(page)).toHaveAttribute('title', 'Preview of step 1 of 2');
  await expect(card(page).locator('h2')).toHaveText('Welcome');
  await expect(card(page).locator('.primary')).toHaveCSS('background-color', 'rgb(11, 122, 92)');
  await expect(card(page)).toHaveCSS('border-radius', '12px');
  // The file is asked for by what is in it.
  const { version } = await (await page.request.get('/fnara-preview.version.json')).json();
  expect(version).toMatch(/^[0-9a-f]{16}$/);
  expect(asked.filter((url) => url.includes('fnara-preview.js'))).toEqual([expect.stringMatching(new RegExp(`/fnara-preview\\.js\\?v=${version}$`))]);

  // The same card stays: it is changed, not drawn again.
  await card(page).evaluate((node) => ((node as HTMLElement & { kept?: boolean }).kept = true));
  const field = await title(page);
  await field.press('End');
  await field.pressSequentially(' aboard');
  await expect(card(page).locator('h2')).toHaveText('Welcome aboard');
  await expect(field).toBeFocused();
  await expect(field).toHaveValue('Welcome aboard');
  expect(await card(page).evaluate((node) => (node as HTMLElement & { kept?: boolean }).kept)).toBe(true);
  expect(errors).toEqual([]);
  // The page of the frame asks for nothing that its own policy refuses.
  expect(refused).toEqual([]);
});

test('another step, the settings of the step and of the tour show at once', async ({ page }) => {
  await open(page);
  await expect(part(preview(page), 'stand-in')).toHaveCount(0);
  await expect(part(preview(page), 'dim')).toHaveCount(1);
  await rows(page).nth(1).click();
  await expect(iframe(page)).toHaveAttribute('title', 'Preview of step 2 of 2');
  await expect(card(page).locator('h2')).toHaveText('Pick a boat');
  await expect(page.locator('app-tour-preview')).toContainText('The grey box stands for the element on your website.');
  await expect.poll(async () => (await boxOf(page, 'card')).y > (await boxOf(page, 'stand-in')).y).toBe(true);

  await page.getByLabel('Side of the element').selectOption('top');
  await expect.poll(async () => (await boxOf(page, 'card')).y < (await boxOf(page, 'stand-in')).y).toBe(true);
  await expect(card(page)).toHaveCSS('width', '340px');
  await page.getByLabel('Size of the card').selectOption('small');
  await expect(card(page)).toHaveCSS('width', '280px');
  await expect(part(preview(page), 'spot')).toHaveClass(/dark/);
  await page.getByLabel('Dim the page').uncheck();
  await expect(part(preview(page), 'spot')).not.toHaveClass(/dark/);

  await expect(part(preview(page), 'dots')).toHaveCount(1);
  await expect(card(page).locator('.back')).toHaveCount(1);
  await page.getByLabel('Progress').uncheck();
  await expect(part(preview(page), 'dots')).toHaveCount(0);
  await page.getByLabel('Back button').uncheck();
  await expect(card(page).locator('.back')).toHaveCount(0);
});

test('a phone gets a narrow page, where the card is narrower', async ({ page }) => {
  await open(page, { ...two(), steps: [step('one', 'Welcome', { size: 'large' })] });
  await expect(card(page)).toHaveCSS('width', '640px');
  expect(await card(page).evaluate(() => [innerWidth, innerHeight])).toEqual([720, 900]);
  // Made smaller to fit, all of it in sight.
  const fits = async () => {
    const [frame, panel] = [(await iframe(page).boundingBox())!, (await page.locator('app-tour-preview app-panel').boundingBox())!];
    return frame.x >= panel.x && frame.x + frame.width <= panel.x + panel.width;
  };
  expect(await fits()).toBe(true);
  await button(page, 'Phone').click();
  await expect(button(page, 'Phone')).toHaveAttribute('aria-pressed', 'true');
  await expect(card(page)).toHaveCSS('width', '366px');
  expect(await card(page).evaluate(() => [innerWidth, innerHeight])).toEqual([390, 740]);
  expect(await fits()).toBe(true);
});

test('a smaller card gets a smaller page, so that it is easier to read', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  expect(await card(page).evaluate(() => [innerWidth, innerHeight])).toEqual([560, 900]);
  await page.getByLabel('Size of the card').selectOption('large');
  await expect.poll(() => card(page).evaluate(() => innerWidth)).toBe(720);
});

/** How high the stage is, in pixels of the frame's page. */
const shownHeight = async (page: Page) => {
  const [box, frame] = [(await stage(page).boundingBox())!, (await iframe(page).boundingBox())!];
  return Math.round(box.height / (frame.width / (await card(page).evaluate(() => innerWidth))));
};
/** All of the card is in the part that is shown. */
const inStage = async (page: Page) => {
  const [box, drawn] = [(await stage(page).boundingBox())!, await boxOf(page, 'card')];
  return drawn.y >= box.y && drawn.y + drawn.height <= box.y + box.height;
};

test('the stage is only as high as the card needs, and grows in steps', async ({ page }) => {
  // High enough that nothing of the card has to be scrolled to.
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  await expect(card(page)).toBeVisible();
  await expect.poll(() => shownHeight(page)).toBe(240);
  expect(await inStage(page)).toBe(true);
  const field = await title(page);
  await field.press('End');
  await field.pressSequentially(' aboard');
  await expect(card(page).locator('h2')).toHaveText('Welcome aboard');
  expect(await shownHeight(page)).toBe(240);
  await field.fill('WWWW '.repeat(40));
  await expect.poll(() => shownHeight(page)).toBeGreaterThan(240);
  expect((await shownHeight(page)) % 80).toBe(0);
  await expect.poll(() => inStage(page)).toBe(true);
  for (const side of ['top', 'bottom', 'left', 'right']) {
    await page.getByLabel('Points at').selectOption('element');
    await page.getByLabel('Side of the element').selectOption(side);
    await expect.poll(() => inStage(page)).toBe(true);
  }
});

test('the card lies above the dim', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  const above = () =>
    card(page).evaluate((node) => {
      const box = node.getBoundingClientRect();
      return node.contains((node.getRootNode() as ShadowRoot).elementFromPoint(box.x + 8, box.y + 8));
    });
  expect(await above()).toBe(true);
  await rows(page).nth(1).click();
  await expect(card(page).locator('h2')).toHaveText('Pick a boat');
  expect(await above()).toBe(true);
});

const many = (): TourContent => ({
  ...two(),
  steps: [step('one', 'Welcome', { blocks: Array.from({ length: 14 }, (_, i) => ({ type: 'heading' as const, id: `h${i}`, text: `Line ${i}` })) })],
});

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`at ${width}x${height} the preview stays in view while blocks below are edited, and covers no focused one`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, many());
    await expect(card(page)).toBeVisible();
    const preview = page.locator('app-tour-preview');
    const heads = page.locator('app-block-editor li > button');
    await heads.last().focus();
    await expect.poll(async () => (await preview.boundingBox())!.y).toBe(60);
    const clear = async () => {
      const [box, focused] = [(await preview.boundingBox())!, (await page.locator(':focus').boundingBox())!];
      return focused.y >= box.y + box.height && focused.y + focused.height <= height;
    };
    // Backwards, each focused row comes up from under the preview.
    for (let i = 0; i < 12; i++) {
      await page.keyboard.press('Shift+Tab');
      await expect.poll(clear).toBe(true);
    }
    await page.screenshot({ path: `test-results/tour-preview-stuck-${width}.png`, animations: 'disabled' });
  });
}

test('a field being typed into stays in view while the preview grows over where it was', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  // Lines below the text: rows to scroll past, which add little to the card.
  const blocks: TourStep['blocks'] = [{ type: 'text', id: 'words', text: 'Hello' }, ...Array.from({ length: 8 }, (_, i) => ({ type: 'divider' as const, id: `d${i}` }))];
  await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks })] });
  await expect(card(page)).toBeVisible();
  await page.locator('app-block-editor li > button').first().click();
  const field = page.getByRole('textbox', { name: 'Text', exact: true });
  await field.fill('Hello');
  const preview = page.locator('app-tour-preview');
  const under = async () => {
    const box = (await preview.boundingBox())!;
    return box.y + box.height;
  };
  const room = async () => (await field.boundingBox())!.y - (await under());
  // The field just under the preview that stays at the top.
  await field.evaluate((node) => {
    const bottom = document.querySelector('app-tour-preview')!.getBoundingClientRect().height + 60;
    scrollBy(0, node.getBoundingClientRect().top - bottom - 4);
  });
  await expect.poll(async () => (await preview.boundingBox())!.y).toBe(60);
  await expect.poll(room).toBeGreaterThanOrEqual(0);
  const before = (await preview.boundingBox())!.height;
  // A letter that leaves the preview as it is moves nothing.
  const scrolled = await page.evaluate(() => scrollY);
  await field.press('End');
  await field.pressSequentially('!');
  await expect(card(page).locator('p')).toHaveText('Hello!');
  expect(await page.evaluate(() => scrollY)).toBe(scrolled);
  for (let line = 1; line <= 9; line++) {
    await field.press('Enter');
    await field.pressSequentially(`Line ${line}`);
  }
  await expect(card(page).locator('p')).toContainText('Line 9');
  expect((await preview.boundingBox())!.height).toBeGreaterThan(before + 40);
  await expect.poll(room).toBeGreaterThanOrEqual(0);
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport({ ratio: 1 });
});

test('a field that was scrolled far away is not pulled back when the preview grows by itself', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let arrive = () => {};
  const late = new Promise<void>((resolve) => (arrive = resolve));
  await page.route('https://files.example/**', async (route) => {
    await late;
    await route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="300"/>' });
  });
  const blocks: TourStep['blocks'] = [
    { type: 'text', id: 'words', text: 'Hello' },
    { type: 'image', id: 'late', url: 'https://files.example/late.svg', alt: '' },
    ...Array.from({ length: 16 }, (_, i) => ({ type: 'divider' as const, id: `d${i}` })),
  ];
  await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks })] });
  await expect(card(page)).toBeVisible();
  await page.locator('app-block-editor li > button').first().click();
  const field = page.getByRole('textbox', { name: 'Text', exact: true });
  await field.focus();
  await field.evaluate((node) => scrollBy(0, node.getBoundingClientRect().bottom + 300));
  const preview = page.locator('app-tour-preview');
  await expect.poll(async () => (await preview.boundingBox())!.y).toBe(60);
  const bottom = async () => {
    const box = (await field.boundingBox())!;
    return box.y + box.height;
  };
  expect(await bottom()).toBeLessThan(0);
  const before = (await preview.boundingBox())!.height;
  arrive();
  await expect.poll(async () => (await preview.boundingBox())!.height).toBeGreaterThan(before + 40);
  // Time for a scroll that should not come.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  expect(await bottom()).toBeLessThan(0);
  await expect(field).toBeFocused();
});

test('in a low window the preview scrolls away with the rest', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 620 });
  await open(page, many());
  await expect(card(page)).toBeVisible();
  await page.locator('app-block-editor li > button').last().focus();
  await expect.poll(async () => (await page.locator('app-tour-preview').boundingBox())!.y).toBeLessThan(0);
});

test('no step, an empty step and a step without its element each say so', async ({ page }) => {
  const note = page.locator('app-tour-preview .hint');
  await open(page, { showProgress: true, showBack: true, steps: [] });
  await expect(note).toHaveText('Add a step to see it here.');
  await expect(iframe(page)).toHaveAttribute('title', 'Preview');
  await expect(card(page)).toHaveCount(0);
  await button(page, 'Add step').click();
  await expect(card(page)).toBeVisible();
  for (let i = 0; i < 3; i++) {
    await page.locator('app-block-editor li > button').first().click();
    await button(page, 'Remove').click();
  }
  await expect(note).toHaveText('This step is empty. Add a block and it shows here.');
  await expect(card(page).locator('h2, p, .row')).toHaveCount(0);
});

test('a step with a side and no element yet shows where it would be', async ({ page }) => {
  await open(page, { ...two(), steps: [step('one', 'Welcome', { placement: 'right' })] });
  await expect(page.locator('app-tour-preview .hint')).toHaveText('No element is chosen yet. The grey box stands where it would be.');
  await expect(part(preview(page), 'stand-in')).toHaveCount(1);
});

test('the languages of the workspace can be chosen, also one written from right to left', async ({ page }) => {
  await open(page, two(), (backend) => {
    backend.releaseSettings = { ...backend.releaseSettings, languages: { main: { code: 'en', direction: 'ltr' }, others: [{ code: 'ar', direction: 'rtl' }] } };
  });
  const layer = part(preview(page), 'layer');
  await expect(layer).toHaveAttribute('dir', 'ltr');
  await page.getByLabel('Language of the preview').selectOption('ar');
  await expect(layer).toHaveAttribute('dir', 'rtl');
  await expect(layer).toHaveAttribute('lang', 'ar');
  await expect(card(page).locator('.close')).toHaveAttribute('aria-label', 'إغلاق');
});

test('a workspace with one language has no choice of language', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  await expect(page.getByLabel('Language of the preview')).toHaveCount(0);
});

test('nothing in the preview goes anywhere, is sent or is kept, and its page runs no other script', async ({ page }) => {
  const blocks: TourStep['blocks'] = [
    { type: 'image', id: 'gone', url: 'https://files.example/gone.png', alt: 'A list of boats' },
    { type: 'video', id: 'clip', url: 'https://youtu.be/dQw4w9WgXcQ' },
    { type: 'button', id: 'go', label: 'Read more', style: 'primary', action: { type: 'open_page', url: '/elsewhere', newTab: false } },
  ];
  await page.route('https://files.example/**', (route) => route.fulfill({ status: 404 }));
  await page.route('https://www.youtube-nocookie.com/**', (route) => route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Video</title>' }));
  const backend = await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks }), two().steps[1]!] });
  // A picture that does not load shows its description.
  await expect(card(page).locator('img.broken')).toHaveAttribute('alt', 'A list of boats');
  await expect(card(page).locator('iframe')).toHaveAttribute('src', /^https:\/\/www\.youtube-nocookie\.com\/embed\/dQw4w9WgXcQ/);
  const kept = () => page.evaluate(() => JSON.stringify([Object.keys(localStorage), Object.keys(sessionStorage)]));
  const before = { url: page.url(), calls: backend.calls.length, kept: await kept() };
  // Read out as unavailable, while their words stay.
  await expect(card(page).getByRole('button', { name: 'Read more' })).toHaveAttribute('aria-disabled', 'true');
  await expect(card(page).getByRole('button', { name: 'Close' })).toHaveAttribute('aria-disabled', 'true');
  await card(page).getByRole('button', { name: 'Read more' }).click({ force: true });
  await card(page).getByRole('button', { name: 'Close' }).click({ force: true });
  await expect(card(page)).toBeVisible();
  expect({ url: page.url(), calls: backend.calls.length, kept: await kept() }).toEqual(before);
  expect(page.context().pages()).toHaveLength(1);
  await expect(rows(page).first()).toHaveAttribute('aria-current', 'step');

  // Its content security policy: a script in the page itself does not run, and no picture comes from data.
  const blocked = await iframe(page).evaluate(async (frame) => {
    const inside = (frame as HTMLIFrameElement).contentDocument!;
    const violations: string[] = [];
    inside.addEventListener('securitypolicyviolation', (event) => violations.push(event.effectiveDirective));
    const script = inside.createElement('script');
    script.textContent = 'window.ran = true';
    inside.body.append(script);
    inside.body.append(Object.assign(inside.createElement('img'), { src: 'data:image/gif;base64,R0lGODlhAQABAAAAACw=' }));
    await new Promise((done) => setTimeout(done, 100));
    return { ran: 'ran' in (frame as HTMLIFrameElement).contentWindow!, violations: violations.sort() };
  });
  expect(blocked).toEqual({ ran: false, violations: ['img-src', 'script-src-elem'] });
});

for (const [name, address] of [['the file', /fnara-preview\.js/], ['its version', /fnara-preview\.version\.json/], ['its page', /preview\.html/]] as const) {
  test(`when ${name} cannot be loaded, the preview says so, editing goes on, and Try again works`, async ({ page }) => {
    let down = true;
    await open(page, two(), async () => {
      // A server that does not have a file answers with the dashboard's own page.
      await page.route(address, (route) => (down ? route.fulfill({ contentType: 'text/html', body: '<!doctype html><title>Fnara</title>' }) : route.fallback()));
    });
    const alert = page.locator('app-preview-frame').getByRole('alert');
    await expect(alert).toContainText('The preview could not be loaded. You can go on editing.');
    await expect(iframe(page)).toBeHidden();
    const field = await title(page);
    await field.fill('Still editing');
    await expect(rows(page).first()).toContainText('Still editing');
    down = false;
    await button(page, 'Try again').press('Enter');
    await expect(page.getByRole('group', { name: 'Preview area' })).toBeFocused();
    await expect(card(page).locator('h2')).toHaveText('Still editing');
    await expect(alert).toHaveCount(0);
  });
}

test('when the look cannot be loaded, the preview says so and Try again works', async ({ page }) => {
  let down = true;
  await open(page, two(), async () => {
    await page.route(/release-settings/, (route) => (down ? route.abort() : route.fallback()));
  });
  await expect(page.locator('app-tour-preview')).toContainText('We could not reach the server.');
  down = false;
  await button(page, 'Try again').click();
  await expect(card(page).locator('h2')).toHaveText('Welcome');
});

test('a picture that did not load is not asked for again at each key, also of its description, and stays where it is', async ({ page }) => {
  await page.route('https://files.example/**', (route) => route.fulfill({ status: 404 }));
  await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks: [...step('one', 'Welcome').blocks, { type: 'image', id: 'gone', url: 'https://files.example/gone.png', alt: 'A list of boats' }] })] });
  const picture = card(page).locator('img');
  await expect(picture).toHaveClass('broken');
  await picture.evaluate((node) => ((node as HTMLElement & { kept?: boolean }).kept = true));
  const field = await title(page);
  await field.press('End');
  await field.pressSequentially(' aboard');
  await expect(card(page).locator('h2')).toHaveText('Welcome aboard');
  await page.locator('app-block-editor li > button').last().click();
  const description = page.locator('app-block-editor input[id$="-alt"]');
  await description.press('End');
  await description.pressSequentially(' at sea');
  await expect(picture).toHaveAttribute('alt', 'A list of boats at sea');
  expect(await picture.evaluate((node) => [(node as HTMLElement & { kept?: boolean }).kept, node.className])).toEqual([true, 'broken']);
  // The editor shows the picture too, so what the frame asked for is counted.
  expect(await picture.evaluate((node) => node.ownerDocument.defaultView!.performance.getEntriesByName((node as HTMLImageElement).src).length)).toBe(1);
});

test('a frame that is loaded again draws again', async ({ page }) => {
  await open(page);
  await expect(card(page).locator('h2')).toHaveText('Welcome');
  await iframe(page).evaluate((frame) => (frame as HTMLIFrameElement).contentWindow!.location.reload());
  const field = await title(page);
  await field.fill('Still alive');
  await expect(card(page).locator('h2')).toHaveText('Still alive');
});

test('a picture over http shows, as it would on the site', async ({ page }) => {
  await page.route('http://pictures.example/**', (route) => route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="80" height="40"/>' }));
  await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks: [{ type: 'image', id: 'a', url: 'http://pictures.example/a.svg', alt: 'Boats' }] })] });
  await expect.poll(() => card(page).locator('img').evaluate((node) => (node as HTMLImageElement).naturalWidth)).toBe(80);
});

test('a card that is too high for the frame can be scrolled by keyboard, and shows where the keyboard is', async ({ page }) => {
  await open(page, { ...two(), steps: [step('one', 'Welcome', { blocks: [{ type: 'text', id: 'long', text: 'A line\n'.repeat(60) }] })] });
  const body = card(page).locator('.body');
  await expect.poll(() => body.evaluate((node) => node.scrollHeight > node.clientHeight)).toBe(true);
  await expect(iframe(page)).not.toHaveAttribute('tabindex');
  await expect(stage(page)).toHaveCSS('outline-style', 'none');
  await button(page, 'Phone').focus();
  // It is also more than fits, so the part that is shown scrolls first.
  await page.keyboard.press('Tab');
  await expect(stage(page)).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(iframe(page)).toBeFocused();
  await expect(stage(page)).toHaveCSS('outline-style', 'solid');
  await expect
    .poll(async () => {
      await page.keyboard.press('ArrowDown');
      return body.evaluate((node) => node.scrollTop);
    })
    .toBeGreaterThan(0);
  // And out again.
  await page.keyboard.press('Shift+Tab');
  await expect(stage(page)).toBeFocused();
  await expect(iframe(page)).not.toBeFocused();
  await page.keyboard.press('Shift+Tab');
  await expect(button(page, 'Phone')).toBeFocused();
  await expect(stage(page)).toHaveCSS('outline-style', 'none');
});

test('the keyboard passes by a preview that has nothing to scroll', async ({ page }) => {
  await open(page);
  await expect(card(page)).toBeVisible();
  await button(page, 'Phone').focus();
  await page.keyboard.press('Tab');
  await expect(page.locator('app-block-editor li > button').first()).toBeFocused();
});

test('on a narrow screen the preview opens with a button', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await expect(iframe(page)).toBeHidden();
  const show = button(page, 'Show preview');
  await expect(show).toHaveAttribute('aria-expanded', 'false');
  await show.click();
  await expect(button(page, 'Hide preview')).toHaveAttribute('aria-expanded', 'true');
  await expect(card(page)).toBeVisible();
  // Drawn for the page it is in, not for the no room it had while hidden.
  await expect
    .poll(async () => {
      const [frame, drawn] = [(await stage(page).boundingBox())!, await boxOf(page, 'card')];
      return [drawn.x >= frame.x, drawn.x + drawn.width <= frame.x + frame.width, Math.round(drawn.x + drawn.width / 2 - frame.x - frame.width / 2), drawn.height > 40];
    })
    .toEqual([true, true, 0, true]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.screenshot({ path: 'test-results/tour-preview-390.png', fullPage: true, animations: 'disabled' });
});

for (const [width, height] of [[1280, 800], [1440, 900]] as const) {
  test(`the preview is in the middle, beside the settings, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await rows(page).nth(1).click();
    await expect(card(page).locator('h2')).toHaveText('Pick a boat');
    await expect(button(page, 'Show preview')).toBeHidden();
    const [list, frame, settings] = await Promise.all(['[data-frame-list]', 'app-preview-frame iframe', 'app-step-settings'].map(async (css) => (await page.locator(css).boundingBox())!));
    expect(list!.x + list!.width).toBeLessThan(frame!.x);
    expect(frame!.x + frame!.width).toBeLessThan(settings!.x);
    await page.screenshot({ path: `test-results/tour-preview-${width}.png`, animations: 'disabled' });
  });
}

/** A picture of this size, from an address that a guide can have. */
const picture = (width: number, height: number) => `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}"><rect width="100%" height="100%" fill="#088"/></svg>`;
const PICTURES = { '3x2': picture(1200, 800), '16x9': picture(1600, 900), square: picture(1000, 1000) };
const pictures = (page: Page) =>
  page.context().route('https://files.example/*.svg', (route) => route.fulfill({ contentType: 'image/svg+xml', body: PICTURES[new URL(route.request().url()).pathname.slice(1, -4) as keyof typeof PICTURES] }));
const withPicture = (id: string, name: string, more: Partial<TourStep> = {}) =>
  step(id, 'Welcome', { ...more, blocks: [{ type: 'image', id: `${id}-picture`, url: `https://files.example/${name}.svg`, alt: name }, ...step(id, 'Welcome').blocks] });

/** How large the card and its picture are, in the pixels of the page they are on. */
const sizesOf = (element: Element) => {
  const picture = element.querySelector('img');
  return { picture: picture && [picture.offsetWidth, picture.offsetHeight], card: [(element as HTMLElement).offsetWidth, (element as HTMLElement).offsetHeight] };
};

/** The same step, drawn by the same file in a window as large as a visitor may have. */
const onASite = async (page: Page, backend: Backend, content: TourContent) => {
  const site = await page.context().newPage();
  await site.setViewportSize({ width: 1440, height: 900 });
  await site.goto('/preview.html');
  await site.addScriptTag({ url: '/fnara-preview.js' });
  const { theme, languages } = backend.releaseSettings;
  return {
    async draw(stepId: string) {
      await site.evaluate((input) => (window as unknown as { FnaraPreview: { show(input: unknown): void } }).FnaraPreview.show(input), {
        flow: { id: tour, type: 'tour', content },
        stepId,
        theme,
        languages: { main: languages.main, translations: [] },
        language: languages.main.code,
      });
      await site.waitForFunction(() => [...document.getElementById('fnara-overlay-root')!.shadowRoot!.querySelectorAll('img')].every((img) => img.complete));
      return site.locator('#fnara-overlay-root .card').evaluate(sizesOf);
    },
  };
};

test('pictures and a long text are drawn as large as a visitor sees them', async ({ page }) => {
  await pictures(page);
  const steps = [
    ...(['3x2', '16x9', 'square'] as const).flatMap((name) =>
      (['medium', 'large'] as const).flatMap((size) => [
        withPicture(`${name}-${size}`, name, { size }),
        withPicture(`${name}-${size}-at`, name, { size, element, placement: 'auto', advance: { type: 'click' } }),
      ]),
    ),
    step('long', 'Welcome', { blocks: [{ type: 'text', id: 'long-text', text: 'A line\n'.repeat(20) }, ...step('long', 'Welcome').blocks] }),
  ];
  const content = { showProgress: true, showBack: true, steps };
  const backend = await open(page, content);
  const site = await onASite(page, backend, content);
  for (const [i, { id }] of steps.entries()) {
    await rows(page).nth(i).click();
    await expect(iframe(page)).toHaveAttribute('title', `Preview of step ${i + 1} of ${steps.length}`);
    const visitor = await site.draw(id);
    await expect.poll(async () => ({ id, ...(await card(page).evaluate(sizesOf)) })).toEqual({ id, ...visitor });
  }
});

/** How far the wheel has moved the page, after a turn over the middle of the card. */
const wheelOver = async (page: Page, by: number) => {
  const box = (await card(page).boundingBox())!;
  const shown = (await stage(page).boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, Math.max(shown.y, box.y) + 20);
  await page.mouse.wheel(0, by);
};
const scrolled = (page: Page) => page.evaluate(() => Math.round(scrollY));

test('the wheel over a card that cannot use it scrolls the page', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, many());
  await expect(card(page).locator('h2').first()).toHaveText('Line 0');
  await page.getByLabel('Size of the card').selectOption('small');
  await expect(card(page)).toHaveCSS('width', '380px');
  expect(await scrolled(page)).toBe(0);
  // First what can scroll: the part of the preview that is shown. Then the page.
  await expect
    .poll(async () => {
      await wheelOver(page, 200);
      return scrolled(page);
    })
    .toBeGreaterThan(0);
});

test('a high card is not made unreadably small: the part that is shown scrolls instead', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await pictures(page);
  await open(page, { ...two(), steps: [step('one', 'Welcome', { element, placement: 'bottom', advance: { type: 'click' }, blocks: [{ type: 'image', id: 'p', url: 'https://files.example/square.svg', alt: 'Square' }, { type: 'text', id: 't', text: 'A line\n'.repeat(30) }] })] });
  await expect(card(page).locator('img')).toHaveJSProperty('complete', true);
  const shown = stage(page);
  await expect(shown).toHaveAttribute('tabindex', '0');
  await expect(shown).toHaveAccessibleName('Preview of step 1 of 1, scroll to see all of it');
  const scale = () => iframe(page).evaluate((frame) => frame.getBoundingClientRect().width / (frame as HTMLElement).offsetWidth);
  expect(await scale()).toBeGreaterThanOrEqual(0.6 - 0.001);
  // Nothing is cut off at the sides, and the end of the card is reached by scrolling.
  expect(await shown.evaluate((node) => node.scrollWidth - node.clientWidth)).toBe(0);
  const end = async () => {
    const [stageBox, cardBox] = [(await shown.boundingBox())!, await boxOf(page, 'card')];
    return cardBox.y + cardBox.height <= stageBox.y + stageBox.height + 1;
  };
  expect(await end()).toBe(false);
  await shown.focus();
  await expect
    .poll(async () => {
      await page.keyboard.press('End');
      return end();
    })
    .toBe(true);
});

test('after a deploy, an old page asks to be loaded again instead of drawing with the new file', async ({ page }) => {
  let deployed = true;
  await open(page, two(), async () => {
    await page.route(/fnara-preview\.version\.json/, (route) => (deployed ? route.fulfill({ json: { version: '0000000000000000' } }) : route.fallback()));
  });
  const preview = page.locator('app-preview-frame');
  await expect(preview).toContainText('The dashboard was updated. Load the page again to see the preview.');
  await expect(iframe(page)).toBeHidden();
  const field = await title(page);
  await field.fill('Still editing');
  await expect(rows(page).first()).toContainText('Still editing');
  deployed = false;
  await button(page, 'Load the page again').click();
  await expect(card(page).locator('h2')).toHaveText('Still editing');
});
