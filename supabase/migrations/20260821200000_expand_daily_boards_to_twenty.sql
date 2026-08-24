alter table public.daily_draw_picks
  drop constraint if exists daily_draw_picks_rank_check;

alter table public.daily_draw_picks
  add constraint daily_draw_picks_rank_check check (rank between 1 and 20);

alter table public.daily_member_picks
  drop constraint if exists daily_member_picks_rank_check;

alter table public.daily_member_picks
  add constraint daily_member_picks_rank_check check (rank between 1 and 20);

comment on table public.daily_draw_picks is 'Frozen owner-only LX Draw 20 board for each Lagos matchday.';
comment on table public.daily_member_picks is 'Frozen authenticated-member LX Daily 20 board for each Lagos matchday.';
