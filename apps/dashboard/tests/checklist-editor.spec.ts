import AxeBuilder from '@axe-core/playwright';
import type { ChecklistContent } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const list = (): ChecklistContent => ({
  title: 'Get started',
  corner: 'bottom-right',
  items: [
    { id: 'first', title: 'Look around', action: { type: 'none' }, doneWhen: { type: 'item_clicked' } },
    { id: 'second', title: 'Add a boat', action: { type: 'none' }, doneWhen: { type: 'event', name: 'boat_added' } },
  ],
  finishedMessage: 'Well done!',
});

const open = async (page: Page, content = list(), before: (backend: Backend) => void = () => {}) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const guide = backend.guides.find(({ type }) => type === 'checklist')!;
  guide.draft = { targeting, content } as unknown as Record<string, unknown>;
  before(backend);
  await page.goto(at(tidemark, `guides/${guide.id}`));
  await expect(page.getByRole('heading', { name: 'Items', exact: true })).toBeVisible();
  const draft = () => backend.guides.find(({ id }) => id === guide.id)!.draft as unknown as { content: ChecklistContent };
  const idOf = (name: string) => backend.guides.find((one) => one.name === name)!.id;
  return { draft, content: () => draft().content, idOf };
};
const rows = (page: Page) => page.locator('app-part-list [data-part]');
const button = (page: Page, name: string) => page.getByRole('button', { name, exact: true });

test('an item starts a guide and waits for it, and says when that guide cannot start', async ({ page }) => {
  const { content, draft, idOf } = await open(page);
  await page.getByLabel('A click on it does').selectOption('Start a guide');
  await expect(rows(page).first()).toContainText('No guide chosen');
  const start = page.getByLabel('Guide to start');
  await expect(start).toHaveAccessibleDescription('Choose a guide. This one cannot be published without it.');
  // Neither this checklist nor an archived guide can be chosen.
  await expect(start.locator('option')).toHaveText(['Choose a guide', 'Welcome to Tidemark', 'Quarterly NPS', 'Help center', 'Summer season pricing', 'Calendar tips']);
  await start.selectOption('Calendar tips');
  await expect(start).toHaveAccessibleDescription('“Calendar tips” is not published yet. Publish it first.');
  await expect(rows(page).first()).toContainText('Guide not published');
  await start.selectOption('Quarterly NPS');
  await expect(start).toHaveAccessibleDescription(/is paused\. People do not see this until you resume it\.$/);
  await expect(rows(page).first()).toContainText('Guide is paused');
  await start.selectOption('Welcome to Tidemark');
  await expect(rows(page).first()).not.toContainText('Guide');

  await page.getByLabel('It is done when').selectOption('They finish a guide');
  const wait = page.getByLabel('Guide to finish');
  // The one that it starts. A help center can never be finished.
  await expect(wait).toHaveValue(idOf('Welcome to Tidemark'));
  await expect(wait.locator('option', { hasText: 'Help center' })).toHaveCount(0);
  await expect.poll(() => content().items[0]).toEqual({
    id: 'first',
    title: 'Look around',
    action: { type: 'start_flow', flowId: idOf('Welcome to Tidemark') },
    doneWhen: { type: 'flow_completed', flowId: idOf('Welcome to Tidemark') },
  });
  expect(finishedGuideSchemas.checklist.safeParse(draft()).success).toBe(true);
  await wait.selectOption('Summer season pricing');
  await expect(page.getByText('Closing it is not enough.')).toBeVisible();
});

test('an item that opens the help center waits for another guide: that one can never be finished', async ({ page }) => {
  const { content } = await open(page);
  await page.getByLabel('A click on it does').selectOption('Start a guide');
  await page.getByLabel('Guide to start').selectOption('Help center');
  await page.getByLabel('It is done when').selectOption('They finish a guide');
  await expect(page.getByLabel('Guide to finish')).toHaveValue('');
  await expect(rows(page).first()).toContainText('No guide chosen');
  await expect.poll(() => content().items[0]!.doneWhen).toEqual({ type: 'flow_completed', flowId: '' });
});

test('old drafts that lack a part open, and can be saved', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await open(page, { items: [{ id: 'one' }] } as unknown as ChecklistContent);
  await expect(rows(page)).toContainText('Title is empty');
  await expect(page.getByLabel('A click on it does')).toHaveValue('none');
  const empty = await open(page, undefined as unknown as ChecklistContent);
  await page.getByLabel('Name of the checklist').fill('Start');
  await expect.poll(() => empty.content()?.title).toBe('Start');
  expect(checkGuideDraft('checklist', empty.draft())).toEqual([]);
  expect(errors).toEqual([]);
});

test('an item opens a page and waits for an event or a click', async ({ page }) => {
  const { content, draft } = await open(page);
  await page.getByLabel('Explanation').fill('Two minutes.');
  await page.getByLabel('A click on it does').selectOption('Open a page');
  await expect(rows(page).first()).toContainText('No page yet');
  await page.getByLabel('Page', { exact: true }).fill('boats');
  await expect(rows(page).first()).toContainText('Page address is wrong');
  await page.getByLabel('Page', { exact: true }).fill('/boats');
  await page.getByRole('checkbox', { name: 'Open in a new tab' }).check();
  await page.getByLabel('It is done when').selectOption('Your site sends an event');
  await expect(rows(page).first()).toContainText('No event yet');
  await page.getByLabel('Name of the event').fill('boat_seen');
  await expect.poll(() => content().items[0]).toEqual({
    id: 'first',
    title: 'Look around',
    text: 'Two minutes.',
    action: { type: 'open_page', url: '/boats', newTab: true },
    doneWhen: { type: 'event', name: 'boat_seen' },
  });
  await page.getByLabel('It is done when').selectOption('They click an element on the page');
  await expect(rows(page).first()).toContainText('No element yet');
  await page.getByLabel('Element', { exact: true }).fill('#boats');
  await page.getByLabel('Explanation').fill('');
  await expect.poll(() => content().items[0]!.doneWhen).toEqual({ type: 'element_clicked', element: { selectors: [{ kind: 'css', value: '#boats' }], grade: 'fragile' } });
  await expect.poll(() => 'text' in content().items[0]!).toBe(false);
  expect(finishedGuideSchemas.checklist.safeParse(draft()).success).toBe(true);
  await rows(page).nth(1).click();
  await expect(page.getByLabel('Name of the event')).toHaveValue('boat_added');
});

test('the whole checklist has a name, a text, a corner and an end', async ({ page }) => {
  const { content, draft } = await open(page);
  await page.getByLabel('Name of the checklist').fill('');
  await expect(page.getByLabel('Name of the checklist')).toHaveAccessibleDescription('Write one. The guide cannot be published without it.');
  await page.getByLabel('Name of the checklist').fill('First days');
  await page.getByLabel('Text under it').fill('It is quick.');
  await page.getByLabel('Corner of the window').selectOption('Bottom left');
  await page.getByLabel('Message at the end').fill('You are ready.');
  await expect.poll(content).toEqual({ ...list(), title: 'First days', text: 'It is quick.', corner: 'bottom-left', finishedMessage: 'You are ready.' });
  await page.getByLabel('Text under it').fill('');
  await expect.poll(() => 'text' in content()).toBe(false);
  await button(page, 'Add item').press('Enter');
  await expect(rows(page).nth(2)).toContainText('Title is empty');
  await expect.poll(() => content().items.length).toBe(3);
  expect(checkGuideDraft('checklist', draft())).toEqual([]);
});

test('a link to a deleted or archived guide stays visible, so that it can be replaced', async ({ page }) => {
  const content = list();
  content.items[0]!.action = { type: 'start_flow', flowId: 'gone' };
  content.items[1]!.action = { type: 'start_flow', flowId: '00000000-0000-0000-0000-0000000000a7' };
  await open(page, content);
  await expect(rows(page).first()).toContainText('Guide was deleted');
  await expect(page.getByLabel('Guide to start').locator('option:checked')).toHaveText('A deleted guide');
  await expect(rows(page).nth(1)).toContainText('Guide is archived');
  await rows(page).nth(1).click();
  await expect(page.getByLabel('Guide to start').locator('option:checked')).toHaveText('Last winter');
});

for (const width of [390, 1280]) {
  test(`fits and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.getByLabel('A click on it does').selectOption('Start a guide');
    await page.getByLabel('It is done when').selectOption('They click an element on the page');
    await expect(rows(page).first()).toContainText('No element yet');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}
