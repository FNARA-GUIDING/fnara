import type { Database, Queryable } from '../database.js';
import { captureLogs } from '../testing/test-app.js';
import { TurnedAway } from './turned-away.js';

type Values = [projects: string[], origins: string[], counts: number[]];

function start() {
  const inserts: Values[] = [];
  const state = { down: false };
  const tx: Queryable = {
    query: async (text, values) => {
      if (state.down) throw new Error('down');
      if (text.includes('insert')) inserts.push(values as Values);
      return [];
    },
  };
  const db = { transaction: (work: (tx: Queryable) => Promise<unknown>) => work(tx) } as unknown as Database;
  return { turnedAway: new TurnedAway(db), inserts, state };
}

describe('TurnedAway', () => {
  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  it('writes many requests at once', async () => {
    const { turnedAway, inserts } = start();
    for (let i = 0; i < 500; i++) turnedAway.add('a', 'https://one.test');
    turnedAway.add('b', 'https://one.test');
    await vi.advanceTimersByTimeAsync(5_000);
    expect(inserts).toEqual([[['a', 'b'], ['https://one.test', 'https://one.test'], [500, 1]]]);
  });

  it('keeps the counts while the database is down', async () => {
    const logs = captureLogs();
    const { turnedAway, inserts, state } = start();
    state.down = true;
    turnedAway.add('a', 'https://one.test');
    await vi.advanceTimersByTimeAsync(1_000);
    state.down = false;
    turnedAway.add('a', 'https://one.test');
    await vi.advanceTimersByTimeAsync(1_000);
    logs.stop();
    expect(inserts).toEqual([[['a'], ['https://one.test'], [2]]]);
  });

  it('holds a limited number of made-up websites, and writes the rest when the API stops', async () => {
    const { turnedAway, inserts } = start();
    for (let i = 0; i < 300; i++) turnedAway.add('a', `https://${i}.test`);
    turnedAway.add('b', 'https://one.test');
    await turnedAway.beforeApplicationShutdown();
    expect(inserts[0]?.[0].filter((project) => project === 'a')).toHaveLength(100);
    expect(inserts[0]?.[0]).toContain('b');
  });
});
