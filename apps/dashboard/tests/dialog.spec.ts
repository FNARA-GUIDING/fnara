import { expect, test } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

// A scroll bar that takes room, as in a desktop browser.
test.use({ launchOptions: { ignoreDefaultArgs: ['--hide-scrollbars'] } });

test('a press on the scroll bar of a dialog in a low window leaves it open, and one beside it closes it', async ({ page }) => {
  await page.setViewportSize({ width: 700, height: 260 });
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  await page.goto(at(tidemark, 'guides'));
  await page.getByRole('button', { name: 'New guide' }).first().click();
  const dialog = page.locator('dialog[open]');
  await expect(dialog).toBeVisible();
  const bar = await dialog.evaluate((node: HTMLElement) => node.offsetWidth - node.clientWidth);
  expect(bar).toBeGreaterThan(0);
  const box = (await dialog.boundingBox())!;
  await page.mouse.click(box.x + box.width - bar / 2, box.y + box.height / 2);
  await expect(dialog).toBeVisible();
  await page.mouse.click(box.x / 2, box.y + box.height / 2);
  await expect(dialog).toHaveCount(0);
});
