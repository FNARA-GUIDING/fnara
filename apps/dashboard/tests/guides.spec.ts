import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page } from '@playwright/test';
import { Backend, at, guides, tidemark, user } from './backend';

const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const names = (page: Page) => page.locator('tbody tr td:first-child a.font-medium');
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Status' }).getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
const toast = (page: Page) => page.locator('app-toast');

async function start(page: Page, path = 'guides'): Promise<Backend> {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  await page.goto(at(tidemark, path));
  return backend;
}
const nps = guides()[2]!.id;
const welcome = guides()[0]!.id;

test('the list shows every guide with its status and numbers', async ({ page }) => {
  await start(page);
  await expect(names(page)).toHaveText(['Welcome to Tidemark', 'Get started', 'Quarterly NPS', 'Help center', 'Summer season pricing', 'Calendar tips']);
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('Welcome to Tidemark')).toContainText(/Product tour, First week.*Element hard to find.*Live.*Unpublished changes.*1,284.*62%.*2 hours ago/s);
  await expect(row('Help center')).toContainText(/3,105.*Does not apply/s);
  await expect(row('Calendar tips')).toContainText(/Draft.*None.*No data yet/s);
  await expect(row('Summer season pricing')).toContainText('Scheduled');
  for (const [name, count] of [['All', 6], ['Live', 3], ['Changed', 1], ['Drafts', 1], ['Scheduled', 1], ['Archived', 1]] as const) {
    await expect(tab(page, name)).toHaveText(`${name} ${count}`);
  }
  await page.getByRole('button', { name: 'Saw it' }).click();
  await expect(names(page).first()).toHaveText('Help center');
});

test('a guide that more completed than saw shows 100%, and one that nobody saw has no share', async ({ page }) => {
  const backend = await start(page);
  const [first, second] = guides();
  backend.guides = [{ ...first!, seen: 2, completed: 3 }, { ...second!, seen: 0, completed: 1 }];
  await page.reload();
  const row = (name: string) => page.getByRole('row').filter({ hasText: name });
  await expect(row('Welcome to Tidemark').getByText(/^\d+%$/)).toHaveText('100%');
  await expect(row('Get started')).toContainText(/None.*No data yet/s);
});

test('the filters survive a reload, the back button and a visit to a guide', async ({ page }) => {
  await start(page);
  await tab(page, 'Live').click();
  await page.getByLabel('Type', { exact: true }).selectOption('checklist');
  await page.getByLabel('Folder', { exact: true }).selectOption({ label: 'First week' });
  await page.getByLabel('Search guides').fill('start');
  await expect(names(page)).toHaveText(['Get started']);
  await expect(page).toHaveURL(/show=live&type=checklist&folder=.*&search=start/);
  const filtered = async () => {
    await expect(tab(page, 'Live')).toHaveAttribute('aria-pressed', 'true');
    await expect(page.getByLabel('Type', { exact: true })).toHaveValue('checklist');
    await expect(page.getByLabel('Folder', { exact: true })).toHaveValue(/f1$/);
    await expect(page.getByLabel('Search guides')).toHaveValue('start');
    await expect(names(page)).toHaveText(['Get started']);
  };

  await page.reload();
  await filtered();
  await names(page).first().click();
  await expect(heading(page, 'Get started')).toBeAttached();
  await page.goBack();
  await filtered();
  await names(page).first().click();
  await page.getByRole('link', { name: 'All guides' }).click();
  await filtered();

  // Back takes away one choice at a time.
  await page.goto(at(tidemark, 'guides'));
  await tab(page, 'Drafts').click();
  await tab(page, 'Archived').click();
  await expect(names(page)).toHaveText(['Last winter']);
  await page.goBack();
  await expect(tab(page, 'Drafts')).toHaveAttribute('aria-pressed', 'true');
  await expect(names(page)).toHaveText(['Calendar tips']);

  await page.getByLabel('Search guides').fill('nothing like this');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(names(page)).toHaveText(['Calendar tips']);
});

test('a new guide is made by keyboard, from one of six types', async ({ page }) => {
  await start(page);
  await page.getByRole('button', { name: 'New guide' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'New guide' });
  await expect(dialog.getByRole('group', { name: 'Type' }).getByRole('button')).toHaveCount(6);
  await expect(dialog.getByRole('button', { name: /^Product tour/ })).toBeFocused();
  await expect(dialog).toContainText('NPS, ratings and short questions.');
  await dialog.getByRole('button', { name: /^Survey/ }).press('Enter');
  await dialog.getByLabel('Name').fill('How was it');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'How was it')).toBeAttached();
  await expect(toast(page)).toContainText('Guide created as a draft');
});

test('pausing asks first, and Undo in the toast brings the guide back', async ({ page }) => {
  const backend = await start(page);
  const actions = page.getByRole('button', { name: 'Actions for Get started' });
  const status = page.getByRole('row').filter({ hasText: 'Get started' }).locator('app-status-badge');
  await actions.press('Enter');
  await page.getByRole('menuitem', { name: 'Pause' }).click();
  const question = page.getByRole('alertdialog', { name: 'Pause “Get started”?' });
  await question.getByRole('button', { name: 'Cancel' }).click();
  await expect(status).toHaveText('Live');
  expect(backend.calls.filter((call) => call.endsWith('/pause'))).toEqual([]);

  await actions.click();
  await page.getByRole('menuitem', { name: 'Pause' }).click();
  await question.getByRole('button', { name: 'Pause guide' }).click();
  await expect(status).toHaveText('Paused');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(status).toHaveText('Live');
  expect(backend.guides[1]!.stage).toBe('published');
});

test('the row menu renames, moves, archives and deletes', async ({ page }) => {
  const backend = await start(page);
  const choose = async (name: string, entry: string) => {
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: entry, exact: true }).click();
  };
  await choose('Calendar tips', 'Rename');
  await page.getByRole('dialog').getByLabel('Name').fill('Calendar hints');
  await page.keyboard.press('Enter');
  await expect(names(page).last()).toHaveText('Calendar hints');

  await choose('Calendar hints', 'Move to folder');
  await page.getByRole('dialog').getByLabel('Folder').selectOption({ label: 'First week' });
  await page.getByRole('dialog').getByRole('button', { name: 'Move' }).click();
  await expect(page.getByRole('row').filter({ hasText: 'Calendar hints' })).toContainText('Hotspots, First week');

  await choose('Calendar hints', 'Archive');
  await expect(tab(page, 'Archived')).toHaveText('Archived 2');
  await choose('Get started', 'Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete guide' }).click();
  await expect(names(page)).not.toContainText(['Get started']);
  expect(backend.guides.map(({ name }) => name)).not.toContain('Get started');
});

test('the guide page shows name, status, tabs, save state and what to do', async ({ page }) => {
  await start(page, `guides/${welcome}`);
  await expect(page.getByLabel('Guide name')).toHaveValue('Welcome to Tidemark');
  await expect(page.getByRole('status').filter({ hasText: 'Saved' })).toHaveText('Saved 2 hours ago');
  await expect(page.getByRole('link', { name: 'Open on your site' })).toHaveAttribute('href', tidemark.website);
  const sections = page.getByRole('navigation', { name: 'Guide sections' });
  await expect(sections.getByRole('link')).toHaveText(['Content', 'Audience and timing', 'Languages', 'Results', 'History']);
  await sections.getByRole('link', { name: 'Results' }).press('Enter');
  await expect(page).toHaveURL(at(tidemark, `guides/${welcome}/results`));
  await expect(sections.getByRole('link', { name: 'Results' })).toHaveAttribute('aria-current', 'page');

  await page.getByRole('button', { name: 'Publish changes' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish changes' });
  await expect(dialog).toContainText('Changed the guide: thank-you message');
  await dialog.getByRole('button', { name: 'Publish changes' }).click();
  await expect(toast(page)).toContainText('Guide published');
  await expect(page.getByRole('button', { name: 'Published' })).toBeDisabled();
});

test('a name typed without a network is kept, also across a reload, and saved later', async ({ page }) => {
  const backend = await start(page, `guides/${nps}`);
  const name = page.getByLabel('Guide name');
  const state = page.locator('app-guide-page [role=status]');
  await expect(name).toHaveValue('Quarterly NPS');
  backend.down = true;
  await name.fill('Quarterly score');
  await expect(state).toHaveText('Not saved');
  await expect(page.getByRole('alert')).toContainText('Your changes are kept in this browser.');

  // The reload itself needs the API: the page asks again once it answers.
  await page.reload();
  await expect(page.getByRole('button', { name: 'Try again' })).toBeVisible();
  backend.down = false;
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(name).toHaveValue('Quarterly score');
  await expect(state).toHaveText(/^Saved/);
  expect(backend.guides[2]!.name).toBe('Quarterly score');
});

test('text typed while a save hangs survives a reload, without a teammate message', async ({ page }) => {
  const backend = await start(page, `guides/${nps}`);
  const name = page.getByLabel('Guide name');
  backend.silent = true;
  await name.fill('Quarterly sc');
  await expect.poll(() => backend.guides[2]!.name).toBe('Quarterly sc');
  await name.fill('Quarterly score');
  backend.silent = false;
  await page.reload();
  await expect(name).toHaveValue('Quarterly score');
  await expect(page.locator('app-guide-page [role=status]')).toHaveText(/^Saved/);
  await expect.poll(() => backend.guides[2]!.name).toBe('Quarterly score');
  await expect(toast(page)).not.toContainText('teammate');
});

test('a page that was left does not write over what was typed after coming back', async ({ page }) => {
  const backend = await start(page);
  const open = () => page.getByRole('link', { name: /Quarterly/ }).first().click();
  const name = page.getByLabel('Guide name');
  // The first rename gets no answer until the test says so.
  let drop: (() => Promise<void>) | undefined;
  await page.route('**/guides/*a3', (route) => {
    if (route.request().method() !== 'PATCH' || drop) return route.fallback();
    drop = () => route.abort();
  });
  await open();
  await name.fill('Quarterly A');
  await expect.poll(() => !!drop).toBe(true);
  await name.fill('Quarterly AB');
  await page.getByRole('link', { name: 'All guides' }).click();
  await open();
  await name.fill('Quarterly ABC');
  await expect(page.locator('app-guide-page [role=status]')).toHaveText(/^Saved/);

  const sent = () => backend.calls.filter((call) => call.startsWith('PATCH')).length;
  const before = sent();
  const failed = page.waitForEvent('requestfailed');
  await drop!();
  await failed;
  await page.waitForTimeout(500);
  expect(sent()).toBe(before);
  expect(backend.guides[2]!['name']).toBe('Quarterly ABC');
  await expect(page.getByText(/teammate renamed|Not saved yet/)).toHaveCount(0);
});

test('leaving asks first when the browser cannot keep what is not saved', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('fnara.unsaved.')) throw new Error('full');
      set.call(this, key, value);
    };
  });
  const backend = await start(page, `guides/${nps}`);
  await expect(page.getByLabel('Guide name')).toHaveValue('Quarterly NPS');
  backend.down = true;
  await page.getByLabel('Guide name').fill('Only on screen');
  await expect(page.locator('app-guide-page [role=status]')).toHaveText('Not saved');
  const back = page.getByRole('link', { name: 'All guides' });
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  await back.press('Enter');
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(page.getByLabel('Guide name')).toHaveValue('Only on screen');
  await expect(page.getByRole('alert')).toContainText('This browser cannot keep your changes');
  await expect(page.getByRole('alert')).not.toContainText('are kept in this browser');
  await back.press('Enter');
  await question.getByRole('button', { name: 'Leave page' }).press('Enter');
  await expect(heading(page, 'Guides')).toBeVisible();
  await expect(toast(page)).toContainText('Your last changes were not saved.');
});

test('going back again while the page asks about leaving stays on the page, and loses nothing', async ({ page }) => {
  await page.addInitScript(() => {
    const set = Storage.prototype.setItem;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.startsWith('fnara.unsaved.')) throw new Error('full');
      set.call(this, key, value);
    };
  });
  const backend = await start(page, 'users');
  await page.getByRole('navigation').first().getByRole('link', { name: 'Guides' }).click();
  await page.getByRole('link', { name: 'Quarterly NPS' }).click();
  await expect(page.getByLabel('Guide name')).toHaveValue('Quarterly NPS');
  backend.down = true;
  await page.getByLabel('Guide name').fill('Only on screen');
  await expect(page.locator('app-guide-page [role=status]')).toHaveText('Not saved');
  const question = page.getByRole('alertdialog', { name: 'Leave without saving?' });
  const back = () => page.evaluate(() => history.back());
  await back();
  await expect(question).toBeVisible();
  // Marks the dialog of the first question. It is made anew for the next one.
  await question.locator('form').evaluate((form) => (form.dataset['first'] = 'yes'));
  await back();
  // The first question is answered with no, and the second navigation asks again.
  await expect(question.locator('form:not([data-first])')).toBeVisible();
  // It stays: nothing that is left over from the first one answers it.
  await page.waitForTimeout(300);
  await expect(question).toBeVisible();
  await page.keyboard.press('Escape');
  await expect(question).toBeHidden();
  await expect(page).toHaveURL(at(tidemark, `guides/${nps}`));
  await expect(page.getByLabel('Guide name')).toHaveValue('Only on screen');
  await page.getByRole('link', { name: 'All guides' }).press('Enter');
  await expect(question).toBeVisible();
});

test('the list does not publish or duplicate a guide with changes that only this browser has', async ({ page }) => {
  const backend = await start(page);
  await expect(names(page).first()).toBeVisible();
  const key = `fnara.unsaved.${user.id}.${welcome}`;
  for (const entry of ['Publish changes', 'Duplicate']) {
    const unsaved = { revision: backend.guides[0]!.revision, draft: { ...backend.guides[0]!.draft, content: { questions: [], thankYou: entry } }, sent: [] };
    await page.goto(at(tidemark, 'guides'));
    await page.evaluate(([at, copy]) => localStorage.setItem(at!, copy!), [key, JSON.stringify(unsaved)]);
    await page.getByRole('button', { name: 'Actions for Welcome to Tidemark' }).click();
    await page.getByRole('menuitem', { name: entry, exact: true }).click();
    await expect(page).toHaveURL(at(tidemark, `guides/${welcome}`));
    await expect(toast(page)).toContainText('This guide had changes that were not saved.');
    await expect.poll(() => (backend.guides[0]!.draft['content'] as { thankYou: string }).thankYou).toBe(entry);
    await expect(page.getByRole('dialog')).toBeHidden();
  }
  expect(backend.calls.filter((call) => /\/(publish|duplicate)$/.test(call))).toEqual([]);
});

test('a change to the draft is saved by itself, and a teammate who saved first is not overwritten', async ({ page }) => {
  const backend = await start(page, `guides/${nps}`);
  const state = page.locator('app-guide-page [role=status]');
  await expect(state).toHaveText(/^Saved/);
  // As the editor of a tab does. No tab edits the draft yet.
  const type = (thankYou: string) =>
    page.evaluate((text) => {
      const { ng } = window as unknown as { ng: { getComponent(el: Element): { editor: { change(change: (draft: object) => object): void } } } };
      ng.getComponent(document.querySelector('app-guide-page')!).editor.change((draft) => ({ ...draft, content: { questions: [], thankYou: text } }));
    }, thankYou);
  const saved = () => (backend.guides[2]!.draft['content'] as { thankYou: string }).thankYou;

  await type('Mine');
  await expect(state).toHaveText('Not saved');
  await expect.poll(saved).toBe('Mine');
  await expect(state).toHaveText(/^Saved/);

  Object.assign(backend.guides[2]!, { revision: 9, draft: { ...backend.guides[2]!.draft, content: { questions: [], thankYou: 'Theirs' } } });
  await type('Mine again');
  await expect(page.getByRole('alert')).toContainText('Kim saved this guide after you opened it.');
  expect(saved()).toBe('Theirs');
  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await expect.poll(saved).toBe('Mine again');
  await expect(state).toHaveText(/^Saved/);
});

test('publishing from History waits until the person has chosen a version', async ({ page }) => {
  const backend = await start(page, `guides/${welcome}/history`);
  const published = () => backend.calls.filter((call) => call.endsWith('/publish'));
  await expect(page.getByRole('button', { name: 'Review and publish' })).toBeVisible();
  Object.assign(backend.guides[0]!, { revision: 9, draft: { ...backend.guides[0]!.draft, content: { questions: [], thankYou: 'Theirs' } } });
  await page.evaluate(() => {
    const { ng } = window as unknown as { ng: { getComponent(el: Element): { editor: { change(change: (draft: object) => object): void } } } };
    ng.getComponent(document.querySelector('app-guide-page')!).editor.change((draft) => ({ ...draft, content: { questions: [], thankYou: 'Mine' } }));
  });
  await expect(page.getByRole('alert')).toContainText('Kim saved this guide after you opened it.');
  await page.getByRole('button', { name: 'Review and publish' }).press('Enter');
  await expect(toast(page)).toContainText('Your changes are not saved yet.');
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(published()).toEqual([]);

  await page.getByRole('button', { name: 'Keep my changes' }).click();
  await expect(page.locator('app-guide-page [role=status]')).toHaveText(/^Saved/);
  await page.getByRole('button', { name: 'Review and publish' }).click();
  await expect(page.getByRole('dialog', { name: 'Publish changes' })).toBeVisible();
});

test('Open on your site never leads to another site', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  const link = page.getByRole('link', { name: 'Open on your site' });
  for (const [value, href] of [
    ['/settings', `${tidemark.website}/settings`],
    ['/\t/evil.example', tidemark.website],
    ['//evil.example', tidemark.website],
  ] as const) {
    Object.assign(backend.guides[0]!.draft, { targeting: { ...(backend.guides[0]!.draft['targeting'] as object), pages: [{ op: 'path_is', value, join: 'and' }] } });
    await page.goto(at(tidemark, `guides/${welcome}`));
    await expect(link).toHaveAttribute('href', href);
  }
});

test('the history says who published what, and restores into the draft', async ({ page }) => {
  const backend = await start(page, `guides/${nps}/history`);
  const versions = page.locator('app-guide-history li:has(b)');
  await expect(versions).toHaveText([/Version 2.*Sam.*thank-you message/s, /Version 1.*Kim.*Published for the first time/s]);
  await page.getByRole('button', { name: 'Restore to draft: version 1' }).press('Enter');
  await expect(toast(page)).toContainText('Version 1 is now your draft');
  await expect.poll(() => (backend.guides[2]!.draft['content'] as { thankYou: string }).thankYou).toBe('The first one');
  await expect(versions.first()).toContainText('Draft');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => (backend.guides[2]!.draft['content'] as { thankYou: string }).thankYou).toBe('Thanks');
});

const thankYou = (backend: Backend) => (backend.guides[2]!.draft['content'] as { thankYou: string }).thankYou;

for (const delay of [0, 300]) {
  test(`a double click on restore keeps the Undo of the draft, with an answer after ${delay} ms`, async ({ page }) => {
    const backend = await start(page, `guides/${nps}/history`);
    await page.route('**/versions/1/restore', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, delay));
      await route.fallback();
    });
    await page.getByRole('button', { name: 'Restore to draft: version 1' }).dblclick();
    await expect(toast(page)).toContainText('Version 1 is now your draft');
    // Whatever the second click started is through by now.
    await page.waitForTimeout(1000);
    await toast(page).getByRole('button', { name: 'Undo' }).click();
    await expect.poll(() => thankYou(backend)).toBe('Thanks');
    await page.waitForTimeout(1000);
    expect(thankYou(backend)).toBe('Thanks');
  });
}

test('restore waits for the restore under way, and says when there is nothing to change', async ({ page }) => {
  await start(page, `guides/${nps}/history`);
  let answer: (() => Promise<void>) | undefined;
  await page.route('**/versions/1/restore', (route) => {
    answer = () => route.fallback();
  });
  const restore = page.getByRole('button', { name: 'Restore to draft: version 1' });
  await restore.click();
  await expect(restore).toBeDisabled();
  await expect.poll(() => !!answer).toBe(true);
  await answer!();
  await expect(toast(page)).toContainText('Version 1 is now your draft');
  // The toast goes by itself.
  await expect(toast(page).getByRole('button', { name: 'Undo' })).toBeHidden({ timeout: 15_000 });
  answer = undefined;
  await restore.click();
  await expect.poll(() => !!answer).toBe(true);
  await answer!();
  await expect(toast(page)).toContainText('Version 1 already has the content of your draft');
});

/** Holds back the answers of one method on the folders. */
const slowFolders = (page: Page, method: string, delay: number) =>
  page.route('**/folders{,/*}', async (route) => {
    if (route.request().method() === method) await new Promise((resolve) => setTimeout(resolve, delay));
    await route.fallback();
  });
const folderOption = (page: Page, name: string) => page.getByLabel('Folder', { exact: true }).getByRole('option', { name, exact: true });

for (const way of ['Done', 'Close']) {
  test(`a folder that is added just before ${way} is in the list, without an error`, async ({ page }) => {
    await start(page);
    await slowFolders(page, 'POST', 500);
    await page.getByRole('button', { name: 'Folders' }).click();
    const added = page.waitForResponse((response) => response.request().method() === 'POST' && response.url().endsWith('/folders'));
    await page.getByRole('button', { name: 'Add folder' }).click();
    await page.getByRole('button', { name: way, exact: true }).click();
    await added;
    await expect(folderOption(page, 'New folder')).toBeAttached();
    await expect(page.getByRole('dialog')).toBeHidden();
    await expect(page.getByText('Something went wrong')).toHaveCount(0);
  });
}

test('Done waits for a folder that is being deleted', async ({ page }) => {
  await start(page);
  await slowFolders(page, 'DELETE', 500);
  await page.getByRole('button', { name: 'Folders' }).click();
  await page.getByRole('button', { name: 'Delete folder First week' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete folder' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  await expect(folderOption(page, 'First week')).toHaveCount(0);
});

test('the folders can be opened again while a rename is still under way', async ({ page }) => {
  await start(page);
  await slowFolders(page, 'PATCH', 3000);
  const open = page.getByRole('button', { name: 'Folders' });
  await open.click();
  await page.getByRole('textbox', { name: 'Folder name: First week' }).fill('Second week');
  await page.getByRole('button', { name: 'Close', exact: true }).click();
  await open.click();
  await expect(page.getByRole('dialog', { name: 'Folders' })).toBeVisible({ timeout: 1000 });
  await expect(folderOption(page, 'Second week')).toBeAttached();
});

test('a guide that was deleted says so', async ({ page }) => {
  await start(page, 'guides/00000000-0000-0000-0000-0000000000ff');
  await expect(page.getByRole('heading', { name: 'This guide is gone' })).toBeVisible();
});

const choose = async (page: Page, name: string, entry: string) => {
  await page.getByRole('button', { name: `Actions for ${name}` }).click();
  await page.getByRole('menuitem', { name: entry, exact: true }).click();
};

test('deleting the folder the list shows leads back to all folders', async ({ page }) => {
  await start(page);
  const select = page.getByLabel('Folder', { exact: true });
  await select.selectOption({ label: 'First week' });
  await expect(names(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Folders' }).click();
  await page.getByRole('button', { name: 'Delete folder First week' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete folder' }).click();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page).toHaveURL(at(tidemark, 'guides'));
  await expect(select).toHaveValue('');
  await expect(names(page)).toHaveCount(6);
});

test('Enter in a folder name renames it once', async ({ page }) => {
  const backend = await start(page);
  await page.getByRole('button', { name: 'Folders' }).click();
  const name = page.getByRole('textbox', { name: 'Folder name: First week' });
  await name.fill('Second week');
  await name.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Folder name: Second week' })).toBeVisible();
  await page.getByRole('button', { name: 'Done' }).click();
  await expect(page.getByRole('dialog')).toBeHidden();
  expect(backend.calls.filter((call) => call.startsWith('PATCH'))).toHaveLength(1);
});

for (const way of ['Done', 'Close']) {
  test(`a folder name that is followed by ${way} at once shows in the list`, async ({ page }) => {
    await start(page);
    await page.route('**/folders/*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 500));
      await route.fallback();
    });
    await page.getByRole('button', { name: 'Folders' }).click();
    await page.getByRole('textbox', { name: 'Folder name: First week' }).fill('Second week');
    await page.getByRole('button', { name: way, exact: true }).click();
    await expect(page.getByLabel('Folder', { exact: true }).getByRole('option', { name: 'Second week' })).toBeAttached();
  });

  test(`a folder name that is refused after ${way} is not lost in silence`, async ({ page }) => {
    await start(page);
    await page.route('**/folders/*', async (route) => {
      await new Promise((resolve) => setTimeout(resolve, 300));
      await route.fulfill({ status: 409, json: { code: 'conflict', message: 'That name is taken.', fields: [], requestId: 'r' } });
    });
    await page.getByRole('button', { name: 'Folders' }).click();
    await page.getByRole('textbox', { name: 'Folder name: First week' }).fill('Second week');
    await page.getByRole('button', { name: way, exact: true }).click();
    if (way === 'Done') {
      await expect(page.getByRole('dialog').getByRole('alert')).toHaveText('That name is taken.');
      // And the person is not held there.
      await page.getByRole('button', { name: 'Done' }).click();
      await expect(page.getByRole('dialog')).toBeHidden();
    } else {
      await expect(toast(page)).toContainText('That name is taken.');
    }
  });
}

test('an archive that cannot resume on Undo still shows the guide out of the archive', async ({ page }) => {
  await start(page);
  await page.route('**/resume', (route) => route.fulfill({ status: 409, json: { code: 'conflict', message: 'It cannot resume.', fields: [], requestId: 'r' } }));
  await choose(page, 'Get started', 'Archive');
  await expect(tab(page, 'Archived')).toHaveText('Archived 2');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(toast(page)).toContainText('It cannot resume.');
  await expect(page.getByRole('row').filter({ hasText: 'Get started' })).toContainText('Paused');
});

test('Undo of an archive also reaches the list that was opened after it', async ({ page }) => {
  await start(page, `guides/${welcome}`);
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Archive' }).click();
  await expect(toast(page)).toContainText('Guide archived');
  await page.getByRole('link', { name: 'All guides' }).click();
  await expect(tab(page, 'Archived')).toHaveText('Archived 2');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect(tab(page, 'Archived')).toHaveText('Archived 1');
  await expect(names(page).first()).toHaveText('Welcome to Tidemark');
});

test('deleting a guide with unsaved changes forgets them', async ({ page }) => {
  await start(page, `guides/${nps}`);
  await page.route('**/guides/*a3', (route) => (route.request().method() === 'PATCH' ? route.abort() : route.fallback()));
  await page.getByLabel('Guide name').fill('Never saved');
  await expect(page.locator('app-guide-page [role=status]')).toHaveText('Not saved');
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete guide' }).click();
  await expect(heading(page, 'Guides')).toBeVisible();
  await page.waitForTimeout(500);
  await expect(toast(page)).toContainText('Guide deleted');
  expect(await page.evaluate(() => Object.keys(localStorage).filter((key) => key.startsWith('fnara.unsaved.')))).toEqual([]);
});

test('deleting from the list forgets the unsaved changes of the guide', async ({ page }) => {
  await start(page);
  await expect(names(page).first()).toBeVisible();
  const key = `fnara.unsaved.${user.id}.${welcome}`;
  await page.evaluate((at) => localStorage.setItem(at, '{"revision":1}'), key);
  await choose(page, 'Welcome to Tidemark', 'Delete');
  await page.getByRole('alertdialog').getByRole('button', { name: 'Delete guide' }).click();
  await expect(toast(page)).toContainText('Guide deleted');
  expect(await page.evaluate((at) => localStorage.getItem(at), key)).toBeNull();
});

test('typing in the search does not ask for the waiting changes at every letter', async ({ page }) => {
  const backend = await start(page);
  await expect(names(page).first()).toBeVisible();
  const asked = () => backend.calls.filter((call) => call.endsWith(`${tidemark.id}/changes`)).length;
  const before = asked();
  await page.getByLabel('Search guides').pressSequentially('welcome');
  await expect(page).toHaveURL(/search=welcome/);
  await page.waitForTimeout(500);
  expect(asked()).toBe(before);
});

test('a guide with an old draft without targeting still opens', async ({ page }) => {
  const backend = await new Backend().signIn(page);
  backend.guides = guides();
  delete backend.guides[0]!.draft['targeting'];
  await page.goto(at(tidemark, `guides/${welcome}`));
  await expect(page.getByLabel('Guide name')).toHaveValue('Welcome to Tidemark');
  await expect(page.getByRole('link', { name: 'Open on your site' })).toHaveAttribute('href', tidemark.website);
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`the guides screens fit and have no accessibility problems at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await start(page);
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      // Toasts lie outside the landmarks.
      const { violations } = await new AxeBuilder({ page }).disableRules(['region']).analyze();
      expect(violations.map(({ id, nodes }) => [id, ...nodes.map((node) => node.html)])).toEqual([]);
    };
    await expect(names(page).first()).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'New guide' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await check();
    await page.keyboard.press('Escape');
    await page.getByRole('button', { name: 'Folders' }).click();
    await expect(page.getByRole('dialog').getByRole('textbox')).toBeVisible();
    await check();
    await page.keyboard.press('Escape');
    await page.goto(at(tidemark, `guides/${welcome}`));
    await expect(page.getByLabel('Guide name')).toBeVisible();
    await check();
    await page.goto(at(tidemark, `guides/${welcome}/history`));
    await expect(page.getByText('Version 1')).toBeVisible();
    await check();
  });
}
