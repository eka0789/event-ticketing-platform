import { NextResponse } from "next/server";
import { z } from "zod";
import { CatalogError, createEvent } from "@/lib/catalog";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { hasOrgPerm } from "@/lib/rbac";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";

const Schema = z.object({
  orgId: z.string().min(1).max(80),
  title: z.string().min(3).max(160),
  category: z.string().max(60).optional(),
  city: z.string().min(1).max(80),
  venue: z.string().min(1).max(160),
  date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  description: z.string().max(2000).optional(),
  coverUrl: z.string().max(500).optional(),
  emoji: z.string().max(16).optional(),
  tickets: z.array(z.object({ name: z.string().min(1).max(80), price: z.number().int().min(0).max(1_000_000_000), quota: z.number().int().min(1).max(1_000_000), desc: z.string().max(200).optional() })).min(1).max(8),
});

/** Organizer creates a published event with its ticket types. Requires events.manage on the org. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Data event tidak valid");
  if (!hasOrgPerm(getDb(), user.id, parsed.data.orgId, "events.manage")) return apiError(403, "FORBIDDEN", "Anda tidak memiliki izin membuat event di organisasi ini");
  try {
    const event = createEvent(parsed.data.orgId, user.id, {
      title: parsed.data.title, category: parsed.data.category, city: parsed.data.city, venue: parsed.data.venue, date: parsed.data.date,
      description: parsed.data.description, coverUrl: parsed.data.coverUrl, emoji: parsed.data.emoji, tickets: parsed.data.tickets,
    });
    return NextResponse.json({ event }, { status: 201 });
  } catch (err) {
    if (err instanceof CatalogError) return apiError(422, "INVALID_EVENT", err.message);
    return apiError(500, "SERVER_ERROR", "Gagal membuat event");
  }
}
