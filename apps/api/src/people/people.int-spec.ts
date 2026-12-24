import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AttributeDefinition, EventDefinition, Guide, PeoplePage, PeopleQuery, PersonCheck, PersonProfile, PublishResult, Targeting, Traits } from '@fnara/contracts';
import { decideFlows } from '@fnara/targeting';
import { cases } from '@fnara/targeting/cases';
import { Client } from 'pg';
import { AssetsCleanup } from '../assets/assets-cleanup.js';
import { loadEnv } from '../env.js';
import { EventWriter } from '../events/event-writer.js';
import { ReleaseWorker } from '../releases/release-worker.js';
import { onlyLocal, signUp } from '../testing/local-stack.js';
import { startApp } from '../testing/test-app.js';

// Against the local stack (`pnpm dev:db`). Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const admin = new Client({ connectionString: process.env.DATABASE_URL });
const run = crypto.randomUUID();
const SITE = 'https://app.example.com';
const DAY = 86_400_000;
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let editor: { id: string; token: string };
/** A new one for each test. */
let project: string;

beforeAll(async () => {
  await admin.connect();
  editor = await signUp(env, `editor-${run}@example.com`);
  ({ app, call } = await startApp(env));
});
beforeEach(async () => (project = await newProject()));
afterAll(async () => {
  await admin.query('delete from projects where name = $1', [run]);
  await app?.get(AssetsCleanup).run();
  await app?.close();
  await admin.query('delete from auth.users where id = $1', [editor?.id]);
  await admin.end();
  // The 100,000 people of the speed test take a while to delete.
}, 60_000);

async function newProject(member = true): Promise<string> {
  const { rows } = await admin.query<{ id: string }>('insert into projects (name) values ($1) returning id', [run]);
  const { id } = rows[0]!;
  if (member) await admin.query(`insert into memberships values ($1, $2, 'editor')`, [id, editor.id]);
  await admin.query(`insert into project_languages (project_id, code, is_main) values ($1, 'en', true)`, [id]);
  await admin.query(`insert into project_keys (project_id, kind, value) values ($1, 'public', $2)`, [id, `pk_${id}`]);
  await admin.query('insert into allowed_origins values ($1, $2)', [id, SITE]);
  return id;
}

const send = (method: string, path: string, body?: unknown, id = project) =>
  call(`/v1/projects/${id}${path}`, {
    method,
    headers: { authorization: `Bearer ${editor.token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
async function ok<T>(method: string, path: string, body?: unknown): Promise<T> {
  const response = await send(method, path, body);
  const text = await response.text();
  if (!response.ok) throw new Error(`${response.status} ${text}`);
  return (text ? JSON.parse(text) : undefined) as T;
}
const search = (query: PeopleQuery = {}) => ok<PeoplePage>('POST', '/people/search', query);
const found = async (query: PeopleQuery) => (await search(query)).people.map(({ externalId }) => externalId);

interface Seen {
  traits?: Traits;
  firstDaysAgo?: number;
  lastDaysAgo?: number;
  anonymous?: boolean;
}
async function addPerson(externalId: string, { traits = {}, firstDaysAgo = 0, lastDaysAgo = 0, anonymous = false }: Seen = {}, id = project): Promise<string> {
  const { rows } = await admin.query<{ id: string }>(
    `insert into end_users (project_id, ${anonymous ? 'anonymous_id' : 'external_id'}, traits, first_seen_at, last_seen_at) values ($1, $2, $3, $4, $5) returning id`,
    [id, externalId, JSON.stringify(traits), new Date(Date.now() - firstDaysAgo * DAY), new Date(Date.now() - lastDaysAgo * DAY)],
  );
  return rows[0]!.id;
}

/** What the SDK sends. */
async function sdk(path: string, body: object): Promise<void> {
  const response = await call(`/sdk/${path}`, {
    method: 'POST',
    headers: { origin: SITE, 'content-type': 'application/json' },
    body: JSON.stringify({ projectKey: `pk_${project}`, ...body }),
  });
  if (!response.ok) throw new Error(`${response.status} ${await response.text()}`);
}
const identify = (id: string, extra: { traits?: Traits; anonymousId?: string } = {}) => sdk('identify', { person: { type: 'known', id }, ...extra });
const did = (person: { type: 'known' | 'anonymous'; id: string }, ...events: object[]) =>
  sdk('events', { person, events: events.map((event) => ({ id: crypto.randomUUID(), release: 1, at: Date.now(), ...event })) });
const ann = { type: 'known' as const, id: 'ann' };
const idOf = async (externalId: string) => (await search({ search: externalId })).people[0]!.id;

async function guide<T extends Guide['type']>(type: T, name: string, targeting: Partial<Targeting> = {}, change?: (guide: Extract<Guide, { type: T }>) => void) {
  const made = await ok<Extract<Guide, { type: T }>>('POST', '/guides', { type, name });
  Object.assign(made.draft.targeting, targeting);
  change?.(made);
  return ok<Guide>('PUT', `/guides/${made.id}/draft`, { revision: made.revision, draft: made.draft });
}
async function publish(...guides: Guide[]): Promise<void> {
  const { items } = await ok<PublishResult>('POST', '/publish', { itemIds: guides.map(({ id }) => id) });
  expect(items).toEqual([]);
  await app.get(ReleaseWorker).run();
}

describe('the list', () => {
  it('finds people by a part of their id or of any trait', async () => {
    await addPerson('u-1', { traits: { name: 'Freyja Jónsdóttir', email: 'freyja@nordfjord.example', seats: 1234, beta: true }, lastDaysAgo: 1 });
    await addPerson('u-2', { traits: { company: 'The "Medina" Boats', note: '100%_sure' }, lastDaysAgo: 2 });
    await addPerson('visitor-3', { anonymous: true, lastDaysAgo: 3 });
    expect(await found({})).toEqual(['u-1', 'u-2', 'visitor-3']);
    expect(await found({ search: ' JÓNS ' })).toEqual(['u-1']);
    expect(await found({ search: 'FJORD.example' })).toEqual(['u-1']);
    expect(await found({ search: '234' })).toEqual(['u-1']);
    expect(await found({ search: 'U-' })).toEqual(['u-1', 'u-2']);
    expect(await found({ search: 'the "med' })).toEqual(['u-2']);
    expect(await found({ search: '0%_s' })).toEqual(['u-2']);
    expect(await found({ search: 'visitor' })).toEqual(['visitor-3']);
    // Neither the name of a trait, nor a character with a meaning in SQL.
    for (const nothing of ['email', 'f%a', 'true', "'", '[', ',', '"nordfjord']) expect(await found({ search: nothing })).toEqual([]);
  });

  it('finds an id or a trait with a backslash or a quote', async () => {
    await addPerson('CORP\\ann', { traits: { path: 'C:\\new "x"' }, lastDaysAgo: 1 });
    await addPerson('x"y', { traits: { list: '[a, b]' }, lastDaysAgo: 2 });
    expect(await found({ search: 'corp\\ann' })).toEqual(['CORP\\ann']);
    expect(await found({ search: 'c:\\new "X' })).toEqual(['CORP\\ann']);
    expect(await found({ search: 'x"y' })).toEqual(['x"y']);
    expect(await found({ search: '[a, ' })).toEqual(['x"y']);
    expect(await found({ search: '\\\\' })).toEqual([]);
  });

  it('follows a change of the traits', async () => {
    await identify('ann', { traits: { name: 'Ann Old' } });
    await identify('ann', { traits: { name: 'Ann New' } });
    expect([await found({ search: 'ann old' }), await found({ search: 'ann new' })]).toEqual([[], ['ann']]);
  });

  it('counts each tab for the same search, and shows one', async () => {
    await addPerson('a-new', { firstDaysAgo: 1, lastDaysAgo: 0 });
    await addPerson('a-active', { firstDaysAgo: 90, lastDaysAgo: 29 });
    await addPerson('a-inactive', { firstDaysAgo: 90, lastDaysAgo: 31 });
    await addPerson('other', { firstDaysAgo: 1, lastDaysAgo: 0 });
    const counts = { all: 3, new: 1, active: 2, inactive: 1 };
    for (const [tab, people] of [['all', ['a-new', 'a-active', 'a-inactive']], ['new', ['a-new']], ['active', ['a-new', 'a-active']], ['inactive', ['a-inactive']]] as const) {
      const page = await search({ search: 'a-', tab });
      expect([page.people.map(({ externalId }) => externalId), page.counts]).toEqual([people, counts]);
    }
  });

  it('gives every person once over all pages', async () => {
    await admin.query(`insert into end_users (project_id, external_id, last_seen_at) select $1, 'p' || n, '2026-01-01' from generate_series(1, 120) n`, [project]);
    const pages = await Promise.all([1, 2, 3, 4].map((page) => search({ page })));
    expect(pages.map(({ people }) => people.length)).toEqual([50, 50, 20, 0]);
    expect(new Set(pages.flatMap(({ people }) => people.map(({ id }) => id))).size).toBe(120);
    expect(pages[3]!.counts.all).toBe(120);
  });

  it('has someone who signed in later once', async () => {
    await did({ type: 'anonymous', id: 'laptop' }, { type: 'custom', name: 'a' });
    await identify('ann', { anonymousId: 'laptop' });
    expect(await found({})).toEqual(['ann']);
    expect((await search()).counts.all).toBe(1);
  });

  it('never shows people of another workspace', async () => {
    const other = await newProject(false);
    const theirs = await addPerson('theirs', {}, other);
    expect(await found({})).toEqual([]);
    expect((await send('GET', `/people/${theirs}`)).status).toBe(404);
    expect((await send('DELETE', `/people/${theirs}`)).status).toBe(404);
    expect((await send('POST', '/people/search', {}, other)).status).toBe(404);
    expect((await admin.query('select id from end_users where id = $1', [theirs])).rowCount).toBe(1);
  });

  it('refuses a filter it does not know', async () => {
    for (const query of [{ tab: 'old' }, { page: 0 }, { rules: { match: 'all', rules: [{ trait: 'a', op: 'like', value: 'b' }] } }]) {
      expect((await send('POST', '/people/search', query)).status).toBe(400);
    }
  });

  it('filters by rules exactly like the audience of a guide', async () => {
    const withRules = cases.filter(({ release }) => release.flows.length === 1 && release.flows[0]!.targeting.people.rules.length > 0);
    // More than the shared cases have: texts that Postgres cannot read as a date or a number must not stop the search.
    const texts = ['2026-13-45', '2026-01-02T25:00', '1e999', '1e5', ' 7 ', '.5', '-3', '5.', 'NaN', 'Infinity', '--1', '2026-06-01T10:00:00+02:00', '2026-06-01T10:00:60Z', '2026-06-01T24:00',
      // Spaces and digits outside ASCII. JavaScript skips some of these spaces and reads none of these digits.
      '\u00a07', '\u20037', '\ufeff7\u3000', '\u00857', '\u0663', '\u0662\u0660\u0662\u0666-01-02', '\u00a0', '7\n', '1 2'];
    const rules = [
      { op: 'greater_than', value: 1 }, { op: 'less_than', value: 1 }, { op: 'greater_than', value: '2026-01-01' }, { op: 'less_than', value: '2026-06-01T08:30:00Z' },
      // At the edge of the calendar.
      ...['0000-01-01', '0001-01-01T00:00:00+14:00', '9999-12-31T23:59:59-14:00'].flatMap((value) => [{ op: 'greater_than', value } as const, { op: 'less_than', value } as const]),
    ] as const;
    // As a number and as text, which JavaScript and Postgres do not always write in the same way.
    const same = [1e21, 1e-7, 1e308, 1.5, 0, -3, '1e+21', '1e21', '1000000000000000000000', '0.0000001', '1e-7', '1.0', '1.5', 'Infinity', 'NaN', true, 'true', 'null', '"', '\\'];
    const base = withRules[0]!;
    const inputs = [
      ...withRules.map(({ release, situation }) => ({ people: release.flows[0]!.targeting.people, traits: situation.traits })),
      ...texts.flatMap((t) => rules.map((rule) => ({ people: { match: 'all' as const, rules: [{ trait: 't', ...rule }] }, traits: { t } }))),
      ...same.flatMap((t) => same.map((value) => ({ people: { match: 'all' as const, rules: [{ trait: 't', op: 'is' as const, value }] }, traits: { t } }))),
      ...same.map((value) => ({ people: { match: 'all' as const, rules: [{ trait: 't', op: 'is_not' as const, value }] }, traits: { t: 1e21 } })),
    ];
    expect(inputs.length).toBeGreaterThan(90);
    await addPerson('person');
    const wrong: unknown[] = [];
    for (const { people, traits } of inputs) {
      await admin.query('update end_users set traits = $2 where project_id = $1', [project, JSON.stringify(traits)]);
      const flow = { ...base.release.flows[0]!, targeting: { ...base.release.flows[0]!.targeting, people } };
      const [decision] = decideFlows({ ...base.release, flows: [flow] }, { ...base.situation, traits });
      const expected = decision!.checks.find(({ type }) => type === 'person')!.result === 'passed';
      const { counts } = await search({ rules: people });
      if ((counts.all === 1) !== expected) wrong.push({ people, traits, expected });
    }
    expect(wrong).toEqual([]);
  }, 60_000);

  it('lists the attributes to filter by', async () => {
    await identify('ann', { traits: { plan: 'pro', seats: 3 } });
    expect(await ok<AttributeDefinition[]>('GET', '/people/attributes')).toEqual([{ name: 'plan', type: 'text' }, { name: 'seats', type: 'number' }]);
  });

  it('lists the events that the site sent, only those of this project', async () => {
    const other = await newProject();
    await admin.query(`insert into event_definitions (project_id, name) values ($1, 'trip_saved'), ($1, 'Paid'), ($2, 'secret')`, [project, other]);
    expect(await ok<EventDefinition[]>('GET', '/people/events')).toEqual([{ name: 'Paid' }, { name: 'trip_saved' }]);
  });
});

it('searches 100,000 people in under 300 ms', async () => {
  await admin.query(
    `insert into end_users (project_id, external_id, traits, first_seen_at, last_seen_at)
     select $1, 'user-' || n, jsonb_build_object('name', 'Person Number ' || n, 'email', 'person' || n || '@example' || n % 500 || '.com', 'company', 'Company ' || n % 2000,
       'plan', (array['free', 'pro', 'team'])[1 + n % 3], 'role', 'owner', 'country', 'Iceland', 'city', 'Reykjavik', 'seats', n % 50, 'signed_up', '2026-01-01', 'beta', n % 2 = 0),
       now() - random() * interval '300 days', now() - random() * interval '90 days'
     from generate_series(1, 100000) n`,
    [project],
  );
  await admin.query('analyze end_users');
  const queries: PeopleQuery[] = [
    {},
    { search: 'person77777@' },
    { search: 'nobody has this' },
    { search: 'company 1', tab: 'inactive', page: 100 },
    { search: 'example', rules: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }, { trait: 'seats', op: 'greater_than', value: 40 }] } },
  ];
  await search(queries[1]);
  const slow: unknown[] = [];
  for (const query of queries) {
    const times: number[] = [];
    for (let i = 0; i < 5; i++) {
      const start = performance.now();
      await search(query);
      times.push(performance.now() - start);
    }
    const median = Math.round(times.sort((a, b) => a - b)[2]!);
    if (median >= 300) slow.push({ query, median });
  }
  expect(slow).toEqual([]);
  expect(await found({ search: 'person77777@' })).toEqual(['user-77777']);
}, 120_000);

describe('the export', () => {
  const lines = async (filters: object = {}) => {
    const response = await send('POST', '/people/export', filters);
    expect([response.status, response.headers.get('content-type')]).toEqual([200, 'text/csv; charset=utf-8']);
    // `text()` would drop the mark at the start.
    const text = Buffer.from(await response.arrayBuffer()).toString();
    expect(text.startsWith('\uFEFF')).toBe(true);
    return text.slice(1).split('\r\n').slice(0, -1);
  };

  it('has the people of the search, with a column for each attribute', async () => {
    await identify('ann', { traits: { name: '=1+1', plan: 'pro, yearly', seats: -3 } });
    await did({ type: 'anonymous', id: 'laptop' }, { type: 'custom', name: 'a' });
    await app.get(EventWriter).flush();
    const [head, ...people] = await lines();
    expect(head).toBe('User id,Signed in,First seen,Last seen,Guides completed,name,plan,seats');
    const time = String.raw`\d{4}-\d\d-\d\dT[\d:.]+Z`;
    expect(people).toHaveLength(2);
    expect(people.find((line) => line.startsWith('ann'))).toMatch(new RegExp(`^ann,yes,${time},${time},0,'=1\\+1,"pro, yearly",-3$`));
    expect(people.find((line) => line.startsWith('laptop'))).toMatch(new RegExp(`^laptop,no,${time},${time},0,,,$`));
    expect(await lines({ search: 'yearly' })).toHaveLength(2);
    expect(await lines({ tab: 'inactive' })).toHaveLength(1);
  });

  it('has everybody, also when there are many', async () => {
    await admin.query(`insert into end_users (project_id, external_id) select $1, 'p' || n from generate_series(1, 2500) n`, [project]);
    expect(new Set((await lines()).map((line) => line.split(',')[0])).size).toBe(2501);
  });
});

describe('the profile', () => {
  it('has the details, every guide, the answers and what happened last', async () => {
    const tour = await guide('tour', 'Welcome');
    const unseen = await guide('announcement', 'News');
    const survey = await guide('survey', 'NPS');
    await guide('tour', 'Never published');
    await publish(tour, unseen, survey);
    if (survey.type !== 'survey') throw new Error();
    const question = survey.draft.content.questions[0]!;
    const at = Date.now();
    await did({ type: 'anonymous', id: 'laptop' }, { type: 'guide_shown', flowId: tour.id, at: at - 5_000 }, { type: 'step_viewed', flowId: tour.id, stepId: 'one', at: at - 4_000 });
    await identify('ann', { anonymousId: 'laptop', traits: { plan: 'pro' } });
    await did(
      ann,
      { type: 'survey_answered', flowId: survey.id, questionId: question.id, answer: 9, at: at - 3_000 },
      { type: 'survey_answered', flowId: survey.id, questionId: 'gone', answer: 'text', at: at - 2_500 },
      { type: 'guide_completed', flowId: survey.id, at: at - 2_000 },
      { type: 'custom', name: 'paid', at: at - 1_000 },
    );
    // Read at once: what still waits to be written is there too.
    const id = await idOf('ann');
    const person = await ok<PersonProfile>('GET', `/people/${id}`);

    expect(person).toMatchObject({ id, type: 'known', externalId: 'ann', traits: { plan: 'pro' }, guidesCompleted: 1 });
    expect(person.guides.map(({ name, stage, progress }) => [name, stage, progress?.state, progress?.stepId])).toEqual([
      ['NPS', 'published', 'completed', null],
      ['Welcome', 'published', 'started', 'one'],
      ['News', 'published', undefined, undefined],
    ]);
    expect(person.surveys).toEqual([
      {
        id: expect.any(String),
        guideId: survey.id,
        guideName: 'NPS',
        startedAt: new Date(at - 3_000).toISOString(),
        completedAt: new Date(at - 2_000).toISOString(),
        answers: [
          { questionId: question.id, question, answer: 9 },
          { questionId: 'gone', question: null, answer: 'text' },
        ],
      },
    ]);
    expect(person.activity.map(({ type, item, partId, name }) => [type, item?.name, partId, name])).toEqual([
      ['custom', undefined, null, 'paid'],
      ['guide_completed', 'NPS', null, null],
      ['survey_answered', 'NPS', 'gone', null],
      ['survey_answered', 'NPS', question.id, null],
      ['step_viewed', 'Welcome', 'one', null],
      ['guide_shown', 'Welcome', null, null],
    ]);
  });
});

describe('the check', () => {
  const HOME = `${SITE}/home`;
  const check = (person: string, { id }: Guide, url?: string) =>
    ok<PersonCheck>('GET', `/people/${person}/guides/${id}/check${url ? `?url=${encodeURIComponent(url)}` : ''}`);
  const results = ({ result, checks }: PersonCheck) => [result, Object.fromEntries(checks.filter((c) => c.result !== 'passed').map((c) => [c.type, c.result]))];

  it('shows every rule with the value that decided it', async () => {
    const tour = await guide('tour', 'Welcome', {
      pages: [{ op: 'path_is', value: '/home', join: 'and' }],
      people: { match: 'all', rules: [{ trait: 'plan', op: 'is', value: 'pro' }] },
      repeat: 'once',
    });
    await publish(tour);
    await identify('ann', { traits: { plan: 'free' } });
    const id = await idOf('ann');
    const { guide: checked, checks } = await check(id, tour, `${SITE}/other`);
    expect(checked).toEqual({ id: tour.id, name: 'Welcome', type: 'tour', stage: 'published' });
    expect(checks).toEqual([
      { type: 'live', result: 'passed', stage: 'published' },
      { type: 'person', result: 'failed', rules: [{ rule: { trait: 'plan', op: 'is', value: 'pro' }, passed: false, value: 'free' }] },
      { type: 'repeat', result: 'passed' },
      { type: 'page', result: 'waiting', rules: [{ rule: { op: 'path_is', value: '/home', join: 'and' }, passed: false }] },
      { type: 'trigger', result: 'passed', trigger: { type: 'page_load' } },
    ]);

    await identify('ann', { traits: { plan: 'pro' } });
    expect(results(await check(id, tour, HOME))).toEqual(['passed', {}]);
    expect(results(await check(id, tour))).toEqual(['waiting', { page: 'waiting' }]);
    await did(ann, { type: 'guide_shown', flowId: tour.id }, { type: 'guide_completed', flowId: tour.id });
    const after = await check(id, tour, HOME);
    expect(results(after)).toEqual(['failed', { repeat: 'failed' }]);
    expect(after.checks.find(({ type }) => type === 'repeat')).toMatchObject({ history: { state: 'completed', endedAt: expect.any(Number) } });
  });

  it('goes by the release that websites have, not by what is in the editor', async () => {
    const tour = await guide('tour', 'Welcome', { repeat: 'once' });
    const id = await addPerson('ann');
    expect(results(await check(id, tour))).toEqual(['failed', { live: 'failed' }]);
    await ok('POST', '/publish', { itemIds: [tour.id] });
    expect(results(await check(id, tour))).toEqual(['waiting', { live: 'waiting' }]);
    await app.get(ReleaseWorker).run();
    expect(results(await check(id, tour))).toEqual(['passed', {}]);

    // Saved, not published.
    const draft = await ok<Guide>('GET', `/guides/${tour.id}`);
    draft.draft.targeting.people.rules = [{ trait: 'plan', op: 'is_set' }];
    await ok('PUT', `/guides/${tour.id}/draft`, { revision: draft.revision, draft: draft.draft });
    expect(results(await check(id, tour))).toEqual(['passed', {}]);

    await ok('POST', `/guides/${tour.id}/pause`);
    expect(results(await check(id, tour))).toEqual(['passed', {}]);
    await app.get(ReleaseWorker).run();
    expect(results(await check(id, tour))).toEqual(['failed', { live: 'failed' }]);
  });

  it('knows a visit: closed in this one waits, closed in an earlier one shows', async () => {
    const tour = await guide('tour', 'Welcome', { repeat: 'until' });
    await publish(tour);
    const minutesAgo = (n: number) => Date.now() - n * 60_000;
    await did(ann, { type: 'guide_dismissed', flowId: tour.id, at: minutesAgo(50) }, { type: 'custom', name: 'a', at: minutesAgo(25) });
    await app.get(EventWriter).flush();
    const id = await idOf('ann');
    expect(results(await check(id, tour))).toEqual(['waiting', { repeat: 'waiting' }]);
    await admin.query(`update end_users set last_seen_at = now() - interval '45 minutes' where id = $1`, [id]);
    await admin.query(`delete from events where end_user_id = $1 and type = 'custom'`, [id]);
    expect(results(await check(id, tour))).toEqual(['passed', {}]);
  });

  it('counts the other guides for the limits, and names the one that goes first', async () => {
    const [low, high, old] = [await guide('tour', 'Low', { priority: 1 }), await guide('tour', 'High', { priority: 90 }), await guide('tour', 'Old', { priority: 99, repeat: 'once' })];
    await admin.query('update projects set max_per_day = 1 where id = $1', [project]);
    await publish(low, high, old);
    const id = await addPerson('ann');
    await admin.query(`insert into flow_progress (project_id, end_user_id, flow_id, state, last_shown_at, finished_at) values ($1, $2, $3, 'completed', now() - interval '2 days', now())`, [project, id, old.id]);
    const first = await check(id, low);
    expect(results(first)).toEqual(['waiting', { max_per_day: 'waiting' }]);
    expect(first.first).toEqual([{ id: high.id, name: 'High' }]);
    expect(results(await check(id, high))).toEqual(['passed', {}]);

    await admin.query('update flow_progress set last_shown_at = now() where end_user_id = $1', [id]);
    const { checks, first: none } = await check(id, high);
    expect(checks.find(({ type }) => type === 'max_per_day')).toEqual({ type: 'max_per_day', result: 'waiting', shown: 1 });
    expect(none).toEqual([]);
  });

  it('says when the event that starts the guide last came', async () => {
    const tour = await guide('tour', 'Welcome', { trigger: { type: 'event', name: 'paid' } });
    await publish(tour);
    const id = await addPerson('ann');
    expect(await check(id, tour)).toMatchObject({ result: 'waiting', lastEventAt: null });
    const at = Date.now() - 60_000;
    await did(ann, { type: 'custom', name: 'paid', at }, { type: 'custom', name: 'other' });
    expect(await check(id, tour)).toMatchObject({ result: 'waiting', lastEventAt: new Date(at).toISOString() });
  });

  it('refuses what is not there, and an address that is none', async () => {
    const tour = await guide('tour', 'Welcome');
    const id = await addPerson('ann');
    const status = async (person: string, guideId: string, query = '') => (await send('GET', `/people/${person}/guides/${guideId}/check${query}`)).status;
    expect(await status(crypto.randomUUID(), tour.id)).toBe(404);
    expect(await status(id, crypto.randomUUID())).toBe(404);
    expect(await status(id, tour.id, '?url=home')).toBe(400);
    expect(await status(id.toUpperCase(), tour.id.toUpperCase())).toBe(200);
  });
});

describe('reset', () => {
  it('lets a guide start again for this person only, also when an event still waits', async () => {
    const tour = await guide('tour', 'Welcome', { repeat: 'once' });
    const other = await guide('tour', 'Other');
    await publish(tour, other);
    for (const person of ['ann', 'bob']) {
      await did({ type: 'known', id: person }, { type: 'guide_completed', flowId: tour.id }, { type: 'guide_completed', flowId: other.id });
    }
    await app.get(EventWriter).flush();
    const id = await idOf('ann');
    await did(ann, { type: 'guide_shown', flowId: tour.id });
    expect((await send('POST', `/people/${id}/guides/${tour.id}/reset`)).status).toBe(204);
    await app.get(EventWriter).flush();
    const { rows } = await admin.query('select u.external_id, f.flow_id from flow_progress f join end_users u on u.id = f.end_user_id where f.project_id = $1 order by 1, 2', [project]);
    expect(rows).toEqual([{ external_id: 'ann', flow_id: other.id }, ...[tour.id, other.id].sort().map((flow_id) => ({ external_id: 'bob', flow_id }))]);
    expect((await ok<PersonCheck>('GET', `/people/${id}/guides/${tour.id}/check`)).result).toBe('passed');
    expect((await send('POST', `/people/${id}/guides/${crypto.randomUUID()}/reset`)).status).toBe(404);
    expect((await send('POST', `/people/${crypto.randomUUID()}/guides/${tour.id}/reset`)).status).toBe(404);
  });
});

describe('deleting a person', () => {
  /** Every table that has a row with this text anywhere. */
  async function tablesWith(text: string): Promise<string[]> {
    const { rows } = await admin.query<{ name: string }>(
      `select relname as name from pg_class where relnamespace = 'public'::regnamespace and relkind = 'r' order by 1`,
    );
    const found: string[] = [];
    for (const { name } of rows) if ((await admin.query(`select from public.${name} t where position($1 in t::text) > 0 limit 1`, [text])).rowCount) found.push(name);
    return found;
  }

  it('leaves no row with their id, not even one that was on its way', async () => {
    const survey = await guide('survey', 'NPS');
    await publish(survey);
    const [known, browser] = [`ann-${crypto.randomUUID()}`, `browser-${crypto.randomUUID()}`];
    const person = { type: 'known' as const, id: known };
    await did({ type: 'anonymous', id: browser }, { type: 'guide_shown', flowId: survey.id });
    await identify(known, { anonymousId: browser, traits: { plan: 'pro' } });
    await did(person, { type: 'survey_answered', flowId: survey.id, questionId: 'q', answer: 'secret' });
    await did(person, { type: 'custom', name: 'old', at: Date.now() - 6 * DAY });
    await identify('bob');
    await app.get(EventWriter).flush();
    const id = await idOf(known);
    expect((await tablesWith(id)).map((name) => name.replace(/_\d{4}_\d\d$/, ''))).toEqual(expect.arrayContaining(['end_users', 'events', 'flow_progress', 'survey_responses']));

    await did(person, { type: 'custom', name: 'still waiting' });
    expect((await send('DELETE', `/people/${id}`)).status).toBe(204);
    await app.get(EventWriter).flush();
    for (const text of [id, known, browser]) expect([text, await tablesWith(text)]).toEqual([text, []]);
    expect(await found({})).toEqual(['bob']);
    for (const method of ['GET', 'DELETE']) expect((await send(method, `/people/${id}`)).status).toBe(404);
  });

  it('works while their events come in and guides are deleted, without an error', async () => {
    const tour = await guide('tour', 'Stays');
    for (let round = 0; round < 10; round++) {
      const gone = await guide('tour', `Goes ${round}`);
      const id = `p${round}`;
      const person = { type: 'known' as const, id };
      const events = [tour, gone].map((g) => ({ type: 'guide_shown', flowId: g.id }));
      await did({ type: 'anonymous', id: `b${round}` }, ...events);
      await identify(id, { anonymousId: `b${round}` });
      const row = (await search({ search: id })).people[0]!.id;
      const [, , , deleted, guideDeleted] = await Promise.all([
        did(person, ...events),
        did({ type: 'anonymous', id: `b${round}` }, ...events),
        app.get(EventWriter).flush(),
        send('DELETE', `/people/${row}`),
        send('DELETE', `/guides/${gone.id}`),
      ]);
      expect([deleted.status, guideDeleted.status]).toEqual([204, 204]);
      expect((await send('GET', `/people/${row}`)).status).toBe(404);
    }
  }, 30_000);
});
