import AxeBuilder from '@axe-core/playwright';
import { expect, test, type Page, type Route } from '@playwright/test';
import { Backend, at, guide, staging, tidemark, user } from './backend';

const id = (n: number) => `00000000-0000-0000-0000-0000000000a${n}`;
const HOUR = 3_600_000;
const before = (hours: number) => new Date(Date.now() - hours * HOUR).toISOString();

const content = (n: number, title: string, more: Record<string, unknown> = {}) => ({
  id: id(n),
  title,
  stage: 'published',
  hasUnpublishedChanges: true,
  savedAt: before(3),
  savedBy: 'Kim' as string | null,
  revision: 4,
  ...more,
});

const release = (number: number, state: string, more: Record<string, unknown> = {}) => ({
  number,
  state,
  isLive: false,
  requestedAt: before(10 - number),
  requestedBy: 'Sam',
  finishedAt: null,
  error: null,
  ...more,
});

type Problems = Record<string, { path: string; message: string }>;

/** Adds articles, updates, releases and publishing that can find problems. */
class PublishBackend extends Backend {
  articles = [content(3, 'Set up your calendar')];
  updates = [content(4, 'Autumn release', { stage: 'draft', hasUnpublishedChanges: false, savedBy: null })];
  releases = [release(2, 'ready', { isLive: true }), release(1, 'ready')];
  /** By item. */
  problems: Problems = {};
  /** `publish` waits for this. */
  held: Promise<void> | undefined;
  /** The item of a discard waits for this. */
  slow: Promise<void> | undefined;
  /** The list of guides waits for this, after it was made. */
  listed: Promise<void> | undefined;
  /** A publish or discard is done, and its answer never comes. */
  silent = false;
  /** So many questions about the releases are never answered. */
  hangs = 0;
  /** The answer to a discard when the change is published by now. */
  refused = '';
  /** The lists and the releases cannot be reached. */
  broken = false;
  /** Only the releases cannot be reached. */
  unlisted = false;
  /** Asking for a release again is refused. */
  refuses = false;
  /** The check before publishing does not work. */
  unchecked = false;
  readonly published: string[][] = [];
  readonly discarded: [string, unknown][] = [];

  override async signIn(page: Page): Promise<this> {
    await super.signIn(page);
    this.guides = [
      guide(1, 'Welcome to Tidemark', 'tour', { hasUnpublishedChanges: true }),
      guide(2, 'Get started', 'checklist'),
      guide(5, 'Calendar tips', 'hotspot', { stage: 'draft' }),
      guide(6, 'Paused survey', 'survey', { stage: 'paused', hasUnpublishedChanges: true }),
    ];
    this.count();
    await page.route(/\/v1\/projects\/[^/]+\/(articles|updates|releases|publish|guides)(\/|$)/, (route) => this.publishing(route));
    return this;
  }

  private items() {
    return [...this.guides, ...this.articles, ...this.updates];
  }

  /** The number in the top bar. */
  count(): void {
    this.waiting = this.items().filter((item) => item.stage === 'published' && item.hasUnpublishedChanges).length;
  }

  private async publishing(route: Route): Promise<void> {
    const request = route.request();
    const path = new URL(request.url()).pathname.replace(/^\/v1\/projects\/[^/]+\//, '').split('/');
    const [part, first, action] = path;
    const method = request.method();
    if (this.broken) return route.abort();
    if (this.down || (part === 'guides' && action !== 'discard' && !(method === 'GET' && !action))) return route.fallback();
    this.calls.push(`${method} ${path.join('/')}`);

    if (part === 'releases') {
      if (this.unlisted) return route.abort();
      if (method === 'POST') {
        if (this.refuses) return route.fulfill({ status: 503, json: { code: 'unavailable', message: 'Not now.', fields: [] } });
        this.releases = [release(this.releases[0]!.number + 1, 'queued', { requestedBy: 'Lina Haddad' }), ...this.releases];
        return route.fulfill({ status: 201, json: this.releases[0] });
      }
      if (this.hangs && this.hangs--) return;
      return route.fulfill({ json: { pointerUrl: 'https://files.example/pointer.json', releases: this.releases } });
    }
    if (part === 'publish') {
      const ids: string[] = request.postDataJSON().itemIds;
      const found = this.items().filter((item) => ids.includes(item.id) && this.problems[item.id]);
      const items = found.map((item) => ({ itemId: item.id, name: 'name' in item ? item.name : item.title, problems: [this.problems[item.id]] }));
      if (first === 'check' && this.unchecked) return route.fulfill({ status: 503, json: { code: 'unavailable', message: 'Not now.', fields: [] } });
      if (first === 'check' || items.length) return route.fulfill({ json: { items, release: null } });
      this.published.push(ids);
      await this.held;
      for (const item of this.items()) if (ids.includes(item.id)) Object.assign(item, { stage: 'published', hasUnpublishedChanges: false });
      this.releases = [release(3, 'queued'), ...this.releases];
      this.count();
      if (this.silent) return;
      return route.fulfill({ json: { items: [], release: this.releases[0] } });
    }
    const list = part === 'articles' ? this.articles : part === 'updates' ? this.updates : this.guides;
    if (!first) {
      const json = structuredClone(list);
      if (part === 'guides') await this.listed;
      return route.fulfill({ json });
    }
    const item = list.find((entry) => entry.id === first);
    if (!item) return route.fulfill({ status: 404, json: { code: 'not_found', message: 'This does not exist.', fields: [] } });
    if (action === 'changes') return route.fulfill({ json: { changes: ['Changed the title'] } });
    if (action === 'discard') {
      this.discarded.push([path.join('/'), request.postDataJSON()]);
      Object.assign(item, { hasUnpublishedChanges: false });
      this.count();
      if (this.refused) return route.fulfill({ status: 409, json: { code: 'conflict', message: this.refused, fields: [] } });
      if (this.silent) return;
    } else {
      await this.slow;
    }
    return route.fulfill({ json: item });
  }
}

const open = async (page: Page, change?: (backend: PublishBackend) => void, workspace = tidemark) => {
  const backend = new PublishBackend();
  backend.workspaces = [tidemark, staging];
  await backend.signIn(page);
  change?.(backend);
  backend.count();
  await page.goto(at(workspace, 'publish'));
  return backend;
};
const main = (page: Page) => page.getByRole('main');
const box = (page: Page, name: string) => main(page).getByRole('checkbox', { name, exact: true });
const row = (page: Page, name: string) => main(page).getByRole('listitem').filter({ has: page.getByRole('checkbox', { name, exact: true }) });
const publish = (page: Page) => main(page).getByRole('button', { name: /^(Publishing…|Publish( \d+ items?)?)$/ });
const dialog = (page: Page) => page.locator('dialog[open]');
const toast = (page: Page) => page.locator('app-toast');
const published = (backend: PublishBackend) => backend.published.map((ids) => [...ids].sort());

test('lists changes and drafts, picks the changes, and publishes them', async ({ page }) => {
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  await expect(page.getByRole('link', { name: 'Review 2 changes' })).toBeVisible();
  await expect(row(page, 'Welcome to Tidemark')).toContainText(/Product tour, edited 2 hours ago by Lina Haddad.*Changed the guide: thank-you message/s);
  await expect(row(page, 'Set up your calendar')).toContainText(/Article.*by Kim.*Changed the title/s);
  await expect(row(page, 'Calendar tips')).toContainText('Goes live for the first time');
  await expect(box(page, 'Welcome to Tidemark')).toBeChecked();
  await expect(box(page, 'Calendar tips')).not.toBeChecked();
  await expect(box(page, 'Autumn release')).not.toBeChecked();
  // A paused guide is not a change that waits.
  await expect(box(page, 'Paused survey')).toHaveCount(0);
  await expect(box(page, 'Get started')).toHaveCount(0);
  await expect(row(page, 'Calendar tips').getByRole('button', { name: /Discard/ })).toHaveCount(0);

  await publish(page).click();
  await expect(toast(page)).toContainText('2 items published. It reaches your site within a minute.');
  expect(published(backend)).toEqual([[id(1), id(3)]]);
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
  await expect(box(page, 'Welcome to Tidemark')).toHaveCount(0);
  await expect(main(page).getByText('Release 3 is being prepared.').first()).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('an item with a problem is left out, and the rest can be published', async ({ page }) => {
  const backend = await open(page, (it) => {
    it.problems = {
      [id(1)]: { path: 'targeting.pages', message: 'Add a page.' },
      [id(3)]: { path: 'blocks', message: 'This is empty. Add a text, a picture or a button.' },
    };
  });
  await expect(row(page, 'Welcome to Tidemark')).toContainText(/Not published until this is fixed.*Add a page\./s);
  await expect(row(page, 'Set up your calendar')).toContainText('This is empty.');
  // No page for articles yet.
  await expect(row(page, 'Set up your calendar').getByRole('link')).toHaveCount(0);
  await expect(publish(page)).toBeDisabled();
  await box(page, 'Calendar tips').check();
  await expect(publish(page)).toHaveText('Publish 1 item');
  await expect(main(page).getByRole('status').filter({ hasText: '1 of 3 can be published.' })).toBeVisible();
  await publish(page).click();
  await expect(toast(page)).toContainText('1 item published');
  expect(published(backend)).toEqual([[id(5)]]);

  await row(page, 'Welcome to Tidemark').getByRole('link', { name: 'Fix it: Welcome to Tidemark' }).click();
  await expect(page).toHaveURL(at(tidemark, `guides/${id(1)}/audience`));
});

test('select all, and nothing picked', async ({ page }) => {
  await open(page);
  const all = main(page).getByRole('checkbox', { name: 'Select all: Not published yet' });
  await all.check();
  await expect(publish(page)).toHaveText('Publish 4 items');
  await all.uncheck();
  await main(page).getByRole('checkbox', { name: 'Select all: Changes to live items' }).uncheck();
  await expect(publish(page)).toBeDisabled();
  await expect(main(page).getByText('Pick what to publish.')).toBeVisible();
});

test('what a teammate saved after the list was loaded is not published unseen', async ({ page }) => {
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  Object.assign(backend.articles[0]!, { savedAt: before(0), title: 'Set up calendars' });
  await publish(page).click();
  await expect(main(page).getByRole('alert')).toContainText('“Set up your calendar” changed since this list was loaded');
  await expect(box(page, 'Set up calendars')).toBeChecked();
  expect(backend.published).toEqual([]);
});

test('a second click does not publish twice', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void (it.held = new Promise((resolve) => (go = resolve))));
  await expect(publish(page)).toHaveText('Publish 2 items');
  await publish(page).dblclick();
  await expect.poll(() => backend.published.length).toBe(1);
  await expect(box(page, 'Welcome to Tidemark')).toBeDisabled();
  go();
  await expect(toast(page)).toContainText('published');
  expect(backend.published).toHaveLength(1);
});

test('discarding asks first, and discards only that item', async ({ page }) => {
  const backend = await open(page);
  const discard = main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' });
  await discard.press('Enter');
  await expect(dialog(page)).toContainText('Discard changes to “Set up your calendar”?');
  await page.keyboard.press('Escape');
  await expect(discard).toBeFocused();
  expect(backend.discarded).toEqual([]);

  await discard.click();
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(toast(page)).toContainText('Changes discarded');
  expect(backend.discarded).toEqual([[`articles/${id(3)}/discard`, { revision: 4 }]]);
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Review 1 change', exact: true })).toBeVisible();
  await expect(publish(page)).toHaveText('Publish 1 item');
});

test('publishing keeps what was unticked, and a picked item that was left out', async ({ page }) => {
  const backend = await open(page, (it) => void (it.problems = { [id(5)]: { path: 'content.hotspots', message: 'Add a hotspot.' } }));
  await box(page, 'Set up your calendar').uncheck();
  await box(page, 'Calendar tips').check();
  await expect(publish(page)).toHaveText('Publish 1 item');
  await publish(page).click();
  await expect(toast(page)).toContainText('1 item published');
  await expect(box(page, 'Welcome to Tidemark')).toHaveCount(0);
  await expect(box(page, 'Set up your calendar')).not.toBeChecked();
  await expect(box(page, 'Calendar tips')).toBeChecked();
  await expect(row(page, 'Calendar tips')).toContainText('Add a hotspot.');
  await expect(publish(page)).toBeDisabled();
  expect(published(backend)).toEqual([[id(1)]]);
});

test('a second discard while the list loads again is not lost', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  // The count of the top bar is also made before the second discard, and answers after it.
  await page.route(/\/v1\/projects\/[^/]+\/changes$/, async (route) => {
    const count = backend.waiting;
    await backend.listed;
    await route.fulfill({ json: { count } });
  });
  backend.listed = new Promise((resolve) => (go = resolve));
  for (const name of ['Set up your calendar', 'Welcome to Tidemark']) {
    await main(page).getByRole('button', { name: `Discard changes to ${name}` }).click();
    await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
    await expect.poll(() => backend.discarded.length).toBe(name === 'Set up your calendar' ? 1 : 2);
    await expect(toast(page)).toContainText('Changes discarded');
  }
  await expect(publish(page)).toBeDisabled();
  go();
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
  await expect(box(page, 'Welcome to Tidemark')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
});

test('long names without spaces wrap in the messages and the question', async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const name = 'Averyveryveryveryveryveryveryveryveryveryveryveryveryveryverylongname';
  const backend = await open(page, (it) => {
    it.articles[0]!.title = name;
    it.updates[0]!.title = `Live${name}`;
    it.problems = { [id(4)]: { path: '', message: 'Broken.' } };
  });
  const fits = (selector: string) => page.locator(selector).evaluateAll((all) => all.every((one) => one.scrollWidth <= one.clientWidth));
  await main(page).getByRole('button', { name: `Discard changes to ${name}` }).click();
  await expect(dialog(page)).toContainText('Translations stay as they are.');
  expect(await fits('dialog[open], dialog[open] h2')).toBe(true);
  await page.keyboard.press('Escape');

  Object.assign(backend.articles[0]!, { savedAt: before(0) });
  // Answers for an item that was not picked, as when the change would break it.
  await page.route(/\/publish\/check$/, (route) => route.fulfill({ json: { items: [{ itemId: id(4), name: `Live${name}`, problems: [{ path: '', message: 'Broken.' }] }], release: null } }));
  await main(page).getByRole('button', { name: `Discard changes to ${name}` }).click();
  await expect(main(page).getByRole('alert').filter({ hasText: 'Nothing was discarded' })).toBeVisible();
  await expect(main(page).getByRole('alert').filter({ hasText: 'would break' })).toBeVisible();
  expect(await fits('app-callout, app-callout p')).toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
});

/** The browser keeps changes of a guide that the server does not have. */
const keepCopy = (page: Page, guideId: string) => page.evaluate((key) => localStorage.setItem(key, '{"revision":1}'), `fnara.unsaved.${user.id}.${guideId}`);
const UNSAVED = 'This guide has changes that were not saved.';
/** Calls give up after a second instead of fifteen. */
const impatient = (page: Page) =>
  page.addInitScript(() => {
    const timeout = AbortSignal.timeout.bind(AbortSignal);
    AbortSignal.timeout = () => timeout(1000);
  });

test('a guide whose copy showed up with a reload is not offered on the strength of an older check', async ({ page }) => {
  await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  await box(page, 'Set up your calendar').uncheck();
  await expect(publish(page)).toHaveText('Publish 1 item');
  await keepCopy(page, id(1));
  // Discarding loads the list again.
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).click();
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(row(page, 'Welcome to Tidemark')).toContainText(UNSAVED);
  await expect(publish(page)).toBeDisabled();
});

test('a copy that appeared after the list was loaded keeps its guide from being published or discarded', async ({ page }) => {
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  await keepCopy(page, id(1));
  await main(page).getByRole('button', { name: 'Discard changes to Welcome to Tidemark' }).click();
  await expect(toast(page)).toContainText('Open this guide first');
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.discarded).toEqual([]);
  await expect(publish(page)).toHaveText('Publish 1 item');
});

test('publishing leaves out a guide whose copy appeared after the check', async ({ page }) => {
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  await keepCopy(page, id(1));
  await publish(page).click();
  await expect(toast(page)).toContainText('1 item published');
  expect(published(backend)).toEqual([[id(3)]]);
  await expect(main(page).getByRole('alert')).toContainText(`“Welcome to Tidemark”: ${UNSAVED}`);
  await expect(row(page, 'Welcome to Tidemark')).toContainText(UNSAVED);
});

test('a publish without an answer does not claim that nothing was published, and the list loads again', async ({ page }) => {
  await impatient(page);
  const backend = await open(page, (it) => void (it.silent = true));
  await expect(publish(page)).toHaveText('Publish 2 items');
  const discard = main(page).getByRole('button', { name: 'Discard changes to Welcome to Tidemark' });
  await publish(page).press('Enter');
  await expect(publish(page)).toHaveText('Publishing…');
  await expect(publish(page)).toHaveAttribute('aria-disabled', 'true');
  await expect(publish(page)).toBeFocused();
  await expect(discard).toHaveAttribute('aria-disabled', 'true');
  await expect(main(page).getByRole('alert')).toContainText('we do not know whether it was published');
  await expect(main(page).getByRole('alert')).not.toContainText('Nothing was published');
  await expect(box(page, 'Welcome to Tidemark')).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
  expect(backend.published).toHaveLength(1);
});

test('a discard without an answer says so, and the list loads again', async ({ page }) => {
  await impatient(page);
  await open(page, (it) => void (it.silent = true));
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).click();
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(main(page).getByRole('alert')).toContainText('we do not know whether the changes to “Set up your calendar” were discarded');
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
});

test('keeps asking about releases after a question that was never answered', async ({ page }) => {
  await impatient(page);
  const backend = await open(page);
  const releases = main(page).getByRole('list', { name: 'Latest releases' }).getByRole('listitem');
  await expect(releases).toHaveCount(2);
  backend.hangs = 1;
  await publish(page).click();
  await expect(releases.first()).toContainText('Release 3');
});

test('a person who left hears that nothing was published', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  backend.articles[0]!.savedAt = before(0);
  backend.listed = new Promise((resolve) => (go = resolve));
  await publish(page).click();
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page).toHaveURL(at(tidemark, 'overview'));
  go();
  await expect(toast(page)).toContainText('Nothing was published. “Set up your calendar” changed');
  expect(backend.published).toEqual([]);
});

test('says why a change that a teammate published cannot be discarded, and loads the list again', async ({ page }) => {
  const message = 'This article has no changes to discard. They may have been published already.';
  await open(page, (it) => void (it.refused = message));
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).click();
  await expect(dialog(page)).toContainText('The draft goes back to what is live now.');
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(main(page).getByRole('alert')).toContainText(message);
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
});

test('the focus stays when every picked guide turns out to have an unsaved copy', async ({ page }) => {
  const backend = await open(page);
  await box(page, 'Set up your calendar').uncheck();
  await expect(publish(page)).toHaveText('Publish 1 item');
  await keepCopy(page, id(1));
  await publish(page).press('Enter');
  await expect(main(page).getByRole('alert')).toContainText('“Welcome to Tidemark”: This guide has changes');
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
  expect(backend.published).toEqual([]);
});

test('two guides with unsaved copies are named together', async ({ page }) => {
  await open(page);
  await box(page, 'Calendar tips').check();
  await expect(publish(page)).toHaveText('Publish 3 items');
  await keepCopy(page, id(1));
  await keepCopy(page, id(5));
  await publish(page).click();
  await expect(main(page).getByRole('alert')).toContainText('“Welcome to Tidemark”, “Calendar tips”: These guides have changes that were not saved. Open them and check them.');
});

test('"Try again" on a failed release keeps the focus when it is refused', async ({ page }) => {
  await open(page, (it) => {
    it.releases = [release(3, 'failed'), ...it.releases];
    it.refuses = true;
  });
  const again = main(page).getByRole('button', { name: 'Try again' });
  const looked = page.waitForResponse((response) => response.url().endsWith('/releases') && response.request().method() === 'GET');
  await again.press('Enter');
  await looked;
  // The page takes the answer in: the reason has to outlast that.
  await page.waitForTimeout(200);
  await expect(main(page).getByText('Not now.')).toBeVisible();
  await expect(again).toBeFocused();
});

test('releases that could not be loaded are loaded with "Try again"', async ({ page }) => {
  const backend = await open(page, (it) => void (it.unlisted = true));
  const again = main(page).getByRole('button', { name: 'Try again' });
  await expect(again).toBeVisible();
  // A hidden tab does not ask by itself, so only the press can bring them.
  await page.evaluate(() => {
    Object.defineProperty(document, 'hidden', { configurable: true, get: () => true });
    document.dispatchEvent(new Event('visibilitychange'));
  });
  backend.unlisted = false;
  await again.press('Enter');
  await expect(main(page).getByRole('list', { name: 'Latest releases' })).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Releases' })).toBeFocused();
});

test('an answer that comes later leaves the focus on the sidebar', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void (it.held = new Promise((resolve) => (go = resolve))));
  await expect(publish(page)).toHaveText('Publish 2 items');
  await publish(page).press('Enter');
  await expect.poll(() => backend.published.length).toBe(1);
  const link = page.getByRole('link', { name: 'Overview' });
  await link.focus();
  go();
  await expect(toast(page)).toContainText('published');
  await expect(box(page, 'Welcome to Tidemark')).toHaveCount(0);
  await expect(link).toBeFocused();
});

test('a discard that is refused later leaves the focus on the sidebar', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  backend.slow = new Promise((resolve) => (go = resolve));
  Object.assign(backend.articles[0]!, { savedAt: before(0) });
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).press('Enter');
  const link = page.getByRole('link', { name: 'Overview' });
  await link.focus();
  go();
  await expect(main(page).getByRole('alert')).toContainText('Nothing was discarded.');
  await expect(link).toBeFocused();
});

test('"Check again" keeps the focus in the list', async ({ page }) => {
  const backend = await open(page, (it) => void (it.unchecked = true));
  const again = main(page).getByRole('button', { name: 'Check again' });
  await expect(again).toBeVisible();
  backend.unchecked = false;
  await again.press('Enter');
  await expect(again).toHaveCount(0);
  await expect(main(page).getByRole('group', { name: 'Check and publish' })).toBeFocused();
});

/** More than a screen full of changes. */
const long = (backend: PublishBackend) => void (backend.articles = Array.from({ length: 11 }, (_, i) => content(100 + i, `Article ${i}`)));
const scrolled = (page: Page) => page.evaluate(() => scrollY);

test('"Check again" leaves the page where it is, and Tab finds it again', async ({ page }) => {
  const backend = await open(page, (it) => {
    long(it);
    it.unchecked = true;
  });
  const again = main(page).getByRole('button', { name: 'Check again' });
  await again.scrollIntoViewIfNeeded();
  const before = await scrolled(page);
  expect(before).toBeGreaterThan(500);
  const checks = () => backend.calls.filter((call) => call === 'POST publish/check').length;
  const made = checks();
  await again.click();
  await expect.poll(checks).toBeGreaterThan(made);
  await expect(again).toBeVisible();
  expect(await scrolled(page)).toBeGreaterThan(before - 250);
  await page.keyboard.press('Tab');
  await expect(again).toBeFocused();
});

test('discarding far down a long list leaves the page there', async ({ page }) => {
  await open(page, long);
  const discard = main(page).getByRole('button', { name: 'Discard changes to Article 10' });
  await discard.click();
  const before = await scrolled(page);
  expect(before).toBeGreaterThan(500);
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(discard).toHaveCount(0);
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
  expect(await scrolled(page)).toBeGreaterThan(before - 300);
});

test('the focus comes to the list when the link in the top bar that had it goes', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void (it.held = new Promise((resolve) => (go = resolve))));
  await expect(publish(page)).toHaveText('Publish 2 items');
  await publish(page).press('Enter');
  await expect.poll(() => backend.published.length).toBe(1);
  const link = page.getByRole('link', { name: 'Review 2 changes' });
  await link.focus();
  go();
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('the focus comes to the heading when the list fails after "Check again"', async ({ page }) => {
  const backend = await open(page, (it) => void (it.unchecked = true));
  const again = main(page).getByRole('button', { name: 'Check again' });
  await expect(again).toBeVisible();
  backend.broken = true;
  await again.press('Enter');
  await expect(main(page).getByRole('group', { name: 'Check and publish' })).toHaveCount(0);
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('the link in the top bar can get the focus while the count is on its way', async ({ page }) => {
  let go!: () => void;
  const held = new Promise<void>((resolve) => (go = resolve));
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  let asked = 0;
  await page.route(/\/v1\/projects\/[^/]+\/changes$/, async (route) => {
    asked++;
    await held;
    await route.fulfill({ json: { count: backend.waiting } });
  });
  await publish(page).press('Enter');
  await expect(toast(page)).toContainText('published');
  await expect.poll(() => asked).toBeGreaterThan(0);
  await page.getByRole('link', { name: 'Review 2 changes' }).focus();
  go();
  await expect(page.getByRole('link', { name: 'All changes are live' })).toBeVisible();
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('the focus comes to the heading when an answer disables the button that has it', async ({ page }) => {
  let go!: () => void;
  const held = new Promise<void>((resolve) => (go = resolve));
  await open(page);
  await page.route(/\/articles\/[^/]+\/discard$/, async (route) => {
    await held;
    await route.fallback();
  });
  const discard = main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' });
  await discard.press('Enter');
  await dialog(page).getByRole('button', { name: 'Discard changes' }).press('Enter');
  // The closing dialog gives the focus back. A Tab before that would move inside the dialog.
  await expect(dialog(page)).toHaveCount(0);
  await expect(discard).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(publish(page)).toBeFocused();
  go();
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
  await expect(publish(page)).toHaveText('Publish 1 item');
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('the focus comes to the heading when the list moves the row that has it', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page, (it) => void it.guides.push(guide(7, 'Second tour', 'tour', { hasUnpublishedChanges: true })));
  await expect(publish(page)).toHaveText('Publish 3 items');
  backend.listed = new Promise((resolve) => (go = resolve));
  backend.guides.reverse();
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).click();
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(toast(page)).toContainText('Changes discarded');
  await expect(dialog(page)).toHaveCount(0);
  await expect(box(page, 'Welcome to Tidemark')).toBeEnabled();
  await box(page, 'Welcome to Tidemark').focus();
  await expect(box(page, 'Welcome to Tidemark')).toBeFocused();
  go();
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
});

test('a person who clicked beside the list keeps the focus there when an answer comes', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await expect(publish(page)).toHaveText('Publish 2 items');
  backend.listed = new Promise((resolve) => (go = resolve));
  await main(page).getByRole('button', { name: 'Discard changes to Set up your calendar' }).click();
  await dialog(page).getByRole('button', { name: 'Discard changes' }).click();
  await expect(toast(page)).toContainText('Changes discarded');
  await expect(dialog(page)).toHaveCount(0);
  await expect(box(page, 'Welcome to Tidemark')).toBeEnabled();
  await box(page, 'Welcome to Tidemark').focus();
  await expect(box(page, 'Welcome to Tidemark')).toBeFocused();
  await page.getByText('Edits wait here until you publish them.').click();
  await expect(box(page, 'Welcome to Tidemark')).not.toBeFocused();
  go();
  await expect(box(page, 'Set up your calendar')).toHaveCount(0);
  await expect(publish(page)).toHaveText('Publish 1 item');
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).not.toBeFocused();
});

test('leaving the page answers the question with no, also before it was asked', async ({ page }) => {
  let go!: () => void;
  const backend = await open(page);
  await main(page).getByRole('button', { name: 'Discard changes to Welcome to Tidemark' }).click();
  await expect(dialog(page)).toBeVisible();
  await page.evaluate(() => history.pushState(null, ''));
  await page.getByRole('link', { name: 'Overview' }).dispatchEvent('click');
  await expect(dialog(page)).toHaveCount(0);

  await page.getByRole('link', { name: /^Review/ }).click();
  backend.slow = new Promise((resolve) => (go = resolve));
  await main(page).getByRole('button', { name: 'Discard changes to Welcome to Tidemark' }).click();
  await page.getByRole('link', { name: 'Overview' }).click();
  await expect(page).toHaveURL(at(tidemark, 'overview'));
  const answered = page.waitForResponse((response) => response.url().endsWith(`/guides/${id(1)}`));
  go();
  await answered;
  await page.waitForTimeout(300);
  await expect(dialog(page)).toHaveCount(0);
  expect(backend.discarded).toEqual([]);
});

test('a failed release says that people keep the previous one, and can be tried again', async ({ page }) => {
  const backend = await open(page, (it) => void (it.releases = [release(3, 'failed', { error: 'The file could not be saved.' }), ...it.releases]));
  const failed = main(page).getByRole('alert');
  await expect(failed).toContainText(/Release 3 failed\..*People keep the previous one, release 2\..*The file could not be saved\./s);
  const releases = main(page).getByRole('list', { name: 'Latest releases' }).getByRole('listitem');
  await expect(releases).toHaveText([/Release 3.*by Sam.*Failed/s, /Release 2.*Live/s, /Release 1/]);

  await failed.getByRole('button', { name: 'Try again' }).click();
  await expect(main(page).getByText('People see release 2 until it is ready.')).toBeVisible();
  await expect(failed).toHaveCount(0);
  // It asks again by itself until the release is there.
  backend.releases = [release(4, 'ready', { isLive: true }), release(2, 'ready')];
  await expect(releases.first()).toContainText('Live');
  await expect(main(page).getByText('is being prepared')).toHaveCount(0);
  const asked = backend.calls.filter((call) => call === 'GET releases').length;
  await page.waitForTimeout(3000);
  expect(backend.calls.filter((call) => call === 'GET releases')).toHaveLength(asked);
});

test('nothing to publish, and nothing on the website yet', async ({ page }) => {
  await open(
    page,
    (it) => {
      it.guides = [];
      it.articles = [];
      it.updates = [];
      it.releases = [];
    },
    staging,
  );
  await expect(main(page).getByRole('heading', { name: 'Nothing waits to be published' })).toBeVisible();
  await expect(main(page).getByText('Nothing is on your website yet.')).toBeVisible();
  await expect(publish(page)).toHaveCount(0);
});

test('says what went wrong, and loads again', async ({ page }) => {
  const backend = await open(page, (it) => void (it.broken = true));
  await expect(main(page).getByRole('button', { name: 'Try again' })).toHaveCount(2);
  backend.broken = false;
  // The releases ask again by themselves, so only the list needs the button.
  await main(page).getByRole('button', { name: 'Try again' }).first().press('Enter');
  await expect(main(page).getByRole('heading', { name: 'Waiting to be published' })).toBeFocused();
  await expect(box(page, 'Welcome to Tidemark')).toBeVisible();
  await expect(main(page).getByRole('list', { name: 'Latest releases' })).toBeVisible();
});

for (const width of [390, 1280]) {
  test(`fits and reads well at ${width} px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page, (it) => {
      it.problems = { [id(1)]: { path: 'content.steps', message: 'Add a step.' } };
      it.releases = [release(3, 'failed'), ...it.releases];
      it.articles[0]!.title = 'A very long title with onewordthatdoesnotendanywhereandkeepsgoingonandonforever';
    });
    await expect(row(page, 'Welcome to Tidemark')).toContainText('Add a step.');
    await expect(publish(page)).toHaveText('Publish 1 item');
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    expect((await new AxeBuilder({ page }).analyze()).violations).toEqual([]);
  });
}

/** A tour whose second step is missing a title. */
const unfinishedTour = (it: PublishBackend) => {
  const block = (step: string, text: string) => [
    { type: 'heading', id: `${step}-title`, text },
    { type: 'button', id: `${step}-next`, label: 'Next', style: 'primary', action: { type: 'next' } },
  ];
  const step = (name: string, text: string) => ({ id: name, placement: 'center', size: 'medium', dim: true, advance: { type: 'button' }, onMissing: 'wait', blocks: block(name, text) });
  it.guides[0]!.draft = { targeting: {}, content: { showProgress: true, showBack: true, steps: [step('first', 'Welcome'), step('second', 'Pick a trip')] } };
  it.problems = { [id(1)]: { path: 'content.steps.1.blocks.0.text', message: 'Must not be empty' } };
};

test('a problem in a step of a tour names the step, and leads to it', async ({ page }) => {
  await open(page, unfinishedTour);
  const tour = row(page, 'Welcome to Tidemark');
  await expect(tour).toContainText('Step 2, Pick a trip: Must not be empty');
  await tour.getByRole('link', { name: 'Fix it: Welcome to Tidemark, step 2' }).click();
  await expect(page).toHaveURL(at(tidemark, `guides/${id(1)}?step=second`));
  await expect(page.getByRole('heading', { name: 'Step 2 of 2' })).toBeVisible();
  await expect(page.locator('app-tour-editor [data-step]').nth(1)).toBeFocused();
});

test('a step is named by its number when its tour cannot be loaded', async ({ page }) => {
  await open(page, (it) => {
    unfinishedTour(it);
    void page.route(`**/guides/${id(1)}`, (route) => route.abort());
  });
  const tour = row(page, 'Welcome to Tidemark');
  await expect(tour).toContainText('Step 2: Must not be empty');
  await expect(tour.getByRole('link', { name: 'Fix it: Welcome to Tidemark, step 2' })).toHaveAttribute('href', new RegExp(`/guides/${id(1)}$`));
});
