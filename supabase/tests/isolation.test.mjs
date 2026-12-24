import assert from 'node:assert/strict';
import { test } from 'node:test';
import { A, B, rows, TABLES, TWO_PROJECTS } from './helpers.mjs';

const foreignKeys = rows(`
  select k.conname as name, k.conrelid::regclass::text as child, k.confrelid::regclass::text as parent,
    array(select attname from unnest(k.conkey) with ordinality u (num, i) join pg_attribute on attrelid = k.conrelid and attnum = num order by i) as columns,
    array(select attname from unnest(k.confkey) with ordinality u (num, i) join pg_attribute on attrelid = k.confrelid and attnum = num order by i) as targets
  from pg_constraint k join (${TABLES}) t on t.oid = k.conrelid
  where k.contype = 'f' and k.conparentid = 0`);

test('every table belongs to a project', () => {
  const without = rows(`
    select name from (${TABLES}) t
    where not exists (select from pg_attribute where attrelid = t.oid and attname = 'project_id' and attnotnull) order by name`);
  assert.deepEqual(without.map((t) => t.name), ['accounts', 'deleted_projects', 'projects']);
});

test('every foreign key to a project-owned table carries the project id', () => {
  const loose = foreignKeys.filter(({ child, parent, columns, targets }) => {
    if (parent === 'auth.users' || parent === 'accounts' || parent === 'projects') return false;
    return columns[targets.indexOf('project_id')] !== (child === 'projects' ? 'id' : 'project_id');
  });
  assert.deepEqual(loose, []);
});

test('every table reaches its project through a foreign key', () => {
  const owned = new Set(foreignKeys.filter((k) => k.columns.includes('project_id')).map((k) => k.child));
  const tables = rows(TABLES).map((t) => t.name).filter((name) => !['accounts', 'projects', 'deleted_projects'].includes(name));
  assert.deepEqual(tables.filter((name) => !owned.has(name)), []);
});

test('every foreign key has an index', () => {
  const missing = rows(`
    select k.conrelid::regclass::text || '.' || k.conname as name
    from pg_constraint k join (${TABLES}) t on t.oid = k.conrelid
    where k.contype = 'f' and k.conparentid = 0
      -- The index starts with columns of the key, and finds more than "all rows of the project".
      and not exists (
        select from pg_index i
        where i.indrelid = k.conrelid
          and i.indkey[0] = any (k.conkey)
          and (array_length(k.conkey, 1) = 1 or i.indisunique and i.indnkeyatts = 1 or i.indnkeyatts > 1 and i.indkey[1] = any (k.conkey))
      )`);
  assert.deepEqual(missing, []);
});

const composite = foreignKeys.filter((k) => k.columns.length > 1);

/** Replaces project A's row of `child` with a copy that points at project B's row of `parent`. */
function pointAtOtherProject({ name, child, parent, columns, targets }) {
  const own = child === 'projects' ? 'id' : 'project_id';
  // An item is its live version's parent, so only the pointer can move.
  const moved = columns.map((column, i) => [column, targets[i]]).filter(([c]) => c !== own && !(child === 'content_items' && c === 'id'));
  const overrides = moved.map(([column, target]) => `'${column}', theirs -> '${target}'`).join(', ');
  const sameKind = columns.includes('kind') ? `and kind = (select kind from ${child} limit 1)` : '';
  // A table that points at itself keeps its rows, or the target would be gone and any foreign key would refuse.
  const toItself = child === parent;
  const attempt =
    child === 'projects' || child === 'content_items' || toItself
      ? `update ${child} set ${moved.map(([c, t]) => `${c} = (theirs ->> '${t}')::uuid`).join(', ')}
         where ${own} = '${A}' ${toItself ? moved.map(([c]) => `and ${c} is not null`).join(' ') : ''};`
      : `select to_jsonb(t) into strict ours from ${child} t
           where project_id = '${A}' and ${moved.map(([c]) => `${c} is not null`).join(' and ')} limit 1;
         delete from ${child} where project_id in ('${A}', '${B}');
         insert into ${child} select (jsonb_populate_record(null::${child}, ours || jsonb_build_object(${overrides}))).*;`;
  return `
    do $$ declare ours jsonb; theirs jsonb; hit text; begin
      select to_jsonb(t) into strict theirs from ${parent} t where project_id = '${B}' ${sameKind} limit 1;
      ${attempt}
      insert into results values ('${name}', 'accepted');
    exception when foreign_key_violation then
      get stacked diagnostics hit = constraint_name;
      insert into results values ('${name}', hit);
    end $$;`;
}

test('no row can point at another project', () => {
  assert.ok(composite.length > 20);
  const results = rows(
    'select * from results',
    // Versions refuse every change, so their trigger is off here and nothing is live.
    `${TWO_PROJECTS} create temporary table results (name text, refused_by text);
     update content_items set stage = 'draft', live_version_id = null where live_version_id is not null and project_id in ('${A}', '${B}');
     alter table content_versions disable trigger user;
     insert into end_users (project_id, anonymous_id, merged_into) select project_id, 'browser', id from end_users where project_id in ('${A}', '${B}');
     ${composite.map(pointAtOtherProject).join('\n')}`,
  );
  assert.equal(results.length, composite.length);
  assert.deepEqual(results.filter((r) => r.refused_by !== r.name), []);
});

test('a row can point at its own project', () => {
  const [{ count }] = rows(
    'select count(*)::int as count from flow_progress',
    `${TWO_PROJECTS}
     delete from flow_progress;
     insert into flow_progress (project_id, end_user_id, flow_id)
       select u.project_id, u.id, f.id from end_users u join flows f using (project_id) where u.project_id = '${A}'`,
  );
  assert.equal(count, 1);
});
