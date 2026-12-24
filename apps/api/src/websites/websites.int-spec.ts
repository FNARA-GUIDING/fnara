import type { NestExpressApplication } from '@nestjs/platform-express';
import type { AllowedWebsite, ProjectKey, Websites } from '@fnara/contracts';
import { Client } from 'pg';
import { loadEnv } from '../env.js';
import { ProjectKeys } from '../keys/project-keys.js';
import { TurnedAway } from '../sdk/turned-away.js';
import { onlyLocal, signUp } from '../testing/local-stack.js';
import { SdkController } from '../testing/sdk.controller.js';
import { captureLogs, startApp } from '../testing/test-app.js';

// Websites and keys, from the dashboard's endpoints to a request from a website. Everything made here is deleted at the end.
const env = loadEnv();
onlyLocal(env);
const run = crypto.randomUUID();
const project = crypto.randomUUID();
const otherProject = crypto.randomUUID();
const SITE = 'https://app.example.com';

const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let owner: string;
let editor: string;

beforeAll(async () => {
  await admin.connect();
  const [one, two] = await Promise.all([signUp(env, `owner-${run}@example.com`), signUp(env, `editor-${run}@example.com`)]);
  [owner, editor] = [one.token, two.token];
  await admin.query('insert into projects (id, name) values ($1, $3), ($2, $3)', [project, otherProject, run]);
  await admin.query(`insert into memberships values ($1, $2, 'owner'), ($1, $3, 'editor')`, [project, one.id, two.id]);
  ({ app, call } = await startApp(env, { controllers: [SdkController] }));
});
beforeEach(async () => {
  // What the test before still had in memory.
  await app.get(TurnedAway).write();
  for (const table of ['allowed_origins', 'turned_away_origins', 'project_keys']) await admin.query(`delete from ${table} where project_id = any($1)`, [[project, otherProject]]);
});
afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

const ask = (path: string, { method = 'GET', body, token = editor, id = project }: { method?: string; body?: unknown; token?: string; id?: string } = {}) =>
  call(`/v1/projects/${id}/${path}`, {
    method,
    headers: { authorization: `Bearer ${token}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
const add = (origin: string) => ask('websites', { method: 'POST', body: { origin } });
const remove = (origin: string) => ask(`websites?origin=${encodeURIComponent(origin)}`, { method: 'DELETE' });
const ignore = (origin: string) => ask('websites/ignore', { method: 'POST', body: { origin } });
const websites = async () => (await (await ask('websites')).json()) as Websites;
const keys = async () => (await (await ask('keys')).json()) as ProjectKey[];
const replace = async (kind: string, keepOldForDays: number) =>
  (await (await ask('keys', { method: 'POST', token: owner, body: { kind, keepOldForDays } })).json()) as ProjectKey;

/** What the SDK does. */
const send = async (projectKey: string | null, origin = SITE, api = call) =>
  (await api('/sdk/test', { method: 'POST', headers: { origin, 'content-type': 'application/json' }, body: JSON.stringify({ projectKey }) })).status;
const turnedAway = async (count: number) =>
  vi.waitFor(async () => {
    const list = (await websites()).turnedAway;
    expect(list).toHaveLength(count);
    return list;
  }, 5_000);

describe('a website', () => {
  it('is turned away and listed, then allowed, then removed', async () => {
    const { value } = await replace('public', 0);
    const { stored } = app.get(SdkController);
    stored.length = 0;

    expect([await send(value), await send(value)]).toEqual([403, 403]);
    expect(stored).toEqual([]);
    expect(await turnedAway(1)).toEqual([{ origin: SITE, count: 2, firstSeenAt: expect.any(String) as string, lastSeenAt: expect.any(String) as string }]);

    const added = await add(`${SITE}/pricing`);
    expect([added.status, ((await added.json()) as AllowedWebsite).origin]).toEqual([201, SITE]);
    expect(await websites()).toMatchObject({ allowed: [{ origin: SITE }], turnedAway: [] });
    expect(await send(value)).toBe(201);
    expect(stored).toEqual([project]);

    expect((await remove(SITE)).status).toBe(204);
    expect(await send(value)).toBe(403);
    expect((await remove(SITE)).status).toBe(404);
  });

  it('stops within a minute when it was removed through another instance of the API', async () => {
    const { value } = await replace('public', 0);
    await add(SITE);
    const second = await startApp(env, { controllers: [SdkController] });
    try {
      expect(await send(value, SITE, second.call)).toBe(201);
      await remove(SITE);
      const now = Date.now();
      vi.spyOn(Date, 'now').mockReturnValue(now + 45_000);
      expect(await send(value, SITE, second.call)).toBe(403);
    } finally {
      vi.restoreAllMocks();
      await second.app.close();
    }
  });

  it('is covered by a wildcard, which clears every website it covers from the list', async () => {
    const { value } = await replace('public', 0);
    for (const origin of [SITE, 'https://shop.example.com', 'https://example.org']) await send(value, origin);
    await turnedAway(3);
    expect((await add('*.example.com')).status).toBe(201);
    expect((await websites()).turnedAway.map((w) => w.origin)).toEqual(['https://example.org']);
    const { rows } = await admin.query('select origin from turned_away_origins where project_id = $1', [project]);
    expect(rows).toEqual([{ origin: 'https://example.org' }]);
    expect([await send(value, SITE), await send(value, 'https://example.com')]).toEqual([201, 403]);
  });

  it('is listed while another workspace is deleted', async () => {
    // So that the deletion also holds a row of the list.
    await admin.query('insert into turned_away_origins (project_id, origin) values ($1, $2)', [otherProject, SITE]);
    const counts = app.get(TurnedAway);
    await admin.query('begin');
    try {
      await admin.query('delete from projects where id = $1', [otherProject]);
      const started = Date.now();
      for (const id of [otherProject, project]) counts.add(id, SITE);
      await counts.write();
      expect(Date.now() - started).toBeLessThan(2_000);
      expect((await websites()).turnedAway).toMatchObject([{ origin: SITE, count: 1 }]);
    } finally {
      await admin.query('rollback');
    }
  });

  it('can be ignored: still refused, no longer listed', async () => {
    const { value } = await replace('public', 0);
    await send(value);
    await turnedAway(1);
    expect((await ignore(SITE)).status).toBe(204);
    expect(await send(value)).toBe(403);
    await vi.waitFor(async () => {
      const { rows } = await admin.query('select count::int from turned_away_origins where project_id = $1', [project]);
      expect(rows).toEqual([{ count: 2 }]);
    }, 5_000);
    expect((await websites()).turnedAway).toEqual([]);
    expect((await ignore('https://never.example.com')).status).toBe(404);
  });

  it('can be added twice, up to a limit, and must be readable', async () => {
    expect([(await add(SITE)).status, (await add(SITE)).status]).toEqual([201, 201]);
    expect((await websites()).allowed).toHaveLength(1);
    const wrong = await add('https://*.com');
    expect([wrong.status, await wrong.json()]).toMatchObject([400, { code: 'invalid_input', fields: [{ path: 'origin' }] }]);
    await admin.query(`insert into allowed_origins select $1, 'https://' || n || '.example.com' from generate_series(1, 99) n`, [project]);
    expect([(await add('https://one-more.example.com')).status, (await add(SITE)).status]).toEqual([409, 201]);
  });

  it('list keeps the latest 100, and every ignored one', async () => {
    const { value } = await replace('public', 0);
    await admin.query(
      `insert into turned_away_origins (project_id, origin, last_seen_at, ignored_at)
       select $1, 'https://' || n || '.example.com', now() - n * interval '1 hour', case when n > 100 then now() end from generate_series(1, 105) n`,
      [project],
    );
    await send(value);
    await vi.waitFor(async () => expect((await websites()).turnedAway[0]?.origin).toBe(SITE), 5_000);
    const { turnedAway: list } = await websites();
    expect(list).toHaveLength(100);
    expect(list.map((w) => w.origin)).not.toContain('https://100.example.com');
    const { rows } = await admin.query('select count(*)::int from turned_away_origins where project_id = $1 and ignored_at is not null', [project]);
    expect(rows).toEqual([{ count: 5 }]);
  });

  it('of another project stays out of reach', async () => {
    await admin.query('insert into allowed_origins values ($1, $2)', [otherProject, SITE]);
    await admin.query('insert into turned_away_origins (project_id, origin) values ($1, $2)', [otherProject, 'https://x.example.org']);
    for (const init of [{}, { method: 'POST', body: { origin: SITE } }]) expect((await ask('websites', { ...init, id: otherProject })).status).toBe(404);
    expect([(await remove(SITE)).status, (await ignore('https://x.example.org')).status]).toEqual([404, 404]);
    const { rows } = await admin.query('select origin from allowed_origins where project_id = $1', [otherProject]);
    expect(rows).toEqual([{ origin: SITE }]);
  });
});

describe('a key', () => {
  it('is replaced by an owner only, and seen by every member', async () => {
    expect((await ask('keys', { method: 'POST', body: { kind: 'public', keepOldForDays: 7 } })).status).toBe(403);
    const { value } = await replace('public', 0);
    expect(value).toMatch(/^pk_[\w-]{32}$/);
    expect(await keys()).toEqual([{ kind: 'public', value, createdAt: expect.any(String) as string, validUntil: null }]);
    expect((await ask('keys', { method: 'POST', token: owner, body: { kind: 'public' } })).status).toBe(400);
  });

  it('that was replaced works for the days given, or stops at once', async () => {
    await add(SITE);
    const first = await replace('public', 7);
    const second = await replace('public', 7);
    expect([await send(first.value), await send(second.value)]).toEqual([201, 201]);
    const old = (await keys()).find((key) => key.value === first.value);
    expect(new Date(old!.validUntil!).getTime() / 86_400_000).toBeCloseTo(Date.now() / 86_400_000 + 7, 1);

    // The first one gets no extra days, and 0 days stops both.
    await replace('public', 30);
    expect((await keys()).find((key) => key.value === first.value)).toEqual(old);
    const last = await replace('public', 0);
    expect([await send(first.value), await send(second.value), await send(last.value)]).toEqual([401, 401, 201]);
    expect(await keys()).toHaveLength(1);
  });

  it('stays the only current one when two people replace it at once', async () => {
    await Promise.all(Array.from({ length: 5 }, () => replace('public', 1)));
    expect((await keys()).filter((key) => key.validUntil === null)).toHaveLength(1);
    expect(await keys()).toHaveLength(5);
  });

  it('for signing is shown once, encrypted in the database, and no use as a public key', async () => {
    await add(SITE);
    const first = await replace('signing', 7);
    const second = await replace('signing', 7);
    expect(first.value).toMatch(/^sk_[\w-]{32}$/);
    expect((await keys()).map((key) => key.value)).toEqual([null, null]);
    const { rows } = await admin.query<{ value: string }>('select value from project_keys where project_id = $1', [project]);
    expect(JSON.stringify(rows)).not.toContain('sk_');
    expect([await send(rows[0]!.value), await send(first.value)]).toEqual([401, 401]);

    expect(await app.get(ProjectKeys).signingSecrets(project)).toEqual([second.value, first.value]);
    const third = await replace('signing', 0);
    expect(await app.get(ProjectKeys).signingSecrets(project)).toEqual([third.value]);
    expect(await app.get(ProjectKeys).signingSecrets(otherProject)).toEqual([]);
  });

  it('for signing cannot be made without API_SECRETS_KEY, and the current one stays', async () => {
    const { value } = await replace('signing', 0);
    const plain = await startApp({ ...env, API_SECRETS_KEY: undefined });
    const logs = captureLogs();
    try {
      const response = await plain.call(`/v1/projects/${project}/keys`, {
        method: 'POST',
        headers: { authorization: `Bearer ${owner}`, 'content-type': 'application/json' },
        body: JSON.stringify({ kind: 'signing', keepOldForDays: 0 }),
      });
      expect([response.status, await response.json()]).toMatchObject([503, { message: 'Signing secrets are not set up on this server.' }]);
    } finally {
      logs.stop();
      await plain.app.close();
    }
    expect(await app.get(ProjectKeys).signingSecrets(project)).toEqual([value]);
  });
});
