import type { SupabaseClient } from "@supabase/supabase-js";

export interface EventSummaryResponse {
  ok: boolean;
  service: string;
  publishedEventsCount: number;
  activeProductsCount: number;
  authenticated: boolean;
  userId: string | null;
  timestamp: string;
}

export async function invokeEventSummary(
  supabase: SupabaseClient
): Promise<EventSummaryResponse> {
  const { data, error } = await supabase.functions.invoke<EventSummaryResponse>(
    "event-summary",
    { method: "POST" }
  );

  if (error) {
    throw new Error(error.message || "Gagal memanggil Edge Function event-summary.");
  }

  if (!data || !data.ok) {
    throw new Error("Respons Edge Function event-summary tidak valid.");
  }

  return data;
}
