import { describe, it, expect } from "vitest";
import { calculateTotals, Inventory, OversellError, canTransition, assertTransition, newTicketToken, hashToken, verifyToken, midtransSignature, verifyMidtrans, verifyXendit } from "../src/lib/core";
import { createHmac } from "crypto";

describe("pricing", () => {
  it("subtotal + platform fee 5%", () => {
    expect(calculateTotals([{ price: 100000, qty: 2 }])).toEqual({ subtotal: 200000, discount: 0, platformFee: 10000, total: 210000 });
  });
  it("percent coupon capped", () => {
    const t = calculateTotals([{ price: 500000, qty: 1 }], { code: "X", kind: "percent", value: 50, maxDiscount: 100000 });
    expect(t.discount).toBe(100000); expect(t.total).toBe(420000);
  });
  it("fixed coupon never exceeds subtotal", () => {
    expect(calculateTotals([{ price: 1000, qty: 1 }], { code: "Y", kind: "fixed", value: 99999 }).total).toBe(0);
  });
  it("free ticket stays free (no fee on 0)", () => {
    expect(calculateTotals([{ price: 0, qty: 2 }]).total).toBe(0);
  });
});

describe("inventory anti-oversell", () => {
  it("second concurrent buyer is rejected when stock runs out", () => {
    const inv = new Inventory({ t1: 2 });
    const a = inv.reserve("t1", 2);
    expect(() => inv.reserve("t1", 1)).toThrow(OversellError);
    inv.release(a);
    expect(inv.reserve("t1", 1)).toBeTruthy();
  });
  it("expired holds are released", () => {
    const inv = new Inventory({ t1: 1 });
    inv.reserve("t1", 1, 1000, 0);
    expect(inv.available("t1", 2000)).toBe(1);
  });
  it("commit consumes stock permanently", () => {
    const inv = new Inventory({ t1: 1 });
    inv.commit(inv.reserve("t1", 1));
    expect(inv.available("t1")).toBe(0);
  });
});

describe("order state machine", () => {
  it("pending cannot jump straight to paid", () => {
    expect(canTransition("pending", "paid")).toBe(false);
    expect(() => assertTransition("pending", "paid")).toThrow();
  });
  it("awaiting_payment -> paid -> processing -> completed works", () => {
    expect(canTransition("awaiting_payment", "paid")).toBe(true);
    expect(canTransition("paid", "processing")).toBe(true);
    expect(canTransition("processing", "completed")).toBe(true);
  });
});

describe("QR tokens", () => {
  it("hash verifies, wrong token fails, tokens are unique", () => {
    const t = newTicketToken();
    expect(verifyToken(t, hashToken(t))).toBe(true);
    expect(verifyToken(t + "x", hashToken(t))).toBe(false);
    expect(newTicketToken()).not.toBe(newTicketToken());
  });
});

describe("payment signatures", () => {
  it("midtrans signature verifies and tampering fails", () => {
    const sig = midtransSignature("ORD-1", "200", "100000.00", "secret");
    const p = { order_id: "ORD-1", status_code: "200", gross_amount: "100000.00", signature_key: sig };
    expect(verifyMidtrans(p, "secret")).toBe(true);
    expect(verifyMidtrans({ ...p, gross_amount: "1.00" }, "secret")).toBe(false);
    expect(verifyMidtrans(p, "")).toBe(false);
  });
  it("xendit HMAC verifies", () => {
    const body = '{"id":"1"}'; const sig = createHmac("sha256", "whsec").update(body).digest("hex");
    expect(verifyXendit(body, sig, "whsec")).toBe(true);
    expect(verifyXendit(body, sig, "wrong")).toBe(false);
    expect(verifyXendit(body, null, "whsec")).toBe(false);
  });
});
