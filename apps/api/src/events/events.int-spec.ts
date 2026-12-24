import type { NestExpressApplication } from '@nestjs/platform-express';
import type { FlowProgress, IdentifyAnswer, SdkEvent } from '@fnara/contracts';
import { Client } from 'pg';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { onlyLocal, signUp } from '../testing/local-stack.js';
import { captureLogs, startApp, withToken } from '../testing/test-app.js';
import { EventWriter } from './event-writer.js';
import { saveTraitNames } from './names.js';

// From a request of the SDK to the rows it leaves. Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const run = crypto.randomUUID();
const project = crypto.randomUUID();
const otherProject = crypto.randomUUID();
const [tour, checklist, survey, foreign, article] = Array.from({ length: 5 }, () => crypto.randomUUID()) as [string, string, string, string, string];
const SITE = 'https://app.example.com';

const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let editor: { id: string; token: string };

beforeAll(async () => {
  await admin.connect();
  await admin.query('insert into projects (id, name) values ($1, $3), ($2, $3)', [project, otherProject, run]);
  for (const id of [project, otherProject]) {
    await admin.query(`insert into project_keys (project_id, kind, value) values ($1, 'public', $2)`, [id, `pk_${id}`]);
    await admin.query('insert into allowed_origins values ($1, $2)', [id, SITE]);
  }
  editor = await signUp(env, `editor-${run}@example.com`);
  await admin.query(`insert into memberships values ($1, $2, 'editor')`, [project, editor.id]);
  await addGuide(tour);
  await addGuide(checklist, 'checklist');
  await addGuide(survey, 'survey');
  await addGuide(foreign, 'tour', otherProject);
  await admin.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'article', 'Article', '{}')`, [article, project]);
  await admin.query('insert into articles (id, project_id) values ($1, $2)', [article, project]);
  ({ app, call } = await startApp(env));
});
beforeEach(async () => {
  await app.get(EventWriter).flush();
  for (const table of ['events', 'end_users', 'event_definitions', 'attribute_definitions']) await admin.query(`delete from ${table} where project_id = any($1)`, [[project, otherProject]]);
});
afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where id = $1', [editor?.id]);
  await admin.end();
});

async function addGuide(id: string, type = 'tour', owner = project): Promise<string> {
  await admin.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'guide', 'Guide', '{}')`, [id, owner]);
  await admin.query('insert into flows (id, project_id, type) values ($1, $2, $3)', [id, owner, type]);
  return id;
}

type Person = { type: 'anonymous' | 'known'; id: string };
const laptop: Person = { type: 'anonymous', id: 'laptop' };
const ann: Person = { type: 'known', id: 'ann' };
const START = Date.now() - 3_600_000;
let clock = 0;
/** Each event is a second after the one before. */
const event = (type: string, extra: object = {}) => ({ id: crypto.randomUUID(), release: 3, at: START + ++clock * 1_000, type, ...extra });
const on = (flowId: string, type: string, extra: object = {}) => event(type, { flowId, ...extra });

const post = (path: string, body: object, id = project) =>
  call(`/sdk/${path}`, { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json' }, body: JSON.stringify({ projectKey: `pk_${id}`, ...body }) });
async function send(person: Person, ...events: object[]): Promise<void> {
  const response = await post('events', { person, events });
  expect([response.status, await response.json()]).toEqual([202, { accepted: events.length, refused: 0 }]);
}
async function identify(person: Person, extra: { anonymousId?: string; traits?: object } = {}): Promise<Map<string, FlowProgress>> {
  const response = await post('identify', { person, ...extra });
  expect(response.status).toBe(200);
  return new Map(((await response.json()) as IdentifyAnswer).progress.map((progress) => [progress.flowId, progress]));
}
const flush = () => app.get(EventWriter).flush();
const rows = async <T extends object>(text: string, id = project) => (await admin.query<T>(text, [id])).rows;
const stored = async () => rows<{ type: string; flow_id: string | null; person: string }>(
  `select e.type, e.flow_id, coalesce(u.external_id, u.anonymous_id) as person from events e join end_users u on u.id = e.end_user_id where e.project_id = $1 order by e.occurred_at, e.client_event_id`,
);

describe('events', () => {
  it('count once when the same batch comes twice, together or later', async () => {
    const batch = [on(tour, 'guide_shown'), on(tour, 'step_viewed', { stepId: 'one' }), event('custom', { name: 'paid' })];
    await Promise.all([send(ann, ...batch), send(ann, ...batch)]);
    await flush();
    await send(ann, ...batch);
    await flush();
    expect(await stored()).toHaveLength(3);
    expect((await identify(ann)).get(tour)).toMatchObject({ state: 'started', stepId: 'one', timesShown: 1 });
  });

  it('count once when two instances of the API get the batch', async () => {
    const second = await startApp(env);
    const batch = Array.from({ length: 50 }, () => on(tour, 'guide_shown'));
    const body = { person: ann, events: batch };
    try {
      await Promise.all([send(ann, ...batch), second.call('/sdk/events', { method: 'POST', headers: { origin: SITE, 'content-type': 'application/json' }, body: JSON.stringify({ projectKey: `pk_${project}`, ...body }) })]);
      await Promise.all([flush(), second.app.get(EventWriter).flush()]);
      // A deadlock or a lock that took too long is tried again.
      await vi.waitFor(async () => expect((await identify(ann)).get(tour)?.timesShown).toBe(50), 5_000);
    } finally {
      await second.app.close();
    }
  });

  it('with an unknown guide do not take the others down', async () => {
    const ids = [crypto.randomUUID(), 'not-a-uuid', foreign, tour.toUpperCase()];
    await send(ann, ...ids.map((id) => on(id, 'guide_shown')), event('article_viewed', { articleId: 'gone' }), event('article_viewed', { articleId: article }));
    await flush();
    const byFlow = await rows<{ flow_id: string | null; article_id: string | null; count: number }>(
      'select flow_id, article_id, count(*)::int from events where project_id = $1 group by 1, 2 order by 1 nulls last, 2 nulls last',
    );
    expect(byFlow).toEqual([
      { flow_id: tour, article_id: null, count: 1 },
      { flow_id: null, article_id: article, count: 1 },
      { flow_id: null, article_id: null, count: 4 },
    ]);
    expect([...(await identify(ann)).keys()]).toEqual([tour]);
  });

  it('do not wait for the deletion of another project', async () => {
    await admin.query('begin');
    try {
      await admin.query('delete from projects where id = $1', [otherProject]);
      app.get(EventWriter).add([otherProject, project].map((projectId) => ({ projectId, person: ann, event: event('custom', { name: 'Order placed' }) as SdkEvent })));
      // Its guides are locked as well.
      app.get(EventWriter).add([{ projectId: otherProject, person: ann, event: on(foreign, 'guide_shown') as SdkEvent }]);
      await flush();
      expect(await stored()).toHaveLength(1);
    } finally {
      await admin.query('rollback');
    }
  });

  it('and people of a project that is being deleted do not keep the others waiting', async () => {
    const started = Date.now();
    await admin.query('begin');
    try {
      await admin.query('delete from projects where id = $1', [otherProject]);
      // More than the pool has connections.
      const refused = Array.from({ length: 30 }, (_, i) => post('identify', { person: { type: 'known', id: `p${i}` }, anonymousId: `a${i}`, traits: { plan: 'pro' } }, otherProject));
      await identify(ann, { traits: { plan: 'pro' } });
      expect(new Set((await Promise.all(refused)).map((response) => response.status))).toEqual(new Set([404]));
      // The deletion can also start between the two steps of `identify`.
      await saveTraitNames(app.get(Database), otherProject, { plan: 'pro' });
      expect(Date.now() - started).toBeLessThan(2_000);
    } finally {
      await admin.query('rollback');
    }
    expect(await rows('select name from attribute_definitions where project_id = $1')).toEqual([{ name: 'plan' }]);
    expect(await rows('select name from attribute_definitions where project_id = $1', otherProject)).toEqual([]);
  });

  it('of a deleted project do not take the others down', async () => {
    const gone = crypto.randomUUID();
    const waiting = [gone, project].map((projectId) => ({ projectId, person: ann, event: event('custom', { name: 'a' }) }));
    app.get(EventWriter).add(waiting as never);
    await flush();
    expect(await stored()).toHaveLength(1);
  });

  it('keep every field', async () => {
    await send(
      ann,
      on(tour, 'guide_lost', { stepId: 'step' }),
      on(tour, 'hotspot_opened', { hotspotId: 'spot' }),
      on(tour, 'resource_clicked', { sectionId: 'section', itemId: 'item' }),
      event('custom', { name: 'paid' }),
    );
    await flush();
    expect(await rows('select type, part_id, item_id, name, release_number from events where project_id = $1 order by type')).toEqual([
      { type: 'guide_lost', part_id: 'step', item_id: null, name: null, release_number: 3 },
      { type: 'hotspot_opened', part_id: 'spot', item_id: null, name: null, release_number: 3 },
      { type: 'resource_clicked', part_id: 'section', item_id: 'item', name: null, release_number: 3 },
      { type: 'custom', part_id: null, item_id: null, name: 'paid', release_number: 3 },
    ]);
    expect(await rows('select name from event_definitions where project_id = $1')).toEqual([{ name: 'paid' }]);
  });
});

describe('progress', () => {
  it('stays finished', async () => {
    await send(ann, on(tour, 'guide_dismissed'));
    await flush();
    expect((await identify(ann)).get(tour)?.state).toBe('dismissed');
    await send(ann, on(tour, 'guide_shown'));
    await flush();
    expect((await identify(ann)).get(tour)?.state).toBe('dismissed');
    await send(ann, on(tour, 'guide_completed'));
    await flush();
    await send(ann, on(tour, 'guide_shown'), on(tour, 'guide_dismissed'));
    expect((await identify(ann)).get(tour)?.state).toBe('completed');
  });

  it('keeps the latest step when an older one arrives late, and collects checklist items', async () => {
    const [first, second] = [on(tour, 'step_viewed', { stepId: 'one' }), on(tour, 'step_viewed', { stepId: 'two' })];
    await send(ann, second, on(checklist, 'checklist_item_completed', { itemId: 'a' }));
    await flush();
    await send(ann, first, on(checklist, 'checklist_item_completed', { itemId: 'b' }), on(checklist, 'checklist_item_completed', { itemId: 'a' }));
    const progress = await identify(ann);
    expect(progress.get(tour)?.stepId).toBe('two');
    expect(progress.get(checklist)?.completedItems.sort()).toEqual(['a', 'b']);
  });
});

describe('survey answers', () => {
  const answers = () =>
    rows(`select r.completed_at is not null as completed, a.question_id, a.answer from survey_responses r join survey_answers a on a.response_id = r.id where r.project_id = $1 order by 1, 2`);

  it('collect in one response, the last answer counts, and completing closes it', async () => {
    await send(ann, on(survey, 'survey_answered', { questionId: 'nps', answer: 3 }));
    await flush();
    await send(ann, on(survey, 'survey_answered', { questionId: 'nps', answer: 9 }), on(survey, 'survey_answered', { questionId: 'why', answer: ['a', 'b'] }), on(survey, 'guide_completed'));
    await flush();
    await send(ann, on(survey, 'survey_answered', { questionId: 'nps', answer: 10 }), on(tour, 'survey_answered', { questionId: 'nps', answer: 1 }));
    await flush();
    expect(await answers()).toEqual([
      { completed: false, question_id: 'nps', answer: 10 },
      { completed: true, question_id: 'nps', answer: 9 },
      { completed: true, question_id: 'why', answer: ['a', 'b'] },
    ]);
  });

  it('of an anonymous person join the open response of the known one', async () => {
    await send(ann, on(survey, 'survey_answered', { questionId: 'nps', answer: 3 }), on(survey, 'survey_answered', { questionId: 'why', answer: 'x' }));
    await send(laptop, on(survey, 'survey_answered', { questionId: 'nps', answer: 9 }));
    await identify(ann, { anonymousId: laptop.id });
    expect(await answers()).toEqual([
      { completed: false, question_id: 'nps', answer: 9 },
      { completed: false, question_id: 'why', answer: 'x' },
    ]);
  });
});

describe('identify', () => {
  it('shows on a phone what was finished on a laptop, before and after signing in there', async () => {
    // Not signed in yet. Nothing waits for the write, like in a browser.
    await send(laptop, on(tour, 'guide_shown'), on(tour, 'guide_completed'));
    expect((await identify(ann, { anonymousId: laptop.id })).get(tour)?.state).toBe('completed');
    await send(ann, on(checklist, 'guide_completed'));

    const onPhone = await identify(ann, { anonymousId: 'phone' });
    expect([onPhone.get(tour)?.state, onPhone.get(checklist)?.state]).toEqual(['completed', 'completed']);
  });

  it('keeps the furthest progress when both people have some, and moves the events', async () => {
    await send(ann, on(tour, 'guide_shown'), on(tour, 'guide_completed'), on(checklist, 'guide_shown'));
    await send(laptop, on(tour, 'guide_shown'), on(checklist, 'guide_dismissed'));
    const progress = await identify(ann, { anonymousId: laptop.id });
    expect(progress.get(tour)).toMatchObject({ state: 'completed', timesShown: 2 });
    expect(progress.get(checklist)?.state).toBe('dismissed');
    expect(new Set((await stored()).map((e) => e.person))).toEqual(new Set(['ann']));
  });

  it('gives events that arrive after it to the known person', async () => {
    await identify(ann, { anonymousId: laptop.id });
    await send(laptop, on(tour, 'guide_completed'));
    expect((await identify(ann)).get(tour)?.state).toBe('completed');
    expect((await stored()).map((e) => e.person)).toEqual(['ann']);
    expect(await rows('select external_id from end_users where project_id = $1 and merged_into is null')).toEqual([{ external_id: 'ann' }]);
  });

  it('loses nothing when events and identify run at the same time', async () => {
    for (let round = 0; round < 20; round++) {
      const browser: Person = { type: 'anonymous', id: `browser-${round}` };
      await Promise.all([send(browser, on(tour, 'guide_shown')), flush(), identify(ann, { anonymousId: browser.id })]);
    }
    await flush();
    await vi.waitFor(async () => expect((await identify(ann)).get(tour)?.timesShown).toBe(20), 5_000);
    expect(new Set((await stored()).map((e) => e.person))).toEqual(new Set(['ann']));
  });

  it('merges an anonymous person once: the next one to sign in there gets nothing of theirs', async () => {
    await send(laptop, on(tour, 'guide_completed'));
    await identify(ann, { anonymousId: laptop.id });
    expect((await identify({ type: 'known', id: 'bob' }, { anonymousId: laptop.id })).size).toBe(0);
    expect((await identify(ann)).size).toBe(1);
  });

  it('keeps people of two projects apart', async () => {
    await send(ann, on(tour, 'guide_completed'));
    await flush();
    const response = await post('identify', { person: ann }, otherProject);
    expect(await response.json()).toEqual({ progress: [] });
  });

  it('stores traits and their names', async () => {
    await identify(ann, { traits: { plan: 'free', seats: 3, trial: true, since: '2026-12-01', gone: null } });
    await identify(ann, { traits: { plan: 'pro', trial: null, since: 'unknown' } });
    expect(await rows('select traits from end_users where project_id = $1')).toEqual([{ traits: { plan: 'pro', seats: 3, since: 'unknown' } }]);
    expect(await rows('select name, type from attribute_definitions where project_id = $1 order by name')).toEqual([
      { name: 'plan', type: 'text' },
      { name: 'seats', type: 'number' },
      { name: 'since', type: 'text' },
      { name: 'trial', type: 'boolean' },
    ]);
  });
});

describe('deleting a guide while people who saw it sign in', () => {
  const deleteGuide = async (id: string) => (await call(`/v1/projects/${project}/guides/${id}`, { method: 'DELETE', ...withToken(editor.token) })).status;
  /** Waits until another connection waits for this one, and gives its process id. */
  const blockedBy = (pid: number) =>
    vi.waitFor(async () => {
      const { rows } = await admin.query<{ pid: number }>('select distinct pid from pg_locks where not granted and $1 = any(pg_blocking_pids(pid))', [pid]);
      expect(rows).toHaveLength(1);
      return rows[0]!.pid;
    }, 4_000);
  const adminPid = async () => (await admin.query<{ pid: number }>('select pg_backend_pid() as pid')).rows[0]!.pid;
  afterEach(() => admin.query('rollback'));

  it('answers both when the sign-in comes in the middle of the delete, without a deadlock', async () => {
    const guide = await addGuide(crypto.randomUUID());
    await send(ann, on(guide, 'guide_shown'));
    await flush();
    await send(laptop, on(guide, 'guide_shown'), on(tour, 'guide_shown'));
    await flush();
    const logs = captureLogs();
    try {
      // The delete has the guide, and stops at the progress of Ann.
      await admin.query('begin');
      await admin.query(`select 1 from flow_progress f join end_users u on u.id = f.end_user_id where f.flow_id = $1 and u.external_id = 'ann' for update of f`, [guide]);
      const deleted = deleteGuide(guide);
      const signedIn = blockedBy(await adminPid()).then(async (deletePid) => {
        const progress = identify({ type: 'known', id: 'bob' }, { anonymousId: laptop.id });
        await blockedBy(deletePid);
        await admin.query('commit');
        return progress;
      });
      const [progress, status] = await Promise.all([signedIn, deleted]);
      expect([status, [...progress.keys()]]).toEqual([204, [tour]]);
      expect(logs.text()).not.toMatch(/deadlock|40P01/);
    } finally {
      logs.stop();
    }
  });

  it('waits for a delete that takes longer than a lock may take', async () => {
    const guide = await addGuide(crypto.randomUUID());
    await send(laptop, on(guide, 'guide_shown'), on(tour, 'guide_shown'));
    await flush();
    await admin.query('begin');
    await admin.query('delete from content_items where id = $1', [guide]);
    const signedIn = identify(ann, { anonymousId: laptop.id, traits: { plan: 'pro' } });
    const [progress] = await Promise.all([signedIn, new Promise((done) => setTimeout(done, 5_500)).then(() => admin.query('commit'))]);
    expect([...progress.keys()]).toEqual([tour]);
    expect(await rows('select traits from end_users where project_id = $1 and external_id is not null')).toEqual([{ traits: { plan: 'pro' } }]);
  }, 20_000);

  it('answers everybody when many do it at once', async () => {
    const guides: string[] = [];
    while (guides.length < 20) guides.push(await addGuide(crypto.randomUUID()));
    const people = Array.from({ length: 20 }, (_, i) => `visitor-${i}`);
    for (const id of people) await send({ type: 'anonymous', id }, on(tour, 'guide_shown'), ...guides.map((guide) => on(guide, 'guide_shown')));
    await flush();
    const [deleted, progress] = await Promise.all([
      Promise.all(guides.map(deleteGuide)),
      Promise.all(people.map((id) => identify({ type: 'known', id }, { anonymousId: id }))),
    ]);
    expect(new Set(deleted)).toEqual(new Set([204]));
    expect(progress.every((flows) => flows.has(tour))).toBe(true);
    expect(await rows('select count(*)::int from flow_progress where project_id = $1')).toEqual([{ count: people.length }]);
  }, 20_000);
});
