import { expect, test, type Page } from '@playwright/test';

const press = async (page: Page, ...keys: string[]) => {
  for (const key of keys) await page.keyboard.press(key);
};

test('every control on the sample page can be reached and shows a focus ring', async ({ page }) => {
  await page.goto('/samples');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  const total = await page.locator('main :is(a[href], button:not(:disabled), input, select, textarea)').count();
  expect(total).toBeGreaterThan(15);

  for (let i = 0; i < total; i++) {
    await press(page, 'Tab');
    const focused = await page.evaluate(() => {
      const el = document.activeElement!;
      return { inMain: !!el.closest('main'), html: el.outerHTML.slice(0, 120) };
    });
    expect(focused.inMain, `stop ${i + 1}: ${focused.html}`).toBe(true);
    // The button's outline color fades in.
    await expect
      .poll(() => page.evaluate(() => {
        const { outlineWidth, outlineStyle, outlineColor } = getComputedStyle(document.activeElement!);
        return `${outlineWidth} ${outlineStyle} ${outlineColor}`;
      }), { message: focused.html })
      .toBe('2px solid rgb(97, 68, 220)');
  }
});

test('the confirm dialog keeps the focus, closes on Escape and gives the focus back', async ({ page }) => {
  await page.goto('/samples');
  const opener = page.getByRole('button', { name: 'Delete workspace' });
  await opener.focus();
  await press(page, 'Enter');

  const dialog = page.getByRole('alertdialog', { name: 'Delete this workspace?' });
  const agree = dialog.getByRole('button', { name: 'Delete workspace' });
  await expect(dialog.getByLabel('Type Tidemark to confirm')).toBeFocused();
  await expect(agree).toBeDisabled();
  // Enter in the field must not agree before the word is right.
  await press(page, 'Enter');
  await expect(dialog).toBeVisible();

  await press(page, 'Escape');
  await expect(dialog).toBeHidden();
  await expect(opener).toBeFocused();

  // Asking again starts empty, and works.
  await press(page, 'Enter');
  await expect(dialog.getByLabel('Type Tidemark to confirm')).toHaveValue('');
  await page.keyboard.type('Tidemark');
  await expect(agree).toBeEnabled();
  await press(page, 'Enter');
  await expect(page.getByRole('status')).toContainText('Workspace deleted');
  await expect(dialog).toBeHidden();
});

// The browser sends `close` a moment after the dialog closed. The next question is asked right in between here.
for (const how of ['Escape', 'Cancel']) {
  test(`a question asked right after ${how} closed the one before stays open`, async ({ page }) => {
    await page.goto('/samples');
    const opener = page.getByRole('main').getByRole('button', { name: 'Delete workspace' });
    await opener.click();
    const dialog = page.getByRole('alertdialog', { name: 'Delete this workspace?' });
    await expect(dialog).toBeVisible();
    await opener.evaluate((button) => {
      const shown = document.querySelector('dialog')!;
      new MutationObserver((_, observer) => {
        if (shown.open) return;
        observer.disconnect();
        (button as HTMLElement).click();
        shown.addEventListener('close', () => (shown.dataset['late'] = 'arrived'), { once: true });
      }).observe(shown, { attributes: true, attributeFilter: ['open'] });
    });
    if (how === 'Escape') await press(page, 'Escape');
    else await dialog.getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('dialog[data-late]')).toHaveCount(1);
    await expect(dialog).toBeVisible();
    // And this one can be closed as usual.
    await press(page, 'Escape');
    await expect(dialog).toBeHidden();
  });
}

test('a press beside the confirm dialog closes it', async ({ page }) => {
  await page.goto('/samples');
  await page.getByRole('button', { name: 'Delete workspace' }).click();
  await page.getByRole('alertdialog').getByText('Its guides').click();
  await expect(page.getByRole('alertdialog')).toBeVisible();
  await page.mouse.click(5, 5);
  await expect(page.getByRole('alertdialog')).toBeHidden();
});

test('the Add block menu shows the current item from the start, and opens again right after Escape', async ({ page }) => {
  await page.goto('/samples');
  const opener = page.getByRole('button', { name: 'Add block' });
  const menu = page.getByRole('menu');
  // Which items have the ring, as it looks on the page.
  const ringed = () =>
    menu.locator('.p-menu-item-content').evaluateAll((items) =>
      items
        .filter((item) => {
          const { outlineWidth, outlineStyle, outlineColor } = getComputedStyle(item);
          return `${outlineWidth} ${outlineStyle} ${outlineColor}` === '2px solid rgb(97, 68, 220)';
        })
        .map((item) => item.textContent!.trim()),
    );

  // With the mouse no item is current until an arrow key is pressed.
  await opener.click();
  await expect(menu).toBeVisible();
  expect(await ringed()).toEqual([]);
  await press(page, 'ArrowDown');
  await expect.poll(ringed).toEqual(['Title']);
  await press(page, 'Escape');
  await expect(menu).toBeHidden();

  await expect(opener).toBeFocused();
  await press(page, 'Enter');
  await expect(menu).toBeVisible();
  await expect.poll(ringed).toEqual(['Title']);
  await press(page, 'ArrowDown');
  await expect.poll(ringed).toEqual(['Text']);

  for (const pause of [50, 100, 150, 200, 300]) {
    await press(page, 'Escape');
    await expect(opener).toBeFocused();
    await page.waitForTimeout(pause);
    await press(page, 'Enter');
    // Long enough for a late close to show.
    await page.waitForTimeout(300);
    await expect(menu, `opened again after ${pause} ms`).toBeVisible();
    await expect.poll(ringed).toEqual(['Title']);
  }
});

test('blocks are added, moved and removed by keyboard, and Undo brings one back', async ({ page }) => {
  await page.goto('/samples');
  const editor = page.locator('app-block-editor');
  const rows = editor.locator('li > button');

  await editor.getByRole('button', { name: 'Add block' }).focus();
  await press(page, 'Enter');
  await expect(page.getByRole('menu')).toBeVisible();
  await press(page, 'ArrowDown', 'Enter');
  await expect(rows).toHaveCount(4);
  await expect(editor.getByLabel('Text', { exact: true })).toBeFocused();
  await page.keyboard.type('One more thing');
  await expect(rows.last()).toContainText('One more thing');

  // The arrow keeps the focus, until it cannot be used any more.
  await editor.getByRole('button', { name: 'Move block up' }).focus();
  await press(page, 'Enter');
  await expect(rows.nth(2)).toContainText('One more thing');
  await expect(editor.getByRole('button', { name: 'Move block up' })).toBeFocused();
  await press(page, 'Enter', 'Enter');
  await expect(rows.first()).toContainText('One more thing');
  await expect(editor.getByRole('button', { name: 'Move block down' })).toBeFocused();

  await editor.getByRole('button', { name: 'Remove' }).focus();
  await press(page, 'Enter');
  await expect(rows).toHaveCount(3);
  await page.getByRole('status').getByRole('button', { name: 'Undo' }).focus();
  await press(page, 'Enter');
  await expect(rows).toHaveCount(4);
  await expect(rows.first()).toContainText('One more thing');
});

test('Undo goes away with the page the block was removed on', async ({ page }) => {
  const errors: Error[] = [];
  page.on('pageerror', (error) => errors.push(error));
  await page.goto('/samples');
  const editor = page.locator('app-block-editor');
  await editor.locator('li > button').first().click();
  await editor.getByRole('button', { name: 'Remove' }).click();
  await expect(page.getByRole('status')).toContainText('Block removed');

  // Changes the page without loading it again, as a link in the app does.
  await page.evaluate(() => {
    history.pushState(null, '', '/signup');
    dispatchEvent(new PopStateEvent('popstate'));
  });
  await expect(editor).toHaveCount(0);
  await expect(page.getByRole('status')).toBeEmpty();
  expect(errors).toEqual([]);
});
