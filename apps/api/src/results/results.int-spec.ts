import type { NestExpressApplication } from '@nestjs/platform-express';
import type { FlowType, GuideListItem, GuideResults, Overview, SdkEvent, SurveyReplies } from '@fnara/contracts';
import { Client } from 'pg';
import { Database } from '../database.js';
import { loadEnv } from '../env.js';
import { People } from '../events/people.js';
import { type ReceivedEvent, saveEvents } from '../events/save-events.js';
import { STARTERS } from '../guides/starters.js';
import { onlyLocal, signUp } from '../testing/local-stack.js';
import { startApp, withToken } from '../testing/test-app.js';
import { Summarizer } from './summarizer.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const run = crypto.randomUUID();
const admin = new Client({ connectionString: process.env.DATABASE_URL });
const DAY = 86_400_000;
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let editor: { id: string; token: string };
let stranger: { id: string; token: string };
/** A new one for each test. */
let project: string;

beforeAll(async () => {
  await admin.connect();
  [editor, stranger] = await Promise.all([signUp(env, `editor-${run}@example.com`), signUp(env, `stranger-${run}@example.com`)]);
  ({ app, call } = await startApp(env));
});
beforeEach(async () => {
  project = crypto.randomUUID();
  await admin.query('insert into projects (id, name) values ($1, $2)', [project, run]);
  await admin.query(`insert into memberships values ($1, $2, 'editor')`, [project, editor.id]);
  await admin.query(`insert into project_languages (project_id, code, is_main, position) values ($1, 'en', true, 0), ($1, 'fr', false, 1), ($1, 'ar', false, 2)`, [project]);
});
afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

const step = (id: string) => ({ id, blocks: [{ type: 'heading', id: 'title', text: `The ${id}` }] });
const CONTENT = {
  tour: { steps: ['one', 'two', 'three'].map(step) },
  hotspot: { hotspots: ['left', 'right'].map(step) },
  checklist: { items: ['a', 'b'].map((id) => ({ id, title: `Item ${id}` })) },
  survey: {
    questions: [
      { id: 'nps', type: 'nps', title: 'Recommend?' },
      { id: 'which', type: 'multiple_choice', title: '=Which?', options: [{ id: 'x', label: 'Exports' }, { id: 'y', label: 'Charts' }] },
      { id: 'why', type: 'text', title: 'Why?' },
    ],
  },
  resource_center: {
    sections: [
      { type: 'links', id: 'links', title: 'Links', items: [{ id: 'docs', title: 'Docs' }, { id: 'blog', title: 'Blog' }] },
      { type: 'contact', id: 'contact', title: 'Contact us' },
      { type: 'updates', id: 'updates', title: 'News' },
    ],
  },
  announcement: { blocks: [] },
} satisfies Record<FlowType, object>;

/** A live guide, first published `age` days ago. */
async function guide(type: FlowType, { content = CONTENT[type] as object, age = 400, name = type as string } = {}): Promise<string> {
  const [id, version] = [crypto.randomUUID(), crypto.randomUUID()];
  const body = JSON.stringify({ targeting: STARTERS[type].targeting, content });
  await admin.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'guide', $3, $4)`, [id, project, name, body]);
  await admin.query('insert into flows (id, project_id, type) values ($1, $2, $3)', [id, project, type]);
  await admin.query(
    `insert into content_versions (id, project_id, item_id, number, body, draft_revision, created_at) values ($1, $2, $3, 1, $4, 1, now() - $5 * interval '1 day')`,
    [version, project, id, body, age],
  );
  await admin.query(`update content_items set stage = 'published', live_version_id = $2 where id = $1`, [id, version]);
  return id;
}

/** Like events of the SDK, but from any time. `ago` is in milliseconds. */
const event = (person: string, ago: number, type: string, extra: object = {}): ReceivedEvent => ({
  projectId: project,
  person: person.startsWith('browser') ? { type: 'anonymous', id: person } : { type: 'known', id: person },
  event: { id: crypto.randomUUID(), release: 1, at: Date.now() - ago, type, ...extra } as SdkEvent,
});
const save = (...events: ReceivedEvent[]) => app.get(Database).transaction((tx) => saveEvents(tx, events));
const summarize = (eventsPerStep?: number) => app.get(Summarizer).run(eventsPerStep);

async function get<T>(path: string, token = editor.token): Promise<T> {
  const response = await call(`/v1/projects/${project}${path}`, withToken(token));
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
  return (await response.json()) as T;
}
const status = async (path: string, token = editor.token) => (await call(`/v1/projects/${project}${path}`, withToken(token))).status;
const overview = (days = 30) => get<Overview>(`/overview?days=${days}`);
const results = <T extends FlowType>(id: string, days = 30) => get<Extract<GuideResults, { type: T }>>(`/guides/${id}/results?days=${days}`);

interface Stored {
  person: string;
  day: string;
  flow: string | null;
  type: string;
  part: string | null;
  item: string | null;
}

/** Counted here, from the events alone. */
class DirectCount {
  private constructor(private readonly events: Stored[], private readonly days: number) {}

  static async of(days: number): Promise<DirectCount> {
    const { rows } = await admin.query<Stored>(
      `select end_user_id as person, to_char(occurred_at at time zone 'utc', 'YYYY-MM-DD') as day, flow_id as flow, type, part_id as part, item_id as item from events where project_id = $1`,
      [project],
    );
    return new DirectCount(rows, days);
  }

  private dayAgo = (days: number) => new Date(Date.now() - days * DAY).toISOString().slice(0, 10);

  people(from: number, to: number, matches: (event: Stored) => boolean): number {
    const [first, last] = [this.dayAgo(from), this.dayAgo(to)];
    return new Set(this.events.filter((e) => e.day >= first && e.day <= last && matches(e)).map(({ person }) => person)).size;
  }

  now = (matches: (event: Stored) => boolean) => this.people(this.days - 1, 0, matches);
  compared = (matches: (event: Stored) => boolean) => ({ now: this.now(matches), before: this.people(2 * this.days - 1, this.days, matches) });

  overview() {
    const [reached, completed] = ['guide_shown', 'guide_completed'].map((type) => (e: Stored) => e.type === type) as [(e: Stored) => boolean, (e: Stored) => boolean];
    return {
      days: this.days,
      active: this.compared(() => true),
      reached: this.compared(reached),
      completed: this.compared(completed),
      perDay: Array.from({ length: this.days }, (_, i) => this.days - 1 - i).map((ago) => ({
        day: this.dayAgo(ago),
        reached: this.people(ago, ago, reached),
        completed: this.people(ago, ago, completed),
      })),
    };
  }

  guide(id: string) {
    const of = (type: string, part?: string, item?: string) => (e: Stored) => e.flow === id && e.type === type && (part === undefined || e.part === part) && (item === undefined || e.item === item);
    return {
      totals: { days: this.days, seen: this.compared(of('guide_shown')), completed: this.compared(of('guide_completed')), closed: this.compared(of('guide_dismissed')) },
      part: (type: string, part: string, item?: string) => this.now(of(type, part, item)),
    };
  }
}

/** The numbers of the list of guides, by the id of the guide. */
const listed = async () => new Map((await get<GuideListItem[]>('/guides')).map(({ id, seen, completed }) => [id, { seen, completed }]));

/** The list against the events alone, for all time. */
async function expectListSameAsDirectCount(): Promise<void> {
  const { rows } = await admin.query<{ id: string; seen: number; completed: number }>(
    `select f.id, count(distinct e.end_user_id) filter (where e.type = 'guide_shown')::int as seen,
       count(distinct e.end_user_id) filter (where e.type = 'guide_completed')::int as completed
     from flows f left join events e on e.project_id = f.project_id and e.flow_id = f.id where f.project_id = $1 group by f.id`,
    [project],
  );
  expect(await listed()).toEqual(new Map(rows.map(({ id, ...counts }) => [id, counts])));
}

/** The answers of the API against the direct count, for every period. */
async function expectSameAsDirectCount(guides: Record<'tour' | 'checklist' | 'hotspot' | 'center', string>): Promise<void> {
  await expectListSameAsDirectCount();
  for (const days of [7, 30, 90]) {
    const direct = await DirectCount.of(days);
    expect(await overview(days)).toMatchObject(direct.overview());

    const tour = direct.guide(guides.tour);
    expect(await results(guides.tour, days)).toEqual({
      ...tour.totals,
      type: 'tour',
      steps: ['one', 'two', 'three'].map((id) => ({ id, name: `The ${id}`, people: tour.part('step_viewed', id), lost: tour.part('guide_lost', id) })),
    });
    const checklist = direct.guide(guides.checklist);
    expect(await results(guides.checklist, days)).toEqual({
      ...checklist.totals,
      type: 'checklist',
      items: ['a', 'b'].map((id) => ({ id, name: `Item ${id}`, people: checklist.part('checklist_item_completed', id) })),
    });
    const hotspot = direct.guide(guides.hotspot);
    expect(await results(guides.hotspot, days)).toEqual({
      ...hotspot.totals,
      type: 'hotspot',
      hotspots: ['left', 'right'].map((id) => ({ id, name: `The ${id}`, people: hotspot.part('hotspot_opened', id), lost: hotspot.part('guide_lost', id) })),
    });
    const center = direct.guide(guides.center);
    const { items, ...centerTotals } = await results<'resource_center'>(guides.center, days);
    expect(centerTotals).toEqual({ ...center.totals, type: 'resource_center' });
    expect(new Map(items.map(({ id, people }) => [id, people]))).toEqual(
      new Map(['docs', 'blog'].map((id) => [id, center.part('resource_clicked', 'links', id)] as const).filter(([, people]) => people > 0)),
    );
    expect(items.map(({ people }) => people)).toEqual(items.map(({ people }) => people).sort((a, b) => b - a));
  }
}

const ids = async () => {
  const [tour, checklist, hotspot, center] = [await guide('tour'), await guide('checklist'), await guide('hotspot'), await guide('resource_center')];
  return { tour, checklist, hotspot, center };
};
const pick = <T>(list: T[]) => list[Math.floor(Math.random() * list.length)]!;

/** What people could have done, at a random time in the last `days` days. */
function randomEvents(guides: Awaited<ReturnType<typeof ids>>, people: string[], count: number, days: number): ReceivedEvent[] {
  const { tour, checklist, hotspot, center } = guides;
  return Array.from({ length: count }, () => {
    const [type, extra] = pick<[string, object]>([
      ...Object.values(guides).flatMap((flowId): [string, object][] => [['guide_shown', { flowId }], ['guide_completed', { flowId }]]),
      ['guide_dismissed', { flowId: tour, stepId: pick(['one', 'two']) }],
      ['guide_dismissed', { flowId: checklist }],
      ...['one', 'two', 'three', 'gone'].map((stepId): [string, object] => ['step_viewed', { flowId: tour, stepId }]),
      ['guide_lost', { flowId: tour, stepId: 'two' }],
      ['guide_lost', { flowId: hotspot, stepId: 'left' }],
      ['checklist_item_completed', { flowId: checklist, itemId: pick(['a', 'b']) }],
      ['hotspot_opened', { flowId: hotspot, hotspotId: pick(['left', 'right']) }],
      ['resource_clicked', { flowId: center, sectionId: 'links', itemId: pick(['docs', 'blog']) }],
      ['custom', { name: 'paid' }],
    ]);
    return event(pick(people), Math.random() * days * DAY, type, extra);
  });
}

/** Waits until a query of the API waits for a lock. */
const waitsForLock = (query: string) =>
  vi.waitFor(async () => {
    const waiting = await app.get(Database).query(`select 1 from pg_stat_activity where wait_event_type = 'Lock' and query like '%' || $1 || '%'`, [query]);
    expect(waiting).toHaveLength(1);
  });

describe('the list of guides', () => {
  /** A guide_shown, and for those who got to the end a guide_completed. */
  const saw = (flowId: string, person: string, { completed = false, ago = 2 * DAY } = {}) =>
    save(event(person, ago, 'guide_shown', { flowId }), ...(completed ? [event(person, ago, 'guide_completed', { flowId })] : []));
  const personId = async (externalId: string) =>
    (await admin.query<{ id: string }>('select id from end_users where project_id = $1 and external_id = $2', [project, externalId])).rows[0]!.id;
  async function send(method: string, path: string): Promise<void> {
    const response = await call(`/v1/projects/${project}${path}`, { method, ...withToken(editor.token) });
    expect(response.status).toBe(204);
  }
  const reset = async (person: string, guideId: string) => send('POST', `/people/${await personId(person)}/guides/${guideId}/reset`);

  /** The list and the results of the guide both say this. */
  async function expectPeople(id: string, seen: number, completed: number): Promise<void> {
    expect((await listed()).get(id)).toEqual({ seen, completed });
    const found = await results(id);
    expect([found.seen.now, found.completed.now]).toEqual([seen, completed]);
  }

  it('keeps counting a person for whom the guide was reset, like the results', async () => {
    const [tour, unseen] = [await guide('tour'), await guide('tour', { name: 'unseen' })];
    await saw(tour, 'ann', { completed: true });
    await saw(tour, 'bob', { completed: true });
    await saw(tour, 'cat');
    await expectPeople(tour, 3, 2);
    await reset('ann', tour);
    await expectPeople(tour, 3, 2);
    await summarize();
    await expectPeople(tour, 3, 2);
    await expectPeople(unseen, 0, 0);
  });

  it('counts a person once who sees the guide again after a reset', async () => {
    const tour = await guide('tour');
    await saw(tour, 'ann', { completed: true });
    await summarize();
    await reset('ann', tour);
    // Not summed yet.
    await saw(tour, 'ann', { completed: true, ago: 0 });
    await expectPeople(tour, 1, 1);
    // Summed at once, because its time was summed before.
    await saw(tour, 'ann', { completed: true });
    await expectPeople(tour, 1, 1);
  });

  it('adds the people who are not summed yet to those who are', async () => {
    const tour = await guide('tour');
    await saw(tour, 'ann');
    await summarize();
    await saw(tour, 'ann', { completed: true, ago: 0 });
    await saw(tour, 'bob', { ago: 0 });
    await expectPeople(tour, 2, 1);
  });

  it('counts an anonymous person who signed in once, with the known one', async () => {
    const tour = await guide('tour');
    await saw(tour, 'browser-1', { completed: true });
    await saw(tour, 'ann');
    await saw(tour, 'browser-2', { ago: 0 });
    await expectPeople(tour, 3, 1);
    await app.get(People).identify(project, 'ann', 'browser-1');
    await expectPeople(tour, 2, 1);
    await summarize();
    await app.get(People).identify(project, 'ann', 'browser-2');
    await expectPeople(tour, 1, 1);
  });

  it('leaves out a person who was deleted, before and after the job', async () => {
    const tour = await guide('tour');
    await saw(tour, 'ann', { completed: true });
    await saw(tour, 'bob', { completed: true });
    await saw(tour, 'cat', { completed: true });
    await send('DELETE', `/people/${await personId('ann')}`);
    await expectPeople(tour, 2, 2);
    await summarize();
    await send('DELETE', `/people/${await personId('bob')}`);
    await expectPeople(tour, 1, 1);
  });

  it('counts a completion without a guide_shown as completed only, like the results', async () => {
    const tour = await guide('tour');
    await save(event('ann', 2 * DAY, 'guide_completed', { flowId: tour }), event('bob', 2 * DAY, 'step_viewed', { flowId: tour, stepId: 'one' }));
    await expectPeople(tour, 0, 1);
    await summarize();
    await expectPeople(tour, 0, 1);
  });

  it('is for all time, also when the events are gone, while the results are for a period', async () => {
    const tour = await guide('tour');
    await saw(tour, 'ann', { completed: true, ago: 200 * DAY });
    await summarize();
    await admin.query(`delete from events where project_id = $1`, [project]);
    expect((await listed()).get(tour)).toEqual({ seen: 1, completed: 1 });
    expect((await results(tour, 90)).seen.now).toBe(0);
  });
});

describe('results', () => {
  it('equal a direct count of the events, before and after the job, with late events, people who sign in and people who are deleted', async () => {
    const guides = await ids();
    const people = Array.from({ length: 60 }, (_, i) => (i < 30 ? `browser-${i}` : `person-${i}`));
    await save(...randomEvents(guides, people, 1_500, 200));
    // All of it live.
    await expectSameAsDirectCount(guides);

    // Many small steps.
    await summarize(100);
    await expectSameAsDirectCount(guides);

    // Some of these are from a time that was summed, some are not.
    await save(...randomEvents(guides, [...people, 'someone new'], 300, 7), ...randomEvents(guides, people, 50, 0.02));
    await expectSameAsDirectCount(guides);

    for (let i = 0; i < 20; i++) await app.get(People).identify(project, `person-${30 + (i % 10)}`, `browser-${i}`);
    await expectSameAsDirectCount(guides);
    // Events that were still in the browser when the person signed in.
    await save(...randomEvents(guides, people, 200, 7));
    await expectSameAsDirectCount(guides);

    await admin.query(`delete from end_users where project_id = $1 and external_id = any($2)`, [project, ['person-31', 'person-45']]);
    await expectSameAsDirectCount(guides);

    await summarize();
    await expectSameAsDirectCount(guides);
  }, 60_000);

  it('come from the summaries: raw events are read only since the last full hour', async () => {
    const guides = await ids();
    await save(...randomEvents(guides, ['ann', 'bob', 'cat'], 200, 60));
    await summarize();
    const before = [await overview(), await results(guides.tour)];
    expect(before[0]).toMatchObject({ active: { now: 3, before: 3 } });
    await admin.query(`delete from events where project_id = $1 and occurred_at < date_trunc('hour', now())`, [project]);
    expect([await overview(), await results(guides.tour)]).toEqual(before);
  });

  it('miss no event that was on its way while the job ran', async () => {
    const guides = await ids();
    await save(event('ann', 2 * DAY, 'guide_shown', { flowId: guides.tour }));
    let job!: Promise<void>;
    await app.get(Database).transaction(async (tx) => {
      await saveEvents(tx, [event('bob', 2 * DAY, 'guide_shown', { flowId: guides.tour })]);
      job = summarize();
      // The job has to wait for this one.
      await waitsForLock('from summaries%for update');
    });
    await job;
    expect((await overview()).reached.now).toBe(2);
    const { rows } = await admin.query('select sum(reached)::int as reached from daily_people where project_id = $1', [project]);
    expect(rows).toEqual([{ reached: 2 }]);
  });

  it('follow a person who signs in while the job is summing what they did', async () => {
    const flowId = await guide('tour');
    await save(event('browser-1', 2 * DAY, 'guide_shown', { flowId }), event('ann', 2 * DAY, 'guide_shown', { flowId }));
    let job!: Promise<void>;
    let signIn!: Promise<unknown>;
    await admin.query('begin');
    try {
      // The same row as the job will write, so that it stops there.
      await admin.query(`insert into guide_person_days select project_id, $2, 'guide_shown', '', '', id, '{}' from end_users where project_id = $1`, [project, flowId]);
      job = summarize();
      await waitsForLock('insert into guide_person_days');
      signIn = app.get(People).identify(project, 'ann', 'browser-1');
      await Promise.race([signIn, waitsForLock('from summaries%for share')]);
    } finally {
      await admin.query('rollback');
    }
    await Promise.all([job, signIn]);
    expect(await overview()).toMatchObject({ active: { now: 1 }, reached: { now: 1 } });
    expect((await results(flowId)).seen.now).toBe(1);
  });

  it('stay right while events, people who sign in and two instances of the job all come at once', async () => {
    const guides = await ids();
    const people = Array.from({ length: 30 }, (_, i) => (i < 20 ? `browser-${i}` : `person-${i}`));
    await save(...randomEvents(guides, people, 2_000, 90));
    const db = app.get(Database);
    const second = new Summarizer(db, 0);
    await Promise.all([
      summarize(50),
      second.run(70),
      ...Array.from({ length: 20 }, (_, i) => app.get(People).identify(project, `person-${20 + (i % 10)}`, `browser-${i}`)),
      ...Array.from({ length: 20 }, () => randomEvents(guides, people, 20, 7)).map((events) => db.transactionWithRetry((tx) => saveEvents(tx, events))),
    ]);
    await expectSameAsDirectCount(guides);
    await summarize();
    await expectSameAsDirectCount(guides);
  }, 60_000);

  it('stay with a step that moves, and forget one that is gone', async () => {
    const tour = await guide('tour');
    await save(event('ann', DAY, 'step_viewed', { flowId: tour, stepId: 'one' }), event('ann', DAY, 'step_viewed', { flowId: tour, stepId: 'two' }), event('bob', DAY, 'step_viewed', { flowId: tour, stepId: 'one' }));
    const version = crypto.randomUUID();
    await admin.query(`insert into content_versions (id, project_id, item_id, number, body, draft_revision) values ($1, $2, $3, 2, $4, 2)`, [version, project, tour, JSON.stringify({ content: { steps: ['three', 'one'].map(step) } })]);
    await admin.query('update content_items set live_version_id = $2 where id = $1', [tour, version]);
    expect((await results<'tour'>(tour)).steps.map(({ id, people }) => [id, people])).toEqual([['three', 0], ['one', 2]]);
  });

  it('name what people clicked, also a contact button and an update', async () => {
    const center = await guide('resource_center');
    const update = crypto.randomUUID();
    await admin.query(`insert into content_items (id, project_id, kind, name, draft) values ($1, $2, 'update', 'Dark mode', '{}')`, [update, project]);
    const click = (person: string, sectionId: string, itemId?: string) => event(person, 1_000, 'resource_clicked', { flowId: center, sectionId, itemId });
    await save(click('ann', 'contact'), click('bob', 'contact'), click('ann', 'updates', update), click('ann', 'updates', 'gone'), click('ann', 'gone', 'docs'));
    expect((await results<'resource_center'>(center)).items).toEqual([
      { id: 'contact', name: 'Contact us', sectionId: 'contact', people: 2 },
      { id: update, name: 'Dark mode', sectionId: 'updates', people: 1 },
    ]);
  });

  it('are only for members, and only of guides of the project', async () => {
    const tour = await guide('tour');
    expect(await Promise.all(['/overview', `/guides/${tour}/results`].map((path) => status(path, stranger.token)))).toEqual([404, 404]);
    expect(await status('/overview?days=31')).toBe(400);
    project = '00000000-0000-0000-0000-000000000000';
    expect(await status(`/guides/${tour}/results`)).toBe(404);
    const other = crypto.randomUUID();
    await admin.query('insert into projects (id, name) values ($1, $2)', [other, run]);
    await admin.query(`insert into memberships values ($1, $2, 'editor')`, [other, editor.id]);
    project = other;
    expect(await Promise.all(['results', 'replies', 'replies.csv'].map((path) => status(`/guides/${tour}/${path}`)))).toEqual([404, 404, 404]);
  });
});

describe('guides that need a look', () => {
  const look = async () => (await overview()).needsLook.map(({ guideName, type, ...rest }) => [guideName, type, 'part' in rest ? [rest.part.id, rest.people] : 'languages' in rest ? rest.languages : null]);

  it('are those that lost people at a step they still have, most people first', async () => {
    const [tour, spots] = [await guide('tour', { name: 'Tour' }), await guide('hotspot', { name: 'Spots', age: 3 })];
    const lost = (person: string, flowId: string, stepId: string, days: number) => event(person, days * DAY, 'guide_lost', { flowId, stepId });
    const seen = [tour, spots].map((flowId) => event('ann', DAY, 'guide_shown', { flowId }));
    await save(...seen, lost('ann', tour, 'one', 1), lost('ann', spots, 'left', 1), lost('ann', spots, 'left', 2), lost('bob', spots, 'left', 0), lost('bob', tour, 'gone', 1));
    // Before the period, and before the live version, which may have repaired it.
    await save(lost('cat', tour, 'one', 40), lost('cat', spots, 'left', 5));
    const expected = [['Spots', 'missing_element', ['left', 2]], ['Tour', 'missing_element', ['one', 1]]];
    expect(await look()).toEqual(expected);
    await summarize();
    expect(await look()).toEqual(expected);
    await admin.query(`update content_items set stage = 'paused' where id = $1`, [tour]);
    expect(await look()).toEqual(expected.slice(0, 1));
  });

  it('are not those that were repaired on the day people got lost', async () => {
    const midnight = Math.floor(Date.now() / DAY) * DAY;
    // Published yesterday at noon, whose day is in the summaries after the job, and just now, whose day is not over.
    for (const [name, published, distance] of [['Yesterday', Date.now() - (midnight - DAY / 2), 3_600_000], ['Now', 120_000, 60_000]] as const) {
      const spots = await guide('hotspot', { name, age: published / DAY });
      const lost = (person: string, stepId: string, ago: number) => event(person, ago, 'guide_lost', { flowId: spots, stepId });
      await save(event('ann', 0, 'guide_shown', { flowId: spots }));
      await save(lost('ann', 'left', published + distance), lost('ann', 'right', published + distance), lost('bob', 'right', published - distance));
    }
    const expected = [['Now', 'missing_element', ['right', 1]], ['Yesterday', 'missing_element', ['right', 1]]];
    const sorted = async () => (await look()).sort(([a], [b]) => (a! < b! ? -1 : 1));
    expect(await sorted()).toEqual(expected);
    await summarize();
    expect(await sorted()).toEqual(expected);
  });

  it('are those that nobody saw, once they are a week old', async () => {
    const [old] = [await guide('tour', { name: 'Old', age: 60 }), await guide('tour', { name: 'New', age: 6 })];
    await save(event('ann', 45 * DAY, 'guide_shown', { flowId: old }));
    await summarize();
    expect(await look()).toEqual([['Old', 'no_views', null]]);
    await save(event('ann', 0, 'guide_shown', { flowId: old }));
    expect(await look()).toEqual([]);
  });

  it('are those with a text that changed after it was translated', async () => {
    const tour = await guide('tour', { name: 'Tour', age: 1 });
    const texts = (source: string) => JSON.stringify({ [`flows.${tour}.content.steps.one.blocks.title.text`]: { text: 'Un', source } });
    await admin.query(`insert into content_translations (project_id, item_id, language, texts) values ($1, $2, 'ar', $3), ($1, $2, 'fr', $4)`, [project, tour, texts('The one'), texts('The first')]);
    expect(await look()).toEqual([['Tour', 'outdated_translation', ['fr']]]);
  });
});

describe('survey answers', () => {
  const answer = (survey: string, person: string, ago: number, questionId: string, value: unknown) => event(person, ago, 'survey_answered', { flowId: survey, questionId, answer: value });

  it('count the last answer of each person in the period', async () => {
    const survey = await guide('survey');
    await save(answer(survey, 'ann', 3 * DAY, 'nps', 2), event('ann', 3 * DAY - 1, 'guide_completed', { flowId: survey }));
    await save(
      answer(survey, 'ann', DAY, 'nps', 10),
      answer(survey, 'bob', DAY, 'nps', 9),
      answer(survey, 'cat', DAY, 'nps', 3),
      answer(survey, 'dan', 40 * DAY, 'nps', 0),
      answer(survey, 'ann', DAY, 'which', ['x', 'y']),
      answer(survey, 'bob', DAY, 'which', ['y']),
      answer(survey, 'bob', DAY, 'why', 'Because'),
    );
    expect((await results<'survey'>(survey)).questions).toEqual([
      { id: 'nps', name: 'Recommend?', type: 'nps', people: 3, score: 33, promoters: 2, passives: 0, detractors: 1, counts: [0, 0, 0, 1, 0, 0, 0, 0, 0, 1, 1] },
      { id: 'which', name: '=Which?', type: 'multiple_choice', people: 2, options: [{ id: 'x', name: 'Exports', people: 1 }, { id: 'y', name: 'Charts', people: 2 }] },
      { id: 'why', name: 'Why?', type: 'text', people: 1 },
    ]);
  });

  it('come in pages, newest first, each reply once', async () => {
    const survey = await guide('survey');
    // Many at the same time, so that only the id tells them apart.
    await save(...Array.from({ length: 120 }, (_, i) => answer(survey, `person-${i}`, i < 60 ? 1_000 : i * 1_000, 'nps', i % 11)));
    const pages: SurveyReplies[] = [await get(`/guides/${survey}/replies`)];
    while (pages.at(-1)!.next) pages.push(await get(`/guides/${survey}/replies?after=${pages.at(-1)!.next}`));
    const replies = pages.flatMap((page) => page.replies);
    expect(pages.map((page) => page.replies.length)).toEqual([50, 50, 20]);
    expect(new Set(replies.map(({ person }) => person.externalId)).size).toBe(120);
    expect(replies.map(({ startedAt }) => startedAt)).toEqual(replies.map(({ startedAt }) => startedAt).sort().reverse());
    expect(replies.at(-1)!).toMatchObject({ person: { externalId: 'person-119' }, completedAt: null, answers: [{ questionId: 'nps', question: 'Recommend?', answer: String(119 % 11) }] });
    expect(await status(`/guides/${survey}/replies?after=nonsense`)).toBe(400);
    expect(await status(`/guides/${await guide('tour')}/replies`)).toBe(404);
  });

  it('can be exported, and no cell runs as a formula', async () => {
    const survey = await guide('survey');
    await save(
      answer(survey, '=cmd()', 60_000, 'which', ['x', 'y']),
      answer(survey, '=cmd()', 60_000, 'why', '=HYPERLINK("https://example.com";"Click")'),
      answer(survey, '=cmd()', 60_000, 'invented', 'by a browser'),
      event('=cmd()', 50_000, 'guide_completed', { flowId: survey }),
      answer(survey, 'browser-1', 120_000, 'nps', 7),
    );
    const response = await call(`/v1/projects/${project}/guides/${survey}/replies.csv`, withToken(editor.token));
    expect([response.status, response.headers.get('content-type'), response.headers.get('content-disposition')]).toEqual([200, 'text/csv; charset=utf-8', 'attachment; filename="replies.csv"']);
    const time = '\\d{4}-\\d\\d-\\d\\dT[\\d:.]+Z';
    const [head, first, second, end] = Buffer.from(await response.arrayBuffer()).toString().split('\r\n');
    expect(head).toBe(`\uFEFFPerson,Started,Completed,Recommend?,'=Which?,Why?`);
    expect(first).toMatch(new RegExp(`^'=cmd\\(\\),${time},${time},,"Exports, Charts","'=HYPERLINK\\(""https://example.com"";""Click""\\)"$`));
    expect(second).toMatch(new RegExp(`^Anonymous [0-9a-f-]{36},${time},,7,,$`));
    expect(end).toBe('');
  });

  it('are all in the file, also when there are more than one read takes', async () => {
    const survey = await guide('survey');
    await save(...Array.from({ length: 1_000 }, (_, i) => answer(survey, `person-${i}`, 1_000 + i, 'nps', 5)));
    await save(answer(survey, 'one more', DAY, 'nps', 5));
    const response = await call(`/v1/projects/${project}/guides/${survey}/replies.csv`, withToken(editor.token));
    const people = (await response.text()).trimEnd().split('\r\n').slice(1).map((line) => line.split(',')[0]);
    expect([people.length, new Set(people).size]).toEqual([1_001, 1_001]);
  });
});
