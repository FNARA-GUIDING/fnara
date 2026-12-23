-- One lifecycle for guides, articles and updates, and the guide part of it.
create type public.content_kind as enum ('guide', 'article', 'update');
create type public.content_stage as enum ('draft', 'published', 'paused', 'archived');
create type public.flow_type as enum ('tour', 'checklist', 'announcement', 'hotspot', 'survey', 'resource_center');
create type public.element_grade as enum ('stable', 'usable', 'fragile', 'missing');

-- `draft` and `content_versions.body` hold all that visitors can see. A guide: {targeting, content} from the contracts.
create table public.content_items (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind public.content_kind not null,
  name text not null,
  stage public.content_stage not null default 'draft',
  draft jsonb not null check (jsonb_typeof(draft) = 'object'),
  -- Goes up by one on every save. A save that names an older number is refused.
  draft_revision integer not null default 1,
  draft_saved_by uuid references public.accounts (id) on delete set null,
  draft_saved_at timestamptz not null default now(),
  live_version_id uuid,
  created_by uuid references public.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, id, kind),
  check (stage not in ('published', 'paused') or live_version_id is not null)
);
create index content_items_list_idx on public.content_items (project_id, kind, stage, draft_saved_at desc);
create index content_items_draft_saved_by_idx on public.content_items (draft_saved_by);
create index content_items_created_by_idx on public.content_items (created_by);

create table public.content_versions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  item_id uuid not null,
  number integer not null check (number > 0),
  body jsonb not null check (jsonb_typeof(body) = 'object'),
  -- Language code to texts, as they were when this was published.
  translations jsonb not null default '{}' check (jsonb_typeof(translations) = 'object'),
  -- The draft it was made from. The item has unpublished changes when its own number is higher.
  draft_revision integer not null,
  published_by uuid references public.accounts (id) on delete set null,
  created_at timestamptz not null default now(),
  unique (item_id, number),
  unique (project_id, item_id, id),
  foreign key (project_id, item_id) references public.content_items (project_id, id) on delete cascade
);
create index content_versions_published_by_idx on public.content_versions (published_by);

-- The live version is always one of the item's own.
alter table public.content_items
  add constraint content_items_live_version_fkey
  foreign key (project_id, id, live_version_id) references public.content_versions (project_id, item_id, id);

-- Texts for the draft: {key: {text, source}}. A line is outdated when `source` is no longer the main text.
-- Removing a language removes its translations.
create table public.content_translations (
  project_id uuid not null,
  item_id uuid not null,
  language text not null,
  texts jsonb not null default '{}' check (jsonb_typeof(texts) = 'object'),
  updated_at timestamptz not null default now(),
  primary key (item_id, language),
  foreign key (project_id, item_id) references public.content_items (project_id, id) on delete cascade,
  foreign key (project_id, language) references public.project_languages (project_id, code) on delete cascade
);
create index content_translations_item_idx on public.content_translations (project_id, item_id);
create index content_translations_language_idx on public.content_translations (project_id, language);

create table public.folders (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, name)
);

-- Starter data. The newest starter version becomes the draft, the newest published one goes live.
-- Manifests are copied as they are.
insert into public.content_items (id, project_id, kind, name, draft, draft_revision, draft_saved_at, created_at)
select f.id, f.project_id, 'guide', f.name, coalesce(v.manifest, '{}'), greatest(v.revision, 1),
  coalesce(v.created_at, f.created_at), f.created_at
from public.flows f
left join lateral (
  select manifest, created_at, count(*) over () as revision
  from public.flow_versions where flow_id = f.id order by version desc limit 1
) v on true;

insert into public.content_versions (id, project_id, item_id, number, body, draft_revision, created_at)
select v.id, f.project_id, v.flow_id, v.version, v.manifest,
  row_number() over (partition by v.flow_id order by v.version), v.created_at
from public.flow_versions v
join public.flows f on f.id = v.flow_id;

update public.content_items i set stage = 'published', live_version_id = v.id
from (
  select distinct on (flow_id) flow_id, id from public.flow_versions where published order by flow_id, version desc
) v
where v.flow_id = i.id;

drop table public.flow_versions;

-- A flow ("guide" on screen) is a content item with a type. Its name and dates are on the item.
drop index public.flows_project_id_idx;
alter table public.flows
  drop constraint flows_project_id_fkey,
  drop column name,
  drop column created_at,
  alter column id drop default,
  add column kind public.content_kind not null default 'guide' check (kind = 'guide'),
  add column type public.flow_type not null default 'tour',
  add column folder_id uuid,
  add unique (project_id, id),
  add foreign key (project_id, id, kind) references public.content_items (project_id, id, kind) on delete cascade,
  add foreign key (project_id, folder_id) references public.folders (project_id, id) on delete set null (folder_id);
alter table public.flows alter column type drop default;
create index flows_folder_idx on public.flows (project_id, folder_id);

-- What a published version says never changes, and it goes only together with its item.
-- Deleting an account may still clear `published_by`.
create function public.keep_content_version() returns trigger
language plpgsql set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.published_by is null and to_jsonb(new) - 'published_by' = to_jsonb(old) - 'published_by' then
      return new;
    end if;
  elsif not exists (select from public.content_items where id = old.item_id) then
    return old;
  end if;
  raise exception 'A published version cannot be changed or deleted' using errcode = 'restrict_violation';
end $$;
create trigger keep_content_version before update or delete on public.content_versions
  for each row execute function public.keep_content_version();

-- Where the steps and hotspots of the draft point, to find the guides that need a look.
create table public.flow_elements (
  project_id uuid not null,
  flow_id uuid not null,
  step_id text not null,
  selectors jsonb not null check (jsonb_typeof(selectors) = 'array'),
  grade public.element_grade not null,
  page_url text,
  checked_at timestamptz not null default now(),
  last_missing_at timestamptz,
  primary key (flow_id, step_id),
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete cascade
);
create index flow_elements_flow_idx on public.flow_elements (project_id, flow_id);

-- A single-use link that opens the studio: one guide, one member, one website.
create table public.builder_sessions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  flow_id uuid not null,
  account_id uuid not null,
  origin text not null,
  token_hash text not null unique,
  expires_at timestamptz not null,
  used_at timestamptz,
  created_at timestamptz not null default now(),
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete cascade,
  foreign key (project_id, account_id) references public.memberships (project_id, account_id) on delete cascade
);
create index builder_sessions_flow_idx on public.builder_sessions (project_id, flow_id);
create index builder_sessions_member_idx on public.builder_sessions (project_id, account_id);

-- Files in the `assets` bucket. Deleting a row does not delete the file.
create table public.assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  storage_key text not null unique check (starts_with(storage_key, project_id::text || '/')),
  mime_type text not null,
  size integer not null check (size > 0),
  width integer,
  height integer,
  -- Smaller copies: [{width, key}].
  variants jsonb not null default '[]' check (jsonb_typeof(variants) = 'array'),
  uploaded_by uuid references public.accounts (id) on delete set null,
  -- Null until the uploaded file itself was checked.
  checked_at timestamptz,
  created_at timestamptz not null default now(),
  unique (project_id, id)
);
create index assets_list_idx on public.assets (project_id, created_at desc);
create index assets_uploaded_by_idx on public.assets (uploaded_by);
