import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, rows, sqlRolledBack, TWO_PROJECTS } from './helpers.mjs';

const AS_API = 'grant fnara_api to postgres; set local role fnara_api;';
const month = `to_char(date_trunc('month', now() at time zone 'utc') + interval '6 months', 'YYYY_MM')`;

const refused = (statement, message = /42501/) => assert.throws(() => sqlRolledBack(`${AS_API} ${statement}`), message, statement);

test('the API role has no special rights and belongs to no other role', () => {
  assert.deepEqual(
    rows(`
      select rolsuper, rolcreatedb, rolcreaterole, rolreplication, rolbypassrls,
        (select count(*)::int from pg_auth_members where member = r.oid) as member_of
      from pg_roles r where rolname = 'fnara_api'`),
    [{ rolsuper: false, rolcreatedb: false, rolcreaterole: false, rolreplication: false, rolbypassrls: true, member_of: 0 }],
  );
});

test('it reads and writes rows in every table except `settings`, but touches event partitions only through `events`', () => {
  const tables = rows(`
    select c.relname as name, c.relispartition as is_partition,
      array(select p from unnest(array['select', 'insert', 'update', 'delete', 'truncate', 'references', 'trigger']) p
        where has_table_privilege('fnara_api', c.oid, p)) as rights
    from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p')`);
  assert.ok(tables.length > 30);
  for (const { name, is_partition, rights } of tables) {
    const expected = is_partition || name === 'settings' ? [] : name === 'accounts' ? ['select', 'update'] : ['select', 'insert', 'update', 'delete'];
    assert.deepEqual(rights, expected, `${name}: a migration that adds a table must grant select, insert, update, delete on it to fnara_api`);
  }
});

test('it creates, changes and drops nothing', () => {
  refused('create table public.mine (id int)');
  refused('create schema mine');
  refused('create function public.mine() returns int language sql as $$ select 1 $$');
  refused('alter table public.projects add column mine int');
  refused('drop table public.folders');
  refused('truncate public.events');
  refused('select public.create_event_partitions()');
  refused('select public.drop_old_event_partitions(13)');
});

test('it opens no schema but `public`', () => {
  refused('select * from auth.users');
  refused('select * from storage.objects');
  refused('select * from cron.job');
  refused('select * from supabase_migrations.schema_migrations');
});

test('it works on rows that row-level security hides from others', () => {
  const [counts] = rows(
    `select (select count(*)::int from projects where id = '${A}') as projects, (select count(*)::int from events where project_id = '${A}') as events`,
    `${TWO_PROJECTS} ${AS_API}
     insert into events (project_id, client_event_id, occurred_at, end_user_id, type, release_number)
       select project_id, gen_random_uuid(), now(), id, 'custom', 1 from end_users where project_id = '${A}';`,
  );
  assert.deepEqual(counts, { projects: 1, events: 3 });
});

test('it can use a later sequence, and a later partition stays closed', () => {
  const [later] = rows(
    `select has_sequence_privilege('fnara_api', 'public.later_id_seq', 'usage') as sequence,
       has_table_privilege('fnara_api', 'public.events_' || ${month}, 'select, insert, update, delete') as partition`,
    'create table public.later (id serial); select public.create_event_partitions(6);',
  );
  assert.deepEqual(later, { sequence: true, partition: false });
});
