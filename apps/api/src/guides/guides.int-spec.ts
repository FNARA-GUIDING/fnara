import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody, Folder, Guide, GuideHistoryEntry, GuideListItem, GuideSummary, GuideVersion } from '@fnara/contracts';
import { Client } from 'pg';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { saveEvents } from '../events/save-events.js';
import { onlyLocal, signUp as signUpWith } from '../testing/local-stack.js';
import { startApp } from '../testing/test-app.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const admin = new Client({ connectionString: process.env.DATABASE_URL });
const run = crypto.randomUUID();
const signUp = (name: string) => signUpWith(env, `${name}-${run}@example.com`);
const project = crypto.randomUUID();
const otherProject = crypto.randomUUID();
type Person = Awaited<ReturnType<typeof signUp>>;
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let sam: Person;
let kim: Person;

beforeAll(async () => {
  await admin.connect();
  [sam, kim] = await Promise.all([signUp('sam'), signUp('kim')]);
  await admin.query(`update accounts set name = case id when $1 then 'Sam' else 'Kim' end where id in ($1, $2)`, [sam.id, kim.id]);
  await admin.query('insert into projects (id, name) values ($1, $3), ($2, $3)', [project, otherProject, run]);
  await admin.query(`insert into memberships values ($1, $3, 'owner'), ($1, $4, 'editor'), ($2, $4, 'owner')`, [project, otherProject, sam.id, kim.id]);
  ({ app, call } = await startApp(env));
});

afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

async function send<T>(method: string, path: string, body?: unknown, { as = sam, inside = project } = {}) {
  const response = await call(`/v1/projects/${inside}${path}`, {
    method,
    headers: { authorization: `Bearer ${as.token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const text = await response.text();
  return { status: response.status, body: (text ? JSON.parse(text) : undefined) as T };
}

/** The answer, when the call worked. */
async function ok<T>(...args: Parameters<typeof send>): Promise<T> {
  const { status, body } = await send<T>(...args);
  if (status >= 300) throw new Error(`${status} ${JSON.stringify(body)}`);
  return body;
}
const refusal = (...args: Parameters<typeof send>) => send<ApiErrorBody>(...args);

const create = <T extends Guide['type']>(type: T, name = 'Guide', more = {}) => ok<Extract<Guide, { type: T }>>('POST', '/guides', { type, name, ...more });
const get = <G extends Guide>(guide: G) => ok<G>('GET', `/guides/${guide.id}`);

/** Straight into the database, also what publishing would refuse. Publishing has tests of its own (`releases.int-spec.ts`). */
async function publish({ id }: Guide, by = sam) {
  await admin.query(
    `with version as (
       insert into content_versions (project_id, item_id, number, body, draft_revision, published_by)
       select project_id, id, 1 + (select count(*) from content_versions where item_id = i.id), draft, draft_revision, $2 from content_items i where id = $1
       returning id
     ) update content_items set stage = 'published', live_version_id = version.id from version where content_items.id = $1`,
    [id, by.id],
  );
}
async function live({ id }: Guide) {
  const { rows } = await admin.query<{ stage: string; version: string; body: unknown }>(
    'select i.stage, v.id as version, v.body from content_items i join content_versions v on v.id = i.live_version_id where i.id = $1',
    [id],
  );
  return rows[0];
}

type Tour = Extract<Guide, { type: 'tour' }>;
const withTitle = (guide: Tour, text: string) => {
  const draft = structuredClone(guide.draft);
  draft.content.steps[0]!.blocks[0] = { type: 'heading', id: 'title', text };
  return draft;
};
const save = (guide: Tour, title: string) => ok<Tour>('PUT', `/guides/${guide.id}/draft`, { revision: guide.revision, draft: withTitle(guide, title) });

describe('a guide', () => {
  it.each(['tour', 'checklist', 'announcement', 'hotspot', 'survey', 'resource_center'] as const)('is made from a type, and can be saved back: %s', async (type) => {
    const guide = await create(type, '  My guide ');
    expect(guide).toMatchObject({ name: 'My guide', type, stage: 'draft', folderId: null, revision: 1, savedBy: 'Sam', hasUnpublishedChanges: false });
    expect(await get(guide)).toEqual(guide);
    const saved = await ok<Guide>('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: guide.draft });
    expect(saved).toMatchObject({ revision: 2, draft: guide.draft });
  });

  it('is renamed without touching the draft', async () => {
    const guide = await create('tour');
    expect(await ok('PATCH', `/guides/${guide.id}`, { name: 'New name' })).toEqual({ ...guide, name: 'New name' });
    expect(await refusal('PATCH', `/guides/${guide.id}`, { name: ' ' })).toMatchObject({ status: 400, body: { fields: [{ path: 'name' }] } });
  });

  it('is copied as a draft, without its history', async () => {
    const folder = await ok<Folder>('POST', '/folders', { name: 'Copies' });
    const guide = await save(await create('tour', 'Original', { folderId: folder.id }), 'Changed');
    await publish(guide);
    const copy = await ok<Guide>('POST', `/guides/${guide.id}/duplicate`, undefined, { as: kim });
    expect(copy).toMatchObject({ name: 'Original (copy)', stage: 'draft', folderId: folder.id, revision: 1, savedBy: 'Kim', draft: guide.draft });
    expect(copy.id).not.toBe(guide.id);
    expect(await ok('GET', `/guides/${copy.id}/versions`)).toEqual([]);
  });

  it('is unknown in another project, whatever is asked', async () => {
    const guide = await create('tour');
    await publish(guide);
    const save = { revision: 1, draft: guide.draft };
    for (const [method, path, body] of [
      ['GET', ''], ['PATCH', '', { name: 'Mine' }], ['DELETE', ''], ['PUT', '/draft', save], ['POST', '/duplicate'], ['POST', '/pause'], ['POST', '/resume'],
      ['POST', '/unpublish'], ['POST', '/archive'], ['POST', '/unarchive'], ['GET', '/changes'], ['GET', '/versions'], ['POST', '/versions/1/restore', { revision: 1 }],
      ['POST', '/discard', { revision: 1 }],
    ] as [string, string, unknown?][]) {
      const answer = await refusal(method, `/guides/${guide.id}${path}`, body, { as: kim, inside: otherProject });
      expect({ method, path, status: answer.status }).toEqual({ method, path, status: 404 });
    }
    expect(await ok('GET', '/guides', undefined, { as: kim, inside: otherProject })).toEqual([]);
    expect(await get(guide)).toMatchObject({ name: 'Guide', stage: 'published', revision: 1 });
  });
});

describe('the list', () => {
  it('filters by name, type, stage and folder, last saved first', async () => {
    const folder = await ok<Folder>('POST', '/folders', { name: 'List' });
    const tour = await create('tour', 'List 100% Tour');
    const survey = await create('survey', 'List Survey', { folderId: folder.id });
    const paused = await create('tour', 'List paused');
    await publish(paused);
    await ok('POST', `/guides/${paused.id}/pause`);
    const find = async (query: string) => (await ok<GuideSummary[]>('GET', `/guides?${query}`)).map((guide) => guide.id);

    expect(await find('search=list')).toEqual([paused.id, survey.id, tour.id]);
    await save(tour, 'Newer');
    expect(await find('search=list')).toEqual([tour.id, paused.id, survey.id]);
    expect(await find('search=100%25')).toEqual([tour.id]);
    expect(await find('search=list_')).toEqual([]);
    expect(await find('search=list&type=survey')).toEqual([survey.id]);
    expect(await find('search=list&stage=paused')).toEqual([paused.id]);
    expect(await find(`folder=${folder.id.toUpperCase()}`)).toEqual([survey.id]);
    expect(await find('search=list&folder=none')).toEqual([tour.id, paused.id]);
    expect(await find('search=list&type=tour&stage=draft&folder=none')).toEqual([tour.id]);
    expect((await ok<object[]>('GET', '/guides'))[0]).not.toHaveProperty('draft');
    expect(await refusal('GET', '/guides?stage=live')).toMatchObject({ status: 400, body: { fields: [{ path: 'stage' }] } });
  });
});

describe('the draft', () => {
  it('leaves the live version as it is until someone publishes', async () => {
    const guide = await create('tour');
    await publish(guide);
    const before = await live(guide);
    expect(before).toMatchObject({ stage: 'published', body: guide.draft });

    const saved = await save(guide, 'Hello');
    expect(saved).toMatchObject({ stage: 'published', hasUnpublishedChanges: true });
    expect(await live(guide)).toEqual(before);
    expect(await ok('GET', `/guides/${guide.id}/changes`)).toEqual({ changes: ['Changed step "Hello": content'] });

    await publish(saved);
    expect(await live(guide)).toMatchObject({ body: saved.draft });
    expect(await get(guide)).toMatchObject({ hasUnpublishedChanges: false });
    expect(await ok('GET', `/guides/${guide.id}/changes`)).toEqual({ changes: [] });
  });

  it('refuses a save on an old revision, and says who was first', async () => {
    const guide = await create('tour');
    const kims = await ok<Guide>('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: withTitle(guide, 'By Kim') }, { as: kim });
    const late = await refusal('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: withTitle(guide, 'By Sam') });
    expect(late).toEqual({
      status: 409,
      body: { code: 'conflict', message: 'Kim saved this guide after you opened it. Reload to get the latest version.', fields: [] },
    });
    expect(await get(guide)).toEqual(kims);
  });

  it('keeps one of many saves at the same moment', async () => {
    const guide = await create('tour');
    const answers = await Promise.all(
      Array.from({ length: 8 }, (_, i) => send<Tour>('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: withTitle(guide, `Save ${i}`) })),
    );
    const won = answers.filter(({ status }) => status === 200);
    expect(won).toHaveLength(1);
    expect(answers.filter(({ status }) => status === 409)).toHaveLength(7);
    expect(await get(guide)).toEqual(won[0]!.body);
  });

  it('may be unfinished, but not of a wrong shape', async () => {
    const guide = await create('tour');
    const empty = { ...guide.draft, content: { ...guide.draft.content, steps: [] } };
    expect(await ok<Guide>('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: empty })).toMatchObject({ draft: empty });
    const wrong = { ...empty, content: { ...empty.content, showBack: 'yes' } };
    expect(await refusal('PUT', `/guides/${guide.id}/draft`, { revision: 2, draft: wrong })).toMatchObject({
      status: 400,
      body: { code: 'invalid_input', fields: [{ path: 'draft.content.showBack' }] },
    });
    expect(await get(guide)).toMatchObject({ revision: 2 });
  });

  it.each(['a\ud83d', 'a\0b'])('names the text that cannot be stored: %j', async (text) => {
    const guide = await create('tour');
    expect(await refusal('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft: withTitle(guide, text) })).toMatchObject({
      status: 400,
      body: { code: 'invalid_input', fields: [{ path: 'draft.content.steps.0.blocks.0.text' }] },
    });
    expect(await get(guide)).toEqual(guide);
  });

  it.each(['a\ud83d', 'a\0b'])('refuses the name %j, which cannot be stored', async (name) => {
    const refused = { status: 400, body: { code: 'invalid_input', fields: [{ path: 'name' }] } };
    expect(await refusal('POST', '/guides', { type: 'tour', name })).toMatchObject(refused);
    expect(await refusal('POST', '/folders', { name })).toMatchObject(refused);
  });

  it('refuses a very long page pattern at once', async () => {
    const guide = await create('tour');
    const value = '('.repeat(40_000) + ')'.repeat(40_000);
    const draft = { ...guide.draft, targeting: { ...guide.draft.targeting, pages: [{ op: 'url_matches', value, join: 'and' }] } };
    const start = performance.now();
    expect(await refusal('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft })).toMatchObject({
      status: 400,
      body: { fields: [{ path: 'draft.targeting.pages.0.value' }] },
    });
    expect(performance.now() - start).toBeLessThan(2000);
  });

  it('refuses a revision that is too large', async () => {
    const guide = await create('tour');
    await publish(guide);
    const tooLarge = { status: 400, body: { fields: [{ path: 'revision' }] } };
    expect(await refusal('PUT', `/guides/${guide.id}/draft`, { revision: 99_999_999_999, draft: guide.draft })).toMatchObject(tooLarge);
    expect(await refusal('POST', `/guides/${guide.id}/versions/1/restore`, { revision: 99_999_999_999 })).toMatchObject(tooLarge);
  });

  it('refuses an unknown field of any depth', async () => {
    const guide = await create('tour');
    const response = await call(`/v1/projects/${project}/guides/${guide.id}/draft`, {
      method: 'PUT',
      headers: { authorization: `Bearer ${sam.token}`, 'content-type': 'application/json' },
      body: `{"revision":1,"draft":{"deep":${'['.repeat(20_000)}${']'.repeat(20_000)}}}`,
    });
    expect(response.status).toBe(400);
  });

  it('may be long, while other bodies may not', async () => {
    const guide = await create('tour');
    const [step] = guide.draft.content.steps;
    const steps = Array.from({ length: 40 }, (_, i) => ({ ...step!, id: `step-${i}`, blocks: [...step!.blocks, { type: 'text', id: 'long', text: 'x'.repeat(4000) }] }));
    const draft = { ...guide.draft, content: { ...guide.draft.content, steps } };
    expect((await send('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft })).status).toBe(200);
    expect((await send('PUT', `/guides/${guide.id}/draft`, { revision: 2, draft: { x: 'x'.repeat(1_100_000) } })).status).toBe(413);
    expect((await send('POST', '/guides', { type: 'tour', name: 'x'.repeat(200_000) })).status).toBe(413);
  });
});

describe('the list', () => {
  const row = async ({ id }: Guide) => (await ok<GuideListItem[]>('GET', '/guides')).find((guide) => guide.id === id);
  /** The events of a new person, as the SDK sends them. */
  const saw = async (guide: Guide, state: 'started' | 'completed' | 'dismissed') => {
    const person = { type: 'anonymous' as const, id: crypto.randomUUID() };
    const types = ['guide_shown' as const, ...(state === 'started' ? [] : [`guide_${state}` as const])];
    const events = types.map((type) => ({ projectId: project, person, event: { id: crypto.randomUUID(), release: 1, at: Date.now(), type, flowId: guide.id } }));
    await app.get(Database).transaction((tx) => saveEvents(tx, events));
  };

  it('counts the people who saw and completed each guide', async () => {
    const [seen, unseen] = [await create('tour'), await create('tour')];
    for (const state of ['started', 'completed', 'dismissed', 'completed'] as const) await saw(seen, state);
    expect(await row(seen)).toMatchObject({ seen: 4, completed: 2 });
    expect(await row(unseen)).toMatchObject({ seen: 0, completed: 0 });
  });

  it('tells when a live guide points at an element that is easy to lose, and when it starts', async () => {
    const guide = await create('tour');
    const draft = structuredClone(guide.draft);
    draft.targeting.startsAt = '2027-03-01T09:00:00Z';
    draft.content.steps[0]!.element = { selectors: [{ kind: 'css', value: 'main > div' }], grade: 'fragile' };
    const saved = await ok<Tour>('PUT', `/guides/${guide.id}/draft`, { revision: 1, draft });
    expect(await row(guide)).toMatchObject({ hardToFind: false, startsAt: null });
    await publish(saved);
    expect(await row(guide)).toMatchObject({ hardToFind: true, startsAt: '2027-03-01T09:00:00Z' });
    await ok('POST', `/guides/${guide.id}/pause`);
    expect(await row(guide)).toMatchObject({ hardToFind: false });
  });
});

describe('versions', () => {
  it('list who published them, and are copied into the draft', async () => {
    const first = await create('tour');
    await publish(first);
    const second = await save(first, 'Second');
    await publish(second, kim);
    const versions = await ok<GuideVersion[]>('GET', `/guides/${first.id}/versions`);
    expect(versions).toMatchObject([
      { number: 2, isLive: true, publishedBy: 'Kim' },
      { number: 1, isLive: false, publishedBy: 'Sam' },
    ]);
    expect(Date.parse(versions[0]!.publishedAt)).toBeGreaterThan(Date.now() - 60_000);
    const before = await live(first);

    expect((await refusal('POST', `/guides/${first.id}/versions/1/restore`, { revision: 1 })).body.message).toMatch(/^Sam saved this guide/);
    expect((await refusal('POST', `/guides/${first.id}/versions/3/restore`, { revision: 2 })).status).toBe(404);
    const restored = await ok<Guide>('POST', `/guides/${first.id}/versions/1/restore`, { revision: 2 }, { as: kim });
    expect(restored).toMatchObject({ draft: first.draft, revision: 3, savedBy: 'Kim', hasUnpublishedChanges: true });
    expect(await live(first)).toEqual(before);
    expect(await ok('GET', `/guides/${first.id}/versions`)).toEqual(versions);
  });

  it('put back what is live, and then nothing waits', async () => {
    const first = await create('tour');
    expect((await refusal('POST', `/guides/${first.id}/discard`, { revision: 1 })).status).toBe(409);
    await publish(first);
    await save(first, 'Second');
    const waiting = () => ok<{ count: number }>('GET', '/changes');
    const before = (await waiting()).count;

    expect((await refusal('POST', `/guides/${first.id}/discard`, { revision: 1 })).body.message).toMatch(/^Sam saved this guide/);
    const discarded = await ok<Extract<Guide, { type: 'tour' }>>('POST', `/guides/${first.id}/discard`, { revision: 2 }, { as: kim });
    expect(discarded).toMatchObject({ draft: first.draft, revision: 3, savedBy: 'Kim', hasUnpublishedChanges: false });
    expect((await waiting()).count).toBe(before - 1);
    expect(await ok('GET', `/guides/${first.id}/changes`)).toEqual({ changes: [] });
    expect(await refusal('POST', `/guides/${first.id}/discard`, { revision: 3 })).toMatchObject({ status: 409, body: { message: 'This guide has no changes to discard. They may have been published already.' } });
    // The next save waits again.
    expect(await save(discarded, 'Third')).toMatchObject({ hasUnpublishedChanges: true });
  });

  it('wait again when an old version is restored after a discard, and refuse a discard when archived', async () => {
    const first = await create('tour');
    await publish(first);
    await save(first, 'Second');
    await ok('POST', `/guides/${first.id}/discard`, { revision: 2 });
    expect(await ok('POST', `/guides/${first.id}/versions/1/restore`, { revision: 3 })).toMatchObject({ hasUnpublishedChanges: true });
    await ok('POST', `/guides/${first.id}/archive`);
    expect((await refusal('POST', `/guides/${first.id}/discard`, { revision: 4 })).status).toBe(409);
  });

  it('say what each one changed', async () => {
    const first = await create('tour');
    await publish(first);
    await publish(await save(first, 'Second'));
    const versions = await ok<GuideHistoryEntry[]>('GET', `/guides/${first.id}/versions`);
    expect(versions.map(({ changes }) => changes)).toEqual([['Changed step "Second": content'], ['Published for the first time']]);
  });

  it('say that a new guide goes live for the first time', async () => {
    const guide = await create('survey');
    expect(await ok('GET', `/guides/${guide.id}/changes`)).toEqual({ changes: ['Goes live for the first time'] });
  });
});

describe('the stage', () => {
  const act = async (guide: Guide, action: string) => (await ok<Guide>('POST', `/guides/${guide.id}/${action}`)).stage;

  it('changes without losing the live version', async () => {
    const guide = await create('tour');
    await publish(guide);
    const { version } = (await live(guide))!;
    for (const [action, stage] of [['pause', 'paused'], ['resume', 'published'], ['archive', 'archived'], ['unarchive', 'paused']] as const) {
      expect(await act(guide, action)).toBe(stage);
      expect(await live(guide)).toMatchObject({ stage, version });
    }
  });

  it('goes back to a draft when unpublished, with its history', async () => {
    const guide = await create('tour');
    await publish(guide);
    expect(await ok<Guide>('POST', `/guides/${guide.id}/unpublish`)).toMatchObject({ stage: 'draft', hasUnpublishedChanges: false });
    expect(await live(guide)).toBeUndefined();
    expect(await ok('GET', `/guides/${guide.id}/versions`)).toMatchObject([{ number: 1, isLive: false }]);
  });

  it('refuses what makes no sense', async () => {
    const guide = await create('tour');
    for (const action of ['pause', 'resume', 'unpublish', 'unarchive']) expect((await refusal('POST', `/guides/${guide.id}/${action}`)).status).toBe(409);
    expect(await act(guide, 'archive')).toBe('archived');
    expect((await refusal('POST', `/guides/${guide.id}/archive`)).status).toBe(409);
    expect(await act(guide, 'unarchive')).toBe('draft');
  });
});

describe('deleting', () => {
  const button = (flowId: string) => ({ type: 'button' as const, id: 'go', label: 'Go', style: 'primary' as const, action: { type: 'start_flow' as const, flowId } });
  const startFrom = (guide: Tour, flowId: string) => {
    const draft = structuredClone(guide.draft);
    draft.content.steps[0]!.blocks.push(button(flowId));
    return ok<Tour>('PUT', `/guides/${guide.id}/draft`, { revision: guide.revision, draft });
  };

  it('removes a guide, live or not, with its versions', async () => {
    const guide = await create('tour');
    await publish(guide);
    expect((await send('DELETE', `/guides/${guide.id}`)).status).toBe(204);
    expect((await refusal('GET', `/guides/${guide.id}`)).status).toBe(404);
    expect((await admin.query('select id from content_versions where item_id = $1', [guide.id])).rows).toEqual([]);
  });

  it('is refused while another guide starts this one, in its draft or live', async () => {
    const target = await create('tour', 'Target');
    const starter = await create('tour', 'Starter');
    const remove = () => refusal('DELETE', `/guides/${target.id}`);
    const linked = await startFrom(starter, target.id);
    expect(await remove()).toMatchObject({ status: 409, body: { code: 'conflict', message: expect.stringContaining('started by "Starter".') as string } });

    // The link is gone from the draft, but people still see it.
    await publish(linked);
    const unlinked = await ok<Tour>('PUT', `/guides/${starter.id}/draft`, { revision: linked.revision, draft: starter.draft });
    expect((await remove()).status).toBe(409);
    expect(await get(target)).toEqual(target);

    // Only the history has it now.
    await publish(unlinked);
    expect((await remove()).status).toBe(204);
  });

  it('names checklists and the resource center too, and not the guide itself', async () => {
    const target = await create('tour', 'Target');
    await startFrom(target, target.id);
    const checklist = await create('checklist', 'Tasks');
    checklist.draft.content.items[0]!.doneWhen = { type: 'flow_completed', flowId: target.id };
    await ok('PUT', `/guides/${checklist.id}/draft`, { revision: 1, draft: checklist.draft });
    const center = await create('resource_center', 'Center');
    center.draft.content.sections = [{ type: 'flows', id: 'guides', title: 'Guides', items: [{ id: 'one', flowId: target.id, title: 'Tour' }] }];
    await ok('PUT', `/guides/${center.id}/draft`, { revision: 1, draft: center.draft });

    expect((await refusal('DELETE', `/guides/${target.id}`)).body.message).toContain('started by "Center" and "Tasks".');
    await ok('DELETE', `/guides/${checklist.id}`);
    await ok('DELETE', `/guides/${center.id}`);
    expect((await send('DELETE', `/guides/${target.id}`)).status).toBe(204);
  });
});

describe('folders', () => {
  it('hold guides, and leave them behind when deleted', async () => {
    const folder = await ok<Folder>('POST', '/folders', { name: 'Onboarding' });
    const guide = await create('tour');
    expect(await ok('PATCH', `/guides/${guide.id}`, { folderId: folder.id })).toMatchObject({ folderId: folder.id, name: 'Guide' });
    expect(await ok('PATCH', `/guides/${guide.id}`, { name: 'Other' })).toMatchObject({ folderId: folder.id });
    expect(await ok('PATCH', `/guides/${guide.id}`, { folderId: null })).toMatchObject({ folderId: null });
    await ok('PATCH', `/guides/${guide.id}`, { folderId: folder.id });

    expect(await ok('PATCH', `/folders/${folder.id}`, { name: 'First days' })).toEqual({ id: folder.id, name: 'First days' });
    expect(await ok('GET', '/folders')).toContainEqual({ id: folder.id, name: 'First days' });
    expect((await send('DELETE', `/folders/${folder.id}`)).status).toBe(204);
    expect(await get(guide)).toMatchObject({ folderId: null });
    expect((await refusal('DELETE', `/folders/${folder.id}`)).status).toBe(404);
  });

  it('have different names', async () => {
    const one = await ok<Folder>('POST', '/folders', { name: 'One' });
    await ok('POST', '/folders', { name: 'Two' });
    expect(await refusal('POST', '/folders', { name: 'Two' })).toMatchObject({ status: 409, body: { message: expect.stringContaining('already a folder') as string } });
    expect((await refusal('PATCH', `/folders/${one.id}`, { name: 'Two' })).status).toBe(409);
  });

  it('belong to one project', async () => {
    const theirs = await ok<Folder>('POST', '/folders', { name: 'Theirs' }, { as: kim, inside: otherProject });
    const guide = await create('tour');
    const wrongFolder = { status: 400, body: { fields: [{ path: 'folderId' }] } };
    expect(await refusal('PATCH', `/guides/${guide.id}`, { name: 'Lost', folderId: theirs.id })).toMatchObject(wrongFolder);
    expect(await refusal('POST', '/guides', { type: 'tour', name: 'x', folderId: theirs.id })).toMatchObject(wrongFolder);
    expect(await get(guide)).toMatchObject({ name: 'Guide' });
    expect((await refusal('PATCH', `/folders/${theirs.id}`, { name: 'Mine' })).status).toBe(404);
    expect((await refusal('DELETE', `/folders/${theirs.id}`)).status).toBe(404);
    expect(await ok<Folder[]>('GET', '/folders')).not.toContainEqual(theirs);
  });
});
