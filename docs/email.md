# Email (Resend, confirmed)

Provider, confirmed: **Resend**, SDK `resend` 6.x (latest checked: 6.51.3).

The static site does not send email automatically in v1. This document
records the v1 model and the options for later, so the static build is never
blocked by email.

## v1 model: daily only, free

- **Daily email digest at 07:00 CET, free, only.** No hourly tier, no
  per-news alerts in v1.
- Subscribers live in Resend Audiences, in the **`free-daily` segment only**.
  Do not create a `paid-hourly` segment in v1.
- Double opt-in via a confirmation email. Explicit consent on the form.
  Every email carries an unsubscribe link.
- Sending: daily digest with Resend Broadcasts or `emails.send`, from a
  template generated from the collection. See
  `scripts/send-daily-digest.mjs` (dry-run by default, not wired to any
  automation in v1).
- To send from your own domain, verify the domain in Resend and configure
  SPF/DKIM. The test sender `onboarding@resend.dev` is for tests only.

## Future: paid tier (not implemented)

- **Paid / Pro:** hourly sending, plus immediate alerts per news item for
  `block` and `security` high.
- In Resend, that is a second segment, `paid-hourly`. Changing tier is just
  moving the contact between segments. No Stripe, no paywall in v1; payment
  is a later phase.

## Future roadmap: configurable delivery time

- If there is high demand, sending will be refined: each subscriber can
  configure the time they want to receive the daily digest. Default 07:00 CET.
- In Resend, that would mean storing the time preference per contact or
  using one segment per hour, and a scheduled send per hour, not a single
  daily send. Do not implement in v1.

## Verified modules (npm view, 2027-01-01)

- `resend` **6.51.3**, Node `>=20` (compatible with Node 26). Free tier, as
  given: 100 emails/day, 3,000/month. It is a plain SDK, not an Astro
  integration, so it does not declare an Astro peer range.
- `@astrojs/vercel` **12.0.3**, peer `astro: ^7.0.0` (compatible with Astro
  7.5.8). Needed only if the site stops being fully static and gains a
  server route.
- `astro-resend-router` **2.1.3**, peer `astro: ^6 || ^7.0.0` (compatible
  with Astro 7.5.8). Turns Resend into a mailing list with webhook and
  segments. More complex than v1 needs; discarded for v1, kept as a future
  option.

## Options to send the digest by email

1. **Post-build script (simplest, keeps the site static).** After `astro build`,
   Gadato runs a script that reads the published items (from
   `src/content/items/` or from the built `/feed.json`) and sends one email
   via the Resend SDK, using Resend Broadcasts / Audiences for the subscriber
   list. No adapter, no server route, no change to the site.
2. **Server route with the Vercel adapter.** Add `@astrojs/vercel`, set the
   subscription/send endpoint to `prerender = false`, and call Resend from
   that endpoint. This changes the output from fully static to hybrid; only
   do it when email becomes a real requirement.
3. **Separate Cloudflare Worker.** A Worker outside this repo calls Resend.
   Keeps this repo static, but adds a second deployment to maintain.

## Subscription form

Not built in v1. When it is built, it must be a separate endpoint (one of
the options above), not part of the static pages. Until then, subscription
is via RSS (`/rss.xml`) and JSON feed (`/feed.json`).

## Subscribers: no own database in v1

No database is needed to store subscriber emails in v1.

- **Recommended v1 route: Resend Audiences.** Resend already stores the
  contacts, segments, unsubscribes and bounces.
- Flow: form -> Astro Action or Worker -> `resend.contacts.create` in an
  Audience, with **double opt-in** via a confirmation email.
- **Never save emails in the public repo**, neither in files nor in git
  history, for GDPR and privacy. Never save them in Neon in v1 either.
- The form must ask for **explicit consent**, and every email must carry an
  **unsubscribe link**.

## If own control is wanted later

Only then would a `subscribers` table in Neon be needed, for example:

```sql
CREATE TABLE IF NOT EXISTS subscribers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  email TEXT NOT NULL UNIQUE,
  status TEXT NOT NULL DEFAULT 'pending'
    CHECK (status IN ('pending', 'confirmed', 'unsubscribed')),
  confirmation_token TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  unsubscribed_at TIMESTAMPTZ
);
```

Not in v1. Do not create this table now, and do not store emails anywhere
else in the meantime.

## What is NOT installed in v1

`resend`, `@astrojs/vercel` and `astro-resend-router` are not in
`package.json`. Installing any of them is a deliberate later decision, not a
prerequisite for the site.
