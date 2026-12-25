import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, rows, sqlRolledBack, TWO_PROJECTS } from './helpers.mjs';

const columns = `select attname as name from pg_attribute where attrelid = 'public.builder_sessions'::regclass and attnum > 0 and not attisdropped`;

test('studio sessions keep hashes, and no token', () => {
  const names = rows(columns).map(({ name }) => name).sort();
  assert.deepEqual(names, [
    ...['account_id', 'created_at', 'ended_at', 'expires_at', 'flow_id', 'id', 'origin'],
    ...['project_id', 'session_expires_at', 'session_hash', 'slot', 'token_hash', 'used_at'],
  ]);
});

test('only the API reaches studio sessions', () => {
  const [table] = rows(`
    select relrowsecurity as rls, (select count(*)::int from pg_policy where polrelid = c.oid) as policies
    from pg_class c where oid = 'public.builder_sessions'::regclass`);
  assert.deepEqual(table, { rls: true, policies: 0 });

  const rights = rows(`
    select r.role, a.name from (values ('anon'), ('authenticated'), ('service_role')) r (role), (${columns}) a
    where has_column_privilege(r.role, 'public.builder_sessions', a.name, 'select, insert, update, references')
      or has_table_privilege(r.role, 'public.builder_sessions', 'delete, truncate, trigger')`);
  assert.deepEqual(rights, []);

  const [api] = rows(`select has_table_privilege('fnara_api', 'public.builder_sessions', 'truncate') as truncate,
    (select bool_and(has_column_privilege('fnara_api', 'public.builder_sessions', a.name, p)) from (${columns}) a, unnest(array['select', 'insert', 'update']) p) as columns`);
  assert.deepEqual(api, { truncate: false, columns: true });
});

const refused = (change, constraint) =>
  assert.throws(() => sqlRolledBack(`${TWO_PROJECTS} update builder_sessions set ${change} where project_id = '${A}'`), constraint, change);

test('a session comes from a used link and always ends', () => {
  refused(`session_hash = 'x', session_expires_at = now()`, /check/);
  refused(`session_hash = 'x', used_at = now()`, /check/);
  refused(`session_expires_at = now()`, /check/);
  refused(`slot = '[]'`, /check/);
  refused('slot = null', /23502/);
});

test('no two links or sessions share a hash', () => {
  const again = (column) => `insert into builder_sessions (project_id, flow_id, account_id, origin, slot, token_hash, expires_at, used_at, session_hash, session_expires_at)
    select project_id, flow_id, account_id, origin, slot, ${column === 'token_hash' ? 'token_hash' : `'new'`}, expires_at, now(), ${column === 'session_hash' ? `'same'` : 'null'}, ${column === 'session_hash' ? 'now()' : 'null'}
    from builder_sessions where project_id = '${A}'`;
  for (const column of ['token_hash', 'session_hash']) {
    const first = `update builder_sessions set used_at = now(), session_hash = 'same', session_expires_at = now() where project_id = '${A}';`;
    assert.throws(() => sqlRolledBack(`${TWO_PROJECTS} ${first} ${again(column)}`), /23505/, column);
  }
});

test('a session goes with its member and with its guide', () => {
  for (const removal of [`delete from memberships where project_id = '${A}'`, `delete from content_items where project_id = '${A}' and kind = 'guide'`]) {
    const left = rows(`select project_id from builder_sessions where project_id = '${A}'`, `${TWO_PROJECTS} ${removal};`);
    assert.deepEqual(left, [], removal);
  }
});
