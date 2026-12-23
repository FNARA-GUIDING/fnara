import type { NestExpressApplication } from '@nestjs/platform-express';
import type { ApiErrorBody } from '@fnara/contracts';
import { decodeJwt, type JWTPayload, SignJWT, UnsecuredJWT } from 'jose';
import { Client } from 'pg';
import { Database } from './database.js';
import { loadEnv } from './env.js';
import { ProjectController } from './testing/project.controller.js';
import { captureLogs, startApp, withToken } from './testing/test-app.js';

// Against the local stack (`pnpm dev:db`), with people who really sign up. Everything made here is deleted at the end.
const env = loadEnv();
const DEMO = '00000000-0000-0000-0000-000000000001';
const run = crypto.randomUUID();
const project = crypto.randomUUID();
const otherProject = crypto.randomUUID();

// Variables of the shell win over docker/dev/dev.env.
if (![process.env.DATABASE_URL, env.API_DATABASE_URL, env.SUPABASE_URL].every((url) => new URL(url!).hostname === '127.0.0.1')) {
  throw new Error('These tests write to the database: they run only against the local stack');
}
const admin = new Client({ connectionString: process.env.DATABASE_URL });
let app: NestExpressApplication;
let call: Awaited<ReturnType<typeof startApp>>['call'];
let db: Database;
let owner: { id: string; token: string };
let editor: { id: string; token: string };

async function signUp(name: string) {
  const response = await fetch(`${env.SUPABASE_URL}/auth/v1/signup`, {
    method: 'POST',
    headers: { apikey: process.env.SUPABASE_ANON_KEY!, 'content-type': 'application/json' },
    body: JSON.stringify({ email: `${name}-${run}@example.com`, password: crypto.randomUUID() }),
  });
  const { access_token: token } = (await response.json()) as { access_token?: string };
  if (!token) throw new Error(`Sign-up failed: ${response.status}. Is the local stack running (pnpm dev:db)?`);
  return { id: decodeJwt(token).sub!, token };
}

/** The owner's own token, changed and signed again. */
const forged = (change: JWTPayload, secret = env.SUPABASE_JWT_SECRET!) =>
  new SignJWT({ ...decodeJwt(owner.token), ...change }).setProtectedHeader({ alg: 'HS256' }).sign(new TextEncoder().encode(secret));

beforeAll(async () => {
  await admin.connect();
  [owner, editor] = await Promise.all([signUp('owner'), signUp('editor')]);
  await admin.query('insert into projects (id, name) values ($1, $3), ($2, $3)', [project, otherProject, run]);
  await admin.query(`insert into memberships values ($1, $2, 'owner'), ($1, $3, 'editor')`, [project, owner.id, editor.id]);
  ({ app, call } = await startApp(env, { controllers: [ProjectController], mayCallSdk: (origin) => origin === 'https://customer.example.com' }));
  db = app.get(Database);
});

afterAll(async () => {
  await app?.close();
  await admin.query('delete from projects where name = $1', [run]);
  await admin.query('delete from auth.users where email like $1', [`%${run}@example.com`]);
  await admin.end();
});

async function status(path: string, init?: RequestInit) {
  return (await call(path, init)).status;
}

describe('GET /v1/me', () => {
  it('returns the account of the token', async () => {
    const response = await call('/v1/me', withToken(owner.token));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ id: owner.id, email: `owner-${run}@example.com`, name: `owner-${run}` });
  });

  it.each<[string, () => Promise<RequestInit> | RequestInit]>([
    ['no token', () => ({})],
    ['another scheme', () => ({ headers: { authorization: `Basic ${owner.token}` } })],
    ['the anon key', () => withToken(process.env.SUPABASE_ANON_KEY!)],
    ['a changed signature', () => withToken(owner.token.replace(/\.[^.]+$/, `.${'A'.repeat(43)}`))],
    ['another secret', async () => withToken(await forged({}, 'another-secret-with-at-least-32-characters'))],
    ['an expired token', async () => withToken(await forged({ exp: Math.floor(Date.now() / 1000) - 1 }))],
    ['another audience', async () => withToken(await forged({ aud: 'other' }))],
    ['another issuer', async () => withToken(await forged({ iss: 'http://127.0.0.1:54321/other' }))],
    ['alg none', () => withToken(new UnsecuredJWT(decodeJwt(owner.token)).encode())],
    ['an anonymous user', async () => withToken(await forged({ is_anonymous: true }))],
  ])('refuses %s', async (_, init) => {
    const response = await call('/v1/me', await init());
    expect(response.status).toBe(401);
    expect(await response.json()).toEqual({ code: 'unauthorized', message: 'Sign in to continue.', fields: [] });
  });

  it('refuses a valid token whose account was deleted', async () => {
    const gone = await signUp('gone');
    expect(await status('/v1/me', withToken(gone.token))).toBe(200);
    await admin.query('delete from auth.users where id = $1', [gone.id]);
    expect(await status('/v1/me', withToken(gone.token))).toBe(401);
  });
});

describe('a project', () => {
  it('opens for its members, with their role', async () => {
    expect(await (await call(`/v1/projects/${project}`, withToken(owner.token))).json()).toEqual({ id: project, role: 'owner' });
    expect(await (await call(`/v1/projects/${project.toUpperCase()}`, withToken(editor.token))).json()).toEqual({ id: project, role: 'editor' });
  });

  it("answers the same 404 for someone else's, an unknown and a wrong id", async () => {
    const answers = await Promise.all(
      [otherProject, DEMO, crypto.randomUUID(), 'nonsense'].map(async (id) => {
        const response = await call(`/v1/projects/${id}`, withToken(owner.token));
        return { status: response.status, body: (await response.json()) as ApiErrorBody };
      }),
    );
    expect(answers[0]).toMatchObject({ status: 404, body: { code: 'not_found' } });
    for (const answer of answers) expect(answer).toEqual(answers[0]);
  });

  it('refuses editors what only owners may do, and strangers as before', async () => {
    const init = (token: string) => ({ method: 'POST', ...withToken(token) });
    expect(await status(`/v1/projects/${project}/owners`, init(owner.token))).toBe(201);
    expect(await status(`/v1/projects/${project}/owners`, init(editor.token))).toBe(403);
    expect(await status(`/v1/projects/${otherProject}/owners`, init(editor.token))).toBe(404);
    expect(await status(`/v1/projects/${project}/owners`, { method: 'POST' })).toBe(401);
  });

  it('refuses a NUL character, in text and in JSON', async () => {
    const send = (path: string, name: string) =>
      call(`/v1/projects/${project}/${path}`, {
        method: 'POST',
        body: JSON.stringify({ name, steps: [] }),
        headers: { authorization: `Bearer ${editor.token}`, 'content-type': 'application/json' },
      });
    for (const path of ['text', 'json']) {
      const response = await send(path, 'a\0b');
      expect(response.status).toBe(400);
      expect(await response.json()).toMatchObject({ code: 'bad_request' });
      expect((await send(path, 'ab')).status).toBe(201);
    }
  });

  it('says which fields of a body are wrong', async () => {
    const response = await call(`/v1/projects/${project}/guides`, {
      method: 'POST',
      body: JSON.stringify({ name: 'Welcome', steps: [{ title: 'One' }, {}] }),
      headers: { authorization: `Bearer ${editor.token}`, 'content-type': 'application/json' },
    });
    expect(response.status).toBe(400);
    expect(await response.json()).toMatchObject({ code: 'invalid_input', fields: [{ path: 'steps.1.title', message: 'This is required' }] });
  });
});

describe('CORS', () => {
  it.each([
    ['/v1/me', 'http://localhost:4200', true],
    ['/v1/me', 'https://customer.example.com', false],
    ['/sdk/events', 'https://customer.example.com', true],
    ['/sdk/events', 'http://localhost:4200', false],
    ['/health', 'http://localhost:4200', false],
  ])('%s from %s: %s', async (path, origin, allowed) => {
    const response = await call(path, { method: 'OPTIONS', headers: { origin, 'access-control-request-method': 'GET' } });
    expect(response.headers.get('access-control-allow-origin')).toBe(allowed ? origin : null);
  });
});

describe('the database', () => {
  const folders = async () => (await db.query<{ name: string }>('select name from folders where project_id = $1 order by name', [project])).map((f) => f.name);
  const insert = 'insert into folders (project_id, name) values ($1, $2)';

  it('keeps what a transaction did, or none of it', async () => {
    const result = await db.transaction(async (tx) => {
      await tx.query(insert, [project, 'kept']);
      return 'done';
    });
    expect(result).toBe('done');

    const failure = new Error('stop');
    await expect(
      db.transaction(async (tx) => {
        await tx.query(insert, [project, 'lost']);
        throw failure;
      }),
    ).rejects.toBe(failure);
    await expect(
      db.transaction(async (tx) => {
        await tx.query(insert, [project, 'lost']);
        await tx.query(insert, [project, 'kept']);
      }),
    ).rejects.toMatchObject({ code: '23505' });
    expect(await folders()).toEqual(['kept']);
  });

  it('does not pretend to commit after a failure that was swallowed', async () => {
    await expect(
      db.transaction(async (tx) => {
        await tx.query(insert, [project, 'lost']);
        await tx.query('select 1 / 0').catch(() => undefined);
      }),
    ).rejects.toThrow(/rolled back/);
    expect(await folders()).toEqual(['kept']);
  });

  it('gives connections back, also after failures', async () => {
    // More than the pool holds.
    await Promise.all(Array.from({ length: 30 }, () => db.transaction((tx) => tx.query('select 1 / 0')).catch(() => undefined)));
    await Promise.all(Array.from({ length: 30 }, () => db.query('select nothing').catch(() => undefined)));
    expect(await db.query('select 1 as one')).toEqual([{ one: 1 }]);
  });

  it('survives a connection that breaks, inside a transaction too', async () => {
    const logs = captureLogs();
    try {
      await expect(
        db.transaction(async (tx) => {
          const [{ pid }] = (await tx.query<{ pid: number }>('select pg_backend_pid() as pid')) as [{ pid: number }];
          await admin.query('select pg_terminate_backend($1)', [pid]);
          await new Promise((done) => setTimeout(done, 100));
          await tx.query('select 1');
        }),
      ).rejects.toMatchObject({ status: 503 });
    } finally {
      logs.stop();
    }
    expect(logs.text()).toContain('Connection lost');
    expect(await db.query('select 1 as one')).toEqual([{ one: 1 }]);
  });

  it('says that the service is unavailable when the connection ends during a statement', async () => {
    const logs = captureLogs();
    try {
      await expect(db.query('select pg_terminate_backend(pg_backend_pid())')).rejects.toMatchObject({ status: 503 });
    } finally {
      logs.stop();
    }
  });

  it('stops statements that take too long', async () => {
    const [limits] = await db.query(`select current_user as user, current_setting('statement_timeout') as statement, current_setting('idle_in_transaction_session_timeout') as idle`);
    expect(limits).toEqual({ user: 'fnara_api', statement: '15s', idle: '15s' });
    await expect(
      db.transaction(async (tx) => {
        await tx.query(`set local statement_timeout = '50ms'`);
        await tx.query('select pg_sleep(5)');
      }),
    ).rejects.toMatchObject({ code: '57014' });
  });

  it.each(['create table public.mine (id int)', 'select * from auth.users', 'set role postgres', 'truncate public.folders'])('refuses the API: %s', async (statement) => {
    await expect(db.query(statement)).rejects.toMatchObject({ code: '42501' });
  });
});
