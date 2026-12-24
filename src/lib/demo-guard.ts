import { NextResponse } from "next/server";

/** File-backed demo routes have no user authentication or tenant isolation. */
export function demoRouteUnavailable() {
  if (process.env.NODE_ENV !== "production") return null;
  return NextResponse.json(
    { error: "AUTH_NOT_CONFIGURED", message: "Demo commerce routes are disabled in production until authenticated storage is configured." },
    { status: 503 },
  );
}

export const isProduction = () => process.env.NODE_ENV === "production";
