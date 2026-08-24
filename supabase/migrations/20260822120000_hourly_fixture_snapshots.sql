begin;

-- A single shared two-day fixture window protects the licensed provider quota.
-- Only the service role can read or update it; browsers receive data through
-- the rate-limited Ginger LX API.
create table if not exists public.football_feed_snapshots (
  cache_key text primary key,
  fetched_at timestamptz not null default to_timestamp(0),
  expires_at timestamptz not null default to_timestamp(0),
  refreshing_until timestamptz,
  payload jsonb not null default '{"fixturesByDate":{}}'::jsonb,
  source text not null default 'refreshing',
  updated_at timestamptz not null default clock_timestamp(),
  constraint football_feed_snapshots_key_check
    check (cache_key ~ '^[a-z0-9:-]{1,80}$'),
  constraint football_feed_snapshots_payload_check
    check (jsonb_typeof(payload) = 'object' and octet_length(payload::text) <= 5242880)
);

alter table public.football_feed_snapshots enable row level security;
revoke all on table public.football_feed_snapshots from public, anon, authenticated;
grant select, insert, update, delete on table public.football_feed_snapshots to service_role;

create index if not exists football_feed_snapshots_expiry_idx
on public.football_feed_snapshots (expires_at);

create or replace function public.lx_claim_fixture_refresh(
  p_cache_key text,
  p_window_start text,
  p_lease_seconds integer default 55
)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_claimed text;
begin
  if p_cache_key !~ '^[a-z0-9:-]{1,80}$'
     or p_window_start !~ '^\d{4}-\d{2}-\d{2}$'
     or p_lease_seconds not between 15 and 120 then
    raise exception 'Invalid fixture-cache claim.' using errcode = '22023';
  end if;

  insert into public.football_feed_snapshots as snapshots
    (cache_key, fetched_at, expires_at, refreshing_until, payload, source, updated_at)
  values (
    p_cache_key,
    to_timestamp(0),
    to_timestamp(0),
    clock_timestamp() + make_interval(secs => p_lease_seconds),
    jsonb_build_object('windowStart', p_window_start, 'fixturesByDate', jsonb_build_object()),
    'refreshing',
    clock_timestamp()
  )
  on conflict (cache_key) do update
  set refreshing_until = excluded.refreshing_until,
      updated_at = clock_timestamp()
  where (
      snapshots.expires_at <= clock_timestamp()
      or snapshots.payload ->> 'windowStart' is distinct from p_window_start
    )
    and (
      snapshots.refreshing_until is null
      or snapshots.refreshing_until <= clock_timestamp()
    )
  returning cache_key into v_claimed;

  return v_claimed is not null;
end;
$$;

revoke all on function public.lx_claim_fixture_refresh(text, text, integer)
from public, anon, authenticated;
grant execute on function public.lx_claim_fixture_refresh(text, text, integer)
to service_role;

commit;
