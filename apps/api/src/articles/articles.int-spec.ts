import type { ApiErrorBody, Article, ArticleBlock, ArticleFile, ArticleSearchFile, ArticleSummary, Collection, DeletedCollection, GuideChanges, GuideVersion, PublishResult, Update } from '@fnara/contracts';
import { articleFileSchema, articleSearchFileSchema } from '@fnara/contracts/schemas';
import { DatabaseError } from 'pg';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { Storage } from '../storage.js';
import { blockedBy, processId } from '../testing/local-stack.js';
import { captureLogs } from '../testing/test-app.js';
import { read, startWorkspace } from '../testing/workspace.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
let w: Awaited<ReturnType<typeof startWorkspace>>;
beforeAll(async () => void (w = await startWorkspace(loadEnv())));
beforeEach(() => w.newProject());
afterEach(() => vi.restoreAllMocks());
afterAll(() => w?.stop());

const html = (value: string, id = 'text'): ArticleBlock => ({ type: 'html', id, html: value });
const save = (article: Article, change: Partial<Article['draft']>) => w.ok<Article>('PUT', `/articles/${article.id}/draft`, { revision: article.revision, draft: { ...article.draft, ...change } });
const create = async (title = 'Article', collectionId: string | null = null, content = `<p>About ${title}</p>`) =>
  save(await w.ok<Article>('POST', '/articles', { title, collectionId }), { summary: `Summary of ${title}`, blocks: [html(content)] });
const get = (id: string) => w.ok<Article>('GET', `/articles/${id}`);
const collection = (title: string, parentId: string | null = null) => w.ok<Collection>('POST', '/collections', { title, parentId });
const titles = async (query = '') => (await w.ok<ArticleSummary[]>('GET', `/articles${query}`)).map(({ title }) => title);
/** The files of one article, by language. */
const filesOf = async (id: string) => {
  const { files } = (await w.live()).articles.items.find((item) => item.id === id)!;
  return Object.fromEntries(await Promise.all(Object.entries(files).map(async ([code, url]) => [code, articleFileSchema.parse(await read(url))]))) as Record<string, ArticleFile>;
};

describe('a script tag', () => {
  const script = '<p>Safe</p><script>alert("evil")</script><img src=x onerror="evil()"><a href="javascript:evil()">link</a>';
  /** Everything a visitor can get. */
  async function everything(id: string) {
    const release = await w.live();
    return JSON.stringify([release, await filesOf(id), await Promise.all(Object.values(release.articles.searchFiles).map((url) => read(url)))]);
  }

  it('that is pasted into an article never reaches a visitor', async () => {
    const article = await create('Safe', null, script);
    expect(article.draft.blocks).toEqual([html('<p>Safe</p><a>link</a>')]);
    await w.publish(article.id);
    const all = await everything(article.id);
    expect(all).toContain('Safe');
    expect(all).not.toMatch(/evil|<script|onerror/);
  });

  it('does not either from a translation, or a version that was never cleaned', async () => {
    const article = await create('Safe');
    await w.admin.query('update content_items set draft = $2 where id = $1', [article.id, JSON.stringify({ ...article.draft, blocks: [html(script)] })]);
    await w.translate(article.id, { [`articles.items.${article.id}.blocks.text.html`]: script });
    await w.publish(article.id);
    const all = await everything(article.id);
    expect(all).toContain('"fr"');
    expect(all).not.toMatch(/evil|<script|onerror/);
  });
});

it('only a YouTube video can be published', async () => {
  const article = await create();
  const video = (url: string) => save(article, { blocks: [{ type: 'video', id: 'video', url }] });
  article.revision = (await video('https://vimeo.com/123456')).revision;
  expect((await w.ok<PublishResult>('POST', '/publish', { itemIds: [article.id] })).items).toMatchObject([{ problems: [{ path: 'blocks.0.url', message: 'Use the address of a YouTube video' }] }]);
  await video('https://youtu.be/dQw4w9WgXcQ');
  await w.publish(article.id);
});

describe('an article', () => {
  it('is a draft until it is published, and its changes too', async () => {
    const article = await create('First');
    expect(article).toMatchObject({ title: 'First', summary: 'Summary of First', stage: 'draft', hasUnpublishedChanges: false, savedBy: 'Kim', feedback: { helpful: 0, notHelpful: 0 }, revision: 2 });
    expect(await w.releases()).toBe(0);
    await w.publish(article.id);
    const changed = await save(article, { title: 'Second' });
    expect(changed).toMatchObject({ stage: 'published', hasUnpublishedChanges: true });
    expect(await w.ok<GuideChanges>('GET', `/articles/${article.id}/changes`)).toEqual({ changes: ['Changed the title'] });
    expect((await w.live()).articles.items).toMatchObject([{ title: 'First', summary: 'Summary of First' }]);
    expect((await filesOf(article.id))['en']).toMatchObject({ title: 'First', blocks: [{ html: '<p>About First</p>' }] });
    await w.publish(article.id);
    expect((await w.live()).articles.items).toMatchObject([{ title: 'Second' }]);
    expect((await filesOf(article.id))['en']!.title).toBe('Second');
  });

  it('gets an old version back as a draft', async () => {
    const article = await create('First');
    await w.publish(article.id);
    const second = await save(article, { title: 'Second' });
    await w.publish(article.id);
    expect(await w.ok<GuideVersion[]>('GET', `/articles/${article.id}/versions`)).toMatchObject([{ number: 2, isLive: true }, { number: 1, isLive: false, publishedBy: 'Kim' }]);
    const restored = await w.ok<Article>('POST', `/articles/${article.id}/versions/1/restore`, { revision: second.revision });
    expect(restored).toMatchObject({ draft: article.draft, hasUnpublishedChanges: true });
    expect((await w.send('POST', `/articles/${article.id}/versions/9/restore`, { revision: restored.revision })).status).toBe(404);
  });

  /** Publishes it, saves a change and discards that. */
  async function discarded() {
    const article = await create('First');
    await w.publish(article.id);
    const changed = await save(article, { title: 'Second' });
    return { article, after: await w.ok<Article>('POST', `/articles/${article.id}/discard`, { revision: changed.revision }) };
  }
  const versions = (id: string) => w.ok<GuideVersion[]>('GET', `/articles/${id}/versions`);
  const waiting = async () => (await w.ok<{ count: number }>('GET', '/changes')).count;

  it('whose changes are discarded has its live title again, and publishing makes no new version', async () => {
    const { article, after } = await discarded();
    expect(after).toMatchObject({ draft: article.draft, stage: 'published', hasUnpublishedChanges: false });
    expect(await waiting()).toBe(0);
    await w.publish(article.id);
    expect(await versions(article.id)).toMatchObject([{ number: 1, isLive: true }]);
  });

  it('waits again when an old version is restored after a discard', async () => {
    const { article, after } = await discarded();
    const restored = await w.ok<Article>('POST', `/articles/${article.id}/versions/1/restore`, { revision: after.revision });
    expect(restored.hasUnpublishedChanges).toBe(true);
    expect(await waiting()).toBe(1);
  });

  it('goes live again when it is unpublished after a discard', async () => {
    const { article } = await discarded();
    await w.ok('POST', `/articles/${article.id}/unpublish`);
    await w.publish(article.id);
    expect(await versions(article.id)).toMatchObject([{ number: 2, isLive: true }, { number: 1 }]);
    expect((await w.live()).articles.items).toMatchObject([{ title: 'First' }]);
  });

  it('cannot be discarded when nothing waits, for example after a teammate published it or a second time', async () => {
    const article = await create('First');
    await w.publish(article.id);
    const changed = await save(article, { title: 'Second' });
    await w.publish(article.id);
    const refused = { status: 409, body: { message: 'This article has no changes to discard. They may have been published already.' } };
    expect(await w.send('POST', `/articles/${article.id}/discard`, { revision: changed.revision })).toMatchObject(refused);
    expect(await get(article.id)).toMatchObject({ title: 'Second', revision: changed.revision });
    const again = await save(changed, { title: 'Third' });
    const after = await w.ok<Article>('POST', `/articles/${article.id}/discard`, { revision: again.revision });
    expect(await w.send('POST', `/articles/${article.id}/discard`, { revision: after.revision })).toMatchObject(refused);
  });

  it('cannot be discarded before it was published, or when it is archived', async () => {
    const article = await create();
    const discard = () => w.send<ApiErrorBody>('POST', `/articles/${article.id}/discard`, { revision: article.revision });
    expect((await discard()).status).toBe(409);
    await w.publish(article.id);
    await w.ok('POST', `/articles/${article.id}/archive`);
    expect(await discard()).toMatchObject({ status: 409, body: { message: 'This article has no live version to go back to.' } });
  });

  it('is not overwritten by someone with an older draft', async () => {
    const article = await create();
    await save(article, { title: 'Newer' });
    expect(await w.send<ApiErrorBody>('PUT', `/articles/${article.id}/draft`, { revision: article.revision, draft: article.draft })).toMatchObject({
      status: 409,
      body: { message: 'Kim saved this article after you opened it. Reload to get the latest version.' },
    });
    expect((await get(article.id)).title).toBe('Newer');
  });

  it('can be long', async () => {
    const article = await create();
    const blocks = ['one', 'two', 'three'].map((id) => html(`<p>${'<strong>words</strong> '.repeat(3_000)}</p>`, id));
    expect((await save(article, { blocks })).draft.blocks).toEqual(blocks);
  });

  it.each([['pause', 'resume'], ['archive', undefined], ['unpublish', undefined], ['delete', undefined]])('leaves the help center after: %s', async (action, back) => {
    const article = await create();
    await w.publish(article.id);
    expect((await w.live()).articles.items).toHaveLength(1);
    if (action === 'delete') await w.ok('DELETE', `/articles/${article.id}`);
    else await w.ok('POST', `/articles/${article.id}/${action}`);
    expect((await w.live()).articles).toEqual({ collections: [], items: [], searchFiles: {} });
    if (!back) return;
    await w.ok('POST', `/articles/${article.id}/${back}`);
    expect((await w.live()).articles.items).toHaveLength(1);
  });

  it('is unknown in another project, and as a guide', async () => {
    const { id, draft } = await create();
    await w.publish(id);
    const calls: [string, string, unknown?][] = [
      ['GET', ''], ['PATCH', '', { collectionId: null }], ['DELETE', ''], ['PUT', '/draft', { revision: 2, draft }], ['POST', '/pause'], ['GET', '/changes'], ['GET', '/versions'], ['POST', '/versions/1/restore', { revision: 2 }], ['POST', '/discard', { revision: 2 }],
    ];
    expect((await w.send('DELETE', `/guides/${id}`)).status).toBe(404);
    expect((await w.send('GET', `/updates/${id}`)).status).toBe(404);
    await w.newProject();
    for (const [method, path, body] of calls) expect({ method, path, status: (await w.send(method, `/articles/${id}${path}`, body)).status }).toEqual({ method, path, status: 404 });
    expect((await w.send('POST', '/publish', { itemIds: [id] })).status).toBe(404);
    expect(await titles()).toEqual([]);
  });
});

describe('the files', () => {
  it('are there in each language, with the main one for lines without a translation', async () => {
    const article = await save(await create('Help'), { blocks: [html('<p>Open the <strong>menu</strong></p>'), { type: 'text', id: 'more', text: 'Then wait' }] });
    const other = await create('Other');
    const at = `articles.items.${article.id}`;
    await w.translate(article.id, { [`${at}.title`]: 'Aide', [`${at}.blocks.text.html`]: '<p>Ouvrez le menu</p>' });
    await w.publish(article.id, other.id);

    const { articles, languages } = await w.live();
    expect(languages.translations).toMatchObject([{ code: 'fr', texts: { [`${at}.title`]: 'Aide' } }]);
    expect(articles.items.map(({ files }) => Object.keys(files))).toEqual([['en', 'fr'], ['en']]);
    expect((await filesOf(article.id))['fr']).toMatchObject({ title: 'Aide', summary: 'Summary of Help', blocks: [{ html: '<p>Ouvrez le menu</p>' }, { text: 'Then wait' }] });
    const search = async (code: string) => articleSearchFileSchema.parse(await read<ArticleSearchFile>(articles.searchFiles[code]!)).items;
    expect(await search('en')).toEqual([
      { id: article.id, title: 'Help', summary: 'Summary of Help', words: 'open the menu then wait' },
      { id: other.id, title: 'Other', summary: 'Summary of Other', words: 'about other' },
    ]);
    expect(await search('fr')).toMatchObject([{ title: 'Aide', words: 'ouvrez le menu then wait' }, { title: 'Other' }]);
  });

  it('are written once, and again only for what changed', async () => {
    const [one, two] = [await create('One'), await create('Two')];
    await w.publish(one.id, two.id);
    const before = await w.live();
    const write = vi.spyOn(w.app.get(Storage), 'write');
    const written = () => write.mock.calls.map(([, key]) => key.slice(w.project().length + 1)).filter((key) => key.startsWith('articles/')).map((key) => key.replace(/search\/.+/, 'search'));

    await w.ok('PATCH', '/release-settings', { frequency: { maxPerDay: 2 } });
    expect((await w.live()).articles).toEqual(before.articles);
    expect(written()).toEqual([]);

    await save(two, { title: 'Two again' });
    await w.publish(two.id);
    await w.live();
    expect(written()).toEqual([`articles/1/${two.id}/2.json`, 'articles/1/search']);
    // An earlier release still has everything it points to.
    expect(await read(before.articles.items[1]!.files['en']!)).toMatchObject({ title: 'Two' });
  });

  it('are more than one batch, and a failure leaves the release that people have', async () => {
    const ids: string[] = [];
    for (let i = 0; i < 45; i++) ids.push((await create(`Article ${i}`)).id);
    await w.publish(ids[0]!);
    const before = await w.live();
    const storage = w.app.get(Storage);
    const write = storage.write.bind(storage);
    const broken = vi.spyOn(storage, 'write').mockImplementation((...args) => (args[1].includes(ids[30]!) ? Promise.reject(new Error('Storage is broken')) : write(...args)));
    await w.publish(...ids);
    expect(await w.live()).toEqual(before);
    broken.mockRestore();
    await w.admin.query(`update releases set started_at = started_at - interval '1 hour' where project_id = $1`, [w.project()]);
    const { articles } = await w.live();
    expect(articles.items.map(({ id }) => id)).toEqual(ids);
    expect(new Set(await Promise.all(articles.items.map(async ({ files }) => (await read<ArticleFile>(files['en']!)).id)))).toEqual(new Set(ids));
  }, 30_000);
});

describe('collections', () => {
  it('have one level inside them', async () => {
    const top = await collection('Top');
    const inside = await collection('Inside', top.id);
    const other = await collection('Other');
    expect(await w.ok('GET', '/collections')).toEqual([
      { id: top.id, title: 'Top', parentId: null, articles: 0 },
      { id: inside.id, title: 'Inside', parentId: top.id, articles: 0 },
      { id: other.id, title: 'Other', parentId: null, articles: 0 },
    ]);
    const refused = async (method: string, path: string, body: object) => expect(await w.send(method, `/collections${path}`, body)).toMatchObject({ status: 400, body: { fields: [{ path: 'parentId' }] } });
    await refused('POST', '', { title: 'Third level', parentId: inside.id });
    await refused('PATCH', `/${top.id}`, { parentId: other.id });
    await refused('PATCH', `/${other.id}`, { parentId: other.id.toUpperCase() });
    await refused('PATCH', `/${other.id}`, { parentId: inside.id });
    // Two at once cannot do together what neither may do alone.
    const [a, b] = await Promise.all([w.send('PATCH', `/collections/${other.id}`, { parentId: top.id }), w.send('PATCH', `/collections/${top.id}`, { parentId: other.id })]);
    expect([a.status, b.status].sort()).toEqual([200, 400]);
    expect(await w.ok('PATCH', `/collections/${inside.id}`, { title: ' Renamed ', parentId: null })).toMatchObject({ title: 'Renamed', parentId: null });
  });

  it('order, move and rename reach people at once', async () => {
    const [first, second] = [await collection('First'), await collection('Second')];
    const [a, b] = [await create('A', first.id), await create('B', first.id)];
    expect(await w.releases()).toBe(0);
    await w.publish(a.id, b.id);
    const shown = async () => {
      const { collections, items } = (await w.live()).articles;
      return [...collections.map(({ title }) => title), ...items.map(({ title, collectionId }) => `${title} in ${collections.find(({ id }) => id === collectionId)?.title}`)];
    };
    expect(await shown()).toEqual(['First', 'A in First', 'B in First']);
    await w.ok('PUT', '/articles/order', { ids: [b.id, a.id] });
    expect(await titles(`?collection=${first.id}`)).toEqual(['B', 'A']);
    expect(await shown()).toEqual(['First', 'B in First', 'A in First']);
    await w.ok('PATCH', `/articles/${b.id}`, { collectionId: second.id });
    await w.ok('PUT', '/collections/order', { ids: [second.id, first.id] });
    await w.ok('PATCH', `/collections/${second.id}`, { title: 'Now first' });
    expect((await shown()).slice(0, 2)).toEqual(['Now first', 'First']);
    expect(await w.send('PATCH', `/articles/${b.id}`, { collectionId: crypto.randomUUID() })).toMatchObject({ status: 400, body: { fields: [{ path: 'collectionId' }] } });
  });

  it.each(['/articles/order', '/collections/order', '/update-labels/order'])('%s takes as many ids as the contract allows', async (path) => {
    const ids = Array.from({ length: 5_000 }, () => crypto.randomUUID());
    expect((await w.send('PUT', path, { ids })).status).toBe(204);
    expect((await w.send('PUT', path, { ids: [...ids, crypto.randomUUID()] })).status).toBe(400);
  });

  it('deleting one says what happens to its articles, and asks first', async () => {
    const top = await collection('Top');
    const inside = await collection('Inside', top.id);
    const old = await create('Old', top.id);
    const [a, b] = [await create('A', inside.id), await create('B', inside.id)];
    await w.publish(a.id);
    const refusal = await w.send<ApiErrorBody>('DELETE', `/collections/${inside.id}`);
    expect(refusal).toMatchObject({ status: 409, body: { message: '"Inside" holds 2 articles. Keep them (moved to "Top"), or delete them too.' } });
    expect(await titles()).toEqual(['Old', 'A', 'B']);

    expect(await w.ok<DeletedCollection>('DELETE', `/collections/${inside.id}?articles=keep`)).toEqual({ movedArticles: 2, movedTo: { id: top.id, title: 'Top' }, deletedArticles: 0 });
    expect(await titles(`?collection=${top.id}`)).toEqual(['Old', 'A', 'B']);
    expect((await w.live()).articles).toMatchObject({ collections: [{ title: 'Top' }], items: [{ title: 'A', collectionId: top.id }] });

    const child = await collection('Child', top.id);
    expect((await w.send<ApiErrorBody>('DELETE', `/collections/${top.id}`)).body.message).toContain('moved to no collection');
    expect(await w.ok('DELETE', `/collections/${top.id}?articles=delete`)).toEqual({ movedArticles: 0, movedTo: null, deletedArticles: 3 });
    expect(await titles()).toEqual([]);
    expect((await w.live()).articles.items).toEqual([]);
    expect((await w.send('GET', `/articles/${old.id}`)).status).toBe(404);
    expect((await w.send('GET', `/articles/${b.id}`)).status).toBe(404);
    // An empty one just goes.
    expect(await w.ok('GET', '/collections')).toMatchObject([{ id: child.id, parentId: null }]);
    expect(await w.ok('DELETE', `/collections/${child.id}`)).toEqual({ movedArticles: 0, movedTo: null, deletedArticles: 0 });
  });

  it('belong to one project', async () => {
    const mine = await collection('Mine');
    const article = await create('A', mine.id);
    await w.newProject();
    expect((await w.send('DELETE', `/collections/${mine.id}?articles=delete`)).status).toBe(404);
    expect((await w.send('PATCH', `/collections/${mine.id}`, { title: 'Yours' })).status).toBe(404);
    expect((await w.send('POST', '/articles', { title: 'A', collectionId: mine.id })).status).toBe(400);
    await w.ok('PUT', '/collections/order', { ids: [mine.id] });
    await w.ok('PUT', '/articles/order', { ids: [article.id] });
    expect((await w.admin.query('select title from collections where id = $1', [mine.id])).rows).toEqual([{ title: 'Mine' }]);
  });
});

it('the list filters by text, stage and collection', async () => {
  const top = await collection('Top');
  const live = await create('Reset 100% of it', top.id);
  await create('Invite');
  await w.publish(live.id);
  expect(await titles('?search=RESET')).toEqual(['Reset 100% of it']);
  expect(await titles('?search=summary%20of%20inv')).toEqual(['Invite']);
  expect(await titles('?search=100%25')).toEqual(['Reset 100% of it']);
  expect(await titles('?stage=draft')).toEqual(['Invite']);
  expect(await titles('?collection=none')).toEqual(['Invite']);
  expect((await w.send('GET', '/articles?collection=x')).status).toBe(400);
});

describe('was this helpful', () => {
  const say = (articleId: string, id: string, helpful: boolean) => w.sdk('article-feedback', { person: { type: 'anonymous', id }, articleId, helpful });

  it('counts each person once, with their last answer', async () => {
    const { id } = await create();
    await w.publish(id);
    for (const [person, helpful] of [['ann', true], ['bob', true], ['bob', false], ['cas', true]] as const) expect((await say(id, person, helpful)).status).toBe(204);
    expect((await get(id)).feedback).toEqual({ helpful: 2, notHelpful: 1 });
    expect(await w.ok('GET', '/articles')).toMatchObject([{ feedback: { helpful: 2, notHelpful: 1 } }]);

    // Signing in keeps the answer, also when it comes from the browser's old id.
    await w.sdk('identify', { person: { type: 'known', id: 'ann@example.com' }, anonymousId: 'ann' });
    await say(id, 'ann', false);
    expect((await get(id)).feedback).toEqual({ helpful: 1, notHelpful: 2 });
  });

  it('is refused for an article that people cannot see, and leaves nothing behind', async () => {
    const { id } = await create();
    expect((await say(id, 'ann', true)).status).toBe(404);
    expect((await w.admin.query('select from end_users where project_id = $1', [w.project()])).rowCount).toBe(0);
    await w.publish(id);
    await w.newProject();
    expect((await say(id, 'ann', true)).status).toBe(404);
  });
});

describe('deleting while people use it', () => {
  afterEach(() => w.admin.query('rollback'));

  it('answers both when someone signs in during the delete of a collection, without a deadlock', async () => {
    const { id: top } = await collection('Top');
    const [low, high] = [crypto.randomUUID(), crypto.randomUUID()].sort() as [string, string];
    // Stored in the opposite order of their ids.
    for (const id of [high, low]) {
      await w.admin.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'article', 'Article', '{"title":"Article","summary":"","blocks":[]}')`, [id, w.project()]);
      await w.admin.query('insert into articles (id, project_id, collection_id) values ($1, $2, $3)', [id, w.project(), top]);
    }
    await w.admin.query(`insert into end_users (project_id, anonymous_id) values ($1, 'phone')`, [w.project()]);
    await w.admin.query(
      `insert into article_feedback (project_id, article_id, end_user_id, helpful)
       select a.project_id, a.id, u.id, true from articles a join end_users u using (project_id) where a.project_id = $1 and u.anonymous_id = 'phone'`,
      [w.project()],
    );
    const logs = captureLogs();
    try {
      // The delete stops at the lower id. In any other order it would hold the higher one by then.
      await w.admin.query('begin');
      await w.admin.query('select 1 from articles where id = $1 for key share', [low]);
      const deleted = w.send('DELETE', `/collections/${top}?articles=delete`);
      const deletePid = await blockedBy(w.admin, await processId(w.admin));
      const signedIn = w.sdk('identify', { person: { type: 'known', id: 'ann' }, anonymousId: 'phone' });
      await Promise.race([signedIn, blockedBy(w.admin, deletePid)]);
      await w.admin.query('commit');
      expect((await signedIn).status).toBe(200);
      expect(await deleted).toMatchObject({ status: 200, body: { deletedArticles: 2 } });
      expect(logs.text()).not.toMatch(/deadlock|40P01/);
    } finally {
      logs.stop();
    }
    expect(await titles()).toEqual([]);
  });

  it.each(['article', 'update', 'collection'])('tries again when a lock stopped the delete of: %s', async (kind) => {
    const { id: top } = await collection('Top');
    const article = await create('Article', top);
    const update = await w.ok<Update>('POST', '/updates', { title: 'News' });
    const path = { article: `/articles/${article.id}`, update: `/updates/${update.id}`, collection: `/collections/${top}?articles=delete` }[kind]!;
    const transaction = vi.spyOn(w.app.get(Database), 'transaction').mockRejectedValueOnce(Object.assign(new DatabaseError('deadlock detected', 0, 'error'), { code: '40P01' }));
    await w.ok('DELETE', path);
    expect(transaction).toHaveBeenCalledTimes(2);
    expect((await w.send('DELETE', path)).status).toBe(404);
  });
});
