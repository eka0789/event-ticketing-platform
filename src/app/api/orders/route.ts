import { NextResponse } from "next/server";
import { listOrders } from "@/lib/store";
import { demoRouteUnavailable } from "@/lib/demo-guard";
export const dynamic = "force-dynamic";
export async function GET() {
  const unavailable = demoRouteUnavailable();
  if (unavailable) return unavailable;
  return NextResponse.json({ orders: await listOrders() });
}
