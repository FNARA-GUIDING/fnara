import assert from 'node:assert/strict';
import { test } from 'node:test';
import { env, rows, signedInToken } from './helpers.mjs';

const callers = { 'the anon key': env.SUPABASE_ANON_KEY, "a signed-in user's token": signedInToken() };
const BROWSER_ROLES = `(values ('anon'), ('authenticated'), ('service_role')) r (role)`;

const relations = rows(`
  select c.relname as name, c.relispartition as is_partition, c.relrowsecurity as rls,
    (select attname from pg_attribute where attrelid = c.oid and attnum > 0 and attnotnull and not attisdropped order by attnum limit 1) as column
  from pg_class c where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')`);

function call(token, path, init = {}) {
  return fetch(`${env.SUPABASE_URL}${path}`, {
    ...init,
    headers: { apikey: env.SUPABASE_ANON_KEY, authorization: `Bearer ${token}`, 'content-type': 'application/json', ...init.headers },
  });
}

// 42501: permission denied. PGRST202 and PGRST205: the gateway does not even know the function or the table.
async function assertRefused(response, what, codes) {
  const body = await response.text();
  assert.ok(!response.ok && codes.some((code) => body.includes(`"${code}"`)), `${what}: ${response.status} ${body}`);
}

for (const [who, token] of Object.entries(callers)) {
  test(`${who} can read and write no table`, async () => {
    assert.ok(relations.length > 30);
    for (const { name, column, is_partition } of relations) {
      const codes = is_partition ? ['42501', 'PGRST205'] : ['42501'];
      // Matches no row, so nothing is lost if this ever gets through.
      const none = `/rest/v1/${name}?${column}=is.null`;
      await assertRefused(await call(token, `/rest/v1/${name}?limit=1`), `read ${name}`, codes);
      await assertRefused(await call(token, `/rest/v1/${name}`, { method: 'POST', body: '{}' }), `insert into ${name}`, codes);
      await assertRefused(await call(token, none, { method: 'PATCH', body: JSON.stringify({ [column]: null }) }), `update ${name}`, codes);
      await assertRefused(await call(token, none, { method: 'DELETE' }), `delete from ${name}`, codes);
    }
  });

  test(`${who} can call no function`, async () => {
    const functions = rows(`select proname as name from pg_proc where pronamespace = 'public'::regnamespace`);
    assert.ok(functions.length > 0);
    for (const { name } of functions) {
      await assertRefused(await call(token, `/rest/v1/rpc/${name}`, { method: 'POST', body: '{}' }), name, ['42501', 'PGRST202']);
    }
  });

  for (const [bucket, type] of [['assets', 'image/png'], ['releases', 'application/json']]) {
    test(`${who} cannot upload, overwrite, delete or list files in ${bucket}`, async () => {
      const folder = `test-${crypto.randomUUID()}`;
      const object = `/storage/v1/object/${bucket}/${folder}`;
      const file = (init) => ({ body: 'theirs', ...init, headers: { 'content-type': type, ...init.headers } });
      const asService = (path, init) => call(env.SUPABASE_SERVICE_ROLE_KEY, path, init);
      const names = async (as) => {
        const list = await call(as, `/storage/v1/object/list/${bucket}`, { method: 'POST', body: JSON.stringify({ prefix: folder }) });
        return (await list.json()).map((f) => f.name);
      };
      try {
        const setup = await asService(`${object}/ours`, file({ method: 'POST', body: 'ours' }));
        assert.ok(setup.ok, await setup.text());

        for (const [what, path, init] of [
          ['upload', `${object}/new`, { method: 'POST' }],
          ['overwrite with PUT', `${object}/ours`, { method: 'PUT' }],
          ['overwrite with x-upsert', `${object}/ours`, { method: 'POST', headers: { 'x-upsert': 'true' } }],
        ]) {
          const response = await call(token, path, file(init));
          assert.ok(!response.ok, `${what}: ${response.status} ${await response.text()}`);
        }
        // Storage may answer 200 to a delete that found nothing it may touch, so look at what is left.
        await call(token, `${object}/ours`, { method: 'DELETE', headers: { 'content-type': type } });
        await call(token, `/storage/v1/object/${bucket}`, { method: 'DELETE', body: JSON.stringify({ prefixes: [`${folder}/ours`] }) });
        assert.deepEqual(await names(token), []);

        assert.deepEqual(await names(env.SUPABASE_SERVICE_ROLE_KEY), ['ours']);
        assert.equal(await (await asService(`${object}/ours`)).text(), 'ours');
      } finally {
        await asService(`/storage/v1/object/${bucket}`, { method: 'DELETE', body: JSON.stringify({ prefixes: [`${folder}/ours`, `${folder}/new`] }) });
      }
    });
  }
}

test('the database refuses these roles every table, partition, sequence and function', () => {
  const open = rows(`
    select role, c.oid::regclass::text as what from pg_class c, ${BROWSER_ROLES}
    where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p', 'v', 'm', 'f')
      and has_table_privilege(role, c.oid, 'select, insert, update, delete, truncate, references, trigger')
    union all
    select role, c.oid::regclass::text from pg_class c, ${BROWSER_ROLES}
    where c.relnamespace = 'public'::regnamespace and c.relkind = 'S' and has_sequence_privilege(role, c.oid, 'usage, select, update')
    union all
    select role, p.oid::regprocedure::text from pg_proc p, ${BROWSER_ROLES}
    where p.pronamespace = 'public'::regnamespace and has_function_privilege(role, p.oid, 'execute')`);
  assert.deepEqual(open, []);
});

test('row-level security is on everywhere, without policies', () => {
  assert.deepEqual(relations.filter((r) => !r.rls).map((r) => r.name), []);
  assert.deepEqual(rows(`select tablename, policyname from pg_policies where schemaname = 'public'`), []);
});

test('what a later migration creates is closed too', () => {
  const [later] = rows(
    `select bool_or(has_table_privilege(role, 'public.later', 'select, insert, update, delete')) as readable,
      bool_or(has_function_privilege(role, 'public.later_function()', 'execute')) as callable,
      bool_or(has_sequence_privilege(role, 'public.later_id_seq', 'usage, select')) as sequence
     from ${BROWSER_ROLES}`,
    `create table public.later (id serial); create function public.later_function() returns int language sql as 'select 1';`,
  );
  assert.deepEqual(later, { readable: false, callable: false, sequence: false });
});

test('only assets and releases are public buckets', () => {
  assert.deepEqual(rows(`select id from storage.buckets where public order by id`), [{ id: 'assets' }, { id: 'releases' }]);
});

test('functions pin their search path, and only the account trigger runs as its owner', () => {
  const functions = rows(`select proname as name, prosecdef as definer, proconfig as config from pg_proc where pronamespace = 'public'::regnamespace`);
  for (const f of functions) assert.ok(f.config?.includes('search_path=""'), f.name);
  assert.deepEqual(functions.filter((f) => f.definer).map((f) => f.name), ['sync_account']);
});

test('the demo project allows the demo site', () => {
  const allowed = rows(`select origin from allowed_origins where project_id = '00000000-0000-0000-0000-000000000001' and origin = 'http://localhost:4300'`);
  assert.equal(allowed.length, 1);
});
