# TiketKu Pro — Architecture (Phase 1 deliverables, condensed)

## Roles (RBAC)
| Role | Access |
|---|---|
| Super Admin | All modules, organizer approval, refunds, commission config, audit logs |
| Organizer Owner | Org profile/members, events, tickets, products, settlement, reports |
| Organizer Staff | Events/orders per owner-granted permissions |
| Customer | Browse, buy, ticket wallet, refunds, profile |
| Check-in Staff | Validate tickets for assigned events only; no financial access |

Authorization is enforced server-side (Supabase RLS + API checks), never by hiding buttons.

## Order lifecycle
`pending → awaiting_payment → paid → processing → (partially_fulfilled) → completed`
Exceptions: `expired`, `cancelled`, `failed`, `refund_pending → partially_refunded → refunded`.
The state machine lives in `src/lib/core.ts` (`canTransition`) and is unit-tested.

## Payment flow
1. Checkout creates order server-side (prices re-read from server data) with an idempotency key.
2. Provider adapter creates a transaction (Midtrans Snap / Xendit invoice / manual VA).
3. Provider sends a server-to-server webhook. Signature is verified
   (Midtrans SHA512, Xendit HMAC-SHA256), event id deduplicated, then the order may become `paid`.
4. Tickets are issued only after `paid`. The browser callback is never trusted.

## Inventory lifecycle (anti-oversell)
Reservation (10 min hold) → payment → commit (sold) | expiry/release.
Demo enforces this in `Inventory` (src/lib/core.ts); production enforces it in Postgres
with `SELECT ... FOR UPDATE` + check constraint `sold + reserved <= quota`
(see `supabase/migrations/0001_init.sql`, function `reserve_ticket`).

## QR ticketing
Random 24-byte token per ticket; only its SHA-256 hash is stored long-term.
Validation is atomic: first use ⇒ `VALID` + checked-in; second use ⇒ `ALREADY_CHECKED_IN`.

## Data model (target, Supabase/Postgres)
Identity: profiles, organizations, organization_members, roles, permissions.
Events: events, event_categories, ticket_types, ticket_inventory, ticket_reservations,
tickets, ticket_checkins. Commerce: products, variants, carts, coupons.
Orders: orders, order_items, attendees, invoices, shipments.
Payments: payment_transactions, payment_webhook_events, refunds, settlements, financial_ledger.
System: notifications, audit_logs, support_tickets. Money is `numeric(19,0)` IDR.

## Roadmap after this MVP
Supabase Auth + RLS policies per role, Midtrans/Xendit live keys, seat maps,
email/WhatsApp notifications, CSV/Excel exports, organizer staff management,
Playwright E2E (registration → purchase → QR check-in), Vercel + CI.
