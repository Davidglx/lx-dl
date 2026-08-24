alter table public.daily_draw_picks
add column if not exists details jsonb not null default '{}'::jsonb;

comment on column public.daily_draw_picks.details is
'Private Boss LX evidence: recent form, habitual-draw signals, favourite rank and cached last-five match history.';
