insert into public.projects (id, name)
values ('00000000-0000-0000-0000-000000000001', 'Demo project')
on conflict (id) do nothing;

insert into public.flows (id, project_id, name)
values ('00000000-0000-0000-0000-000000000010', '00000000-0000-0000-0000-000000000001', 'Demo welcome flow')
on conflict (id) do nothing;
