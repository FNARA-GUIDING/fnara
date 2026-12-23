-- Accounts, projects ("workspace" on screen), members, websites and keys.
create type public.member_role as enum ('owner', 'editor');
create type public.text_direction as enum ('ltr', 'rtl');
create type public.project_key_kind as enum ('public', 'signing');

-- One row per Supabase Auth user, kept in step by a trigger. Passwords and sessions stay in `auth`.
create table public.accounts (
  id uuid primary key references auth.users (id) on delete cascade,
  email text,
  name text not null default '',
  created_at timestamptz not null default now()
);

-- Runs as the owner: Supabase Auth has no rights on `public`.
create function public.sync_account() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.accounts (id, email, name, created_at)
  values (
    new.id,
    lower(new.email),
    left(coalesce(nullif(trim(new.raw_user_meta_data ->> 'name'), ''), split_part(new.email, '@', 1), ''), 200),
    coalesce(new.created_at, now())
  )
  on conflict (id) do update set
    email = excluded.email,
    name = case when nullif(trim(new.raw_user_meta_data ->> 'name'), '') is null then accounts.name else excluded.name end;
  return null;
end $$;

create trigger sync_account after insert or update of email, raw_user_meta_data on auth.users
  for each row execute function public.sync_account();

-- People who signed up before this table existed.
insert into public.accounts (id, email, name, created_at)
select id, lower(email),
  left(coalesce(nullif(trim(raw_user_meta_data ->> 'name'), ''), split_part(email, '@', 1), ''), 200),
  coalesce(created_at, now())
from auth.users;

alter table public.projects
  add column theme jsonb not null
    default '{"accentColor": "#6847f5", "fontFamily": "Inter, sans-serif", "radius": 12}'
    check (jsonb_typeof(theme) = 'object'),
  -- Limits for flows that start by themselves. Null: no limit.
  add column max_per_day integer check (max_per_day > 0),
  add column hours_between integer check (hours_between > 0);

create table public.memberships (
  project_id uuid not null references public.projects (id) on delete cascade,
  account_id uuid not null references public.accounts (id) on delete cascade,
  role public.member_role not null,
  created_at timestamptz not null default now(),
  primary key (project_id, account_id)
);
create index memberships_account_idx on public.memberships (account_id);

-- Cancelling deletes the row. Sending again replaces the token and the end date.
create table public.invitations (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  email text not null check (email = lower(email)),
  role public.member_role not null,
  token_hash text not null unique,
  invited_by uuid references public.accounts (id) on delete set null,
  expires_at timestamptz not null,
  accepted_at timestamptz,
  created_at timestamptz not null default now()
);
create index invitations_project_idx on public.invitations (project_id, created_at desc);
create index invitations_invited_by_idx on public.invitations (invited_by);
create unique index invitations_one_open_idx on public.invitations (project_id, email) where accepted_at is null;

create table public.project_languages (
  project_id uuid not null references public.projects (id) on delete cascade,
  code text not null,
  direction public.text_direction not null default 'ltr',
  is_main boolean not null default false,
  position integer not null default 0,
  primary key (project_id, code)
);
create unique index project_languages_one_main_idx on public.project_languages (project_id) where is_main;

-- `https://app.example.com`, `https://*.example.com` or `http://localhost:4200`.
create table public.allowed_origins (
  project_id uuid not null references public.projects (id) on delete cascade,
  origin text not null,
  created_at timestamptz not null default now(),
  primary key (project_id, origin)
);

create table public.turned_away_origins (
  project_id uuid not null references public.projects (id) on delete cascade,
  origin text not null,
  count bigint not null default 1,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  ignored_at timestamptz,
  primary key (project_id, origin)
);
create index turned_away_origins_recent_idx on public.turned_away_origins (project_id, last_seen_at desc);

-- A replaced key keeps working until `valid_until`. Null: the current key.
create table public.project_keys (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  kind public.project_key_kind not null,
  value text not null unique,
  valid_until timestamptz,
  created_at timestamptz not null default now()
);
create index project_keys_project_idx on public.project_keys (project_id, kind);
create unique index project_keys_one_current_idx on public.project_keys (project_id, kind) where valid_until is null;
comment on column public.project_keys.value is 'Public key as is. A signing secret is encrypted by the API: it is needed again to check a hash.';
