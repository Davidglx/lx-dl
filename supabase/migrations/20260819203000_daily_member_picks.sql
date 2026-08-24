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

create index if not exists daily_member_picks_kickoff_idx
on public.daily_member_picks (kickoff);

alter table public.daily_member_picks enable row level security;

-- Draw data is only returned by the owner-verified server route.
drop policy if exists "daily runs public read" on public.daily_draw_runs;
drop policy if exists "daily picks public read" on public.daily_draw_picks;
revoke all on table public.daily_draw_runs from anon, authenticated;
revoke all on table public.daily_draw_picks from anon, authenticated;

drop policy if exists "daily member picks authenticated read" on public.daily_member_picks;
create policy "daily member picks authenticated read"
on public.daily_member_picks for select to authenticated using (true);

revoke all on table public.daily_member_picks from anon, authenticated;
grant select on table public.daily_member_picks to authenticated;
grant all on table public.daily_member_picks to service_role;
grant usage, select on all sequences in schema public to service_role;
