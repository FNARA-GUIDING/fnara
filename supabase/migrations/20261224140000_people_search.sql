-- The id, and the traits that are text or a number, such as name and email. Between them is a character that nobody types.
create function public.people_search_text(id text, traits jsonb) returns text
language sql immutable parallel safe set search_path = '' as $$
  select lower(concat_ws(e'\x1f', id, (
    select string_agg(t.value #>> '{}', e'\x1f') from jsonb_each(traits) t where jsonb_typeof(t.value) in ('string', 'number')
  )))
$$;
grant execute on function public.people_search_text to fnara_api;

-- What the list of people is searched in. As a column, because reading the traits of 100,000 people for each search takes
-- over half a second. Written only when the traits change, so events do not pay for it.
alter table public.end_users add column search_text text not null
  generated always as (public.people_search_text(coalesce(external_id, anonymous_id), traits)) stored;
