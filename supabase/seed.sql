insert into public.projects (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Demo project')
on conflict (id) do nothing;

insert into public.flows (id, project_id, name)
values ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', 'Demo welcome flow')
on conflict (id) do nothing;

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
