import type { ApiErrorBody } from '@fnara/contracts';
import type { Queryable } from '../database.js';
import { loadEnv } from '../env.js';
import { SdkController } from '../testing/sdk.controller.js';
import { captureLogs, startApp } from '../testing/test-app.js';
import type { Limits } from './rate-limits.js';

// The whole application, with two projects in a pretend database.
const env = loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@127.0.0.1:1/x', SUPABASE_URL: 'http://auth.test', API_PROXY_HOPS: '1' });
const SITE = 'https://app.example.com';
const OTHER = 'https://other.test';

async function start(limits?: Limits) {
  const keys: Record<string, { projectId: string; origins: string[]; validUntil: Date | null }> = {
    pk_a: { projectId: 'project-a', origins: [SITE, 'https://*.example.org'], validUntil: null },
    pk_b: { projectId: 'project-b', origins: [SITE], validUntil: null },
  };
  const state = { lookups: 0, counted: [] as unknown[] };
  const database = {
    query: async (text: string, values: unknown[] = []) => {
      if (text.includes('project_keys')) state.lookups++;
      const key = keys[values[0] as string];
      return text.includes('project_keys') && key ? [structuredClone(key)] : [];
    },
    transaction: (work: (tx: Queryable) => Promise<unknown>) =>
      work({ query: async (text, values) => (text.includes('insert into turned_away') && state.counted.push(values), []) }),
  } as unknown as Queryable;
  const { app, call } = await startApp(env, { controllers: [SdkController], database, limits });
  const send = (projectKey: unknown, { origin = SITE as string | null, address = '1.1.1.1', person = 'someone', type = 'application/json' } = {}) =>
    call('/sdk/events', {
      method: 'POST',
      headers: { 'content-type': type, 'x-forwarded-for': address, ...(origin && { origin }) },
      body: JSON.stringify({ projectKey, person: { type: 'anonymous', id: person } }),
    });
  return { app, call, send, keys, state, stored: app.get(SdkController).stored };
}

const opened = (response: Response) => response.headers.get('access-control-allow-origin');
const code = async (response: Response) => ((await response.json()) as ApiErrorBody).code;

let logs: ReturnType<typeof captureLogs>;
let running: Awaited<ReturnType<typeof start>> | undefined;
const started = async (limits?: Limits) => (running = await start(limits));
beforeEach(() => void (logs = captureLogs()));
afterEach(async () => {
  vi.restoreAllMocks();
  await running?.app.close();
  running = undefined;
  logs.stop();
});

describe('/sdk', () => {
  it('takes requests from allowed websites, also as sendBeacon sends them', async () => {
    const { send, stored } = await started();
    const response = await send('pk_a');
    expect([response.status, opened(response), await response.json()]).toEqual([201, SITE, { projectId: 'project-a' }]);
    expect((await send('pk_a', { origin: 'https://shop.example.org', type: 'text/plain;charset=UTF-8' })).status).toBe(201);
    expect((await send('pk_b')).status).toBe(201);
    expect(stored).toEqual(['project-a', 'project-a', 'project-b']);
  });

  it('refuses every other website, stores nothing, and counts each request once', async () => {
    const { app, send, stored, state } = await started();
    for (const origin of [OTHER, OTHER, 'https://example.org', 'null', null]) {
      const response = await send('pk_a', { origin });
      expect([response.status, opened(response), await code(response)]).toEqual([403, null, 'forbidden']);
    }
    expect(stored).toEqual([]);
    await app.close();
    expect(state.counted).toEqual([[['project-a', 'project-a'], [OTHER, 'https://example.org'], [2, 1]]]);
  });

  it('answers every preflight, so that a refused website gets as far as being counted', async () => {
    const { call, state } = await started();
    const response = await call('/sdk/events', { method: 'OPTIONS', headers: { origin: OTHER, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' } });
    expect([response.status, opened(response)]).toEqual([204, OTHER]);
    expect(state.lookups).toBe(0);
  });

  it('refuses a key that is unknown, unreadable, missing or past its last day', async () => {
    const { send, keys, stored } = await started();
    keys.pk_old = { ...keys.pk_a!, validUntil: new Date(Date.now() - 1) };
    keys.pk_soon = { ...keys.pk_a!, validUntil: new Date(Date.now() + 10_000) };
    for (const key of ['pk_nobody', 'pk_old', { a: 1 }, undefined]) {
      const response = await send(key);
      expect([response.status, opened(response), await code(response)]).toEqual([401, null, 'unauthorized']);
    }
    expect((await send('pk_soon')).status).toBe(201);
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 11_000);
    expect((await send('pk_soon')).status).toBe(401);
    expect(stored).toHaveLength(1);
  });

  it('asks the database once for many requests, and again in time to stop a removed website within a minute', async () => {
    const { send, keys, state } = await started();
    await Promise.all(Array.from({ length: 20 }, () => send('pk_a')));
    expect(state.lookups).toBe(1);
    keys.pk_a!.origins = [];
    const now = Date.now();
    vi.spyOn(Date, 'now').mockReturnValue(now + 45_000);
    expect((await send('pk_a')).status).toBe(403);
  });

  it('answers 429 over a limit, in a way the page can read, and never to another workspace', async () => {
    const { send, stored } = await started({ person: 2, address: 3, key: 4 });
    const statuses = async (...requests: Parameters<typeof send>[]) => {
      const answers: number[] = [];
      for (const request of requests) answers.push((await send(...request)).status);
      return answers;
    };
    // The person, then the address, then the key.
    expect(await statuses(['pk_a'], ['pk_a'], ['pk_a'])).toEqual([201, 201, 429]);
    expect(await statuses(['pk_a', { person: 'two' }], ['pk_a', { person: 'three' }])).toEqual([201, 429]);
    expect(await statuses(['pk_a', { person: 'four', address: '2.2.2.2' }], ['pk_a', { person: 'five', address: '3.3.3.3' }])).toEqual([201, 429]);
    const refused = await send('pk_a', { person: 'five', address: '3.3.3.3' });
    expect([opened(refused), await code(refused)]).toEqual([SITE, 'too_many_requests']);
    expect(stored).toHaveLength(4);
    // Same website, address and person.
    expect(await statuses(['pk_b'])).toEqual([201]);
  });

  it('does not let a refused website use up the limits', async () => {
    const { send } = await started({ person: 1, address: 1, key: 1 });
    for (let i = 0; i < 3; i++) expect((await send('pk_a', { origin: OTHER })).status).toBe(403);
    expect((await send('pk_a')).status).toBe(201);
  });
});
