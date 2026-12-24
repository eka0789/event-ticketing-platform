import { promises as fs } from "fs";
import path from "path";
import { randomUUID } from "crypto";
import { EVENTS, PRODUCTS, COUPONS } from "./data";
import { assertTransition, calculateTotals, hashToken, newTicketToken, type OrderStatus } from "./core";

export type OrderItem = { kind: "ticket" | "product"; refId: string; name: string; price: number; qty: number };
export type IssuedTicket = { ticketId: string; refId: string; eventSlug: string; title: string; category: string; attendee: string; token: string; tokenHash: string; checkedIn: boolean; checkedInAt?: string };
export type Order = { id: string; email: string; name: string; items: OrderItem[]; subtotal: number; discount: number; platformFee: number; total: number; status: OrderStatus; idempotencyKey: string; providerRef?: string; tickets: IssuedTicket[]; createdAt: string };

const FILE = path.join(process.cwd(), "data", "orders.json");
let mem: Order[] | null = null;

async function load(): Promise<Order[]> {
  if (mem) return mem;
  try { mem = JSON.parse(await fs.readFile(FILE, "utf8")); } catch { mem = []; }
  return mem!;
}
async function save() {
  await fs.mkdir(path.dirname(FILE), { recursive: true });
  await fs.writeFile(FILE, JSON.stringify(mem ?? [], null, 2));
}

export class CheckoutError extends Error {}

export async function createOrder(input: { name: string; email: string; items: OrderItem[]; couponCode?: string; idempotencyKey: string }): Promise<Order> {
  const orders = await load();
  const dup = orders.find(o => o.idempotencyKey === input.idempotencyKey);
  if (dup) return dup; // idempotent: a retried checkout never creates a second order
  if (!input.items.length) throw new CheckoutError("Keranjang kosong");

  // Server-side price + inventory re-validation (never trust client prices).
  const items: OrderItem[] = [];
  const soldTickets = new Map<string, number>();
  for (const o of orders) if (o.status === "paid" || o.status === "processing" || o.status === "completed")
    for (const t of o.tickets) soldTickets.set(t.refId, (soldTickets.get(t.refId) ?? 0) + 1);

  for (const raw of input.items) {
    if (!Number.isInteger(raw.qty) || raw.qty < 1 || raw.qty > 10) throw new CheckoutError("Jumlah per item 1-10");
    if (raw.kind === "ticket") {
      const ev = EVENTS.find(e => e.tickets.some(t => t.id === raw.refId));
      const tt = ev?.tickets.find(t => t.id === raw.refId);
      if (!ev || !tt) throw new CheckoutError(`Tiket tidak ditemukan: ${raw.refId}`);
      const remainingQty = tt.quota - tt.sold - (soldTickets.get(tt.id) ?? 0);
      if (raw.qty > remainingQty) throw new CheckoutError(`Tiket ${tt.name} tersisa ${Math.max(0, remainingQty)}`);
      items.push({ kind: "ticket", refId: tt.id, name: `${ev.title} - ${tt.name}`, price: tt.price, qty: raw.qty });
    } else {
      const p = PRODUCTS.find(x => x.id === raw.refId);
      if (!p) throw new CheckoutError(`Produk tidak ditemukan: ${raw.refId}`);
      if (raw.qty > p.stock) throw new CheckoutError(`Stok ${p.name} habis`);
      items.push({ kind: "product", refId: p.id, name: p.name, price: p.price, qty: raw.qty });
    }
  }

  const coupon = input.couponCode ? (COUPONS[input.couponCode.toUpperCase()] ? { code: input.couponCode.toUpperCase(), ...COUPONS[input.couponCode.toUpperCase()] } : null) : null;
  if (input.couponCode && !coupon) throw new CheckoutError("Kupon tidak valid");
  const totals = calculateTotals(items, coupon);
  const order: Order = {
    id: "ORD-" + randomUUID().slice(0, 8).toUpperCase(), email: input.email, name: input.name, items,
    ...totals, status: "awaiting_payment", idempotencyKey: input.idempotencyKey, tickets: [], createdAt: new Date().toISOString(),
  };
  orders.unshift(order); await save(); return order;
}

export async function markPaid(orderId: string, providerRef: string): Promise<Order> {
  const orders = await load();
  const o = orders.find(x => x.id === orderId);
  if (!o) throw new CheckoutError("Order tidak ditemukan");
  if (o.status === "paid") return o; // idempotent webhook
  assertTransition(o.status, "paid");
  o.status = "paid"; o.providerRef = providerRef;
  for (const item of o.items.filter(i => i.kind === "ticket")) {
    const ev = EVENTS.find(e => e.tickets.some(t => t.id === item.refId))!;
    const tt = ev.tickets.find(t => t.id === item.refId)!;
    for (let i = 0; i < item.qty; i++) {
      const token = newTicketToken();
      o.tickets.push({ ticketId: randomUUID(), refId: tt.id, eventSlug: ev.slug, title: ev.title, category: tt.name, attendee: o.name, token, tokenHash: hashToken(token), checkedIn: false });
    }
  }
  await save(); return o;
}

export async function validateTicket(token: string) {
  const orders = await load();
  const hash = hashToken(token.trim());
  for (const o of orders) for (const t of o.tickets) {
    if (t.tokenHash === hash) {
      if (t.checkedIn) return { result: "ALREADY_CHECKED_IN" as const, ticket: t };
      t.checkedIn = true; t.checkedInAt = new Date().toISOString(); await save();
      return { result: "VALID" as const, ticket: t };
    }
  }
  return { result: "INVALID" as const, ticket: null };
}

export async function listOrders() { return load(); }
export const orderStats = (orders: Order[]) => ({
  revenue: orders.filter(o => o.status === "paid").reduce((s, o) => s + o.total, 0),
  ticketsIssued: orders.reduce((s, o) => s + o.tickets.length, 0),
  checkedIn: orders.reduce((s, o) => s + o.tickets.filter(t => t.checkedIn).length, 0),
  orders: orders.length,
});
