# Ruang — Architecture (current implementation)

This document describes what the repository actually runs today. The original
target design (data model, RBAC, workflows) is in
[phase-1-architecture.md](phase-1-architecture.md); the phase-by-phase delivery
status and external gates are in [roadmap-status.md](roadmap-status.md).

## Runtime shape

```
Browser (Next.js App Router pages + client components)
   │  fetch (same-origin JSON APIs; httpOnly session cookie)
   ▼
Next.js route handlers (src/app/api/**)
   │  zod validation → origin check → session → RBAC → service call
   ▼
Domain services (src/lib/*)
   auth · rbac · catalog · commerce · tickets · payments · refunds · reporting · orgs
   │
   ▼
SQLite (data/ruang.db by default, RUANG_DB_PATH to override) via built-in node:sqlite
```

- **One data access layer.** `src/lib/db.ts` wraps `DatabaseSync` with `get` / `all` /
  `run` / `exec` and `tx()` (nested transactions via SAVEPOINT). All money, stock and
  state changes happen inside `tx()`. `src/lib/schema.ts` is the SQLite DDL and is the
  source of truth for the local database; `supabase/migrations/` mirrors it for the
  Postgres/Supabase production target (not wired into runtime).
- **Seeding.** Catalog (organizations, events, ticket types, products, coupons) is
  always seeded on first run. Demo users (`DEMO_USERS` in `src/lib/seed.ts`) are seeded
  only when `NODE_ENV !== "production"` or `RUANG_SEED_DEMO=1`. In production the first
  platform admin comes from `RUANG_BOOTSTRAP_ADMIN_EMAIL` / `RUANG_BOOTSTRAP_ADMIN_PASSWORD`.

## Identity, sessions, RBAC

- `src/lib/password.ts`: scrypt hashes (`scrypt$N$r$p$salt$hash`), timing-safe verify.
- `src/lib/auth.ts`: sign-up / sign-in / sign-out; random 32-byte session token, only its
  SHA-256 is stored in `sessions` with a 7-day TTL. Invalid or expired tokens are rejected.
- `src/lib/session.ts`: httpOnly, SameSite=Lax, Secure-in-production cookie `ruang_session`.
- `src/lib/permissions.ts` + `src/lib/rbac.ts`: permissions are `/`-namespaced capability keys
  (`events.manage`, `team.manage`, `finance.read`, `checkin.validate`, ...). Platform admins
  pass every tenant check. Owners have all organization permissions. Staff only get the
  explicit JSON permission list stored on `org_members`. `event_staff` grants event-scoped
  check-in without tenant access. Every check is re-evaluated server-side per request.
- CSRF: cookie-authenticated mutations reject requests whose `Origin` host differs from
  `Host` or whose `Sec-Fetch-Site` is cross-site (`src/lib/http.ts`).
- `audit_logs` records privileged actions (append-only by convention).

## Catalog and inventory

- `events` (slug, status `published`/`draft`), `ticket_types` (price, quota, sold, reserved),
  `products` (price, stock, reserved, active), `coupons` (percent/fixed, max discount,
  redemption cap, expiry).
- Inventory is **per ticket type**, never per event name: `available = quota - sold - reserved`
  for tickets and `stock - reserved` for products. Reservations are conditional UPDATEs inside
  the checkout transaction, so two concurrent checkouts cannot oversell.
- `src/lib/commerce.ts` `checkout()`: validates input, merges duplicate lines, recomputes
  prices and coupon from the database, creates the order and `held` reservations with a
  10-minute hold, records status history and audit, and creates a provisional payment row.
  Idempotency is `(user_id, idempotency_key)`; a retry returns the same order and never
  double-reserves. Free orders (total 0) settle immediately with provider `free`.
- `expireStaleOrders()` releases held reservations for unpaid orders past `expires_at`,
  marks payment `expired` and order `expired` exactly once. `cancelUnpaidOrder()` does the
  same on customer request for awaiting-payment orders.

## Payments

- `src/lib/providers.ts` defines the provider adapter interface and three adapters:
  - `manual` — local virtual-account instructions; no network call.
  - `midtrans` — Snap `/snap/v1/transactions` (server key basic auth).
  - `xendit` — Invoice `/v2/invoices` (server key basic auth).
  The adapter is chosen by `PAYMENT_PROVIDER` (default `manual`). A provider failure fails
  the order and releases its hold.
- `settlePaid()` in `src/lib/commerce.ts` is the only path to `paid`: it verifies the exact
  integer amount and currency, converts holds into sold stock, issues one ticket per ticket
  unit, updates the payment row, writes immutable `ledger` entries per organization
  (`sale` = net of allocated discount, `platform_fee` = negative allocated 5% fee, split
  with largest-remainder allocation so shares sum exactly), records history, audit, and an
  `order.paid` outbox event. Calling it again returns `already_paid` without side effects.
- Late payment (order expired/cancelled or hold window passed): recorded as `late_paid` on
  the payment, order status is not resurrected, `payment.reconciliation_required` is queued.
- `src/lib/payments.ts` webhooks:
  - Midtrans: `POST /api/webhooks/midtrans`, SHA-512 signature over
    `order_id + status_code + gross_amount + MIDTRANS_SERVER_KEY`, parses
    `transaction_status` / `fraud_status`, verifies integer rupiah amount and currency.
  - Xendit: `POST /api/webhooks/xendit`, requires `x-callback-token` equal to
    `XENDIT_WEBHOOK_TOKEN` or an HMAC-SHA256 `x-signature` of the raw body keyed with the
    same secret; handles `PAID`/`SETTLED`/`EXPIRED`.
  - Both deduplicate in `webhook_events` by `(provider, event_id)`.
- Manual transfers in production are confirmed by a platform admin (`POST /api/admin/payments`
  → `confirmManualPayment`, admin-only, manual provider only). The local demo shortcut
  `POST /api/payments` returns 503 whenever `NODE_ENV=production`.

## Tickets and check-in

- `src/lib/tokens.ts`: token = `<ticketId>.<HMAC-SHA256(ticketId, TICKET_SIGNING_SECRET)>`.
  Only the SHA-256 hash of the token is stored on `tickets.token_hash`; the raw token is
  re-derived server-side only for the ticket owner's wallet (`ticketsForOrder` /
  `ticketsForUser`). Attendee listings never include tokens.
- `src/lib/tickets.ts` `validateAndCheckin()`: parses/verifies token, checks the caller is
  authorised for the event (`checkin.validate` org permission or `event_staff` assignment
  for that event; platform admin allowed), returns `VALID | ALREADY_CHECKED_IN |
  WRONG_EVENT | REFUNDED | INVALID`, and atomically flips `valid → checked_in` with a
  conditional UPDATE. Unauthorized staff get 403 (`TicketAuthError`).
- `/checkin` lets staff pick only from their authorised events (`checkinEventsFor`).

## Refunds, ledger, reporting, outbox

- `src/lib/refunds.ts`: customer requests a **full** refund of their own `paid` order
  (no checked-in ticket, no other open/succeeded refund). Order → `refund_pending`.
  Platform admin (`/api/admin/refunds`) can `approve`, `reject` (order back to `paid`),
  `execute` (manual provider only: tickets → `refunded`, payment → `refunded`, order →
  `refunded`, ledger reversal `refund` = −sale and `refund_fee_return` = +fee per org), or
  `mark_succeeded` with a `providerRef` for Midtrans/Xendit refunds that the admin already
  performed in the provider dashboard. Attempting `execute` on Midtrans/Xendit returns 501
  by design — no fake provider success is generated.
- `src/lib/reporting.ts`: `orgFinance` / `settlementLines` compute from the ledger only;
  `platformSummary` aggregates platform-wide; `auditLogs` / `outboxPending` for admins;
  `dispatchOutbox` marks pending notifications `sent` (the built-in sink is a no-op marker,
  no real email is sent). Settlement payout execution is manual/outside the app.
- CSV exports (`/api/organizer/export`) are server-generated with BOM, RFC-style quoting
  and spreadsheet formula-injection guarding: `orders`, `attendees`, `settlement` per org,
  `platform`, `refunds` for platform admins.
- `POST /api/cron/expire` (Bearer `CRON_SECRET`, 503 when unset): expires stale orders and
  dispatches pending outbox rows.

## Pages

`/` (marketing home, static data), `/events`, `/events/[slug]`, `/products`, `/checkout`,
`/sign-in`, `/sign-up`, `/tickets`, `/checkin`, `/organizer`, `/admin`. Pages that show
private data fetch through cookie-authenticated APIs or server components using
`currentUser()`; `/organizer` and `/admin` redirect or refuse when the session lacks the
required role.

## What is not wired

- The runtime uses SQLite only. There is no Supabase/Postgres client in the app; the SQL
  migrations in `supabase/migrations/` are prepared for the production target. `0002` was
  exercised on local PostgreSQL 16 with a Supabase-style role stub (not Supabase Cloud), and
  the app does not execute it.
- Email/SMS delivery, monitoring/alerting, automated payouts and hosted deployment are
  external and not part of this repository runtime.
- Midtrans/Xendit adapter code has unit-level verification of signatures/webhook handling
  only; it has not been exercised against provider sandboxes.
