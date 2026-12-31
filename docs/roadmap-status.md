# Roadmap status — Ruang

Status per 31 December 2026. This page separates what is implemented and verified in this
repository from work that requires external accounts, credentials, or production hosting.

Legend: **Selesai (repo)** = implemented and verified locally (tests, typecheck, lint,
build, and/or browser QA). **Tersambung (Supabase)** = applied on hosted Supabase project
`oofbincfdpairxhwcmjp`. **Eksternal** = requires external sandbox credentials or hosting.

## Phase by phase

| # | Phase | Status | Done in repo / Supabase | External gate / remaining |
|---|---|---|---|---|
| 1 | Product planning | Selesai (repo) | [`phase-1-architecture.md`](phase-1-architecture.md): requirements, architecture, ERD, RBAC matrix, workflows, release gates | Owner sign-off on commercial policies |
| 2 | Foundation | Selesai (repo) + **Tersambung (Supabase)** | `scrypt` auth, `HttpOnly` sessions, `/account` profile/password/session revocation, dynamic navbar auth state, RBAC + tenant isolation, SQLite auto-upgrade schema, 6 Supabase migrations (`0001`–`20261226034500` live + `20261231083500_event_cover_url.sql` ready), Auth/Storage/Realtime/Edge Function `event-summary`, CI with `npm audit --audit-level=high` | Push `20261231083500_event_cover_url.sql` to hosted Supabase; rotate DB password if not yet rotated |
| 3 | Core catalog | Selesai (repo) | Live home page discovery (`/`), `/events`, `/events/[slug]`, `/products`, event `cover_url` + Supabase Storage `event-media` uploader, multi-tier event create/edit/status, ticket tier add, merchandise CRUD with reserved-stock guard | Wire `DATA_BACKEND=supabase` runtime switch for full serverless catalog |
| 4 | Commerce | Selesai (repo) | Server-authoritative pricing using per-org `fee_bps`, **Model A zero-leakage buyer-paid accounting** (`sum(sale) === order.total`), coupon preview (`POST /api/coupons/validate`), coupon release on expire/cancel/fail, idempotent checkout, 10-minute holds with countdown, customer order cancellation | — |
| 5 | Payments | Selesai (repo) — sandbox **eksternal** | `manual`, `midtrans`, `xendit` adapters, `payments.redirect_url` persistence, concurrent `ensurePaymentIntent` dedupe, idempotent `settlePaid`, SHA-512/HMAC webhook verification with dedupe, late-payment reconciliation, demo route disabled in prod | Live sandbox Midtrans/Xendit credentials & public webhook callback tests |
| 6 | Tickets | Selesai (repo) | Hash-only QR storage, HMAC-derived tokens, wallet copy/print/**PNG pass download**, real-time camera QR scanner (`BarcodeDetector` + audio/haptic feedback + manual fallback), event-scoped check-in stats & history | — |
| 7 | Operations | Selesai (repo) | Organizer console (finance, orders, attendee search, event/ticket/product edit, org & event-scoped staff management, CSV export), Admin dashboard (KPIs, inline refund/manual confirm, org status/`fee_bps`, coupon CRUD, searchable/paginated orders & audit logs, manual maintenance), Resend outbox email sink (`src/lib/mailer.ts`), Upstash Redis rate limiter (`src/lib/rate-limit.ts`) | Supply `RESEND_API_KEY` + `MAIL_FROM`, `UPSTASH_REDIS_REST_*`, and automated organizer payouts |
| 8 | Quality | Selesai (repo) | Comprehensive Vitest suite (auth/RBAC, commerce, payments, tickets, refunds, security audit, production features, motion cap, account/sessions, async rate limit & mailer), Knowns UI motion hygiene audit, production CSP hardening (`'unsafe-eval'` removed in prod), browser QA across desktop & mobile | Automated Playwright E2E in CI & load tests |
| 9 | Production | Sebagian — **eksternal** | `.env.example`, Supabase Postgres RPC adapter (`src/lib/supabase/data-adapter.ts`), fail-closed security headers, cron endpoint, CI workflow | Deploy to Vercel/VPS, set production secrets, switch `DATA_BACKEND=supabase`, schedule `/api/cron/expire`, monitoring/alerts |

## Next steps for the owner

1. Review & push `supabase/migrations/20261231083500_event_cover_url.sql` to `oofbincfdpairxhwcmjp` when ready.
2. Rotate the Supabase database password in the dashboard if not already done.
3. Configure optional production environment variables documented in `.env.example`: `DATA_BACKEND`, `UPSTASH_REDIS_REST_*`, `RESEND_API_KEY`, `MAIL_FROM`, `ADMIN_ALERT_EMAIL`, `TICKET_SIGNING_SECRET`, `CRON_SECRET`, and Midtrans/Xendit sandbox keys.
4. Deploy to hosting (Vercel / VPS) and verify sandbox webhooks over HTTPS.
