import { randomBytes, randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { audit } from "./rbac";

export type PublicTicketType = { id: string; name: string; price: number; quota: number; sold: number; reserved: number; desc: string; remaining: number };
export type PublicEvent = {
  id: string; orgId: string; slug: string; title: string; category: string; city: string; venue: string; date: string;
  emoji: string; color: string; desc: string; organizer: string; rating: number; attendees: number; tickets: PublicTicketType[];
};
export type PublicProduct = { id: string; orgId: string; name: string; category: string; price: number; stock: number; available: number; emoji: string; desc: string };

type EventRow = { id: string; org_id: string; slug: string; title: string; category: string; city: string; venue: string; starts_at: string; description: string; emoji: string; color: string; organizer_name: string; rating: number; attendees: number };
type TicketRow = { id: string; event_id: string; name: string; price: number; quota: number; sold: number; reserved: number; description: string };

function toEvent(row: EventRow, tickets: TicketRow[]): PublicEvent {
  return {
    id: row.id, orgId: row.org_id, slug: row.slug, title: row.title, category: row.category, city: row.city, venue: row.venue, date: row.starts_at,
    emoji: row.emoji, color: row.color, desc: row.description, organizer: row.organizer_name, rating: row.rating, attendees: row.attendees,
    tickets: tickets.filter((t) => t.event_id === row.id).map((t) => ({
      id: t.id, name: t.name, price: t.price, quota: t.quota, sold: t.sold, reserved: t.reserved, desc: t.description,
      remaining: Math.max(0, t.quota - t.sold - t.reserved),
    })),
  };
}

export function listPublicEvents(db: AppDb = getDb()): PublicEvent[] {
  const events = db.all<EventRow>("select * from events where status = 'published' order by starts_at");
  const tickets = db.all<TicketRow>("select * from ticket_types order by sort, name");
  return events.map((e) => toEvent(e, tickets));
}

export function getPublicEvent(slug: string, db: AppDb = getDb()): PublicEvent | null {
  const row = db.get<EventRow>("select * from events where slug = ? and status = 'published'", slug);
  if (!row) return null;
  const tickets = db.all<TicketRow>("select * from ticket_types where event_id = ? order by sort, name", row.id);
  return toEvent(row, tickets);
}

export function getEventById(id: string, db: AppDb = getDb()): PublicEvent | null {
  const row = db.get<EventRow>("select * from events where id = ?", id);
  if (!row) return null;
  return toEvent(row, db.all<TicketRow>("select * from ticket_types where event_id = ? order by sort, name", row.id));
}

export function listProducts(db: AppDb = getDb()): PublicProduct[] {
  return db.all<{ id: string; org_id: string; name: string; category: string; price: number; stock: number; reserved: number; emoji: string; description: string }>(
    "select * from products where active = 1 order by sort, name",
  ).map((p) => ({ id: p.id, orgId: p.org_id, name: p.name, category: p.category, price: p.price, stock: p.stock, available: Math.max(0, p.stock - p.reserved), emoji: p.emoji, desc: p.description }));
}

export function listOrgEvents(orgId: string, db: AppDb = getDb()): PublicEvent[] {
  const events = db.all<EventRow>("select * from events where org_id = ? order by starts_at", orgId);
  const tickets = db.all<TicketRow>("select t.* from ticket_types t join events e on e.id = t.event_id where e.org_id = ? order by t.sort, t.name", orgId);
  return events.map((e) => toEvent(e, tickets));
}

export function listOrgProducts(orgId: string, db: AppDb = getDb()) {
  return db.all<{ id: string; name: string; category: string; price: number; stock: number; reserved: number; active: number }>(
    "select id, name, category, price, stock, reserved, active from products where org_id = ? order by sort, name", orgId,
  );
}

export type NewTicketType = { name: string; price: number; quota: number; desc?: string | undefined };
export type NewEventInput = {
  title: string; category?: string | undefined; city: string; venue: string; date: string; description?: string | undefined; emoji?: string | undefined; color?: string | undefined;
  tickets: NewTicketType[];
};

export class CatalogError extends Error {}

export function createEvent(orgId: string, actorUserId: string, input: NewEventInput, db: AppDb = getDb()): PublicEvent {
  const title = input.title?.trim();
  if (!title || title.length < 3) throw new CatalogError("Judul event minimal 3 karakter");
  if (!input.city?.trim() || !input.venue?.trim()) throw new CatalogError("Kota dan venue wajib diisi");
  if (!/^\d{4}-\d{2}-\d{2}$/.test(input.date ?? "")) throw new CatalogError("Tanggal harus format YYYY-MM-DD");
  if (!Array.isArray(input.tickets) || input.tickets.length < 1 || input.tickets.length > 8) throw new CatalogError("Sediakan 1 sampai 8 tipe tiket");
  const names = new Set<string>();
  for (const t of input.tickets) {
    if (!t.name?.trim()) throw new CatalogError("Nama tipe tiket wajib diisi");
    if (names.has(t.name.trim().toLowerCase())) throw new CatalogError("Nama tipe tiket harus unik");
    names.add(t.name.trim().toLowerCase());
    if (!Number.isInteger(t.price) || t.price < 0) throw new CatalogError("Harga tiket harus bilangan bulat rupiah >= 0");
    if (!Number.isInteger(t.quota) || t.quota < 1 || t.quota > 1_000_000) throw new CatalogError("Kuota tiket harus 1 sampai 1.000.000");
  }
  return db.tx(() => {
    const org = db.get<{ name: string }>("select name from organizations where id = ?", orgId);
    if (!org) throw new CatalogError("Organisasi tidak ditemukan");
    const id = `evt-${randomUUID()}`;
    const base = title.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 48) || "event";
    let slug = base;
    while (db.get("select 1 as x from events where slug = ?", slug)) slug = `${base}-${randomBytes(2).toString("hex")}`;
    const now = nowIso();
    db.run(
      `insert into events (id, org_id, slug, title, category, city, venue, starts_at, description, emoji, color, organizer_name, rating, attendees, status, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'published', ?)`,
      id, orgId, slug, title, input.category?.trim() || "Komunitas", input.city.trim(), input.venue.trim(), input.date, input.description?.trim() || "", input.emoji?.trim() || "🎫", input.color?.trim() || "from-indigo-600 to-fuchsia-600", org.name, now,
    );
    input.tickets.forEach((t, i) => {
      db.run("insert into ticket_types (id, event_id, name, price, quota, sold, reserved, description, sort) values (?, ?, ?, ?, ?, 0, 0, ?, ?)", `tt-${randomUUID()}`, id, t.name.trim(), t.price, t.quota, t.desc?.trim() || "", i);
    });
    audit(db, { actorUserId, actorRole: "organizer", action: "event.created", targetType: "event", targetId: id, meta: { orgId, title } });
    return getEventById(id, db)!;
  });
}
