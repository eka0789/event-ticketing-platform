import { NextResponse } from "next/server";
import { timingSafeEqual } from "crypto";
import { runMaintenance } from "@/lib/payments";
import { dispatchOutboxAsync } from "@/lib/reporting";
import { apiError } from "@/lib/http";

/** Scheduled maintenance endpoint (e.g. Vercel Cron every minute):
 *  expires unpaid orders past their hold window and dispatches pending outbox rows.
 *  Protected with `Authorization: Bearer $CRON_SECRET`; fails closed when the secret is unset. */
export async function POST(req: Request) {
  const secret = process.env.CRON_SECRET ?? "";
  if (!secret) return apiError(503, "CRON_NOT_CONFIGURED", "CRON_SECRET belum diatur");
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  const ok = given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
  if (!ok) return apiError(401, "UNAUTHORIZED", "Token cron tidak valid");
  const maintenance = runMaintenance();
  const outbox = await dispatchOutboxAsync();
  return NextResponse.json({
    ...maintenance,
    dispatched: outbox.sent + outbox.skipped,
    outbox,
  });
}
