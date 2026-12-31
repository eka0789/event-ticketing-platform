import { NextResponse } from "next/server";
import { z } from "zod";
import { TicketAuthError, validateAndCheckin } from "@/lib/tickets";
import { currentUser } from "@/lib/session";
import { apiError, crossOriginRejected, readJson } from "@/lib/http";
import { checkRateLimitAsync, clientIp } from "@/lib/rate-limit";

const Schema = z.object({ token: z.string().min(8).max(300), eventId: z.string().max(120).optional().nullable() });

/** Event-scoped check-in: the signed-in staff member must be assigned to the event. */
export async function POST(req: Request) {
  const cross = crossOriginRejected(req);
  if (cross) return cross;
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk sebagai staff check-in");

  const limit = await checkRateLimitAsync(`checkin:${user.id}:${clientIp(req)}`, { limit: 120, windowMs: 60_000 });
  if (!limit.ok) {
    return NextResponse.json(
      { error: { code: "RATE_LIMITED", message: "Terlalu banyak permintaan validasi tiket. Tunggu sebentar." } },
      { status: 429, headers: { "Retry-After": String(limit.retryAfterSec) } }
    );
  }

  const parsed = Schema.safeParse(await readJson(req));
  if (!parsed.success) return apiError(422, "INVALID_INPUT", "Kode tiket tidak valid");
  try {
    const { result, ticket } = validateAndCheckin({ token: parsed.data.token, eventId: parsed.data.eventId ?? null, staffUserId: user.id });
    return NextResponse.json({
      result,
      ticket: ticket ? { ticketId: ticket.ticketId, eventId: ticket.eventId, title: ticket.eventTitle, category: ticket.category, holderName: ticket.holderName, checkedInAt: ticket.checkedInAt } : null,
    });
  } catch (err) {
    if (err instanceof TicketAuthError) return apiError(err.status, "FORBIDDEN", err.message);
    return apiError(500, "SERVER_ERROR", "Validasi tiket gagal");
  }
}
