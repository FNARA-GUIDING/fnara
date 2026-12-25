import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { Backend, at, guides, tidemark } from './backend';

const DAY = 24 * 3_600_000;
const LABELS = [
  { id: '00000000-0000-0000-0000-0000000000b1', text: 'New', color: '#16a34a' },
  { id: '00000000-0000-0000-0000-0000000000b2', text: 'Fixed', color: '#fef08a' },
];
const BOAT = '00000000-0000-0000-0000-0000000000c1';
const id = (number: number) => `00000000-0000-0000-0000-0000000000e${number}`;
const ago = (days: number) => new Date(Date.now() - days * DAY).toISOString();

interface Draft {
  title: string;
  summary: string;
  blocks: unknown[];
  cover: { assetId: string; alt: string } | null;
  labelIds: string[];
  publishAt: string | null;
}
const update = (number: number, draft: Partial<Draft>, more: Record<string, unknown> = {}) => ({
  id: id(number),
  stage: 'draft',
  hasUnpublishedChanges: false,
  createdAt: ago(9),
  savedAt: ago(1),
  savedBy: 'Lina Haddad',
  reactions: { love: 0, neutral: 0, sad: 0 },
  revision: 1,
  draft: { title: '', summary: '', blocks: [], cover: null, labelIds: [], publishAt: null, ...draft } as Draft,
  ...more,
});

/** Adds the updates and their labels. */
class UpdatesBackend extends Backend {
  updates = [
    update(1, { title: 'Faster search', publishAt: '2099-06-01T08:00:00.000Z', labelIds: [LABELS[0]!.id] }, { stage: 'published' }),
    update(2, { title: 'Dark mode', summary: 'Work late without tired eyes.', publishAt: ago(3), labelIds: [LABELS[0]!.id, LABELS[1]!.id] }, { stage: 'published', hasUnpublishedChanges: true, reactions: { love: 1204, neutral: 3, sad: 0 } }),
    update(3, { title: 'Calendar sync', blocks: [{ type: 'text', id: 't', text: 'It syncs.' }] }),
    update(4, { title: 'Old news', publishAt: ago(400) }, { stage: 'archived' }),
  ];
  labels = structuredClone(LABELS);
  page = { slug: null as string | null, title: "What's new", enabled: false };
  problems: { path: string; message: string }[] = [];
  readonly published: string[][] = [];

  override async answer(page: Page): Promise<this> {
    await super.answer(page);
    await page.route(/\/v1\/projects\/[^/]+\/(updates-page|updates|update-labels|publish|assets)(\/|$)/, (route) => this.updating(route));
    await page.route('https://files.example/**', (route) =>
      route.fulfill({ contentType: 'image/svg+xml', body: '<svg xmlns="http://www.w3.org/2000/svg" width="300" height="100"><rect width="300" height="100" fill="#246"/></svg>' }),
    );
    return this;
  }

  private summary = (one: ReturnType<typeof update>) => {
    const { title, summary, labelIds, publishAt } = one.draft;
    return { ...one, draft: undefined, revision: undefined, title, summary, labelIds, publishAt };
  };
  private full = (one: ReturnType<typeof update>) => ({ ...this.summary(one), draft: one.draft, revision: one.revision });

  private updating(route: Route): Promise<void> {
    if (this.down) return route.abort();
    const request = route.request();
    const method = request.method();
    const [, part, itemId, action] = /\/(updates-page|updates|update-labels|publish|assets)(?:\/([^/]+))?(?:\/(.+))?$/.exec(new URL(request.url()).pathname) ?? [];
    this.calls.push(`${method} /${[part, itemId, action].filter(Boolean).join('/')}`);
    const body = request.postData() ? request.postDataJSON() : undefined;
    const fail = (status: number, code: string, message: string) => route.fulfill({ status, json: { code, message, fields: [], requestId: 'r' } });

    if (part === 'updates-page') {
      if (body?.slug === 'taken') return fail(409, 'conflict', 'This address is taken. Choose another one.');
      if (method === 'PUT') this.page = body;
      return route.fulfill({ json: this.page });
    }
    if (part === 'assets') return route.fulfill({ json: { id: itemId, url: 'https://files.example/boat.svg', type: 'image/svg+xml', size: 90, width: 300, height: 100, variants: [] } });
    if (part === 'publish') {
      const items = this.problems.length ? [{ itemId: body.itemIds[0], kind: 'update', name: 'x', problems: this.problems }] : [];
      if (itemId !== 'check' && !items.length) {
        this.published.push(body.itemIds);
        for (const one of this.updates.filter((entry) => body.itemIds.includes(entry.id))) Object.assign(one, { stage: 'published', hasUnpublishedChanges: false });
      }
      return route.fulfill({ json: { items, release: null } });
    }
    if (part === 'update-labels') {
      if (method === 'GET') return route.fulfill({ json: this.labels });
      const taken = this.labels.some((label) => label.id !== itemId && label.text === body?.text);
      if (taken) return fail(409, 'conflict', 'There is already a label with this name. Choose another one.');
      if (method === 'POST') this.labels.push({ id: '00000000-0000-0000-0000-0000000000b9', ...body });
      if (method === 'PATCH') this.labels = this.labels.map((label) => (label.id === itemId ? { ...label, ...body } : label));
      if (method === 'DELETE') {
        this.labels = this.labels.filter((label) => label.id !== itemId);
        for (const { draft } of this.updates) draft.labelIds = draft.labelIds.filter((label) => label !== itemId);
        return route.fulfill({ status: 204 });
      }
      return route.fulfill({ json: this.labels.find((label) => label.id === itemId) ?? this.labels.at(-1) });
    }
    if (!itemId && method === 'GET') return route.fulfill({ json: this.updates.map(this.summary) });
    if (!itemId) {
      this.updates.unshift(update(9, { title: body.title }));
      return route.fulfill({ status: 201, json: this.full(this.updates[0]!) });
    }
    const found = this.updates.find((entry) => entry.id === itemId);
    if (!found) return fail(404, 'not_found', 'This update does not exist.');
    if (action === 'translations') {
      return route.fulfill({ json: { main: { code: 'en', direction: 'ltr' }, languages: this.languages.map((language) => ({ ...language, lines: this.translations[language.code] ?? {} })) } });
    }
    if (action?.startsWith('translations/')) {
      const code = action.slice('translations/'.length);
      this.translations[code] = { ...this.translations[code], ...body.lines };
      Object.assign(found, { hasUnpublishedChanges: found.stage !== 'draft', savedAt: new Date().toISOString() });
    }
    if (action === 'changes') return route.fulfill({ json: { changes: ['Changed the title'] } });
    if (action === 'draft') {
      if (body.revision !== found.revision) return fail(409, 'conflict', 'Kim saved this update after you opened it. Reload to get the latest version.');
      if (body.draft.labelIds.some((label: string) => !this.labels.some((one) => one.id === label))) return fail(400, 'invalid_input', 'One of these labels does not exist.');
      Object.assign(found, { draft: body.draft, revision: found.revision + 1, hasUnpublishedChanges: found.stage !== 'draft', savedAt: new Date().toISOString() });
    }
    const stages: Record<string, string> = { unpublish: 'draft', archive: 'archived', unarchive: 'paused', resume: 'published' };
    if (action && stages[action]) found.stage = stages[action];
    if (method === 'DELETE') {
      this.updates = this.updates.filter((entry) => entry !== found);
      return route.fulfill({ status: 204 });
    }
    return route.fulfill({ json: this.full(found) });
  }
}

async function start(page: Page, path = 'updates', change: (backend: UpdatesBackend) => void = () => undefined): Promise<UpdatesBackend> {
  const backend = new UpdatesBackend();
  backend.guides = guides();
  change(backend);
  await backend.signIn(page);
  await page.goto(at(tidemark, path));
  return backend;
}
const names = (page: Page) => page.locator('tbody tr td:first-child a');
const row = (page: Page, name: string) => page.getByRole('row').filter({ hasText: name });
const tab = (page: Page, name: string) => page.getByRole('group', { name: 'Status' }).getByRole('button', { name: new RegExp(`^${name} \\d+$`) });
const toast = (page: Page) => page.locator('app-toast');
const heading = (page: Page, name: string) => page.getByRole('heading', { level: 1, name });
const saved = (page: Page) => expect(page.getByRole('status').filter({ hasText: /^Saved/ })).toBeVisible();
const draftOf = (backend: UpdatesBackend, number: number) => backend.updates.find((entry) => entry.id === id(number))!.draft;

test.use({ timezoneId: 'Africa/Tunis' });

test('the list shows status, date with time zone, labels and reactions', async ({ page }) => {
  await start(page);
  await expect(names(page)).toHaveText(['Faster search', 'Dark mode', 'Calendar sync']);
  await expect(row(page, 'Faster search')).toContainText(/New.*Scheduled.*Jun 1, 2099, 9:00\sAM \(Africa\/Tunis, GMT\+01:00\).*None/s);
  await expect(row(page, 'Dark mode')).toContainText(/Work late.*New.*Fixed.*Live.*Unpublished changes.*1,204 love it.*3 find it okay.*0 do not like it/s);
  await expect(row(page, 'Calendar sync')).toContainText(/Draft.*No date yet/s);
  for (const [name, count] of [['All', 3], ['Live', 1], ['Scheduled', 1], ['Drafts', 1], ['Archived', 1]] as const) await expect(tab(page, name)).toHaveText(`${name} ${count}`);
});

test('search, label and status filter the list, also after a reload', async ({ page }) => {
  await start(page);
  await page.getByLabel('Label', { exact: true }).selectOption({ label: 'Fixed' });
  await expect(names(page)).toHaveText(['Dark mode']);
  await page.getByLabel('Search updates').fill('TIRED');
  await tab(page, 'Live').click();
  await page.reload();
  await expect(names(page)).toHaveText(['Dark mode']);
  await expect(page.getByLabel('Label', { exact: true })).toHaveValue(LABELS[1]!.id);
  await page.getByLabel('Search updates').fill('nothing like it');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(names(page)).toHaveText(['Dark mode']);
  await tab(page, 'All').click();
  await expect(names(page)).toHaveCount(3);
});

test('a new update is written, saved by itself and published', async ({ page }) => {
  const backend = await start(page);
  await page.getByRole('button', { name: 'New update' }).click();
  await expect(page.getByRole('button', { name: 'Create update' })).toBeDisabled();
  await page.getByLabel('Title').fill('Maps');
  await page.keyboard.press('Enter');
  await expect(heading(page, 'Maps')).toBeVisible();
  await page.getByLabel('Title').fill('Maps are here');
  await expect(heading(page, 'Maps are here')).toBeVisible();
  await page.getByLabel('Summary').fill('See it on a map.');
  await page.getByRole('checkbox', { name: 'Fixed' }).check();
  await page.getByRole('button', { name: 'Add block' }).click();
  await page.getByRole('menuitem', { name: 'Text' }).click();
  await expect(page.locator('app-block-editor textarea')).toBeFocused();
  await page.keyboard.type('Open the map.');
  await saved(page);
  await expect.poll(() => draftOf(backend, 9)).toMatchObject({ title: 'Maps are here', summary: 'See it on a map.', labelIds: [LABELS[1]!.id], blocks: [{ type: 'text', text: 'Open the map.' }], publishAt: null });

  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish update' });
  await expect(dialog).toContainText('Changed the title');
  await dialog.getByRole('button', { name: 'Publish update' }).click();
  await expect(toast(page)).toContainText('Update published. People see it within a minute.');
  await expect(page.getByRole('button', { name: 'Published' })).toBeDisabled();
  expect(backend.published).toEqual([[id(9)]]);
});

test('a date in the future says the time zone, and publishing says when people see it', async ({ page }) => {
  const backend = await start(page, `updates/${id(3)}`);
  const date = page.getByLabel('When people see it');
  await expect(date).toHaveAccessibleDescription(/Empty: the moment you publish it\. Your time zone: Africa\/Tunis/);
  await date.fill('2099-02-03T10:00');
  await date.blur();
  await expect(date).toHaveAccessibleDescription(/shows up by itself at this time\. Your time zone: Africa\/Tunis, GMT\+01:00/);
  await expect.poll(() => draftOf(backend, 3).publishAt).toBe('2099-02-03T09:00:00.000Z');
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('button', { name: 'Publish update' }).click();
  await expect(toast(page)).toContainText(/People see it on Feb 3, 2099, 10:00\sAM \(Africa\/Tunis, GMT\+01:00\)\./);
  await expect(page.getByText('Scheduled')).toBeVisible();
  await date.fill('');
  await date.blur();
  await expect.poll(() => draftOf(backend, 3).publishAt).toBe(null);
});

test('an update is translated next to its text, and what is typed is kept between the tabs', async ({ page }) => {
  const backend = await start(page, `updates/${id(2)}`, (backend) => {
    backend.languages = [{ code: 'ar', direction: 'rtl' }];
    backend.updates[1]!.hasUnpublishedChanges = false;
  });
  const go = (name: string) => page.getByRole('navigation', { name: 'Update sections' }).getByRole('link', { name }).click();
  await expect(page.getByRole('button', { name: 'Published' })).toBeDisabled();
  await page.getByLabel('Title', { exact: true }).fill('Night mode');
  await go('Languages');
  await expect(page.getByLabel('When people see it')).toHaveCount(0);
  const title = page.getByRole('textbox', { name: 'Title and summary, Title, Arabic' });
  await expect(title).toHaveAttribute('dir', 'rtl');
  await expect(title).toHaveAccessibleDescription('Night mode');
  await title.fill('الوضع الليلي');
  await go('Content');
  await expect(page.getByLabel('Title', { exact: true })).toHaveValue('Night mode');
  await expect.poll(() => backend.translations['ar']).toEqual({ [`updates.${id(2)}.title`]: { text: 'الوضع الليلي', source: 'Night mode' } });
  expect(draftOf(backend, 2).title).toBe('Night mode');
  await expect(page.getByRole('button', { name: 'Publish changes' })).toBeVisible();

  await page.goto(at(tidemark, `updates/${id(2)}/languages`));
  await expect(title).toHaveValue('الوضع الليلي');
  await expect(page.getByRole('link', { name: 'Languages', exact: true })).toHaveAttribute('aria-current', 'page');
  await expect(page.getByText('go live when you publish the update.')).toBeVisible();
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);

  // Only in this page until the server has it, so leaving asks.
  backend.down = true;
  await title.fill('ليل');
  await expect(page.getByText('Your translations are not saved, so keep this page open.')).toBeVisible();
  await page.getByRole('link', { name: 'All updates' }).click();
  await expect(page.getByRole('heading', { name: 'Leave without saving?' })).toBeVisible();
  await page.getByRole('button', { name: 'Cancel' }).click();
  backend.down = false;
  await page.getByRole('button', { name: 'Save again' }).click();
  await expect.poll(() => backend.translations['ar']![`updates.${id(2)}.title`]!.text).toBe('ليل');
});

test('what stands in the way of publishing is said, and links back', async ({ page }) => {
  await start(page, 'updates', (backend) => (backend.problems = [{ path: 'title', message: 'Write a title.' }]));
  await page.getByRole('button', { name: 'Actions for Calendar sync' }).click();
  await page.getByRole('menuitem', { name: 'Publish' }).click();
  const dialog = page.getByRole('dialog', { name: 'Publish update' });
  await expect(dialog).toContainText('Write a title.');
  await expect(dialog.getByRole('button', { name: 'Publish update' })).toBeDisabled();
  await dialog.getByRole('link', { name: 'Fix it' }).click();
  await expect(page).toHaveURL(at(tidemark, `updates/${id(3)}`));
});

test('the cover is shown, described, removed and brought back', async ({ page }) => {
  const backend = await start(page, `updates/${id(3)}`, (it) => (it.updates[2]!.draft.cover = { assetId: BOAT, alt: 'A boat' }));
  await expect(page.getByRole('img', { name: 'A boat' })).toHaveJSProperty('naturalWidth', 300);
  await page.getByLabel('Description').fill('A red boat');
  await expect.poll(() => draftOf(backend, 3).cover).toEqual({ assetId: BOAT, alt: 'A red boat' });
  await page.getByRole('button', { name: 'Remove cover picture' }).click();
  await expect(page.getByRole('button', { name: 'Choose a picture' })).toBeVisible();
  await expect.poll(() => draftOf(backend, 3).cover).toBe(null);
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => draftOf(backend, 3).cover).toEqual({ assetId: BOAT, alt: 'A red boat' });
  // Typing does not ask for the picture again.
  expect(backend.calls.filter((call) => call.includes('assets'))).toHaveLength(2);
});

test('labels are added, renamed and deleted, and a deleted one leaves the update', async ({ page }) => {
  const backend = await start(page, `updates/${id(2)}`);
  await expect(page.getByRole('checkbox', { name: 'Fixed' })).toBeChecked();
  await page.getByRole('button', { name: 'Edit labels' }).click();
  const dialog = page.getByRole('dialog', { name: 'Labels' });
  await dialog.getByRole('button', { name: 'Add label' }).click();
  await expect(dialog.getByLabel('Label name: New label')).toBeFocused();
  await page.keyboard.type('New');
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog.getByRole('alert')).toContainText('There is already a label with this name.');
  await dialog.getByLabel('Label name: New label').fill('Beta');
  await dialog.getByLabel('Color: New label').fill('#112233');
  await dialog.getByRole('button', { name: 'Delete label Fixed' }).click();
  await page.getByRole('button', { name: 'Delete label', exact: true }).click();
  await expect(dialog.getByLabel('Label name: Fixed')).toHaveCount(0);
  await dialog.getByRole('button', { name: 'Done' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('checkbox', { name: 'Beta' })).not.toBeChecked();
  await expect(page.getByRole('checkbox', { name: 'Fixed' })).toHaveCount(0);
  expect(backend.labels.map(({ text, color }) => [text, color])).toEqual([['New', '#16a34a'], ['Beta', '#112233']]);
  await page.getByLabel('Title').fill('Dark mode for all');
  await expect.poll(() => draftOf(backend, 2)).toMatchObject({ title: 'Dark mode for all', labelIds: [LABELS[0]!.id] });
});

test('unpublish, archive, restore and delete', async ({ page }) => {
  const backend = await start(page);
  const act = async (name: string, action: string) => {
    await page.getByRole('button', { name: `Actions for ${name}` }).click();
    await page.getByRole('menuitem', { name: action }).click();
  };
  await act('Dark mode', 'Unpublish');
  await page.getByRole('button', { name: 'Unpublish update' }).click();
  await expect(toast(page)).toContainText('It is a draft again.');
  await expect(row(page, 'Dark mode')).toContainText('Draft');
  await act('Dark mode', 'Archive');
  await expect(names(page)).toHaveText(['Faster search', 'Calendar sync']);
  await tab(page, 'Archived').click();
  await act('Old news', 'Restore');
  await expect(names(page)).toHaveText(['Dark mode']);
  await names(page).first().click();
  await page.getByRole('button', { name: 'More actions' }).click();
  await page.getByRole('menuitem', { name: 'Delete' }).click();
  await page.getByRole('button', { name: 'Delete update' }).click();
  await expect(page).toHaveURL(at(tidemark, 'updates'));
  expect(backend.updates.map(({ draft }) => draft.title)).toEqual(['Faster search', 'Calendar sync', 'Old news']);
});

test('a teammate who saved first is not overwritten, and nothing typed is lost without a network', async ({ page }) => {
  const backend = await start(page, `updates/${id(3)}`);
  await expect(page.getByLabel('Title')).toHaveValue('Calendar sync');
  Object.assign(backend.updates[2]!, { revision: 5, savedBy: 'Kim', draft: { ...draftOf(backend, 3), title: 'Kim was here' } });
  await page.getByLabel('Title').fill('Mine');
  await expect(page.getByRole('alert')).toContainText('Kim saved this update after you opened it.');
  await page.getByRole('button', { name: 'Load their version' }).click();
  await expect(page.getByLabel('Title')).toHaveValue('Kim was here');
  await toast(page).getByRole('button', { name: 'Undo' }).click();
  await expect.poll(() => draftOf(backend, 3).title).toBe('Mine');

  await saved(page);
  backend.down = true;
  await page.getByLabel('Title').fill('Written offline');
  await expect(page.getByText('Your changes are kept in this browser.')).toBeVisible();
  backend.down = false;
  await page.reload();
  await expect(page.getByLabel('Title')).toHaveValue('Written offline');
  await expect.poll(() => draftOf(backend, 3).title).toBe('Written offline');
});

test('the public page gets an address and a title, is turned on, and off again', async ({ page }) => {
  const backend = await start(page);
  const dialog = page.getByRole('dialog', { name: 'Public page' });
  const open = () => page.getByRole('button', { name: 'Public page' }).click();
  await open();
  const address = dialog.getByLabel('Address', { exact: true });
  await expect(address).toHaveValue('tidemark');
  await expect(address).toHaveAccessibleDescription(/^http:\/\/localhost:\d+\/updates\/tidemark$/);
  await dialog.getByRole('checkbox', { name: 'Show the public page' }).check();
  await address.fill('Not Good');
  await expect(address).toHaveAccessibleDescription('Use 3 to 64 lowercase letters, digits and single dashes.');
  await expect(dialog.getByRole('button', { name: 'Save' })).toBeDisabled();
  await address.fill('taken');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('This address is taken.');
  await address.fill('tidemark-news');
  await dialog.getByLabel('Title').fill('News from Tidemark');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page)).toContainText('The public page shows it within a minute.');
  expect(backend.page).toEqual({ slug: 'tidemark-news', title: 'News from Tidemark', enabled: true });

  await open();
  await expect(dialog.getByRole('link', { name: 'Open the public page' })).toHaveAttribute('href', /\/updates\/tidemark-news$/);
  await expect(dialog.getByLabel('Feed address', { exact: true })).toHaveValue('http://localhost:3000/v1/updates-pages/tidemark-news/feed.xml');
  expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  await address.fill('other');
  await expect(dialog).toContainText('Links to the old address stop working');
  await address.fill('tidemark-news');
  await dialog.getByRole('checkbox', { name: 'Show the public page' }).uncheck();
  await expect(dialog).toContainText('The page and its feed are gone within a minute.');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(toast(page)).toContainText('The public page is off.');
  expect(backend.page.enabled).toBe(false);
});

test('an update that is gone says so', async ({ page }) => {
  await start(page, `updates/${id(8)}`);
  await page.getByRole('link', { name: 'All updates' }).click();
  await expect(heading(page, 'Product updates')).toBeVisible();
});

for (const viewport of [{ width: 390, height: 844 }, { width: 1280, height: 900 }]) {
  test(`the pages fit and have no accessibility problems at ${viewport.width} px`, async ({ page }) => {
    await page.setViewportSize(viewport);
    const check = async () => {
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);
      const { violations } = await new AxeBuilder({ page }).analyze();
      expect(violations.map(({ id: rule, nodes }) => [rule, ...nodes.map((node) => node.html)])).toEqual([]);
    };
    await start(page, 'updates', (it) => (it.updates[1]!.draft.cover = { assetId: BOAT, alt: 'A boat' }));
    await expect(names(page)).toHaveCount(3);
    await check();
    await page.getByRole('button', { name: 'Edit labels' }).click();
    await expect(page.getByLabel('Label name: New')).toBeVisible();
    await check();
    await page.getByRole('button', { name: 'Done' }).click();
    await names(page).nth(1).click();
    await expect(page.getByRole('img', { name: 'A boat' })).toBeVisible();
    await expect(page.getByRole('checkbox', { name: 'New' })).toBeVisible();
    await check();
  });
}
