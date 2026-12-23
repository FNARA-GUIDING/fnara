-- One row per release file asked for. The file is built by the API and never changes after upload.
create type public.release_state as enum ('queued', 'building', 'ready', 'failed', 'skipped');

create table public.releases (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  number integer not null check (number > 0),
  -- `skipped`: a newer request took its place.
  state public.release_state not null default 'queued',
  -- Path in the `releases` bucket.
  storage_key text unique check (starts_with(storage_key, project_id::text || '/')),
  requested_by uuid references public.accounts (id) on delete set null,
  attempts integer not null default 0,
  error text,
  created_at timestamptz not null default now(),
  started_at timestamptz,
  finished_at timestamptz,
  unique (project_id, id),
  unique (project_id, number),
  check (state <> 'ready' or storage_key is not null)
);
create index releases_requested_by_idx on public.releases (requested_by);
create index releases_queued_idx on public.releases (created_at) where state = 'queued';
create unique index releases_one_building_idx on public.releases (project_id) where state = 'building';

-- The release people get now. Going back to an earlier one moves this.
alter table public.projects
  add column live_release_id uuid,
  add constraint projects_live_release_fkey
    foreign key (id, live_release_id) references public.releases (project_id, id);
