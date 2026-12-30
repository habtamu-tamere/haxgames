# LuckyDraw Telegram Mini App

Lottery, bingo, and Keno Mini App with a strict TypeScript Express API, grammY bot, MongoDB Atlas, Redis-coordinated round worker, and hosted Chapa deposits.

> **Launch notice:** this code is not a legal or regulatory approval to operate a real-money lottery. Do not enable live play or accept money until local lottery/gambling, consumer protection, privacy, age-verification, tax, AML/KYC, payment provider, and Telegram requirements have been independently reviewed and approved. Admin withdrawal payouts are intentionally manual.

## Features in this repository

- Telegram user onboarding backed by signed, timestamp-checked Mini App `initData`; there is no browser or Telegram-ID-only authentication fallback.
- Manual deposit conversation: choose Telebirr or CBE and an amount of at least 50 ETB, transfer to the configured account, then paste the confirmation SMS/receipt text and optional HTTPS receipt link within ten minutes. A late submission is rejected and the request expires.
- Deposits remain pending until an admin checks the actual incoming transfer and approves; approval and the wallet ledger credit happen atomically and only once. Receipt text is not automatically verified as proof of payment.
- MongoDB users, wallets, append-only ledger, payments, withdrawals, rounds, tickets, Bingo cards, draws, and payouts.
- Santim amounts persisted as BSON `Long`; the API and UI serialize them as decimal strings.
- Each draw publishes a SHA-256 commitment before the round and reveals its seed afterward; the draw is a deterministic HMAC-SHA-256 Fisher–Yates shuffle with rejection sampling, and results can be independently reproduced from the revealed seed.
- The full recorded entry pool is shared across winning entries; if a round has no winning entries, entry stakes are returned through auditable refund records.
- Manual Telebirr/CBE deposits from 50 ETB: the app displays the destination account, accepts receipt SMS/text and an optional HTTPS link within ten minutes, and credits funds only after an admin verifies the transfer.
- Withdrawal requests reserve wallet funds immediately, with admin review; rejection returns funds using an auditable compensating ledger entry.
- Lottery selections (5 of 35), Keno selections (1–10 of 80), generated Bingo cards, scheduled rounds, committed/revealed random seeds, published draw results, winner sharing, and wallet payouts.
- Per-user daily entry spending limit; users can lower but cannot raise their limit in the app.
- Responsive game, wallet, transaction-history, and admin views.
- MongoDB repository layer, indexes, versioned bootstrap migration, `/healthz`, Render Blueprint, Docker, Compose replica-set development database, and Caddy VPS option.

## Local development

Requirements: Node.js 22, npm, Docker Desktop for MongoDB/Redis, and (to test Telegram flows) a Telegram bot and Mini App configured through BotFather.

```powershell
Copy-Item .env.example .env
docker compose up -d mongo redis
npm ci
npm run dev
npm run dev:web
```

Run each `npm run` command in a separate terminal. The Express API runs on `http://localhost:3001`; Vite serves the Mini App at `http://localhost:3000`. To use Telegram webhooks/payment callbacks locally, expose HTTPS through a trusted tunnel and set the matching webhook, Mini App, and return URLs. `TELEGRAM_BOT_TOKEN` is required for authenticated API use; without a valid Telegram Web App launch context the UI deliberately shows an authentication notice.

The local MongoDB Compose service initializes a single-node replica set because MongoDB transactions require a replica set or sharded cluster. Run the versioned migration explicitly when needed:

```powershell
npm run build
npm run migrate
```

## Scripts

| Script | Purpose |
| --- | --- |
| `npm run dev` | Watch/restart the Express API |
| `npm run dev:web` | Vite development server |
| `npm run typecheck` | Strict TypeScript checks for API, tests, and frontend |
| `npm test` | Vitest unit and HTTP access-control tests |
| `npm run build` | Production frontend and backend builds |
| `npm start` | Production Express service |
| `npm run worker` | Scheduled round processing worker |

## Environment variables

All variables are listed in [.env.example](./.env.example). Required for a deployed usable service:

| Variable | Required | Notes |
| --- | --- | --- |
| `NODE_ENV`, `NODE_VERSION`, `PORT` | Yes | `PORT` defaults to 3001 locally; Render provides the runtime port. |
| `MONGODB_URI`, `MONGODB_DB_NAME` | Yes | MongoDB Atlas connection and database. Use a transaction-capable replica set/sharded cluster. |
| `REDIS_URL` | Yes for worker | Redis-compatible Upstash URL; worker uses a short distributed scheduler lock. |
| `TELEGRAM_BOT_TOKEN` | Yes for Telegram | BotFather token; secret. |
| `TELEGRAM_WEBHOOK_URL`, `TELEGRAM_WEBHOOK_SECRET` | Webhook mode | Public HTTPS Telegram webhook URL and secret token; webhook secret must be set if webhook URL is configured. |
| `TELEGRAM_MINI_APP_URL` | Yes for bot launch | Public HTTPS Mini App URL configured in BotFather. |
| `TELEGRAM_INIT_DATA_MAX_AGE_SECONDS` | Recommended | Maximum accepted Telegram init-data age. |
| `TELEBIRR_DEPOSIT_NUMBER`, `CBE_DEPOSIT_ACCOUNT` | Manual deposits | Transfer destination details displayed to users; verify account ownership before launch. |
| `CHAPA_SECRET_KEY` | Optional legacy checkout | Chapa merchant secret; current deposit UI uses manual receipts. |
| `CHAPA_WEBHOOK_SECRET` | Webhook mode | Secret hash configured in the Chapa dashboard; use a high-entropy value. |
| `CHAPA_WEBHOOK_URL`, `CHAPA_RETURN_URL` | Provider setup | Public webhook and customer return URLs; register the webhook in Chapa's dashboard. |
| `APP_BASE_URL` | Yes | Public API origin used for Chapa callback URL. |
| `ADMIN_TELEGRAM_IDS` | Admin operations | Comma-separated Telegram numeric IDs; restrict to trusted, reviewed operators. |
| `RESPONSIBLE_GAMING_DEFAULT_DAILY_LIMIT_SANTIM` | Yes | Positive default daily entry-spend cap in santim. |

## MongoDB Atlas prerequisites

1. Create an Atlas project and a replica-set cluster that supports multi-document transactions (Atlas replica sets meet this requirement; do not use a standalone `mongod` for wallet/game writes).
2. Create a least-privilege database user and allow network access only from deployment egress addresses where feasible. Render outbound IP ranges may change by region/plan; use Atlas private networking where available or carefully scope IP access.
3. Set `MONGODB_URI` and `MONGODB_DB_NAME`; never check credentials into source control.
4. Build/start performs idempotent index initialization. Apply numbered migrations with `node dist/server/db/migrate.js` before production use and back up data before future migrations.
5. Use Atlas backups/monitoring appropriate for financial records. The application ledger is append-only by service convention and payout/deposit changes are auditable; database operators still require least privilege and audit logging.

## Render deployment

Deployment is **not** performed by this repository or assistant. The root [`render.yaml`](./render.yaml) defines one Node web service and a background worker, both with automatic deploys turned off.

1. Push this repository to a private Git provider repository and create a MongoDB Atlas cluster and Upstash Redis database.
2. In Render, select **New → Blueprint**, connect the repository, review the `lottery-mini-app` web service and `lottery-round-worker`, and explicitly choose whether to apply the Blueprint. The service names and URLs in `render.yaml` assume the default `lottery-mini-app.onrender.com` host; change the URLs before applying if using a different service name or custom domain.
3. Populate every `sync: false` field in the Render dashboard for both services: Atlas URI, Upstash URL, bot token, webhook secrets, optional Chapa key, and admin IDs. Set webhook and return URLs to the final HTTPS domain and configure the matching URLs/secrets in Telegram and any enabled provider dashboards.
4. Deploy a separate staging Blueprint/service pair with staging-prefixed names and separate Atlas database/cluster, Upstash database, bot, Chapa test credentials, webhook secrets, and admin IDs. Verify deposits, callbacks, worker scheduling, backups, and restore procedures before production.
5. For production, use separately controlled production credentials and a reviewed operational/legal release. Enable deploys deliberately in Render after the release process is approved. Verify `https://<host>/healthz`, API logs, scheduler logs, webhook delivery, and a provider test deposit.

The service binds to `0.0.0.0` and uses Render's `PORT`. Render pricing was checked against its official pricing page on 2026-12-28: the listed small standard service is **$7/month per 0.5 CPU / 512 MB service**, so the web service plus worker is approximately **$14/month**, before workspace plan, taxes, bandwidth/overages, domains, or add-ons. Render lists Hobby workspace at $0/month and Pro at $25/month. Re-check current prices and plan availability before provisioning. Free services have operational limits and are not suitable for a continuously running scheduler or dependable real-money operations. MongoDB Atlas, Upstash, payment processing, tax/compliance, and Telegram costs/limits are separate and vary by vendor and usage. See [Render pricing](https://render.com/pricing), [Blueprint spec](https://render.com/docs/blueprint-spec), [web services](https://render.com/docs/web-services), and [background workers](https://render.com/docs/background-workers).

## Docker / VPS fallback

Set public `APP_DOMAIN` and all credentials in `.env`, then:

```powershell
docker compose up --build
```

The Compose file runs the API, a scheduled worker, Redis, and a transaction-capable local MongoDB replica set. To terminate TLS on a public VPS with Caddy:

```powershell
docker compose --profile vps up --build -d
```

Use a real DNS hostname for `APP_DOMAIN`, allow ports 80/443, and configure Telegram/Chapa HTTPS callbacks. Do not expose MongoDB or Redis ports publicly. Local Compose databases are for development, not production financial persistence.
Set `NODE_ENV=production` in `.env` on the VPS; the example defaults to development for local testing.

## External integrations and blockers

- **Telegram:** BotFather bot token, Mini App URL/permissions and webhook setup required. Telegram `initData` is validated server-side using the bot token. Local browser sessions cannot authenticate as a Telegram user.
- **MongoDB Atlas:** cluster, DB user, network access and backup policy required.
- **Upstash:** Redis database/URL required to run the worker; worker coordination is not a durable job queue. Monitor and alert on missed rounds.
- **Telebirr / CBE manual deposits:** configure and independently verify the destination accounts. Users submit receipt SMS/text and optionally an HTTPS link within ten minutes. An authorized admin must compare evidence with the actual account transaction before approving; receipt text/links alone are not proof, and the app cannot automatically read either account or credit deposits. This is manual review, not a payment-provider integration.
- **Chapa:** the prior hosted-checkout integration remains in the backend but is not used by the current deposit UI. Enable only with approved merchant credentials, ETB account, webhook configuration, and test/live verification. **Withdrawals are not automated**; admin approval and an out-of-band payout process remain required.
- **Telebirr H5:** direct provider API integration is deferred. Manual Telebirr transfers do not claim automated verification; H5 merchant credentials, signing rules, and callback verification are prerequisites for automation.
- **Regulatory/operational:** gaming and payout legality, age/location checks, KYC/AML, tax reporting, dispute/chargeback handling, fraud/rate limiting, data retention/privacy and independent RNG/payment security review are launch blockers. Seed commitments provide verifiable post-draw evidence, but do not replace an independent randomness/compliance audit. Do not accept live stakes until approval.

## Verification coverage

The current automated tests check Telegram init-data signatures/expiry, deterministic draw ranges, Bingo card validity, the 50 ETB minimum, manual deposit request/receipt UI flow, and unauthenticated API access. MongoDB transaction behavior, live transfer verification, Telegram/Chapa callbacks, the Render deployment, and real-money payout operations require external services/credentials and are not claimed as locally verified.
