#!/usr/bin/env node
// Sends events to a running API at a steady rate, then counts what the database holds. Fails when one is missing.
// Use a project made for this: the events and people stay.
//
//   API_URL=http://127.0.0.1:3000 PROJECT_KEY=pk_... ORIGIN=https://app.example.com DATABASE_URL=postgres://... \
//     node apps/api/load-test.mjs [events per second = 500] [seconds = 60] [events per request = 50]
//
// All requests come from one address, which may send 1,200 a minute: keep requests per second under 20. With
// API_PROXY_HOPS=1 and nothing in front of the API, FAKE_ADDRESSES=1 makes up an address for each request.
import { setTimeout as wait } from 'node:timers/promises';
import { Client } from 'pg';

const { API_URL, PROJECT_KEY, ORIGIN, DATABASE_URL, FAKE_ADDRESSES } = process.env;
if (!API_URL || !PROJECT_KEY || !ORIGIN || !DATABASE_URL) throw new Error('Set API_URL, PROJECT_KEY, ORIGIN and DATABASE_URL');
const [rate = 500, seconds = 60, size = 50] = process.argv.slice(2).map(Number);

/** Not connected while sending, so that the database can be restarted in the middle of a test. */
async function connect() {
  const client = new Client({ connectionString: DATABASE_URL });
  await client.connect();
  return client;
}

let db = await connect();
const { rows: flows } = await db.query(
  `select f.id from flows f join project_keys k using (project_id) where k.value = $1 limit 20`,
  [PROJECT_KEY],
);
await db.end();
if (!flows.length) throw new Error('The project needs a guide');
const run = crypto.randomUUID();
const total = Math.round((rate * seconds) / size);
const times = [];
const failed = {};

const TYPES = [{ type: 'guide_shown' }, { type: 'step_viewed', stepId: 'one' }, { type: 'step_viewed', stepId: 'two' }, { type: 'guide_completed' }, { type: 'custom', name: run }];
async function send(n) {
  const flowId = flows[n % flows.length].id;
  const events = Array.from({ length: size }, (_, i) => ({ id: crypto.randomUUID(), release: 1, at: Date.now(), flowId, ...TYPES[i % TYPES.length] }));
  const begin = performance.now();
  const status = await fetch(`${API_URL}/sdk/events`, {
    method: 'POST',
    headers: {
      origin: ORIGIN,
      'content-type': 'text/plain',
      ...(FAKE_ADDRESSES && { 'x-forwarded-for': `10.${(n >> 16) & 255}.${(n >> 8) & 255}.${n & 255}` }),
    },
    body: JSON.stringify({ projectKey: PROJECT_KEY, person: { type: 'anonymous', id: `${run}-${n % 1000}` }, events }),
  }).then(async (response) => (await response.text(), response.status), (error) => error.cause?.code ?? error.message);
  times.push(performance.now() - begin);
  if (status !== 202) failed[status] = (failed[status] ?? 0) + 1;
}

const count = async () => {
  const { rows } = await db.query(
    `select count(*)::int as count from events e join end_users u on u.id = e.end_user_id where u.anonymous_id like $1`,
    [`${run}-%`],
  );
  return rows[0].count;
};

const start = performance.now();
const sending = [];
for (let n = 0; n < total; n++) {
  // By the clock and not after the answer before, or a slow API would lower the rate.
  await wait(Math.max(0, start + (n * size * 1000) / rate - performance.now()));
  sending.push(send(n));
}
await Promise.all(sending);
const took = (performance.now() - start) / 1000;

const sent = total * size;
const until = performance.now() + 30_000;
db = await connect();
let stored = await count();
while (stored < sent && performance.now() < until) {
  await wait(100);
  stored = await count();
}
const written = (performance.now() - start) / 1000;
await db.end();

times.sort((a, b) => a - b);
const at = (share) => `${times[Math.min(times.length - 1, Math.floor(times.length * share))].toFixed(1)} ms`;
console.log({
  sent,
  stored,
  lost: sent - stored,
  'events per second': Math.round(sent / took),
  requests: total,
  failed,
  answer: { median: at(0.5), p95: at(0.95), p99: at(0.99), slowest: at(1) },
  'all written after the last answer': `${(written - took).toFixed(1)} s`,
});
if (stored !== sent) process.exitCode = 1;
