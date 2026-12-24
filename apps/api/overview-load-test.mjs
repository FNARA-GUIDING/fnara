#!/usr/bin/env node
// Fills a database with 10 million events of one project, then measures the overview. Never use the shared local stack:
// start one of its own, for example the services `db`, `auth` and `storage` of docker/docker-compose.dev.yml under another
// project name and other ports, run `migrate`, and start the API with that database.
//
//   DATABASE_URL=postgres://postgres:... node apps/api/overview-load-test.mjs fill [events = 10000000] [people = 100000] [days = 395]
//   ... wait until the API has summed them, ten minutes after it started or later ...
//   DATABASE_URL=... API_URL=http://127.0.0.1:3000 TOKEN=<access token of the dev account> node apps/api/overview-load-test.mjs measure
import { Client } from 'pg';

const PROJECT = '00000000-0000-4000-8000-000000000038';
const { DATABASE_URL, API_URL, TOKEN } = process.env;
const [command, events = 10_000_000, people = 100_000, days = 395] = process.argv.slice(2).map((value, i) => (i ? Number(value) : value));
const db = new Client({ connectionString: DATABASE_URL });
await db.connect();

const step = async (what, sql) => {
  const start = performance.now();
  await db.query(sql);
  console.log(`${what}: ${((performance.now() - start) / 1000).toFixed(1)} s`);
};

if (command === 'fill') {
  await db.query(`insert into projects (id, name) values ('${PROJECT}', 'Load test')`);
  // The dev account of supabase/seed.sql.
  await db.query(`insert into memberships (project_id, account_id, role) values ('${PROJECT}', '00000000-0000-0000-0000-0000000000d1', 'owner')`);
  await step(
    '20 live tours of 5 steps',
    `create temporary table tours as select n, md5('tour ' || n)::uuid as id, md5('version ' || n)::uuid as version from generate_series(0, 19) n;
     insert into content_items (id, project_id, kind, name, draft, created_at) select id, '${PROJECT}', 'guide', 'Tour ' || n, '{}', now() - interval '390 days' from tours;
     insert into flows (id, project_id, type) select id, '${PROJECT}', 'tour' from tours;
     insert into content_versions (id, project_id, item_id, number, body, draft_revision, created_at)
       select version, '${PROJECT}', id, 1, (select jsonb_build_object('targeting', '{}'::jsonb, 'content', jsonb_build_object('steps', jsonb_agg(
         jsonb_build_object('id', 'step-' || s, 'blocks', jsonb_build_array(jsonb_build_object('type', 'heading', 'id', 'title', 'text', 'Step ' || s)))))) from generate_series(0, 4) s),
         1, now() - n * interval '4 days' from tours; -- So that most were published in the period.
     update content_items i set stage = 'published', live_version_id = t.version, draft = v.body from tours t join content_versions v on v.id = t.version where i.id = t.id;`,
  );
  await step(`${people} people`, `insert into end_users (id, project_id, external_id) select md5('person ' || n)::uuid, '${PROJECT}', 'person-' || n from generate_series(0, ${people - 1}) n`);
  // Old months have no partition any more.
  await db.query(`do $$ declare starts timestamp; begin
    for i in 2..13 loop
      starts := date_trunc('month', now() at time zone 'utc') - make_interval(months => i);
      if to_regclass('public.events_' || to_char(starts, 'YYYY_MM')) is null then
        execute format('create table public.%I partition of public.events for values from (%L) to (%L)', 'events_' || to_char(starts, 'YYYY_MM'),
          starts at time zone 'utc', (starts + interval '1 month') at time zone 'utc');
      end if;
    end loop;
  end $$`);
  // A visit is five events on one day: a tour that is seen, two or three of its steps, and an end or an event of the website.
  const part = 1_000_000;
  for (let first = 0; first < events; first += part) {
    await step(
      `Events ${first + 1} to ${Math.min(events, first + part)}`,
      `insert into events (project_id, client_event_id, occurred_at, received_at, end_user_id, type, flow_id, part_id, name, release_number)
       select '${PROJECT}', gen_random_uuid(), at + n * interval '1 minute', at, person, type, case when type <> 'custom' then flow end,
         case when type in ('step_viewed', 'guide_lost') then 'step-' || (n - 1) end, case when type = 'custom' then 'paid' end, 1
       from (
         select md5('person ' || floor(random() * ${people}))::uuid as person, md5('tour ' || floor(random() * 20))::uuid as flow,
           now() - interval '5 minutes' - random() * interval '${days} days' as at, random() as ending
         from generate_series(${first / 5}, ${Math.min(events, first + part) / 5 - 1})
       ) visits, generate_series(0, 4) n, lateral (select (case when n = 0 then 'guide_shown' when n < 3 then 'step_viewed'
           when n = 3 then case when ending < 0.02 then 'guide_lost' else 'step_viewed' end
           when ending < 0.5 then 'guide_completed' when ending < 0.8 then 'guide_dismissed' else 'custom' end)::event_type as type) t`,
    );
  }
  await step('Vacuum', 'vacuum analyze');
} else if (command === 'measure') {
  const { rows } = await db.query(
    `select (select count(*)::int from events where project_id = $1) as events, (select count(*)::int from person_days where project_id = $1) as "people in the summaries",
       (select count(*)::int from events e where project_id = $1 and occurred_at >= s.summed_until) as "events of the live part" from summaries s where project_id = $1`,
    [PROJECT],
  );
  console.log(rows[0]);
  const { rows: guides } = await db.query('select id from flows where project_id = $1 order by id limit 1', [PROJECT]);
  const times = {};
  for (const path of ['overview', `guides/${guides[0].id}/results`]) {
    for (const period of [7, 30, 90]) {
      const all = [];
      for (let i = 0; i < 50; i++) {
        const start = performance.now();
        const response = await fetch(`${API_URL}/v1/projects/${PROJECT}/${path}?days=${period}`, { headers: { authorization: `Bearer ${TOKEN}` } });
        await response.text();
        if (!response.ok) throw new Error(`${path}: ${response.status}`);
        all.push(performance.now() - start);
      }
      const first = all[0];
      all.sort((a, b) => a - b);
      times[`${path.replace(/\/.*\//, ' ')}, ${period} days`] = { first, median: all[25], p95: all[47], slowest: all[49] };
    }
  }
  console.table(Object.fromEntries(Object.entries(times).map(([name, row]) => [name, Object.fromEntries(Object.entries(row).map(([k, ms]) => [k, `${ms.toFixed(0)} ms`]))])));
} else throw new Error('Say "fill" or "measure"');
await db.end();
