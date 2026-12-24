import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, B, COUNT_ROWS, rows, TWO_PROJECTS } from './helpers.mjs';

test('deleting a project removes everything under it and nothing else', () => {
  const tables = rows(
    `select b.name, b.project_id, b.count as before, a.count as after from before b join after a using (name, project_id)`,
    `${TWO_PROJECTS} ${COUNT_ROWS('before')} delete from projects where id = '${A}'; ${COUNT_ROWS('after')}`,
  );
  for (const { name, project_id, before, after } of tables) {
    assert.ok(before > 0, `TWO_PROJECTS in helpers.mjs puts no row in ${name}`);
    assert.equal(after, project_id === B ? before : 0, name);
  }
});

test('deleting a person removes every row that holds their id', () => {
  const left = rows(
    'select * from found',
    `${TWO_PROJECTS}
     create temporary table person as select id from end_users where project_id = '${A}';
     delete from end_users where project_id = '${A}';
     create temporary table found (name text);
     do $$ declare c record; begin
       for c in select attrelid::regclass as name, attname from pg_attribute join pg_class on pg_class.oid = attrelid
         where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and attname = 'end_user_id'
       loop
         execute format('insert into found select %L from %s where %I in (select id from person)', c.name, c.name, c.attname);
       end loop;
     end $$;`,
  );
  assert.deepEqual(left, []);
});

test('deleting a person also removes the anonymous people that became them', () => {
  const left = rows(
    `select anonymous_id from end_users where project_id = '${A}'`,
    `${TWO_PROJECTS}
     insert into end_users (project_id, anonymous_id, merged_into) select project_id, 'browser', id from end_users where project_id = '${A}';
     delete from end_users where project_id = '${A}' and external_id is not null;`,
  );
  assert.deepEqual(left, []);
});

test('deleting an account keeps its work', () => {
  const [left] = rows(
    `select (select count(*)::int from memberships where project_id = '${A}') as members,
       (select count(*)::int from content_items where project_id = '${A}' and created_by is null and draft_saved_by is null) as items,
       (select count(*)::int from content_versions where project_id = '${A}' and published_by is null) as versions`,
    `${TWO_PROJECTS} delete from auth.users where email = 'aaaaaaaa@example.com'`,
  );
  assert.deepEqual(left, { members: 0, items: 3, versions: 1 });
});

test('deleting a guide keeps its events', () => {
  const events = rows(
    `select flow_id from events where project_id = '${A}' and type = 'guide_shown'`,
    `${TWO_PROJECTS} delete from content_items where project_id = '${A}' and kind = 'guide'`,
  );
  assert.deepEqual(events, [{ flow_id: null }]);
});

test('deleting a folder keeps its guides', () => {
  const guides = rows(
    `select folder_id, name from flows join content_items using (project_id, id) where project_id = '${A}'`,
    `${TWO_PROJECTS} delete from folders where project_id = '${A}'`,
  );
  assert.deepEqual(guides, [{ folder_id: null, name: 'Guide' }]);
});

test('deleting a cover picture keeps the update', () => {
  const updates = rows(
    `select cover_asset_id, name from product_updates join content_items using (project_id, id) where project_id = '${A}'`,
    `${TWO_PROJECTS} delete from assets where project_id = '${A}'`,
  );
  assert.deepEqual(updates, [{ cover_asset_id: null, name: 'Update' }]);
});
