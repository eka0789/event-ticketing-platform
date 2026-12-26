import { createHash, createHmac, randomBytes, timingSafeEqual } from "crypto";

/** Money is integer IDR (rupiah). Never float. */
export const idr = (n: number) => "Rp" + Math.round(n).toLocaleString("id-ID");

export type Coupon = { code: string; kind: "percent" | "fixed"; value: number; maxDiscount?: number } | null;

export function calculateTotals(items: { price: number; qty: number }[], coupon: Coupon = null, platformFeePct = 5) {
  const subtotal = items.reduce((s, i) => s + i.price * i.qty, 0);
  let discount = 0;
  if (coupon) discount = coupon.kind === "percent" ? Math.round(subtotal * coupon.value / 100) : coupon.value;
  if (coupon?.maxDiscount) discount = Math.min(discount, coupon.maxDiscount);
  discount = Math.min(discount, subtotal);
  const taxable = subtotal - discount;
  const platformFee = Math.round(taxable * platformFeePct / 100);
  return { subtotal, discount, platformFee, total: taxable + platformFee };
}

export class OversellError extends Error { constructor(k: string) { super(`Stok habis: ${k}`); } }

/** Split an integer amount across weights using largest-remainder rounding, so the shares
 *  always sum exactly to `total` (no lost or invented rupiah). */
export function allocate(total: number, weights: number[]): number[] {
  const sum = weights.reduce((a, b) => a + b, 0);
  if (total === 0 || sum === 0) return weights.map(() => 0);
  const raw = weights.map((w) => (total * w) / sum);
  const shares = raw.map((v) => Math.floor(v));
  const remainder = total - shares.reduce((a, b) => a + b, 0);
  const order = raw.map((v, i) => ({ i, frac: v - Math.floor(v) })).sort((a, b) => b.frac - a.frac || a.i - b.i);
  for (let k = 0; k < remainder; k++) shares[order[k % order.length].i] += 1;
  return shares;
}

/** Atomic (single-process) reservation guard. In production the same rule is enforced by
 *  a Postgres RPC with SELECT ... FOR UPDATE (see supabase/migrations/0001_init.sql). */
export class Inventory {
  private stock = new Map<string, number>();
  private sold = new Map<string, number>();
  private holds = new Map<string, { key: string; qty: number; expires: number }>();
  constructor(init: Record<string, number>) { Object.entries(init).forEach(([k, v]) => this.stock.set(k, v)); }
  available(key: string, now = Date.now()) {
    this.sweep(now);
    const held = [...this.holds.values()].filter(h => h.key === key).reduce((s, h) => s + h.qty, 0);
    return (this.stock.get(key) ?? 0) - (this.sold.get(key) ?? 0) - held;
  }
  reserve(key: string, qty: number, ttlMs = 10 * 60_000, now = Date.now()) {
    if (qty < 1) throw new Error("qty minimal 1");
    if (this.available(key, now) < qty) throw new OversellError(key);
    const id = randomBytes(6).toString("hex");
    this.holds.set(id, { key, qty, expires: now + ttlMs });
    return id;
  }
  commit(holdId: string, now = Date.now()) {
    this.sweep(now);
    const h = this.holds.get(holdId);
    if (!h) throw new Error("Reservasi kedaluwarsa");
    this.holds.delete(holdId);
    this.sold.set(h.key, (this.sold.get(h.key) ?? 0) + h.qty);
  }
  release(holdId: string) { this.holds.delete(holdId); }
  private sweep(now: number) { for (const [id, h] of this.holds) if (h.expires <= now) this.holds.delete(id); }
}

export type OrderStatus = "pending" | "awaiting_payment" | "paid" | "processing" | "completed" | "cancelled" | "expired" | "refund_pending" | "partially_refunded" | "refunded" | "failed" | "partially_fulfilled";
const TRANSITIONS: Record<OrderStatus, OrderStatus[]> = {
  pending: ["awaiting_payment", "cancelled", "expired", "failed"],
  awaiting_payment: ["paid", "expired", "cancelled", "failed"],
  paid: ["processing", "completed", "refund_pending"],
  processing: ["partially_fulfilled", "completed", "refund_pending"],
  partially_fulfilled: ["completed", "refund_pending"],
  completed: ["refund_pending"],
  refund_pending: ["partially_refunded", "refunded", "paid"],
  partially_refunded: ["refunded"],
  cancelled: [], expired: [], refunded: [], failed: ["awaiting_payment"],
};
export const canTransition = (from: OrderStatus, to: OrderStatus) => (TRANSITIONS[from] ?? []).includes(to);
export function assertTransition(from: OrderStatus, to: OrderStatus) { if (!canTransition(from, to)) throw new Error(`Transisi order tidak valid: ${from} -> ${to}`); }

export interface PaymentProvider {
  name: string;
  createPayment(o: { orderId: string; amount: number }): Promise<{ providerRef: string; redirectUrl?: string; instructions?: string }>;
  verifyWebhook(payload: unknown, signature?: string): Promise<boolean>;
  getStatus(providerRef: string): Promise<string>;
}

/** Manual transfer adapter: payment is confirmed by admin reconciliation, never by the browser. */
export const manualAdapter: PaymentProvider = {
  name: "manual",
  async createPayment(o) {
    const va = "88" + createHash("sha256").update(o.orderId).digest("hex").slice(0, 12).toUpperCase();
    return { providerRef: `MANUAL-${o.orderId}`, instructions: `Transfer ke VA ${va} sebesar ${idr(o.amount)} (demo gateway)` };
  },
  async verifyWebhook() { return false; }, // manual VA has no webhook; settlement is reconciled server-side
  async getStatus() { return "pending"; },
};

/** Midtrans notification signature: SHA512(order_id + status_code + gross_amount + serverKey). */
export function midtransSignature(orderId: string, statusCode: string, grossAmount: string, serverKey: string) {
  return createHash("sha512").update(orderId + statusCode + grossAmount + serverKey).digest("hex");
}
export function verifyMidtrans(p: { order_id: string; status_code: string; gross_amount: string; signature_key: string }, serverKey: string) {
  if (!serverKey) return false;
  const expected = midtransSignature(p.order_id, p.status_code, p.gross_amount, serverKey);
  return expected.length === p.signature_key.length && timingSafeEqual(Buffer.from(expected), Buffer.from(p.signature_key));
}
export function verifyXendit(rawBody: string, signature: string | null, secret: string) {
  if (!secret || !signature) return false;
  const expected = createHmac("sha256", secret).update(rawBody).digest("hex");
  return expected.length === signature.length && timingSafeEqual(Buffer.from(expected), Buffer.from(signature));
}

/** QR ticket tokens: random secret, only the SHA-256 hash is meant to be stored long term. */
export const newTicketToken = () => randomBytes(24).toString("base64url");
export const hashToken = (t: string) => createHash("sha256").update(t).digest("hex");
export const verifyToken = (t: string, hash: string) => { const h = hashToken(t); return h.length === hash.length && timingSafeEqual(Buffer.from(h), Buffer.from(hash)); };
