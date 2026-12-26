import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb, getDb, nowIso } from "../src/lib/db";
import { checkout, CheckoutError, getOrder, latestPayment, settlePaid } from "../src/lib/commerce";
import { confirmManualPayment, parseProviderAmount, processMidtransWebhook, processXenditWebhook } from "../src/lib/payments";
import { midtransSignature } from "../src/lib/core";
import { signIn } from "../src/lib/auth";
import { eventIdFor } from "../src/lib/seed";
import { newCustomer } from "./helpers";

const MIDTRANS_KEY = "mid-server-test-key";
const XENDIT_TOKEN = "xendit-callback-token-test";

beforeEach(() => {
  freshDb();
  vi.stubEnv("MIDTRANS_SERVER_KEY", MIDTRANS_KEY);
  vi.stubEnv("XENDIT_WEBHOOK_TOKEN", XENDIT_TOKEN);
});
afterEach(() => {
  vi.unstubAllEnvs();
});

let counter = 0;
const idem = () => `pay-idem-${Date.now()}-${++counter}`;
let buyerCounter = 0;
function buyer() {
  return newCustomer(`payer${++buyerCounter}@example.com`, `Payer ${buyerCounter}`);
}
const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const owner = () => signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;

async function pendingOrder(userId: string, email: string, items = [{ kind: "ticket" as const, refId: "jts-reg", qty: 2 }]) {
  return checkout({ userId, name: "Payer Test", email, idempotencyKey: idem(), items });
}

function midtransPayload(order: { id: string; total: number }, over: Record<string, unknown> = {}) {
  const statusCode = String(over.status_code ?? "200");
  const gross = typeof over.gross_amount === "string" ? over.gross_amount : `${order.total}.00`;
  return {
    transaction_status: "settlement", fraud_status: "accept", transaction_id: `tx-${order.id}`, currency: "IDR", ...over,
    order_id: order.id, status_code: statusCode, gross_amount: gross,
    signature_key: midtransSignature(order.id, statusCode, gross, MIDTRANS_KEY),
  };
}

describe("settlePaid", () => {
  it("records an exact, idempotent paid order with one ticket per unit and balanced ledger entries", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const first = settlePaid(getDb(), order.id, { provider: "manual", providerRef: `TRF-${order.id}`, amount: order.total });
    expect(first.outcome).toBe("paid");
    expect(first.order.status).toBe("paid");
    expect(first.order.paidAt).toBeTruthy();
    expect(latestPayment(getDb(), order.id)).toMatchObject({ status: "paid", amount: order.total });
    const tickets = getDb().all<{ token_hash: string; status: string }>("select * from tickets where order_id = ?", order.id);
    expect(tickets).toHaveLength(2);
    for (const t of tickets) expect(t.token_hash).toMatch(/^[0-9a-f]{64}$/);
    expect(getDb().all("select status from reservations where order_id = ?", order.id).map((r) => (r as { status: string }).status)).toEqual(["consumed"]);
    const tt = getDb().get<{ sold: number; reserved: number }>("select sold, reserved from ticket_types where id = 'jts-reg'")!;
    expect(tt.reserved).toBe(0);

    const ledger = getDb().all<{ org_id: string; kind: string; amount: number }>("select org_id, kind, amount from ledger where order_id = ? order by kind", order.id);
    expect(ledger).toEqual([
      { org_id: "org-aktifkoding", kind: "platform_fee", amount: -35000 },
      { org_id: "org-aktifkoding", kind: "sale", amount: 735000 },
    ]);

    const second = settlePaid(getDb(), order.id, { provider: "manual", providerRef: `TRF-${order.id}`, amount: order.total });
    expect(second.outcome).toBe("already_paid");
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(2);
    expect(getDb().get<{ c: number }>("select count(*) as c from ledger where order_id = ?", order.id)!.c).toBe(2);
    expect(getDb().get<{ c: number }>("select count(*) as c from outbox where topic = 'order.paid'")!.c).toBe(1);
  });

  it("rejects an underpayment, overpayment or wrong currency without touching the order", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    expect(() => settlePaid(getDb(), order.id, { provider: "manual", providerRef: "X", amount: order.total - 1 })).toThrow(CheckoutError);
    expect(() => settlePaid(getDb(), order.id, { provider: "manual", providerRef: "X", amount: order.total + 1 })).toThrow(/tidak sama/);
    expect(() => settlePaid(getDb(), order.id, { provider: "manual", providerRef: "X", amount: order.total, currency: "USD" })).toThrow(CheckoutError);
    expect(() => settlePaid(getDb(), order.id, { provider: "manual", providerRef: "X", amount: 7.5 })).toThrow(CheckoutError);
    expect(getOrder(getDb(), order.id)?.status).toBe("awaiting_payment");
    expect(latestPayment(getDb(), order.id)?.status).toBe("pending");
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets")!.c).toBe(0);
  });

  it("allocates discount and fees across organizations with integer rupiah (no lost cents)", async () => {
    const user = buyer();
    const res = await checkout({
      userId: user.id, name: "Multi Org", email: user.email, idempotencyKey: idem(), couponCode: "HEMAT10",
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }, { kind: "product", refId: "p3", qty: 1 }],
    });
    expect(res.order).toMatchObject({ subtotal: 525000, discount: 52500, platformFee: 23625, total: 496125 });
    settlePaid(getDb(), res.order.id, { provider: "manual", providerRef: `TRF-${res.order.id}`, amount: 496125 });
    const ledger = getDb().all<{ org_id: string; kind: string; amount: number }>("select org_id, kind, amount from ledger where order_id = ? order by org_id, kind", res.order.id);
    expect(ledger).toEqual([
      { org_id: "org-aktifkoding", kind: "platform_fee", amount: -15750 },
      { org_id: "org-aktifkoding", kind: "sale", amount: 330750 },
      { org_id: "org-nusalive", kind: "platform_fee", amount: -7875 },
      { org_id: "org-nusalive", kind: "sale", amount: 165375 },
    ]);
    // Model A (buyer-paid fee): sum(sale) === order.total; organizerNet + platformRevenue === order.total
    const gross = ledger.filter((l) => l.kind === "sale").reduce((s, l) => s + l.amount, 0);
    const fees = ledger.filter((l) => l.kind === "platform_fee").reduce((s, l) => s + l.amount, 0);
    expect(gross).toBe(res.order.total);
    expect(-fees).toBe(res.order.platformFee);
    expect(gross + fees).toBe(res.order.subtotal - res.order.discount);
  });

  it("never resurrects an expired order: late payment is recorded for reconciliation", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const db = getDb();
    db.run("update orders set expires_at = ? where id = ?", "2000-01-01T00:00:00.000Z", order.id);
    const late = settlePaid(db, order.id, { provider: "midtrans", providerRef: `late-tx-${order.id}`, amount: order.total });
    expect(late.outcome).toBe("late_paid");
    expect(late.order.status).toBe("awaiting_payment"); // not yet swept; still not paid
    expect(latestPayment(db, order.id)?.status).toBe("late_paid");
    expect(db.get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(0);
    expect(db.all<{ topic: string }>("select topic from outbox where topic = 'payment.reconciliation_required'")).toHaveLength(1);
    // Settling again remains late (never converts to paid)
    expect(settlePaid(db, order.id, { provider: "midtrans", providerRef: `late-tx-${order.id}`, amount: order.total }).outcome).toBe("late_paid");
    expect(getOrder(db, order.id)?.status).toBe("awaiting_payment");
  });

  it("records late payment for orders already expired/cancelled", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const db = getDb();
    db.run("update orders set status = 'cancelled' where id = ?", order.id);
    const res = settlePaid(db, order.id, { provider: "manual", providerRef: `late-${order.id}`, amount: order.total });
    expect(res.outcome).toBe("late_paid");
    expect(res.order.status).toBe("cancelled");
    expect(latestPayment(db, order.id)?.status).toBe("late_paid");
  });
});

describe("manual provider confirmation", () => {
  it("lets only the platform admin confirm a manual transfer and rejects non-manual orders", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    expect(() => confirmManualPayment(order.id, owner().id)).toThrow(/admin platform/);
    const paid = confirmManualPayment(order.id, admin().id);
    expect(paid.status).toBe("paid");
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(2);
    expect(() => confirmManualPayment(order.id, admin().id)).toThrow(/berstatus paid/);

    const user2 = buyer();
    const res = await pendingOrder(user2.id, user2.email);
    getDb().run("update orders set provider = 'midtrans' where id = ?", res.order.id);
    expect(() => confirmManualPayment(res.order.id, admin().id)).toThrow(/bukan pembayaran manual/);
  });
});

describe("Midtrans webhook", () => {
  it("marks an order paid only when the SHA512 signature, amount and currency are valid", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const payload = midtransPayload(order);
    const bad = processMidtransWebhook({ ...payload, signature_key: "0".repeat(128) });
    expect(bad).toMatchObject({ httpStatus: 401, outcome: "invalid_signature" });
    expect(getOrder(getDb(), order.id)?.status).toBe("awaiting_payment");

    const ok = processMidtransWebhook(payload);
    expect(ok).toMatchObject({ httpStatus: 200, outcome: "paid" });
    expect(getOrder(getDb(), order.id)?.status).toBe("paid");
    expect(latestPayment(getDb(), order.id)).toMatchObject({ status: "paid", provider: "midtrans", providerRef: `tx-${order.id}` });

    const dup = processMidtransWebhook(payload);
    expect(dup).toMatchObject({ httpStatus: 200, outcome: "paid", duplicate: true });
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(2);
  });

  it("rejects a signed notification whose amount does not match the order", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const payload = midtransPayload(order, { gross_amount: `${order.total - 1000}.00` });
    const res = processMidtransWebhook(payload);
    expect(res.httpStatus).toBe(200);
    expect(res.outcome).toMatch(/rejected/);
    expect(getOrder(getDb(), order.id)?.status).toBe("awaiting_payment");
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(0);
    expect(getDb().all<{ topic: string }>("select topic from outbox where topic = 'payment.reconciliation_required'")).toHaveLength(1);
  });

  it("ignores pending/challenge notifications, and expires or fails on deny/cancel/expire", async () => {
    const user = buyer();
    const a = await pendingOrder(user.id, user.email);
    expect(processMidtransWebhook(midtransPayload(a.order, { transaction_status: "pending" })).outcome).toBe("ignored_pending");
    expect(processMidtransWebhook(midtransPayload(a.order, { transaction_status: "capture", fraud_status: "challenge", status_code: "201" })).outcome).toBe("ignored_pending");
    expect(getOrder(getDb(), a.order.id)?.status).toBe("awaiting_payment");

    const b = await pendingOrder(user.id, user.email);
    const denied = processMidtransWebhook(midtransPayload(b.order, { transaction_status: "deny", status_code: "202" }));
    expect(denied.outcome).toBe("failed");
    expect(getOrder(getDb(), b.order.id)?.status).toBe("failed");
    const bUnit = getDb().get<{ reserved: number }>("select reserved from ticket_types where id = 'jts-reg'")!;
    expect(bUnit.reserved).toBe(2); // only order A's hold remains

    const c = await pendingOrder(user.id, user.email);
    const expired = processMidtransWebhook(midtransPayload(c.order, { transaction_status: "expire", status_code: "407" }));
    expect(expired.outcome).toBe("expired");
    expect(getOrder(getDb(), c.order.id)?.status).toBe("expired");
  });
});

describe("Xendit webhook", () => {
  const raw = (order: { id: string; total: number }, status = "PAID") => JSON.stringify({ id: "inv-1", external_id: order.id, status, paid_amount: order.total });

  it("requires the callback token or an HMAC signature", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const body = raw(order);
    expect(processXenditWebhook(body, { callbackToken: "wrong" })).toMatchObject({ httpStatus: 401, outcome: "invalid_signature" });
    expect(processXenditWebhook(body, { callbackToken: null, signature: "deadbeef" }).httpStatus).toBe(401);
    expect(getOrder(getDb(), order.id)?.status).toBe("awaiting_payment");

    const ok = processXenditWebhook(body, { callbackToken: XENDIT_TOKEN });
    expect(ok).toMatchObject({ httpStatus: 200, outcome: "paid" });
    expect(getOrder(getDb(), order.id)?.status).toBe("paid");
    const dup = processXenditWebhook(body, { callbackToken: XENDIT_TOKEN });
    expect(dup.duplicate).toBe(true);
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", order.id)!.c).toBe(2);
  });

  it("accepts the HMAC-SHA256 x-signature over the raw body", async () => {
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const body = raw(order);
    const sig = createHmac("sha256", XENDIT_TOKEN).update(body).digest("hex");
    const res = processXenditWebhook(body, { callbackToken: null, signature: sig });
    expect(res.outcome).toBe("paid");
  });

  it("expires the order on EXPIRED and rejects mismatched paid amounts", async () => {
    const user = buyer();
    const a = await pendingOrder(user.id, user.email);
    const bad = processXenditWebhook(raw(a.order).replace(`"paid_amount":${a.order.total}`, `"paid_amount":${a.order.total - 5}`), { callbackToken: XENDIT_TOKEN });
    expect(bad.outcome).toMatch(/rejected/);
    expect(getOrder(getDb(), a.order.id)?.status).toBe("awaiting_payment");

    const b = await pendingOrder(user.id, user.email);
    const exp = processXenditWebhook(raw(b.order, "EXPIRED"), { callbackToken: XENDIT_TOKEN });
    expect(exp.outcome).toBe("expired");
    expect(getOrder(getDb(), b.order.id)?.status).toBe("expired");
  });

  it("fails closed when the Xendit webhook token is not configured", async () => {
    vi.stubEnv("XENDIT_WEBHOOK_TOKEN", "");
    const user = buyer();
    const { order } = await pendingOrder(user.id, user.email);
    const res = processXenditWebhook(raw(order), { callbackToken: "" });
    expect(res.httpStatus).toBe(401);
    expect(getOrder(getDb(), order.id)?.status).toBe("awaiting_payment");
  });
});

describe("provider amount parsing", () => {
  it("accepts integer rupiah with optional .00 decimals and rejects fractions or junk", () => {
    expect(parseProviderAmount("735000.00")).toBe(735000);
    expect(parseProviderAmount("0")).toBe(0);
    expect(parseProviderAmount(15000)).toBe(15000);
    expect(parseProviderAmount("735000.50")).toBeNull();
    expect(parseProviderAmount("1e5")).toBeNull();
    expect(parseProviderAmount("-5")).toBeNull();
    expect(parseProviderAmount("abc")).toBeNull();
    expect(parseProviderAmount(10.5)).toBeNull();
    expect(parseProviderAmount(null)).toBeNull();
  });
});

// referenced to keep helpers meaningful in isolation
void [nowIso, eventIdFor];
