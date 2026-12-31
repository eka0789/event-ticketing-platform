import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import type { PublicEvent, PublicProduct } from "@/lib/catalog";

/**
 * Server-only Supabase Postgres adapter for multi-instance / serverless deployments.
 * Activated explicitly via DATA_BACKEND=supabase alongside SUPABASE_SERVICE_ROLE_KEY
 * (or SUPABASE_SECRET_KEY). Never import this module from Client Components.
 */

function getServiceRoleKey(): string {
  return (
    process.env.SUPABASE_SERVICE_ROLE_KEY?.trim() ||
    process.env.SUPABASE_SECRET_KEY?.trim() ||
    ""
  );
}

export function isSupabaseBackendEnabled(): boolean {
  const mode = process.env.DATA_BACKEND?.trim().toLowerCase();
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  return mode === "supabase" && Boolean(url) && Boolean(getServiceRoleKey());
}

export function createServiceRoleClient(): SupabaseClient {
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL?.trim();
  const key = getServiceRoleKey();
  if (!url || !key) {
    throw new Error("Supabase service role credentials are not configured.");
  }
  return createClient(url, key, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

type SupaEventRow = {
  id: string;
  org_id: string;
  slug: string;
  title: string;
  category: string;
  city: string;
  venue: string;
  starts_at: string;
  description: string;
  cover_url?: string | null;
  emoji: string;
  color: string;
  status: "draft" | "published" | "cancelled";
  organizations?: { name?: string } | Array<{ name?: string }> | null;
  ticket_types?: Array<{
    id: string;
    name: string;
    price: number;
    quota: number;
    sold: number;
    reserved: number;
    description: string;
    sort: number;
  }>;
};

function mapSupabaseEvent(row: SupaEventRow): PublicEvent {
  const orgName = Array.isArray(row.organizations)
    ? row.organizations[0]?.name ?? ""
    : row.organizations?.name ?? "";
  const tickets = (row.ticket_types ?? [])
    .slice()
    .sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name))
    .map((t) => ({
      id: t.id,
      name: t.name,
      price: Number(t.price),
      quota: Number(t.quota),
      sold: Number(t.sold),
      reserved: Number(t.reserved),
      desc: t.description,
      remaining: Math.max(0, Number(t.quota) - Number(t.sold) - Number(t.reserved)),
    }));
  const soldTotal = tickets.reduce((s, t) => s + t.sold, 0);
  return {
    id: row.id,
    orgId: row.org_id,
    slug: row.slug,
    title: row.title,
    category: row.category,
    city: row.city,
    venue: row.venue,
    date: row.starts_at.slice(0, 10),
    emoji: row.emoji,
    color: row.color,
    desc: row.description,
    coverUrl: row.cover_url ?? "",
    organizer: orgName,
    rating: 4.8,
    attendees: soldTotal,
    status: row.status,
    tickets,
  };
}

export async function fetchSupabasePublicEvents(supabase: SupabaseClient = createServiceRoleClient()): Promise<PublicEvent[]> {
  const { data, error } = await supabase
    .from("events")
    .select("id, org_id, slug, title, category, city, venue, starts_at, description, emoji, color, status, organizations(name), ticket_types(id, name, price, quota, sold, reserved, description, sort)")
    .eq("status", "published")
    .order("starts_at", { ascending: true });
  if (error) throw new Error(error.message);
  return ((data ?? []) as SupaEventRow[]).map(mapSupabaseEvent);
}

export async function fetchSupabasePublicEvent(
  slug: string,
  supabase: SupabaseClient = createServiceRoleClient(),
): Promise<PublicEvent | null> {
  const { data, error } = await supabase
    .from("events")
    .select("id, org_id, slug, title, category, city, venue, starts_at, description, emoji, color, status, organizations(name), ticket_types(id, name, price, quota, sold, reserved, description, sort)")
    .eq("slug", slug)
    .eq("status", "published")
    .maybeSingle();
  if (error) throw new Error(error.message);
  return data ? mapSupabaseEvent(data as SupaEventRow) : null;
}

export async function fetchSupabaseProducts(supabase: SupabaseClient = createServiceRoleClient()): Promise<PublicProduct[]> {
  const { data, error } = await supabase
    .from("products")
    .select("id, org_id, name, category, price, stock, reserved, emoji, description")
    .eq("active", true)
    .order("sort", { ascending: true });
  if (error) throw new Error(error.message);
  return (data ?? []).map((p) => ({
    id: p.id,
    orgId: p.org_id,
    name: p.name,
    category: p.category,
    price: Number(p.price),
    stock: Number(p.stock),
    available: Math.max(0, Number(p.stock) - Number(p.reserved)),
    emoji: p.emoji,
    desc: p.description,
  }));
}

export async function rpcConfirmOrderPaid(
  params: { orderId: string; provider: string; providerRef: string; amount: number },
  supabase: SupabaseClient = createServiceRoleClient(),
): Promise<void> {
  const { error } = await supabase.rpc("confirm_order_paid", {
    p_order_id: params.orderId,
    p_provider: params.provider,
    p_provider_ref: params.providerRef,
    p_amount: params.amount,
  });
  if (error) throw new Error(error.message);
}

export async function rpcExpireStaleOrders(
  nowIso?: string,
  supabase: SupabaseClient = createServiceRoleClient(),
): Promise<number> {
  const { data, error } = await supabase.rpc("expire_stale_orders", {
    p_now: nowIso ?? new Date().toISOString(),
  });
  if (error) throw new Error(error.message);
  return Number(data ?? 0);
}

export async function rpcCheckinTicket(
  params: { tokenHash: string; eventId: string; staffId: string },
  supabase: SupabaseClient = createServiceRoleClient(),
): Promise<{ result: string; ticket_id: string | null }> {
  const { data, error } = await supabase.rpc("checkin_ticket", {
    p_token_hash: params.tokenHash,
    p_event_id: params.eventId,
    p_staff_id: params.staffId,
  });
  if (error) throw new Error(error.message);
  const row = Array.isArray(data) ? data[0] : data;
  return { result: row?.result ?? "INVALID", ticket_id: row?.ticket_id ?? null };
}

export async function rpcRequestRefund(
  params: { orderId: string; userId: string; reason: string },
  supabase: SupabaseClient = createServiceRoleClient(),
) {
  const { data, error } = await supabase.rpc("request_refund", {
    p_order_id: params.orderId,
    p_user_id: params.userId,
    p_reason: params.reason,
  });
  if (error) throw new Error(error.message);
  return data;
}

export async function rpcProcessRefundSuccess(
  params: { refundId: string; reviewerId: string; providerRef?: string | null },
  supabase: SupabaseClient = createServiceRoleClient(),
) {
  const { data, error } = await supabase.rpc("process_refund_success", {
    p_refund_id: params.refundId,
    p_reviewer: params.reviewerId,
    p_provider_ref: params.providerRef ?? null,
  });
  if (error) throw new Error(error.message);
  return data;
}
