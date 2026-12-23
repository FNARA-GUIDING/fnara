-- Everything the SDK reports, one partition per month (UTC).
create type public.event_type as enum (
  'guide_shown', 'step_viewed', 'guide_completed', 'guide_dismissed', 'guide_lost', 'checklist_item_completed',
  'hotspot_opened', 'survey_answered', 'resource_clicked', 'article_viewed', 'custom'
);

-- Nothing deletes old events: how long to keep them is not decided. When it is, drop whole partitions.
create table public.events (
  project_id uuid not null,
  -- Made by the client, like `occurred_at`. Store both unchanged: an event sent twice is dropped by
  -- the primary key and `on conflict do nothing`.
  client_event_id uuid not null,
  occurred_at timestamptz not null,
  received_at timestamptz not null default now(),
  end_user_id uuid not null,
  type public.event_type not null,
  flow_id uuid,
  article_id uuid,
  -- Id of the step, checklist item, hotspot, question or resource center section, depending on `type`.
  part_id text,
  -- Resource center item, for `resource_clicked`.
  item_id text,
  -- What the host page called it, for `custom`.
  name text,
  release_number integer not null,
  primary key (project_id, client_event_id, occurred_at),
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade,
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete set null (flow_id),
  foreign key (project_id, article_id) references public.articles (project_id, id) on delete set null (article_id)
) partition by range (occurred_at);
create index events_time_idx on public.events (project_id, occurred_at);
create index events_flow_idx on public.events (project_id, flow_id, type, occurred_at);
create index events_end_user_idx on public.events (project_id, end_user_id, occurred_at);
create index events_article_idx on public.events (project_id, article_id, occurred_at) where article_id is not null;

-- Catches events that fit no month, so a stopped job or a wrong clock never loses one.
create table public.events_default partition of public.events default;
alter table public.events_default enable row level security;

-- Makes the partitions from last month up to `months_ahead`, and skips those that exist.
-- A new partition inherits neither row-level security nor revoked rights, so it is closed here, before it holds data.
--
-- Attaching a partition locks the tables that events point at, and `events_default`. Writers take these in any order,
-- so no order of ours rules out a deadlock. Instead this function never waits long: it takes every lock first, and when
-- one is not free within 100 ms it lets go of all of them and tries again a second later. After ten tries it fails, and
-- the job runs again the next day. The locks also keep two calls apart.
create function public.create_event_partitions(months_ahead integer default 3) returns void
language plpgsql set search_path = '' set lock_timeout = '100ms' as $$
declare
  this_month timestamp := date_trunc('month', now() at time zone 'utc');
  starts timestamptz;
  ends timestamptz;
  partition_name text;
  tries integer := 0;
begin
  for i in -1..months_ahead loop
    starts := (this_month + make_interval(months => i)) at time zone 'utc';
    ends := (this_month + make_interval(months => i + 1)) at time zone 'utc';
    partition_name := 'events_' || to_char(this_month + make_interval(months => i), 'YYYY_MM');
    continue when to_regclass('public.' || partition_name) is not null;

    loop
      begin
        lock table public.end_users, public.flows, public.articles in share row exclusive mode;
        lock table public.events in share update exclusive mode;
        lock table public.events_default in access exclusive mode;
        exit;
      exception when lock_not_available then
        -- Leaving the block has released what it had locked.
        tries := tries + 1;
        if tries = 10 then
          raise exception 'The tables were too busy to make %. The job tries again the next day', partition_name
            using errcode = 'lock_not_available';
        end if;
        perform pg_sleep(1);
      end;
    end loop;
    -- Another call may have made it in the meantime.
    continue when to_regclass('public.' || partition_name) is not null;

    execute format('create table public.%I (like public.events including defaults including constraints)', partition_name);
    execute format('alter table public.%I enable row level security', partition_name);
    execute format('revoke all on public.%I from public, anon, authenticated, service_role', partition_name);
    execute format('insert into public.%I select * from public.events_default where occurred_at >= $1 and occurred_at < $2',
      partition_name) using starts, ends;
    delete from public.events_default where occurred_at >= starts and occurred_at < ends;
    execute format('alter table public.events attach partition public.%I for values from (%L) to (%L)',
      partition_name, starts, ends);
  end loop;
end $$;

select public.create_event_partitions();

create extension if not exists pg_cron;
select cron.schedule('create-event-partitions', '17 2 * * *', 'select public.create_event_partitions()');
