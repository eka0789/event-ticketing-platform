import { NextResponse } from "next/server";

/** Local demo-only shortcuts (e.g. POST /api/payments, which settles a manual order without
 *  an admin or a verified provider notification) are disabled in production. */
export function demoRouteUnavailable() {
  if (process.env.NODE_ENV !== "production") return null;
  return NextResponse.json(
    { error: "AUTH_NOT_CONFIGURED", message: "Demo commerce routes are disabled in production until authenticated storage is configured." },
    { status: 503 },
  );
}

export const isProduction = () => process.env.NODE_ENV === "production";
