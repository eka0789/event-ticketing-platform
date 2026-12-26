import { randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { allocate, type Coupon, type OrderStatus } from "./core";
import { ticketTokenHash } from "./tokens";
import { configuredProviderName, providerFor, type ProviderName } from "./providers";
import { audit, enqueueOutbox } from "./rbac";

export class CheckoutError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export type OrderItemView = { id: string; kind: "ticket" | "product"; refId: string; orgId: string; eventId: string | null; name: string; price: number; qty: number; lineTotal: number };
export type OrderHistoryView = { from: string | null; to: string; actorRole: string; reason: string; createdAt: string };
export type OrderView = {
  id: string; userId: string; email: string; name: string; status: OrderStatus;
  subtotal: number; discount: number; platformFee: number; total: number; currency: string;
  couponCode: string | null; idempotencyKey: string; provider: string | null; providerRef: string | null;
  createdAt: string; updatedAt: string; paidAt: string | null; expiresAt: string | null;
  items: OrderItemView[]; history: OrderHistoryView[];
};
export type PaymentView = { id: string; orderId: string; provider: string; providerRef: string; amount: number; currency: string; status: string; instructions: string | null; redirectUrl: string | null; createdAt: string; updatedAt: string };

export type OrderRow = {
  id: string; user_id: string; email: string; name: string; status: OrderStatus; subtotal: number; discount: number; platform_fee: number; total: number;
  currency: string; coupon_code: string | null; idempotency_key: string; provider: string | null; provider_ref: string | null;
  created_at: string; updated_at: string; paid_at: string | null; expires_at: string | null;
};
type ItemRow = { id: string; order_id: string; kind: "ticket" | "product"; ref_id: string; org_id: string; event_id: string | null; name: string; unit_price: number; qty: number; line_total: number };
type PaymentRow = { id: string; order_id: string; provider: string; provider_ref: string; amount: number; currency: string; status: string; instructions: string | null; redirect_url?: string | null; created_at: string; updated_at: string };

const PAID_STATES: OrderStatus[] = ["paid", "processing", "partially_fulfilled", "completed", "refund_pending", "partially_refunded", "refunded"];

export function rowToOrder(db: AppDb, row: OrderRow): OrderView {
  const items = db.all<ItemRow>("select * from order_items where order_id = ? order by rowid", row.id);
  const history = db.all<{ from_status: string | null; to_status: string; actor_role: string; reason: string; created_at: string }>(
    "select from_status, to_status, actor_role, reason, created_at from order_status_history where order_id = ? order by rowid", row.id,
  );
  return {
    id: row.id, userId: row.user_id, email: row.email, name: row.name, status: row.status, subtotal: row.subtotal, discount: row.discount, platformFee: row.platform_fee,
    total: row.total, currency: row.currency, couponCode: row.coupon_code, idempotencyKey: row.idempotency_key, provider: row.provider, providerRef: row.provider_ref,
    createdAt: row.created_at, updatedAt: row.updated_at, paidAt: row.paid_at, expiresAt: row.expires_at,
    items: items.map((i) => ({ id: i.id, kind: i.kind, refId: i.ref_id, orgId: i.org_id, eventId: i.event_id, name: i.name, price: i.unit_price, qty: i.qty, lineTotal: i.line_total })),
    history: history.map((h) => ({ from: h.from_status, to: h.to_status, actorRole: h.actor_role, reason: h.reason, createdAt: h.created_at })),
  };
}

function rowToPayment(row: PaymentRow): PaymentView {
  return { id: row.id, orderId: row.order_id, provider: row.provider, providerRef: row.provider_ref, amount: row.amount, currency: row.currency, status: row.status, instructions: row.instructions, redirectUrl: row.redirect_url ?? null, createdAt: row.created_at, updatedAt: row.updated_at };
}

export function getOrder(db: AppDb, orderId: string): OrderView | null {
  const row = db.get<OrderRow>("select * from orders where id = ?", orderId);
  return row ? rowToOrder(db, row) : null;
}

export function listOrdersForUser(userId: string, db: AppDb = getDb()): OrderView[] {
  return db.all<OrderRow>("select * from orders where user_id = ? order by created_at desc", userId).map((r) => rowToOrder(db, r));
}

export function listAllOrders(db: AppDb = getDb()): OrderView[] {
  return db.all<OrderRow>("select * from orders order by created_at desc").map((r) => rowToOrder(db, r));
}

export function latestPayment(db: AppDb, orderId: string): PaymentView | null {
  const row = db.get<PaymentRow>("select * from payments where order_id = ? order by created_at desc, rowid desc limit 1", orderId);
  return row ? rowToPayment(row) : null;
}

export function listPayments(db: AppDb = getDb()): PaymentView[] {
  return db.all<PaymentRow>("select * from payments order by created_at desc").map(rowToPayment);
}

function recordStatus(db: AppDb, orderId: string, from: string | null, to: string, opts: { actorUserId?: string | null; actorRole?: string; reason?: string; createdAt?: string } = {}) {
  db.run(
    "insert into order_status_history (id, order_id, from_status, to_status, actor_user_id, actor_role, reason, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)",
    randomUUID(), orderId, from, to, opts.actorUserId ?? null, opts.actorRole ?? "system", opts.reason ?? "", opts.createdAt ?? nowIso(),
  );
}

function insertLedger(db: AppDb, orgId: string, orderId: string, kind: string, amount: number, memo: string, currency = "IDR") {
  if (amount === 0) return;
  db.run("insert into ledger (id, org_id, order_id, kind, amount, currency, memo, created_at) values (?, ?, ?, ?, ?, ?, ?, ?)", randomUUID(), orgId, orderId, kind, amount, currency, memo, nowIso());
}

/** Load fee_bps for a set of organization IDs. */
export function loadFeeBpsByOrg(db: AppDb, orgIds: string[]): Map<string, number> {
  const unique = [...new Set(orgIds)];
  const map = new Map<string, number>();
  if (!unique.length) return map;
  const placeholders = unique.map(() => "?").join(", ");
  const rows = db.all<{ id: string; fee_bps: number }>(`select id, fee_bps from organizations where id in (${placeholders})`, ...unique);
  for (const r of rows) map.set(r.id, r.fee_bps);
  return map;
}

/** Per-organization split of an order's subtotal, discount, fee and net sale value.
 *  When `feeBpsByOrg` is supplied, fees follow each org's rate while always summing
 *  exactly to `platformFee` (even if an org's rate changed after checkout). */
export function allocateOrderByOrg(
  items: { orgId: string; lineTotal: number }[],
  discount: number,
  platformFee: number,
  feeBpsByOrg?: Map<string, number>,
) {
  const totalsByOrg = new Map<string, number>();
  for (const i of items) totalsByOrg.set(i.orgId, (totalsByOrg.get(i.orgId) ?? 0) + i.lineTotal);
  const orgIds = [...totalsByOrg.keys()];
  const weights = orgIds.map((o) => totalsByOrg.get(o)!);
  const discounts = allocate(discount, weights);
  const nets = weights.map((w, i) => w - discounts[i]);
  let fees: number[];
  if (feeBpsByOrg) {
    const rawFees = orgIds.map((id, i) => Math.round((nets[i] * (feeBpsByOrg.get(id) ?? 500)) / 10_000));
    const rawSum = rawFees.reduce((a, b) => a + b, 0);
    if (rawSum === platformFee) fees = rawFees;
    else if (rawSum > 0) fees = allocate(platformFee, rawFees);
    else fees = allocate(platformFee, nets);
  } else {
    fees = allocate(platformFee, nets);
  }
  return orgIds.map((orgId, i) => ({ orgId, subtotal: weights[i], discount: discounts[i], net: nets[i], fee: fees[i] }));
}

function computeOrderTotals(
  priced: { orgId: string; price: number; qty: number; feeBps: number }[],
  coupon: Coupon,
) {
  const subtotal = priced.reduce((s, p) => s + p.price * p.qty, 0);
  let discount = 0;
  if (coupon) discount = coupon.kind === "percent" ? Math.round((subtotal * coupon.value) / 100) : coupon.value;
  if (coupon?.maxDiscount !== undefined) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.min(discount, subtotal);

  const byOrg = new Map<string, { lineTotal: number; feeBps: number }>();
  for (const p of priced) {
    const prev = byOrg.get(p.orgId);
    byOrg.set(p.orgId, { lineTotal: (prev?.lineTotal ?? 0) + p.price * p.qty, feeBps: p.feeBps });
  }
  const orgEntries = [...byOrg.entries()];
  const weights = orgEntries.map(([, v]) => v.lineTotal);
  const discounts = allocate(discount, weights);
  const platformFee = orgEntries.reduce((sum, [, v], i) => {
    const orgNet = v.lineTotal - discounts[i];
    return sum + Math.round((orgNet * v.feeBps) / 10_000);
  }, 0);
  return { subtotal, discount, platformFee, total: subtotal - discount + platformFee };
}

const lastSweepByDb = new WeakMap<AppDb, number>();
const inFlightIntents = new Map<string, Promise<void>>();

/** Lightweight throttled sweep for public catalog reads. Only opens a write transaction
 *  when at least one expired order actually exists. */
export function expireStaleOrdersIfDue(db: AppDb = getDb(), minIntervalMs = 15_000): number {
  const nowMs = Date.now();
  const prev = lastSweepByDb.get(db) ?? 0;
  if (nowMs - prev < minIntervalMs) return 0;
  lastSweepByDb.set(db, nowMs);
  const now = new Date(nowMs).toISOString();
  const due = db.get<{ x: number }>(
    "select 1 as x from orders where status in ('pending','awaiting_payment') and expires_at is not null and expires_at <= ? limit 1",
    now,
  );
  if (!due) return 0;
  return db.tx(() => expireStaleOrders(db, now));
}

function normalizeCartItems(items: { kind: "ticket" | "product"; refId: string; qty: number }[]) {
  const merged = new Map<string, { kind: "ticket" | "product"; refId: string; qty: number }>();
  if (!Array.isArray(items) || items.length === 0) throw new CheckoutError("Keranjang kosong", 422);
  for (const raw of items) {
    if (raw.kind !== "ticket" && raw.kind !== "product") throw new CheckoutError("Jenis item tidak valid", 422);
    if (typeof raw.refId !== "string" || !raw.refId || raw.refId.length > 80) throw new CheckoutError("Referensi item tidak valid", 422);
    if (!Number.isInteger(raw.qty) || raw.qty < 1 || raw.qty > 10) throw new CheckoutError("Jumlah per item 1-10", 422);
    const key = `${raw.kind}:${raw.refId}`;
    const next = (merged.get(key)?.qty ?? 0) + raw.qty;
    if (next > 10) throw new CheckoutError("Jumlah per item 1-10", 422);
    merged.set(key, { kind: raw.kind, refId: raw.refId, qty: next });
  }
  if (merged.size > 20) throw new CheckoutError("Maksimal 20 baris item per order", 422);
  return merged;
}

type PricedLine = { kind: "ticket" | "product"; refId: string; orgId: string; feeBps: number; eventId: string | null; name: string; price: number; qty: number };

function priceItems(db: AppDb, merged: Map<string, { kind: "ticket" | "product"; refId: string; qty: number }>, checkStock: boolean): PricedLine[] {
  const priced: PricedLine[] = [];
  for (const line of merged.values()) {
    if (line.kind === "ticket") {
      const tt = db.get<{ id: string; event_id: string; org_id: string; org_status: string; fee_bps: number; name: string; price: number; quota: number; sold: number; reserved: number; event_title: string; event_status: string }>(
        `select t.id, t.event_id, e.org_id, o.status as org_status, o.fee_bps, t.name, t.price, t.quota, t.sold, t.reserved, e.title as event_title, e.status as event_status
           from ticket_types t
           join events e on e.id = t.event_id
           join organizations o on o.id = e.org_id
          where t.id = ?`, line.refId,
      );
      if (!tt || tt.event_status !== "published" || tt.org_status !== "active") throw new CheckoutError(`Tiket tidak ditemukan: ${line.refId}`);
      if (checkStock) {
        const remaining = tt.quota - tt.sold - tt.reserved;
        if (line.qty > remaining) throw new CheckoutError(`Tiket ${tt.event_title} - ${tt.name} tersisa ${Math.max(0, remaining)}`);
      }
      priced.push({ kind: "ticket", refId: tt.id, orgId: tt.org_id, feeBps: tt.fee_bps, eventId: tt.event_id, name: `${tt.event_title} - ${tt.name}`, price: tt.price, qty: line.qty });
    } else {
      const p = db.get<{ id: string; org_id: string; org_status: string; fee_bps: number; name: string; price: number; stock: number; reserved: number; active: number }>(
        `select p.id, p.org_id, o.status as org_status, o.fee_bps, p.name, p.price, p.stock, p.reserved, p.active
           from products p
           join organizations o on o.id = p.org_id
          where p.id = ?`, line.refId,
      );
      if (!p || p.active !== 1 || p.org_status !== "active") throw new CheckoutError(`Produk tidak ditemukan: ${line.refId}`);
      if (checkStock) {
        const available = p.stock - p.reserved;
        if (line.qty > available) throw new CheckoutError(`Stok ${p.name} tersisa ${Math.max(0, available)}`);
      }
      priced.push({ kind: "product", refId: p.id, orgId: p.org_id, feeBps: p.fee_bps, eventId: null, name: p.name, price: p.price, qty: line.qty });
    }
  }
  return priced;
}

function resolveUsableCoupon(db: AppDb, rawCode: string | undefined, nowStr: string): { coupon: Coupon; couponCode: string | null } {
  if (!rawCode?.trim()) return { coupon: null, couponCode: null };
  const code = rawCode.trim().toUpperCase();
  const c = db.get<{ code: string; kind: "percent" | "fixed"; value: number; max_discount: number | null; active: number; max_redemptions: number | null; redemptions: number; expires_at: string | null }>("select * from coupons where code = ?", code);
  const usable = c && c.active === 1 && (!c.expires_at || c.expires_at > nowStr) && (c.max_redemptions === null || c.redemptions < c.max_redemptions);
  if (!usable) throw new CheckoutError("Kupon tidak valid atau sudah habis");
  return { coupon: { code: c.code, kind: c.kind, value: c.value, maxDiscount: c.max_discount ?? undefined }, couponCode: code };
}

/** Read-only server-side pricing preview for checkout cart + optional coupon. */
export function previewCouponPricing(
  input: { items: { kind: "ticket" | "product"; refId: string; qty: number }[]; couponCode?: string },
  db: AppDb = getDb(),
) {
  const merged = normalizeCartItems(input.items);
  const priced = priceItems(db, merged, false);
  const { coupon, couponCode } = resolveUsableCoupon(db, input.couponCode, nowIso());
  const totals = computeOrderTotals(priced, coupon);
  return { ...totals, couponCode, couponApplied: couponCode !== null };
}

export function releaseCouponRedemption(db: AppDb, couponCode: string | null | undefined): void {
  if (!couponCode) return;
  db.run("update coupons set redemptions = max(0, redemptions - 1) where code = ?", couponCode);
}

/** Release every still-held reservation of an order and mark it released. Idempotent. */
export function releaseHeldReservations(db: AppDb, orderId: string, reason = "expired"): void {
  const held = db.all<{ id: string; kind: "ticket" | "product"; ref_id: string; qty: number }>("select id, kind, ref_id, qty from reservations where order_id = ? and status = 'held'", orderId);
  for (const r of held) {
    if (r.kind === "ticket") db.run("update ticket_types set reserved = reserved - ? where id = ?", r.qty, r.ref_id);
    else db.run("update products set reserved = reserved - ? where id = ?", r.qty, r.ref_id);
    db.run("update reservations set status = 'released' where id = ?", r.id);
  }
  if (held.length) db.run("update reservations set status = 'released' where order_id = ? and status = 'held'", orderId);
  void reason;
}

/** Expire unpaid orders whose hold window passed, returning stock to the catalog exactly once. */
export function expireStaleOrders(db: AppDb, now = nowIso()): number {
  const stale = db.all<OrderRow>("select * from orders where status in ('pending','awaiting_payment') and expires_at is not null and expires_at <= ?", now);
  for (const o of stale) {
    releaseHeldReservations(db, o.id);
    releaseCouponRedemption(db, o.coupon_code);
    db.run("update payments set status = 'expired', updated_at = ? where order_id = ? and status = 'pending'", now, o.id);
    db.run("update orders set status = 'expired', updated_at = ? where id = ?", now, o.id);
    recordStatus(db, o.id, o.status, "expired", { actorRole: "system", reason: "Reservasi kedaluwarsa", createdAt: now });
    audit(db, { action: "order.expired", targetType: "order", targetId: o.id });
  }
  return stale.length;
}

/** Cancel an unpaid order on customer request (own order only is enforced by the caller). */
export function cancelUnpaidOrder(db: AppDb, orderId: string, actorUserId: string): OrderView {
  return db.tx(() => {
    const o = db.get<OrderRow>("select * from orders where id = ?", orderId);
    if (!o) throw new CheckoutError("Order tidak ditemukan", 404);
    if (o.status === "cancelled" || o.status === "expired") return rowToOrder(db, o);
    if (o.status !== "awaiting_payment" && o.status !== "pending") throw new CheckoutError("Hanya order yang belum dibayar yang bisa dibatalkan");
    releaseHeldReservations(db, orderId, "cancelled");
    releaseCouponRedemption(db, o.coupon_code);
    db.run("update payments set status = 'expired', updated_at = ? where order_id = ? and status = 'pending'", nowIso(), orderId);
    db.run("update orders set status = 'cancelled', updated_at = ? where id = ?", nowIso(), orderId);
    recordStatus(db, orderId, o.status, "cancelled", { actorUserId, actorRole: "customer", reason: "Dibatalkan pembeli" });
    audit(db, { actorUserId, actorRole: "customer", action: "order.cancelled", targetType: "order", targetId: orderId });
    return getOrder(db, orderId)!;
  });
}

export type CheckoutInput = { userId: string; name: string; email: string; items: { kind: "ticket" | "product"; refId: string; qty: number }[]; couponCode?: string; idempotencyKey: string; holdMs?: number };
export type CheckoutResult = { order: OrderView; payment: PaymentView | null; reused: boolean };

/** Create (or return the existing) order for an idempotency key. Stock is held atomically inside one
 *  transaction; payment intent creation happens after commit and a provider failure releases the hold. */
export async function checkout(input: CheckoutInput): Promise<CheckoutResult> {
  const db = getDb();
  const now = new Date();
  const nowStr = now.toISOString();
  const idem = input.idempotencyKey?.trim();
  if (!idem || idem.length < 8 || idem.length > 100) throw new CheckoutError("Idempotency-Key minimal 8 karakter", 422);
  const name = input.name?.trim() ?? "";
  const email = input.email?.trim().toLowerCase() ?? "";
  if (name.length < 2) throw new CheckoutError("Nama pemesan tidak valid", 422);
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new CheckoutError("Email pemesan tidak valid", 422);

  const merged = normalizeCartItems(input.items);

  const prepared = db.tx(() => {
    expireStaleOrders(db, nowStr);
    const existing = db.get<OrderRow>("select * from orders where user_id = ? and idempotency_key = ?", input.userId, idem);
    if (existing) return { orderId: existing.id, reused: true };

    const priced = priceItems(db, merged, true);
    const { coupon, couponCode } = resolveUsableCoupon(db, input.couponCode, nowStr);
    const totals = computeOrderTotals(priced, coupon);
    const orderId = "ORD-" + randomUUID().slice(0, 8).toUpperCase();
    const provider = configuredProviderName();
    const expiresAt = new Date(now.getTime() + (input.holdMs ?? 10 * 60_000)).toISOString();

    db.run(
      `insert into orders (id, user_id, email, name, status, subtotal, discount, platform_fee, total, currency, coupon_code, idempotency_key, provider, provider_ref, created_at, updated_at, expires_at)
       values (?, ?, ?, ?, 'awaiting_payment', ?, ?, ?, ?, 'IDR', ?, ?, ?, null, ?, ?, ?)`,
      orderId, input.userId, email, name, totals.subtotal, totals.discount, totals.platformFee, totals.total, couponCode, idem, provider, nowStr, nowStr, expiresAt,
    );
    for (const p of priced) {
      db.run(
        "insert into order_items (id, order_id, kind, ref_id, org_id, event_id, name, unit_price, qty, line_total) values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)",
        randomUUID(), orderId, p.kind, p.refId, p.orgId, p.eventId, p.name, p.price, p.qty, p.price * p.qty,
      );
    }
    // Conditional UPDATE is the authoritative reservation guard, independent of the checks above.
    for (const p of priced) {
      if (p.kind === "ticket") {
        const r = db.run("update ticket_types set reserved = reserved + ? where id = ? and quota - sold - reserved >= ?", p.qty, p.refId, p.qty);
        if (r.changes !== 1) throw new CheckoutError(`Stok tiket tidak cukup: ${p.name}`);
      } else {
        const r = db.run("update products set reserved = reserved + ? where id = ? and active = 1 and stock - reserved >= ?", p.qty, p.refId, p.qty);
        if (r.changes !== 1) throw new CheckoutError(`Stok produk tidak cukup: ${p.name}`);
      }
      db.run("insert into reservations (id, order_id, kind, ref_id, qty, status, expires_at, created_at) values (?, ?, ?, ?, ?, 'held', ?, ?)", randomUUID(), orderId, p.kind, p.refId, p.qty, expiresAt, nowStr);
    }
    if (couponCode) {
      const r = db.run("update coupons set redemptions = redemptions + 1 where code = ? and active = 1 and (max_redemptions is null or redemptions < max_redemptions)", couponCode);
      if (r.changes !== 1) throw new CheckoutError("Kupon sudah habis");
    }
    recordStatus(db, orderId, "pending", "awaiting_payment", { actorUserId: input.userId, actorRole: "customer", reason: "checkout", createdAt: nowStr });
    audit(db, { actorUserId: input.userId, actorRole: "customer", action: "order.created", targetType: "order", targetId: orderId, meta: { total: totals.total } });

    if (totals.total === 0) {
      settlePaid(db, orderId, { provider: "free", providerRef: `FREE-${orderId}`, amount: 0, currency: "IDR", actorRole: "system", now: nowStr });
    } else {
      db.run(
        "insert into payments (id, order_id, provider, provider_ref, amount, currency, status, instructions, created_at, updated_at) values (?, ?, ?, ?, ?, 'IDR', 'pending', null, ?, ?)",
        `pay-${randomUUID()}`, orderId, provider, `PENDING-${orderId}`, totals.total, nowStr, nowStr,
      );
    }
    return { orderId, reused: false };
  });

  // Payment intent is created outside the DB transaction (network). A crash leaves a PENDING- ref
  // that the next retry with the same idempotency key completes.
  const row = db.get<OrderRow>("select * from orders where id = ?", prepared.orderId)!;
  const pay = latestPayment(db, prepared.orderId);
  if (row.status === "awaiting_payment" && pay && pay.providerRef.startsWith("PENDING-") && pay.amount > 0) {
    await ensurePaymentIntent(db, prepared.orderId, pay);
  }
  return { order: getOrder(db, prepared.orderId)!, payment: latestPayment(db, prepared.orderId), reused: prepared.reused };
}

async function ensurePaymentIntent(db: AppDb, orderId: string, provisional: PaymentView): Promise<void> {
  const existing = inFlightIntents.get(orderId);
  if (existing) {
    await existing;
    return;
  }
  const task = (async () => {
    const order = db.get<OrderRow>("select * from orders where id = ?", orderId);
    if (!order || order.status !== "awaiting_payment") return;
    const providerName = (order.provider ?? "manual") as ProviderName;
    let intent;
    try {
      intent = await providerFor(providerName).createPayment({ orderId, amount: order.total, currency: order.currency, customer: { name: order.name, email: order.email } });
    } catch (err) {
      const message = err instanceof Error ? err.message : "provider error";
      db.tx(() => {
        const cur = db.get<OrderRow>("select * from orders where id = ?", orderId);
        if (!cur || cur.status !== "awaiting_payment") return;
        releaseHeldReservations(db, orderId, "provider_failed");
        releaseCouponRedemption(db, cur.coupon_code);
        db.run("update payments set status = 'failed', updated_at = ? where order_id = ? and status = 'pending'", nowIso(), orderId);
        db.run("update orders set status = 'failed', updated_at = ? where id = ?", nowIso(), orderId);
        recordStatus(db, orderId, cur.status, "failed", { actorRole: "system", reason: `Gagal membuat pembayaran: ${message}` });
        audit(db, { action: "payment.intent_failed", targetType: "order", targetId: orderId, meta: { message } });
      });
      throw new CheckoutError(`Gagal memulai pembayaran: ${message}`, 502);
    }
    db.tx(() => {
      const cur = db.get<OrderRow>("select * from orders where id = ?", orderId);
      if (!cur || cur.status !== "awaiting_payment") return;
      db.run("update payments set provider_ref = ?, instructions = ?, redirect_url = ?, updated_at = ? where id = ?", intent.providerRef, intent.instructions, intent.redirectUrl ?? null, nowIso(), provisional.id);
      db.run("update orders set provider_ref = ?, updated_at = ? where id = ?", intent.providerRef, nowIso(), orderId);
    });
  })();
  inFlightIntents.set(orderId, task);
  try {
    await task;
  } finally {
    inFlightIntents.delete(orderId);
  }
}

export type SettleResult = { order: OrderView; outcome: "paid" | "already_paid" | "late_paid" };

/** The single place an order becomes paid. Verifies the exact amount and currency, converts held
 *  reservations into sold stock, issues hash-only tickets, records the immutable ledger and
 *  queues notifications in the outbox. Late payments for expired orders never resurrect them. */
export function settlePaid(
  db: AppDb,
  orderId: string,
  opts: { provider: string; providerRef: string; amount: number; currency?: string; actorUserId?: string | null; actorRole?: string; now?: string },
): SettleResult {
  return db.tx(() => {
    const now = opts.now ?? nowIso();
    const currency = (opts.currency ?? "IDR").toUpperCase();
    const order = db.get<OrderRow>("select * from orders where id = ?", orderId);
    if (!order) throw new CheckoutError("Order tidak ditemukan", 404);
    if (!Number.isInteger(opts.amount) || opts.amount < 0) throw new CheckoutError("Nominal pembayaran tidak valid");
    if (opts.amount !== order.total || currency !== order.currency) {
      throw new CheckoutError(`Nominal pembayaran (${opts.amount} ${currency}) tidak sama dengan total order (${order.total} ${order.currency})`);
    }
    if (PAID_STATES.includes(order.status)) return { order: rowToOrder(db, order), outcome: "already_paid" as const };

    const stillOpen = (order.status === "awaiting_payment" || order.status === "pending") && (!order.expires_at || order.expires_at > now);
    if (!stillOpen) {
      // Money arrived for an expired/cancelled/failed order: record it for manual reconciliation only.
      const existing = latestPayment(db, orderId);
      if (existing) db.run("update payments set status = 'late_paid', provider = ?, provider_ref = ?, amount = ?, currency = ?, updated_at = ? where id = ?", opts.provider, opts.providerRef, opts.amount, currency, now, existing.id);
      else db.run("insert into payments (id, order_id, provider, provider_ref, amount, currency, status, instructions, created_at, updated_at) values (?, ?, ?, ?, ?, ?, 'late_paid', null, ?, ?)", randomUUID(), orderId, opts.provider, opts.providerRef, opts.amount, currency, now, now);
      audit(db, { actorUserId: opts.actorUserId ?? null, actorRole: opts.actorRole ?? "system", action: "payment.late_paid", targetType: "order", targetId: orderId, meta: { provider: opts.provider, amount: opts.amount } });
      enqueueOutbox(db, "payment.reconciliation_required", { orderId, provider: opts.provider, providerRef: opts.providerRef, amount: opts.amount });
      return { order: getOrder(db, orderId)!, outcome: "late_paid" as const };
    }

    const items = db.all<ItemRow>("select * from order_items where order_id = ? order by rowid", orderId);
    for (const item of items) {
      if (item.kind === "ticket") {
        const r = db.run("update ticket_types set reserved = reserved - ?, sold = sold + ? where id = ? and reserved >= ?", item.qty, item.qty, item.ref_id, item.qty);
        if (r.changes !== 1) throw new CheckoutError(`Reservasi tiket tidak konsisten: ${item.name}`);
      } else {
        const r = db.run("update products set reserved = reserved - ?, stock = stock - ? where id = ? and reserved >= ? and stock >= ?", item.qty, item.qty, item.ref_id, item.qty, item.qty);
        if (r.changes !== 1) throw new CheckoutError(`Reservasi produk tidak konsisten: ${item.name}`);
      }
    }
    db.run("update reservations set status = 'consumed' where order_id = ? and status = 'held'", orderId);

    // Issue one hash-only ticket per ticket unit. The raw QR token is derived from the ticket id + server secret.
    for (const item of items.filter((i) => i.kind === "ticket")) {
      for (let n = 0; n < item.qty; n++) {
        const ticketId = randomUUID();
        db.run(
          "insert into tickets (id, order_id, order_item_id, event_id, ticket_type_id, holder_name, token_hash, status, issued_at) values (?, ?, ?, ?, ?, ?, ?, 'valid', ?)",
          ticketId, orderId, item.id, item.event_id!, item.ref_id, order.name, ticketTokenHash(ticketId), now,
        );
      }
    }

    const existing = latestPayment(db, orderId);
    if (existing) {
      db.run("update payments set status = 'paid', provider = ?, provider_ref = ?, amount = ?, currency = ?, updated_at = ? where id = ?", opts.provider, opts.providerRef, opts.amount, currency, now, existing.id);
    } else {
      db.run("insert into payments (id, order_id, provider, provider_ref, amount, currency, status, instructions, created_at, updated_at) values (?, ?, ?, ?, ?, ?, 'paid', null, ?, ?)", randomUUID(), orderId, opts.provider, opts.providerRef, opts.amount, currency, now, now);
    }
    db.run("update orders set status = 'paid', paid_at = ?, updated_at = ?, provider = ?, provider_ref = ? where id = ?", now, now, opts.provider, order.provider_ref ?? opts.providerRef, orderId);
    recordStatus(db, orderId, order.status, "paid", { actorUserId: opts.actorUserId ?? null, actorRole: opts.actorRole ?? "system", reason: `Pembayaran terverifikasi (${opts.provider})`, createdAt: now });

    const feeBpsByOrg = loadFeeBpsByOrg(db, items.map((i) => i.org_id));
    for (const split of allocateOrderByOrg(items.map((i) => ({ orgId: i.org_id, lineTotal: i.line_total })), order.discount, order.platform_fee, feeBpsByOrg)) {
      // Model A (buyer-paid fee): sale books gross collected (net + fee) so sum(sale) === order.total,
      // and platform_fee debits -fee so organizerNet + platformRevenue === order.total.
      insertLedger(db, split.orgId, orderId, "sale", split.net + split.fee, `Penjualan order ${orderId}`, order.currency);
      insertLedger(db, split.orgId, orderId, "platform_fee", -split.fee, `Biaya platform order ${orderId}`, order.currency);
    }
    audit(db, { actorUserId: opts.actorUserId ?? null, actorRole: opts.actorRole ?? "system", action: "order.paid", targetType: "order", targetId: orderId, meta: { provider: opts.provider, amount: opts.amount } });
    enqueueOutbox(db, "order.paid", { orderId, email: order.email, name: order.name, total: order.total });
    return { order: getOrder(db, orderId)!, outcome: "paid" as const };
  });
}
