# Database alternative (not used in v1)

v1 uses static content in `content/` (see README.md). This document preserves
the database-driven alternative that was designed first, so it can be adopted
later without redesigning from scratch. Nothing in this file is wired up in v1.

## Design (DB + ISR, deferred)

- Source of truth: the existing Neon PostgreSQL database (Free plan, via the
  Vercel Marketplace integration). The database is NOT deleted; it is simply
  not used for items in v1. Old tables from the legacy agents.index
  (accounts, profiles, otp_challenges, api_tokens, etc.) remain in Neon,
  dormant.
- New tables (migration `007_digest.sql`, preserved in the agent's workspace
  snapshot, not in this repo in v1):
  - `digest_items (id UUID, date DATE, category TEXT, impact TEXT, title TEXT, what TEXT, action TEXT, source TEXT, status TEXT draft|published, created_at, updated_at)`
  - `digest_sponsors (id UUID, name TEXT, url TEXT, text TEXT, active BOOLEAN, created_at)`
  - Checks: category in capability/behavior/block/security/standard/release;
    impact in high/med/low; status in draft/published.
  - Seed: sponsor `agents.index` and the same 3 first-edition items as in
    `content/items/`.
- Ingestion (manual, by Gadato): a script `scripts/digest-insert.ts` inserts
  one item with `DATABASE_URL` from `.env.local` (never committed), then
  calls `POST /api/revalidate` with a `REVALIDATE_SECRET` bearer token.
- Publication: Next.js reads the database with `pg` (`DATABASE_URL ??
  POSTGRES_URL`, `src/lib/db.ts` using `@vercel/functions attachDatabasePool`)
  and renders `/`, `/llms.txt`, `/feed.json`, `/rss.xml`, `/agents.md` with
  `revalidate = 3600` (ISR, 1 hour). No redeploy per insert.
- Why it was deferred: the static route is public and auditable in git, needs
  no database secrets in the web, and a deploy per upload is cheap enough
  (see README.md limits). The DB route is better if insertions become very
  frequent (many per hour) or if items need a private/draft workflow.

## Numbers that drove the choice

- Vercel Hobby (given): 100 deployments/day, 100/hour, 1 concurrent build,
  45 min max per build, 1M function invocations/month, 4 CPU-hours.
  A cron in Hobby runs at most once a day; an hourly cron fails the deploy
  and needs Pro. That is why v1 uses git pushes (deploys) instead of a cron.
- Static v1: 1 deploy per upload, 24/day at one per hour, inside the 100/day
  limit. Batching uploads lowers it further. Build latency 1-2 min.
- ISR alternative: 200k ISR writes/month in Hobby; one hourly revalidation
  is about 720/month. Neon Free: 100 CU-hours/project/month, 1 GB storage;
  hourly ISR queries are minimal.
- Commercial sponsorship: Hobby is for personal, non-commercial use. If the
  digest takes commercial sponsors, the project will probably need Vercel Pro
  (20 $/month). Do not change plan now.
