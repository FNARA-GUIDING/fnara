-- The role the API signs in with. It reads and writes rows, and nothing else.
-- It cannot sign in until each environment gives it a password, outside git (docs/env.md).
-- Roles outlive a database, so it may be here already.
do $$
begin
  if not exists (select from pg_roles where rolname = 'fnara_api') then
    create role fnara_api nologin;
  end if;
end $$;
-- bypassrls: the API checks who may see what. A policy per table would only say "true", and a forgotten one would hide rows.
alter role fnara_api bypassrls;
-- Long work in a transaction can raise these with "set local".
alter role fnara_api set statement_timeout = '15s';
alter role fnara_api set lock_timeout = '5s';
alter role fnara_api set idle_in_transaction_session_timeout = '15s';

grant usage on schema public to fnara_api;
-- Tables have no default like this one: new event partitions would get it too. A migration that adds a table grants
-- its rights itself, and `pnpm test:db` fails when it forgets.
alter default privileges for role postgres in schema public grant usage on sequences to fnara_api;

-- Events go through the parent, so partitions stay closed.
do $$
declare t regclass;
begin
  for t in
    select oid::regclass from pg_class
    where relnamespace = 'public'::regnamespace and relkind in ('r', 'p') and not relispartition
  loop
    execute format('grant select, insert, update, delete on %s to fnara_api', t);
  end loop;
end $$;

-- Supabase Auth makes and removes accounts.
revoke insert, delete on public.accounts from fnara_api;
