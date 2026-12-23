-- Knowledge base and product updates.
-- One level of sub-collection: the API checks that a parent has no parent itself.
create table public.collections (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  parent_id uuid,
  title text not null,
  position integer not null default 0,
  created_at timestamptz not null default now(),
  unique (project_id, id),
  check (parent_id <> id),
  foreign key (project_id, parent_id) references public.collections (project_id, id) on delete set null (parent_id)
);
create index collections_list_idx on public.collections (project_id, parent_id, position);

create table public.articles (
  id uuid primary key,
  project_id uuid not null,
  kind public.content_kind not null default 'article' check (kind = 'article'),
  collection_id uuid,
  position integer not null default 0,
  unique (project_id, id),
  foreign key (project_id, id, kind) references public.content_items (project_id, id, kind) on delete cascade,
  foreign key (project_id, collection_id) references public.collections (project_id, id) on delete set null (collection_id)
);
create index articles_list_idx on public.articles (project_id, collection_id, position);

-- Settings of the public page. `slug` is its address.
create table public.updates_pages (
  project_id uuid primary key references public.projects (id) on delete cascade,
  slug text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title text not null,
  enabled boolean not null default false
);

-- Cover, date and labels belong to the draft. Publishing copies them into the version, restoring copies them back.
create table public.product_updates (
  id uuid primary key,
  project_id uuid not null,
  kind public.content_kind not null default 'update' check (kind = 'update'),
  cover_asset_id uuid,
  cover_alt text not null default '',
  publish_at timestamptz,
  unique (project_id, id),
  foreign key (project_id, id, kind) references public.content_items (project_id, id, kind) on delete cascade,
  foreign key (project_id, cover_asset_id) references public.assets (project_id, id) on delete set null (cover_asset_id)
);
create index product_updates_list_idx on public.product_updates (project_id, publish_at desc);
create index product_updates_cover_idx on public.product_updates (project_id, cover_asset_id);

create table public.update_labels (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  text text not null,
  color text not null check (color ~* '^#[0-9a-f]{6}$'),
  position integer not null default 0,
  unique (project_id, id),
  unique (project_id, text)
);

create table public.product_update_labels (
  project_id uuid not null,
  update_id uuid not null,
  label_id uuid not null,
  primary key (update_id, label_id),
  foreign key (project_id, update_id) references public.product_updates (project_id, id) on delete cascade,
  foreign key (project_id, label_id) references public.update_labels (project_id, id) on delete cascade
);
create index product_update_labels_update_idx on public.product_update_labels (project_id, update_id);
create index product_update_labels_label_idx on public.product_update_labels (project_id, label_id);
