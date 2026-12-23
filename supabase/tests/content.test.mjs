import assert from 'node:assert/strict';
import { readdirSync } from 'node:fs';
import { test } from 'node:test';
import { A, DEV_ACCOUNT, migration, rows, sqlRolledBack, TWO_PROJECTS } from './helpers.mjs';

for (const change of [`update content_versions set body = '{"a": 1}'`, `update content_versions set translations = '{"ar": {}}'`, 'delete from content_versions']) {
  test(`a version refuses: ${change}`, () => {
    // Without the live pointer, so that only the trigger can refuse.
    const setup = `${TWO_PROJECTS} update content_items set stage = 'draft', live_version_id = null where project_id = '${A}';`;
    assert.throws(() => sqlRolledBack(`${setup} ${change} where project_id = '${A}'`), /A published version cannot be changed or deleted/);
  });
}

test('a guide cannot be live without a version', () => {
  assert.throws(() => sqlRolledBack(`${TWO_PROJECTS} update content_items set live_version_id = null where project_id = '${A}'`), /content_items_check/);
});

test('an account follows its sign-in user', () => {
  const id = 'cccccccc-0000-4000-8000-000000000003';
  const accounts = rows(
    'select * from seen',
    `insert into auth.users (id, email) values ('${id}', 'First@example.com');
     create temporary table seen as select email, name from accounts where id = '${id}';
     update auth.users set email = 'second@example.com' where id = '${id}';
     insert into seen select email, name from accounts where id = '${id}';
     update auth.users set raw_user_meta_data = '{"name": "Sam"}' where id = '${id}';
     insert into seen select email, name from accounts where id = '${id}';`,
  );
  assert.deepEqual(accounts, [
    { email: 'first@example.com', name: 'First' },
    { email: 'second@example.com', name: 'First' },
    { email: 'second@example.com', name: 'Sam' },
  ]);
});

// Puts the database back to the starter migration, inside the transaction, and runs the others again.
const [starter, ...v1] = readdirSync(new URL('../migrations/', import.meta.url)).filter((f) => f.endsWith('.sql')).sort();
const STARTER = `
set local client_min_messages = warning;
do $$ declare x record; begin
  for x in select oid::regclass as name from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relispartition loop
    execute format('drop table %s cascade', x.name);
  end loop;
  for x in select oid::regprocedure as name from pg_proc where pronamespace = 'public'::regnamespace loop
    execute format('drop function %s cascade', x.name);
  end loop;
  for x in select oid::regtype as name from pg_type where typnamespace = 'public'::regnamespace and typtype = 'e' loop
    execute format('drop type %s', x.name);
  end loop;
end $$;
${migration(starter)}
insert into projects (id, name) values ('${A}', 'Old project');
insert into flows (id, project_id, name, created_at) values
  ('00000000-0000-4000-8000-0000000000f1', '${A}', 'Live, with a newer draft', '2026-01-02Z'),
  ('00000000-0000-4000-8000-0000000000f2', '${A}', 'Never published', '2026-01-02Z'),
  ('00000000-0000-4000-8000-0000000000f3', '${A}', 'Empty', '2026-01-02Z');
insert into flow_versions (id, flow_id, version, manifest, published) values
  ('00000000-0000-4000-8000-0000000000e1', '00000000-0000-4000-8000-0000000000f1', 1, '{"n": 1}', true),
  ('00000000-0000-4000-8000-0000000000e2', '00000000-0000-4000-8000-0000000000f1', 2, '{"n": 2}', true),
  ('00000000-0000-4000-8000-0000000000e3', '00000000-0000-4000-8000-0000000000f1', 3, '{"n": 3}', false),
  ('00000000-0000-4000-8000-0000000000e4', '00000000-0000-4000-8000-0000000000f2', 1, '{"n": 4}', false);
`;
const UPGRADE = v1.map(migration).join('\n');

test('the v1 migrations keep the starter data', () => {
  const [after] = rows(
    `select
      (select json_agg(i) from (
        select i.name, f.type, stage, draft, i.draft_revision, v.number as live, v.draft_revision as live_revision, i.created_at = '2026-01-02Z' as same_date
        from content_items i join flows f using (project_id, id) left join content_versions v on v.id = live_version_id order by i.id
      ) i) as items,
      (select json_agg(v) from (select right(id::text, 2) as id, right(item_id::text, 2) as flow, number, body from content_versions order by id) v) as versions,
      (select name from projects where id = '${A}') as project,
      (select email from accounts where id = '${DEV_ACCOUNT}') as account`,
    STARTER + UPGRADE,
  );
  assert.deepEqual(after, {
    items: [
      { name: 'Live, with a newer draft', type: 'tour', stage: 'published', draft: { n: 3 }, draft_revision: 3, live: 2, live_revision: 2, same_date: true },
      { name: 'Never published', type: 'tour', stage: 'draft', draft: { n: 4 }, draft_revision: 1, live: null, live_revision: null, same_date: true },
      { name: 'Empty', type: 'tour', stage: 'draft', draft: {}, draft_revision: 1, live: null, live_revision: null, same_date: true },
    ],
    versions: [
      { id: 'e1', flow: 'f1', number: 1, body: { n: 1 } },
      { id: 'e2', flow: 'f1', number: 2, body: { n: 2 } },
      { id: 'e3', flow: 'f1', number: 3, body: { n: 3 } },
      { id: 'e4', flow: 'f2', number: 1, body: { n: 4 } },
    ],
    project: 'Old project',
    account: 'dev@fnara.local',
  });
});

const badVersion = (version, manifest) => `insert into flow_versions (flow_id, version, manifest) values ('00000000-0000-4000-8000-0000000000f3', ${version}, '${manifest}');`;
for (const [what, row, message] of [
  ['version 0', badVersion(0, '{}'), /version must be 1 or higher/],
  ['a negative version', badVersion(-1, '{}'), /version must be 1 or higher/],
  ['a manifest that is a list', badVersion(1, '[]'), /manifest must be a JSON object/],
  ['a manifest that is null', badVersion(1, 'null'), /manifest must be a JSON object/],
  ['a telemetry event', `insert into telemetry_events (project_id, type, occurred_at) values ('${A}', 'flow_started', now());`, /telemetry_events holds rows.*Export/],
]) {
  // Each file commits by itself, so only a refusal by the first one leaves the database as it was.
  test(`the first v1 migration refuses ${what}`, () => {
    assert.throws(() => sqlRolledBack(STARTER + row + migration(v1[0])), message);
  });
}
