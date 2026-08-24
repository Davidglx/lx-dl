create extension if not exists pgcrypto;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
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

create table if not exists public.odds_snapshots (
  id bigint generated always as identity primary key,
  fixture_id bigint not null,
  bookmaker text not null,
  market text not null,
  selection text not null,
  odd numeric(10,3) not null check (odd > 0),
  captured_at timestamptz not null default now()
);

create index if not exists workspaces_user_id_idx on public.workspaces (user_id);
create index if not exists workspace_matches_workspace_id_idx on public.workspace_matches (workspace_id);
create index if not exists daily_draw_picks_kickoff_idx on public.daily_draw_picks (kickoff);
create index if not exists odds_snapshots_fixture_captured_idx on public.odds_snapshots (fixture_id, captured_at desc);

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
create trigger workspaces_set_updated_at before update on public.workspaces
for each row execute function private.set_updated_at();

create or replace function private.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'display_name', 'LX Member'))
  on conflict (id) do nothing;
  insert into public.workspaces (user_id, name) values (new.id, 'My LX Workspace');
  return new;
end;
$$;

revoke all on function private.handle_new_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created after insert on auth.users
for each row execute function private.handle_new_user();

alter table public.profiles enable row level security;
alter table public.workspaces enable row level security;
alter table public.workspace_matches enable row level security;
alter table public.daily_draw_runs enable row level security;
alter table public.daily_draw_picks enable row level security;
alter table public.odds_snapshots enable row level security;

drop policy if exists "profiles own read" on public.profiles;
create policy "profiles own read" on public.profiles for select to authenticated
using ((select auth.uid()) = id);
drop policy if exists "profiles own update" on public.profiles;
create policy "profiles own update" on public.profiles for update to authenticated
using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

drop policy if exists "workspaces own read" on public.workspaces;
create policy "workspaces own read" on public.workspaces for select to authenticated
using ((select auth.uid()) = user_id);
drop policy if exists "workspaces own insert" on public.workspaces;
create policy "workspaces own insert" on public.workspaces for insert to authenticated
with check ((select auth.uid()) = user_id);
drop policy if exists "workspaces own update" on public.workspaces;
create policy "workspaces own update" on public.workspaces for update to authenticated
using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "workspaces own delete" on public.workspaces;
create policy "workspaces own delete" on public.workspaces for delete to authenticated
using ((select auth.uid()) = user_id);

drop policy if exists "workspace matches own read" on public.workspace_matches;
create policy "workspace matches own read" on public.workspace_matches for select to authenticated
using (exists (select 1 from public.workspaces as workspace where workspace.id = workspace_id and workspace.user_id = (select auth.uid())));
drop policy if exists "workspace matches own insert" on public.workspace_matches;
create policy "workspace matches own insert" on public.workspace_matches for insert to authenticated
with check (exists (select 1 from public.workspaces as workspace where workspace.id = workspace_id and workspace.user_id = (select auth.uid())));
drop policy if exists "workspace matches own update" on public.workspace_matches;
create policy "workspace matches own update" on public.workspace_matches for update to authenticated
using (exists (select 1 from public.workspaces as workspace where workspace.id = workspace_id and workspace.user_id = (select auth.uid())))
with check (exists (select 1 from public.workspaces as workspace where workspace.id = workspace_id and workspace.user_id = (select auth.uid())));
drop policy if exists "workspace matches own delete" on public.workspace_matches;
create policy "workspace matches own delete" on public.workspace_matches for delete to authenticated
using (exists (select 1 from public.workspaces as workspace where workspace.id = workspace_id and workspace.user_id = (select auth.uid())));

drop policy if exists "daily runs public read" on public.daily_draw_runs;
create policy "daily runs public read" on public.daily_draw_runs for select to anon, authenticated using (true);
drop policy if exists "daily picks public read" on public.daily_draw_picks;
create policy "daily picks public read" on public.daily_draw_picks for select to anon, authenticated using (true);

revoke all on table public.profiles from anon, authenticated;
revoke all on table public.workspaces from anon, authenticated;
revoke all on table public.workspace_matches from anon, authenticated;
revoke all on table public.daily_draw_runs from anon, authenticated;
revoke all on table public.daily_draw_picks from anon, authenticated;
revoke all on table public.odds_snapshots from anon, authenticated;

grant select, update on table public.profiles to authenticated;
grant select, insert, update, delete on table public.workspaces to authenticated;
grant select, insert, update, delete on table public.workspace_matches to authenticated;
grant select on table public.daily_draw_runs to anon, authenticated;
grant select on table public.daily_draw_picks to anon, authenticated;

grant all on table public.profiles to service_role;
grant all on table public.workspaces to service_role;
grant all on table public.workspace_matches to service_role;
grant all on table public.daily_draw_runs to service_role;
grant all on table public.daily_draw_picks to service_role;
grant all on table public.odds_snapshots to service_role;
grant usage, select on all sequences in schema public to service_role;
