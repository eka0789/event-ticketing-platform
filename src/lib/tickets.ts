import { timingSafeEqual } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { parseTicketToken, ticketToken } from "./tokens";
import { audit, canCheckinEvent } from "./rbac";

export type TicketValidationResult = "VALID" | "ALREADY_CHECKED_IN" | "WRONG_EVENT" | "REFUNDED" | "INVALID";

export type TicketView = {
  ticketId: string; orderId: string; eventId: string; eventTitle: string; ticketTypeId: string; category: string; holderName: string;
  status: string; issuedAt: string; checkedInAt: string | null; token: string; qrPayload: string;
};

type TicketRow = { id: string; order_id: string; order_item_id: string; event_id: string; ticket_type_id: string; holder_name: string; token_hash: string; status: string; issued_at: string; checked_in_at: string | null; checked_in_by: string | null; checked_in_event_id: string | null; event_title: string; category_name: string; order_status?: string };

export class TicketAuthError extends Error {
  constructor(message: string, public status = 403) {
    super(message);
  }
}

/** Raw QR token is re-derived server-side for the authorized owner only; only its hash is stored. */
function toView(row: TicketRow): TicketView {
  return {
    ticketId: row.id, orderId: row.order_id, eventId: row.event_id, eventTitle: row.event_title, ticketTypeId: row.ticket_type_id, category: row.category_name,
    holderName: row.holder_name, status: row.status, issuedAt: row.issued_at, checkedInAt: row.checked_in_at, token: ticketToken(row.id), qrPayload: ticketToken(row.id),
  };
}

const TICKET_SELECT = `
  select t.*, e.title as event_title, tt.name as category_name, o.status as order_status
    from tickets t
    join events e on e.id = t.event_id
    join ticket_types tt on tt.id = t.ticket_type_id
    join orders o on o.id = t.order_id`;

export function ticketsForOrder(orderId: string, db: AppDb = getDb()): TicketView[] {
  return db.all<TicketRow>(`${TICKET_SELECT} where t.order_id = ? order by t.issued_at, t.rowid`, orderId).map(toView);
}

export function ticketsForUser(userId: string, db: AppDb = getDb()): TicketView[] {
  return db.all<TicketRow>(`${TICKET_SELECT} where o.user_id = ? order by t.issued_at desc, t.rowid`, userId).map(toView);
}

export function listEventAttendees(eventId: string, db: AppDb = getDb()) {
  return db.all<TicketRow & { email: string; order_status: string }>(
    `select t.*, e.title as event_title, tt.name as category_name, o.email as email, o.status as order_status
       from tickets t join events e on e.id = t.event_id join ticket_types tt on tt.id = t.ticket_type_id
       join orders o on o.id = t.order_id where t.event_id = ? order by t.issued_at desc, t.rowid`, eventId,
  ).map((r) => ({
    ticketId: r.id, orderId: r.order_id, email: r.email, holderName: r.holder_name, category: r.category_name, status: r.status,
    issuedAt: r.issued_at, checkedInAt: r.checked_in_at, orderStatus: r.order_status,
  }));
}

function matchesHash(stored: string, given: string): boolean {
  const a = Buffer.from(stored);
  const b = Buffer.from(given);
  return a.length === b.length && timingSafeEqual(a, b);
}

const BLOCKED_ORDER_STATUSES = new Set(["refund_pending", "refunded", "partially_refunded", "cancelled"]);

/** Atomic, event-scoped scan. Checks event authorization before looking up tokens to avoid
 *  exposing a token-validity oracle to unauthorized callers. */
export function validateAndCheckin(input: { token: string; eventId?: string | null; staffUserId: string; now?: string }, db: AppDb = getDb()): { result: TicketValidationResult; ticket?: { ticketId: string; eventId: string; eventTitle: string; category: string; holderName: string; checkedInAt: string | null } } {
  const eventId = input.eventId ?? null;
  if (eventId && !canCheckinEvent(db, input.staffUserId, eventId)) {
    throw new TicketAuthError("Anda tidak ditugaskan untuk check-in event ini");
  }
  const parsed = parseTicketToken(input.token ?? "");
  if (!parsed) return { result: "INVALID" };
  return db.tx(() => {
    const now = input.now ?? nowIso();
    const row = db.get<TicketRow>(`${TICKET_SELECT} where t.id = ?`, parsed.ticketId);
    if (!row || !matchesHash(row.token_hash, parsed.hash)) return { result: "INVALID" };

    if (eventId) {
      if (row.event_id !== eventId) return { result: "WRONG_EVENT" };
    } else if (!canCheckinEvent(db, input.staffUserId, row.event_id)) {
      throw new TicketAuthError("Anda tidak ditugaskan untuk check-in tiket ini");
    }

    const summary = { ticketId: row.id, eventId: row.event_id, eventTitle: row.event_title, category: row.category_name, holderName: row.holder_name, checkedInAt: row.checked_in_at };
    if (row.status === "refunded" || row.status === "cancelled" || (row.order_status && BLOCKED_ORDER_STATUSES.has(row.order_status))) {
      return { result: "REFUNDED", ticket: summary };
    }
    if (row.status === "checked_in") return { result: "ALREADY_CHECKED_IN", ticket: summary };
    if (row.status !== "valid") return { result: "INVALID" };

    const r = db.run(
      "update tickets set status = 'checked_in', checked_in_at = ?, checked_in_by = ?, checked_in_event_id = ? where id = ? and status = 'valid'",
      now, input.staffUserId, row.event_id, row.id,
    );
    if (r.changes !== 1) return { result: "ALREADY_CHECKED_IN", ticket: summary };
    audit(db, { actorUserId: input.staffUserId, actorRole: "checkin_staff", action: "ticket.checked_in", targetType: "ticket", targetId: row.id, meta: { eventId: row.event_id } });
    return { result: "VALID", ticket: { ...summary, checkedInAt: now } };
  });
}

export type EventCheckinStats = { eventId: string; total: number; valid: number; checkedIn: number; refunded: number; cancelled: number };

export function eventCheckinStats(eventId: string, db: AppDb = getDb()): EventCheckinStats {
  const rows = db.all<{ status: string; c: number }>(
    "select status, count(*) as c from tickets where event_id = ? group by status",
    eventId,
  );
  const count = (s: string) => Number(rows.find((r) => r.status === s)?.c ?? 0);
  const valid = count("valid");
  const checkedIn = count("checked_in");
  const refunded = count("refunded");
  const cancelled = count("cancelled");
  return { eventId, total: valid + checkedIn + refunded + cancelled, valid, checkedIn, refunded, cancelled };
}
