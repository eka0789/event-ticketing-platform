import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { AdminError, createCoupon, listCoupons, updateCoupon, updateOrganization } from "../src/lib/admin";
import { addTicketType, CatalogError, createEvent, createProduct, listPublicEvents, updateEvent, updateProduct } from "../src/lib/catalog";
import { checkout, CheckoutError, previewCouponPricing, settlePaid } from "../src/lib/commerce";
import { assignEventStaff, listEventStaff, OrgError, removeEventStaff } from "../src/lib/orgs";
import { orgFinance, orgOrders, platformSummary } from "../src/lib/reporting";
import { eventCheckinStats, ticketsForOrder, validateAndCheckin } from "../src/lib/tickets";
import { MOTION_TOKENS, staggerDelayMs } from "../src/lib/motion";
import { signIn } from "../src/lib/auth";
import { eventIdFor } from "../src/lib/seed";
import { newCustomer } from "./helpers";

beforeEach(() => {
  freshDb();
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

let seq = 0;
const idem = () => `prod-feat-${Date.now()}-${++seq}`;
const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const owner = () => signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
const staff = () => signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;

describe("Model A zero-leakage accounting & custom fee_bps", () => {
  it("honors per-org fee_bps (3% and 0%) and keeps platformRevenue + organizerNet === order.total", async () => {
    const db = getDb();
    const adminId = admin().id;
    updateOrganization(db, adminId, { orgId: "org-aktifkoding", feeBps: 300 });
    updateOrganization(db, adminId, { orgId: "org-nusalive", feeBps: 0 });

    const buyer = newCustomer("fees@example.com");
    const res = await checkout({
      userId: buyer.id,
      name: "Fee Buyer",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [
        { kind: "ticket", refId: "jts-reg", qty: 1 }, // 350,000 * 3% = 10,500
        { kind: "product", refId: "p3", qty: 1 }, // 175,000 * 0% = 0
      ],
    });
    expect(res.order).toMatchObject({ subtotal: 525000, discount: 0, platformFee: 10500, total: 535500 });

    settlePaid(db, res.order.id, { provider: "manual", providerRef: `TRF-${res.order.id}`, amount: res.order.total });
    const summary = platformSummary(db);
    expect(summary.platformRevenue).toBe(10500);
    expect(summary.organizerNet).toBe(525000);
    expect(summary.platformRevenue + summary.organizerNet).toBe(res.order.total);
    expect(orgFinance(db, "org-aktifkoding")).toMatchObject({ grossSales: 360500, platformFees: 10500, net: 350000 });
    expect(orgFinance(db, "org-nusalive")).toMatchObject({ grossSales: 175000, platformFees: 0, net: 175000 });

    const aktifOrder = orgOrders(db, "org-aktifkoding").find((o) => o.id === res.order.id)!;
    const nusaOrder = orgOrders(db, "org-nusalive").find((o) => o.id === res.order.id)!;
    expect(aktifOrder).toMatchObject({ platformFee: 10500, total: 360500 });
    expect(nusaOrder).toMatchObject({ platformFee: 0, total: 175000 });
  });

  it("rejects checkout for suspended organizations and forbids non-admin org updates", async () => {
    const db = getDb();
    const customer = newCustomer("no-admin@example.com");
    expect(() => updateOrganization(db, customer.id, { orgId: "org-runid", status: "suspended" })).toThrow(AdminError);

    updateOrganization(db, admin().id, { orgId: "org-runid", status: "suspended" });
    await expect(
      checkout({
        userId: customer.id,
        name: "Blocked Buyer",
        email: customer.email,
        idempotencyKey: idem(),
        items: [{ kind: "ticket", refId: "sby-5k", qty: 1 }],
      }),
    ).rejects.toBeInstanceOf(CheckoutError);
  });
});

describe("payment redirectUrl persistence & concurrent intent dedupe", () => {
  it("persists redirectUrl and sends only one outbound createPayment call under concurrent retries", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "xendit");
    vi.stubEnv("XENDIT_SECRET_KEY", "xnd_test_secret");

    let fetchCount = 0;
    vi.stubGlobal("fetch", async () => {
      fetchCount += 1;
      await new Promise((r) => setTimeout(r, 40));
      return new Response(
        JSON.stringify({ id: "inv-dedupe-1", invoice_url: "https://checkout.xendit.co/web/inv-dedupe-1" }),
        { status: 200, headers: { "Content-Type": "application/json" } },
      );
    });

    const buyer = newCustomer("xendit-dedupe@example.com");
    const key = idem();
    const [a, b] = await Promise.all([
      checkout({ userId: buyer.id, name: "Buyer", email: buyer.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }] }),
      checkout({ userId: buyer.id, name: "Buyer", email: buyer.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }] }),
    ]);
    expect(a.order.id).toBe(b.order.id);
    expect(fetchCount).toBe(1);
    expect(a.payment?.redirectUrl).toBe("https://checkout.xendit.co/web/inv-dedupe-1");
    expect(b.payment?.redirectUrl).toBe("https://checkout.xendit.co/web/inv-dedupe-1");
  });
});

describe("coupon preview & admin coupon management", () => {
  it("previews pricing without mutating redemptions and lets admins create/deactivate coupons", () => {
    const db = getDb();
    const customer = newCustomer("preview@example.com");
    expect(() => createCoupon(db, customer.id, { code: "HACK", kind: "percent", value: 90 })).toThrow(AdminError);

    const created = createCoupon(db, admin().id, {
      code: "promo20",
      kind: "percent",
      value: 20,
      maxDiscount: 50000,
      maxRedemptions: 5,
    });
    expect(created).toMatchObject({ code: "PROMO20", active: true, maxRedemptions: 5, redemptions: 0 });
    expect(listCoupons(db).some((c) => c.code === "PROMO20")).toBe(true);

    const preview = previewCouponPricing(
      { items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }], couponCode: "promo20" },
      db,
    );
    expect(preview).toMatchObject({ subtotal: 350000, discount: 50000, platformFee: 15000, total: 315000, couponCode: "PROMO20", couponApplied: true });
    expect(db.get<{ redemptions: number }>("select redemptions from coupons where code = 'PROMO20'")!.redemptions).toBe(0);

    updateCoupon(db, admin().id, { code: "PROMO20", active: false });
    expect(() => previewCouponPricing({ items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }], couponCode: "PROMO20" }, db)).toThrow(CheckoutError);
  });
});

describe("catalog management (events, ticket tiers, products)", () => {
  it("updates event status, adds a ticket tier, and manages products with reserved stock guard", async () => {
    const db = getDb();
    const me = owner();
    const ev = createEvent("org-aktifkoding", me.id, {
      title: "Bandung Design Day",
      city: "Bandung",
      venue: "Creative Hub",
      date: "2027-04-01",
      tickets: [{ name: "Regular", price: 100000, quota: 20 }],
    });

    const withTier = addTicketType(ev.id, "org-aktifkoding", me.id, { name: "VIP", price: 250000, quota: 5 }, db);
    expect(withTier.tickets.map((t) => t.name)).toEqual(["Regular", "VIP"]);

    const drafted = updateEvent(ev.id, "org-aktifkoding", me.id, { status: "draft" }, db);
    expect(drafted.status).toBe("draft");
    expect(listPublicEvents(db).some((e) => e.id === ev.id)).toBe(false);

    const product = createProduct("org-aktifkoding", me.id, {
      name: "Tote Bag Summit",
      category: "Merchandise",
      price: 85000,
      stock: 5,
    }, db);
    const buyer = newCustomer("merch@example.com");
    await checkout({
      userId: buyer.id,
      name: "Merch Buyer",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [{ kind: "product", refId: product.id, qty: 3 }],
    });
    expect(() => updateProduct(product.id, "org-aktifkoding", me.id, { stock: 2 }, db)).toThrow(CatalogError);
    const updated = updateProduct(product.id, "org-aktifkoding", me.id, { stock: 4, active: false }, db);
    expect(updated).toMatchObject({ stock: 4, active: false });
  });
});

describe("event staff management & check-in stats", () => {
  it("lists/removes event staff (owner-only) and computes live check-in stats", async () => {
    const db = getDb();
    const jts = eventIdFor("jakarta-tech-summit-2026");
    const outsider = newCustomer("scanner@example.com");
    const otherOwner = signIn({ email: "owner2@ruang.local", password: "Owner#2026" }).user;

    assignEventStaff({ eventId: jts, actorUserId: owner().id, email: outsider.email }, db);
    expect(listEventStaff(db, "org-aktifkoding").some((s) => s.email === outsider.email)).toBe(true);
    expect(() => removeEventStaff({ eventId: jts, actorUserId: otherOwner.id, userId: outsider.id }, db)).toThrow(OrgError);

    removeEventStaff({ eventId: jts, actorUserId: owner().id, userId: outsider.id }, db);
    expect(listEventStaff(db, "org-aktifkoding").some((s) => s.email === outsider.email)).toBe(false);

    const buyer = newCustomer("checkin-stats@example.com");
    const order = await checkout({
      userId: buyer.id,
      name: "Stats Buyer",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }],
    });
    settlePaid(db, order.order.id, { provider: "manual", providerRef: `TRF-${order.order.id}`, amount: order.order.total });
    expect(eventCheckinStats(jts, db)).toMatchObject({ total: 2, valid: 2, checkedIn: 0 });

    const ticket = ticketsForOrder(order.order.id, db)[0];
    expect(validateAndCheckin({ token: ticket.token, eventId: jts, staffUserId: staff().id }, db).result).toBe("VALID");
    expect(eventCheckinStats(jts, db)).toMatchObject({ total: 2, valid: 1, checkedIn: 1 });
  });
});

describe("Knowns UI motion tokens & stagger cap", () => {
  it("caps stagger spread at <= 240ms regardless of list length", () => {
    expect(staggerDelayMs(0, 10)).toBe(0);
    expect(staggerDelayMs(1, 3)).toBe(48);
    expect(staggerDelayMs(2, 3)).toBe(96);
    expect(staggerDelayMs(19, 20)).toBeLessThanOrEqual(MOTION_TOKENS.maxStaggerSpread);
    expect(staggerDelayMs(49, 50)).toBe(240);
  });
});
