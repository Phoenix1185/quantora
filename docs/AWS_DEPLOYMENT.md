# Deploying QUANTORA on AWS

The app is a stateless Next.js server plus a Postgres database, a bot worker and a TLS reverse proxy. The simplest, cheapest, production-ready setup is **one EC2 instance running Docker Compose** (Caddy terminates HTTPS, Postgres persists on an EBS volume). An outline for a managed variant (ECS/RDS) follows.

> **You provide the credentials.** Nothing in this repository contains AWS keys, the bot token or production secrets. The deployment below waits for your AWS keys and a server/domain decision.

## 1. What you need

| Item | Notes |
| --- | --- |
| AWS account + IAM user with permission for EC2, VPC, Route 53 (optional), ECR (optional) | Use a dedicated deploy user, not root. |
| EC2 instance | `t3.small` (2 vCPU, 2 GB) is enough for early traffic. Ubuntu 24.04 LTS, 20 GB gp3. |
| Security group | Inbound 80/443 from anywhere, 22 from your IP only. **No** inbound Postgres port. |
| Domain | e.g. `app.yourdomain.com` pointing at the instance's Elastic IP (A record). |
| Telegram bot token | From @BotFather for `@aiquantora_bot`. Keep it only in `.env` on the server. |
| Secrets | `DB_PASSWORD`, `JWT_SECRET` (32+ chars), `ADMIN_INITIAL_PASSWORD` (10+ chars, letters + numbers), `ADMIN_TELEGRAM_IDS`. |

## 2. Provision the server

1. Create an **Elastic IP** and attach it to the instance so DNS never breaks.
2. Install Docker and the Compose plugin:
   ```bash
   curl -fsSL https://get.docker.com | sudo sh
   sudo usermod -aG docker $USER && newgrp docker
   ```
3. Optional but recommended: `ufw allow 22/tcp; ufw allow 80/tcp; ufw allow 443/tcp; ufw enable`, unattended upgrades, and SSH key-only login.

## 3. Deploy the code

```bash
git clone https://github.com/Phoenix1185/quantora.git
cd quantora
cp .env.example .env
nano .env     # DOMAIN, APP_URL=https://DOMAIN, DB_PASSWORD, JWT_SECRET, BOT_TOKEN,
              # ADMIN_INITIAL_EMAIL/PASSWORD, ADMIN_TELEGRAM_IDS, DEMO_MODE=false, COOKIE_SECURE=true
docker compose up -d --build
docker compose logs -f web    # wait for "Ready", note the one-time seed admin password
```

On first start the web container runs `prisma migrate deploy` and the idempotent seed (initial admin + sample tasks). Re-deploys are safe: migrations and the seed are idempotent.

**Change the initial admin password immediately** (Control centre → Staff & roles → Edit).

Caddy obtains a Let's Encrypt certificate automatically once DNS points at the Elastic IP and ports 80/443 are reachable.

## 4. Point Telegram at the deployment

1. In @BotFather: `/setmenubutton` → set the Mini App URL to `https://DOMAIN` (and optionally `/setdomain` to the same host).
2. Put `BOT_TOKEN` in `.env` and `docker compose up -d bot`.
3. Message the bot: `/start`. It sends the branded welcome with an "Open QUANTORA" button.
4. Open the control centre at `https://DOMAIN/admin` and check **System health**: database online, ledger balanced, outbox draining.

The bot runs in **long-polling** mode by default (no inbound port). Webhook mode is optional: set `WEBHOOK_URL=https://DOMAIN/tg/webhook` and `WEBHOOK_SECRET` (16+ chars), publish port 8081 on the bot service and uncomment the Caddy block. Long polling is simpler and fine for this scale.

## 5. Operations

| Task | Command |
| --- | --- |
| Logs | `docker compose logs -f web bot` |
| Restart | `docker compose restart web bot` |
| Update | `git pull && docker compose up -d --build` |
| Database backup | `docker compose exec db pg_dump -U quantora quantora | gzip > backup-$(date +%F).sql.gz` |
| Restore | `gunzip -c backup.sql.gz | docker compose exec -T db psql -U quantora quantora` |
| Ledger check | Control centre → System health (mint balance must equal the sum of member balances) |

Take a nightly `pg_dump` to S3 (e.g. a cron job with an IAM role limited to that bucket). Uploaded proof images live in the `web_uploads` volume; include it in backups.

Monitoring: the web app exposes `/api/health`. Watch the outbox numbers on the Health page; a growing outbox means the bot is down or the token is wrong.

## 6. Scaling / managed variant (outline)

- **ECS Fargate**: two services from the same image (`web`, `bot`), an ALB in front of `web` (health check `/api/health`), RDS Postgres (private subnets), secrets in AWS Secrets Manager, proof uploads on EFS or move to S3 (requires a small adapter in `apps/web/src/lib/upload.ts`).
- Run migrations as a one-off ECS task (`pnpm --filter @quantora/core db:migrate`) before deploying `web`/`bot`.
- Run **exactly one bot task** (long polling). The broadcast/outbox workers use row locks, so multiple tasks are safe, but one is simpler.
- The app is stateless apart from Postgres and the uploads directory; sessions are signed cookies, no sticky sessions needed.

## 7. Hardening checklist before launch

- [ ] `DEMO_MODE=false`, `COOKIE_SECURE=true`, strong `JWT_SECRET`, unique `DB_PASSWORD`.
- [ ] `BOT_TOKEN` only in `.env` on the server; rotate it in @BotFather if it was ever shared or committed.
- [ ] Replace sample tasks (`example.com` links) with your real tasks, channels and rewards.
- [ ] Disable the sample promo code `QUANTORA50` (Gifts) if it exists.
- [ ] Review Settings: farm rate, daily caps, referral levels, submission limits, maintenance message.
- [ ] Publish Terms, Privacy and a points policy (see `LEGAL_TEMPLATE.md`) and link them from the app.
- [ ] Backups + monitoring in place.
- [ ] Re-confirm: no deposits, withdrawals, cash conversion or pay-to-join anywhere in your marketing.
