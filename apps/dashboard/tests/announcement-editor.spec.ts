import AxeBuilder from '@axe-core/playwright';
import type { AnnouncementContent } from '@fnara/contracts';
import { checkGuideDraft, finishedGuideSchemas } from '@fnara/contracts/schemas';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const targeting = { pages: [], people: { match: 'all', rules: [] }, trigger: { type: 'page_load' }, repeat: 'once', delaySeconds: 0, priority: 50 };
const message = (): AnnouncementContent => ({
  format: 'modal',
  size: 'large',
  dismissible: true,
  blocks: [
    { type: 'heading', id: 'title', text: 'Summer prices' },
    { type: 'button', id: 'done', label: 'Got it', style: 'primary', action: { type: 'done' } },
  ],
});

const open = async (page: Page, content: AnnouncementContent = message()) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const guide = backend.guides.find(({ type }) => type === 'announcement')!;
  guide.draft = { targeting, content } as unknown as Record<string, unknown>;
  await page.goto(at(tidemark, `guides/${guide.id}`));
  await expect(page.getByLabel('Show it as')).toBeVisible();
  return { saved: () => backend.guides.find(({ id }) => id === guide.id)!.draft as { content: AnnouncementContent } };
};
const close = (page: Page) => page.getByRole('checkbox', { name: 'Show a close button' });

test('a message becomes a banner with the same content, and finds its size again', async ({ page }) => {
  const { saved } = await open(page);
  await expect(page.getByLabel('Size', { exact: true })).toHaveValue('large');
  await page.getByLabel('Show it as').selectOption('Banner');
  await expect(page.getByLabel('Size', { exact: true })).toHaveCount(0);
  await page.getByLabel('Place').selectOption('Bottom of the window');
  await page.getByLabel('Beside the page').selectOption('Covers the page');
  await page.getByLabel('Color').selectOption('Red, for a problem');
  await close(page).uncheck();
  await expect(close(page)).toHaveAccessibleDescription('Only the buttons in it close it.');
  const { blocks } = message();
  await expect.poll(() => saved().content).toEqual({ format: 'banner', position: 'bottom', mode: 'over', color: 'danger', dismissible: false, blocks });
  expect(checkGuideDraft('announcement', saved())).toEqual([]);
  expect(finishedGuideSchemas.announcement.safeParse(saved()).success).toBe(true);

  await page.getByLabel('Show it as').selectOption('Message');
  await expect.poll(() => saved().content).toEqual({ format: 'modal', size: 'large', dismissible: false, blocks });
  await page.getByLabel('Show it as').selectOption('Banner');
  await expect(page.getByLabel('Color')).toHaveValue('danger');
});

test('a message that nobody could close is marked, a banner may stay', async ({ page }) => {
  await open(page);
  await close(page).uncheck();
  await page.locator('app-block-editor li > button').nth(1).click();
  await page.getByRole('button', { name: 'Remove', exact: true }).click();
  await expect(close(page)).toHaveAccessibleDescription(/^Nobody could close this message\./);
  await page.getByLabel('Show it as').selectOption('Banner');
  await expect(close(page)).toHaveAccessibleDescription('It stays until you pause the guide, or until its end date.');
});

test('the content is written here, and its buttons start other guides but have no next step', async ({ page }) => {
  const { saved } = await open(page);
  await page.locator('app-block-editor li > button').first().click();
  await page.getByRole('textbox', { name: 'Title' }).fill('Autumn prices');
  await page.locator('app-block-editor li > button').nth(1).click();
  const action = page.locator('app-block-editor select').filter({ hasText: 'Finish' });
  await expect(action.locator('option')).toHaveText(['Finish', 'Close', 'Open a page', 'Start another guide']);
  await expect.poll(() => saved().content.blocks[0]).toEqual({ type: 'heading', id: 'title', text: 'Autumn prices' });
});

for (const width of [390, 1280]) {
  test(`fits and has no accessibility problems at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    for (const format of ['Message', 'Banner']) {
      await page.getByLabel('Show it as').selectOption(format);
      await close(page).uncheck();
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
      expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
    }
  });
}
