import type { SupabaseClient } from "@supabase/supabase-js";

export type CatalogTableName = "events" | "ticket_types" | "products";
export type RealtimeConnectionStatus =
  | "CONNECTING"
  | "SUBSCRIBED"
  | "CHANNEL_ERROR"
  | "TIMED_OUT"
  | "CLOSED";

export interface CatalogRealtimeEvent {
  table: CatalogTableName;
  eventType: string;
  timestamp: string;
  summary: string;
}

export interface CatalogRealtimeHandlers {
  onEvent: (event: CatalogRealtimeEvent) => void;
  onStatusChange?: (status: RealtimeConnectionStatus) => void;
}

const CATALOG_TABLES: CatalogTableName[] = ["events", "ticket_types", "products"];

function summarizeRow(row: Record<string, unknown> | null | undefined): string {
  if (!row) return "perubahan baris";
  if (typeof row.title === "string" && row.title) return row.title;
  if (typeof row.name === "string" && row.name) return row.name;
  if (typeof row.slug === "string" && row.slug) return row.slug;
  if (typeof row.id === "string" && row.id) return row.id;
  return "perubahan baris";
}

export function subscribeToCatalogChanges(
  supabase: SupabaseClient,
  handlers: CatalogRealtimeHandlers
): () => void {
  handlers.onStatusChange?.("CONNECTING");

  let channel = supabase.channel("ruang-catalog-realtime");

  for (const table of CATALOG_TABLES) {
    channel = channel.on(
      "postgres_changes",
      { event: "*", schema: "public", table },
      (payload) => {
        const record =
          (payload.new && Object.keys(payload.new).length > 0
            ? (payload.new as Record<string, unknown>)
            : (payload.old as Record<string, unknown>)) ?? null;

        handlers.onEvent({
          table,
          eventType: payload.eventType,
          timestamp: new Date().toISOString(),
          summary: summarizeRow(record),
        });
      }
    );
  }

  channel.subscribe((status) => {
    if (
      status === "SUBSCRIBED" ||
      status === "CHANNEL_ERROR" ||
      status === "TIMED_OUT" ||
      status === "CLOSED"
    ) {
      handlers.onStatusChange?.(status);
    }
  });

  return () => {
    void supabase.removeChannel(channel);
  };
}
