import type { ApiErrorBody, GuideChanges, GuideTranslations, GuideVersion, ProductUpdate, PublicUpdatesPage, PublishResult, TranslatedLine, Update, UpdateDraft, UpdateLabel, UpdateSummary, UpdatesPageSettings } from '@fnara/contracts';
import { productUpdateSchema } from '@fnara/contracts/schemas';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { startWorkspace } from '../testing/workspace.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
const HOUR = 3_600_000;
let w: Awaited<ReturnType<typeof startWorkspace>>;
beforeAll(async () => void (w = await startWorkspace(env)));
beforeEach(() => w.newProject());
afterEach(() => void vi.useRealTimers());
afterAll(() => w?.stop());

const save = (update: Update, change: Partial<UpdateDraft>) => w.ok<Update>('PUT', `/updates/${update.id}/draft`, { revision: update.revision, draft: { ...update.draft, ...change } });
const create = async (title = 'News', change: Partial<UpdateDraft> = {}) =>
  save(await w.ok<Update>('POST', '/updates', { title }), { summary: `Summary of ${title}`, blocks: [{ type: 'text', id: 'body', text: `About ${title}` }], ...change });
const get = (id: string) => w.ok<Update>('GET', `/updates/${id}`);
const label = (text: string) => w.ok<UpdateLabel>('POST', '/update-labels', { text, color: '#112233' });
const inRelease = async () => (await w.live()).updates;
/** A checked picture, as after an upload. */
async function picture(): Promise<string> {
  const id = crypto.randomUUID();
  await w.admin.query(`insert into assets (id, project_id, storage_key, mime_type, size, checked_at) values ($1::uuid, $2::uuid, $2::text || '/' || $1::text || '/picture.png', 'image/png', 1, now())`, [id, w.project()]);
  return id;
}
/** Turns the public page on, at an address of its own. */
async function openPage(): Promise<string> {
  const slug = `page-${w.project()}`;
  await w.ok('PUT', '/updates-page', { slug, title: 'News of Acme', enabled: true });
  return slug;
}
async function visit<T>(path: string, init?: RequestInit) {
  const response = await w.call(`/v1/updates-pages/${path}`, init);
  const text = await response.text();
  return { status: response.status, headers: response.headers, body: (text.startsWith('{') ? JSON.parse(text) : text) as T };
}
const shown = async (slug: string) => (await visit<PublicUpdatesPage>(slug)).body.updates.map(({ title }) => title);

describe('an update', () => {
  it('keeps cover, labels and date in its draft, its versions and what people get', async () => {
    const [fresh, fix] = [await label('New'), await label('Fix')];
    const cover = { assetId: await picture(), alt: 'A picture' };
    const update = await create('News', { cover, labelIds: [fix.id, fresh.id], publishAt: '2026-01-02T12:00:00+02:00' });
    expect(update).toMatchObject({ stage: 'draft', publishAt: '2026-01-02T10:00:00.000Z', labelIds: [fresh.id, fix.id], draft: { cover, publishAt: '2026-01-02T10:00:00.000Z' }, reactions: { love: 0, neutral: 0, sad: 0 } });
    await w.publish(update.id);
    expect(await get(update.id)).toMatchObject({ stage: 'published', hasUnpublishedChanges: false });

    const emptied = await save(update, { cover: null, labelIds: [], publishAt: null, title: 'Changed' });
    expect(emptied).toMatchObject({ publishAt: '2026-01-02T10:00:00.000Z', draft: { cover: null, labelIds: [], publishAt: null } });
    expect(await w.ok('GET', `/updates/${update.id}/changes`)).toEqual({ changes: ['Changed the title', 'Changed the cover picture', 'Changed the labels'] });
    const [live] = await inRelease();
    expect(productUpdateSchema.parse(live)).toEqual({
      id: update.id,
      title: 'News',
      summary: 'Summary of News',
      cover: { url: `${env.SUPABASE_URL}/storage/v1/object/public/assets/${w.project()}/${cover.assetId}/picture.png`, alt: 'A picture' },
      labels: [fresh, fix],
      publishAt: '2026-01-02T10:00:00.000Z',
      blocks: [{ type: 'text', id: 'body', text: 'About News' }],
    });

    const restored = await w.ok<Update>('POST', `/updates/${update.id}/versions/1/restore`, { revision: emptied.revision });
    expect(restored.draft).toEqual(update.draft);
    expect(await w.ok('GET', `/updates/${update.id}/changes`)).toEqual({ changes: [] });
    expect(await w.ok<GuideVersion[]>('GET', `/updates/${update.id}/versions`)).toMatchObject([{ number: 1, isLive: true }]);
  });

  it('gets cover, labels and date back when its changes are discarded', async () => {
    const fresh = await label('New');
    const update = await create('News', { cover: { assetId: await picture(), alt: 'A picture' }, labelIds: [fresh.id], publishAt: '2026-01-02T10:00:00.000Z' });
    await w.publish(update.id);
    const changed = await save(update, { title: 'Changed', cover: null, labelIds: [], publishAt: null });
    const discarded = await w.ok<Update>('POST', `/updates/${update.id}/discard`, { revision: changed.revision });
    expect(discarded).toMatchObject({ draft: update.draft, hasUnpublishedChanges: false });
    await w.publish(update.id);
    expect(await w.ok<GuideVersion[]>('GET', `/updates/${update.id}/versions`)).toMatchObject([{ number: 1 }]);
  });

  it('cannot be discarded once a teammate published the change', async () => {
    const update = await create();
    await w.publish(update.id);
    const changed = await save(update, { title: 'Changed' });
    await w.publish(update.id);
    expect(await w.send('POST', `/updates/${update.id}/discard`, { revision: changed.revision })).toMatchObject({
      status: 409,
      body: { message: 'This update has no changes to discard. They may have been published already.' },
    });
    expect((await get(update.id)).revision).toBe(changed.revision);
  });

  /** As when a version is restored: the version holds the date it went out with. */
  it('without a date has the date that people see in its draft after a discard', async () => {
    const update = await create();
    await w.publish(update.id);
    const { publishAt } = await get(update.id);
    const changed = await save(update, { title: 'Changed' });
    const discarded = await w.ok<Update>('POST', `/updates/${update.id}/discard`, { revision: changed.revision });
    expect(discarded.draft).toEqual({ ...update.draft, publishAt });
  });

  it('without a date gets the moment it is published, and keeps that', async () => {
    const update = await create();
    expect(update.publishAt).toBeNull();
    const before = Date.now() - 1_000;
    await w.publish(update.id);
    const { publishAt } = await get(update.id);
    expect(Date.parse(publishAt!)).toBeGreaterThan(before);
    expect(Date.parse(publishAt!)).toBeLessThan(Date.now() + 1_000);
    await save(update, { title: 'Corrected' });
    await w.publish(update.id);
    expect(await inRelease()).toMatchObject([{ title: 'Corrected', publishAt }]);
  });

  it('goes out now when a date in the future is taken away', async () => {
    const update = await create('News', { publishAt: new Date(Date.now() + 24 * HOUR).toISOString() });
    await w.publish(update.id);
    await save(update, { publishAt: null });
    await w.publish(update.id);
    expect(Date.parse((await inRelease())[0]!.publishAt)).toBeLessThan(Date.now() + 1_000);
  });

  it('refuses a picture or label that is not of this project', async () => {
    const foreign = { cover: { assetId: await picture(), alt: '' }, label: await label('Foreign') };
    await w.newProject();
    const update = await create();
    const attempt = (change: Partial<UpdateDraft>) => w.send<ApiErrorBody>('PUT', `/updates/${update.id}/draft`, { revision: update.revision, draft: { ...update.draft, ...change } });
    expect(await attempt({ cover: foreign.cover })).toMatchObject({ status: 400, body: { fields: [{ path: 'draft.cover.assetId' }] } });
    expect(await attempt({ labelIds: [foreign.label.id] })).toMatchObject({ status: 400, body: { fields: [{ path: 'draft.labelIds' }] } });
    expect(await attempt({ publishAt: 'tomorrow' })).toMatchObject({ status: 400, body: { fields: [{ path: 'draft.publishAt' }] } });
    expect(await get(update.id)).toEqual(update);
  });

  it.each(['pause', 'unpublish', 'archive', 'delete'])('is gone for people after: %s', async (action) => {
    const update = await create();
    await w.publish(update.id);
    expect(await inRelease()).toHaveLength(1);
    if (action === 'delete') await w.ok('DELETE', `/updates/${update.id}`);
    else await w.ok('POST', `/updates/${update.id}/${action}`);
    expect(await inRelease()).toEqual([]);
  });

  it('is unknown in another project', async () => {
    const { id, draft } = await create();
    await w.publish(id);
    const { id: labelId } = await label('Mine');
    await w.newProject();
    for (const [method, path, body] of [
      ['GET', `updates/${id}`], ['DELETE', `updates/${id}`], ['PUT', `updates/${id}/draft`, { revision: 2, draft }], ['POST', `updates/${id}/pause`], ['GET', `updates/${id}/changes`], ['GET', `updates/${id}/versions`],
      ['POST', `updates/${id}/versions/1/restore`, { revision: 2 }], ['POST', `updates/${id}/discard`, { revision: 2 }], ['PATCH', `update-labels/${labelId}`, { text: 'A', color: '#000000' }], ['DELETE', `update-labels/${labelId}`],
    ] as [string, string, unknown?][]) expect({ path, status: (await w.send(method, `/${path}`, body)).status }).toEqual({ path, status: 404 });
    expect(await w.ok('GET', '/updates')).toEqual([]);
  });

  it('publishes together with the guide that its button starts', async () => {
    const guide = await w.ok<{ id: string }>('POST', '/guides', { type: 'tour', name: 'Tour' });
    const update = await create('News', { blocks: [{ type: 'button', id: 'go', label: 'Go', style: 'primary', action: { type: 'start_flow', flowId: guide.id } }] });
    expect((await w.ok<PublishResult>('POST', '/publish', { itemIds: [update.id] })).items).toMatchObject([{ itemId: update.id, problems: [{ message: expect.stringContaining('"Tour"') as string }] }]);
    await w.publish(update.id, guide.id);
    expect(await w.live()).toMatchObject({ flows: [{ id: guide.id }], updates: [{ blocks: [{ action: { flowId: guide.id } }] }] });
    expect(await w.send('DELETE', `/guides/${guide.id}`)).toMatchObject({ status: 409, body: { message: expect.stringContaining('"News"') as string } });
  });
});

it('the list is filtered, newest date first', async () => {
  const fresh = await label('New');
  const old = await create('Old', { publishAt: '2026-01-01T00:00:00Z' });
  await create('Newer', { publishAt: '2026-02-01T00:00:00Z', labelIds: [fresh.id] });
  await create('No date');
  await w.publish(old.id);
  const find = async (query: string) => (await w.ok<UpdateSummary[]>('GET', `/updates?${query}`)).map(({ title }) => title);
  expect(await find('')).toEqual(['No date', 'Newer', 'Old']);
  expect(await find('stage=published')).toEqual(['Old']);
  expect(await find(`label=${fresh.id}`)).toEqual(['Newer']);
  expect(await find('search=NEW')).toEqual(['Newer']);
});

it('a label changes in what is live, and asks for a release only then', async () => {
  const [used, unused] = [await label('New'), await label('Unused')];
  const update = await create('News', { labelIds: [used.id] });
  await w.publish(update.id);
  await inRelease();
  const before = await w.releases();
  await w.ok('PATCH', `/update-labels/${unused.id}`, { text: 'Still unused', color: '#000000' });
  expect(await w.releases()).toBe(before);
  await w.ok('PATCH', `/update-labels/${used.id}`, { text: 'Improved', color: '#445566' });
  expect((await inRelease())[0]!.labels).toEqual([{ id: used.id, text: 'Improved', color: '#445566' }]);
  await w.ok('PUT', '/update-labels/order', { ids: [unused.id, used.id] });
  expect(await w.ok('GET', '/update-labels')).toMatchObject([{ id: unused.id }, { id: used.id }]);
  expect(await w.send('POST', '/update-labels', { text: 'Improved', color: '#000000' })).toMatchObject({ status: 409 });
  await w.ok('DELETE', `/update-labels/${used.id}`);
  expect((await inRelease())[0]!.labels).toEqual([]);
  expect(await get(update.id)).toMatchObject({ hasUnpublishedChanges: false, draft: { labelIds: [] } });
  // Publishing would change nothing for people.
  expect(await w.ok('GET', `/updates/${update.id}/changes`)).toEqual({ changes: [] });
});

it('the release has the newest 100, and the public page has the others too', async () => {
  const { rows } = await w.admin.query<{ id: string }>(
    `with items as (insert into content_items (project_id, kind, name, draft) select $1, 'update', 'Update ' || n, jsonb_build_object('title', 'Update ' || n, 'summary', '', 'blocks', '[{"type":"text","id":"a","text":"A"}]'::jsonb) from generate_series(100, 200) n returning id, name)
     insert into product_updates (id, project_id, publish_at) select id, $1, '2026-01-01'::timestamptz + right(name, 3)::int * interval '1 hour' from items returning id`,
    [w.project()],
  );
  await w.publish(...rows.map(({ id }) => id));
  const titles = (await inRelease()).map(({ title }) => title);
  expect(titles).toHaveLength(100);
  expect([titles[0], titles.at(-1)]).toEqual(['Update 200', 'Update 101']);
  expect(await shown(await openPage())).toHaveLength(101);
});

describe('the public page', () => {
  it('is off until it is turned on, and its address is unique', async () => {
    expect(await w.ok<UpdatesPageSettings>('GET', '/updates-page')).toEqual({ slug: null, title: "What's new", enabled: false });
    const slug = `off-${w.project()}`;
    const settings = { slug, title: 'Acme', enabled: false };
    expect(await w.ok('PUT', '/updates-page', settings)).toEqual(settings);
    for (const path of ['', '/feed.xml', `/updates/${crypto.randomUUID()}`]) expect((await visit(slug + path)).status).toBe(404);
    expect((await visit('Not a slug')).status).toBe(400);
    await w.newProject();
    expect(await w.send('PUT', '/updates-page', settings)).toMatchObject({ status: 409, body: { message: 'This address is taken. Choose another one.' } });
  });

  it('is gone within a minute after it is turned off', async () => {
    const slug = await openPage();
    const { status, headers } = await visit(slug);
    expect(status).toBe(200);
    const kept = Number(/^public, max-age=(\d+)$/.exec(headers.get('cache-control')!)?.[1]);
    await w.ok('PUT', '/updates-page', { slug, title: 'Acme', enabled: false });
    // What the browser may keep, and what the API may keep.
    vi.useFakeTimers({ now: Date.now() + (60 - kept) * 1_000, toFake: ['Date'] });
    expect((await visit(slug)).status).toBe(404);
  });

  it('shows an update dated tomorrow tomorrow, with nobody online', async () => {
    const slug = await openPage();
    const now = await create('Today');
    const tomorrow = await create('Tomorrow', { publishAt: new Date(Date.now() + 24 * HOUR).toISOString() });
    await w.publish(now.id, tomorrow.id);
    // The app gets it now, with its date, and shows it when the time comes.
    expect((await inRelease()).map(({ title }) => title)).toEqual(['Tomorrow', 'Today']);
    const releases = await w.releases();
    expect(await shown(slug)).toEqual(['Today']);
    expect((await visit(`${slug}/updates/${tomorrow.id}`)).status).toBe(404);
    expect((await visit<string>(`${slug}/feed.xml`)).body).not.toContain('Tomorrow');

    vi.useFakeTimers({ now: Date.now() + 24 * HOUR + 1_000, toFake: ['Date'] });
    expect(await shown(slug)).toEqual(['Tomorrow', 'Today']);
    expect((await visit<ProductUpdate>(`${slug}/updates/${tomorrow.id}`)).body.title).toBe('Tomorrow');
    expect((await visit<string>(`${slug}/feed.xml`)).body).toContain('Tomorrow');
    vi.useRealTimers();
    expect(await w.releases()).toBe(releases);
  });

  it('gives the page, one update and the feed, in the asked language', async () => {
    const slug = await openPage();
    const update = await create('News');
    await w.translate(update.id, { [`updates.${update.id}.title`]: 'Nouvelles' });
    await w.publish(update.id);
    await save(update, { title: 'Secret draft' });

    const page = await visit<PublicUpdatesPage>(slug, { headers: { origin: 'http://localhost:4200' } });
    expect(page.headers.get('access-control-allow-origin')).toBe('http://localhost:4200');
    expect(page.body).toMatchObject({ title: 'News of Acme', language: { code: 'en' }, languages: [{ code: 'en' }, { code: 'fr' }], updates: [{ id: update.id, title: 'News' }] });
    expect(page.body.updates[0]).not.toHaveProperty('blocks');
    expect((await visit<PublicUpdatesPage>(`${slug}?language=fr`)).body).toMatchObject({ language: { code: 'fr' }, updates: [{ title: 'Nouvelles', summary: 'Summary of News' }] });
    expect((await visit<ProductUpdate>(`${slug}/updates/${update.id}?language=fr`)).body).toMatchObject({ title: 'Nouvelles', blocks: [{ text: 'About News' }] });

    const feed = await visit<string>(`${slug}/feed.xml`);
    expect(feed.headers.get('content-type')).toBe('application/rss+xml; charset=utf-8');
    expect(feed.headers.get('cache-control')).toBe('public, max-age=30');
    expect(feed.body).toContain(`<link>http://localhost:4200/updates/${slug}/${update.id}</link>`);
    expect(JSON.stringify([page.body, feed.body])).not.toMatch(/Secret|Kim|@example/);
  });
});

describe('the translations of an update', () => {
  it('are saved line by line, go live with it, and come back when its changes are discarded', async () => {
    const slug = await openPage();
    const update = await create('News');
    const path = `/updates/${update.id}/translations`;
    const key = `updates.${update.id}.title`;
    const lines = { [key]: { text: 'Nouvelles', source: 'News' } };
    const french = async () => (await w.ok<GuideTranslations>('GET', path)).languages.find(({ code }) => code === 'fr')!.lines;
    const translate = (lines: Record<string, TranslatedLine>) => w.ok<Update>('PATCH', `${path}/fr`, { lines });

    const before = await get(update.id);
    const after = await translate({ ...lines, [`updates.${update.id}.blocks.gone.text`]: { text: 'Perdu', source: 'Lost' } });
    expect(after).toMatchObject({ id: update.id, revision: before.revision, hasUnpublishedChanges: false });
    expect(await french()).toEqual(lines);
    await w.publish(update.id);
    expect((await visit<PublicUpdatesPage>(`${slug}?language=fr`)).body.updates).toMatchObject([{ title: 'Nouvelles' }]);

    const changed = await translate({ [key]: { text: 'Du neuf', source: 'News' } });
    expect(changed.hasUnpublishedChanges).toBe(true);
    expect((await w.ok<GuideChanges>('GET', `/updates/${update.id}/changes`)).changes).toEqual(['Changed the translation: French']);
    await w.ok('POST', `/updates/${update.id}/discard`, { revision: changed.revision, savedAt: changed.savedAt });
    expect(await french()).toEqual(lines);
    expect((await get(update.id)).hasUnpublishedChanges).toBe(false);
  });

  it('include the description of the cover, which is not in the draft of the database', async () => {
    const update = await create('News');
    const assetId = await picture();
    await save(update, { cover: { assetId, alt: 'A boat' } });
    const lines = { [`updates.${update.id}.cover.alt`]: { text: 'Un bateau', source: 'A boat' } };
    await w.ok('PATCH', `/updates/${update.id}/translations/fr`, { lines });
    expect((await w.ok<GuideTranslations>('GET', `/updates/${update.id}/translations`)).languages[0]!.lines).toEqual(lines);
  });

  it('are not found for another kind, an unknown language or a missing update', async () => {
    const { id } = await create();
    for (const path of [`/guides/${id}/translations/fr`, `/updates/${id}/translations/de`, `/updates/${crypto.randomUUID()}/translations/fr`]) {
      expect((await w.send('PATCH', path, { lines: {} })).status).toBe(404);
    }
    expect((await w.send('GET', `/updates/${crypto.randomUUID()}/translations`)).status).toBe(404);
  });
});

describe('reactions', () => {
  const onPage = (slug: string, id: string, visitorId: string, reaction: string | null) =>
    visit(`${slug}/updates/${id}/reaction`, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ visitorId, reaction }) });
  const inApp = (updateId: string, id: string, reaction: string | null) => w.sdk('update-reaction', { person: { type: 'known', id }, updateId, reaction });

  it('come from the app and from the page, one for each person', async () => {
    const slug = await openPage();
    const { id } = await create();
    await w.publish(id);
    for (const { status } of [
      await inApp(id, 'ann', 'love'), await inApp(id, 'ann', 'sad'), await inApp(id, 'bob', 'love'), await inApp(id, 'cas', 'love'), await inApp(id, 'cas', null),
      await onPage(slug, id, 'browser-1', 'neutral'), await onPage(slug, id, 'browser-2', 'love'), await onPage(slug, id, 'browser-2', null),
    ]) expect(status).toBe(204);
    expect((await get(id)).reactions).toEqual({ love: 1, neutral: 1, sad: 1 });
    expect((await onPage(slug, id, 'browser-1', 'angry')).status).toBe(400);
  });

  it('are refused before the date, for a draft, and on the page of someone else', async () => {
    const slug = await openPage();
    const draft = await create();
    const tomorrow = await create('Tomorrow', { publishAt: new Date(Date.now() + 24 * HOUR).toISOString() });
    await w.publish(tomorrow.id);
    for (const { id } of [draft, tomorrow]) for (const answer of [await inApp(id, 'ann', 'love'), await onPage(slug, id, 'browser', 'love')]) expect(answer.status).toBe(404);
    await w.publish(draft.id);
    await w.newProject();
    expect((await onPage(await openPage(), draft.id, 'browser', 'love')).status).toBe(404);
  });

  it('for a project that is being deleted do not keep the others waiting', async () => {
    const slug = await openPage();
    const update = await create();
    const article = await w.ok<{ id: string }>('POST', '/articles', { title: 'Help' });
    await w.publish(update.id);
    // Known by now, as on a page that people are reading.
    expect((await onPage(slug, update.id, 'browser', 'love')).status).toBe(204);
    expect((await inApp(update.id, 'ann', 'love')).status).toBe(204);
    const started = Date.now();
    await w.admin.query('begin');
    try {
      await w.admin.query('delete from projects where id = $1', [w.project()]);
      // Each kind alone is more than the pool has connections.
      const refused = Array.from({ length: 15 }, (_, i) => [
        inApp(update.id, `p${i}`, 'love'),
        w.sdk('article-feedback', { person: { type: 'anonymous', id: `a${i}` }, articleId: article.id, helpful: true }),
        onPage(slug, update.id, `browser-${i}`, 'love'),
        onPage(slug, update.id, 'browser', null),
      ]).flat();
      // Any other project: this one waits for a free connection too.
      await w.app.get(Database).query('select 1');
      expect(new Set((await Promise.all(refused)).map(({ status }) => status))).toEqual(new Set([404]));
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      await w.admin.query('rollback');
    }
  });

  it('from a known person must be signed when the project has a secret', async () => {
    const { id } = await create();
    await w.publish(id);
    await w.admin.query(`update memberships set role = 'owner' where project_id = $1`, [w.project()]);
    await w.ok('POST', '/keys', { kind: 'signing', keepOldForDays: 0 });
    expect((await inApp(id, 'ann', 'love')).status).toBe(403);
  });
});
