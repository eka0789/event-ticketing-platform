import { createHmac, randomUUID, timingSafeEqual } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { CheckoutError, expireStaleOrders, getOrder, latestPayment, releaseCouponRedemption, settlePaid, type OrderView } from "./commerce";
import { verifyMidtrans } from "./core";
import { audit, enqueueOutbox, isPlatformAdmin } from "./rbac";

export type WebhookOutcome = {
  httpStatus: number;
  outcome: string;
  duplicate?: boolean;
  order?: OrderView | null;
  error?: string;
};

/** Parse provider money strings like "849555.00" into integer rupiah; reject fractions or junk. */
export function parseProviderAmount(value: unknown): number | null {
  if (typeof value === "number") return Number.isInteger(value) && value >= 0 ? value : null;
  if (typeof value !== "string") return null;
  const m = /^(\d+)(?:\.0+)?$/.exec(value.trim());
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isSafeInteger(n) ? n : null;
}

function safeEqual(a: string, b: string): boolean {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && timingSafeEqual(x, y);
}

function expireOrFailOrder(db: AppDb, orderId: string, target: "expired" | "failed", reason: string, now: string): string {
  return db.tx(() => {
    const order = db.get<{ id: string; status: string; coupon_code: string | null }>("select id, status, coupon_code from orders where id = ?", orderId);
    if (!order) return "order_not_found";
    if (order.status !== "awaiting_payment" && order.status !== "pending") return `ignored_status_${order.status}`;
    const held = db.all<{ id: string; kind: "ticket" | "product"; ref_id: string; qty: number }>("select id, kind, ref_id, qty from reservations where order_id = ? and status = 'held'", orderId);
    for (const r of held) {
      if (r.kind === "ticket") db.run("update ticket_types set reserved = reserved - ? where id = ?", r.qty, r.ref_id);
      else db.run("update products set reserved = reserved - ? where id = ?", r.qty, r.ref_id);
      db.run("update reservations set status = 'released' where id = ?", r.id);
    }
    releaseCouponRedemption(db, order.coupon_code);
    db.run("update payments set status = ?, updated_at = ? where order_id = ? and status = 'pending'", target === "expired" ? "expired" : "failed", now, orderId);
    db.run("update orders set status = ?, updated_at = ? where id = ?", target, now, orderId);
    db.run("insert into order_status_history (id, order_id, from_status, to_status, actor_user_id, actor_role, reason, created_at) values (?, ?, ?, ?, null, 'system', ?, ?)", randomUUID(), orderId, order.status, target, reason, now);
    audit(db, { action: `order.${target}`, targetType: "order", targetId: orderId, meta: { reason } });
    return target;
  });
}

function recordWebhook(db: AppDb, provider: string, eventId: string, orderId: string | null, outcome: string, payload: unknown, now: string) {
  db.run("insert into webhook_events (id, provider, event_id, order_id, outcome, payload, received_at) values (?, ?, ?, ?, ?, ?, ?)", randomUUID(), provider, eventId, orderId, outcome, JSON.stringify(payload), now);
}

function existingWebhook(db: AppDb, provider: string, eventId: string) {
  return db.get<{ outcome: string }>("select outcome from webhook_events where provider = ? and event_id = ?", provider, eventId);
}

/** Midtrans HTTP notification: SHA512 signature over order_id + status_code + gross_amount + server key. */
export function processMidtransWebhook(payload: Record<string, unknown>, opts: { db?: AppDb; now?: string } = {}): WebhookOutcome {
  if (!payload || typeof payload !== "object" || Array.isArray(payload)) {
    return { httpStatus: 400, outcome: "bad_payload", error: "Payload tidak valid" };
  }
  const db = opts.db ?? getDb();
  const now = opts.now ?? nowIso();
  const serverKey = process.env.MIDTRANS_SERVER_KEY ?? "";
  const orderId = typeof payload.order_id === "string" ? payload.order_id : "";
  const statusCode = typeof payload.status_code === "string" ? payload.status_code : String(payload.status_code ?? "");
  const gross = typeof payload.gross_amount === "string" ? payload.gross_amount : String(payload.gross_amount ?? "");
  const signature = typeof payload.signature_key === "string" ? payload.signature_key : "";
  if (!orderId || !signature) return { httpStatus: 400, outcome: "bad_payload", error: "Payload tidak lengkap" };
  if (!verifyMidtrans({ order_id: orderId, status_code: statusCode, gross_amount: gross, signature_key: signature }, serverKey)) {
    return { httpStatus: 401, outcome: "invalid_signature", error: "Signature tidak valid" };
  }
  const txStatus = String(payload.transaction_status ?? "");
  const fraud = String(payload.fraud_status ?? "");
  const txId = String(payload.transaction_id ?? orderId);
  const eventId = `${txId}:${txStatus}:${statusCode}:${fraud}`;
  const amount = parseProviderAmount(gross);
  const currency = String(payload.currency ?? "IDR").toUpperCase();

  return db.tx(() => {
    const prev = existingWebhook(db, "midtrans", eventId);
    if (prev) return { httpStatus: 200, outcome: prev.outcome, duplicate: true, order: getOrder(db, orderId) };

    let outcome: string;
    if (txStatus === "settlement" || (txStatus === "capture" && fraud === "accept")) {
      if (amount === null) outcome = "invalid_amount";
      else {
        try {
          outcome = settlePaid(db, orderId, { provider: "midtrans", providerRef: txId, amount, currency, actorRole: "system", now }).outcome;
        } catch (err) {
          outcome = err instanceof CheckoutError ? `rejected: ${err.message}` : "error";
        }
      }
    } else if (txStatus === "expire") {
      outcome = expireOrFailOrder(db, orderId, "expired", "Kedaluwarsa menurut Midtrans", now);
    } else if (txStatus === "deny" || txStatus === "cancel" || txStatus === "failure") {
      outcome = expireOrFailOrder(db, orderId, "failed", `Pembayaran gagal menurut Midtrans (${txStatus})`, now);
    } else {
      outcome = "ignored_pending";
    }
    recordWebhook(db, "midtrans", eventId, orderId, outcome, payload, now);
    if (outcome.startsWith("rejected") || outcome === "invalid_amount") {
      audit(db, { action: "payment.webhook_rejected", targetType: "order", targetId: orderId, meta: { provider: "midtrans", outcome } });
      enqueueOutbox(db, "payment.reconciliation_required", { orderId, provider: "midtrans", outcome });
    }
    return { httpStatus: 200, outcome, order: getOrder(db, orderId) };
  });
}

/** Xendit invoice callback. Verified with the `x-callback-token` header (or an HMAC-SHA256
 *  `x-signature` over the raw body, both keyed by XENDIT_WEBHOOK_TOKEN). */
export function processXenditWebhook(rawBody: string, headers: { callbackToken?: string | null; signature?: string | null }, opts: { db?: AppDb; now?: string } = {}): WebhookOutcome {
  const db = opts.db ?? getDb();
  const now = opts.now ?? nowIso();
  const token = process.env.XENDIT_WEBHOOK_TOKEN ?? "";
  if (!token) return { httpStatus: 401, outcome: "not_configured", error: "Webhook Xendit belum dikonfigurasi" };
  const callbackOk = !!headers.callbackToken && safeEqual(headers.callbackToken, token);
  const expectedHmac = createHmac("sha256", token).update(rawBody, "utf8").digest("hex");
  const hmacOk = !!headers.signature && safeEqual(headers.signature, expectedHmac);
  if (!callbackOk && !hmacOk) return { httpStatus: 401, outcome: "invalid_signature", error: "Token callback tidak valid" };

  let payload: Record<string, unknown>;
  try {
    const parsed = JSON.parse(rawBody) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
      return { httpStatus: 400, outcome: "bad_payload", error: "Payload tidak valid" };
    }
    payload = parsed as Record<string, unknown>;
  } catch {
    return { httpStatus: 400, outcome: "bad_payload", error: "Body bukan JSON" };
  }
  const orderId = typeof payload.external_id === "string" ? payload.external_id : "";
  const invoiceId = typeof payload.id === "string" ? payload.id : "";
  const status = String(payload.status ?? "").toUpperCase();
  if (!orderId || !invoiceId) return { httpStatus: 400, outcome: "bad_payload", error: "Payload tidak lengkap" };
  const eventId = `${invoiceId}:${status}`;
  const amount = parseProviderAmount(payload.paid_amount ?? payload.amount);
  const currency = String(payload.currency ?? "IDR").toUpperCase();

  return db.tx(() => {
    const prev = existingWebhook(db, "xendit", eventId);
    if (prev) return { httpStatus: 200, outcome: prev.outcome, duplicate: true, order: getOrder(db, orderId) };
    let outcome: string;
    if (status === "PAID" || status === "SETTLED") {
      if (amount === null) outcome = "invalid_amount";
      else {
        try {
          outcome = settlePaid(db, orderId, { provider: "xendit", providerRef: invoiceId, amount, currency, actorRole: "system", now }).outcome;
        } catch (err) {
          outcome = err instanceof CheckoutError ? `rejected: ${err.message}` : "error";
        }
      }
    } else if (status === "EXPIRED") {
      outcome = expireOrFailOrder(db, orderId, "expired", "Kedaluwarsa menurut Xendit", now);
    } else {
      outcome = "ignored_pending";
    }
    recordWebhook(db, "xendit", eventId, orderId, outcome, payload, now);
    if (outcome.startsWith("rejected") || outcome === "invalid_amount") {
      audit(db, { action: "payment.webhook_rejected", targetType: "order", targetId: orderId, meta: { provider: "xendit", outcome } });
      enqueueOutbox(db, "payment.reconciliation_required", { orderId, provider: "xendit", outcome });
    }
    return { httpStatus: 200, outcome, order: getOrder(db, orderId) };
  });
}

/** Admin reconciliation for manual bank/VA transfers: only a platform admin may confirm that the
 *  funds arrived, and only for orders whose active payment is the manual provider. */
export function confirmManualPayment(orderId: string, adminUserId: string, opts: { db?: AppDb; now?: string } = {}): OrderView {
  const db = opts.db ?? getDb();
  const now = opts.now ?? nowIso();
  return db.tx(() => {
    const order = db.get<{ id: string; status: string; total: number; provider: string | null; currency: string }>("select id, status, total, provider, currency from orders where id = ?", orderId);
    if (!order) throw new CheckoutError("Order tidak ditemukan", 404);
    if (!isPlatformAdmin(db, adminUserId)) throw new CheckoutError("Hanya admin platform yang dapat mengonfirmasi transfer manual", 403);
    const pay = latestPayment(db, orderId);
    if (order.provider !== "manual" || !pay || pay.provider !== "manual") throw new CheckoutError("Order ini bukan pembayaran manual");
    if (order.status !== "awaiting_payment") throw new CheckoutError(`Order berstatus ${order.status}, tidak bisa dikonfirmasi manual`);
    if (order.total <= 0) throw new CheckoutError("Order gratis tidak memerlukan konfirmasi manual");
    const res = settlePaid(db, orderId, { provider: "manual", providerRef: pay.providerRef, amount: order.total, currency: order.currency, actorUserId: adminUserId, actorRole: "platform_admin", now });
    if (res.outcome === "late_paid") {
      throw new CheckoutError("Batas waktu pembayaran order telah lewat; dana dicatat sebagai late_paid untuk rekonsiliasi manual", 409);
    }
    audit(db, { actorUserId: adminUserId, actorRole: "platform_admin", action: "payment.manual_confirmed", targetType: "order", targetId: orderId, meta: { amount: order.total } });
    return res.order;
  });
}

export function runMaintenance(opts: { db?: AppDb; now?: string } = {}) {
  const db = opts.db ?? getDb();
  return db.tx(() => ({ expiredOrders: expireStaleOrders(db, opts.now ?? nowIso()) }));
}
