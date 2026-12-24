import type { ApiErrorBody } from '@fnara/contracts';
import { createHmac } from 'node:crypto';
import { DatabaseError } from 'pg';
import type { Queryable } from '../database.js';
import { loadEnv } from '../env.js';
import { ApiError } from '../http/api-error.js';
import { seal } from '../keys/secret-box.js';
import { captureLogs, startApp } from '../testing/test-app.js';
import { EventWriter, MAX_WAITING } from './event-writer.js';

// The whole application, with a pretend database that can be slow, away or picky. `events.int-spec.ts` uses the real one.
const SECRETS_KEY = Buffer.alloc(32, 1).toString('base64');
const env = loadEnv({ API_DATABASE_URL: 'postgres://fnara_api@127.0.0.1:1/x', SUPABASE_URL: 'http://auth.test', API_SECRETS_KEY: SECRETS_KEY });
const SITE = 'https://app.example.com';
const ANONYMOUS = { type: 'anonymous', id: 'browser-1' };

interface Written {
  id: string;
  name: string;
}

async function start() {
  const state = {
    signing: [] as string[],
    /** Committed. */
    written: [] as Written[],
    /** Runs before each write. */
    before: (async () => {}) as (group: Written[]) => Promise<void>,
  };
  const query = async (text: string, values: unknown[] = []) => {
    if (text.includes("kind = 'public'")) return [{ projectId: 'project-a', origins: [SITE], validUntil: null }];
    if (text.includes("kind = 'signing'")) return state.signing.map((secret) => ({ value: seal(secret, Buffer.from(SECRETS_KEY, 'base64'), 'project-a') }));
    if (text.includes('into end_users') && text.includes('json')) {
      return (JSON.parse(values[0] as string) as { key: string }[]).map(({ key }) => ({ project_id: 'project-a', key, id: key }));
    }
    return [];
  };
  const database = {
    query,
    transaction: async (work: (tx: Queryable) => Promise<unknown>) => {
      let group: Written[] = [];
      await work({
        query: async (text, values) => {
          if (text.includes('into events')) group = JSON.parse(values![0] as string) as Written[];
          return (await query(text, values)) as never[];
        },
      });
      await state.before(group);
      state.written.push(...group);
    },
  } as unknown as Queryable;
  const { app, call } = await startApp(env, { database });
  const send = (events: unknown[], { person = ANONYMOUS as object, path = 'events', type = 'application/json', ...extra } = {}) =>
    call(`/sdk/${path}`, { method: 'POST', headers: { origin: SITE, 'content-type': type }, body: JSON.stringify({ projectKey: 'pk_a', person, events, ...extra }) });
  return { app, send, state, writer: app.get(EventWriter), names: () => state.written.map((event) => event.name) };
}

const custom = (name: string, at = Date.now()) => ({ id: crypto.randomUUID(), release: 1, at, type: 'custom', name });
const never = () => new Promise<never>(() => undefined);
const away = async () => {
  throw new ApiError('unavailable');
};

let logs: ReturnType<typeof captureLogs>;
let api: Awaited<ReturnType<typeof start>>;
let closed: boolean;
const close = async () => {
  closed = true;
  await api.app.close();
};
beforeEach(async () => {
  logs = captureLogs();
  closed = false;
  api = await start();
});
afterEach(async () => {
  api.state.before = async () => {};
  if (!closed) await close();
  logs.stop();
});

describe('POST /sdk/events', () => {
  it('answers while the database hangs', async () => {
    api.state.before = never;
    const begin = performance.now();
    for (let i = 0; i < 10; i++) {
      const response = await api.send([custom('a')]);
      expect([response.status, await response.json()]).toEqual([202, { accepted: 1, refused: 0 }]);
      // Long enough for a write to start and hang.
      if (i === 0) await new Promise((resolve) => setTimeout(resolve, 300));
    }
    expect(performance.now() - begin).toBeLessThan(2_000);
    expect(api.state.written).toEqual([]);
    // Nothing waits for the hanging write any more when the test ends.
    vi.spyOn(api.writer, 'beforeApplicationShutdown').mockResolvedValue();
  });

  it('takes what sendBeacon sends, and writes requests together', async () => {
    let writes = 0;
    api.state.before = async () => void writes++;
    await Promise.all(['a', 'b', 'c'].map((name) => api.send([custom(name)], { type: 'text/plain;charset=UTF-8' })));
    await vi.waitFor(() => expect(api.names().sort()).toEqual(['a', 'b', 'c']), 3_000);
    expect(writes).toBeLessThan(3);
  });

  it('refuses an event that is wrong or from a clock that is far off, and keeps the others', async () => {
    const HOUR = 3_600_000;
    const now = Date.now();
    const events = [custom('good'), custom(' '), custom('future', now + 2 * HOUR), custom('past', now - 8 * 24 * HOUR), custom('late', now - 6 * 24 * HOUR)];
    expect(await (await api.send(events)).json()).toEqual({ accepted: 2, refused: 3 });
    await api.writer.flush();
    expect(api.names()).toEqual(['good', 'late']);
  });

  it('refuses a batch that is too big or has no person', async () => {
    expect((await api.send(Array.from({ length: 51 }, () => custom('a')))).status).toBe(400);
    expect((await api.send([custom('x'.repeat(200_000))])).status).toBe(413);
    expect((await api.send([custom('a')], { person: { type: 'known' } })).status).toBe(400);
    await api.writer.flush();
    expect(api.state.written).toEqual([]);
  });

  it('removes what Postgres cannot store', async () => {
    await api.send([custom('a\0b\ud83d')]);
    await api.writer.flush();
    expect(api.names()).toEqual(['ab\ufffd']);
  });

  it('keeps events while the database is away, and writes them once when it is back', async () => {
    api.state.before = away;
    await api.send([custom('a')]);
    await api.writer.flush();
    await api.send([custom('b')]);
    expect(api.state.written).toEqual([]);
    api.state.before = async () => {};
    await vi.waitFor(() => expect(api.names()).toEqual(['a', 'b']), 3_000);
  });

  it.each(['21000', '22P02', '23503', '54000'])('loses only the event that the database refuses with %s', async (code) => {
    api.state.before = async (group) => {
      if (group.some((event) => event.name === 'bad')) throw Object.assign(new DatabaseError('no', 1, 'error'), { code });
    };
    await api.send([custom('a'), custom('b'), custom('bad'), custom('c')]);
    await api.writer.flush();
    expect(api.names()).toEqual(['a', 'b', 'c']);
    expect(logs.text()).toContain('Event dropped');
  });

  it('answers 503 instead of taking more than it can hold, so the browser keeps its events', async () => {
    api.state.before = away;
    api.writer.add(Array.from({ length: MAX_WAITING }, () => ({ projectId: 'project-a', person: { type: 'anonymous', id: 'a' }, event: custom('a') }) as never));
    const response = await api.send([custom('b')]);
    expect([response.status, ((await response.json()) as ApiErrorBody).code]).toEqual([503, 'unavailable']);
    vi.spyOn(api.writer, 'beforeApplicationShutdown').mockResolvedValue();
  });

  it('writes what waits before it stops, also when the database is away for a moment, and takes nothing after', async () => {
    let tries = 0;
    api.state.before = async () => {
      if (++tries === 1) await away();
    };
    await api.send([custom('a')]);
    await close();
    expect(api.names()).toEqual(['a']);
    expect(() => api.writer.add([])).toThrow(ApiError);
  });
});

describe('with a signing secret', () => {
  const hash = (id: string, secret: string) => createHmac('sha256', secret).update(id).digest('hex');
  const status = async (person: object, path = 'events') => (await api.send([custom('a')], { person, path })).status;
  beforeEach(() => void (api.state.signing = ['sk_new', 'sk_old']));

  it.each(['events', 'identify'])('%s refuses a known person without a right hash', async (path) => {
    for (const wrong of [undefined, hash('u2', 'sk_new'), hash('u1', 'sk_other')]) expect(await status({ type: 'known', id: 'u1', hash: wrong }, path)).toBe(403);
    await api.writer.flush();
    expect(api.state.written).toEqual([]);
  });

  it('takes a hash made with the current or the former secret, and anonymous people', async () => {
    expect(await status({ type: 'known', id: 'jón', hash: hash('jón', 'sk_new') })).toBe(202);
    expect(await status({ type: 'known', id: 'u1', hash: hash('u1', 'sk_old').toUpperCase() })).toBe(202);
    expect(await status(ANONYMOUS)).toBe(202);
  });
});

it('without a signing secret, takes a known person as they are', async () => {
  expect((await api.send([custom('a')], { person: { type: 'known', id: 'u1' } })).status).toBe(202);
});
