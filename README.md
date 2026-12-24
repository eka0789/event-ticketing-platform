# Ruang

**Make room for something good.** Ruang is an Indonesian event discovery and ticketing MVP built with Next.js. Browse events and merchandise, try a demo checkout, view issued QR tickets, and explore organizer and admin dashboards.

> **Demo status:** this repository is a working MVP, not a production commerce system. It uses sample catalog data and a local JSON order store. Authentication, tenant isolation, durable transactional inventory, real payment capture/refunds, and production check-in authorization still need implementation before handling real customers or money.

## Screenshots

![Ruang homepage](docs/screenshots/home.png)

| Event discovery | Event details |
|---|---|
| ![Event discovery](docs/screenshots/events.png) | ![Event details](docs/screenshots/detail.png) |

| Merchandise | Ticket wallet |
|---|---|
| ![Merchandise](docs/screenshots/products.png) | ![Ticket wallet](docs/screenshots/tickets.png) |

| Organizer dashboard | Check-in |
|---|---|
| ![Organizer dashboard](docs/screenshots/organizer.png) | ![Check-in](docs/screenshots/checkin.png) |

## Included

- Event listing with search/category/city filters and event detail pages.
- Product catalog and a browser-local cart.
- Server-side price/catalog revalidation, coupon calculation, and idempotency key handling for demo checkout.
- Demo payment confirmation and a Midtrans webhook signature verifier.
- QR ticket token generation, ticket wallet, and repeat-scan detection.
- Organizer/admin overview pages and health endpoint.
- Demo order, payment, order-list, and check-in APIs fail closed in production until authentication and persistent tenant-scoped storage are configured.
- Unit tests for pricing, order transitions, QR tokens, webhook signatures, inventory behavior, and event filters.
- Phase 1 product requirements and target architecture in [docs/phase-1-architecture.md](docs/phase-1-architecture.md).

## Technology

- Next.js 16 App Router, React 19, TypeScript
- Tailwind CSS 4 and Lucide icons
- Zod request validation and Vitest
- Target production data/auth platform: PostgreSQL with Supabase (migration starter in `supabase/migrations/`)

## Run locally

Requirements: Node.js 20.9 or newer and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>.

```bash
npm test
npm run lint
npm run typecheck
npm run build
```

Orders are stored under the runtime `data/orders.json` file. This store is convenient for local demonstrations and tests, but it is not safe for multi-instance production use. Do not put real customer or payment data in this demo.

## Payment configuration

The local checkout has a clearly labelled simulated payment action. It does not charge a card or confirm a transfer, and demo commerce routes are disabled when `NODE_ENV=production`. The Midtrans webhook route expects `MIDTRANS_SERVER_KEY` and verifies the provider signature. No live Midtrans payment creation, Xendit adapter/webhook, refunds, or settlement workflow is wired in this MVP.

## Architecture and security boundary

The target database model, RBAC matrix, API outline, payment and inventory workflows, ERD, sitemap, and roadmap are documented in [Phase 1 architecture](docs/phase-1-architecture.md). The current JSON store is single-process and does not provide database transactions, durable reservations, or tenant-aware access control. Organizer/admin screens are demonstrations and are not authenticated. Complete Supabase Auth, RLS policies, atomic inventory RPCs, audited financial ledger, and provider reconciliation before production deployment.

## License

No open-source license has been selected. All rights reserved until one is added.
