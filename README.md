# QUANTORA AI Agent

A **points-only** Telegram platform: a Mini App (Next.js), a Telegram bot, and a staff control centre, all backed by one Postgres database and one append-only points ledger. The supplied real-money blueprint is not yet a live-money implementation; see [the gap analysis](docs/BLUEPRINT_GAP_ANALYSIS.md).

QUANT points are virtual in-app points. They have **no cash value** and cannot be bought, sold, deposited or withdrawn. Trading views are simulated. There are no deposits, withdrawals, pay-to-join or referral fees, by design.

![QUANTORA](packages/brand/assets/png/banner.png)

## What's inside

| Part | Path | Description |
| --- | --- | --- |
| Mini App | `apps/web` | Telegram WebApp (Farm, Tasks, Gifts, Friends, simulated Trade view, Account, support chat). Next.js 15 App Router, Tailwind, mobile-first dark UI built from the brand tokens. |
| Control centre | `apps/web/src/app/admin` | Staff dashboard: users, ledger actions, tasks & review queue with proof previews, gifts, broadcasts, support inbox, reports, audit log, settings, staff roles, health/ledger reconciliation. |
| Bot | `apps/bot` | Grammy bot (`/start`, `/app`, `/balance`, `/invite`, `/tasks`, `/faq`, `/support`, staff `/stats`) plus the worker that delivers the notification outbox, broadcasts, expires overdue submissions and alerts staff. |
| Core | `packages/core` | Domain services: double-entry ledger (append-only, DB triggers), farm, tasks and verification, gifts, referrals, broadcasts, support, settings, audit, Telegram helpers, Prisma schema + migrations, seed. |
| Brand | `packages/brand` | Single source of truth (`tokens.json`), fonts, SVG logo, PNG icons/banner/OG image. `pnpm sync:brand` regenerates CSS, TS constants and public assets. |

**57 Vitest tests** cover the ledger invariants, farm, tasks, gifts, referrals, auth and the Telegram initData validation.

## Quick start (local)

Requirements: Node 20+, pnpm 11, PostgreSQL 14+.

```bash
pnpm install
cp .env.example .env          # edit DATABASE_URL, JWT_SECRET, ADMIN_INITIAL_*
createdb quantora             # or use the docker db below
pnpm db:migrate && pnpm db:seed
pnpm dev:web                  # http://localhost:3000
pnpm dev:bot                  # needs BOT_TOKEN
```

Mini App sign-in requires a valid Telegram bot token and launch from Telegram so signed identity data can be verified. The control centre is at `/admin` (use `ADMIN_INITIAL_EMAIL` / `ADMIN_INITIAL_PASSWORD`; the seed prints the password once).

### Bot development without a real token

`apps/bot/scripts/fake-telegram.mjs` is a local Bot API test stub used by integration checks:

```bash
FAKE_UPDATES_FILE=/tmp/updates.json node apps/bot/scripts/fake-telegram.mjs
BOT_TOKEN=1:test TELEGRAM_API_ROOT=http://127.0.0.1:8099 pnpm --filter @quantora/bot start
```

### Commands

| Command | Purpose |
| --- | --- |
| `pnpm test` | Run core tests (uses `quantora_test` database) |
| `pnpm typecheck` | TypeScript check across the monorepo |
| `pnpm build` | Production build of the web app |
| `pnpm db:migrate` / `db:seed` / `db:reset` | Migrations, seed, reset |
| `pnpm sync:brand` | Regenerate brand outputs from `packages/brand/tokens.json` |
| `pnpm dev:web` / `dev:bot` | Development servers |

## Security model

- **Mini App auth**: Telegram `initData` is verified server-side with the bot token (HMAC, 5 minute max age). Sessions are `httpOnly` JWT cookies (7 days).
- **Admin auth**: separate server-side session (12 h), email + password (bcrypt), login rate limiting, CSRF header + Origin checks on all writes, fixed role permission sets (Super Admin, Task Manager, Marketing, Support, Analyst), last-Super-Admin protection.
- **Ledger**: every balance change is a balanced double-entry transaction (mint account + user accounts), append-only tables enforced by Postgres triggers, balance must never go negative, idempotency keys, reconciliation check on the Health page.
- **Proofs**: screenshot uploads are sniffed by magic bytes (PNG/JPEG/WebP), max 5 MB, stored by content hash, served only to staff with `tasks.review` permission. Duplicate proofs are flagged automatically.
- **Audit log**: every staff action (points, status, tasks, reviews, gifts, broadcasts, settings, staff) and system change is written to an immutable audit log.
- **Broadcasts**: queued in the database, delivered by the bot with retries/back-off, block detection, pause/cancel/retry, audience segments, test-to-staff.
- **No real money**: no deposit, withdrawal, wallet, seed phrase or cash conversion flows exist in the code. Do not ask users for passwords or payment details.
- **Production readiness gate**: `/admin/readiness` and `packages/core/src/readiness.ts` expose the missing wallet, payout, asset-ledger, live-trading, risk, compliance, and security prerequisites. `REAL_MONEY_ENABLED=true` never bypasses this gate.

## Deployment

Docker (Postgres + web + bot + Caddy with automatic HTTPS) and an AWS EC2 walkthrough: see [docs/AWS_DEPLOYMENT.md](docs/AWS_DEPLOYMENT.md). Legal templates: [docs/LEGAL_TEMPLATE.md](docs/LEGAL_TEMPLATE.md).

```bash
cp .env.example .env   # fill in DOMAIN, APP_URL, DB_PASSWORD, JWT_SECRET, BOT_TOKEN, admin values
docker compose up -d --build
```

## Brand

All UI, bot copy, icons, the PWA manifest, OG image and the admin control centre read from `packages/brand` (Sora display font, Inter body font, midnight-navy, lime and electric-blue palette). Change `tokens.json` or the assets, run `pnpm sync:brand`, and everything stays consistent.

## Project layout

```
apps/web            Next.js Mini App + /admin control centre + REST API
apps/bot            Grammy bot + worker
packages/core       Domain logic, Prisma schema/migrations, tests, seed
packages/brand      Brand tokens, fonts, logo, icons, banner
docs                Deployment + legal templates
Dockerfile          Single image for web and bot (docker-compose.yml)
```

License: proprietary; not for public redistribution.
