import AxeBuilder from '@axe-core/playwright';
import type { TourContent, TourStep } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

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
const names = (page: Page) => expect.poll(async () => (await rows(page).allInnerTexts()).map((text) => text.split(/:\s*|\n/).at(-1)!.trim()));
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const blocks = (page: Page) => page.locator('app-block-editor li > button');
const toast = (page: Page) => page.locator('app-toast');
const announced = (page: Page) => page.locator('.cdk-live-announcer-element');
const state = (page: Page) => page.locator('app-guide-page [role=status]');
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

  await rows(page).nth(1).click();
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
  await blocks(page).first().click();
  await page.getByLabel('Title', { exact: true }).fill('Finished');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await names(page).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'Finished', 'No text yet']);
  await expect(rows(page).nth(2)).toBeFocused();
  await expect(rows(page).nth(2)).toHaveAttribute('aria-current', 'step');
  await expect.poll(() => backend.titles()).toEqual(['Welcome', 'Pick a boat', 'Pick a boat', 'Finished', '']);
  expect(backend.steps()[2]).toEqual(copy);
  expect(backend.content()).toMatchObject({ showProgress: false, showBack: true });

  // The last one of the list: the one before it gets the focus.
  await rows(page).last().click();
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
  await rows(page).nth(1).click();
  await button(page, 'Add block').click();
  await expect(page.getByRole('menuitem')).toHaveText(['Title', 'Text', 'Video', 'Button', 'Line']);
  await page.getByRole('menuitem', { name: 'Text' }).click();
  await page.getByLabel('Text', { exact: true }).fill('Every boat has a place.');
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
  await blocks(page).nth(1).click();
  await button(page, 'Remove').click();
  await expect(blocks(page)).toHaveCount(5);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(blocks(page).nth(1)).toBeFocused();
  await expect(blocks(page)).toHaveCount(6);
  // Undo of a block does not reach another step.
  await blocks(page).nth(4).click();
  await button(page, 'Remove').click();
  await expect(toast(page)).toContainText('Block removed');
  await rows(page).first().click();
  await expect(toast(page)).not.toContainText('Block removed');
});

test('typing keeps the focus and the cursor when a save comes back', async ({ page }) => {
  const backend = await open(page);
  await blocks(page).first().click();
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

test('a teammate version selects a neighbour of a step it does not have, and takes Undo away', async ({ page }) => {
  const backend = await open(page);
  // A teammate saved a tour of one step in the meantime.
  Object.assign(backend.guides[0]!, { revision: 2, draft: { targeting, content: { ...three(), steps: [plain('step-one', 'Hello')] } } });
  await rows(page).last().click();
  await button(page, 'Delete step').click();
  await expect(page.getByRole('button', { name: 'Load their version' })).toBeVisible();
  await rows(page).nth(1).click();
  await blocks(page).first().click();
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
    await rows(page).nth(1).click();
    await blocks(page).first().click();
    await check();
    await page.screenshot({ path: `test-results/tour-editor-${width}.png`, fullPage: true });
  });
}
