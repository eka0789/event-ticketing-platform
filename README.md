# Ruang — Event Ticketing & Commerce Platform

[![Next.js 16](https://img.shields.io/badge/Next.js-16.5-1d2925?style=flat-square&logo=next.js&logoColor=white)](https://nextjs.org/)
[![React 19](https://img.shields.io/badge/React-19.3-1d2925?style=flat-square&logo=react&logoColor=d8f36a)](https://react.dev/)
[![TypeScript 5](https://img.shields.io/badge/TypeScript-5-1d2925?style=flat-square&logo=typescript&logoColor=white)](https://www.typescriptlang.org/)
[![Tailwind CSS 4](https://img.shields.io/badge/Tailwind_CSS-4.3-1d2925?style=flat-square&logo=tailwindcss&logoColor=d8f36a)](https://tailwindcss.com/)
[![Supabase](https://img.shields.io/badge/Supabase-Auth%20%7C%20Storage%20%7C%20Realtime%20%7C%20Edge-3d5412?style=flat-square&logo=supabase&logoColor=white)](https://supabase.com/)
[![Tests](https://img.shields.io/badge/Vitest-94%20passed-166534?style=flat-square)](tests/)

**Ruang** is an Indonesian event discovery, ticketing, and merchandise commerce platform built with Next.js App Router, React 19, TypeScript, Tailwind CSS 4, and Supabase. It implements the end-to-end local commerce lifecycle: organizers publish events and manage teams/merchandise, customers check out with server-authoritative pricing and coupons, payments settle through a single idempotent path using **Model A zero-leakage buyer-paid accounting**, hash-only QR tickets land in a private wallet, gate staff validate tickets per event, and super admins oversee refunds, organizations, coupons, ledger reports, outbox dispatch, and audit logs.

> **Runtime boundary — read this first.** All core features are implemented and verified locally (`npm test` 94/94, `typecheck`, `eslint`, `next build`, and browser QA across public, customer, organizer, and admin routes). The linked **Supabase Cloud** project (`oofbincfdpairxhwcmjp`) has all 6 migrations applied, catalog data seeded, Auth/Storage/Realtime configured, and Edge Function `event-summary` deployed; it is wired into `/supabase-demo`, `/api/supabase/health`, and `/auth/callback`. Core transactional checkout routes currently run on local SQLite (`node:sqlite`, auto-upgrading `data/ruang.db`), and Midtrans/Xendit adapters have not yet been exercised against live sandbox credentials.

---

## Screenshots

All screenshots below were captured from the live app at `1280×800` after applying the unified editorial Ruang design system and **Knowns UI** motion choreography.

| Landing & Interactive Discovery (`/`) | Event Catalog (`/events`) |
| :---: | :---: |
| ![Ruang Landing Page](docs/screenshots/home.png) | ![Event Catalog](docs/screenshots/events.png) |
| **Event Detail & Live Stock (`/events/[slug]`)** | **Official Merchandise (`/products`)** |
| ![Event Detail Page](docs/screenshots/event-detail.png) | ![Merchandise Catalog](docs/screenshots/products.png) |
| **QR Ticket Wallet (`/tickets`)** | **Organizer Console (`/organizer`)** |
| ![Customer QR Ticket Wallet](docs/screenshots/tickets.png) | ![Organizer Dashboard](docs/screenshots/organizer.png) |

| Super Admin Platform (`/admin`) |
| :---: |
| ![Super Admin Dashboard](docs/screenshots/admin.png) |

---

## Key Features

### Motion & Interaction System (Knowns UI)
Built on canonical **Knowns UI** motion tokens (`knu-motion-tokens`, `knu-motion-choreography`, `knu-tactile-controls`, `knu-view-choreography`, `knu-motion-accessibility`) in [src/app/globals.css](src/app/globals.css), [src/lib/motion.ts](src/lib/motion.ts), and [src/components/MotionPrimitives.tsx](src/components/MotionPrimitives.tsx):
- **Shared token scale**: `--kn-dur-fast` (`120ms`), `--kn-dur` (`180ms`), `--kn-dur-slow` (`280ms`), `--kn-dur-travel` (`420ms`) paired with calibrated easing curves (`--kn-ease-out`, `--kn-ease-glide`, `--kn-ease-pop`).
- **Compositor-only transforms**: Zero `transition: all`, zero `ease-in`, zero `scale(0)`. Progress bars animate via `transform: scaleX(...)`.
- **Sliding indicators**: Route underline indicator in `AppShell` and category pill indicator in `EventExplorer` (`clip-path: inset(... round 8px)` for crisp rounded corners with zero stretch distortion).
- **WAAPI FLIP & capped staggers**: Smooth card reflow when filtering spotlight events, plus `staggerDelayMs()` compressing total stagger spread to `≤ 240ms`.
- **Tactile hero stage & accessibility**: Direct-ref pointer-tracked 3D tilt on the hero ticket artwork (pointer-fine gated, zero React re-renders per frame), below-the-fold `ScrollReveal`, zero first-render route transition noise, asymmetric `grid-template-rows` mobile drawer, and instant settlement under `prefers-reduced-motion: reduce`.

### Commerce, Accounting & Operations
- **Model A Zero-Leakage Accounting**: Buyers pay `platformFee` on top of `subtotal - discount` using each organization's configured `fee_bps` (`0–3000` bps). On settlement, the immutable double-entry ledger records `sale = net + fee` and `platform_fee = -fee`, guaranteeing `sum(sale) === order.total` and `organizerNet + platformRevenue === order.total` (and exactly `0` after full refund). Both SQLite (`src/lib/commerce.ts`) and Postgres RPC (`confirm_order_paid`) enforce identical arithmetic.
- **Discovery & Cart**: Event search/category/city filters, merchandise catalog, client cart with live `-`/`+` quantity controls (`1–10`) and header badge pop feedback.
- **Checkout & Coupons**: Server-side price recomputation, `POST /api/coupons/validate` preview (rate limited), percent/fixed coupons with caps, redemption limits, automatic coupon release on expire/cancel/failure, per-customer idempotency keys, 10-minute holds with countdown timer, customer order cancellation (`POST /api/orders/[orderId]/cancel`), and free-ticket instant issuance.
- **Payments & Reconciliation**: Single idempotent `settlePaid` path supporting `manual` VA confirmation, `midtrans` Snap adapter (SHA-512 webhook verification), and `xendit` Invoice adapter (`x-callback-token` / HMAC webhook verification). Persists `payments.redirect_url`, deduplicates concurrent `ensurePaymentIntent` calls, and records late payments for reconciliation without resurrecting expired orders.
- **QR Ticket Wallet & Check-in**: One `<ticketId>.<HMAC>` QR per ticket unit (only SHA-256 hash stored), copy token & print-ready `@media print` ticket view, event-scoped staff validation (`VALID`, `ALREADY_CHECKED_IN`, `WRONG_EVENT`, `REFUNDED`, `INVALID`), live check-in progress (`GET /api/tickets/stats`), and session scan history.
- **Refunds**: Full-order refund workflow (`requested → approved → executed/mark_succeeded`) with inline UI confirmation forms (no browser `window.confirm`/`window.prompt`), automatic ledger reversal, and blocked check-in while `refund_pending`.
- **Organizer & Admin Dashboards**: Multi-tier event creation (`1–8` tiers), inline event status updates (`published`/`draft`/`cancelled`), merchandise CRUD with reserved-stock guard, searchable attendee table, org staff management + removal, per-event check-in staff assignment/removal, admin org status/`fee_bps` controls, coupon CRUD, manual maintenance + outbox dispatch, and CSV exports protected against spreadsheet formula injection.
- **Security Hardening**: `scrypt` password hashing, `HttpOnly`/`SameSite=Lax` sessions, CSRF origin validation, sliding-window rate limits on sensitive endpoints, CSP/HSTS/XFO/nosniff/Referrer/Permissions headers, audit logging, and fail-closed `401`/`403` server checks.

### Supabase Integration
6 synced migrations (`0001` through `20261226034500_accounting_and_catalog_seed.sql`):
- Row Level Security + column-level grants protecting `profiles`, `organizations`, `orders`, `ticket_types`, `products`, `ledger`, `order_items`, `tickets` (hiding `token_hash`), and `coupons`.
- Automatic `auth.users → public.profiles` creation & email sync triggers.
- Storage bucket `event-media` (`5 MiB` JPEG/PNG/WebP limit, public read, owner-scoped write/delete).
- Realtime publication limited to public catalog tables (`events`, `ticket_types`, `products`).
- Edge Function `event-summary` (hardened CORS, `Cache-Control: no-store`, server env `SUPABASE_ANON_KEY`).
- Seeded catalog matching `src/lib/data.ts`: **5** organizations, **6** published events, **12** ticket types, **6** active products, **2** coupons.

---

## Tech Stack

- **Framework**: Next.js 16.5 (App Router, Turbopack), React 19.3, TypeScript 5
- **Styling & Motion**: Tailwind CSS 4.3, custom editorial CSS design tokens, Knowns UI motion system, Lucide icons
- **Validation & Testing**: Zod 4, Vitest 5 (10 files, 94 tests), ESLint (`eslint-config-next`)
- **Local Runtime DB**: Node.js built-in `node:sqlite` (zero native dependencies; `AppDb` returns plain objects for safe React 19 Server→Client serialization)
- **Cloud Services**: Supabase (`@supabase/ssr`, `@supabase/supabase-js`, Auth, Storage, Realtime, Edge Functions)

---

## Run Locally

Requirements: **Node.js ≥ 22.13** (verified on Node 24.13) and npm.

```bash
npm install
npm run dev
```

Open <http://localhost:3000>. On first run the app initializes `data/ruang.db` and seeds the demo catalog and accounts (disabled automatically when `NODE_ENV=production`).

### Demo Accounts (local development only)

| Role | Email | Password |
|---|---|---|
| Platform Admin | `admin@ruang.local` | `Admin#2026` |
| Organizer Owner (AktifKoding Events) | `owner@ruang.local` | `Owner#2026` |
| Organizer Owner (RunID) | `owner2@ruang.local` | `Owner#2026` |
| Staff (AktifKoding, check-in) | `staff@ruang.local` | `Staff#2026` |
| Customer | `customer@ruang.local` | `Customer#2026` |

Demo coupons: `HEMAT10` (10% off, max Rp100.000), `WELCOME50` (Rp50.000 off, max 500 redemptions).

---

## Verification Commands

```bash
npm run typecheck   # tsc --noEmit
npm run lint        # eslint
npm test            # vitest run (10 files, 94 tests)
npm run build       # next build (28 static pages, 42 routes)
npm audit           # dependency security audit
```

---

## Remaining External Gates for Multi-Instance Production

- Migrating runtime checkout/wallet transactions from local SQLite to Supabase Postgres RPCs (`confirm_order_paid`, `reserve_*`, `checkin_ticket`, `request_refund`, `process_refund_success`).
- Shared distributed rate limiter (e.g., Redis/Upstash) across serverless instances.
- Exercising Midtrans & Xendit against live sandbox credentials and webhook URLs.
- Transactional email/SMS delivery replacing the local outbox placeholder sink.
- Automated organizer payout transfers and full CI/CD monitoring/alerting.

---

## Docs Index

- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) — system architecture overview
- [docs/roadmap-status.md](docs/roadmap-status.md) — phase-by-phase implementation status
- [docs/phase-1-architecture.md](docs/phase-1-architecture.md) — product specification & data model

## License

No open-source license has been selected. All rights reserved until one is added.
