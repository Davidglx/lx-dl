alter table public.profiles
add column if not exists role text;

update public.profiles set role = 'member' where role is null;

alter table public.profiles alter column role set default 'member';
alter table public.profiles alter column role set not null;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.profiles'::regclass
      and conname = 'profiles_role_check'
  ) then
    alter table public.profiles
    add constraint profiles_role_check check (role in ('owner', 'member'));
  end if;
end;
$$;

-- Bootstrap exactly one Boss LX account. If accounts already exist, the
-- earliest profile becomes the owner. Otherwise the first future signup does.
update public.profiles
set role = 'owner'
where id = (
  select id from public.profiles order by created_at asc, id asc limit 1
)
and not exists (select 1 from public.profiles where role = 'owner');

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  assigned_role text := 'member';
begin
  perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('lxdl-owner-bootstrap', 0));
  if not exists (select 1 from public.profiles where role = 'owner') then
    assigned_role := 'owner';
  end if;

  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', 'LX Member'), assigned_role)
  on conflict (id) do nothing;

  insert into public.workspaces (user_id, name)
  values (new.id, 'My LX Workspace');
  return new;
end;
$$;

revoke update on table public.profiles from authenticated;
grant update (display_name) on table public.profiles to authenticated;

