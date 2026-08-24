begin;

-- Owner assignment is now an explicit administrative action. Public signup
-- can never recreate or promote a Boss LX account.
create unique index if not exists profiles_single_owner_idx
on public.profiles (role) where role = 'owner';

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name, role)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', 'LX Member'), 'member')
  on conflict (id) do nothing;

  insert into public.workspaces (user_id, name)
  values (new.id, 'My LX Workspace');
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
revoke update on table public.profiles from authenticated;
grant update (display_name) on table public.profiles to authenticated;

alter table public.profiles drop constraint if exists profiles_display_name_length_check;
alter table public.profiles add constraint profiles_display_name_length_check
check (display_name is null or char_length(btrim(display_name)) between 1 and 80) not valid;
alter table public.profiles validate constraint profiles_display_name_length_check;

alter table public.workspaces drop constraint if exists workspaces_name_length_check;
alter table public.workspaces add constraint workspaces_name_length_check
check (char_length(btrim(name)) between 1 and 100) not valid;
alter table public.workspaces validate constraint workspaces_name_length_check;

alter table public.workspace_matches drop constraint if exists workspace_matches_payload_check;
alter table public.workspace_matches add constraint workspace_matches_payload_check
check (
  char_length(market) between 1 and 64
  and char_length(selection) between 1 and 64
  and octet_length(snapshot::text) <= 262144
) not valid;
alter table public.workspace_matches validate constraint workspace_matches_payload_check;

alter table public.slip_autopsies drop constraint if exists slip_autopsies_payload_check;
alter table public.slip_autopsies add constraint slip_autopsies_payload_check
check (
  char_length(imported_text) between 1 and 3000
  and (booking_code is null or booking_code ~ '^[A-Z0-9]{1,12}$')
) not valid;
alter table public.slip_autopsies validate constraint slip_autopsies_payload_check;

create table if not exists private.api_rate_limits (
  scope text not null,
  subject_hash text not null,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (scope, subject_hash, window_started_at)
);

revoke all on table private.api_rate_limits from public, anon, authenticated;

create or replace function public.lx_take_rate_limit(
  p_scope text,
  p_subject_hash text,
  p_limit integer,
  p_window_seconds integer
)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window_start timestamptz;
  v_count integer;
begin
  if p_scope !~ '^[a-z0-9-]{1,64}$'
     or p_subject_hash !~ '^[a-f0-9]{64}$'
     or p_limit not between 1 and 1000
     or p_window_seconds not between 10 and 86400 then
    raise exception 'Invalid rate-limit request.' using errcode = '22023';
  end if;

  v_window_start := to_timestamp(
    floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds
  );

  insert into private.api_rate_limits as limits
    (scope, subject_hash, window_started_at, request_count)
  values (p_scope, p_subject_hash, v_window_start, 1)
  on conflict (scope, subject_hash, window_started_at)
  do update set request_count = limits.request_count + 1
  returning request_count into v_count;

  delete from private.api_rate_limits
  where window_started_at < v_now - interval '2 days';

  return query select
    v_count <= p_limit,
    greatest(p_limit - v_count, 0),
    v_window_start + make_interval(secs => p_window_seconds);
end;
$$;

revoke all on function public.lx_take_rate_limit(text, text, integer, integer)
from public, anon, authenticated;
grant execute on function public.lx_take_rate_limit(text, text, integer, integer)
to service_role;

commit;
