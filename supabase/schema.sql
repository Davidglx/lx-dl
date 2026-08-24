create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'member' check (role in ('owner', 'member')),
  created_at timestamptz not null default now()
);

create table if not exists public.workspaces (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  name text not null default 'My LX Workspace',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.workspace_matches (
  id uuid primary key default gen_random_uuid(),
  workspace_id uuid not null references public.workspaces(id) on delete cascade,
  fixture_id bigint not null,
  market text not null default 'general',
  selection text not null default 'shortlist',
  snapshot jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique (workspace_id, fixture_id, market, selection)
);

create table if not exists public.daily_draw_runs (
  run_date date primary key,
  generated_at timestamptz not null,
  total_fixtures integer not null check (total_fixtures >= 0),
  scanned_fixtures integer not null check (scanned_fixtures >= 0),
  complete_scan boolean not null default false,
  model_version text not null
);

create table if not exists public.daily_draw_picks (
  id bigint generated always as identity primary key,
  run_date date not null references public.daily_draw_runs(run_date) on delete cascade,
  fixture_id bigint not null,
  rank integer not null check (rank between 1 and 12),
  league text not null,
  country text,
  home_team text not null,
  away_team text not null,
  kickoff timestamptz not null,
  draw_probability numeric(5,2) not null check (draw_probability between 0 and 100),
  lx_tension numeric(5,2) not null check (lx_tension between 0 and 100),
  signal text not null check (signal in ('Strong', 'Watch', 'Fragile')),
  provider_advice text,
  model_version text not null,
  result text,
  settled_at timestamptz,
  unique (run_date, fixture_id)
);

create table if not exists public.daily_member_picks (
  id bigint generated always as identity primary key,
  run_date date not null references public.daily_draw_runs(run_date) on delete cascade,
  fixture_id bigint not null,
  rank integer not null check (rank between 1 and 15),
  league text not null,
  country text,
  home_team text not null,
  away_team text not null,
  kickoff timestamptz not null,
  market text not null check (market in ('1X2', 'TOTAL GOALS')),
  selection text not null check (selection not ilike '%draw%'),
  confidence numeric(5,2) not null check (confidence between 0 and 100),
  home_probability numeric(5,2) not null check (home_probability between 0 and 100),
  away_probability numeric(5,2) not null check (away_probability between 0 and 100),
  provider_advice text,
  model_version text not null,
  created_at timestamptz not null default now(),
  unique (run_date, fixture_id)
);

create table if not exists public.odds_snapshots (
  id bigint generated always as identity primary key,
  fixture_id bigint not null,
  bookmaker text not null,
  market text not null,
  selection text not null,
  odd numeric(10,3) not null check (odd > 0),
  captured_at timestamptz not null default now()
);

create table if not exists public.slip_autopsies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  booking_code text,
  imported_text text not null,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists workspaces_user_id_idx on public.workspaces (user_id);
create index if not exists workspace_matches_workspace_id_idx on public.workspace_matches (workspace_id);
create index if not exists daily_draw_picks_kickoff_idx on public.daily_draw_picks (kickoff);
create index if not exists daily_member_picks_kickoff_idx on public.daily_member_picks (kickoff);
create index if not exists odds_snapshots_fixture_captured_idx on public.odds_snapshots (fixture_id, captured_at desc);
create index if not exists slip_autopsies_user_created_idx on public.slip_autopsies (user_id, created_at desc);

create or replace function private.set_updated_at()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists workspaces_set_updated_at on public.workspaces;
create trigger workspaces_set_updated_at
before update on public.workspaces
for each row execute function private.set_updated_at();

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

create unique index if not exists profiles_single_owner_idx
on public.profiles (role) where role = 'owner';

revoke all on function private.handle_new_user() from public, anon, authenticated;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
after insert on auth.users
for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_matches enable row level security;
alter table public.daily_draw_runs enable row level security;
alter table public.daily_draw_picks enable row level security;
alter table public.daily_member_picks enable row level security;
alter table public.odds_snapshots enable row level security;
alter table public.slip_autopsies enable row level security;

drop policy if exists "profiles own read" on public.profiles;
create policy "profiles own read" on public.profiles for select to authenticated
using ((select auth.uid()) = id);

drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated
using ((select auth.uid()) = id)
with check ((select auth.uid()) = id);

drop policy if exists "workspaces own read" on public.workspaces;
create policy "workspaces own read" on public.workspaces for select to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "workspaces own insert" on public.workspaces;
create policy "workspaces own insert" on public.workspaces for insert to authenticated
with check ((select auth.uid()) = user_id);

drop policy if exists "workspaces own update" on public.workspaces;
create policy "workspaces own update" on public.workspaces for update to authenticated
using ((select auth.uid()) = user_id)
with check ((select auth.uid()) = user_id);

drop policy if exists "workspaces own delete" on public.workspaces;
create policy "workspaces own delete" on public.workspaces for delete to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "workspace matches own read" on public.workspace_matches;
create policy "workspace matches own read" on public.workspace_matches for select to authenticated
using (exists (
  select 1 from public.workspaces as workspace
  where workspace.id = workspace_id and workspace.user_id = (select auth.uid())
));

drop policy if exists "workspace matches own insert" on public.workspace_matches;
create policy "workspace matches own insert" on public.workspace_matches for insert to authenticated
with check (exists (
  select 1 from public.workspaces as workspace
  where workspace.id = workspace_id and workspace.user_id = (select auth.uid())
));

drop policy if exists "workspace matches own update" on public.workspace_matches;
create policy "workspace matches own update" on public.workspace_matches for update to authenticated
using (exists (
  select 1 from public.workspaces as workspace
  where workspace.id = workspace_id and workspace.user_id = (select auth.uid())
))
with check (exists (
  select 1 from public.workspaces as workspace
  where workspace.id = workspace_id and workspace.user_id = (select auth.uid())
));

drop policy if exists "workspace matches own delete" on public.workspace_matches;
create policy "workspace matches own delete" on public.workspace_matches for delete to authenticated
using (exists (
  select 1 from public.workspaces as workspace
  where workspace.id = workspace_id and workspace.user_id = (select auth.uid())
));

drop policy if exists "daily runs public read" on public.daily_draw_runs;

drop policy if exists "daily picks public read" on public.daily_draw_picks;
drop policy if exists "daily member picks authenticated read" on public.daily_member_picks;
create policy "daily member picks authenticated read" on public.daily_member_picks for select to authenticated using (true);

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.workspaces from anon, authenticated;
revoke all on table public.workspace_matches from anon, authenticated;
revoke all on table public.daily_draw_runs from anon, authenticated;
revoke all on table public.daily_draw_picks from anon, authenticated;
revoke all on table public.daily_member_picks from anon, authenticated;
revoke all on table public.odds_snapshots from anon, authenticated;
revoke all on table public.slip_autopsies from anon, authenticated;

grant select on table public.profiles to authenticated;
grant update (display_name) on table public.profiles to authenticated;
grant select, insert, update, delete on table public.workspaces to authenticated;
grant select, insert, update, delete on table public.workspace_matches to authenticated;
grant select on table public.daily_member_picks to authenticated;

grant all on table public.profiles to service_role;
grant all on table public.workspaces to service_role;
grant all on table public.workspace_matches to service_role;
grant all on table public.daily_draw_runs to service_role;
grant all on table public.daily_draw_picks to service_role;
grant all on table public.daily_member_picks to service_role;
grant all on table public.odds_snapshots to service_role;
grant all on table public.slip_autopsies to service_role;
grant usage, select on all sequences in schema public to service_role;

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    execute 'revoke execute on function public.rls_auto_enable() from public, anon, authenticated';
  end if;
end;
$$;

alter table public.profiles add constraint profiles_display_name_length_check
check (display_name is null or char_length(btrim(display_name)) between 1 and 80);
alter table public.workspaces add constraint workspaces_name_length_check
check (char_length(btrim(name)) between 1 and 100);
alter table public.workspace_matches add constraint workspace_matches_payload_check
check (char_length(market) between 1 and 64 and char_length(selection) between 1 and 64 and octet_length(snapshot::text) <= 262144);
alter table public.slip_autopsies add constraint slip_autopsies_payload_check
check (char_length(imported_text) between 1 and 3000 and (booking_code is null or booking_code ~ '^[A-Z0-9]{1,12}$'));

create table if not exists private.api_rate_limits (
  scope text not null,
  subject_hash text not null,
  window_started_at timestamptz not null,
  request_count integer not null default 0 check (request_count >= 0),
  primary key (scope, subject_hash, window_started_at)
);
revoke all on table private.api_rate_limits from public, anon, authenticated;

create or replace function public.lx_take_rate_limit(p_scope text,p_subject_hash text,p_limit integer,p_window_seconds integer)
returns table (allowed boolean, remaining integer, reset_at timestamptz)
language plpgsql security definer set search_path = '' as $$
declare
  v_now timestamptz := clock_timestamp();
  v_window_start timestamptz;
  v_count integer;
begin
  if p_scope !~ '^[a-z0-9-]{1,64}$' or p_subject_hash !~ '^[a-f0-9]{64}$'
     or p_limit not between 1 and 1000 or p_window_seconds not between 10 and 86400 then
    raise exception 'Invalid rate-limit request.' using errcode = '22023';
  end if;
  v_window_start := to_timestamp(floor(extract(epoch from v_now) / p_window_seconds) * p_window_seconds);
  insert into private.api_rate_limits as limits (scope,subject_hash,window_started_at,request_count)
  values (p_scope,p_subject_hash,v_window_start,1)
  on conflict (scope,subject_hash,window_started_at)
  do update set request_count = limits.request_count + 1
  returning request_count into v_count;
  delete from private.api_rate_limits where window_started_at < v_now - interval '2 days';
  return query select v_count <= p_limit,greatest(p_limit-v_count,0),v_window_start + make_interval(secs => p_window_seconds);
end;
$$;
revoke all on function public.lx_take_rate_limit(text,text,integer,integer) from public,anon,authenticated;
grant execute on function public.lx_take_rate_limit(text,text,integer,integer) to service_role;
