# Ruang — Event Ticketing & Commerce Platform

Ruang (formerly the TiketKu Pro concept) is an Indonesian event discovery, ticketing, and
merchandise platform built with Next.js. It covers the full local workflow: organizers
publish events and manage teams, customers check out with server-authoritative pricing,
payments settle through a single verified path, hash-only QR tickets land in a private
wallet, staff check attendees in per event, and admins review refunds, ledger reports and
audit logs.

> **Status — read this first.** All nine roadmap phases are implemented in the repository
> as far as the codebase allows, and verified locally with automated tests, typecheck,
> lint, build and a production-mode HTTP smoke run. **Production hosting and provider
> sandbox verification are not done**: the runtime database is local SQLite rather than
> Supabase/Postgres (migration `0002` divalidasi di PostgreSQL 16 lokal dengan stub Supabase, belum di Supabase Cloud),
> and the Midtrans/Xendit adapters have not been exercised with real sandbox credentials.
> See [docs/roadmap-status.md](docs/roadmap-status.md) for the precise boundary and
> remaining external gates.

## Features

- **Discovery**: event listing with search/category/city filters, event detail pages,
  merchandise catalog, browser-local cart.
- **Accounts & RBAC**: email/password auth with scrypt hashes, httpOnly session cookies,
  organizations, owner/staff memberships with explicit permissions, event-scoped check-in
  staff, platform admin role, CSRF origin checks.
- **Catalog & inventory**: organizations, events, ticket types, products, coupons stored in
  SQLite; atomic per-ticket-type and product reservations; 10-minute payment holds with
  automatic expiry and customer cancellation; free-ticket instant issuance.
- **Checkout**: server-side price and coupon recomputation, percent/fixed coupons with caps,
  redemption limits and expiry, per-customer idempotency keys, order status history, audit
  logs.
- **Payments**: one `settlePaid` path that verifies exact integer rupiah amount and currency,
  is idempotent, converts holds to sold stock, issues tickets, writes double-entry-style
  ledger rows per organization, and queues outbox events. Late payments for expired orders
  are recorded for reconciliation instead of resurrecting the order.
  - `manual` provider: virtual-account instructions, confirmed by a platform admin.
  - `midtrans` adapter (Snap create) + SHA-512 signed webhook handler with deduplication.
  - `xendit` adapter (Invoice create) + callback-token / HMAC webhook handler with deduplication.
  - Demo "confirm payment" shortcut works only outside production; it returns 503 in production.
- **Tickets**: one QR ticket per ticket unit; token = `<ticketId>.<HMAC>` derived server-side
  from `TICKET_SIGNING_SECRET`; only the SHA-256 hash is stored. Wallet shows raw tokens only
  to the owner. Attendee exports never include tokens.
- **Check-in**: event-scoped staff scan API with atomic one-time check-in and explicit
  results `VALID`, `ALREADY_CHECKED_IN`, `WRONG_EVENT`, `REFUNDED`, `INVALID`; 403 for staff
  not assigned to the event.
- **Refunds**: full-order refunds only; customer request → admin approve/reject/execute.
  Manual refunds execute in-app with exact ledger reversal; Midtrans/Xendit refunds are
  completed in the provider dashboard and recorded with a provider reference (the app
  refuses to fake automatic provider refunds).
- **Dashboards & exports**: organizer dashboard (finance summary, events with stock bars,
  orders, team management, create event), super-admin dashboard (platform finance, refund
  queue, orders, payments, audit log, RBAC matrix), CSV exports for orders, attendees,
  settlement, refunds, and platform summary with spreadsheet-injection protection.
- **Operations**: `POST /api/cron/expire` (Bearer `CRON_SECRET`) expires stale orders and
  dispatches the outbox; `/api/health`; `.github/workflows/ci.yml`.

## Tech stack

- Next.js 16 (App Router, Turbopack), React 19, TypeScript 5, Tailwind CSS 4, Lucide icons
- Zod for request validation, Vitest for tests, ESLint (`eslint-config-next`)
- SQLite through Node's built-in `node:sqlite` (no native dependency)
- Production target assets: `supabase/migrations/0001_init.sql`, `0002_platform_hardening.sql`,
  `0003_order_status_history.sql` (PostgreSQL schema, RLS policies, atomic RPCs)

## Requirements

- Node.js **22.13 or newer** is required for `node:sqlite` without flags; development and
  verification were done on Node **26.13.1**.
- npm.

## Run locally

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. On first run the app creates `data/ruang.db` and seeds the
demo catalog and demo accounts (demo seeding is disabled when `NODE_ENV=production`).

### Demo accounts (local development only)

| Role | Email | Password |
|---|---|---|
| Platform admin | `admin@ruang.local` | `Admin#2026` |
| Organizer owner (AktifKoding Events) | `owner@ruang.local` | `Owner#2026` |
| Organizer owner (RunID) | `owner2@ruang.local` | `Owner#2026` |
| Staff (AktifKoding, with check-in) | `staff@ruang.local` | `Staff#2026` |
| Customer | `customer@ruang.local` | `Customer#2026` |

Demo coupons: `HEMAT10` (10% off, max Rp100.000), `WELCOME50` (Rp50.000 off, 500 redemptions max).

### Try the flow locally

1. Sign in as `customer@ruang.local`, pick a ticket on `/events`, add it to the cart and go
   to `/checkout`.
2. Submit the order. With the default `manual` provider the order is `awaiting_payment`
   with instructions to transfer manually.
3. Locally (not in production) click **Konfirmasi Bayar Demo** on the checkout result, or
   sign in as `admin@ruang.local` and confirm the transfer under **Admin → Order Terbaru**
   ("Dana masuk, terbitkan tiket").
4. Open `/tickets` as the customer to see the QR tickets.
5. As `staff@ruang.local` (or an admin/owner), open `/checkin`, select the event, paste a
   token and validate. A second scan returns `ALREADY_CHECKED_IN`.
6. On `/tickets`, request a refund for a paid order; approve and execute it as admin.

## Scripts

```bash
npm test           # vitest run (80 tests in 8 files)
npm run lint       # eslint
npm run typecheck  # tsc --noEmit
npm run build      # next build
npm run build && npm start   # production-mode server (NODE_ENV=production)
```

## Configuration

All variables are documented in [`.env.example`](.env.example). Key ones:

| Variable | Purpose |
|---|---|
| `RUANG_DB_PATH` | SQLite file path (default `data/ruang.db`) |
| `RUANG_SEED_DEMO` | `1` to seed demo accounts even in production mode (never for real data) |
| `RUANG_BOOTSTRAP_ADMIN_EMAIL` / `RUANG_BOOTSTRAP_ADMIN_PASSWORD` | First platform admin in production when no users exist and demo seed is off |
| `TICKET_SIGNING_SECRET` | HMAC secret for QR tokens (**required in production**; dev fallback exists only outside production) |
| `PAYMENT_PROVIDER` | `manual` (default), `midtrans`, or `xendit` |
| `MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION` | Midtrans Snap + webhook signature verification |
| `XENDIT_SECRET_KEY`, `XENDIT_WEBHOOK_TOKEN` | Xendit Invoice API + callback verification |
| `CRON_SECRET` | Bearer token for `POST /api/cron/expire` (endpoint returns 503 when unset) |
| `SUPABASE_*` | Reserved for the production Supabase target; not wired into the runtime |

## Architecture

See [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) for how the current system works and
[docs/phase-1-architecture.md](docs/phase-1-architecture.md) for the original requirements,
data model, RBAC matrix, workflows and roadmap. The delivery status per phase, the verified
evidence, known gaps and next steps for the owner are in
[docs/roadmap-status.md](docs/roadmap-status.md).

## Not done yet / external gates

- Deploying to Vercel or any hosted environment.
- Creating the Supabase Cloud project, applying the SQL migrations, and proving RLS on a
  live Postgres instance (the runtime does not use Supabase yet).
- Running Midtrans/Xendit against sandbox accounts with real webhook callbacks.
- Automated provider-side refund APIs (manual dashboard + record flow is used instead).
- Real email/SMS delivery (outbox dispatcher is a local placeholder sink).
- Automated organizer payouts (settlement is reporting only; payouts are manual).
- Monitoring/alerting, backup/restore drills, load tests, accessibility audit, browser E2E.

## Docs index

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — what runs today
- [docs/roadmap-status.md](docs/roadmap-status.md) — phase-by-phase status, evidence, gaps
- [docs/phase-1-architecture.md](docs/phase-1-architecture.md) — product & target architecture

## License

No open-source license has been selected. All rights reserved until one is added.
