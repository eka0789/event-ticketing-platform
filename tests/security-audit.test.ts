import { createHmac } from "crypto";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { cancelUnpaidOrder, checkout, expireStaleOrders, settlePaid } from "../src/lib/commerce";
import { Inventory } from "../src/lib/core";
import { confirmManualPayment, processMidtransWebhook, processXenditWebhook } from "../src/lib/payments";
import { checkRateLimit, resetRateLimits } from "../src/lib/rate-limit";
import { requestRefund } from "../src/lib/refunds";
import { orgOrders } from "../src/lib/reporting";
import { TicketAuthError, ticketsForOrder, validateAndCheckin } from "../src/lib/tickets";
import { signIn } from "../src/lib/auth";
import { eventIdFor } from "../src/lib/seed";
import { newCustomer } from "./helpers";

beforeEach(() => {
  freshDb();
  resetRateLimits();
  vi.stubEnv("MIDTRANS_SERVER_KEY", "mid-test-key");
  vi.stubEnv("XENDIT_WEBHOOK_TOKEN", "xendit-test-token");
});

afterEach(() => {
  vi.unstubAllEnvs();
});

let counter = 0;
const idem = () => `sec-idem-${Date.now()}-${++counter}`;
const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const staff = () => signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;

describe("security & correctness regression guards", () => {
  it("enforces sliding-window rate limits", () => {
    const key = "sign-in:127.0.0.1:test@example.com";
    expect(checkRateLimit(key, { limit: 2, windowMs: 60_000, now: 1000 }).ok).toBe(true);
    expect(checkRateLimit(key, { limit: 2, windowMs: 60_000, now: 1001 }).ok).toBe(true);
    const blocked = checkRateLimit(key, { limit: 2, windowMs: 60_000, now: 1002 });
    expect(blocked.ok).toBe(false);
    expect(blocked.retryAfterSec).toBeGreaterThan(0);
    expect(checkRateLimit(key, { limit: 2, windowMs: 60_000, now: 61_001 }).ok).toBe(true);
  });

  it("blocks check-in while order is refund_pending and checks event auth before token lookup", async () => {
    const buyer = newCustomer("refund-block@example.com");
    const outsider = newCustomer("outsider@example.com");
    const res = await checkout({
      userId: buyer.id,
      name: "Buyer",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }],
    });
    settlePaid(getDb(), res.order.id, { provider: "manual", providerRef: `TRF-${res.order.id}`, amount: res.order.total });
    const ticket = ticketsForOrder(res.order.id)[0];

    expect(() =>
      validateAndCheckin({ token: "not-a-valid-token", eventId: eventIdFor("jakarta-tech-summit-2026"), staffUserId: outsider.id })
    ).toThrow(TicketAuthError);

    requestRefund({ orderId: res.order.id, userId: buyer.id, reason: "Tidak jadi hadir" });
    expect(
      validateAndCheckin({ token: ticket.token, eventId: eventIdFor("jakarta-tech-summit-2026"), staffUserId: staff().id }).result
    ).toBe("REFUNDED");
  });

  it("isolates multi-org orders inside orgOrders()", async () => {
    const buyer = newCustomer("multi-org@example.com");
    const res = await checkout({
      userId: buyer.id,
      name: "Multi Org",
      email: buyer.email,
      idempotencyKey: idem(),
      couponCode: "HEMAT10",
      items: [
        { kind: "ticket", refId: "jts-reg", qty: 1 },
        { kind: "product", refId: "p3", qty: 1 },
      ],
    });

    const aktif = orgOrders(getDb(), "org-aktifkoding").find((o) => o.id === res.order.id)!;
    const nusa = orgOrders(getDb(), "org-nusalive").find((o) => o.id === res.order.id)!;

    expect(aktif.items.every((i) => i.orgId === "org-aktifkoding")).toBe(true);
    expect(nusa.items.every((i) => i.orgId === "org-nusalive")).toBe(true);
    expect(aktif.subtotal + nusa.subtotal).toBe(res.order.subtotal);
    expect(aktif.discount + nusa.discount).toBe(res.order.discount);
    expect(aktif.platformFee + nusa.platformFee).toBe(res.order.platformFee);
    expect(aktif.total + nusa.total).toBe(res.order.total);
  });

  it("rejects confirmManualPayment on expired holds as 409 late_paid without false audit", async () => {
    const buyer = newCustomer("late-manual@example.com");
    const res = await checkout({
      userId: buyer.id,
      name: "Late",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }],
    });
    const afterExpiry = new Date(Date.now() + 15 * 60_000).toISOString();
    expect(() => confirmManualPayment(res.order.id, admin().id, { now: afterExpiry })).toThrow(/late_paid/);
    const confirmedAudit = getDb().get<{ c: number }>(
      "select count(*) as c from audit_logs where target_id = ? and action = 'payment.manual_confirmed'",
      res.order.id
    )!;
    expect(confirmedAudit.c).toBe(0);
  });

  it("rejects non-object webhook payloads and non-IDR Xendit currency", async () => {
    expect(processMidtransWebhook(null as unknown as Record<string, unknown>).httpStatus).toBe(400);
    expect(processMidtransWebhook([] as unknown as Record<string, unknown>).httpStatus).toBe(400);

    const token = "xendit-test-token";
    const nullSig = createHmac("sha256", token).update("null", "utf8").digest("hex");
    expect(processXenditWebhook("null", { signature: nullSig }).httpStatus).toBe(400);

    const buyer = newCustomer("xendit-usd@example.com");
    const res = await checkout({
      userId: buyer.id,
      name: "USD Test",
      email: buyer.email,
      idempotencyKey: idem(),
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }],
    });
    const raw = JSON.stringify({
      id: "inv-usd-1",
      external_id: res.order.id,
      status: "PAID",
      paid_amount: res.order.total,
      currency: "USD",
    });
    const outcome = processXenditWebhook(raw, { callbackToken: token });
    expect(outcome.outcome).toContain("rejected");
    expect(outcome.order?.status).toBe("awaiting_payment");
  });

  it("restores coupon redemptions when unpaid orders are cancelled or expired", async () => {
    const db = getDb();
    const buyer = newCustomer("coupon-release@example.com");
    const before = db.get<{ redemptions: number }>("select redemptions from coupons where code = 'WELCOME50'")!.redemptions;

    const cancelledOrder = await checkout({
      userId: buyer.id,
      name: "Coupon Cancel",
      email: buyer.email,
      idempotencyKey: idem(),
      couponCode: "WELCOME50",
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }],
    });
    expect(db.get<{ redemptions: number }>("select redemptions from coupons where code = 'WELCOME50'")!.redemptions).toBe(before + 1);
    cancelUnpaidOrder(db, cancelledOrder.order.id, buyer.id);
    expect(db.get<{ redemptions: number }>("select redemptions from coupons where code = 'WELCOME50'")!.redemptions).toBe(before);

    await checkout({
      userId: buyer.id,
      name: "Coupon Expire",
      email: buyer.email,
      idempotencyKey: idem(),
      couponCode: "WELCOME50",
      items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }],
    });
    expect(db.get<{ redemptions: number }>("select redemptions from coupons where code = 'WELCOME50'")!.redemptions).toBe(before + 1);
    expireStaleOrders(db, new Date(Date.now() + 15 * 60_000).toISOString());
    expect(db.get<{ redemptions: number }>("select redemptions from coupons where code = 'WELCOME50'")!.redemptions).toBe(before);
  });

  it("rejects committing an expired Inventory hold", () => {
    const inv = new Inventory({ vip: 5 });
    const holdId = inv.reserve("vip", 2, 1000, 10_000);
    expect(() => inv.commit(holdId, 11_000)).toThrow(/kedaluwarsa/);
    expect(inv.available("vip", 11_000)).toBe(5);
  });
});
