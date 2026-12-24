# Ruang — Phase 1: Product & Architecture

Status: approved for incremental implementation by the project request. This document captures the target product and the release boundary of the current public discovery slice.

## Product requirements

Ruang helps customers discover local events, buy tickets and merchandise in one order, and keep digital tickets. Organizers manage events, inventory, check-in staff, sales, and settlements. Platform administrators moderate tenants and oversee payments, refunds, fees, and audit history.

### Primary users and outcomes

| User | Main outcome | Trust boundary |
|---|---|---|
| Visitor/customer | Discover events; buy and retrieve tickets; track orders | Own profile, cart, orders, and issued tickets only |
| Organizer owner | Run a tenant, publish events, manage staff and finances | Organizations where the user is an owner |
| Organizer staff | Perform explicitly granted event operations | Tenant and permission scope assigned by owner |
| Check-in staff | Validate admission at assigned events | Assigned event tickets and check-in mutations only |
| Super admin | Moderate and operate the platform | Platform-wide, audited access |

### Product principles

- Treat the server and database as the authority for inventory, roles, prices, payment state, and ticket validation.
- Keep money as integer minor units (IDR whole rupiah in the first market) plus an ISO currency, never floating point.
- Make order creation and stock reservation atomic; use idempotency keys for retries and provider webhook event IDs for duplicate delivery.
- Keep payment providers behind one adapter contract. A browser redirect never proves payment.
- Default tenant access to deny. Every organizer query is scoped to an organization membership and permissions are checked server-side.
- Retain an auditable, append-only record for payment and inventory state changes.

## System architecture

```mermaid
flowchart LR
  C[Customer web] --> N[Next.js App Router]
  O[Organizer and admin web] --> N
  N --> A[Auth and authorization]
  N --> S[Domain services]
  S --> DB[(PostgreSQL / Supabase)]
  S --> ST[Private Supabase Storage]
  S --> Q[Job queue / outbox]
  Q --> M[Email and messaging adapters]
  S --> P[Payment provider interface]
  P --> MT[Midtrans adapter]
  P --> XE[Xendit adapter]
  MT --> W[Verified webhook handlers]
  XE --> W
  W --> S
  S --> DB
```

### Modules and ownership

| Module | Owns | Critical rule |
|---|---|---|
| Identity & access | profiles, memberships, role grants | Session authentication is followed by resource authorization |
| Organizations | tenant profile and members | Every staff grant belongs to one organization |
| Events & tickets | event publishing, ticket types and quotas | Published availability is derived from transactional inventory |
| Catalog | products, variants and stock | Physical and digital fulfillment have distinct paths |
| Cart & pricing | selections, discount and fee calculation | Recalculate from server-owned prices at checkout |
| Orders | immutable order snapshots and status history | Idempotent create; explicit state transitions only |
| Payments | provider adapters, transactions and webhook inbox | Verify signature and amount before marking paid |
| Ticketing | issued ticket, token hash and check-in | One-time atomic check-in, scoped to assigned event |
| Refunds & settlement | refund requests, ledger and payout batches | Reconcile gross, fees, refunds and net amounts |
| Notifications | email and optional messaging | Outbox plus retries; do not block payment commit |
| Audit & analytics | audit trail and aggregated reports | Reports derive from ledger and order snapshots |

### Deployment boundaries

- Web: Next.js App Router, server components for public/read pages, route handlers for webhooks and scanner APIs, server actions for validated same-origin mutations.
- Data: Supabase PostgreSQL, migrations committed to the repository, RLS on tenant data as defense in depth, private storage for restricted assets.
- Authentication: Supabase Auth; user identity is mapped to a profile, role grants and organization memberships.
- Async: transactional outbox in PostgreSQL first; move delivery to a managed worker/queue when volume requires it. Webhook handling remains independently retryable.
- Hosting: Vercel for the web application and Supabase Cloud for database/auth/storage, with separate preview and production projects and secrets.

## Data model / ERD

```mermaid
erDiagram
  PROFILES ||--o{ ORG_MEMBERS : joins
  ORGANIZATIONS ||--o{ ORG_MEMBERS : contains
  ORGANIZATIONS ||--o{ EVENTS : owns
  EVENTS ||--o{ TICKET_TYPES : offers
  TICKET_TYPES ||--|| INVENTORY : tracks
  EVENTS ||--o{ EVENT_STAFF : assigns
  PROFILES ||--o{ EVENT_STAFF : works
  PROFILES ||--o{ ORDERS : places
  ORDERS ||--|{ ORDER_ITEMS : contains
  TICKET_TYPES ||--o{ ORDER_ITEMS : ticket_reference
  PRODUCTS ||--o{ ORDER_ITEMS : product_reference
  ORDERS ||--o{ PAYMENTS : has
  PAYMENTS ||--o{ WEBHOOK_EVENTS : receives
  ORDER_ITEMS ||--o{ TICKETS : issues
  TICKETS ||--o| CHECKINS : records
  ORDERS ||--o{ REFUNDS : requests
  ORGANIZATIONS ||--o{ SETTLEMENTS : receives
  ORDERS ||--o{ ORDER_STATUS_HISTORY : records
  PROFILES ||--o{ AUDIT_LOGS : performs
```

Core tables use UUID primary keys, `created_at`/`updated_at`, explicit foreign keys, and checks for allowed state/value ranges. Money uses `bigint` minor units and currency codes. Important uniqueness constraints include normalized profile email, organization membership `(organization_id, profile_id)`, ticket type slug per event, external payment ID per provider, webhook `(provider, event_id)`, ticket QR token hash, and checkout idempotency key per customer.

| Area | Core tables | Index and integrity notes |
|---|---|---|
| Identity | `profiles`, `organizations`, `organization_members`, `role_permissions` | Index membership by `(profile_id, organization_id)` and tenant scope by `organization_id` |
| Events | `events`, `event_categories`, `event_images`, `event_schedules`, `ticket_types`, `ticket_inventory`, `ticket_reservations` | Public listing index `(status, starts_at, city)`; reservation expiration index; nonnegative quota/sold/reserved check |
| Commerce | `products`, `product_variants`, `product_inventory`, `carts`, `cart_items`, `coupons` | SKU unique within organization; nonnegative stock; coupon validity and redemption uniqueness |
| Orders | `orders`, `order_items`, `attendees`, `order_status_history`, `invoices`, `shipments` | Customer history `(customer_id, created_at desc)`; order item prices snapshot at checkout |
| Payments | `payment_transactions`, `payment_webhook_events`, `refunds`, `settlements`, `financial_ledger` | Unique provider references and webhook event IDs; immutable ledger entries |
| Ticketing | `tickets`, `ticket_transfers`, `ticket_checkins`, `event_staff` | Store QR token hash only; unique ticket token; one check-in per ticket |
| Operations | `notifications`, `outbox`, `audit_logs`, `system_settings`, `support_tickets` | Retry-ready outbox index; audit actor/time and target indexes; secrets are never stored in client-readable rows |

### Inventory transaction plan

`reserve_inventory(order_id, items, expires_at)` runs in one PostgreSQL transaction. For each sorted inventory ID, lock rows in a stable order (`FOR UPDATE`), reject if `capacity - sold - reserved < requested`, increment reserved, write reservation rows, and snapshot item price. A database constraint prevents negative values. A scheduled worker releases expired reservations exactly once using row locks and a reservation state transition. Successful payment atomically converts reserved quantity to sold; cancellation/refund applies the matching compensating ledger entries. Reserved seats use the same pattern with a unique active reservation per seat.

## RBAC matrix

`Platform` means authorized across tenants. `Tenant` means the member's organization only. Permissions always have server-side checks; UI visibility is not access control.

| Capability | Super admin | Owner | Staff (grant required) | Check-in staff | Customer |
|---|---:|---:|---:|---:|---:|
| Manage platform, provider configuration, commissions | Platform | — | — | — | — |
| Approve/suspend organizers and moderate events | Platform | — | — | — | — |
| Manage organization profile and members | Platform | Tenant | — | — | — |
| Create/edit/publish events and ticket types | Platform | Tenant | Tenant: `events.manage` | — | — |
| View attendees and operational reports | Platform | Tenant | Tenant: `attendees.read` / `reports.read` | Assigned event only | Own orders only |
| Manage merchandise and inventory | Platform | Tenant | Tenant: `catalog.manage` | — | — |
| View finance, request settlement, process refund | Platform | Tenant: finance permission | Tenant: finance permission | — | Request own eligible refund |
| Check in a ticket | Platform | Tenant | Tenant: `checkin.validate` | Assigned event only | — |
| Browse and purchase | — | — | — | — | Public browse; own checkout |

## Sitemap

```text
Public: /, /events, /events/[slug], /organizers/[slug], /products, /products/[slug], /search, /faq, /terms, /privacy
Auth: /sign-in, /sign-up, /auth/callback
Customer: /account, /account/orders, /account/tickets, /account/orders/[id], /checkout, /checkout/status/[reference]
Organizer: /organizer, /organizer/events, /organizer/events/new, /organizer/events/[id], /organizer/orders, /organizer/attendees, /organizer/finance, /organizer/team
Check-in: /check-in, /check-in/[eventId]
Admin: /admin, /admin/organizers, /admin/events, /admin/orders, /admin/payments, /admin/refunds, /admin/fees, /admin/audit
API: /api/v1/events, /api/v1/products, /api/v1/cart, /api/v1/checkout, /api/v1/orders, /api/v1/tickets/validate, /api/v1/checkins, /api/v1/refunds, /api/v1/webhooks/{midtrans,xendit}
```

## API contract outline

JSON envelope: success `{ "data": ..., "meta": ... }`; error `{ "error": { "code": "...", "message": "...", "fields": ... }, "requestId": "..." }`. List routes use cursor pagination (`limit`, `cursor`) with a bounded maximum, stable ordering, and allowlisted filters. Mutations validate with Zod and return documented status codes.

| Route | Method | Auth | Contract / key behavior |
|---|---|---|---|
| `/api/v1/events` | GET | Public | Published events only; cursor, category, city, date filters |
| `/api/v1/events/[slug]` | GET | Public | Published event and currently sellable ticket types |
| `/api/v1/cart` | GET/PUT | Customer | Customer cart; product/ticket IDs and quantities only, server recalculates prices |
| `/api/v1/checkout` | POST | Customer | `Idempotency-Key`; attendee data and cart version; atomically creates pending order, reserves stock, starts provider payment |
| `/api/v1/orders/[id]` | GET | Customer/tenant grant | Owner-scoped order and state history |
| `/api/v1/webhooks/midtrans` | POST | Provider signature | Verify signature, order reference, currency, amount and allowed transition; persist inbox event idempotently |
| `/api/v1/webhooks/xendit` | POST | Provider signature | Same adapter boundary; no trust in browser callbacks |
| `/api/v1/tickets/validate` | POST | Check-in grant | Event ID plus raw QR token; hash and verify; return a bounded validation enum |
| `/api/v1/checkins` | POST | Assigned check-in staff | Atomically insert one check-in; second scan returns `already_checked_in` |
| `/api/v1/refunds` | POST | Customer/finance grant | Request only eligible own/tenant order items; approval and provider execution are separate states |

## Business workflows

### Payment and order lifecycle

```mermaid
sequenceDiagram
  actor Customer
  participant Web as Next.js server
  participant DB as PostgreSQL
  participant Pay as Payment adapter
  participant Provider as Gateway
  Customer->>Web: POST checkout + idempotency key
  Web->>DB: Validate cart, snapshot prices, lock stock, reserve, create pending order
  DB-->>Web: Committed order + reservations
  Web->>Pay: Create provider payment with order reference
  Pay->>Provider: Create payment
  Provider-->>Customer: Hosted/QR/VA payment details
  Provider->>Web: Signed webhook
  Web->>Pay: Verify signature, amount, currency and transition
  Web->>DB: Deduplicate webhook; mark paid, consume reservation, issue tickets, add outbox record
  DB-->>Web: Commit
  Web-->>Provider: Acknowledge
```

```mermaid
stateDiagram-v2
  [*] --> pending
  pending --> awaiting_payment
  awaiting_payment --> paid: verified provider event
  awaiting_payment --> expired: reservation expires
  awaiting_payment --> failed: verified failure
  pending --> cancelled
  paid --> processing
  paid --> refund_pending
  processing --> partially_fulfilled
  processing --> completed
  refund_pending --> partially_refunded
  refund_pending --> refunded
  partially_fulfilled --> completed
  partially_fulfilled --> refund_pending
```

Only the server transition service can mutate order state. Late successful payments after expiry enter a reconciliation path; they do not silently oversell or resurrect an expired order.

### Ticket inventory lifecycle

```mermaid
stateDiagram-v2
  [*] --> available
  available --> reserved: atomic checkout transaction
  reserved --> sold: verified paid event
  reserved --> available: expiry or cancellation
  sold --> checked_in: valid assigned scan
  sold --> cancelled: approved refund/cancellation
  checked_in --> checked_in: duplicate scan rejected
```

### Refund and settlement

Refund request checks policy and remaining refundable amount, records an immutable request, and moves through requested/approved/processing/succeeded or failed. The provider result is reconciled before order and ledger balances change. Settlement batches sum captured gross less refunds, platform commission, provider fees, and adjustments; each line links to its source transactions.

## Roadmap and release gates

| Phase | Deliverable | Gate |
|---|---|---|
| 1. Product planning | This requirements, architecture, ERD, RBAC, sitemap, API outline and workflow document | Owners validate policy decisions and MVP scope |
| 2. Foundation | Supabase projects, auth, migrations, RLS, CI, environments | RLS tests prove cross-tenant denial |
| 3. Core catalog | Organizations, events, ticket types, products and atomic inventory RPC | Concurrent reservation tests cannot oversell |
| 4. Commerce | Cart, pricing, coupons, orders and status history | Idempotent checkout and rollback integration tests pass |
| 5. Payments | Provider interface, Midtrans/Xendit adapters, webhook inbox, reconciliation | Signature, amount, duplicate and late-event tests pass in sandbox |
| 6. Tickets | Hashed QR token issuance, wallet, staff assignment, atomic scanner API | Duplicate, wrong-event, refunded and concurrent scan tests pass |
| 7. Operations | Customer, organizer and admin dashboards, exports and settlement | Permission matrix and finance reconciliation reviewed |
| 8. Quality | Unit, integration, E2E, security, accessibility and performance | Release checklist and rollback rehearsal pass |
| 9. Production | Vercel, Supabase production, monitoring, backups and CI/CD | Secrets, alerts, restore drill and provider live-mode checks complete |

### Current implementation boundary

The repository has moved beyond the original JSON-backed demo: it now runs on a transactional local SQLite database (`node:sqlite`) with server-side cookie sessions, scrypt password hashes, tenant-scoped RBAC, a database-backed catalog, atomic per-ticket-type/product reservations, idempotent checkout with coupons and hold expiry, a single `settlePaid` path with exact amount/currency verification and late-payment reconciliation, hash-only QR tickets with HMAC-derived owner tokens, event-scoped staff check-in, a full refund review workflow with manual ledger reversal, ledger-derived organizer/platform finance and settlement reports, CSV exports with formula-injection protection, audit logs, an outbox, manual and Midtrans/Xendit provider adapters, and signature-verified webhook handlers with deduplication.

These are verified in-repo with automated tests and a production-mode HTTP smoke run, but the repository is **not yet a deployed production commerce system**. Runtime storage is still local SQLite rather than Supabase/Postgres; the Supabase migrations (including `0002_platform_hardening.sql`, validated on local PostgreSQL 16 with a Supabase-style stub, and `0003_order_status_history.sql`, authored only) have not been applied against a live Supabase Cloud project; Midtrans/Xendit adapters have not been exercised against real sandboxes; provider-side refunds, email delivery, automated payouts, monitoring and backup drills remain external gates. See [roadmap-status.md](roadmap-status.md) and [ARCHITECTURE.md](ARCHITECTURE.md) for the current boundary and remaining external work.
