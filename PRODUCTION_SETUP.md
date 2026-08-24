# LXDL Production Activation

## 1. Licensed football feed

Create an API-Football account and start with the free plan for integration testing. Add the key to `.env` locally and to the deployment environment as `API_FOOTBALL_KEY`.

The included defaults are designed for the 100-request free plan: provider calls are paced at 6.2 seconds, the daily scan is capped at 12 fixtures and frozen in Supabase for the entire Lagos matchday, Boss-only LX Pulse refreshes every ten minutes, live snapshots cache for five minutes, static fixtures cache for thirty minutes and injuries cache for four hours. A paid plan can lower `API_FOOTBALL_PACE_MS` and raise `LX_DAILY_SCAN_LIMIT` to match its documented limits.

The daily scanner reads the date's saved Supabase run before contacting API-Football and shares an in-progress run between visitors, so refreshing or restarting the app does not duplicate prediction requests. During a short provider throttle LX Pulse can serve its latest cached snapshot instead of blanking the route.

## 2. Database, accounts and persistent workspaces

Create a Supabase project, keep automatic table exposure disabled, and link the CLI:

```bash
npx supabase login
npx supabase link --project-ref YOUR_PROJECT_REF
npx supabase db push --linked
```

Then configure:

```text
SUPABASE_URL
SUPABASE_SECRET_KEY
SUPABASE_SERVICE_ROLE_KEY
VITE_SUPABASE_URL
VITE_SUPABASE_PUBLISHABLE_KEY
VITE_SUPABASE_ANON_KEY
```

`SUPABASE_SECRET_KEY` is the current server key; `SUPABASE_SERVICE_ROLE_KEY` remains a legacy fallback. `VITE_SUPABASE_PUBLISHABLE_KEY` is the current browser-safe key; `VITE_SUPABASE_ANON_KEY` remains a legacy fallback. The included migrations explicitly grant Data API access, enable RLS on every public table, isolate each user's workspace, create one non-self-assignable owner role, keep new accounts as members, and keep odds snapshots server-only.

## 3. Live LX Analyst

Create an OpenAI project API key and configure `OPENAI_API_KEY` server-side only when billing is available. Set `OPENAI_ENABLED=true` and optionally set `OPENAI_MODEL`. Without paid API access, keep `OPENAI_ENABLED=false`; LXDL uses its no-cost grounded evidence engine instead of failing or showing a hardcoded chat response.

## 4. Daily LX Draw 20 and LX Daily 20

Configure `CRON_SECRET`. The deployment scheduler calls `/api/cron/daily-draws` at 05:00 UTC each day. The job scans the day's fixtures, ranks up to twelve qualified candidates and stores the timestamped output in Supabase.

It may publish fewer than twelve candidates when the evidence threshold is not met.

## 5. SportyBet slips

Do not scrape SportyBet or automate its consumer website. Their terms prohibit robotic access. Obtain written partner/API access for booking-code resolution. Until that agreement exists, use user-supplied screenshots or pasted selections and extract them with OCR/OpenAI vision.

## 6. Calibration

Settle each timestamped prediction after the final score arrives. Report Brier score, log loss, calibration by confidence band, and results by league and market. Do not advertise an accuracy percentage until the stored sample is large enough and independently reproducible.
