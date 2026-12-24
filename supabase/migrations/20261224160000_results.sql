-- Summaries of `events`, so that results do not read them. Every ten minutes the API adds the
-- events up to the last full hour (`Summarizer`). It adds what happened since to its answers. Days are in UTC. Every row is about one person, so counting rows counts people, and
-- joining two people into one (`identify`) keeps the numbers right.

-- The days on which a person did anything, saw a guide, and completed one.
create table public.person_days (
  project_id uuid not null,
  end_user_id uuid not null,
  active datemultirange not null,
  reached datemultirange not null,
  completed datemultirange not null,
  primary key (project_id, end_user_id),
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade
);

-- The days on which a person did one thing in one guide. `part_id` and `item_id` are those of `events`, or empty.
create table public.guide_person_days (
  project_id uuid not null,
  flow_id uuid not null,
  type public.event_type not null,
  part_id text not null,
  item_id text not null,
  end_user_id uuid not null,
  days datemultirange not null,
  primary key (project_id, flow_id, type, part_id, item_id, end_user_id),
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade,
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete cascade
);
create index guide_person_days_end_user_idx on public.guide_person_days (project_id, end_user_id);

-- How many people `person_days` has on each day. Kept by triggers, so it always agrees.
create table public.daily_people (
  project_id uuid not null references public.projects (id) on delete cascade,
  day date not null,
  reached integer not null,
  completed integer not null,
  primary key (project_id, day)
);

-- Up to where the events of a project are in the summaries. Who adds an event or moves events to another person locks
-- the row `for share`, and the job locks it `for update`. So the job never misses an event that was still on its way.
create table public.summaries (
  project_id uuid primary key references public.projects (id) on delete cascade,
  summed_until timestamptz not null default '-infinity'
);
insert into public.summaries (project_id) select id from public.projects;

create function public.add_summaries() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.summaries (project_id) values (new.id);
  return null;
end $$;
create trigger add_summaries after insert on public.projects
  for each row execute function public.add_summaries();

-- One row for each day in either, with 1 where the day is in it and 0 where it is not.
create function public.days_of(reached datemultirange, completed datemultirange)
returns table (day date, was_reached integer, was_completed integer)
language sql immutable set search_path = '' as $$
  select d.day, (reached @> d.day)::integer, (completed @> d.day)::integer
  from unnest(reached + completed) span, generate_series(0, upper(span) - lower(span) - 1) i, lateral (select lower(span) + i as day) d
$$;
grant execute on function public.days_of to fnara_api;

create function public.count_daily_people() returns trigger
language plpgsql set search_path = '' as $$
begin
  -- Always in the order of the days, so that two writers do not wait for each other.
  if tg_op = 'INSERT' then
    insert into public.daily_people as t (project_id, day, reached, completed)
    select n.project_id, d.day, sum(d.was_reached), sum(d.was_completed)
    from new_rows n, public.days_of(n.reached, n.completed) d group by 1, 2 order by 1, 2
    on conflict (project_id, day) do update set reached = t.reached + excluded.reached, completed = t.completed + excluded.completed;
  elsif tg_op = 'UPDATE' then
    -- An update only adds days.
    insert into public.daily_people as t (project_id, day, reached, completed)
    select n.project_id, d.day, sum(d.was_reached), sum(d.was_completed)
    from new_rows n join old_rows o using (project_id, end_user_id), public.days_of(n.reached - o.reached, n.completed - o.completed) d
    group by 1, 2 order by 1, 2
    on conflict (project_id, day) do update set reached = t.reached + excluded.reached, completed = t.completed + excluded.completed;
  else
    -- A project that is being deleted takes its rows with it. The row of a day is always there, so this only subtracts.
    insert into public.daily_people as t (project_id, day, reached, completed)
    select o.project_id, d.day, -sum(d.was_reached), -sum(d.was_completed)
    from old_rows o join public.projects p on p.id = o.project_id, public.days_of(o.reached, o.completed) d group by 1, 2 order by 1, 2
    on conflict (project_id, day) do update set reached = t.reached + excluded.reached, completed = t.completed + excluded.completed;
  end if;
  return null;
end $$;
create trigger count_added after insert on public.person_days
  referencing new table as new_rows for each statement execute function public.count_daily_people();
create trigger count_changed after update on public.person_days
  referencing old table as old_rows new table as new_rows for each statement execute function public.count_daily_people();
create trigger count_deleted after delete on public.person_days
  referencing old table as old_rows for each statement execute function public.count_daily_people();

do $$
declare name text;
begin
  foreach name in array array['person_days', 'guide_person_days', 'daily_people', 'summaries'] loop
    execute format('alter table public.%I enable row level security', name);
    execute format('grant select, insert, update, delete on public.%I to fnara_api', name);
  end loop;
end $$;
