# Roadmap status — Ruang

Status per 25 December 2026. This page separates what is implemented and verified in this
repository from work that can only be completed with external accounts, credentials or
services. Nothing in the "external gate" column has been executed in a real hosted
environment from this workspace.

Legend: **Selesai (repo)** = implemented and verified locally (tests, typecheck, lint,
build, and/or production-mode HTTP smoke). **Eksternal** = requires accounts, secrets or
infrastructure the repository cannot provide.

## Phase by phase

| # | Phase | Status | Done in repo | External gate / remaining |
|---|---|---|---|---|
| 1 | Product planning | Selesai (repo) | [`phase-1-architecture.md`](phase-1-architecture.md): requirements, architecture, ERD, RBAC matrix, sitemap, API outline, workflows, release gates; updated implementation boundary | Owner sign-off is a human decision |
| 2 | Foundation | Sebagian — inti selesai (repo), hosting **eksternal** | Password hashing, cookie sessions, RBAC + tenant isolation, SQLite schema/seed, Postgres migrations `0002_platform_hardening.sql` (18 tabel RLS, 43 policy, 9 RPC atomik) + `0003_order_status_history.sql`, `.github/workflows/ci.yml` | Create Supabase Cloud project, apply migrations, prove RLS on live Supabase, run CI on GitHub, configure environments/secrets |
| 3 | Core catalog | Selesai (repo) | Organizations, events, ticket types, products, coupons in DB; atomic per-ticket-type and product stock reservations; organizer event creation; public catalog reads from DB | Wiring catalog to Supabase Postgres/RPC (blocked by Phase 2 external) |
| 4 | Commerce | Selesai (repo) | Server-authoritative pricing, percent/fixed coupons with caps, coupons redemption cap/expiry, idempotent checkout per customer, 10-minute holds, expiry sweep, customer cancellation, free-order instant settlement, status history, audit log | — (RPC Postgres `0002` tervalidasi di Postgres lokal, belum di Supabase) |
| 5 | Payments | Selesai (repo) — verifikasi sandbox **eksternal** | Provider interface + `manual`, `midtrans` (Snap create), `xendit` (Invoice create); `settlePaid` with exact integer amount/currency check, idempotent already-paid, late-payment reconciliation; Midtrans SHA-512 and Xendit callback-token/HMAC webhook verification with `webhook_events` deduplication; admin manual-transfer confirmation; demo pay route disabled in production | Provider sandbox/live credentials, real webhook callbacks over the public internet, live capture/refund checks |
| 6 | Tickets | Sebagian — inti selesai (repo), E2E browser **belum** | Hash-only ticket storage, HMAC-derived QR tokens (owner-only re-derivation), wallet, attendee listing without tokens, event-scoped staff check-in with atomic one-time scan, statuses `VALID/ALREADY_CHECKED_IN/WRONG_EVENT/REFUNDED/INVALID` | Automated browser E2E for the scanner UI and camera scanning |
| 7 | Operations | Sebagian — inti selesai (repo), operasi **eksternal** | Customer wallet, checkout, organizer dashboard (events, team permissions, orders, finance, CSV exports), super-admin dashboard (orders, payments, refund queues, audit log, CSV), ledger-derived finance & settlement lines, outbox dispatcher | Real payout execution, email/SMS delivery, production monitoring review |
| 8 | Quality | Sebagian — otomasi selesai (repo), non-fungsional **belum** | 80 automated tests in 8 files (auth/RBAC, commerce/inventory, payments/webhooks, tickets/check-in, refunds/ledger/settlement, core, events, demo guard); CI workflow; production-mode HTTP smoke (63 checks) executed manually | Load/performance tests, accessibility audit, browser E2E suite, rollback rehearsal |
| 9 | Production | **Eksternal — belum dapat diselesaikan dari repo** | `.env.example`, bootstrap admin env, fail-closed demo routes, cron protection, CI workflow are prepared | Supabase Cloud project, Vercel deployment, DNS, secrets, provider live-mode checks, monitoring/alerts, backup + restore drill |

## What was verified locally

Run on Node 26.13.1 (Windows):

- `npm test` — 8 files, 80 tests passed.
- `npm run typecheck` — clean.
- `npm run lint` — clean.
- `npm run build` — production build succeeded.
- Production-mode `next start` HTTP smoke (bootstrap admin from env, no demo users,
  63 checks): demo login rejected; sign-up organizer; event creation; checkout totals and
  idempotent retry; demo pay route 503; RBAC denials; manual payment confirmed by admin;
  wallet tokens; event-scoped check-in (`VALID`, `ALREADY_CHECKED_IN`, `INVALID`, 403 for
  unassigned staff); CSV exports and tenant isolation; refund request → approve → execute
  with ledger reversal; invalid webhook signatures rejected; cron auth; sign-out; page
  rendering.

## Known gaps / honest caveats

- **Runtime database is SQLite, not Supabase.** The app has no Supabase client wired in.
  SQLite with `node:sqlite` is durable on a single machine only; it is not suitable for
  serverless/multi-instance deployment (e.g. Vercel) because of the local file. A Postgres
  data layer would be required for that, which depends on the blocked Supabase project.
- **Postgres migrations are verified only on a local PostgreSQL 16 with a Supabase-style
  stub, not on Supabase Cloud.** `supabase/migrations/0001_init.sql` is the initial draft;
  `0002_platform_hardening.sql` (18 tables with RLS, 43 policies, 9 atomic RPCs, triggers,
  indexes) was applied on local PostgreSQL 16 with `anon`/`authenticated`/`service_role`/
  `auth.uid()` stubs, re-applied idempotently, upgraded from populated `0001` legacy tables,
  and checked with 211 behavioral assertions (RLS isolation, reservations, payment
  confirmation, expiry, check-in, refunds, ledger allocation, append-only guards). It has
  not been run against a live Supabase project and the app runtime still does not call it.
  `0003_order_status_history.sql` was authored but not included in that local run. Treat the
  Supabase path as unverified in production until applied and tested on a staging project.
- **Midtrans/Xendit adapters are unverified against sandboxes.** Request/response shapes
  follow the public API docs; signatures and webhook parsing are covered by unit tests
  with locally computed signatures. In particular, provider-side refund APIs are not
  implemented: admins refund in the provider dashboard and record it with
  `mark_succeeded` + provider reference.
- **No real email is sent.** Outbox rows are stored and marked sent by the built-in
  dispatcher, which is a placeholder sink.
- **Settlement payout is manual.** Finance/settlement pages are ledger-derived reports;
  the app does not transfer money to organizers.
- **Demo accounts** are automatically seeded outside production and are not present in
  production unless `RUANG_SEED_DEMO=1` is set explicitly (do not use that for real data).

## Next steps for the owner

1. Create the Supabase project, apply migrations `0001` → `0002` → `0003`, and verify RLS
   with cross-tenant tests on staging.
2. Decide the production runtime database: implement a Postgres/Supabase adapter behind the
   service layer before deploying to a serverless host, or deploy the SQLite version to a
   single long-lived server with a persistent disk.
3. Register Midtrans/Xendit sandbox accounts, set `PAYMENT_PROVIDER`, server keys, webhook
   URLs and tokens, then run sandbox payment + webhook + refund checks.
4. Deploy (e.g. Vercel or a VPS), set secrets from `.env.example` (especially
   `TICKET_SIGNING_SECRET`, `CRON_SECRET`, bootstrap admin), schedule `/api/cron/expire`,
   add monitoring/alerting and rehearse backup/restore.
