import { beforeEach, describe, expect, it } from "vitest";
import { freshDb, getDb } from "../src/lib/db";
import { checkout, settlePaid, cancelUnpaidOrder } from "../src/lib/commerce";
import { listEventAttendees, TicketAuthError, ticketsForOrder, ticketsForUser, validateAndCheckin } from "../src/lib/tickets";
import { ticketToken } from "../src/lib/tokens";
import { signIn, signUp } from "../src/lib/auth";
import { assignEventStaff } from "../src/lib/orgs";
import { eventIdFor } from "../src/lib/seed";
import { newCustomer, PASSWORD } from "./helpers";

const JTS = eventIdFor("jakarta-tech-summit-2026");
const WS = eventIdFor("workshop-nextjs-masterclass");
const NMF = eventIdFor("nusantara-music-fest");

beforeEach(() => {
  freshDb();
});

let counter = 0;
const idem = () => `ticket-idem-${Date.now()}-${++counter}`;
const admin = () => signIn({ email: "admin@ruang.local", password: "Admin#2026" }).user;
const owner = () => signIn({ email: "owner@ruang.local", password: "Owner#2026" }).user;
const staff = () => signIn({ email: "staff@ruang.local", password: "Staff#2026" }).user;
const owner2 = () => signIn({ email: "owner2@ruang.local", password: "Owner#2026" }).user;
const customer = () => signIn({ email: "customer@ruang.local", password: "Customer#2026" }).user;

async function paidTickets(userId: string, email: string, items = [{ kind: "ticket" as const, refId: "jts-reg", qty: 2 }]) {
  const res = await checkout({ userId, name: "Ticket Holder", email, idempotencyKey: idem(), items });
  settlePaid(getDb(), res.order.id, { provider: "manual", providerRef: `TRF-${res.order.id}`, amount: res.order.total });
  return { order: res.order, tickets: ticketsForOrder(res.order.id) };
}

describe("ticket issuance and wallet privacy", () => {
  it("issues one unique QR token per ticket unit and stores only its SHA-256 hash", async () => {
    const user = newCustomer("holder@example.com");
    const { order, tickets } = await paidTickets(user.id, user.email);
    expect(tickets).toHaveLength(2);
    expect(new Set(tickets.map((t) => t.token)).size).toBe(2);
    for (const t of tickets) {
      expect(t.token).toBe(ticketToken(t.ticketId));
      expect(t.token.startsWith(`${t.ticketId}.`)).toBe(true);
      expect(t).toMatchObject({ orderId: order.id, eventId: JTS, category: "Regular", holderName: "Ticket Holder", status: "valid", eventTitle: "Jakarta Tech Summit 2026" });
      const raw = getDb().get<Record<string, unknown>>("select * from tickets where id = ?", t.ticketId)!;
      expect(JSON.stringify(raw)).not.toContain(t.token);
      expect(raw.token_hash).toMatch(/^[0-9a-f]{64}$/);
      expect(raw.status).toBe("valid");
    }
    // Wallet is owner-only
    expect(ticketsForUser(user.id)).toHaveLength(2);
    expect(ticketsForUser(customer().id)).toHaveLength(0);
    // Orders do not leak another customer's tickets
    const otherOrder = await checkout({ userId: customer().id, name: "Other", email: "other@example.com", idempotencyKey: idem(), items: [{ kind: "ticket", refId: "bdn-reg", qty: 1 }] });
    settlePaid(getDb(), otherOrder.order.id, { provider: "manual", providerRef: `TRF2-${otherOrder.order.id}`, amount: otherOrder.order.total });
    expect(ticketsForOrder(order.id).some((t) => t.eventId === eventIdFor("bali-digital-nomad-meetup"))).toBe(false);
  });

  it("issues tickets for each ticket type and product-only orders issue none", async () => {
    const user = newCustomer("mixed@example.com");
    const mixed = await checkout({ userId: user.id, name: "Mixed Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 1 }, { kind: "ticket", refId: "jts-vip", qty: 1 }, { kind: "product", refId: "p1", qty: 1 }] });
    settlePaid(getDb(), mixed.order.id, { provider: "manual", providerRef: `TRF-${mixed.order.id}`, amount: mixed.order.total });
    expect(ticketsForOrder(mixed.order.id).map((t) => t.category).sort()).toEqual(["Regular", "VIP"]);
    const productOnly = await checkout({ userId: user.id, name: "Mixed Buyer", email: user.email, idempotencyKey: idem(), items: [{ kind: "product", refId: "p1", qty: 1 }] });
    settlePaid(getDb(), productOnly.order.id, { provider: "manual", providerRef: `TRF-${productOnly.order.id}`, amount: productOnly.order.total });
    expect(ticketsForOrder(productOnly.order.id)).toHaveLength(0);
  });

  it("does not issue tickets for unpaid or cancelled orders", async () => {
    const user = newCustomer("unpaid@example.com");
    const res = await checkout({ userId: user.id, name: "Unpaid", email: user.email, idempotencyKey: idem(), items: [{ kind: "ticket", refId: "jts-reg", qty: 2 }] });
    expect(ticketsForOrder(res.order.id)).toHaveLength(0);
    cancelUnpaidOrder(getDb(), res.order.id, user.id);
    expect(getDb().get<{ c: number }>("select count(*) as c from tickets where order_id = ?", res.order.id)!.c).toBe(0);
  });

  it("attendee export rows never contain raw tokens", async () => {
    const user = newCustomer("attendee@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    const rows = listEventAttendees(JTS);
    expect(rows).toHaveLength(2);
    const serialized = JSON.stringify(rows);
    for (const t of tickets) expect(serialized).not.toContain(t.token);
    expect(rows[0]).toMatchObject({ email: "attendee@example.com", holderName: "Ticket Holder", status: "valid", orderStatus: "paid" });
  });
});

describe("check-in validation", () => {
  it("accepts a valid token exactly once and records the check-in", async () => {
    const user = newCustomer("checkin@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    const db = getDb();
    const first = validateAndCheckin({ token: tickets[0].token, staffUserId: staff().id, now: "2026-12-25T10:00:00.000Z" }, db);
    expect(first.result).toBe("VALID");
    expect(first.ticket).toMatchObject({ ticketId: tickets[0].ticketId, eventId: JTS, category: "Regular", checkedInAt: "2026-12-25T10:00:00.000Z" });
    const row = db.get<{ status: string; checked_in_at: string; checked_in_by: string; checked_in_event_id: string }>("select status, checked_in_at, checked_in_by, checked_in_event_id from tickets where id = ?", tickets[0].ticketId)!;
    expect(row).toMatchObject({ status: "checked_in", checked_in_at: "2026-12-25T10:00:00.000Z", checked_in_by: staff().id, checked_in_event_id: JTS });
    expect(db.get<{ c: number }>("select count(*) as c from audit_logs where action = 'ticket.checked_in' and target_id = ?", tickets[0].ticketId)!.c).toBe(1);

    const second = validateAndCheckin({ token: tickets[0].token, staffUserId: staff().id, now: "2026-12-25T10:01:00.000Z" }, db);
    expect(second.result).toBe("ALREADY_CHECKED_IN");
    expect(db.get<{ checked_in_at: string }>("select checked_in_at from tickets where id = ?", tickets[0].ticketId)!.checked_in_at).toBe("2026-12-25T10:00:00.000Z");

    // second ticket of the same order is independent
    expect(validateAndCheckin({ token: tickets[1].token, staffUserId: staff().id, eventId: JTS }, db).result).toBe("VALID");
  });

  it("rejects unknown, tampered or truncated tokens as INVALID", async () => {
    const user = newCustomer("invalid@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    const db = getDb();
    for (const bad of ["", "not-a-token", tickets[0].token.slice(0, -1), tickets[0].token + "x", `${tickets[0].ticketId}.AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA`, `${crypto.randomUUID()}.${tickets[0].token.split(".")[1]}`]) {
      expect(validateAndCheckin({ token: bad, staffUserId: staff().id }, db).result).toBe("INVALID");
    }
    expect(db.get<{ c: number }>("select count(*) as c from tickets where status = 'checked_in'")!.c).toBe(0);
  });

  it("returns WRONG_EVENT when the ticket belongs to a different event than the scanner session", async () => {
    const user = newCustomer("wrongevent@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    const db = getDb();
    // Admin can scan every event, but a JTS ticket is not valid at the Workshop event.
    const res = validateAndCheckin({ token: tickets[0].token, staffUserId: admin().id, eventId: WS }, db);
    expect(res.result).toBe("WRONG_EVENT");
    expect(db.get<{ status: string }>("select status from tickets where id = ?", tickets[0].ticketId)!.status).toBe("valid");
    expect(validateAndCheckin({ token: tickets[0].token, staffUserId: admin().id, eventId: JTS }, db).result).toBe("VALID");
  });

  it("denies check-in to customers and to staff of a different organization or event", async () => {
    const user = newCustomer("denied@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    const db = getDb();
    expect(() => validateAndCheckin({ token: tickets[0].token, staffUserId: user.id }, db)).toThrow(TicketAuthError);
    expect(() => validateAndCheckin({ token: tickets[0].token, staffUserId: customer().id }, db)).toThrow(TicketAuthError);
    expect(() => validateAndCheckin({ token: tickets[0].token, staffUserId: owner2().id }, db)).toThrow(TicketAuthError);
    expect(() => validateAndCheckin({ token: tickets[0].token, staffUserId: staff().id, eventId: NMF }, db)).toThrow(TicketAuthError);
    // A platform admin may scan any event, so a JTS ticket presented at the NMF session is WRONG_EVENT.
    expect(validateAndCheckin({ token: tickets[0].token, staffUserId: admin().id, eventId: NMF }, db).result).toBe("WRONG_EVENT");
    // None of the denied attempts changed the ticket
    expect(db.get<{ status: string; checked_in_at: string | null }>("select status, checked_in_at from tickets where id = ?", tickets[0].ticketId)).toEqual({ status: "valid", checked_in_at: null });
    expect(db.get<{ c: number }>("select count(*) as c from audit_logs where action = 'ticket.checked_in'")!.c).toBe(0);
  });

  it("allows org owners and event-scoped event_staff only on their events", async () => {
    const db = getDb();
    const jtsBuyer = newCustomer("jtsbuyer@example.com");
    const wsBuyer = newCustomer("wsbuyer@example.com");
    const nmfBuyer = newCustomer("nmfbuyer@example.com");
    const jtsTicket = (await paidTickets(jtsBuyer.id, jtsBuyer.email)).tickets[0];
    const wsTicket = (await paidTickets(wsBuyer.id, wsBuyer.email, [{ kind: "ticket", refId: "ws-reg", qty: 1 }])).tickets[0];
    const nmfTicket = (await paidTickets(nmfBuyer.id, nmfBuyer.email, [{ kind: "ticket", refId: "nmf-reg", qty: 1 }])).tickets[0];
    expect(wsTicket.eventId).toBe(WS);
    expect(nmfTicket.eventId).toBe(NMF);

    const helper = signUp({ email: "scanner@example.com", name: "Scanner Helper", password: PASSWORD }).user;
    assignEventStaff({ eventId: WS, actorUserId: owner().id, email: helper.email });
    // helper has event-scoped access to WS only, without tenant permissions
    expect(() => validateAndCheckin({ token: jtsTicket.token, staffUserId: helper.id }, db)).toThrow(TicketAuthError);
    expect(() => validateAndCheckin({ token: nmfTicket.token, staffUserId: helper.id }, db)).toThrow(TicketAuthError);
    // helper claiming a WS session with a JTS ticket: WS is allowed for them, so the mismatch is WRONG_EVENT
    expect(validateAndCheckin({ token: jtsTicket.token, staffUserId: helper.id, eventId: WS }, db).result).toBe("WRONG_EVENT");
    expect(validateAndCheckin({ token: wsTicket.token, staffUserId: helper.id, eventId: WS }, db).result).toBe("VALID");
    expect(validateAndCheckin({ token: wsTicket.token, staffUserId: helper.id }, db).result).toBe("ALREADY_CHECKED_IN");
    // Owner can check in their own org's ticket, but not another org's event
    expect(validateAndCheckin({ token: jtsTicket.token, staffUserId: owner().id }, db).result).toBe("VALID");
    expect(() => validateAndCheckin({ token: nmfTicket.token, staffUserId: owner().id }, db)).toThrow(TicketAuthError);
  });

  it("adds ticketsForUser derived QR tokens for the wallet after check-in too", async () => {
    const user = newCustomer("wallet@example.com");
    const { tickets } = await paidTickets(user.id, user.email);
    validateAndCheckin({ token: tickets[0].token, staffUserId: staff().id });
    const wallet = ticketsForUser(user.id);
    expect(wallet.find((t) => t.ticketId === tickets[0].ticketId)).toMatchObject({ status: "checked_in", token: tickets[0].token });
  });
});
