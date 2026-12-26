import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { cancelUnpaidOrder, CheckoutError, checkout, expireStaleOrders, getOrder, latestPayment } from "../src/lib/commerce";
import { confirmManualPayment } from "../src/lib/payments";
import { createEvent, getPublicEvent, listPublicEvents } from "../src/lib/catalog";
import { eventIdFor } from "../src/lib/seed";
import { signIn } from "../src/lib/auth";
import { newCustomer, newOrganizer } from "./helpers";

beforeEach(() => {
  freshDb();
});
afterEach(() => {
  vi.unstubAllEnvs();
});

const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const owner = () => signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;

let keyCounter = 0;
const idem = () => `idem-key-${Date.now()}-${++keyCounter}`;

function remaining(ticketTypeId: string) {
  const r = getDb().get<{ quota: number; sold: number; reserved: number }>("select quota, sold, reserved from ticket_types where id = ?", ticketTypeId)!;
  return { ...r, left: r.quota - r.sold - r.reserved };
}

describe("checkout: pricing, server authority and idempotency", () => {
  it("creates a pending order with server prices, 5% fee, manual payment and a held reservation", async () => {
    const user = newCustomer("buyer1@example.com");
    const res = await checkout({ userId: user.id, name: "Buyer One", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }] });
    expect(res.reused).toBe(false);
    expect(res.order.status).toBe("awaiting_payment");
    expect(res.order.subtotal).toBe(700000);
    expect(res.order.discount).toBe(0);
    expect(res.order.platformFee).toBe(35000);
    expect(res.order.total).toBe(735000);
    expect(res.order.items[0]).toMatchObject({ refId: "jts-reg", price: 350000, qty: 2, orgId: "org-aktifkoding" });
    expect(res.payment).toMatchObject({ provider: "manual", status: "pending", amount: 735000 });
    expect(res.payment?.providerRef).toBe(`MANUAL-${res.order.id}`);
    expect(res.payment?.instructions).toContain("735.000");
    expect(remaining("jts-reg").reserved).toBe(2);
    expect(getDb().all("select status from reservations where order_id = ?", res.order.id).map((r) => (r as { status: string }).status)).toEqual(["held"]);
  });

  it("is idempotent per customer key: a retry returns the same order and never double-reserves", async () => {
    const user = newCustomer("buyer2@example.com");
    const key = idem();
    const first = await checkout({ userId: user.id, name: "Buyer Two", email: user.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "jts-vip", qty: 1 }] });
    const before = remaining("jts-vip").reserved;
    const second = await checkout({ userId: user.id, name: "Buyer Two", email: user.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "jts-vip", qty: 1 }] });
    expect(second.reused).toBe(true);
    expect(second.order.id).toBe(first.order.id);
    expect(remaining("jts-vip").reserved).toBe(before);
    expect(getDb().get<{ c: number }>("select count(*) as c from orders where user_id = ?", user.id)!.c).toBe(1);
  });

  it("keeps the same idempotency key isolated between different customers", async () => {
    const a = newCustomer("a@example.com");
    const b = newCustomer("b@example.com");
    const key = idem();
    const first = await checkout({ userId: a.id, name: "Buyer A", email: a.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] });
    const second = await checkout({ userId: b.id, name: "Buyer B", email: b.email, idempotencyKey: key, items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] });
    expect(second.order.id).not.toBe(first.order.id);
  });

  it("applies percent and fixed coupons capped by the server rules", async () => {
    const user = newCustomer("coupon@example.com");
    const pct = await checkout({ userId: user.id, name: "Coupon", email: user.email, idempotencyKey: idem(), couponCode: "hemat10", items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }] });
    expect(pct.order).toMatchObject({ subtotal: 700000, discount: 70000, platformFee: 31500, total: 661500, couponCode: "HEMAT10" });
    const fixed = await checkout({ userId: user.id, name: "Coupon", email: user.email, idempotencyKey: idem(), couponCode: "WELCOME50", items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] });
    expect(fixed.order).toMatchObject({ subtotal: 75000, discount: 50000, platformFee: 1250, total: 26250 });
    await expect(checkout({ userId: user.id, name: "Coupon", email: user.email, idempotencyKey: idem(), couponCode: "NOPE", items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] })).rejects.toBeInstanceOf(CheckoutError);
  });

  it("rejects quantities beyond available stock without creating an order or holding stock", async () => {
    const user = newCustomer("greedy@example.com");
    const before = remaining("jts-vip");
    await expect(checkout({ userId: user.id, name: "Greedy", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-vip", qty: 10 }, { kind: "ticket", refId: "jts-vip", qty: 10 }] })).rejects.toBeInstanceOf(CheckoutError);
    expect(remaining("jts-vip")).toEqual(before);
    expect(getDb().all("select id from orders")).toHaveLength(0);
  });

  it("validates input basics", async () => {
    const user = newCustomer("input@example.com");
    const base = { userId: user.id, name: "Input", email: user.email, items: [{ kind: "ticket" as const, refId: "bdn-reg", qty: 1 }] };
    await expect(checkout({ ...base, idempotencyKey: "short", items: base.items })).rejects.toBeInstanceOf(CheckoutError);
    await expect(checkout({ ...base, idempotencyKey: idem(), name: "X", items: base.items })).rejects.toBeInstanceOf(CheckoutError);
    await expect(checkout({ ...base, idempotencyKey: idem(), items: [] })).rejects.toBeInstanceOf(CheckoutError);
    await expect(checkout({ ...base, idempotencyKey: idem(), items: [{ kind: "product", refId: "p1", qty: 10 }, { kind: "product", refId: "p1", qty: 1 }] })).rejects.toBeInstanceOf(CheckoutError);
  });
});

describe("per-ticket-type inventory", () => {
  it("selling out one event's 'Regular' ticket does not block another event's 'Regular' ticket", async () => {
    const db = getDb();
    const org = owner().id;
    const date = "2027-01-10";
    const a = createEvent("org-aktifkoding", org, { title: "Event Alpha", city: "Jakarta", venue: "A", date, tickets: [{ name: "Regular", price: 100000, quota: 5 }] });
    const b = createEvent("org-aktifkoding", org, { title: "Event Beta", city: "Bandung", venue: "B", date, tickets: [{ name: "Regular", price: 100000, quota: 5 }] });
    const user = newCustomer("inventory@example.com");
    const order = await checkout({ userId: user.id, name: "Inventory Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: a.tickets[0].id, qty: 5 }] });
    confirmManualPayment(order.order.id, admin().id, { db });
    expect(remaining(a.tickets[0].id).left).toBe(0);
    await expect(checkout({ userId: user.id, name: "Inventory Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: a.tickets[0].id, qty: 1 }] })).rejects.toThrow(/tersisa 0/);
    const other = await checkout({ userId: user.id, name: "Inventory Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: b.tickets[0].id, qty: 1 }] });
    expect(other.order.status).toBe("awaiting_payment");
    expect(remaining(b.tickets[0].id).left).toBe(4);
  });

  it("never oversells under concurrent checkout attempts", async () => {
    const db = getDb();
    const org = owner().id;
    const ev = createEvent("org-aktifkoding", org, { title: "Concurrency Test", city: "Jakarta", venue: "X", date: "2027-02-02", tickets: [{ name: "Limited", price: 50000, quota: 3 }] });
    const users = Array.from({ length: 10 }, (_, i) => newCustomer(`race${i}@example.com`, `Racer ${i}`));
    const sqlite = db as unknown as { raw: { prepare(sql: string): { all(): unknown[] } } };
    void sqlite;
    const results = await Promise.allSettled(users.map((u) => checkout({ userId: u.id, name: u.name, email: u.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: ev.tickets[0].id, qty: 1 }] })));
    const ok = results.filter((r) => r.status === "fulfilled");
    const failed = results.filter((r) => r.status === "rejected");
    expect(ok).toHaveLength(3);
    expect(failed).toHaveLength(7);
    expect(remaining(ev.tickets[0].id)).toMatchObject({ sold: 0, reserved: 3 });
    for (const r of failed) expect((r as PromiseRejectedResult).reason).toBeInstanceOf(CheckoutError);
  });

  it("reserves product stock and prevents buying more than available", async () => {
    const db = getDb();
    const before = db.get<{ stock: number; reserved: number }>("select stock, reserved from products where id = 'p4'")!;
    const user = newCustomer("product@example.com");
    await checkout({ userId: user.id, name: "Product Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "product", refId: "p4", qty: 10 }] });
    const after = db.get<{ stock: number; reserved: number }>("select stock, reserved from products where id = 'p4'")!;
    expect(after.reserved).toBe(before.reserved + 10);
    expect(after.stock).toBe(before.stock);
  });
});

describe("hold expiry, cancellation and payment failures release stock", () => {
  it("expires stale orders exactly once and returns held stock", async () => {
    const db = getDb();
    const user = newCustomer("expiry@example.com");
    const order = await checkout({ userId: user.id, name: "Expiry", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-vip", qty: 2 }, { kind: "product", refId: "p4", qty: 3 }] });
    const ttBefore = remaining("jts-vip");
    const future = new Date(Date.now() + 11 * 60_000).toISOString();
    expect(expireStaleOrders(db, future)).toBe(1);
    expect(getOrder(db, order.order.id)?.status).toBe("expired");
    expect(latestPayment(db, order.order.id)?.status).toBe("expired");
    expect(remaining("jts-vip").reserved).toBe(ttBefore.reserved - 2);
    expect(db.get<{ reserved: number }>("select reserved from products where id = 'p4'")!.reserved).toBe(0);
    expect(db.all<{ status: string }>("select status from reservations where order_id = ?", order.order.id).map((r) => r.status)).toEqual(["released", "released"]);
    expect(expireStaleOrders(db, future)).toBe(0);
    // stock is purchasable again
    const again = await checkout({ userId: user.id, name: "Expiry", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-vip", qty: 2 }] });
    expect(again.order.status).toBe("awaiting_payment");
  });

  it("customer cancellation releases the hold and cannot be repeated on a paid order", async () => {
    const db = getDb();
    const user = newCustomer("cancel@example.com");
    const order = await checkout({ userId: user.id, name: "Cancel", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "bdn-reg", qty: 2 }] });
    const reserved = remaining("bdn-reg").reserved;
    const cancelled = cancelUnpaidOrder(db, order.order.id, user.id);
    expect(cancelled.status).toBe("cancelled");
    expect(remaining("bdn-reg").reserved).toBe(reserved - 2);
    expect(cancelUnpaidOrder(db, order.order.id, user.id).status).toBe("cancelled");

    const paid = await checkout({ userId: user.id, name: "Paid", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] });
    db.run("update orders set status = 'paid' where id = ?", paid.order.id);
    expect(() => cancelUnpaidOrder(db, paid.order.id, user.id)).toThrow(/belum dibayar/);
  });

  it("releases reservations and fails the order when the payment provider cannot start", async () => {
    vi.stubEnv("PAYMENT_PROVIDER", "midtrans");
    vi.stubEnv("MIDTRANS_SERVER_KEY", "");
    const db = getDb();
    const user = newCustomer("providerfail@example.com");
    const before = remaining("jts-reg");
    await expect(checkout({ userId: user.id, name: "Provider Fail", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }] })).rejects.toMatchObject({ status: 502 });
    const row = db.get<{ status: string }>("select status from orders where user_id = ?", user.id)!;
    expect(row.status).toBe("failed");
    expect(latestPayment(db, db.get<{ id: string }>("select id from orders where user_id = ?", user.id)!.id)?.status).toBe("failed");
    expect(remaining("jts-reg")).toEqual(before);
  });
});

describe("free orders and catalog", () => {
  it("issues tickets immediately for a zero-total order without a payment provider", async () => {
    const db = getDb();
    const user = newCustomer("free@example.com");
    const res = await checkout({ userId: user.id, name: "Free Ticket", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jff-free", qty: 2 }] });
    expect(res.order).toMatchObject({ total: 0, platformFee: 0, status: "paid" });
    expect(res.payment).toMatchObject({ provider: "free", status: "paid", amount: 0 });
    expect(db.get<{ c: number }>("select count(*) as c from tickets where order_id = ?", res.order.id)!.c).toBe(2);
    expect(remaining("jff-free").reserved).toBe(0);
    expect(remaining("jff-free").sold).toBe(2106);
    expect(db.get<{ c: number }>("select count(*) as c from order_status_history where order_id = ?", res.order.id)!.c).toBe(2);
  });

  it("lets an organizer publish an event and find it in the public catalog", () => {
    const me = owner();
    const ev = createEvent("org-aktifkoding", me.id, { title: "Jakarta Creative Market", category: "Komunitas", city: "Jakarta", venue: "TIM", date: "2027-03-05", tickets: [{ name: "Regular", price: 50000, quota: 40 }, { name: "VIP", price: 150000, quota: 10 }] });
    expect(ev.tickets).toHaveLength(2);
    expect(ev.organizer).toBe("AktifKoding Events");
    expect(getPublicEvent(ev.slug)?.title).toBe("Jakarta Creative Market");
    expect(listPublicEvents().some((e) => e.id === ev.id)).toBe(true);
    expect(getDb().get<{ action: string }>("select action from audit_logs where target_id = ?", ev.id)?.action).toBe("event.created");
  });

  it("validates event creation input", () => {
    const me = owner();
    const base = { title: "Bad Event", city: "Jakarta", venue: "X", date: "2027-01-01", tickets: [{ name: "Reg", price: 1000, quota: 10 }] };
    expect(() => createEvent("org-aktifkoding", me.id, { ...base, title: "No" })).toThrow(/minimal 3/);
    expect(() => createEvent("org-aktifkoding", me.id, { ...base, tickets: [] })).toThrow();
    expect(() => createEvent("org-aktifkoding", me.id, { ...base, tickets: [{ name: "Reg", price: 10.5, quota: 10 }] })).toThrow();
    expect(() => createEvent("org-aktifkoding", me.id, { ...base, date: "05-03-2027" })).toThrow();
    expect(() => createEvent("org-aktifkoding", me.id, { ...base, tickets: [{ name: "A", price: 1, quota: 1 }, { name: "a", price: 1, quota: 1 }] })).toThrow(/unik/);
  });

  it("exposes the seeded event ticket type ids", () => {
    expect(getPublicEvent("jakarta-tech-summit-2026")?.tickets.map((t) => t.id)).toContain("jts-reg");
    expect(eventIdFor("jakarta-tech-summit-2026")).toBe("evt-jakarta-tech-summit-2026");
  });
});

// keep the helper import used (organizer sign-up flow is covered in auth tests)
void newOrganizer;
