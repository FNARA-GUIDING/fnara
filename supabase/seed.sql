-- Dev account so nobody has to sign up locally. Local databases only: seed.sql is never applied to staging.
-- Sign in with dev@fnara.local / password123 (see docs/dev-account.md).
insert into auth.users (
  instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
  raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
  confirmation_token, recovery_token, email_change, email_change_token_new,
  email_change_token_current, phone_change, phone_change_token, reauthentication_token
)
values (
  '00000000-0000-0000-0000-000000000000', '00000000-0000-0000-0000-0000000000d1',
  'authenticated', 'authenticated', 'dev@fnara.local', crypt('password123', gen_salt('bf', 10)), now(),
  '{"provider":"email","providers":["email"]}', '{}', now(), now(),
  '', '', '', '', '', '', '', ''
)
on conflict (id) do nothing;

insert into auth.identities (id, user_id, provider_id, provider, identity_data, last_sign_in_at, created_at, updated_at)
values (
  '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1', 'email',
  '{"sub":"00000000-0000-0000-0000-0000000000d1","email":"dev@fnara.local","email_verified":true}',
  now(), now(), now()
)
on conflict (provider_id, provider) do nothing;

-- Local databases created before GOTRUE_JWT_AUD was set hold users with an empty aud; GoTrue would no longer log them in.
update auth.users set aud = 'authenticated' where aud is null or aud = '';

insert into public.projects (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Demo project')
on conflict (id) do nothing;

insert into public.memberships (project_id, account_id, role)
values ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-0000000000d1', 'owner')
on conflict do nothing;

insert into public.project_languages (project_id, code, is_main)
values ('00000000-0000-0000-0000-000000000001', 'en', true)
on conflict do nothing;

insert into public.allowed_origins (project_id, origin)
values
  ('00000000-0000-0000-0000-000000000001', 'http://localhost:4200'),
  ('00000000-0000-0000-0000-000000000001', 'http://localhost:4300') -- apps/demo
on conflict do nothing;

-- No signing secret: with one set, people must be signed.
insert into public.project_keys (id, project_id, kind, value)
values ('00000000-0000-0000-0000-000000000002', '00000000-0000-0000-0000-000000000001', 'public', 'pk_demo_local')
on conflict do nothing;

-- One live flow of each type. The content follows @fnara/contracts.
create temporary table demo_flows (id uuid, version_id uuid, type public.flow_type, name text, body jsonb);
insert into demo_flows values
  ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000020', 'tour', 'Demo welcome flow',
   '{"targeting":{"pages":[],"people":{"match":"all","rules":[]},"trigger":{"type":"page_load"},"repeat":"until","delaySeconds":0,"priority":80},
    "content":{"showProgress":true,"showBack":true,"steps":[{"id":"hello","placement":"center","size":"medium","dim":true,"advance":{"type":"button"},"onMissing":"wait","blocks":[{"type":"heading","id":"title","text":"Welcome"},{"type":"text","id":"body","text":"Let us take a short tour. It takes one minute."},{"type":"button","id":"next","label":"Start","style":"primary","action":{"type":"next"}}]},
      {"id":"create","placement":"bottom","size":"medium","dim":true,"advance":{"type":"click"},"onMissing":"center","element":{"selectors":[{"kind":"testid","value":"new-project"},{"kind":"role","value":"button","name":"New project"}],"grade":"stable"},"blocks":[{"type":"heading","id":"title","text":"Create your first project"},{"type":"text","id":"body","text":"Click New project to open the form."},{"type":"button","id":"done","label":"Got it","style":"primary","action":{"type":"done"}}]}]}}'),
  ('00000000-0000-0000-0000-000000000011', '00000000-0000-0000-0000-000000000021', 'checklist', 'Demo checklist',
   '{"targeting":{"pages":[],"people":{"match":"all","rules":[]},"trigger":{"type":"page_load"},"repeat":"until","delaySeconds":0,"priority":40},
    "content":{"title":"Get started","corner":"bottom-left","finishedMessage":"Well done! You know the basics.","items":[{"id":"take-tour","title":"Take the tour","action":{"type":"start_flow","flowId":"00000000-0000-0000-0000-000000000010"},"doneWhen":{"type":"flow_completed","flowId":"00000000-0000-0000-0000-000000000010"}},
      {"id":"invite","title":"Invite a teammate","action":{"type":"open_page","url":"/settings/team","newTab":false},"doneWhen":{"type":"event","name":"teammate_invited"}}]}}'),
  ('00000000-0000-0000-0000-000000000012', '00000000-0000-0000-0000-000000000022', 'announcement', 'Demo announcement',
   '{"targeting":{"pages":[],"people":{"match":"all","rules":[]},"trigger":{"type":"page_load"},"repeat":"once","delaySeconds":0,"priority":50},
    "content":{"format":"modal","size":"medium","dismissible":true,"blocks":[{"type":"heading","id":"title","text":"Dark mode is here"},{"type":"text","id":"body","text":"Change the look in your settings."},{"type":"button","id":"ok","label":"Got it","style":"primary","action":{"type":"done"}}]}}'),
  ('00000000-0000-0000-0000-000000000013', '00000000-0000-0000-0000-000000000023', 'hotspot', 'Demo hotspot',
   '{"targeting":{"pages":[{"op":"path_starts_with","value":"/calendar","join":"and"}],"people":{"match":"all","rules":[]},"trigger":{"type":"page_load"},"repeat":"once","delaySeconds":0,"priority":50},
    "content":{"hotspots":[{"id":"filter","element":{"selectors":[{"kind":"testid","value":"calendar-filter"}],"grade":"stable"},"style":"dot","side":"right","openOn":"click","keepAfterOpen":false,"blocks":[{"type":"text","id":"body","text":"Show only the events of one person."}]}]}}'),
  ('00000000-0000-0000-0000-000000000014', '00000000-0000-0000-0000-000000000024', 'survey', 'Demo survey',
   '{"targeting":{"pages":[],"people":{"match":"all","rules":[]},"trigger":{"type":"event","name":"project_finished"},"repeat":"once","delaySeconds":0,"priority":30},
    "content":{"thankYou":"Thank you! Your answers help us improve.","questions":[{"id":"nps","type":"nps","title":"How likely are you to recommend us?","required":true,"lowLabel":"Not likely","highLabel":"Very likely"},
      {"id":"comment","type":"text","title":"Anything else?","required":false}]}}'),
  ('00000000-0000-0000-0000-000000000015', '00000000-0000-0000-0000-000000000025', 'resource_center', 'Demo resource center',
   '{"targeting":{"pages":[],"people":{"match":"all","rules":[]},"trigger":{"type":"page_load"},"repeat":"always","delaySeconds":0,"priority":50},
    "content":{"title":"Help center","search":true,"tabs":false,"button":{"label":"Help","corner":"bottom-right"},"sections":[{"id":"guides","type":"flows","title":"Guides","items":[{"id":"tour","flowId":"00000000-0000-0000-0000-000000000010","title":"Take the tour"}]},
      {"id":"tasks","type":"checklist","title":"First tasks","flowId":"00000000-0000-0000-0000-000000000011"},
      {"id":"contact","type":"contact","title":"Still need help?","buttonLabel":"Write to us","action":{"type":"email","address":"support@example.com"}}]}}');

-- An older local database holds the first demo flow without content.
insert into public.content_items (id, project_id, kind, name, draft, draft_saved_by, created_by)
select id, '00000000-0000-0000-0000-000000000001', 'guide', name, body, '00000000-0000-0000-0000-0000000000d1', '00000000-0000-0000-0000-0000000000d1' from demo_flows
on conflict (id) do update set draft = excluded.draft where content_items.draft = '{}';

insert into public.flows (id, project_id, type)
select id, '00000000-0000-0000-0000-000000000001', type from demo_flows
on conflict (id) do nothing;

-- Goes live only when the version is new, so a second run changes nothing.
with added as (
  insert into public.content_versions (id, project_id, item_id, number, body, draft_revision, published_by)
  select version_id, '00000000-0000-0000-0000-000000000001', id, 1, body, 1, '00000000-0000-0000-0000-0000000000d1' from demo_flows
  on conflict do nothing
  returning id, item_id
)
update public.content_items i set stage = 'published', live_version_id = added.id
from added where i.id = added.item_id;

insert into public.flow_elements (project_id, flow_id, step_id, selectors, grade)
values
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000010', 'create', '[{"kind":"testid","value":"new-project"},{"kind":"role","value":"button","name":"New project"}]', 'stable'),
  ('00000000-0000-0000-0000-000000000001', '00000000-0000-0000-0000-000000000013', 'filter', '[{"kind":"testid","value":"calendar-filter"}]', 'stable')
on conflict do nothing;

drop table demo_flows;

-- The API's own database role (docker/dev/dev.env).
alter role fnara_api login password 'fnara_api';
