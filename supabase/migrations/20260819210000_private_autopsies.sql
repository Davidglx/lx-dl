create table if not exists public.slip_autopsies (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  booking_code text,
  imported_text text not null,
  report jsonb not null,
  created_at timestamptz not null default now()
);

create index if not exists slip_autopsies_user_created_idx
on public.slip_autopsies (user_id, created_at desc);

alter table public.slip_autopsies enable row level security;
revoke all on table public.slip_autopsies from anon, authenticated;
grant all on table public.slip_autopsies to service_role;

