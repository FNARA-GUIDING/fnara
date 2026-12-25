import AxeBuilder from '@axe-core/playwright';
import type { TourContent, TourStep } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Locator, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';
import { pressTime } from './press-time';

const tour = '00000000-0000-0000-0000-0000000000a1';
const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const element = { selectors: [{ kind: 'testid' as const, value: 'new-trip' }], grade: 'stable' as const };

const plain = (id: string, title: string): TourStep => ({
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
});
/** With every field that a step can have, and a picture. */
const rich: TourStep = {
  ...plain('step-two', 'Pick a boat'),
  element,
  placement: 'left',
  size: 'large',
  dim: false,
  advance: { type: 'input', minLength: 3 },
  onMissing: 'skip',
  reveal: { action: 'click', element },
  skipWhen: { is: 'absent', element },
  blocks: [
    { type: 'image', id: 'boat', url: 'http://localhost:3000/v1/boat.png', alt: 'A boat' },
    { type: 'heading', id: 'boat-title', text: 'Pick a boat' },
  ],
};
const three = (): TourContent => ({ showProgress: false, showBack: true, steps: [plain('step-one', 'Welcome'), structuredClone(rich), plain('step-three', 'All set')] });

class TourBackend extends Backend {
  content = () => this.guides[0]!.draft['content'] as TourContent;
  steps = () => this.content().steps;
  titles = () => this.steps().map((step) => step.blocks.flatMap((block) => (block.type === 'heading' ? [block.text] : []))[0] ?? '');
}

const open = async (page: Page, content: unknown = three()) => {
  const backend = await new TourBackend().signIn(page);
  backend.guides = guides();
  backend.guides[0]!.draft = { targeting, content } as Record<string, unknown>;
  await page.goto(at(tidemark, `guides/${tour}`));
  await expect(page.getByRole('heading', { name: 'Steps', exact: true })).toBeVisible();
  return backend;
};

const rows = (page: Page) => page.locator('app-tour-editor [data-step]');
const names = (page: Page) => expect.poll(async () => (await rows(page).allInnerTexts()).map((text) => text.replace(/\s*,?\s*Not finished\s*$/, '').split(/:\s*|\n/).at(-1)!.trim()));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const blocks = (page: Page) => page.locator('app-block-editor li > button');
const toast = (page: Page) => page.locator('app-toast');
const announced = (page: Page) => page.locator('.cdk-live-announcer-element');
const state = (page: Page) => page.locator('app-guide-page [role=status]');
/**
 * Clicks a step or a block, and waits until it is the chosen one. Until then, buttons such as Delete step and Remove
 * are still those of the one before, and a slow machine would press them.
 */
const choose = async (item: Locator) => {
  await item.click();
  await expect(item.and(item.page().locator('[aria-current], [aria-expanded=true]'))).toBeVisible();
};
/** Waits until what the last press changed is on the page: Angular renders in the next frame or timer. */
const drawn = (page: Page) => page.evaluate(() => new Promise<void>((done) => requestAnimationFrame(() => setTimeout(done))));
const savable = (backend: TourBackend) => expect(checkGuideDraft('tour', backend.guides[0]!.draft)).toEqual([]);

test('a step is added, duplicated, deleted and brought back, with the focus on it', async ({ page }) => {
  const backend = await open(page);
  await expect(rows(page).first()).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('heading', { name: 'Step 1 of 3' })).toBeVisible();

  await button(page, 'Add step').press('Enter');
  await expect(rows(page)).toHaveCount(4);
  await expect(rows(page).nth(3)).toBeFocused();
  await expect(rows(page).nth(3)).toHaveAttribute('aria-current', 'step');
  await expect(blocks(page)).toHaveText(['Title:Title', 'Text:Text', 'Button:Next']);
  await expect.poll(() => backend.steps().length).toBe(4);
  savable(backend);
  const added = backend.steps()[3]!;
  expect(added).toMatchObject({ placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait' });

  await choose(rows(page).nth(1));
  await button(page, 'Duplicate step').press('Enter');
  await expect(rows(page).nth(2)).toBeFocused();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'All set', 'No text yet']);
  await expect.poll(() => backend.steps().length).toBe(5);
  const [, original, copy] = backend.steps();
  expect(original).toEqual(rich);
  expect(copy!.id).not.toBe(rich.id);
  expect(copy).toEqual({ ...rich, id: copy!.id, blocks: rich.blocks.map((block, i) => ({ ...block, id: copy!.blocks[i]!.id })) });
  expect(copy!.blocks.map((block) => block.id)).not.toContain('boat');
  expect(new Set(backend.steps().map((step) => step.id)).size).toBe(5);
  await expect(page.locator('app-tour-editor')).not.toContainText(copy!.id);
  await expect(page.locator('app-tour-editor')).not.toContainText('step-two');

  await button(page, 'Delete step').press('Enter');
  await expect(rows(page)).toHaveCount(4);
  await expect(toast(page)).toContainText('Step 3 deleted');
  // The step that is now in its place.
  await expect(rows(page).nth(2)).toBeFocused();
  await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'step');
  // Edits made after the delete stay.
  await choose(blocks(page).first());
  await page.getByLabel('Title', { exact: true }).fill('Finished');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'Finished', 'No text yet']);
  await expect(rows(page).nth(2)).toBeFocused();
  await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'step');
  await expect.poll(() => backend.titles()).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'Finished', '']);
  expect(backend.steps()[2]).toEqual(copy);
  expect(backend.content()).toMatchObject({ showProgress: false, showBack: true });

  // The last one of the list: the one before it gets the focus.
  await choose(rows(page).last());
  await button(page, 'Delete step').click();
  await expect(rows(page).last()).toBeFocused();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'Finished']);
});

test('steps move by keyboard and by dragging, and both are announced', async ({ page }) => {
  const backend = await open(page);
  await expect(button(page, 'Move step up')).toBeDisabled();
  await button(page, 'Move step down').press('Enter');
  await names(page).toEqual(['Pick a boat', 'Welcome', 'All set']);
  await expect(announced(page)).toHaveText('Step moved to position 2 of 3');
  await expect(button(page, 'Move step down')).toBeFocused();
  await page.keyboard.press('Enter');
  await names(page).toEqual(['Pick a boat', 'All set', 'Welcome']);
  await expect(announced(page)).toHaveText('Step moved to position 3 of 3');
  // At the end, the other arrow gets the focus.
  await expect(button(page, 'Move step up')).toBeFocused();
  await expect.poll(() => backend.titles()).toEqual(['Pick a boat', 'All set', 'Welcome']);

  const grip = await page.locator('[data-grip]').nth(2).boundingBox();
  const first = await rows(page).first().boundingBox();
  await page.mouse.move(grip!.x + grip!.width / 2, grip!.y + grip!.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip!.x + grip!.width / 2, first!.y + 2, { steps: 15 });
  await page.mouse.up();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'All set']);
  await expect(announced(page)).toHaveText('Step moved to position 1 of 3');
  await expect(rows(page).first()).toHaveAttribute('aria-current', 'step');
  await expect.poll(() => backend.titles()).toEqual(['Welcome', 'Pick a boat', 'All set']);
  expect(backend.steps()).toEqual(three().steps);
  expect(backend.content()).toEqual(three());
});

test('blocks are edited without losing the other fields of the step, and a picture stays', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  await button(page, 'Add block').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Title', 'Text', 'Picture', 'Video', 'Button', 'Line']);
  await page.getByRole('menuitem', { name: 'Text' }).click();
  // By role: the menu item of the same name may still be on its way out.
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Every boat has a place.');
  await button(page, 'Add block').click();
  await page.getByRole('menuitem', { name: 'Video' }).click();
  await page.getByLabel('YouTube address').fill('https://youtu.be/dQw4w9WgXcQ');
  await button(page, 'Add block').click();
  await page.getByRole('menuitem', { name: 'Button' }).click();
  await page.getByLabel('Label').fill('More');
  await expect(page.getByLabel('When pressed')).toHaveValue('next');
  await page.getByLabel('When pressed').selectOption('Start another guide');
  const offered = page.getByLabel('Guide', { exact: true }).getByRole('option');
  await expect(offered).toContainText(['Choose a guide', 'Get started']);
  await expect(offered.filter({ hasText: /Welcome to Tidemark|Last winter/ })).toHaveCount(0);
  await page.getByLabel('Guide', { exact: true }).selectOption('Get started');
  await button(page, 'Add block').click();
  await page.getByRole('menuitem', { name: 'Line' }).click();
  await button(page, 'Move block up').click();
  await expect(announced(page)).toHaveText('Line block moved to position 5 of 6');

  await expect.poll(() => backend.steps()[1]!.blocks.map((block) => block.type)).toEqual(['image', 'heading', 'text', 'video', 'divider', 'button']);
  const saved = backend.steps()[1]!;
  expect(saved).toEqual({ ...rich, blocks: saved.blocks });
  expect(saved.blocks.slice(0, 2)).toEqual(rich.blocks);
  expect(saved.blocks[5]).toMatchObject({ label: 'More', action: { type: 'start_flow', flowId: '00000000-0000-0000-0000-0000000000a2' } });
  expect(backend.content().steps[0]).toEqual(three().steps[0]);
  expect(finishedGuideSchemas.tour.safeParse(backend.guides[0]!.draft).error).toBeUndefined();

  // A removed block comes back in its place, with the focus.
  await choose(blocks(page).nth(1));
  await button(page, 'Remove').click();
  await expect(blocks(page)).toHaveCount(5);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(blocks(page).nth(1)).toBeFocused();
  await expect(blocks(page)).toHaveCount(6);
  // Undo of a block does not reach another step.
  await choose(blocks(page).nth(4));
  await button(page, 'Remove').click();
  await expect(toast(page)).toContainText('Block removed');
  await choose(rows(page).first());
  await expect(toast(page)).not.toContainText('Block removed');
});

test('typing keeps the focus and the cursor when a save comes back', async ({ page }) => {
  const backend = await open(page);
  await choose(blocks(page).first());
  const title = page.getByLabel('Title', { exact: true });
  await title.fill('Welcome aboard');
  await title.press('Home');
  await page.keyboard.type('Oh, ');
  await expect.poll(() => backend.titles()[0]).toBe('Oh, Welcome aboard');
  await expect(state(page)).toHaveText(/^Saved/);
  await expect(title).toBeFocused();
  await page.keyboard.type('so ');
  await expect(title).toHaveValue('Oh, so Welcome aboard');
  await expect.poll(() => backend.titles()[0]).toBe('Oh, so Welcome aboard');
});

test('a teammate version selects a neighbour of a step it does not have', async ({ page }) => {
  const backend = await open(page);
  // A teammate saved a tour of one step in the meantime.
  Object.assign(backend.guides[0]!, { revision: 2, draft: { targeting, content: { ...three(), steps: [plain('step-one', 'Hello')] } } });
  await choose(rows(page).last());
  await button(page, 'Delete step').click();
  await expect(page.getByRole('button', { name: 'Load their version' })).toBeVisible();
  await choose(rows(page).nth(1));
  await choose(blocks(page).first());
  await button(page, 'Remove').click();
  await expect(toast(page)).toContainText('Block removed');
  await page.getByRole('button', { name: 'Load their version' }).click();
  await names(page).toEqual(['Hello']);
  await expect(rows(page).first()).toHaveAttribute('aria-current', 'step');
  await expect(toast(page)).toContainText('You now see their version');
  await expect(blocks(page)).toHaveCount(2);
});

test('Undo of a delete goes away with the tab', async ({ page }) => {
  await open(page);
  await button(page, 'Delete step').click();
  await expect(toast(page)).toContainText('Step 1 deleted');
  await page.getByRole('link', { name: 'Audience and timing' }).click();
  await expect(toast(page)).not.toContainText('deleted');
});

test('an old draft without steps opens, and gets its first one', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const backend = await open(page, { showProgress: true, showBack: true });
  await expect(page.getByText('This tour has no steps yet. Add the first one.')).toBeVisible();
  await expect(rows(page)).toHaveCount(0);
  await button(page, 'Add step').click();
  await expect(rows(page)).toHaveCount(1);
  await expect(button(page, 'Delete step')).toBeDisabled();
  await expect(page.getByText('A tour needs at least one step.')).toBeVisible();
  await expect.poll(() => backend.content().steps?.length).toBe(1);
  savable(backend);
  expect(errors).toEqual([]);
});

test('a tour stops at 50 steps', async ({ page }) => {
  await open(page, { ...three(), steps: Array.from({ length: 50 }, (_, i) => plain(`s${i}`, `Number ${i}`)) });
  await expect(button(page, 'Add step')).toBeDisabled();
  await expect(button(page, 'Duplicate step')).toBeDisabled();
  await expect(page.getByText('A tour can have 50 steps at most.')).toBeVisible();
  await button(page, 'Delete step').click();
  await expect(button(page, 'Add step')).toBeEnabled();
  await button(page, 'Add step').click();
  // No room is left for it.
  await expect(toast(page)).not.toContainText('deleted');
});

test('leaving asks first when the browser cannot keep the steps', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('fnara.unsaved.')) throw new Error('full');
      set.call(this, key, value);
    };
  });
  const backend = await open(page);
  backend.down = true;
  await button(page, 'Add step').click();
  await expect(state(page)).toHaveText('Not saved');
  await page.getByRole('link', { name: 'All guides' }).press('Enter');
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(rows(page)).toHaveCount(4);
});

test('other types of guide have no editor yet', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  await page.goto(at(tidemark, 'guides/00000000-0000-0000-0000-0000000000a3'));
  await expect(page.getByText('You will edit this guide here.')).toBeVisible();
  await expect(page.locator('app-tour-editor')).toHaveCount(0);
});

const forty = () => ({ ...three(), steps: Array.from({ length: 40 }, (_, i) => plain(`s${i + 1}`, `Number ${i + 1}`)) });
const stepHeading = (page: Page, text: string) => page.getByRole('heading', { name: text, exact: true });

const thirty = () => ({ ...three(), steps: Array.from({ length: 30 }, (_, i) => plain(`s${i + 1}`, `Number ${i + 1}`)) });

test('a double click on Delete step deletes one step', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  await button(page, 'Delete step').dblclick();
  await names(page).toEqual(['Welcome', 'All set']);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'All set']);
  await expect.poll(() => backend.titles()).toEqual(['Welcome', 'Pick a boat', 'All set']);
  // By keyboard, every press counts.
  await button(page, 'Delete step').press('Enter');
  await choose(rows(page).first());
  await button(page, 'Delete step').press('Enter');
  await expect(rows(page)).toHaveCount(1);
});

test('two taps on Delete step that are not counted as a double click delete one step', async ({ page }) => {
  await open(page, thirty());
  await choose(rows(page).nth(1));
  // A `detail` of 1 each time, as some phone browsers report. The test sets the time, so a slow machine changes nothing.
  const tap = async (at: number) => {
    await button(page, 'Delete step').evaluate((el, at) => {
      const click = new MouseEvent('click', { bubbles: true, detail: 1 });
      Object.defineProperty(click, 'timeStamp', { value: at });
      el.dispatchEvent(click);
    }, at);
    await drawn(page);
  };
  await tap(10_000);
  await tap(10_499);
  await expect(rows(page)).toHaveCount(29);
  // A later press deletes again.
  await tap(10_500);
  await expect(rows(page)).toHaveCount(28);
});

test('a double click on Add step adds one step and moves nothing', async ({ page }) => {
  await open(page);
  await button(page, 'Add step').dblclick();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'All set', 'No text yet']);
});

test('a double click on Duplicate step makes one copy, and stays in the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page);
  await button(page, 'Duplicate step').dblclick();
  await names(page).toEqual(['Welcome', 'Welcome', 'Pick a boat', 'All set']);
  await expect(page.locator('app-editor-frame [data-frame-content]')).not.toBeFocused();
});

const belowTopBar = async (page: Page) => {
  await expect(page.locator(':focus')).toBeInViewport({ ratio: 1 });
  expect(await page.evaluate(() => document.activeElement!.getBoundingClientRect().top)).toBeGreaterThanOrEqual(60);
};

for (const [width, height] of [[1280, 800], [390, 600]] as const) {
  test(`a step that is moved down and up by keyboard stays in view at ${width}x${height}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, thirty());
    await button(page, 'Move step down').focus();
    for (let i = 0; i < 20; i++) {
      await page.keyboard.press('Enter');
      await expect(rows(page).nth(i + 1)).toHaveAttribute('aria-current', 'step');
      await expect(button(page, 'Move step down')).toBeFocused();
      await belowTopBar(page);
    }
    await button(page, 'Move step up').focus();
    for (let i = 20; i > 1; i--) {
      await page.keyboard.press('Enter');
      await expect(rows(page).nth(i - 1)).toHaveAttribute('aria-current', 'step');
      await belowTopBar(page);
    }
  });

  for (const [direction, by] of [['up', -1], ['down', 1]] as const) {
    test(`pressing Move step ${direction} twice at the same place moves twice at ${width} px`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await open(page, thirty());
      await choose(rows(page).nth(14));
      // Its editor is on the page, and with it anything that scrolls there.
      await expect(stepHeading(page, 'Step 15 of 30')).toBeVisible();
      const arrow = button(page, `Move step ${direction}`);
      // In the middle of the screen, with room to scroll either way.
      await arrow.evaluate((el) => el.scrollIntoView({ block: 'center' }));
      const box = (await arrow.boundingBox())!;
      for (const times of [1, 2]) {
        await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
        await expect(rows(page).nth(14 + by * times)).toHaveAttribute('aria-current', 'step');
      }
      await expect(rows(page).nth(14 + by * 2)).toContainText('Number 15');
      await expect(page.locator('app-editor-frame [data-frame-content]')).not.toBeFocused();
      expect(Math.abs((await arrow.boundingBox())!.y - box.y)).toBeLessThan(4);
    });
  }

  test(`a second press where there is no room to follow the arrow does nothing at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, thirty());
    await choose(rows(page).nth(2));
    // Its editor is on the page, and with it anything that scrolls there.
    await expect(stepHeading(page, 'Step 3 of 30')).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await pressTime(page);
    const box = (await button(page, 'Move step up').boundingBox())!;
    // Near its far corner: that is where a row's own button comes to lie, past the grip and the gap.
    const press = () => page.mouse.click(box.x + box.width - 4, box.y + box.height - 4);
    await press();
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
    await press();
    await drawn(page);
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
    await expect(rows(page).nth(1)).toContainText('Number 3');
    await expect(page.locator('app-editor-frame [data-frame-content]')).not.toBeFocused();
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    // Only that once: whoever presses there again means the row that is there now.
    const at = { x: box.x + box.width - 4, y: box.y + box.height - 4 };
    const there = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.closest('[data-step]')!.textContent!.trim(), at);
    await press();
    await expect(page.locator('app-tour-editor [data-step][aria-current]')).toHaveText(there);
  });
}

for (const [wait, taken] of [
  [990, false],
  [1010, true],
] as const) {
  test(`a press ${wait} ms after an arrow moved away is ${taken ? 'taken as it is' : 'still meant for the arrow'}`, async ({ page }) => {
    await page.setViewportSize({ width: 1280, height: 800 });
    await open(page, { ...three(), steps: ['One', 'Two', 'Three', 'Four'].map((title, i) => plain(`s${i}`, title)) });
    await choose(rows(page).nth(1));
    await expect(stepHeading(page, 'Step 2 of 4')).toBeVisible();
    const setTime = await pressTime(page);
    const box = (await button(page, 'Move step up').boundingBox())!;
    const at = { x: box.x + box.width - 4, y: box.y + box.height - 4 };
    await page.mouse.click(at.x, at.y);
    await expect(rows(page).first()).toContainText('Two');
    await page.getByRole('button', { name: 'Title: Two' }).click();
    await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Second');
    const there = await page.evaluate(({ x, y }) => document.elementFromPoint(x, y)!.closest('[data-step]')!.textContent!.trim(), at);
    await setTime(10_000 + wait);
    await page.mouse.click(at.x, at.y);
    await drawn(page);
    const current = page.locator('app-tour-editor [data-step][aria-current]');
    if (taken) await expect(current).toHaveText(there);
    else {
      expect(there).not.toContain('Second');
      await expect(current).toContainText('Second');
    }
  });
}

test('a page that cannot bring the arrow back stays where it is', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  const long = { ...plain('c', 'Three'), blocks: Array.from({ length: 40 }, (_, i) => ({ type: 'heading' as const, id: `h${i}`, text: `Line ${i}` })) };
  await open(page, { ...three(), steps: [plain('a', 'One'), plain('b', 'Two'), long] });
  await choose(rows(page).nth(2));
  // The page is only tall enough to scroll once the long step is on it.
  await expect(blocks(page)).toHaveCount(40);
  // Far down the editor: the list is stuck under the top bar, and scrolling the page does not move it.
  expect(await page.evaluate(() => (window.scrollTo(0, 500), window.scrollY))).toBe(500);
  await button(page, 'Move step up').click();
  await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await drawn(page);
  expect(await page.evaluate(() => window.scrollY)).toBe(500);
});

for (const [width, height] of [[1280, 800], [390, 600]] as const) {
  test(`an arrow that was scrolled out of view comes back with its step when a key moves it at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, thirty());
    // The list and the editor are there, so there is something to scroll.
    await expect(stepHeading(page, 'Step 1 of 30')).toBeVisible();
    const down = button(page, 'Move step down');
    await down.focus();
    // As with the wheel or the scroll keys: the focus stays on the arrow.
    await page.evaluate(() => {
      document.querySelector('[data-frame-list]')!.scrollTop = 700;
      window.scrollTo(0, 900);
    });
    await expect(down).not.toBeInViewport();
    await page.keyboard.press('Enter');
    await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
    await expect(down).toBeInViewport({ ratio: 1 });
    await belowTopBar(page);
  });
}

test('a block that is moved by keyboard keeps its arrow in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 500 });
  const lines = Array.from({ length: 12 }, (_, i) => ({ type: 'heading' as const, id: `h${i}`, text: `Line ${i}` }));
  await open(page, { ...three(), steps: [{ ...plain('a', 'One'), blocks: lines }] });
  await choose(blocks(page).first());
  await button(page, 'Move block down').focus();
  for (let i = 0; i < 10; i++) {
    await page.keyboard.press('Enter');
    await expect(blocks(page).nth(i + 1)).toContainText('Line 0');
    await expect(button(page, 'Move block down')).toBeFocused();
    await expect(button(page, 'Move block down')).toBeInViewport({ ratio: 1 });
  }
});

test('the list rows are not under the top bar when the keyboard goes back into them', async ({ page }) => {
  await page.setViewportSize({ width: 640, height: 400 });
  await open(page, forty());
  await rows(page).nth(39).press('Enter');
  await expect(page.locator('app-editor-frame [data-frame-content]')).toBeFocused();
  for (let i = 0; i < 20; i++) {
    await page.keyboard.press('Shift+Tab');
    await belowTopBar(page);
  }
});

test('the step that is dragged is solid and has no list dot', async ({ page }) => {
  await open(page);
  const grip = (await page.locator('[data-grip]').nth(2).boundingBox())!;
  const first = (await rows(page).first().boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + 40, first.y + 30, { steps: 10 });
  const preview = page.locator('.cdk-drag-preview');
  await expect(preview).toHaveCSS('background-color', 'rgb(255, 255, 255)');
  await expect(preview).toHaveCSS('list-style-type', 'none');
  await expect(preview).toHaveCSS('border-top-width', '1px');
  await page.screenshot({ path: 'test-results/tour-editor-drag.png' });
  await page.mouse.up();
});

test('in a long tour on a wide screen the list scrolls by itself, and the editor stays in view', async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, forty());
  await choose(rows(page).nth(34));
  await expect(stepHeading(page, 'Step 35 of 40')).toBeInViewport();
  await expect(rows(page).nth(34)).toBeInViewport();
  await expect(rows(page).nth(34)).toBeFocused();

  await button(page, 'Add step').click();
  await expect(rows(page).nth(40)).toBeFocused();
  await expect(rows(page).nth(40)).toBeInViewport();
  await expect(stepHeading(page, 'Step 41 of 41')).toBeInViewport();

  // From far down the page, choosing a step still shows its editor.
  await choose(rows(page).nth(34));
  await choose(blocks(page).first());
  await page.addStyleTag({ content: 'app-block-editor { min-height: 1600px }' });
  await page.mouse.wheel(0, 0);
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(stepHeading(page, 'Step 35 of 41')).not.toBeInViewport();
  await expect(rows(page).nth(34)).toBeInViewport();
  await choose(rows(page).nth(33));
  await expect(stepHeading(page, 'Step 34 of 41')).toBeInViewport();
});

test('dragging a step to the edge of the list scrolls it', async ({ page }) => {
  test.slow();
  await page.setViewportSize({ width: 1280, height: 800 });
  await open(page, forty());
  const list = page.locator('app-editor-frame [data-frame-list]');
  await page.evaluate(() => window.scrollTo(0, 200));
  const grip = (await page.locator('[data-grip]').nth(1).boundingBox())!;
  const box = (await list.boundingBox())!;
  await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
  await page.mouse.down();
  await page.mouse.move(grip.x + grip.width / 2, Math.min(box.y + box.height, 800) - 10, { steps: 20 });
  // The list moves a little in every frame, so a slow machine needs longer for the same way.
  await expect.poll(() => list.evaluate((el) => el.scrollTop), { timeout: 60_000 }).toBeGreaterThan(300);
  await page.mouse.up();
});

test('on a narrow screen choosing a step shows its editor, with a way back to the list', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, forty());
  const editor = page.locator('app-editor-frame [data-frame-content]');
  const back = button(page, 'Back to the steps');
  await rows(page).nth(34).press('Enter');
  await expect(editor).toBeFocused();
  await expect(editor).toHaveAccessibleName('Step 35 of 40');
  await expect(stepHeading(page, 'Step 35 of 40')).toBeInViewport();

  await back.press('Enter');
  await expect(rows(page).nth(34)).toBeFocused();
  await expect(rows(page).nth(34)).toBeInViewport();

  await button(page, 'Add step').click();
  await expect(editor).toBeFocused();
  await expect(stepHeading(page, 'Step 41 of 41')).toBeInViewport();
  // It stays at hand at the end of a long step.
  await choose(blocks(page).last());
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(back).toBeInViewport();
  await back.click();
  await expect(rows(page).nth(40)).toBeFocused();
});

test('the guides to start are loading, could not be loaded, or are none', async ({ page }) => {
  const start: TourStep = { ...plain('a', 'One'), blocks: [{ type: 'button', id: 'go', label: 'Go', style: 'primary', action: { type: 'start_flow', flowId: '00000000-0000-0000-0000-0000000000a2' } }] };
  let answer: 'hold' | 'fail' | 'none' | 'all' = 'hold';
  let release = () => {};
  const held = new Promise<void>((resolve) => (release = resolve));
  const backend = await new TourBackend().signIn(page);
  backend.guides = guides();
  backend.guides[0]!.draft = { targeting, content: { ...three(), steps: [start] } } as Record<string, unknown>;
  await page.route(/\/v1\/projects\/[^/]+\/guides$/, async (route) => {
    if (answer === 'hold') await held;
    if (answer === 'fail') return route.fulfill({ status: 500, json: { code: 'internal', message: 'No.', fields: [], requestId: 'r' } });
    if (answer === 'none') return route.fulfill({ json: [] });
    return route.fallback();
  });
  await page.goto(at(tidemark, `guides/${tour}`));
  await choose(blocks(page).first());
  const select = page.getByLabel('Guide', { exact: true });
  const empty = page.getByText('There is no other guide to start yet.');
  await expect(page.getByText('Loading your guides')).toBeVisible();
  await expect(empty).toHaveCount(0);
  await expect(select).toHaveValue('00000000-0000-0000-0000-0000000000a2');

  answer = 'fail';
  release();
  await expect(page.getByText('Your guides could not be loaded.')).toBeVisible();
  await expect(empty).toHaveCount(0);
  await expect(select).toHaveValue('00000000-0000-0000-0000-0000000000a2');

  answer = 'all';
  await button(page, 'Try again').press('Enter');
  await expect(select.getByRole('option', { name: 'Get started' })).toHaveCount(1);
  await expect(select).toHaveValue('00000000-0000-0000-0000-0000000000a2');
  await expect(select).toBeFocused();
  await expect(page.getByText(/could not be loaded|Loading your guides/)).toHaveCount(0);

  answer = 'none';
  await page.reload();
  await choose(blocks(page).first());
  await expect(empty).toBeVisible();
  await expect(select).toHaveValue('00000000-0000-0000-0000-0000000000a2');
  expect(backend.steps()[0]).toEqual(start);
});

test('text that is written from right to left reads that way', async ({ page }) => {
  const step: TourStep = {
    ...plain('a', 'مرحبا بكم'),
    blocks: [
      { type: 'heading', id: 'h', text: 'مرحبا بكم' },
      { type: 'text', id: 't', text: 'اختر قاربا' },
      { type: 'button', id: 'b', label: 'التالي', style: 'primary', action: { type: 'next' } },
      { type: 'image', id: 'i', url: 'http://localhost:3000/v1/boat.png', alt: 'قارب' },
    ],
  };
  await open(page, { ...three(), steps: [step] });
  const rtl = (locator: ReturnType<Page['locator']>) => expect(locator).toHaveCSS('direction', 'rtl');
  await rtl(rows(page).getByText('مرحبا بكم'));
  for (const [row, field] of [[0, 'Title'], [1, 'Text'], [2, 'Label'], [3, 'Description for screen readers']] as const) {
    await rtl(blocks(page).nth(row).locator('[dir=auto]'));
    await choose(blocks(page).nth(row));
    await rtl(page.getByLabel(field, { exact: true }));
  }
});

for (const width of [390, 1280]) {
  test(`the tour editor fits and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const long = 'A very long title without any end that has to be cut off in the list of steps';
    await open(page, { ...three(), steps: [plain('a', long), structuredClone(rich), plain('c', 'x'.repeat(200))] });
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      // Toasts lie outside the landmarks.
      const { violations } = await new AxeBuilder({ page }).disableRules(['region']).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    };
    await check();
    await choose(rows(page).nth(1));
    await choose(blocks(page).first());
    await check();
    await page.screenshot({ path: `test-results/tour-editor-${width}.png`, fullPage: true });
  });
}

/** The first step as it was saved. */
const first = (backend: TourBackend) => backend.steps()[0]!;
const pick = (page: Page, label: string, option: string) => page.getByLabel(label, { exact: true }).selectOption({ label: option });
const check = (page: Page, name: string) => page.getByRole('checkbox', { name, exact: true });
const byId = (page: Page, id: string) => page.locator(`#${id}`);
const NEEDS_ELEMENT = 'Only a centered step that moves on with a button can do without an element';
const NEEDS_BUTTON = 'Add a button that goes to the next step or ends the tour';

test('every setting of a step is saved, and nothing else of the tour changes', async ({ page }) => {
  const backend = await open(page);
  await pick(page, 'Points at', 'An element on the page');
  await byId(page, 'step-element').fill('#new-trip');
  await pick(page, 'Side of the element', 'Below');
  await pick(page, 'Size of the card', 'Small');
  await check(page, 'Dim the page').uncheck();
  await pick(page, 'The tour moves on', 'When they type in the element');
  await byId(page, 'step-length').fill('4');
  await byId(page, 'step-length').press('Enter');
  await pick(page, 'When the element cannot be seen', 'Show the card in the middle');
  await pick(page, 'Open something first', 'Point at an element');
  await pick(page, 'Find the element by', 'CSS selector');
  await byId(page, 'step-reveal-find').selectOption({ label: 'data-testid' });
  await byId(page, 'step-reveal-element').fill('menu');
  await pick(page, 'Skip this step', 'If an element cannot be seen');
  await byId(page, 'step-skip-find').selectOption({ label: 'Text' });
  await byId(page, 'step-skip-element').fill('Trips');

  const typed = (kind: string, value: string) => ({ selectors: [{ kind, value }], grade: 'fragile' });
  await expect
    .poll(() => first(backend))
    .toEqual({
      ...plain('step-one', 'Welcome'),
      element: typed('css', '#new-trip'),
      placement: 'bottom',
      size: 'small',
      dim: false,
      advance: { type: 'input', minLength: 4 },
      onMissing: 'center',
      reveal: { action: 'hover', element: typed('testid', 'menu') },
      skipWhen: { is: 'absent', element: typed('text', 'Trips') },
    });
  savable(backend);
  expect(finishedGuideSchemas.tour.safeParse(backend.guides[0]!.draft).error?.issues.filter(({ path }) => path[2] === 0) ?? []).toEqual([]);
  expect(backend.steps().slice(1)).toEqual(three().steps.slice(1));

  await pick(page, 'Open something first', 'Click an element');
  await pick(page, 'Skip this step', 'If an element can be seen');
  await expect.poll(() => first(backend).reveal).toEqual({ action: 'click', element: typed('testid', 'menu') });
  await expect.poll(() => first(backend).skipWhen).toEqual({ is: 'present', element: typed('text', 'Trips') });
  for (const [option, type] of [['When they click the element', 'click'], ['When they point at the element', 'hover'], ['With a button of the card', 'button']] as const) {
    await pick(page, 'The tour moves on', option);
    await expect.poll(() => first(backend).advance).toEqual({ type });
  }
  // The number that was typed comes back.
  await pick(page, 'The tour moves on', 'When they type in the element');
  await expect.poll(() => first(backend).advance).toEqual({ type: 'input', minLength: 4 });
});

test('progress and the Back button are of the whole tour', async ({ page }) => {
  const backend = await open(page);
  await expect(check(page, 'Show progress')).not.toBeChecked();
  await expect(check(page, 'Back button')).toBeChecked();
  await check(page, 'Show progress').check();
  await check(page, 'Back button').uncheck();
  await expect.poll(() => backend.content()).toEqual({ ...three(), showProgress: true, showBack: false });
});

test('what was switched off comes back when it is switched on again', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  await expect(byId(page, 'step-element')).toHaveValue('new-trip');
  await pick(page, 'Skip this step', 'Never');
  await pick(page, 'Open something first', 'Nothing');
  await expect.poll(() => backend.steps()[1]).not.toHaveProperty('skipWhen');
  await expect.poll(() => backend.steps()[1]).not.toHaveProperty('reveal');
  await pick(page, 'Open something first', 'Click an element');
  await pick(page, 'Skip this step', 'If an element cannot be seen');
  await expect.poll(() => backend.steps()[1]).toEqual(rich);

  await pick(page, 'Points at', 'No element');
  await expect.poll(() => backend.steps()[1]).not.toHaveProperty('element');
  expect(backend.steps()[1]).toMatchObject({ placement: 'center' });
  expect(backend.steps()[1]).not.toHaveProperty('reveal');
  // What needs an element is not offered without one.
  await expect(page.getByLabel('Side of the element')).toHaveCount(0);
  await expect(page.getByLabel('When the element cannot be seen')).toHaveCount(0);
  await expect(page.getByLabel('Open something first')).toHaveCount(0);
  await expect(byId(page, 'step-element')).toHaveCount(0);
  await pick(page, 'Points at', 'An element on the page');
  await expect.poll(() => backend.steps()[1]).toEqual(rich);
});

test('what cannot be published is said in the words of the check, until it is put right', async ({ page }) => {
  const backend = await open(page);
  const moves = page.getByLabel('The tour moves on');
  await expect(page.getByText(NEEDS_ELEMENT)).toHaveCount(0);
  await pick(page, 'The tour moves on', 'When they click the element');
  await expect(page.getByText(NEEDS_ELEMENT)).toBeVisible();
  await expect(moves).toHaveAccessibleDescription(new RegExp(NEEDS_ELEMENT));
  // It is unfinished, not broken: it is saved.
  await expect.poll(() => first(backend).advance.type).toBe('click');
  savable(backend);
  await pick(page, 'Points at', 'An element on the page');
  await expect(page.getByText(NEEDS_ELEMENT)).toHaveCount(0);

  await choose(blocks(page).nth(1));
  await button(page, 'Remove').click();
  await expect(page.getByText(NEEDS_BUTTON)).toHaveCount(0);
  await pick(page, 'When the element cannot be seen', 'Show the card in the middle');
  await expect(page.getByLabel('When the element cannot be seen')).toHaveAccessibleDescription(new RegExp(`${NEEDS_BUTTON}, for when the element is missing`));
  await pick(page, 'The tour moves on', 'With a button of the card');
  await expect(page.getByText(NEEDS_BUTTON)).toHaveCount(1);
  await expect(moves).toHaveAccessibleDescription(new RegExp(NEEDS_BUTTON));
});

test('a number that cannot be saved stays in its field, and goes to no other step', async ({ page }) => {
  const backend = await open(page, { ...three(), steps: [{ ...structuredClone(rich), id: 'a' }, { ...structuredClone(rich), id: 'b' }, plain('c', 'Never typed')] });
  const length = byId(page, 'step-length');
  for (const wrong of ['', '0', '501', '2.5', 'x']) {
    await length.fill(wrong);
    await expect(length).toHaveValue(wrong);
    await expect(length).toHaveAttribute('aria-invalid', 'true');
    await expect(page.getByText('Write a whole number from 1 to 500.')).toBeVisible();
  }
  expect(first(backend).advance).toEqual({ type: 'input', minLength: 3 });
  await choose(rows(page).nth(1));
  await expect(length).toHaveValue('3');
  await expect(length).not.toHaveAttribute('aria-invalid', 'true');
  await length.fill('500');
  await length.press('Tab');
  await expect.poll(() => backend.steps()[1]!.advance).toEqual({ type: 'input', minLength: 500 });
  expect(first(backend).advance).toEqual({ type: 'input', minLength: 3 });
  // The 500 of the second step comes back there, and not in a step that never had typing.
  await pick(page, 'The tour moves on', 'With a button of the card');
  await choose(rows(page).nth(2));
  await pick(page, 'The tour moves on', 'When they type in the element');
  await expect(length).toHaveValue('1');
});

test('two changes before the page is drawn are both kept', async ({ page }) => {
  const backend = await open(page);
  await pick(page, 'Points at', 'An element on the page');
  await byId(page, 'step-element').fill('a');
  await drawn(page);
  // In one go, as on a busy page.
  await page.evaluate(() => {
    const at = <T>(id: string) => document.getElementById(id) as T;
    const kind = at<HTMLSelectElement>('step-find');
    kind.value = 'text';
    kind.dispatchEvent(new Event('change'));
    const input = at<HTMLInputElement>('step-element');
    input.value = 'New trip';
    input.dispatchEvent(new Event('input'));
    const size = at<HTMLSelectElement>('step-size');
    size.value = 'large';
    size.dispatchEvent(new Event('change'));
    at<HTMLInputElement>('step-dim').click();
  });
  await expect
    .poll(() => first(backend))
    .toMatchObject({ element: { selectors: [{ kind: 'text', value: 'New trip' }] }, size: 'large', dim: false });
});

test('the settings show a teammate version once it is loaded', async ({ page }) => {
  const backend = await open(page);
  await pick(page, 'Points at', 'An element on the page');
  await expect.poll(() => first(backend).element).toBeTruthy();
  Object.assign(backend.guides[0]!, { revision: 9, draft: { targeting, content: { ...three(), showProgress: true, steps: [{ ...plain('step-one', 'Welcome'), size: 'large' }] } } });
  await byId(page, 'step-element').fill('#mine');
  await page.getByRole('button', { name: 'Load their version' }).click();
  await expect(page.getByLabel('Size of the card')).toHaveValue('large');
  await expect(page.getByLabel('Points at')).toHaveValue('nothing');
  await expect(check(page, 'Show progress')).toBeChecked();
  await expect(byId(page, 'step-element')).toHaveCount(0);
});

test('the settings are beside the editor on a wide screen, and under it on a narrow one', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await open(page);
  const settings = page.locator('app-step-settings');
  const editor = page.locator('app-block-editor');
  const place = async () => [(await settings.boundingBox())!, (await editor.boundingBox())!] as const;
  let [side, middle] = await place();
  expect(side.x).toBeGreaterThan(middle.x + middle.width);
  await page.setViewportSize({ width: 390, height: 800 });
  await expect.poll(async () => (await place())[0].x).toBeLessThan(40);
  [side, middle] = await place();
  expect(side.y).toBeGreaterThan(middle.y + middle.height);
  // The way back to the list stays also over the settings, which are below what it used to stick in.
  await choose(rows(page).first());
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  await expect(page.getByRole('button', { name: 'Back to the steps', exact: true })).toBeInViewport();
});

test('the text of an element that reads from right to left does so in its field', async ({ page }) => {
  await open(page);
  await pick(page, 'Points at', 'An element on the page');
  await expect(byId(page, 'step-element')).toHaveCSS('direction', 'ltr');
  await pick(page, 'Find the element by', 'Text');
  await byId(page, 'step-element').fill('رحلة جديدة');
  await expect(byId(page, 'step-element')).toHaveCSS('direction', 'rtl');
});

test('what was switched off in a replaced draft does not come back into the new one', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  await pick(page, 'Skip this step', 'Never');
  await pick(page, 'The tour moves on', 'With a button of the card');
  await pick(page, 'Points at', 'No element');
  await expect.poll(() => backend.steps()[1]).not.toHaveProperty('element');
  // A teammate saved the same step without any of it in the meantime.
  Object.assign(backend.guides[0]!, { revision: 9, draft: { targeting, content: { ...three(), steps: [three().steps[0], plain('step-two', 'Theirs')] } } });
  await pick(page, 'Size of the card', 'Small');
  await page.getByRole('button', { name: 'Load their version' }).click();
  await expect(rows(page)).toHaveCount(2);
  await choose(rows(page).nth(1));

  await pick(page, 'Points at', 'An element on the page');
  await expect(byId(page, 'step-element')).toHaveValue('');
  await expect(page.getByLabel('Side of the element')).toHaveValue('auto');
  await expect(page.getByLabel('Open something first')).toHaveValue('none');
  await pick(page, 'The tour moves on', 'When they type in the element');
  await expect(byId(page, 'step-length')).toHaveValue('1');
});

test('a side without an element is said once', async ({ page }) => {
  await open(page, { ...three(), steps: [{ ...plain('a', 'Welcome'), placement: 'top' }] });
  await expect(page.getByText(NEEDS_ELEMENT)).toHaveCount(1);
  await expect(page.getByLabel('Points at')).toHaveAccessibleDescription(NEEDS_ELEMENT);
});

test('progress and Back are outside of the step', async ({ page }) => {
  for (const width of [1280, 390]) {
    await page.setViewportSize({ width, height: 800 });
    await open(page);
    await expect(page.getByRole('group', { name: 'Step 1 of 3' }).getByLabel('Size of the card')).toBeVisible();
    await expect(page.getByRole('group', { name: 'Step 1 of 3' }).getByRole('checkbox', { name: 'Back button' })).toHaveCount(0);
    await expect(check(page, 'Back button')).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
});

test('another element is chosen by keyboard, and the focus goes to where it is written', async ({ page }) => {
  const picked = { selectors: [{ kind: 'role' as const, value: 'button', name: 'New trip' }], grade: 'stable' as const };
  const backend = await open(page, { ...three(), steps: [{ ...plain('a', 'Welcome'), element: picked, reveal: { action: 'click', element: picked } }] });
  await expect(button(page, 'Choose another element: Element')).toBeVisible();
  await button(page, 'Choose another element: What to open').press('Enter');
  await expect(byId(page, 'step-reveal-element')).toBeFocused();
  await button(page, 'Choose another element: Element').press('Enter');
  await expect(byId(page, 'step-element')).toBeFocused();
  await page.keyboard.type('#new');
  await expect.poll(() => first(backend).element?.selectors).toEqual([{ kind: 'css', value: '#new' }]);
});

test('a key into the field of an element that was just taken away, or of another step, changes nothing else', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  const backend = await open(page, { ...three(), steps: [{ ...structuredClone(rich), id: 'a' }, plain('b', 'Other')] });
  /** Changes a list and types into a field in one go, as on a busy page: the field is still there. */
  const chooseAndType = (list: string, value: string, field: string) =>
    page.evaluate(
      ({ list, value, field }) => {
        const select = document.getElementById(list) as HTMLSelectElement;
        const input = document.getElementById(field) as HTMLInputElement;
        select.value = value;
        select.dispatchEvent(new Event('change'));
        input.value = 'late';
        input.dispatchEvent(new Event('input'));
      },
      { list, value, field },
    );

  await chooseAndType('step-skip', 'never', 'step-skip-element');
  await expect(byId(page, 'step-skip-element')).toHaveCount(0);
  await chooseAndType('step-reveal', 'none', 'step-reveal-element');
  await expect(byId(page, 'step-reveal-element')).toHaveCount(0);
  await chooseAndType('step-points', 'nothing', 'step-element');
  await expect(byId(page, 'step-element')).toHaveCount(0);
  await expect.poll(() => first(backend).element).toBeUndefined();
  expect(first(backend)).not.toHaveProperty('skipWhen');
  expect(first(backend)).not.toHaveProperty('reveal');

  // Another step is chosen, and the key comes before it is drawn: it was typed into the step that was on the page.
  await pick(page, 'Points at', 'An element on the page');
  await page.evaluate(() => {
    const input = document.getElementById('step-element') as HTMLInputElement;
    document.querySelectorAll<HTMLElement>('app-tour-editor [data-step]')[1]!.click();
    input.value = 'late';
    input.dispatchEvent(new Event('input'));
  });
  await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await expect.poll(() => first(backend).element?.selectors[0]?.value).toBe('late');
  expect(backend.steps()[1]).toEqual(plain('b', 'Other'));
  await expect(byId(page, 'step-element')).toHaveCount(0);
  expect(errors).toEqual([]);
});

test('a key that comes just as another step is picked stays out of the fields of that step', async ({ page }) => {
  const trip = { selectors: [{ kind: 'css' as const, value: '#trip' }], grade: 'fragile' as const };
  const backend = await open(page, { ...three(), steps: [{ ...plain('a', 'Pick a trip'), element: trip, placement: 'auto', advance: { type: 'input', minLength: 3 } }] });
  // The copy shows the same in every field.
  await button(page, 'Duplicate step').click();
  await expect(rows(page)).toHaveCount(2);
  await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await choose(rows(page).first());
  await drawn(page);
  // In one go, as on a busy page: the other step is picked, and the fields are still those of the first.
  await page.evaluate(() => {
    const at = <T>(id: string) => document.getElementById(id) as T;
    document.querySelectorAll<HTMLElement>('app-tour-editor [data-step]')[1]!.click();
    for (const [id, value, event] of [['step-element', '#first', 'input'], ['step-length', '7', 'change'], ['step-size', 'large', 'change']] as const) {
      const field = at<HTMLInputElement>(id);
      field.value = value;
      field.dispatchEvent(new Event(event));
    }
  });
  await expect(rows(page).nth(1)).toHaveAttribute('aria-current', 'step');
  await expect(byId(page, 'step-element')).toHaveValue('#trip');
  await expect(byId(page, 'step-length')).toHaveValue('3');
  await expect(byId(page, 'step-size')).toHaveValue('medium');

  await byId(page, 'step-element').press('End');
  await page.keyboard.type('s');
  await expect.poll(() => backend.steps()[1]?.element?.selectors[0]?.value).toBe('#trips');
  expect(backend.steps()[1]).toMatchObject({ size: 'medium', advance: { type: 'input', minLength: 3 } });
  // What was typed is in the step whose fields were on the page.
  expect(first(backend)).toMatchObject({ element: { selectors: [{ kind: 'css', value: '#first' }] }, size: 'large', advance: { type: 'input', minLength: 7 } });
});

const unfinished = (page: Page) => page.getByRole('list', { name: 'Not finished yet' }).getByRole('listitem');
const marks = (page: Page) => page.locator('app-tour-editor [data-step] [data-unfinished]');
const startsGuide = (id: string, flowId: string): TourStep => ({
  ...plain(id, id),
  blocks: [...plain(id, id).blocks, { type: 'button', id: `${id}-go`, label: 'Go', style: 'primary', action: { type: 'start_flow', flowId } }],
});

test('a step that publishing would refuse is marked in words, until it is put right', async ({ page }) => {
  const backend = await open(page);
  await expect(rows(page)).toHaveCount(3);
  await expect(marks(page)).toHaveCount(0);
  await expect(unfinished(page)).toHaveCount(0);

  await button(page, 'Add step').press('Enter');
  const added = rows(page).nth(3);
  await expect(added).toHaveAccessibleName(/^Step 4: No text yet ?, Not finished$/);
  await expect(added).toContainText('Not finished');
  await expect(added.locator('[data-unfinished] app-icon')).toHaveCount(1);
  await expect(marks(page)).toHaveCount(1);
  await expect(unfinished(page)).toHaveText(['Title: Must not be empty', 'Text: Must not be empty']);
  // It is there to be read, and is not said again at each key.
  await expect(page.locator('[aria-live] #step-unfinished, [role=status] #step-unfinished, [role=alert] #step-unfinished')).toHaveCount(0);
  await expect(announced(page)).toHaveText('');
  const { violations } = await new AxeBuilder({ page }).disableRules(['region']).exclude('iframe').analyze();
  expect(violations.map(({ id }) => id)).toEqual([]);

  await choose(blocks(page).first());
  await page.getByRole('textbox', { name: 'Title', exact: true }).fill('Pick a trip');
  await expect(unfinished(page)).toHaveText(['Text: Must not be empty']);
  await expect(added).toHaveAccessibleName(/^Step 4: Pick a trip ?, Not finished$/);
  await choose(blocks(page).nth(1));
  await page.getByRole('textbox', { name: 'Text', exact: true }).fill('Any of them');
  await expect(marks(page)).toHaveCount(0);
  await expect(unfinished(page)).toHaveCount(0);
  await expect(added).toHaveAccessibleName('Step 4: Pick a trip');
  savable(backend);
});

test('what a field of the step says already is not said again above the blocks', async ({ page }) => {
  await open(page);
  // Said under "Points at".
  await pick(page, 'The tour moves on', 'When they click the element');
  await expect(page.getByText(NEEDS_ELEMENT)).toHaveCount(1);
  await expect(marks(page)).toHaveCount(1);
  await expect(unfinished(page)).toHaveCount(0);
  // The hint of the empty field says that the guide cannot be published without it.
  await pick(page, 'Points at', 'An element on the page');
  await pick(page, 'Skip this step', 'If an element can be seen');
  await expect(marks(page)).toHaveCount(1);
  await expect(unfinished(page)).toHaveCount(0);
  await byId(page, 'step-element').fill('#a');
  await byId(page, 'step-skip-element').fill('#b');
  await expect(marks(page)).toHaveCount(0);
});

test('an element that was picked and is lost is named above the blocks', async ({ page }) => {
  const lost = { selectors: [{ kind: 'css' as const, value: '#gone' }], grade: 'missing' as const };
  await open(page, { ...three(), steps: [{ ...plain('a', 'Welcome'), element: lost, reveal: { action: 'click', element: lost }, skipWhen: { is: 'present', element: lost } }] });
  const message = 'The element was not found on the page. Pick it again.';
  await expect(unfinished(page)).toHaveText([`Element: ${message}`, `What to open: ${message}`, `Element to look for: ${message}`]);
  await expect(marks(page)).toHaveCount(1);
});

test('a wrong address is named above the blocks while its field is closed', async ({ page }) => {
  await open(page, { ...three(), steps: [{ ...plain('a', 'Welcome'), blocks: [{ type: 'video', id: 'v', url: 'https://vimeo.com/1' }, ...plain('a', 'x').blocks] }] });
  await expect(unfinished(page)).toHaveText(['Video: Use the address of a YouTube video']);
  await choose(blocks(page).first());
  await expect(unfinished(page)).toHaveCount(0);
  await expect(marks(page)).toHaveCount(1);
  // An empty field has only a hint, so it is said above the blocks.
  await page.getByLabel('YouTube address').fill('');
  await expect(unfinished(page)).toHaveText(['Video: Use the address of a YouTube video']);
});

test('a link to a deleted or archived guide marks its step, and to one that is not published yet does not', async ({ page }) => {
  const flow = (stage: string) => guides().find((entry) => entry.stage === stage)!.id;
  const steps = [startsGuide('gone', 'deleted-guide'), startsGuide('old', flow('archived')), startsGuide('new', flow('draft')), startsGuide('off', flow('paused'))];
  await open(page, { ...three(), steps });
  await expect(marks(page)).toHaveCount(2);
  await expect(rows(page).nth(0)).toHaveAccessibleName(/, Not finished$/);
  await expect(rows(page).nth(1)).toHaveAccessibleName(/, Not finished$/);
  await expect(unfinished(page)).toHaveText(['Guide: This starts a guide that was deleted. Choose another one.']);
  await choose(rows(page).nth(1));
  await expect(unfinished(page)).toHaveText([/^Guide: This starts ".+", which is archived\. Choose another guide\.$/]);
});

test('no link marks a step while the list of guides loads or after it failed', async ({ page }) => {
  let answer!: (arrives: boolean) => void;
  const asked = new Promise<boolean>((resolve) => (answer = resolve));
  let calls = 0;
  const backend = await new TourBackend().signIn(page);
  backend.guides = guides();
  backend.guides[0]!.draft = { targeting, content: { ...three(), steps: [startsGuide('gone', 'deleted-guide')] } } as Record<string, unknown>;
  await page.route(/\/v1\/projects\/[^/]+\/guides$/, async (route) => (calls++ === 0 && !(await asked) ? route.abort() : route.fallback()));
  await page.goto(at(tidemark, `guides/${tour}`));
  await choose(blocks(page).nth(2));
  await expect(page.getByText('Loading your guides…')).toBeVisible();
  await expect(marks(page)).toHaveCount(0);
  answer(false);
  await expect(page.getByText('Your guides could not be loaded.')).toBeVisible();
  await expect(marks(page)).toHaveCount(0);
  await button(page, 'Try again').click();
  await expect(marks(page)).toHaveCount(1);
});

for (const width of [390, 1280]) {
  test(`a link with a step opens the editor at that step, at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 600 });
    const steps = Array.from({ length: 30 }, (_, i) => plain(`s${i}`, `Stop ${i + 1}`));
    await open(page, { ...three(), steps });
    await page.goto(at(tidemark, `guides/${tour}?step=s27`));
    await expect(rows(page).nth(27)).toHaveAttribute('aria-current', 'step');
    await expect(page.getByRole('heading', { name: 'Step 28 of 30' })).toBeVisible();
    if (width > 390) {
      await expect(rows(page).nth(27)).toBeFocused();
      await expect(rows(page).nth(27)).toBeInViewport();
    } else {
      // Stacked, the editor of the step gets the focus, as after choosing it in the list.
      await expect(page.getByRole('button', { name: 'Back to the steps', exact: true })).toBeInViewport();
      expect(await page.evaluate(() => document.activeElement?.getAttribute('aria-label') ?? document.activeElement?.textContent)).toContain('Step 28 of 30');
    }
  });
}

test('a link with a step that no step has does nothing', async ({ page }) => {
  await open(page);
  await page.goto(at(tidemark, `guides/${tour}?step=nope`));
  await expect(rows(page).first()).toHaveAttribute('aria-current', 'step');
  await expect(page.getByRole('heading', { name: 'Step 1 of 3' })).toBeVisible();
  await drawn(page);
  await expect(rows(page).first()).not.toBeFocused();
});

test('what was typed to open something is kept through two switch-offs', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  await pick(page, 'Open something first', 'Nothing');
  await pick(page, 'Points at', 'No element');
  await expect.poll(() => backend.steps()[1]).not.toHaveProperty('element');
  await pick(page, 'Points at', 'An element on the page');
  // It comes back as it was left: nothing is opened.
  await expect(page.getByLabel('Open something first')).toHaveValue('none');
  await expect.poll(() => backend.steps()[1]).toHaveProperty('element');
  expect(backend.steps()[1]).not.toHaveProperty('reveal');
  await pick(page, 'Open something first', 'Click an element');
  await expect(byId(page, 'step-reveal-element')).toHaveValue('new-trip');
});

test('a list that takes itself away hands the focus to the one after it', async ({ page }) => {
  const element = { selectors: [{ kind: 'css' as const, value: '#a' }], grade: 'fragile' as const };
  const backend = await open(page, { ...three(), steps: [{ ...plain('a', 'Welcome'), placement: 'top', reveal: { action: 'click', element } }] });
  const side = page.getByLabel('Side of the element');
  await side.focus();
  await side.selectOption({ label: 'Middle of the window' });
  await expect(side).toHaveCount(0);
  await expect(page.getByLabel('Size of the card')).toBeFocused();
  const reveal = page.getByLabel('Open something first');
  await reveal.focus();
  await reveal.selectOption({ label: 'Nothing' });
  await expect(reveal).toHaveCount(0);
  await expect(page.getByLabel('Skip this step')).toBeFocused();
  await expect.poll(() => first(backend)).toEqual(plain('a', 'Welcome'));
});

test('the start of a wrong number is not saved', async ({ page }) => {
  const backend = await open(page);
  await choose(rows(page).nth(1));
  const length = byId(page, 'step-length');
  await length.selectText();
  await length.pressSequentially('1.5');
  await expect(length).toHaveAttribute('aria-invalid', 'true');
  await length.press('Tab');
  await expect(length).toHaveValue('1.5');
  // Another change is saved, and shows what the number is by then.
  await pick(page, 'Size of the card', 'Small');
  await expect.poll(() => backend.steps()[1]!.size).toBe('small');
  expect(backend.steps()[1]!.advance).toEqual({ type: 'input', minLength: 3 });
  await length.fill('12');
  await length.press('Enter');
  await expect.poll(() => backend.steps()[1]!.advance).toEqual({ type: 'input', minLength: 12 });
});
