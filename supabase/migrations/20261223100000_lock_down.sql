-- Starter data that v1 cannot take over. Every file commits by itself, so all of it is checked here, before anything changes.
do $$
declare found text;
begin
  select string_agg(id::text, ', ') into found from public.flow_versions where version <= 0;
  if found is not null then
    raise exception 'flow_versions: version must be 1 or higher. Give these rows another number or delete them, then run the migrations again: %', found;
  end if;
  select string_agg(id::text, ', ') into found from public.flow_versions where jsonb_typeof(manifest) <> 'object';
  if found is not null then
    raise exception 'flow_versions: manifest must be a JSON object. Correct or delete these rows, then run the migrations again: %', found;
  end if;
  lock table public.telemetry_events in access exclusive mode;
  if exists (select from public.telemetry_events) then
    raise exception 'telemetry_events holds rows, and v1 drops this table. Export them if you need them, delete them, then run the migrations again';
  end if;
end $$;
-- Dropped here, so that no row can arrive after the check. `events` replaces it.
drop table public.telemetry_events;

-- Browsers never read or write tables: the dashboard and the SDK go through the API.
-- Supabase gives these roles rights on everything in `public` by default, so take them away,
-- from what exists and from whatever a later migration creates.
revoke all on all tables in schema public from public, anon, authenticated, service_role;
revoke all on all sequences in schema public from public, anon, authenticated, service_role;
revoke all on all functions in schema public from public, anon, authenticated, service_role;

alter default privileges for role postgres in schema public revoke all on tables from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on sequences from anon, authenticated, service_role;
alter default privileges for role postgres in schema public revoke all on functions from anon, authenticated, service_role;
-- The built-in right of everyone to run functions can only be removed without "in schema".
alter default privileges for role postgres revoke execute on functions from public;
