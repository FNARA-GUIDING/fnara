import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, rows, sql, sqlAsync, TWO_PROJECTS } from './helpers.mjs';

const send = (id, at, extra = '') => `
  insert into events (project_id, client_event_id, occurred_at, end_user_id, type, release_number)
  select '${A}', '${id}', ${at}, id, 'custom', 1 from end_users where project_id = '${A}' ${extra};`;
const ID = 'dddddddd-0000-4000-8000-000000000004';
const month = (months) => `(date_trunc('month', now() at time zone 'utc') + interval '${months} months')`;
const partition = (months) => `'events_' || to_char(${month(months)}, 'YYYY_MM')`;

/** The first month from now that has no partition yet, as `months_ahead`. */
const firstMissingMonth = () =>
  rows(`select min(i) as i from generate_series(4, 60) i where to_regclass('public.events_' || to_char(${month(0)} + make_interval(months => i), 'YYYY_MM')) is null`)[0].i;

/** Waits until the other session holds its locks and sleeps. */
async function waitForSleeper() {
  for (let i = 0; i < 50; i++) {
    if (rows(`select 1 from pg_stat_activity where wait_event = 'PgSleep' and pid <> pg_backend_pid()`).length) return;
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
  throw new Error('The other session did not start');
}

test('an event sent twice counts once', () => {
  const [{ count }] = rows(
    `select count(*)::int as count from events where client_event_id = '${ID}'`,
    TWO_PROJECTS + send(ID, "'2026-12-23T10:00:00.123Z'") + send(ID, "'2026-12-23T10:00:00.123Z'", 'on conflict do nothing'),
  );
  assert.equal(count, 1);
});

test('the job makes last month and the next three', () => {
  const missing = rows(
    `
    select to_char(${month(0)} + make_interval(months => i), 'YYYY_MM') as month from generate_series(-1, 3) i
    where to_regclass('public.events_' || to_char(${month(0)} + make_interval(months => i), 'YYYY_MM')) is null`,
    'select public.create_event_partitions()',
  );
  assert.deepEqual(missing, []);
});

test('an event outside every partition is kept, and moves once its month exists', () => {
  const seen = rows(
    'select * from seen',
    `${TWO_PROJECTS} ${send(ID, `${month(6)} at time zone 'utc'`)}
     create temporary table seen as select tableoid::regclass::text = 'events_default' as waiting, false as moved from events where client_event_id = '${ID}';
     select public.create_event_partitions(6);
     insert into seen select tableoid::regclass::text = 'events_default', tableoid::regclass::text = ${partition(6)} from events where client_event_id = '${ID}';`,
  );
  assert.deepEqual(seen, [
    { waiting: true, moved: false },
    { waiting: false, moved: true },
  ]);
});

test('a partition made later is locked, indexed and bound to its project', () => {
  const [later] = rows(
    `select relrowsecurity as rls,
       (select bool_or(has_table_privilege(role, c.oid, 'select, insert, update, delete')) from (values ('anon'), ('authenticated'), ('service_role')) r (role)) as open,
       (select count(*) from pg_index where indrelid = c.oid) = (select count(*) from pg_index where indrelid = 'events'::regclass) as indexed,
       (select count(*) from pg_constraint where conrelid = c.oid and contype = 'f') = (select count(*) from pg_constraint where conrelid = 'events'::regclass and contype = 'f') as bound
     from pg_class c where relname = ${partition(6)}`,
    // As if Supabase's own default rights were back.
    `alter default privileges for role postgres in schema public grant all on tables to anon, authenticated, service_role;
     select public.create_event_partitions(6); select public.create_event_partitions(6)`,
  );
  assert.deepEqual(later, { rls: true, open: false, indexed: true, bound: true });
});

test('a job makes partitions every day', () => {
  assert.deepEqual(rows(`select schedule, active from cron.job where command = 'select public.create_event_partitions()'`), [
    { schedule: '17 2 * * *', active: true },
  ]);
});

test('the job gives way to a transaction that writes people first and events later, and still makes its month', async () => {
  const months = firstMissingMonth();
  const writer = sqlAsync(`begin; ${TWO_PROJECTS} update end_users set last_seen_at = now(); select pg_sleep(3);
    ${send(ID, `${month(months)} at time zone 'utc'`)} rollback;`);
  await waitForSleeper();
  const job = sqlAsync(`begin; select public.create_event_partitions(${months}); select to_regclass('public.' || ${partition(months)}); rollback;`);
  const [, made] = await Promise.all([writer, job]);
  assert.match(made, /events_\d{4}_\d\d$/);
});

test('the job gives way to a transaction that writes events first and people later', async () => {
  const months = firstMissingMonth();
  const writer = sqlAsync(`begin; ${TWO_PROJECTS} ${send(ID, `${month(months)} at time zone 'utc'`)}
    select pg_sleep(3); update end_users set last_seen_at = now(); rollback;`);
  await waitForSleeper();
  await Promise.all([writer, sqlAsync(`begin; select public.create_event_partitions(${months}); rollback;`)]);
});

test('two calls at once make a month once', async () => {
  const months = firstMissingMonth();
  const [{ name }] = rows(`select ${partition(months)} as name`);
  try {
    const first = sqlAsync(`begin; select public.create_event_partitions(${months}); select pg_sleep(2); commit;`);
    await waitForSleeper();
    await Promise.all([first, sqlAsync(`select public.create_event_partitions(${months})`)]);
    assert.deepEqual(rows(`select inhrelid::regclass::text as name from pg_inherits where inhrelid = to_regclass('public.${name}')`), [{ name }]);
  } finally {
    // The only test that commits, because the second call must see what the first made. Events go back to where they were.
    sql(`begin; alter table events detach partition ${name}; insert into events select * from ${name}; drop table ${name}; commit;`);
  }
});

/** Makes the partition of a month that is over. */
const oldMonth = (months) => `
  do $$ declare starts timestamp := ${month(-months)}; begin
    execute format('create table public.%I partition of public.events for values from (%L) to (%L)',
      'events_' || to_char(starts, 'YYYY_MM'), starts at time zone 'utc', (starts + interval '1 month') at time zone 'utc');
  end $$;`;

test('old months go as whole partitions, and the months to keep stay', () => {
  const days = [`${month(-3)} + interval '10 days'`, `${month(-2)}`, `${month(-2)} - interval '1 second'`, `${month(-9)}`];
  const left = rows(
    `select occurred_at at time zone 'utc' >= ${month(-2)} as recent, count(*)::int as count,
       to_regclass('public.' || ${partition(-2)}) is not null as kept, to_regclass('public.' || ${partition(-3)}) is null as dropped
     from events where project_id = '${A}' and type = 'custom' group by 1`,
    `${oldMonth(2)} ${oldMonth(3)} ${TWO_PROJECTS}
     ${days.map((day, i) => send(ID.slice(0, -1) + i, `(${day}) at time zone 'utc'`)).join('')}
     select public.drop_old_event_partitions(2);`,
  );
  // The last one had no partition and was waiting in `events_default`.
  assert.deepEqual(left, [{ recent: true, count: 1, kept: true, dropped: true }]);
});

test('old months are never deleted by accident', () => {
  for (const months of ['0', '-1', 'null']) assert.throws(() => rows('select 1', `select public.drop_old_event_partitions(${months})`), /22023/);
});

/** Runs the command of the nightly job, and says which of two old months are still there. */
const afterTheJob = (change) =>
  rows(
    `select to_regclass('public.' || ${partition(-2)}) is not null as two, to_regclass('public.' || ${partition(-14)}) is not null as fourteen`,
    `${oldMonth(2)} ${oldMonth(14)} ${change}
     do $$ begin execute (select command from cron.job where jobname = 'drop-old-event-partitions'); end $$;`,
  )[0];

test('a job deletes old events every night, and keeps as many months as the setting says', () => {
  assert.deepEqual(rows(`select schedule, active from cron.job where jobname = 'drop-old-event-partitions'`), [{ schedule: '47 2 * * *', active: true }]);
  assert.deepEqual(afterTheJob(''), { two: true, fourteen: false }, '13 unless changed');
  assert.deepEqual(afterTheJob('update settings set event_months_kept = 24;'), { two: true, fourteen: true });
  assert.deepEqual(afterTheJob('update settings set event_months_kept = 1;'), { two: false, fourteen: false });
  assert.deepEqual(afterTheJob('update settings set event_months_kept = null;'), { two: true, fourteen: true }, 'null keeps everything');
  assert.deepEqual(afterTheJob('delete from settings;'), { two: true, fourteen: true }, 'a missing row deletes nothing');
});

test('there is one row of settings, and it takes no period below a month', () => {
  assert.throws(() => rows('select 1', 'insert into settings (only_row) values (true);'), /23505/);
  assert.throws(() => rows('select 1', 'insert into settings (only_row) values (false);'), /23514/);
  assert.throws(() => rows('select 1', 'update settings set event_months_kept = 0;'), /23514/);
});

test('deleting old months gives way to a transaction that writes', async () => {
  const [{ name }] = rows(`select ${partition(-3)} as name`);
  sql(oldMonth(3));
  try {
    const writer = sqlAsync(`begin; ${TWO_PROJECTS} ${send(ID, 'now()')} select pg_sleep(3); update flows set folder_id = null; rollback;`);
    await waitForSleeper();
    const job = sqlAsync(`begin; select public.drop_old_event_partitions(2); select to_regclass('public.${name}') is null; rollback;`);
    const [, dropped] = await Promise.all([writer, job]);
    assert.match(dropped, /t$/);
  } finally {
    sql(`drop table if exists ${name}`);
  }
});
