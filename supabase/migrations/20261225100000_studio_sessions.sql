-- What a studio link is for, and the session that the SDK exchanges it for. `builder_sessions` is from the content
-- migration, and nothing used it yet. Its rights and row-level security stay as they are: only the API reaches it.
-- Nothing ever wrote to the table, so `slot` needs no value for old rows. If there is one after all, this migration
-- stops with an error: it deletes nothing.
alter table public.builder_sessions
  -- The one element the studio may set, such as {"kind": "step", "stepId": "a", "field": "element"}.
  add column slot jsonb not null check (jsonb_typeof(slot) = 'object'),
  -- SHA-256 of the session token. The link's `token_hash` works once, this one until `session_expires_at`.
  add column session_hash text unique,
  add column session_expires_at timestamptz,
  add column ended_at timestamptz,
  -- A session comes from a used link, and always ends by itself.
  add check ((session_hash is null) = (session_expires_at is null)),
  add check (session_hash is null or used_at is not null);
