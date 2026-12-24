-- Uploads arrive here. The bucket is private: `assets` is public, so only the API writes to it, after it checked the file.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('uploads', 'uploads', false, 20971520, array['image/png', 'image/jpeg', 'image/gif', 'image/webp', 'image/avif', 'image/svg+xml'])
on conflict (id) do update
  set public = excluded.public, file_size_limit = excluded.file_size_limit, allowed_mime_types = excluded.allowed_mime_types;

alter table public.assets
  -- The last time a draft or a cover took it in or let it go. Clean-up waits a week from then.
  add column last_used_at timestamptz not null default now(),
  -- Was part of a published version. Release files keep its address, and people can go back to them, so it always stays.
  add column published boolean not null default false;
comment on column public.assets.storage_key is 'Path in the `assets` bucket. Until `checked_at` is set: path in the private `uploads` bucket.';
create index assets_cleanup_idx on public.assets (last_used_at) where not published;

-- Finds pictures by their id, which is part of their address. Changing the asset's row also stops a clean-up
-- that is about to delete it.
create function public.mark_assets_used() returns trigger
language plpgsql set search_path = '' as $$
declare
  publishing boolean := tg_table_name = 'content_versions';
  content text := to_jsonb(new)::text;
begin
  if tg_op = 'UPDATE' then
    content := content || to_jsonb(old)::text;
  end if;
  update public.assets set last_used_at = now(), published = published or publishing
  where id in (
    select id from public.assets
    where project_id = new.project_id
      and id in (select m[1]::uuid from regexp_matches(content, '([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})', 'g') m)
      -- Drafts are saved often.
      and (last_used_at < now() - interval '1 hour' or (publishing and not published))
    -- The same order for everyone, so two saves cannot wait for each other.
    order by id for no key update
  );
  return null;
end $$;

create trigger mark_assets_used after insert or update of draft on public.content_items
  for each row execute function public.mark_assets_used();
create trigger mark_assets_used after insert on public.content_versions
  for each row execute function public.mark_assets_used();
create trigger mark_assets_used after insert or update of cover_asset_id on public.product_updates
  for each row execute function public.mark_assets_used();

-- Deleting a project removes its rows at once. The API removes its files later, and then the row here.
create table public.deleted_projects (
  id uuid primary key,
  deleted_at timestamptz not null default now()
);
alter table public.deleted_projects enable row level security;
grant select, insert, update, delete on public.deleted_projects to fnara_api;

create function public.keep_deleted_project() returns trigger
language plpgsql set search_path = '' as $$
begin
  insert into public.deleted_projects (id) values (old.id) on conflict do nothing;
  return null;
end $$;
create trigger keep_deleted_project after delete on public.projects
  for each row execute function public.keep_deleted_project();
