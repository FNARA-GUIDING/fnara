-- People on the customer's site, what they did with each flow, and what they answered.
create type public.progress_state as enum ('started', 'completed', 'dismissed');
create type public.attribute_type as enum ('text', 'number', 'boolean', 'date');
create type public.update_reaction as enum ('love', 'neutral', 'sad');

-- `external_id` comes from identify(). Until then the browser's own id is used.
create table public.end_users (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects (id) on delete cascade,
  external_id text,
  anonymous_id text,
  traits jsonb not null default '{}' check (jsonb_typeof(traits) = 'object'),
  last_page text,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  unique (project_id, id),
  unique (project_id, external_id),
  unique (project_id, anonymous_id),
  check (num_nonnulls(external_id, anonymous_id) = 1)
);
create index end_users_last_seen_idx on public.end_users (project_id, last_seen_at desc);
create index end_users_first_seen_idx on public.end_users (project_id, first_seen_at desc);

create table public.flow_progress (
  project_id uuid not null,
  end_user_id uuid not null,
  flow_id uuid not null,
  state public.progress_state not null default 'started',
  step_id text,
  -- Checklist items.
  completed_items text[] not null default '{}',
  times_shown integer not null default 1,
  first_shown_at timestamptz not null default now(),
  last_shown_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key (end_user_id, flow_id),
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade,
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete cascade
);
create index flow_progress_end_user_idx on public.flow_progress (project_id, end_user_id);
create index flow_progress_flow_idx on public.flow_progress (project_id, flow_id, state);

-- Names seen so far, to suggest them in the audience editor.
create table public.attribute_definitions (
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  type public.attribute_type not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (project_id, name)
);

create table public.event_definitions (
  project_id uuid not null references public.projects (id) on delete cascade,
  name text not null,
  first_seen_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  primary key (project_id, name)
);

create table public.survey_responses (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  flow_id uuid not null,
  end_user_id uuid not null,
  started_at timestamptz not null default now(),
  completed_at timestamptz,
  unique (project_id, id),
  foreign key (project_id, flow_id) references public.flows (project_id, id) on delete cascade,
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade
);
create index survey_responses_flow_idx on public.survey_responses (project_id, flow_id, started_at desc);
create index survey_responses_end_user_idx on public.survey_responses (project_id, end_user_id);
-- Answers arrive one by one, without a response id: they go to the person's open response.
create unique index survey_responses_one_open_idx on public.survey_responses (flow_id, end_user_id) where completed_at is null;

create table public.survey_answers (
  project_id uuid not null,
  response_id uuid not null,
  question_id text not null,
  -- `SurveyAnswer` in the contracts: number, option id, option ids or text.
  answer jsonb not null check (jsonb_typeof(answer) in ('number', 'string', 'array')),
  answered_at timestamptz not null default now(),
  primary key (response_id, question_id),
  foreign key (project_id, response_id) references public.survey_responses (project_id, id) on delete cascade
);
create index survey_answers_response_idx on public.survey_answers (project_id, response_id);

create table public.article_feedback (
  project_id uuid not null,
  article_id uuid not null,
  end_user_id uuid not null,
  helpful boolean not null,
  created_at timestamptz not null default now(),
  primary key (article_id, end_user_id),
  foreign key (project_id, article_id) references public.articles (project_id, id) on delete cascade,
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade
);
create index article_feedback_article_idx on public.article_feedback (project_id, article_id);
create index article_feedback_end_user_idx on public.article_feedback (project_id, end_user_id);

-- From the SDK (`end_user_id`) or from the public page, where only a random browser id is known.
create table public.update_reactions (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null,
  update_id uuid not null,
  end_user_id uuid,
  visitor_id text,
  reaction public.update_reaction not null,
  created_at timestamptz not null default now(),
  unique (update_id, end_user_id),
  unique (update_id, visitor_id),
  check (num_nonnulls(end_user_id, visitor_id) = 1),
  foreign key (project_id, update_id) references public.product_updates (project_id, id) on delete cascade,
  foreign key (project_id, end_user_id) references public.end_users (project_id, id) on delete cascade
);
create index update_reactions_update_idx on public.update_reactions (project_id, update_id);
create index update_reactions_end_user_idx on public.update_reactions (project_id, end_user_id);
