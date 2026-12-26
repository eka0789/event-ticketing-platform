import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { checkout, getOrder, latestPayment, settlePaid } from "../src/lib/commerce";
import { listRefunds, RefundError, requestRefund, reviewRefund } from "../src/lib/refunds";
import { orgFinance, orgOrders, platformSummary, settlementLines, auditLogs, dispatchOutbox, outboxPending } from "../src/lib/reporting";
import { ticketsForOrder, validateAndCheckin } from "../src/lib/tickets";
import { signIn } from "../src/lib/auth";
import { newCustomer } from "./helpers";

beforeEach(() => {
  freshDb();
});

let counter = 0;
const idem = () => `refund-idem-${Date.now()}-${++counter}`;
const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const staff = () => signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;

async function paidMultiOrgOrder(userId: string, email: string) {
  const res = await checkout({
    userId, name: "Refund Buyer", email, idempotencyKey: idem(), couponCode: "HEMAT10",
    items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }, { kind: "product", refId: "p3", qty: 1 }],
  });
  settlePaid(getDb(), res.order.id, { provider: "manual", providerRef: `TRF-${res.order.id}`, amount: res.order.total });
  return res.order;
}

function ledgerFor(orderId: string) {
  return getDb().all<{ org_id: string; kind: string; amount: number }>("select org_id, kind, amount from ledger where order_id = ? order by rowid", orderId);
}

describe("refund request", () => {
  it("lets the buyer request a full refund and moves the order to refund_pending", async () => {
    const user = newCustomer("refund1@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    const refund = requestRefund({ orderId: order.id, userId: user.id, reason: "Berhalangan hadir" });
    expect(refund).toMatchObject({ orderId: order.id, requestedBy: user.id, amount: 496125, status: "requested", reason: "Berhalangan hadir", providerRef: null });
    expect(getOrder(getDb(), order.id)?.status).toBe("refund_pending");
    const history = getDb().all<{ from_status: string; to_status: string }>("select from_status, to_status from order_status_history where order_id = ? order by rowid", order.id);
    expect(history.map((h) => `${h.from_status}->${h.to_status}`)).toEqual(["pending->awaiting_payment", "awaiting_payment->paid", "paid->refund_pending"]);
    expect(getDb().get<{ c: number }>("select count(*) as c from outbox where topic = 'refund.requested'")!.c).toBe(1);
    expect(listRefunds(getDb(), { userId: user.id })).toHaveLength(1);
    expect(listRefunds(getDb(), { userId: admin().id })).toHaveLength(0);
  });

  it("rejects refunds on another user's order, unpaid orders, free orders and duplicate requests", async () => {
    const user = newCustomer("refund2@example.com");
    const other = newCustomer("other@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    expect(() => requestRefund({ orderId: order.id, userId: other.id })).toThrow(RefundError);
    expect(() => requestRefund({ orderId: order.id, userId: other.id })).toThrow(/tidak ditemukan/);

    const unpaid = await checkout({ userId: user.id, name: "Unpaid", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }] });
    expect(() => requestRefund({ orderId: unpaid.order.id, userId: user.id })).toThrow(/paid/);
    const free = await checkout({ userId: user.id, name: "Free", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jff-free", qty: 1 }] });
    expect(() => requestRefund({ orderId: free.order.id, userId: user.id })).toThrow(/gratis/);

    requestRefund({ orderId: order.id, userId: user.id });
    expect(() => requestRefund({ orderId: order.id, userId: user.id })).toThrow(/Sudah ada/);
    expect(getOrder(getDb(), order.id)?.status).toBe("refund_pending");
  });

  it("forbids a refund once any ticket has been checked in", async () => {
    const user = newCustomer("refund3@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    const ticket = ticketsForOrder(order.id)[0];
    expect(validateAndCheckin({ token: ticket.token, staffUserId: staff().id }).result).toBe("VALID");
    expect(() => requestRefund({ orderId: order.id, userId: user.id })).toThrow(/check-in/);
    expect(getOrder(getDb(), order.id)?.status).toBe("paid");
  });
});

describe("refund review workflow and ledger reversal", () => {
  it("approve then execute (manual) refunds the tickets, payment and ledger exactly once", async () => {
    const user = newCustomer("refund4@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    const adminId = admin().id;
    const before = ledgerFor(order.id);
    expect(before).toEqual([
      { org_id: "org-aktifkoding", kind: "sale", amount: 330750 },
      { org_id: "org-aktifkoding", kind: "platform_fee", amount: -15750 },
      { org_id: "org-nusalive", kind: "sale", amount: 165375 },
      { org_id: "org-nusalive", kind: "platform_fee", amount: -7875 },
    ]);

    const req = requestRefund({ orderId: order.id, userId: user.id, reason: "Sakit" });
    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "execute" })).toThrow(/Setujui|setujui/);
    const approved = reviewRefund({ refundId: req.id, adminUserId: adminId, action: "approve" });
    expect(approved.status).toBe("approved");
    expect(getOrder(getDb(), order.id)?.status).toBe("refund_pending");

    const done = reviewRefund({ refundId: req.id, adminUserId: adminId, action: "execute" });
    expect(done.status).toBe("succeeded");
    expect(done.providerRef).toBe(`MANUAL-REFUND-${req.id}`);
    expect(getOrder(getDb(), order.id)?.status).toBe("refunded");
    expect(latestPayment(getDb(), order.id)?.status).toBe("refunded");
    const tickets = getDb().all<{ status: string }>("select status from tickets where order_id = ?", order.id);
    expect(tickets).toEqual([{ status: "refunded" }]);
    expect(ticketsForOrder(order.id)[0].status).toBe("refunded");
    expect(validateAndCheckin({ token: ticketsForOrder(order.id)[0].token, staffUserId: adminId }).result).toBe("REFUNDED");

    expect(ledgerFor(order.id).slice(before.length)).toEqual([
      { org_id: "org-aktifkoding", kind: "refund", amount: -330750 },
      { org_id: "org-aktifkoding", kind: "refund_fee_return", amount: 15750 },
      { org_id: "org-nusalive", kind: "refund", amount: -165375 },
      { org_id: "org-nusalive", kind: "refund_fee_return", amount: 7875 },
    ]);
    expect(orgFinance(getDb(), "org-aktifkoding")).toEqual({ grossSales: 330750, platformFees: 15750, refunds: 330750, feeReturns: 15750, net: 0, paidOrders: 1 });
    expect(orgFinance(getDb(), "org-nusalive")).toEqual({ grossSales: 165375, platformFees: 7875, refunds: 165375, feeReturns: 7875, net: 0, paidOrders: 1 });
    const p = platformSummary(getDb());
    expect(p).toMatchObject({ grossSales: 496125, feesCollected: 23625, feeReturns: 23625, refunds: 496125, platformRevenue: 0, organizerNet: 0, pendingRefunds: 0 });
    expect(getDb().get<{ c: number }>("select count(*) as c from outbox where topic = 'refund.succeeded'")!.c).toBe(1);

    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "execute" })).toThrow(RefundError);
    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "approve" })).toThrow(RefundError);
    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "reject" })).toThrow(RefundError);
    expect(ledgerFor(order.id)).toHaveLength(before.length + 4);

    const actions = auditLogs(getDb(), 200).map((l) => l.action);
    expect(actions).toEqual(expect.arrayContaining(["refund.requested", "refund.approved", "refund.succeeded"]));
  });

  it("reject returns the order to paid so the buyer can request again later", async () => {
    const user = newCustomer("refund5@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    const adminId = admin().id;
    const req = requestRefund({ orderId: order.id, userId: user.id });
    const rejected = reviewRefund({ refundId: req.id, adminUserId: adminId, action: "reject" });
    expect(rejected.status).toBe("rejected");
    expect(getOrder(getDb(), order.id)?.status).toBe("paid");
    expect(ledgerFor(order.id)).toHaveLength(4);
    expect(getDb().get<{ c: number }>("select count(*) as c from outbox where topic = 'refund.rejected'")!.c).toBe(1);
    // rejected refund cannot be executed or rejected again
    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "execute" })).toThrow(RefundError);
    // buyer can file a fresh request
    const second = requestRefund({ orderId: order.id, userId: user.id, reason: "Ajukan ulang" });
    expect(second.id).not.toBe(req.id);
    expect(getOrder(getDb(), order.id)?.status).toBe("refund_pending");
    // approving then rejecting also restores the order
    const approved = reviewRefund({ refundId: second.id, adminUserId: adminId, action: "approve" });
    expect(approved.status).toBe("approved");
    const rejected2 = reviewRefund({ refundId: second.id, adminUserId: adminId, action: "reject" });
    expect(rejected2.status).toBe("rejected");
    expect(getOrder(getDb(), order.id)?.status).toBe("paid");
  });

  it("never fakes an automatic provider refund: Midtrans/Xendit must be refunded in the provider dashboard and recorded", async () => {
    const user = newCustomer("refund6@example.com");
    const res = await checkout({ userId: user.id, name: "Provider Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }] });
    settlePaid(getDb(), res.order.id, { provider: "midtrans", providerRef: `tx-${res.order.id}`, amount: res.order.total });
    const adminId = admin().id;
    const req = requestRefund({ orderId: res.order.id, userId: user.id });
    reviewRefund({ refundId: req.id, adminUserId: adminId, action: "approve" });

    let err: unknown;
    try {
      reviewRefund({ refundId: req.id, adminUserId: adminId, action: "execute" });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(RefundError);
    expect((err as RefundError).status).toBe(501);
    expect(getOrder(getDb(), res.order.id)?.status).toBe("refund_pending");
    expect(latestPayment(getDb(), res.order.id)?.status).toBe("paid");
    expect(ledgerFor(res.order.id)).toHaveLength(2);

    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "mark_succeeded" })).toThrow(/referensi/);
    const recorded = reviewRefund({ refundId: req.id, adminUserId: adminId, action: "mark_succeeded", providerRef: "midtrans-refund-123" });
    expect(recorded).toMatchObject({ status: "succeeded", providerRef: "midtrans-refund-123" });
    expect(getOrder(getDb(), res.order.id)?.status).toBe("refunded");
    expect(latestPayment(getDb(), res.order.id)?.status).toBe("refunded");
    expect(ledgerFor(res.order.id).slice(2)).toEqual([
      { org_id: "org-aktifkoding", kind: "refund", amount: -735000 },
      { org_id: "org-aktifkoding", kind: "refund_fee_return", amount: 35000 },
    ]);
    expect(orgFinance(getDb(), "org-aktifkoding")).toMatchObject({ net: 0, refunds: 735000, feeReturns: 35000 });
  });

  it("rejects an unknown refund or unknown action", async () => {
    const adminId = admin().id;
    expect(() => reviewRefund({ refundId: "REF-NOPE", adminUserId: adminId, action: "approve" })).toThrow(/tidak ditemukan/);
    const user = newCustomer("refund7@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    const req = requestRefund({ orderId: order.id, userId: user.id });
    expect(() => reviewRefund({ refundId: req.id, adminUserId: adminId, action: "bogus" as never })).toThrow(/tidak dikenal/);
  });
});

describe("organizer and platform reporting", () => {
  it("derives settlement lines and finance summaries only from the ledger, per organization", async () => {
    const db = getDb();
    const a = newCustomer("report-a@example.com");
    const b = newCustomer("report-b@example.com");
    const orderA = await paidMultiOrgOrder(a.id, a.email);
    const orderB = await checkout({ userId: b.id, name: "Buyer B", email: b.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "ws-reg", qty: 1 }] });
    settlePaid(db, orderB.order.id, { provider: "manual", providerRef: `TRF-${orderB.order.id}`, amount: orderB.order.total });

    const finance = orgFinance(db, "org-aktifkoding");
    // Model A: orderA share gross 330750, fee 15750, net 315000; orderB gross 523950, fee 24950, net 499000.
    expect(finance).toEqual({ grossSales: 854700, platformFees: 40700, refunds: 0, feeReturns: 0, net: 814000, paidOrders: 2 });

    const lines = settlementLines(db, "org-aktifkoding");
    expect(lines).toHaveLength(2);
    const lineA = lines.find((l) => l.orderId === orderA.id)!;
    expect(lineA).toMatchObject({ sales: 330750, platformFees: 15750, refunds: 0, feeReturns: 0, net: 315000 });
    const lineB = lines.find((l) => l.orderId === orderB.order.id)!;
    expect(lineB).toMatchObject({ sales: 523950, platformFees: 24950, refunds: 0, feeReturns: 0, net: 499000 });
    // org-nusalive has no paid orders beyond its p3 share of orderA
    expect(orgFinance(db, "org-nusalive")).toEqual({ grossSales: 165375, platformFees: 7875, refunds: 0, feeReturns: 0, net: 157500, paidOrders: 1 });
    // org-runid had no sales
    expect(orgFinance(db, "org-runid")).toEqual({ grossSales: 0, platformFees: 0, refunds: 0, feeReturns: 0, net: 0, paidOrders: 0 });

    // orgOrders is tenant scoped: org-runid sees none of these orders
    expect(orgOrders(db, "org-aktifkoding").map((o) => o.id).sort()).toEqual([orderA.id, orderB.order.id].sort());
    expect(orgOrders(db, "org-runid")).toHaveLength(0);
    expect(orgOrders(db, "org-nusalive").map((o) => o.id)).toEqual([orderA.id]);

    const p = platformSummary(db);
    expect(p).toMatchObject({ grossSales: 1020075, feesCollected: 48575, platformRevenue: 48575, organizerNet: 971500, paidOrders: 2, ticketsIssued: 2, checkedIn: 0 });
    expect(p.platformRevenue + p.organizerNet).toBe(orderA.total + orderB.order.total);
    expect(p.users).toBeGreaterThanOrEqual(7);
  });

  it("tracks ticket counts in platform summary and dispatches pending outbox rows once", async () => {
    const db = getDb();
    const user = newCustomer("report-ticket@example.com");
    const order = await paidMultiOrgOrder(user.id, user.email);
    validateAndCheckin({ token: ticketsForOrder(order.id)[0].token, staffUserId: staff().id });
    const p = platformSummary(db);
    expect(p).toMatchObject({ ticketsIssued: 1, checkedIn: 1, paidOrders: 1 });

    const pendingBefore = outboxPending(db).filter((o) => o.status === "pending").length;
    expect(pendingBefore).toBeGreaterThanOrEqual(1);
    expect(dispatchOutbox(db)).toBe(pendingBefore);
    expect(outboxPending(db).filter((o) => o.status === "pending")).toHaveLength(0);
    expect(dispatchOutbox(db)).toBe(0);
  });
});
