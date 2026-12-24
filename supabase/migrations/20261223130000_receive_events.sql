-- After identify(), the anonymous person stays as a row that points at the known one. What they did moves there, and
-- events that arrive later find their way. Lists and counts of people leave these rows out: `merged_into is null`.
alter table public.end_users
  add column merged_into uuid,
  add foreign key (project_id, merged_into) references public.end_users (project_id, id) on delete cascade,
  add check (merged_into is null or (anonymous_id is not null and merged_into <> id));
create index end_users_merged_into_idx on public.end_users (project_id, merged_into) where merged_into is not null;

-- What an operator can change while everything runs, for all projects together. Always one row. docs/env.md says how.
create table public.settings (
  only_row boolean primary key default true check (only_row),
  -- Null: keep every event.
  event_months_kept integer default 13 check (event_months_kept > 0)
);
insert into public.settings default values;
alter table public.settings enable row level security;

-- Deletes the months that ended more than `months_kept` months ago, as whole partitions.
--
-- Takes its locks like `create_event_partitions`: all at once, never waiting long, so that it gives way to writers.
create function public.drop_old_event_partitions(months_kept integer) returns void
language plpgsql set search_path = '' set lock_timeout = '100ms' as $$
declare
  first_kept timestamp := date_trunc('month', now() at time zone 'utc') - make_interval(months => months_kept);
  old_partitions text[];
  partition_name text;
  tries integer := 0;
begin
  if months_kept is null or months_kept < 1 then
    raise exception 'Keep events for at least 1 month, not %', coalesce(months_kept::text, 'null') using errcode = 'invalid_parameter_value';
  end if;
  delete from public.events_default where occurred_at < first_kept at time zone 'utc';

  -- The names sort like the months.
  select array_agg(c.relname order by c.relname) into old_partitions
  from pg_catalog.pg_inherits i join pg_catalog.pg_class c on c.oid = i.inhrelid
  where i.inhparent = 'public.events'::regclass
    and c.relname ~ '^events_\d{4}_\d{2}$' and c.relname < 'events_' || to_char(first_kept, 'YYYY_MM');
  if old_partitions is null then
    return;
  end if;

  loop
    begin
      lock table public.end_users, public.flows, public.articles, public.events in access exclusive mode;
      exit;
    exception when lock_not_available then
      tries := tries + 1;
      if tries = 10 then
        raise exception 'The tables were too busy to delete old events. The job tries again the next day'
          using errcode = 'lock_not_available';
      end if;
      perform pg_sleep(1);
    end;
  end loop;
  foreach partition_name in array old_partitions loop
    execute format('drop table public.%I', partition_name);
  end loop;
end $$;

-- Reads the setting on every run. Without a row or a number it deletes nothing.
select cron.schedule('drop-old-event-partitions', '47 2 * * *',
  'select public.drop_old_event_partitions(event_months_kept) from public.settings where event_months_kept is not null');
