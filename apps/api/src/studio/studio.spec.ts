import type { ApiErrorBody } from '@fnara/contracts';
import { DatabaseError } from 'pg';
import type { Queryable } from '../database.js';
import { loadEnv } from '../env.js';
import { captureLogs, startApp } from '../testing/test-app.js';
import { hashToken } from './studio-tokens.js';

// The whole application with a pretend database that knows no link and no session. `studio.int-spec.ts` uses a real one.
const env = loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@127.0.0.1:1/x', SUPABASE_URL: 'http://auth.test', API_PROXY_HOPS: '1' });
const SITE = 'https://app.example.com';

async function start() {
  const state = { values: [] as unknown[], broken: false };
  const query = async (text: string, values: unknown[] = []) => {
    if (text.includes('project_keys')) return [{ projectId: 'project-a', origins: [SITE], validUntil: null }];
    if (text.includes('allowed_origins')) return [{ origin: SITE }];
    state.values.push(...values);
    if (state.broken) throw Object.assign(new DatabaseError('duplicate key value', 1, 'error'), { code: '23505', detail: `Key (token_hash)=(${String(values[0])})` });
    return [];
  };
  const database = { query, transaction: (work: (tx: Queryable) => unknown) => work({ query } as Queryable), transactionWithRetry: (work: (tx: Queryable) => unknown) => work({ query } as Queryable) };
  const { app, call } = await startApp(env, { database: database as unknown as Queryable, studioLimits: { links: 20, failedStarts: 3 } });
  const send = async (path: string, body: object, address = '1.1.1.1') => {
    const response = await call(`/sdk/studio/${path}`, {
      method: 'POST',
      headers: { origin: SITE, 'content-type': 'application/json', 'x-forwarded-for': address },
      body: JSON.stringify({ projectKey: 'pk_a', ...body }),
    });
    const text = await response.text();
    return { status: response.status, body: (text ? JSON.parse(text) : undefined) as ApiErrorBody | undefined };
  };
  return { app, send, state };
}

let logs: ReturnType<typeof captureLogs>;
let running: Awaited<ReturnType<typeof start>>;
beforeEach(async () => {
  logs = captureLogs();
  running = await start();
});
afterEach(async () => {
  await running.app.close();
  logs.stop();
});

const element = { selectors: [{ kind: 'testid', value: 'save' }], grade: 'stable' };

describe('/sdk/studio', () => {
  it('stops guessing: a few failed starts a minute per address', async () => {
    const { send } = running;
    const statuses = [];
    for (let i = 0; i < 4; i++) statuses.push((await send('start', { token: `guess-${i}` })).status);
    expect(statuses).toEqual([401, 401, 401, 429]);
    expect((await send('start', { token: 'guess' }, '2.2.2.2')).status).toBe(401);
  });

  it('counts guesses that arrive at the same moment', async () => {
    const answers = await Promise.all(Array.from({ length: 10 }, (_, i) => running.send('start', { token: `guess-${i}` })));
    expect(answers.filter(({ status }) => status === 401)).toHaveLength(3);
    expect(answers.filter(({ status }) => status === 429)).toHaveLength(7);
  });

  it('answers a session that does not work the same way, and says nothing when it ends one', async () => {
    const { send } = running;
    const read = await send('guide', { session: 'nope' });
    expect(read.status).toBe(401);
    expect(await send('element', { session: 'other', element })).toEqual(read);
    expect(await send('end', { session: 'nope' })).toEqual({ status: 204, body: undefined });
  });

  it('keeps tokens out of the database, the answers and the logs', async () => {
    const { send, state } = running;
    const secrets = ['link-secret-1', 'session-secret-2', 'session-secret-3', 'session-secret-4'];
    const answers = [
      await send('start', { token: secrets[0] }),
      await send('guide', { session: secrets[1] }),
      await send('element', { session: secrets[2], element }),
      await send('end', { session: secrets[3] }),
      // Wrong in shape, so refused before the service.
      await send('element', { session: secrets[2], element: { ...element, grade: 'missing' } }),
    ];
    // A database error that quotes the value is a 500, which is logged.
    state.broken = true;
    answers.push(await send('guide', { session: secrets[1] }), await send('start', { token: secrets[0] }));
    expect(answers.map(({ status }) => status)).toEqual([401, 401, 401, 204, 400, 500, 500]);
    expect(state.values).toContain(hashToken(secrets[0]!));
    expect(logs.text()).toContain('duplicate key value');
    for (const secret of secrets) {
      expect(state.values).not.toContain(secret);
      expect(JSON.stringify(answers)).not.toContain(secret);
      expect(logs.text()).not.toContain(secret);
      expect(logs.text()).not.toContain(hashToken(secret));
    }
  });

  it('does not count a start that the server could not answer', async () => {
    const { send, state } = running;
    state.broken = true;
    for (let i = 0; i < 5; i++) expect((await send('start', { token: 'link' })).status).toBe(500);
  });
});
