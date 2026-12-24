-- What the list of people is searched in: the id, and the traits that are text or a number, such as name and email.
-- As a column, because reading the traits of 100,000 people for each search takes over half a second.
-- Written only when the traits change, so events do not pay for it. Values keep the escapes of JSON.
alter table public.end_users add column search_text text not null generated always as (
  lower(coalesce(external_id, anonymous_id) || ' ' || jsonb_path_query_array(traits, '$.* ? (@.type() == "string" || @.type() == "number")')::text)
) stored;
