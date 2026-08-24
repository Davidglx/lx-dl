# Ginger LX Draw Lab (LXDL)

Ginger LX Draw Lab is a full-stack football intelligence application with draw-specialist and all-markets products. It includes:

- A booking-code-led Draw Lab experience
- Per-match draw probability inspection
- LX Pulse live match center
- LX Market Lab for home, draw, away, double chance, goals, BTTS and provider markets
- LX Draw 20 daily draw-candidate scan with top-five and South American coverage
- LX Versus team-to-team draw checks
- Supabase accounts with local-first, cross-device workspace synchronization
- Static-safe routes for every product, LX Radar, Workspace, Intelligence, and 404
- A grounded LX analyst endpoint with OpenAI Responses API support
- A Poisson score-matrix prediction engine with Draw Tension ranking
- Slip weak-link analysis, outcome probabilities, likely scores and model metadata
- Health, fixtures, slip-analysis and explanation APIs
- Responsive, motion-rich original UI

## Run locally

```bash
npm ci
copy .env.example .env
npm run dev
```

Open `http://localhost:4173`. Run model checks with `npm test`.

## Production integrations

Live fixture pages do not fall back to seeded data. Without `API_FOOTBALL_KEY`, they display an explicit setup state. The booking-code autopsy still uses the labelled development adapter until SportyBet provides written integration access.

Create `.env` from `.env.example` and configure:

1. `API_FOOTBALL_KEY` for fixtures, livescores, predictions, injuries and odds
2. Optional `OPENAI_API_KEY` for generative LX Analyst responses; the grounded no-cost evidence core works without it
3. Supabase variables for accounts, saved workspaces and historical prediction storage
4. `CRON_SECRET` to protect the daily Draw 20 ingestion job

The versioned migrations live in `supabase/migrations`. Link a Supabase project and run `npx supabase db push --linked`. When OpenAI is disabled, LX Analyst clearly reports `LX EVIDENCE CORE`; when configured and funded, it switches to `OPENAI LIVE`. Never expose `SUPABASE_SECRET_KEY`, `API_FOOTBALL_KEY`, or `OPENAI_API_KEY` in browser code.

The private `.env` is intentionally excluded from source control and release ZIP files. `.env.example` documents every required variable without leaking credentials.

See `PRODUCTION_SETUP.md` for the exact activation order.

## Deploy

The interface uses hash routes so static deployment navigation remains reliable. Vercel functions under `api/` provide live data, market analysis, Draw 20, Daily 20, Versus, slip analysis and LX Analyst. The Vercel cron runs the daily boards at 05:00 UTC (06:00 West Africa Time).
