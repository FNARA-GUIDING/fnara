import AxeBuilder from '@axe-core/playwright';
import type { HotspotContent, SurveyContent } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
type Contents = { hotspot: HotspotContent; survey: SurveyContent };

const spots = (): HotspotContent => ({
  hotspots: [
    { id: 'one', element: { selectors: [], grade: 'missing' }, style: 'dot', side: 'right', openOn: 'click', keepAfterOpen: false, blocks: [{ type: 'text', id: 'body', text: 'Explain this' }] },
    { id: 'two', element: { selectors: [{ kind: 'testid', value: 'week' }], grade: 'stable' }, style: 'icon', side: 'top', openOn: 'hover', keepAfterOpen: true, blocks: [{ type: 'heading', id: 'head', text: 'Your week' }] },
  ],
});
const survey = (): SurveyContent => ({
  questions: [
    { id: 'nps', type: 'nps', title: 'Would you recommend us?', required: true, lowLabel: 'No', highLabel: 'Yes' },
    { id: 'why', type: 'text', title: 'Why?', required: false },
  ],
  thankYou: 'Thank you!',
});

async function open<T extends keyof Contents>(page: Page, type: T, content: Contents[T]) {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const guide = backend.guides.find((one) => one.type === type)!;
  guide.draft = { targeting, content } as unknown as Record<string, unknown>;
  await page.goto(at(tidemark, `guides/${guide.id}`));
  await expect(page.getByRole('heading', { name: type === 'survey' ? 'Questions' : 'Hotspots', exact: true })).toBeVisible();
  const draft = () => backend.guides.find(({ id }) => id === guide.id)!.draft as { content: Contents[T] };
  return {
    content: () => draft().content,
    /** Nothing in it would be refused while it is edited. */
    savable: () => expect(checkGuideDraft(type, draft())).toEqual([]),
    publishable: () => finishedGuideSchemas[type].safeParse(draft()).success,
  };
}
const rows = (page: Page) => page.locator('app-part-list [data-part]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });
const add = async (page: Page, type: string) => {
  await button(page, 'Add question').click();
  await page.getByRole('menuitem', { name: type }).click();
};

test('a hotspot gets its element, look and behavior, and is no longer marked', async ({ page }) => {
  const guide = await open(page, 'hotspot', spots());
  await expect(rows(page).nth(0)).toContainText('No element yet');
  await expect(rows(page).nth(1)).not.toContainText('yet');
  await page.getByLabel('Element', { exact: true }).fill('#calendar');
  await expect(rows(page).nth(0)).not.toContainText('No element yet');
  await page.getByLabel('Side of the element').selectOption('Below');
  await page.getByLabel('Look').selectOption('Question mark');
  await page.getByLabel('Opens on').selectOption('Hover');
  const keep = page.getByRole('checkbox', { name: 'Keep it after it was opened' });
  await expect(keep).toHaveAccessibleDescription('It goes away when its tip is closed.');
  await keep.check();
  await expect.poll(() => guide.content().hotspots).toEqual([
    { ...spots().hotspots[0], element: { selectors: [{ kind: 'css', value: '#calendar' }], grade: 'fragile' }, side: 'bottom', style: 'icon', openOn: 'hover', keepAfterOpen: true },
    spots().hotspots[1],
  ]);
  expect(guide.publishable()).toBe(true);
  await expect(page.getByText('screen readers use it as the name')).toBeVisible();
  await rows(page).nth(1).click();
  await expect(page.getByRole('heading', { name: 'Hotspot 2 of 2' })).toBeVisible();
  await expect(page.getByLabel('Element', { exact: true })).toHaveValue('week');
  await expect(page.getByText('screen readers use it as the name')).toHaveCount(0);
});

test('hotspots are added, copied, moved, deleted and brought back, down to none', async ({ page }) => {
  const guide = await open(page, 'hotspot', spots());
  const ids = () => guide.content().hotspots.map(({ id }) => id);
  await button(page, 'Move hotspot down').press('Enter');
  await expect(button(page, 'Move hotspot up')).toBeFocused();
  await expect.poll(ids).toEqual(['two', 'one']);
  await button(page, 'Duplicate hotspot').press('Enter');
  await expect(rows(page)).toHaveCount(3);
  await expect(rows(page).nth(2)).toBeFocused();
  await button(page, 'Delete hotspot').press('Enter');
  await expect(rows(page)).toHaveCount(2);
  await button(page, 'Delete hotspot').press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await expect(page.locator('app-toast')).toContainText('Hotspot 2 deleted');
  await button(page, 'Undo').click();
  await expect(rows(page)).toHaveCount(2);
  await expect.poll(ids).toEqual(['two', 'one']);
  await button(page, 'Delete hotspot').press('Enter');
  await expect(rows(page)).toHaveCount(1);
  await button(page, 'Delete hotspot').press('Enter');
  await expect(page.getByText('Add at least one hotspot. The guide cannot be published without it.')).toBeVisible();
  await expect(button(page, 'Add hotspot')).toBeFocused();
  await expect.poll(ids).toEqual([]);
  guide.savable();
  await button(page, 'Add hotspot').press('Enter');
  await expect(rows(page).first()).toContainText('No element yet');
  await expect.poll(ids).toHaveLength(1);
  guide.savable();
});

test('a question of every type is written, and the draft can be published', async ({ page }) => {
  const guide = await open(page, 'survey', { questions: [], thankYou: '' });
  await expect(page.getByText('Add at least one question. The guide cannot be published without it.')).toBeVisible();
  await expect(page.getByLabel('Thank-you message')).toHaveAccessibleDescription('Write one. The guide cannot be published without it.');
  await page.getByLabel('Thank-you message').fill('Thanks!');

  const title = page.getByLabel('Question', { exact: true });
  await add(page, '0 to 10, how likely');
  await expect(rows(page).nth(0)).toBeFocused();
  await expect(rows(page).nth(0)).toContainText('Question is empty');
  await title.fill('Recommend us?');
  await page.getByLabel('Words at the low end').fill('Never');
  await page.getByLabel('Words at the high end').fill('Always');
  await page.getByLabel('Words at the high end').fill(' ');

  await add(page, 'Rating');
  await expect(title).toHaveValue('');
  await title.fill('How easy was it?');
  await page.getByLabel('Points').selectOption('1 to 7');
  await page.getByLabel('Explanation').fill('Think of today.');

  await add(page, 'One choice');
  await expect(title).toHaveValue('');
  await title.fill('Your role?');
  await expect(rows(page).nth(2)).toContainText('A choice is empty');
  await page.getByLabel('Choice 1', { exact: true }).fill('Skipper');
  await page.getByLabel('Choice 1', { exact: true }).press('Enter');
  await expect(page.getByLabel('Choice 2', { exact: true })).toBeFocused();
  await page.keyboard.type('Crew');
  await expect(button(page, 'Remove choice 1')).toBeDisabled();
  await page.keyboard.press('Enter');
  await expect(page.getByLabel('Choice 3', { exact: true })).toBeFocused();
  await page.keyboard.type('Guest');
  await button(page, 'Move choice 3 up').click();
  await expect(page.getByLabel('Choice 2', { exact: true })).toHaveValue('Guest');
  await expect(button(page, 'Move choice 2 up')).toBeFocused();
  await button(page, 'Remove choice 1').click();
  await expect(page.getByLabel('Choice 1', { exact: true })).toBeFocused();

  await add(page, 'Open text');
  await expect(title).toHaveValue('');
  await title.fill('Anything else?');
  await expect(page.getByRole('checkbox', { name: 'People have to answer' })).not.toBeChecked();

  const id = expect.any(String);
  await expect.poll(() => guide.content()).toEqual({
    thankYou: 'Thanks!',
    questions: [
      { id, type: 'nps', title: 'Recommend us?', required: true, lowLabel: 'Never' },
      { id, type: 'rating', title: 'How easy was it?', text: 'Think of today.', required: true, points: 7 },
      { id, type: 'single_choice', title: 'Your role?', required: true, options: [{ id, label: 'Guest' }, { id, label: 'Crew' }] },
      { id, type: 'text', title: 'Anything else?', required: false },
    ],
  });
  expect(guide.publishable()).toBe(true);
  await expect(page.locator('app-part-list .field-error')).toHaveCount(0);
});

test('a survey has at most 20 questions, and Undo cannot go over that', async ({ page }) => {
  const questions = Array.from({ length: 20 }, (_, i) => ({ id: `q${i}`, type: 'text' as const, title: `Question ${i}`, required: false }));
  const guide = await open(page, 'survey', { questions, thankYou: 'Bye' });
  await expect(button(page, 'Add question')).toBeDisabled();
  await expect(button(page, 'Duplicate question')).toBeDisabled();
  await expect(page.getByText('A guide can have 20 questions at most.')).toBeVisible();
  await button(page, 'Delete question').press('Enter');
  await expect(button(page, 'Undo')).toBeVisible();
  await button(page, 'Duplicate question').press('Enter');
  await expect(rows(page)).toHaveCount(20);
  await expect(button(page, 'Undo')).toHaveCount(0);
  await expect.poll(() => guide.content().questions.length).toBe(20);
  guide.savable();
});

test('a double click or a held key changes one choice, not the next one too', async ({ page }) => {
  const options = ['A', 'B', 'C', 'D'].map((label) => ({ id: label, label }));
  const guide = await open(page, 'survey', { questions: [{ id: 'q', type: 'single_choice', title: 'Which?', required: true, options }], thankYou: 'Thanks' });
  const labels = () => {
    const question = guide.content().questions[0]!;
    return 'options' in question ? question.options.map(({ label }) => label).join() : '';
  };
  await button(page, 'Remove choice 2').dblclick();
  await expect.poll(labels).toBe('A,C,D');
  // Longer than a double click.
  await page.waitForTimeout(600);
  await button(page, 'Move choice 3 up').dblclick();
  await expect.poll(labels).toBe('A,D,C');
  await page.getByLabel('Choice 3', { exact: true }).focus();
  await page.keyboard.down('Enter');
  for (let i = 0; i < 4; i++) await page.keyboard.down('Enter');
  await page.keyboard.up('Enter');
  await expect(page.getByRole('textbox', { name: /^Choice/ })).toHaveCount(4);
});

test('old drafts that lack a part open, and can be saved', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await open(page, 'hotspot', { hotspots: [{ id: 'one' }] } as unknown as HotspotContent);
  await expect(rows(page)).toContainText('No element yet');
  await expect(page.getByLabel('Element', { exact: true })).toHaveValue('');

  await open(page, 'survey', { questions: [{ id: 'q', type: 'single_choice' }] } as unknown as SurveyContent);
  await expect(page.getByLabel('Question', { exact: true })).toHaveValue('');
  await expect(button(page, 'Add choice')).toBeVisible();

  const empty = await open(page, 'survey', undefined as unknown as SurveyContent);
  await page.getByLabel('Thank-you message').fill('Thanks');
  await expect.poll(() => empty.content()).toEqual({ questions: [], thankYou: 'Thanks' });
  empty.savable();
  expect(errors).toEqual([]);
});

test('a question is dragged to another place', async ({ page }) => {
  const guide = await open(page, 'survey', survey());
  const grip = page.locator('app-part-list [data-grip]');
  const from = (await grip.nth(1).boundingBox())!;
  const to = (await grip.nth(0).boundingBox())!;
  await page.mouse.move(from.x + 8, from.y + 8);
  await page.mouse.down();
  await page.mouse.move(from.x + 8, from.y - 10, { steps: 4 });
  await page.mouse.move(to.x + 8, to.y + 2, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => guide.content().questions.map(({ id }) => id)).toEqual(['why', 'nps']);
});

for (const width of [390, 1280]) {
  test(`both fit and have no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    };
    await open(page, 'hotspot', spots());
    await check();
    await page.unrouteAll({ behavior: 'ignoreErrors' });
    await open(page, 'survey', survey());
    await check();
    await add(page, 'Several choices');
    await expect(page.getByLabel('Choice 2', { exact: true })).toBeVisible();
    await check();
  });
}
