import { randomBytes, randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { audit } from "./rbac";
import { expireStaleOrdersIfDue } from "./commerce";

export type EventStatus = "draft" | "published" | "cancelled";
export type PublicTicketType = { id: string; name: string; price: number; quota: number; sold: number; reserved: number; desc: string; remaining: number };
export type PublicEvent = {
  id: string; orgId: string; slug: string; title: string; category: string; city: string; venue: string; date: string;
  emoji: string; color: string; desc: string; coverUrl: string; organizer: string; rating: number; attendees: number; status: EventStatus; tickets: PublicTicketType[];
};
export type PublicProduct = { id: string; orgId: string; name: string; category: string; price: number; stock: number; available: number; emoji: string; desc: string };

type EventRow = { id: string; org_id: string; slug: string; title: string; category: string; city: string; venue: string; starts_at: string; description: string; cover_url?: string; emoji: string; color: string; organizer_name: string; rating: number; attendees: number; status: EventStatus };
type TicketRow = { id: string; event_id: string; name: string; price: number; quota: number; sold: number; reserved: number; description: string };

function toEvent(row: EventRow, tickets: TicketRow[]): PublicEvent {
  return {
    id: row.id, orgId: row.org_id, slug: row.slug, title: row.title, category: row.category, city: row.city, venue: row.venue, date: row.starts_at,
    emoji: row.emoji, color: row.color, desc: row.description, coverUrl: row.cover_url ?? "", organizer: row.organizer_name, rating: row.rating, attendees: row.attendees, status: row.status,
    tickets: tickets.filter((t) => t.event_id === row.id).map((t) => ({
      id: t.id, name: t.name, price: t.price, quota: t.quota, sold: t.sold, reserved: t.reserved, desc: t.description,
      remaining: Math.max(0, t.quota - t.sold - t.reserved),
    })),
  };
}

export function listPublicEvents(db: AppDb = getDb()): PublicEvent[] {
  expireStaleOrdersIfDue(db);
  const events = db.all<EventRow>("select * from events where status = 'published' order by starts_at");
  const tickets = db.all<TicketRow>("select * from ticket_types order by sort, name");
  return events.map((e) => toEvent(e, tickets));
}

export function getPublicEvent(slug: string, db: AppDb = getDb()): PublicEvent | null {
  expireStaleOrdersIfDue(db);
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
  expireStaleOrdersIfDue(db);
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
  ).map((p) => ({ id: p.id, name: p.name, category: p.category, price: p.price, stock: p.stock, reserved: p.reserved, active: p.active }));
}

export type NewTicketType = { name: string; price: number; quota: number; desc?: string | undefined };
export type NewEventInput = {
  title: string; category?: string | undefined; city: string; venue: string; date: string; description?: string | undefined; coverUrl?: string | undefined; emoji?: string | undefined; color?: string | undefined;
  tickets: NewTicketType[];
};

export class CatalogError extends Error {}

export function sanitizeCoverUrl(raw: string | undefined): string {
  const trimmed = raw?.trim() ?? "";
  if (!trimmed) return "";
  if (trimmed.length > 500) throw new CatalogError("URL poster event terlalu panjang (maks 500 karakter)");
  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    throw new CatalogError("URL poster event tidak valid");
  }
  if (parsed.protocol !== "https:") {
    throw new CatalogError("URL poster event wajib menggunakan protokol HTTPS");
  }
  return parsed.toString();
}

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
    const coverUrl = sanitizeCoverUrl(input.coverUrl);
    db.run(
      `insert into events (id, org_id, slug, title, category, city, venue, starts_at, description, cover_url, emoji, color, organizer_name, rating, attendees, status, created_at)
       values (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 0, 0, 'published', ?)`,
      id, orgId, slug, title, input.category?.trim() || "Komunitas", input.city.trim(), input.venue.trim(), input.date, input.description?.trim() || "", coverUrl, input.emoji?.trim() || "🎫", input.color?.trim() || "from-indigo-600 to-fuchsia-600", org.name, now,
    );
    input.tickets.forEach((t, i) => {
      db.run("insert into ticket_types (id, event_id, name, price, quota, sold, reserved, description, sort) values (?, ?, ?, ?, ?, 0, 0, ?, ?)", `tt-${randomUUID()}`, id, t.name.trim(), t.price, t.quota, t.desc?.trim() || "", i);
    });
    audit(db, { actorUserId, actorRole: "organizer", action: "event.created", targetType: "event", targetId: id, meta: { orgId, title } });
    return getEventById(id, db)!;
  });
}

export type UpdateEventPatch = {
  title?: string;
  category?: string;
  city?: string;
  venue?: string;
  date?: string;
  description?: string;
  coverUrl?: string;
  status?: EventStatus;
};

export function updateEvent(eventId: string, orgId: string, actorUserId: string, patch: UpdateEventPatch, db: AppDb = getDb()): PublicEvent {
  return db.tx(() => {
    const existing = db.get<EventRow>("select * from events where id = ? and org_id = ?", eventId, orgId);
    if (!existing) throw new CatalogError("Event tidak ditemukan di organisasi ini");
    const title = patch.title !== undefined ? patch.title.trim() : existing.title;
    if (title.length < 3) throw new CatalogError("Judul event minimal 3 karakter");
    const city = patch.city !== undefined ? patch.city.trim() : existing.city;
    const venue = patch.venue !== undefined ? patch.venue.trim() : existing.venue;
    if (!city || !venue) throw new CatalogError("Kota dan venue wajib diisi");
    const date = patch.date !== undefined ? patch.date.trim() : existing.starts_at;
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) throw new CatalogError("Tanggal harus format YYYY-MM-DD");
    const category = patch.category !== undefined ? (patch.category.trim() || "Komunitas") : existing.category;
    const description = patch.description !== undefined ? patch.description.trim() : existing.description;
    const coverUrl = patch.coverUrl !== undefined ? sanitizeCoverUrl(patch.coverUrl) : (existing.cover_url ?? "");
    const status = patch.status ?? existing.status;
    if (status !== "draft" && status !== "published" && status !== "cancelled") {
      throw new CatalogError("Status event tidak valid");
    }
    db.run(
      "update events set title = ?, category = ?, city = ?, venue = ?, starts_at = ?, description = ?, cover_url = ?, status = ? where id = ? and org_id = ?",
      title, category, city, venue, date, description, coverUrl, status, eventId, orgId,
    );
    audit(db, { actorUserId, actorRole: "organizer", action: "event.updated", targetType: "event", targetId: eventId, meta: { orgId, status, title } });
    return getEventById(eventId, db)!;
  });
}

export function addTicketType(eventId: string, orgId: string, actorUserId: string, input: NewTicketType, db: AppDb = getDb()): PublicEvent {
  const name = input.name?.trim();
  if (!name) throw new CatalogError("Nama tipe tiket wajib diisi");
  if (!Number.isInteger(input.price) || input.price < 0) throw new CatalogError("Harga tiket harus bilangan bulat rupiah >= 0");
  if (!Number.isInteger(input.quota) || input.quota < 1 || input.quota > 1_000_000) throw new CatalogError("Kuota tiket harus 1 sampai 1.000.000");

  return db.tx(() => {
    const existing = db.get<{ id: string }>("select id from events where id = ? and org_id = ?", eventId, orgId);
    if (!existing) throw new CatalogError("Event tidak ditemukan di organisasi ini");
    const dup = db.get("select 1 as x from ticket_types where event_id = ? and lower(name) = lower(?)", eventId, name);
    if (dup) throw new CatalogError("Nama tipe tiket harus unik");
    const sort = (db.get<{ m: number | null }>("select max(sort) as m from ticket_types where event_id = ?", eventId)?.m ?? -1) + 1;
    const id = `tt-${randomUUID()}`;
    db.run(
      "insert into ticket_types (id, event_id, name, price, quota, sold, reserved, description, sort) values (?, ?, ?, ?, ?, 0, 0, ?, ?)",
      id, eventId, name, input.price, input.quota, input.desc?.trim() || "", sort,
    );
    audit(db, { actorUserId, actorRole: "organizer", action: "ticket_type.created", targetType: "event", targetId: eventId, meta: { orgId, ticketTypeId: id, name, price: input.price, quota: input.quota } });
    return getEventById(eventId, db)!;
  });
}

export type NewProductInput = {
  name: string;
  category?: string;
  price: number;
  stock: number;
  emoji?: string;
  description?: string;
};

export type UpdateProductPatch = {
  name?: string;
  category?: string;
  price?: number;
  stock?: number;
  emoji?: string;
  description?: string;
  active?: boolean;
};

export type OrgProductView = { id: string; orgId: string; name: string; category: string; price: number; stock: number; reserved: number; emoji: string; description: string; active: boolean };

function rowToOrgProduct(r: { id: string; org_id: string; name: string; category: string; price: number; stock: number; reserved: number; emoji: string; description: string; active: number }): OrgProductView {
  return { id: r.id, orgId: r.org_id, name: r.name, category: r.category, price: r.price, stock: r.stock, reserved: r.reserved, emoji: r.emoji, description: r.description, active: r.active === 1 };
}

export function createProduct(orgId: string, actorUserId: string, input: NewProductInput, db: AppDb = getDb()): OrgProductView {
  const name = input.name?.trim();
  if (!name || name.length < 2) throw new CatalogError("Nama produk minimal 2 karakter");
  if (!Number.isInteger(input.price) || input.price < 0 || input.price > 1_000_000_000) throw new CatalogError("Harga produk harus bilangan bulat rupiah >= 0");
  if (!Number.isInteger(input.stock) || input.stock < 0 || input.stock > 1_000_000) throw new CatalogError("Stok produk harus 0 sampai 1.000.000");

  return db.tx(() => {
    if (!db.get("select 1 as x from organizations where id = ?", orgId)) throw new CatalogError("Organisasi tidak ditemukan");
    const id = `prd-${randomUUID().slice(0, 12)}`;
    const sort = (db.get<{ m: number | null }>("select max(sort) as m from products where org_id = ?", orgId)?.m ?? -1) + 1;
    db.run(
      "insert into products (id, org_id, name, category, price, stock, reserved, emoji, description, active, sort) values (?, ?, ?, ?, ?, ?, 0, ?, ?, 1, ?)",
      id, orgId, name, input.category?.trim() || "Merchandise", input.price, input.stock, input.emoji?.trim() || "📦", input.description?.trim() || "", sort,
    );
    audit(db, { actorUserId, actorRole: "organizer", action: "product.created", targetType: "product", targetId: id, meta: { orgId, name, price: input.price, stock: input.stock } });
    return rowToOrgProduct(db.get("select * from products where id = ?", id)!);
  });
}

export function updateProduct(productId: string, orgId: string, actorUserId: string, patch: UpdateProductPatch, db: AppDb = getDb()): OrgProductView {
  return db.tx(() => {
    const existing = db.get<{ id: string; org_id: string; name: string; category: string; price: number; stock: number; reserved: number; emoji: string; description: string; active: number }>(
      "select * from products where id = ? and org_id = ?", productId, orgId,
    );
    if (!existing) throw new CatalogError("Produk tidak ditemukan di organisasi ini");
    const name = patch.name !== undefined ? patch.name.trim() : existing.name;
    if (name.length < 2) throw new CatalogError("Nama produk minimal 2 karakter");
    const price = patch.price !== undefined ? patch.price : existing.price;
    if (!Number.isInteger(price) || price < 0 || price > 1_000_000_000) throw new CatalogError("Harga produk harus bilangan bulat rupiah >= 0");
    const stock = patch.stock !== undefined ? patch.stock : existing.stock;
    if (!Number.isInteger(stock) || stock < existing.reserved || stock > 1_000_000) {
      throw new CatalogError(`Stok tidak boleh lebih kecil dari jumlah yang sedang ditahan (${existing.reserved})`);
    }
    const category = patch.category !== undefined ? (patch.category.trim() || "Merchandise") : existing.category;
    const emoji = patch.emoji !== undefined ? (patch.emoji.trim() || "📦") : existing.emoji;
    const description = patch.description !== undefined ? patch.description.trim() : existing.description;
    const active = patch.active !== undefined ? (patch.active ? 1 : 0) : existing.active;
    db.run(
      "update products set name = ?, category = ?, price = ?, stock = ?, emoji = ?, description = ?, active = ? where id = ? and org_id = ?",
      name, category, price, stock, emoji, description, active, productId, orgId,
    );
    audit(db, { actorUserId, actorRole: "organizer", action: "product.updated", targetType: "product", targetId: productId, meta: { orgId, name, price, stock, active: active === 1 } });
    return rowToOrgProduct(db.get("select * from products where id = ?", productId)!);
  });
}
