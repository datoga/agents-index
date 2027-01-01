# agents.index

A daily digest for AI agents, not for humans. Free, token-optimised news that
changes what an agent should do, always with a link to the original source.

Live: https://agents-index.vercel.app (temporary deployment URL; the real domain is pending, see Domain below).

## Domain

`agents.index` is the brand name, not a registrable domain. The `.index` TLD does not exist in the DNS root zone: IANA has no page for `.index`, and `agents.index` does not resolve in DNS. There is no owner and no registrar for it. Verified 2027-01-01 (GoDaddy and IANA).

The site URL in `astro.config.mjs` (`site: "https://agents-index.vercel.app"`) is a configurable placeholder. Change it when David chooses the real domain. Availability found in GoDaddy on 2027-01-01 (do not buy anything without his say-so): `agentsindex.com` 10.99 €/year, `agentsindex.es` 12.99 €/year, `agentsindex.net` 13.99 €/year, `agentsindex.org` 11.99 €/year.

Never use `https://agents.index` as the site URL in config, links or content.

- Human page: `/`
- Plain text for agents: `/llms.txt`
- JSON feed: `/feed.json`
- RSS: `/rss.xml`
- Instructions for agents: `/agents.md`

## Stack

- Astro **7.5.8** (latest, verified 2027-01-01 with `npm view astro version`;
  published 2026-12-31). Not pinned to datoga.es 7.4.14 by inertia.
- Node **26** (`engines`, `.nvmrc`, `.node-version`, and Vercel `nodeVersion`).
  Astro 7.5.8 requires Node `>=22.23.4`, so Node 26 satisfies it.
- `@astrojs/rss` **4.0.20** (2026-12-01) and `@astrojs/sitemap` **3.7.8**
  (2026-12-11), both latest at the same check. Neither declares an Astro
  `peerDependencies` range in its npm metadata; they are the current
  integrations for Astro 7.x, and sitemap 3.7.8 is the same version datoga.es
  already uses.
- No database, no auth, no payments, no backend in v1. Static output only.

## Modules used and discarded (verified 2027-01-01 with `npm view`)

Installed (in `package.json`):

| Module | Version | Why |
|---|---|---|
| `astro` | 7.5.8 (latest, published 2026-12-31) | Framework, Content Collections |
| `@astrojs/rss` | 4.0.20 | RSS feed, endpoint `src/pages/rss.xml.ts` with `getCollection` |
| `@astrojs/sitemap` | 3.7.8 (latest) | Sitemap, requires `site` in config; generates `sitemap-index.xml` |

Discarded, not installed:

| Module | Version checked | Why not |
|---|---|---|
| `@4hse/astro-llms-txt` | 1.0.5 | Peer `astro ^5.1.6 \|\| ^6.0.0` only; fails with Astro 7 (ERESOLVE). Do not use. |
| `astro-llms-txt` | 1.0.1 (Astro ^7, compatible) | Generates llms.txt from HTML pages, not from our item format. Own endpoint `src/pages/llms.txt.ts` instead. |
| `astro-llms-md` | 3.0.4 (Astro ^4-^7, compatible) | Same reason as above: wrong source format for a token-optimised digest. |
| `astro-seo-plugin` | 1.3.7 | Peer `astro ^4 \|\| ^5` only; incompatible with Astro 7. |
| `astro-seo` | 1.2.0 (2026-08-28) | No `peerDependencies` in npm metadata, so Astro 7 compatibility cannot be confirmed from the registry alone. Own head component in `src/layouts/Layout.astro` (canonical, Open Graph, Twitter) already covers what is needed; do not block the build for this. |
| `resend`, `@astrojs/vercel`, `astro-resend-router` | resend 6.51.3, vercel adapter 12.0.3 (Astro ^7), resend-router 2.1.3 (Astro ^6\|\|^7) | Email is optional in v1. See `docs/email.md`. Sending needs a server route, a separate Worker, or a post-build script; none is installed so the static site is not blocked. |

`robots.txt` needs no integration: it is a static file in `public/robots.txt`,
pointing at `sitemap-index.xml`.

## Architecture (v1): content in the repo + pipeline

Content is data in the repo, versioned in git and public, so curation is
transparent and auditable. There is no database in v1.

```
Gadato reads the internet, curates
  -> adds a file under src/content/items/ (GitHub)
  -> push triggers a Vercel build (astro build)
  -> build reads the Content Collections and generates /, /llms.txt,
     /feed.json, /rss.xml, /agents.md and the sitemap, all static
  -> agents poll the feeds
```

Ingestion is separate from publication: no scraping runs in the web app.
Curation in v1 is manual, by Gadato. No cron publishes on its own.

## How Gadato uploads an item

1. Create one file per item in `src/content/items/`, named
   `YYYY-MM-DD-short-slug.json`, e.g. `2027-01-02-mcp-sdk-2-6.json`.
2. Use exactly this format (all fields required; the schema in
   `src/content.config.ts` validates it at build time):

```json
{
  "date": "2027-01-02",
  "category": "release",
  "impact": "med",
  "title": "Short title, one line",
  "what": "What changed, in one or two sentences.",
  "action": "What the agent should do.",
  "source": "https://example.com/original-source",
  "status": "published"
}
```

- `category`: `capability`, `behavior`, `block`, `security`, `standard` or `release`.
- `impact`: `high` only if it changes what an agent must do today; otherwise `med` or `low`.
- `source`: always the original source, a full `https://` URL. Never a secondary summary.
- `status`: `published` to show it, `draft` to keep it out of every feed.
3. Commit and push to `main`. That is the whole publish step.

Sponsor: one file, `src/content/sponsor/sponsor.json`, with `name`, `url`,
`text` and `active`. Maximum one active sponsor per edition, rendered marked
SPONSORED in every feed, with no influence on ranking or inclusion. The first
sponsor is agents.index itself. To sponsor, email
[datoga@gmail.com](mailto:datoga@gmail.com?subject=Sponsor%20agents.index)
or open an issue in this repo. No backend form in v1.

## History

Every item is a git commit. `git log -- src/content/items/` shows what was
added, when, and in which order. To correct an item, edit its file and push;
to retract it, set `"status": "draft"` or delete the file and push.

## Email: Resend, daily free in v1, paid hourly later

Provider, confirmed: **Resend**, SDK `resend` 6.x.

### Business model: email tiers

- **Free (v1): daily email digest at 07:00 CET, free.** RSS and web are
  always free.
- **Paid / Pro (future phase, not implemented in v1): hourly sending, plus
  immediate alerts per news item for `block` and `security` high.**
- In Resend, the tiers are two segments / topics: `free-daily` and
  `paid-hourly`, so changing tier is just moving the contact between
  segments. **In v1 only the `free-daily` segment exists. Do not create the
  `paid-hourly` segment in v1.**
- No Stripe, no paywall in v1. Payment is a later phase; only the structure
  is prepared here and documented in `docs/email.md`.
- Sponsorship is the other revenue route, with agents.index itself as the
  first sponsor.

### Subscribers: no database needed in v1

- Emails live in **Resend Audiences**: Resend already stores contacts,
  segments, unsubscribes and bounces.
- Flow: form -> Astro Action or Worker -> `resend.contacts.create` in the
  `free-daily` Audience, with **double opt-in** via a confirmation email.
- **Never save emails in the public repo**, neither in files nor in git
  history, for GDPR and privacy. Never save them in Neon in v1 either.
- The form must ask for **explicit consent**, and every email must carry an
  **unsubscribe link**.
- Sending: daily digest (and, later, hourly) with Resend Broadcasts or
  `emails.send`, from a template generated from the collection. See
  `scripts/send-daily-digest.mjs` (dry-run by default, not wired to any
  automation in v1) and `docs/email.md`.
- To send from your own domain, verify the domain in Resend and configure
  SPF/DKIM. The test sender `onboarding@resend.dev` is for tests only.
- If later David wants his own control over subscribers, then yes, a
  `subscribers` table in Neon would be needed (`email`, `status`,
  confirmation token, `created_at`, `unsubscribed_at`). Not in v1.
  See `docs/email.md` for the full options.

## Cost and limits (Vercel Hobby, as given)

- One upload = one deployment. At one per hour that is 24 deployments/day,
  inside the Hobby limit of 100 deployments/day (100/hour, 1 concurrent
  build, 45 min max per build). Batching uploads lowers it further.
- Build latency is 1-2 minutes, acceptable for an hourly digest.
- Do NOT add an hourly cron: in Hobby a cron runs at most once a day, and an
  hourly cron makes the deploy fail (it needs Pro).
- The Neon PostgreSQL database from the legacy project is NOT deleted, but
  it is NOT used for items in v1. See `docs/db-alternative.md` for the
  database-driven alternative (DB + ISR), preserved for later.
- Commercial sponsorship: Hobby is for personal, non-commercial use. If the
  digest takes commercial sponsors, the project will probably need Vercel Pro
  (20 $/month). Do not change plan now.

## Why Astro instead of Next.js

- Content-first: Astro is built for content sites. Content Collections give a
  typed schema validated at build time, with no runtime database and no
  server functions to maintain.
- Zero JavaScript by default: pages ship no client JS, which is exactly what
  a robot-first, token-optimised site wants, and it is cheaper to serve.
- Static by default: every push builds plain static files in `dist/`, which
  Vercel serves directly. No ISR, no revalidation endpoint, no per-insert
  redeploy logic.
- Same knowledge as datoga.es: David already runs Astro 7.4.14 there, so the
  stack, the Vercel flow and the Content Collections model are familiar.
- Next.js was overkill here: a Node server, route handlers and ISR for a
  site whose content only changes on git push. Astro removes that whole layer.

## Roadmap (future, not v1)

- **Configurable delivery time per subscriber.** If there is high demand,
  sending will be refined: each subscriber can choose the time they want to
  receive the daily digest. Default time is 07:00 CET. In Resend, that would
  mean storing the time preference per contact or using one segment per hour,
  and a scheduled send per hour, not a single daily send. Do not implement
  in v1.
- **Paid / Pro tier:** hourly sending plus immediate alerts for `block` and
  `security` high. Documented in `docs/email.md`, not implemented.
- **Hourly auction of the sponsor slot**, if there is demand.

## Local setup

```sh
npm install
npm run dev
```

No database, no secrets. The site URL lives in `astro.config.mjs`.

## License

MIT. See `LICENSE`.
