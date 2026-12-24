import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from "fs";
import { tmpdir } from "os";
import path from "path";

const originalCwd = process.cwd();
let dir: string;
let createOrder: typeof import("../src/lib/store").createOrder;
let CheckoutError: typeof import("../src/lib/store").CheckoutError;

beforeAll(async () => {
  dir = mkdtempSync(path.join(tmpdir(), "ticketing-test-"));
  mkdirSync(path.join(dir, "data"));
  // jts-reg (Jakarta Tech Summit "Regular") quota 1500, sold 1120 => 380 remaining.
  // Fill all 380 via a paid order so its category "Regular" is at capacity.
  const tickets = Array.from({ length: 380 }, () => ({
    ticketId: crypto.randomUUID(),
    refId: "jts-reg",
    eventSlug: "jakarta-tech-summit-2026",
    title: "Jakarta Tech Summit 2026",
    category: "Regular",
    attendee: "Buyer",
    token: "x",
    tokenHash: "x",
    checkedIn: false,
  }));
  writeFileSync(path.join(dir, "data", "orders.json"), JSON.stringify([{
    id: "ORD-FILL", email: "a@b.com", name: "Buyer",
    items: [{ kind: "ticket", refId: "jts-reg", name: "Regular", price: 350000, qty: 380 }],
    subtotal: 133000000, discount: 0, platformFee: 6650000, total: 139650000,
    status: "paid", idempotencyKey: "fill-jts-reg", tickets, createdAt: new Date().toISOString(),
  }]));
  process.chdir(dir);
  ({ createOrder, CheckoutError } = await import("../src/lib/store"));
});

afterAll(() => {
  process.chdir(originalCwd);
  rmSync(dir, { recursive: true, force: true });
});

describe("inventory per ticket type", () => {
  it("selling out one event's Regular ticket must not block another event's Regular ticket", async () => {
    // bdn-reg (Bali Digital Nomad Meetup "Regular"): quota 250, sold 131 => 119 remaining
    const order = await createOrder({
      name: "Bali Buyer", email: "bali@example.com", idempotencyKey: "bali-regular-1",
      items: [{ kind: "ticket", refId: "bdn-reg", name: "Regular", price: 75000, qty: 1 }],
    });
    expect(order.status).toBe("awaiting_payment");
  });

  it("still rejects buying past the sold-out jts-reg quota", async () => {
    await expect(createOrder({
      name: "Jakarta Buyer", email: "jkt@example.com", idempotencyKey: "jts-regular-1",
      items: [{ kind: "ticket", refId: "jts-reg", name: "Regular", price: 350000, qty: 1 }],
    })).rejects.toBeInstanceOf(CheckoutError);
  });
});
