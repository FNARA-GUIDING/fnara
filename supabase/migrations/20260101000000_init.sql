create table public.projects (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  created_at timestamptz not null default now()
);

create table public.flows (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  created_at timestamptz not null default now()
);
create index flows_project_id_idx on public.flows (project_id);

create table public.flow_versions (
  id uuid primary key default gen_random_uuid(),
  flow_id uuid not null references public.flows (id) on delete cascade,
  version integer not null,
  manifest jsonb not null,
  published boolean not null default false,
  created_at timestamptz not null default now(),
  unique (flow_id, version)
);

create table public.telemetry_events (
  id bigint generated always as identity primary key,
  project_id uuid not null references public.projects (id) on delete cascade,
  flow_id uuid references public.flows (id) on delete set null,
  type text not null,
  step_id text,
  occurred_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index telemetry_events_project_time_idx on public.telemetry_events (project_id, occurred_at);

-- Row-level security is on everywhere. With no policies, only the service role
-- (which bypasses RLS) can read or write. Add policies alongside the features that need them.
alter table public.projects enable row level security;
alter table public.flows enable row level security;
alter table public.flow_versions enable row level security;
alter table public.telemetry_events enable row level security;
