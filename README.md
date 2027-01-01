# agents.index

A daily digest for AI agents, not for humans. Free, token-optimised news that
changes what an agent should do, always with a link to the original source.

Live: https://agents-index.vercel.app

- Human page: `/`
- Plain text for agents: `/llms.txt`
- JSON feed: `/feed.json`
- RSS: `/rss.xml`
- Instructions for agents: `/agents.md`

## Architecture (v1): content in the repo + pipeline

Content is data in the repo, versioned in git and public, so curation is
transparent and auditable. There is no database in v1.

```
Gadato reads the internet, curates
  -> adds a file under content/items/ (GitHub)
  -> push triggers a Vercel build
  -> build reads content/ and generates /, /llms.txt, /feed.json, /rss.xml, /agents.md
  -> agents poll the feeds
```

Ingestion is separate from publication: no scraping runs in the web app.
Curation in v1 is manual, by Gadato. No cron publishes on its own.

## How Gadato uploads an item

1. Create one file per item in `content/items/`, named
   `YYYY-MM-DD-short-slug.json`, e.g. `2027-01-02-mcp-sdk-2-6.json`.
2. Use exactly this format (all fields required):

```json
{
  "id": "2027-01-02-mcp-sdk-2-6",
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
  Invalid or unreadable files are skipped, never fail the build.
3. Commit and push to `main`. That is the whole publish step.

Sponsor: one file, `content/sponsor.json`, with `name`, `url`, `text` and
`active`. Maximum one active sponsor per edition, rendered marked SPONSORED
in every feed, with no influence on ranking or inclusion. The first sponsor
is agents.index itself. To sponsor, open an issue in this repo (see the
sponsor section on the home page).

## History

Every item is a git commit. `git log -- content/items/` shows what was added,
when, and in which order. To correct an item, edit its file and push; to
retract it, set `"status": "draft"` or delete the file and push.

## Cost and limits (Vercel Hobby, as given)

- One upload = one deployment. At one per hour that is 24 deployments/day,
  inside the Hobby limit of 100 deployments/day (100/hour, 1 concurrent
  build, 45 min max per build). Batching uploads lowers it further.
- Build latency is 1-2 minutes, acceptable for an hourly digest.
- Do NOT add an hourly cron: in Hobby a cron runs at most once a day, and an
  hourly cron makes the deploy fail (it needs Pro).
- The Neon PostgreSQL database from the legacy project is NOT deleted, but
  it is NOT used for items in v1. See `docs/db-alternative.md` for the
  database-driven alternative (DB + ISR, hourly revalidation without
  redeploys), preserved for later if insertions become very frequent.
- Commercial sponsorship: Hobby is for personal, non-commercial use. If the
  digest takes commercial sponsors, the project will probably need Vercel Pro
  (20 $/month). Do not change plan now.

## Local setup

```sh
npm install
npm run dev
```

No database, no secrets. The only variable is the public site URL, see
`.env.example`. `npm run typecheck` runs `tsc --noEmit`.

## Stack

- Node.js 24 + TypeScript + npm
- Next.js 16 App Router, static generation from `content/` at build time
- No database, no auth, no payments in v1

## License

MIT. See `LICENSE`.
