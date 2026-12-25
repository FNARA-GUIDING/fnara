// The tests run against the local stack (`pnpm dev:db`). Everything they write is rolled back, or put back by the test.
import { execFile, spawnSync } from 'node:child_process';
import { createHmac } from 'node:crypto';
import { readFileSync } from 'node:fs';

const path = (relative) => new URL(`../../${relative}`, import.meta.url);
const compose = path('docker/docker-compose.dev.yml').pathname.replace(/^\/([A-Za-z]:)/, '$1');

export const env = Object.fromEntries(
  readFileSync(path('docker/dev/dev.env'), 'utf8')
    .split(/\r?\n/)
    .filter((line) => /^\w+=/.test(line))
    .map((line) => [line.slice(0, line.indexOf('=')), line.slice(line.indexOf('=') + 1)]),
);

export const DEV_ACCOUNT = '00000000-0000-0000-0000-0000000000d1';
export const A = 'aaaaaaaa-0000-4000-8000-000000000001';
export const B = 'bbbbbbbb-0000-4000-8000-000000000002';

const psql = [
  ...['compose', '-f', decodeURIComponent(compose), 'exec', '-T', 'db'],
  ...['psql', '-h', '127.0.0.1', '-U', 'postgres', '-d', 'postgres', '-qtAX', '-v', 'ON_ERROR_STOP=1', '-v', 'VERBOSITY=verbose'],
];

/** Runs SQL as `postgres`, the role that runs migrations, and returns what it prints. Throws on the first error. */
export function sql(script) {
  const { status, stdout, stderr, error } = spawnSync('docker', psql, { input: script, encoding: 'utf8', maxBuffer: 1 << 26 });
  if (error) throw error;
  if (status !== 0) throw new Error(stderr.trim() || 'psql failed. Is the local stack running (pnpm dev:db)?');
  return stdout.trim();
}

/** Like `sql`, without waiting: for two sessions at once. */
export const sqlAsync = (script) =>
  new Promise((resolve, reject) => {
    const child = execFile('docker', psql, (error, stdout, stderr) => (error ? reject(new Error(stderr.trim() || error.message)) : resolve(stdout.trim())));
    child.stdin.end(script);
  });

/** Runs SQL in a transaction that is always rolled back. */
export const sqlRolledBack = (script) => sql(`begin;\n${script}\n;rollback;`);

/** Rows of one query, as objects. `setup` runs before it, and all of it is rolled back. */
export function rows(query, setup = '') {
  const out = sqlRolledBack(`${setup}\n;select '@@' || coalesce(json_agg(q), '[]')::text from (${query}) q`);
  return JSON.parse(out.slice(out.lastIndexOf('@@') + 2));
}

export const migration = (name) => readFileSync(path(`supabase/migrations/${name}`), 'utf8');

/** A token like the one Supabase Auth gives, without leaving a session behind. */
export function signedInToken() {
  const part = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');
  const exp = Math.floor(Date.now() / 1000) + 600;
  const unsigned = `${part({ alg: 'HS256', typ: 'JWT' })}.${part({ sub: DEV_ACCOUNT, role: 'authenticated', aud: 'authenticated', exp })}`;
  return `${unsigned}.${createHmac('sha256', env.JWT_SECRET).update(unsigned).digest('base64url')}`;
}

/** Two projects with a row in every table. Ids are random, except the projects' own. */
export const TWO_PROJECTS = `
create function pg_temp.fill(p uuid) returns void language plpgsql as $$
declare
  tag text := left(p::text, 8);
  someone uuid := gen_random_uuid();
  guide uuid := gen_random_uuid(); article uuid := gen_random_uuid(); news uuid := gen_random_uuid();
  version uuid; folder uuid; asset uuid; collection uuid; label uuid; person uuid; response uuid; live uuid;
begin
  insert into auth.users (id, email, aud, role, created_at) values (someone, tag || '@example.com', 'authenticated', 'authenticated', now());
  insert into projects (id, name) values (p, tag);
  insert into memberships values (p, someone, 'owner');
  insert into invitations (project_id, email, role, token_hash, invited_by, expires_at) values (p, 'new@example.com', 'editor', tag, someone, now());
  insert into project_languages (project_id, code, is_main) values (p, tag, true);
  insert into allowed_origins values (p, 'https://example.com');
  insert into turned_away_origins (project_id, origin) values (p, 'https://example.org');
  insert into project_keys (project_id, kind, value) values (p, 'public', 'pk_' || tag);
  insert into folders (project_id, name) values (p, 'Folder') returning id into folder;
  insert into content_items (id, project_id, kind, name, draft, draft_saved_by, created_by)
    values (guide, p, 'guide', 'Guide', '{}', someone, someone), (article, p, 'article', 'Article', '{}', someone, someone),
      (news, p, 'update', 'Update', '{}', someone, someone);
  insert into content_versions (project_id, item_id, number, body, draft_revision, published_by)
    values (p, guide, 1, '{}', 1, someone) returning id into version;
  update content_items set stage = 'published', live_version_id = version where id = guide;
  insert into content_translations (project_id, item_id, language) values (p, guide, tag);
  insert into flows (id, project_id, type, folder_id) values (guide, p, 'survey', folder);
  insert into flow_elements (project_id, flow_id, step_id, selectors, grade) values (p, guide, 'one', '[]', 'stable');
  insert into builder_sessions (project_id, flow_id, account_id, origin, slot, token_hash, expires_at)
    values (p, guide, someone, 'https://example.com', '{"kind": "trigger"}', tag, now());
  insert into assets (project_id, storage_key, mime_type, size, uploaded_by) values (p, p || '/a.png', 'image/png', 1, someone) returning id into asset;
  insert into collections (project_id, title) values (p, 'Parent') returning id into collection;
  insert into collections (project_id, title, parent_id) values (p, 'Child', collection);
  insert into articles (id, project_id, collection_id) values (article, p, collection);
  insert into updates_pages (project_id, slug, title) values (p, tag, 'News');
  insert into product_updates (id, project_id, cover_asset_id) values (news, p, asset);
  insert into update_labels (project_id, text, color) values (p, 'New', '#16a34a') returning id into label;
  insert into product_update_labels values (p, news, label);
  insert into releases (project_id, number, state, storage_key, requested_by) values (p, 1, 'ready', p || '/1.json', someone) returning id into live;
  update projects set live_release_id = live where id = p;
  insert into end_users (project_id, external_id) values (p, 'person') returning id into person;
  insert into flow_progress (project_id, end_user_id, flow_id) values (p, person, guide);
  insert into person_days values (p, person, '{[2026-12-01,2026-12-03)}', '{[2026-12-01,2026-12-03)}', '{[2026-12-02,2026-12-03)}');
  insert into guide_person_days values (p, guide, 'guide_shown', '', '', person, '{[2026-12-01,2026-12-03)}');
  insert into attribute_definitions (project_id, name, type) values (p, 'plan', 'text');
  insert into event_definitions (project_id, name) values (p, 'paid');
  insert into survey_responses (project_id, flow_id, end_user_id) values (p, guide, person) returning id into response;
  insert into survey_answers (project_id, response_id, question_id, answer) values (p, response, 'nps', '9');
  insert into article_feedback values (p, article, person, true);
  insert into update_reactions (project_id, update_id, end_user_id, reaction) values (p, news, person, 'love');
  insert into events (project_id, client_event_id, occurred_at, end_user_id, type, flow_id, release_number)
    values (p, gen_random_uuid(), now(), person, 'guide_shown', guide, 1);
  insert into events (project_id, client_event_id, occurred_at, end_user_id, type, article_id, release_number)
    values (p, gen_random_uuid(), now(), person, 'article_viewed', article, 1);
end $$;
select pg_temp.fill('${A}'), pg_temp.fill('${B}');
`;

/** Every table, without the monthly partitions and `settings`, which is for all projects together. */
export const TABLES = `
  select c.relname as name, c.oid from pg_class c
  where c.relnamespace = 'public'::regnamespace and c.relkind in ('r', 'p') and not c.relispartition and c.relname <> 'settings'`;

/** Counts the rows of each project in every table, into a temporary table \`counts\`. */
export const COUNT_ROWS = (into) => `
create temporary table ${into} (name text, project_id uuid, count bigint);
do $$ declare t record; p uuid; begin
  for t in select name, exists (select from pg_attribute where attrelid = q.oid and attname = 'project_id') as owned
    from (${TABLES}) q where name not in ('accounts', 'deleted_projects')
  loop
    foreach p in array array['${A}', '${B}']::uuid[] loop
      execute format('insert into ${into} select %L, $1, count(*) from public.%I where %I = $1',
        t.name, t.name, case when t.owned then 'project_id' else 'id' end) using p;
    end loop;
  end loop;
end $$;`;
