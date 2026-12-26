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
      return NextResponse.json(
        {
          connected: false,
          error: firstError.message,
          checkedAt: new Date().toISOString(),
        },
        { status: 503 }
      );
    }

    return NextResponse.json({
      connected: true,
      events: eventsRes.data ?? [],
      counts: {
        events: eventsRes.count ?? 0,
        ticketTypes: ticketTypesCountRes.count ?? 0,
        products: productsCountRes.count ?? 0,
      },
      checkedAt: new Date().toISOString(),
    });
  } catch (err) {
    const message =
      err instanceof Error ? err.message : "Gagal terhubung ke Supabase.";
    return NextResponse.json(
      {
        connected: false,
        error: message,
        checkedAt: new Date().toISOString(),
      },
      { status: 503 }
    );
  }
}
