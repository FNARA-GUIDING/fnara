-- Second lock, next to the missing rights: row-level security on every table and no policies.
do $$
declare t regclass;
begin
  for t in
    select oid::regclass from pg_class where relnamespace = 'public'::regnamespace and relkind in ('r', 'p')
  loop
    execute format('alter table %s enable row level security', t);
  end loop;
end $$;

-- Anyone can open a file they have the address of. Only the API uploads.
-- Paths start with the project id, so a deleted project's files can be found and removed.
insert into storage.buckets (id, name, public, allowed_mime_types)
values
  ('assets', 'assets', true, array['image/*']),
  ('releases', 'releases', true, array['application/json'])
on conflict (id) do update set public = excluded.public, allowed_mime_types = excluded.allowed_mime_types;
