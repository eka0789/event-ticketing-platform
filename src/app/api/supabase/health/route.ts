import { NextResponse } from "next/server";
import { createClient } from "@/lib/supabase/server";

export const dynamic = "force-dynamic";

export async function GET() {
  try {
    const supabase = await createClient();
    const [eventsRes, ticketTypesCountRes, productsCountRes] = await Promise.all([
      supabase
        .from("events")
        .select("id, slug, title, city, status, starts_at", { count: "exact" })
        .order("starts_at", { ascending: true })
        .limit(5),
      supabase.from("ticket_types").select("id", { count: "exact", head: true }),
      supabase.from("products").select("id", { count: "exact", head: true }),
    ]);

    const firstError =
      eventsRes.error ?? ticketTypesCountRes.error ?? productsCountRes.error;

    if (firstError) {
      console.error("[supabase/health] query error:", firstError.message);
      return NextResponse.json(
        {
          connected: false,
          error: "Layanan database Supabase tidak tersedia.",
          checkedAt: new Date().toISOString(),
        },
        { status: 503, headers: { "Cache-Control": "no-store" } }
      );
    }

    return NextResponse.json(
      {
        connected: true,
        events: eventsRes.data ?? [],
        counts: {
          events: eventsRes.count ?? 0,
          ticketTypes: ticketTypesCountRes.count ?? 0,
          products: productsCountRes.count ?? 0,
        },
        checkedAt: new Date().toISOString(),
      },
      { headers: { "Cache-Control": "no-store" } }
    );
  } catch (err) {
    console.error("[supabase/health] unexpected error:", err instanceof Error ? err.message : "unknown");
    return NextResponse.json(
      {
        connected: false,
        error: "Layanan database Supabase tidak tersedia.",
        checkedAt: new Date().toISOString(),
      },
      { status: 503, headers: { "Cache-Control": "no-store" } }
    );
  }
}
