# Architecture status

The target product architecture and Phase 1 planning deliverables are maintained in [phase-1-architecture.md](phase-1-architecture.md).

## MVP implementation today

- Catalog: illustrative in-repository event/product data.
- Orders: local JSON file store at `data/orders.json`; no multi-instance transaction guarantees.
- Payments: demo payment confirmation plus Midtrans signature verification helper/webhook. No production payment creation, Xendit adapter, refund, or settlement integration.
- Tickets: random bearer token and SHA-256 token hash; QR rendering and repeat check-in detection in the local demo store.
- Identity and authorization: not implemented. Admin, organizer, and check-in routes are demonstration screens and must not be used with real customer data.
- Demo checkout, payment, order-list, and check-in APIs fail closed in `NODE_ENV=production`; admin and organizer views show a configuration notice instead of local order data.
- Database: `supabase/migrations/0001_init.sql` is a schema starting point. It has no complete tenant model or RLS policies and is not connected to the app.

These boundaries are deliberate release notes, not claims of production readiness. The sequence and release gates to complete the platform are in the Phase 1 document.
