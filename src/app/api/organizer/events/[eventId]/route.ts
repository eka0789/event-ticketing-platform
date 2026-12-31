import { NextResponse } from "next/server";
import { z } from "zod";
import { addTicketType, CatalogError, updateEvent } from "@/lib/catalog";
import { getDb } from "@/lib/db";
import { hasOrgPerm } from "@/lib/rbac";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  title: z.string().min(3).max(160).optional(),
  category: z.string().max(60).optional(),
  city: z.string().min(1).max(80).optional(),
  venue: z.string().min(1).max(160).optional(),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  description: z.string().max(2000).optional(),
  coverUrl: z.string().max(500).optional(),
  status: z.enum(["draft", "published", "cancelled"]).optional(),
  addTicketType: z
    .object({
      name: z.string().min(1).max(80),
      price: z.number().int().min(0).max(1_000_000_000),
      quota: z.number().int().min(1).max(1_000_000),
      desc: z.string().max(200).optional(),
    })
    .optional(),
});

export async function PATCH(
  req: Request,
  context: { params: Promise<{ eventId: string }> },
) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");

  const { eventId } = await context.params;
  if (!eventId || eventId.length > 80) return apiError(422, "INVALID_INPUT", "ID event tidak valid");

  const db = getDb();
  const ev = db.get<{ id: string; org_id: string }>("select id, org_id from events where id = ?", eventId);
  if (!ev) return apiError(404, "NOT_FOUND", "Event tidak ditemukan");
  if (!hasOrgPerm(db, user.id, ev.org_id, "events.manage")) {
    return apiError(403, "FORBIDDEN", "Anda tidak memiliki izin mengelola event di organisasi ini");
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data pembaruan event tidak valid");

  try {
    let event;
    if (parsed.data.addTicketType) {
      event = addTicketType(eventId, ev.org_id, user.id, parsed.data.addTicketType, db);
    }
    const { addTicketType: _unused, ...patch } = parsed.data;
    void _unused;
    if (Object.values(patch).some((v) => v !== undefined) || !event) {
      event = updateEvent(eventId, ev.org_id, user.id, patch, db);
    }
    return NextResponse.json({ event });
  } catch (err) {
    if (err instanceof CatalogError) return apiError(422, "INVALID_EVENT", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal memperbarui event");
  }
}
