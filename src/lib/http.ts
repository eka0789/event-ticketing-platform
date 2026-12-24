import { NextResponse } from "next/server";

/** JSON error envelope: { error: { code, message } }. */
export function apiError(status: number, code: string, message: string) {
  return NextResponse.json({ error: { code, message } }, { status });
}

/** Cookie-authenticated mutations must come from our own origin. Non-browser clients (no Origin and
 *  no Sec-Fetch-Site headers) pass; browsers always send at least one of them on cross-site POSTs. */
export function crossOriginRejected(req: Request): NextResponse | null {
  const origin = req.headers.get("origin");
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.get("host")) return apiError(403, "CROSS_ORIGIN", "Permintaan lintas origin ditolak");
    } catch {
      return apiError(403, "CROSS_ORIGIN", "Origin tidak valid");
    }
  }
  const site = req.headers.get("sec-fetch-site");
  if (site && site !== "same-origin" && site !== "none") return apiError(403, "CROSS_ORIGIN", "Permintaan lintas situs ditolak");
  return null;
}

export async function readJson(req: Request): Promise<unknown> {
  return req.json().catch(() => null);
}

export const errorMessage = (err: unknown, fallback = "Terjadi kesalahan pada server") => (err instanceof Error ? err.message : fallback);
