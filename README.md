# Social Engine

A free, self-hostable social media scheduler. Write a post once, pick your channels, and publish it now or schedule it for later.

**Features**

- Email and password accounts, with sessions in signed httpOnly cookies
- Channels: **Bluesky**, **Mastodon** and **Telegram** connect without registering a developer app. **LinkedIn** and **X** use OAuth with your own free developer app.
- Composer with per-platform character counters, a live preview, drafts, scheduling and publish-now
- Month calendar of scheduled and published posts
- Post list with status tabs, per-channel results and links to the live posts, plus retry, unschedule, duplicate and delete
- Dashboard with counts, upcoming posts and recently published posts
- Platform tokens encrypted at rest (AES-256-GCM)
- A scheduler that never double-posts: due posts are claimed with `FOR UPDATE SKIP LOCKED`, and posts stuck in "publishing" are re-queued after 15 minutes

**Stack:** Next.js 16 (App Router, Cache Components), TypeScript, Tailwind CSS 4, Drizzle ORM, Postgres.

## Running it for $0

| Piece | Free option |
| --- | --- |
| App hosting | Vercel Hobby, or any Node host or VPS (`npm run build && npm start`) |
| Database | Neon or Supabase free tier, or local Postgres |
| Scheduler | [cron-job.org](https://cron-job.org) (free, every minute), the included GitHub Actions workflow, or `npm run worker` on your own server |
| Platform APIs | Bluesky, Mastodon, Telegram and LinkedIn member posting are free. Check X's current API pricing before you rely on it. |

## Setup

```bash
npm install
cp .env.example .env   # then fill in DATABASE_URL, APP_SECRET, APP_URL, CRON_SECRET
npm run db:migrate     # creates the tables
npm run dev            # http://localhost:3000
```

Generate secrets with `openssl rand -base64 48`. `APP_SECRET` and `CRON_SECRET` must each be at least 32 characters; the cron endpoint refuses to run with a shorter secret. Don't change `APP_SECRET` once channels are connected, because their stored tokens are encrypted with it.

If you self-host behind nginx, Caddy or Cloudflare, set `TRUST_PROXY_HEADERS=true` so rate limits can use the real client IP (Vercel is detected automatically). Only do this when the proxy overwrites `X-Forwarded-For`; otherwise anyone could fake their IP.

### Scheduled publishing

Something has to call `POST /api/cron/publish` with `Authorization: Bearer $CRON_SECRET` every few minutes. Pick one:

1. **cron-job.org** (recommended, free): create a job for `https://YOUR_APP/api/cron/publish`, method POST, add the header `Authorization: Bearer YOUR_CRON_SECRET`, and run it every 1–5 minutes.
2. **GitHub Actions**: `.github/workflows/publish-scheduled.yml` is included. Add the repository secrets `APP_URL` and `CRON_SECRET`. It runs every 30 minutes, which keeps private repos inside the free 2,000 minutes a month. Public repos can run it more often.
3. **Self-hosted**: run `npm run worker` next to the app. It checks for due posts every minute.

"Publish now" doesn't need the scheduler.

### Connecting platforms

- **Bluesky**: in Settings → Privacy and security → App passwords, create an app password, then enter your handle and that password.
- **Mastodon**: in Preferences → Development → New application, select the scopes `write:statuses` and `read:accounts`, then paste the access token and your instance domain.
- **Telegram**: create a bot with @BotFather, make it an admin of your channel, then enter the bot token and `@channelname`.
- **LinkedIn**: create an app at linkedin.com/developers and add the products *Sign In with LinkedIn using OpenID Connect* and *Share on LinkedIn*. Set the redirect URI to `APP_URL/api/oauth/linkedin/callback`, then set `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`. Tokens last 60 days, so reconnect when one expires.
- **X**: create a project and app at developer.x.com with OAuth 2.0 enabled and the type set to "Web App". Set the callback to `APP_URL/api/oauth/x/callback`, then set `X_CLIENT_ID` and `X_CLIENT_SECRET`.

## Project layout

```
src/
  app/(auth)/         login, signup
  app/(app)/          dashboard, compose, calendar, posts, channels
  app/actions/        server actions (auth, posts, channels)
  app/api/cron/       scheduler endpoint
  app/api/oauth/      LinkedIn and X OAuth start/callback
  db/schema.ts        users, channels, posts, post_targets
  lib/providers/      one module per platform
  lib/publisher.ts    publishing engine (claim, publish, retry, token refresh)
  proxy.ts            redirects signed-out users to /login
scripts/worker.ts     self-hosted scheduler loop
```

To add a platform, add it to `platformEnum` in `src/db/schema.ts`, add an entry to `src/lib/platforms.ts`, write a provider that implements `publish()` (and `refresh()` if its tokens expire), and register it in `src/lib/providers/index.ts`.

## Not built yet

- Image and video attachments (posts are text and links only)
- Post analytics (likes and views per platform)
- Instagram, Facebook Pages, Threads and YouTube (they need Meta and Google app review)
- Teams and workspaces, approval flows
