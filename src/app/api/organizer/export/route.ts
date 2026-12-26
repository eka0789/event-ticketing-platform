import { NextResponse } from "next/server";
import { listOrgEvents } from "@/lib/catalog";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { audit, hasOrgPerm, isPlatformAdmin, isOrgOwnerOrAdmin } from "@/lib/rbac";
import { orgOrders, platformSummary, settlementLines } from "@/lib/reporting";
import { listEventAttendees } from "@/lib/tickets";
import { listRefunds } from "@/lib/refunds";
import { apiError } from "@/lib/http";

export const dynamic = "force-dynamic";

/** CSV cell escaping incl. spreadsheet formula injection protection. */
function csvCell(value: unknown): string {
  let s = value === null || value === undefined ? "" : String(value);
  if (/^(?:[\t\r\n]|\s*[=+\-@])/.test(s)) s = `'${s}`;
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}
const toCsv = (headers: string[], rows: unknown[][]) => [headers, ...rows].map((r) => r.map(csvCell).join(",")).join("\r\n");

/** Organizer exports: orders, attendees, settlement (org-scoped), or full platform report for admin. */
export async function GET(req: Request) {
  const user = await currentUser();
  if (!user) return apiError(401, "UNAUTHENTICATED", "Silakan masuk terlebih dahulu");
  const db = getDb();
  const url = new URL(req.url);
  const type = url.searchParams.get("type") ?? "orders";
  const orgId = url.searchParams.get("orgId") ?? "";
  const admin = isPlatformAdmin(db, user.id);
  const platformType = type === "platform" || type === "refunds";
  if (platformType && !admin) return apiError(403, "FORBIDDEN", "Ekspor ini hanya untuk admin platform");
  if (!platformType && !orgId) return apiError(422, "ORG_REQUIRED", "orgId wajib diisi");
  if (!platformType && !/^[a-zA-Z0-9_-]{1,80}$/.test(orgId)) return apiError(422, "INVALID_ORG", "orgId tidak valid");
  if (!platformType && !db.get("select 1 as x from organizations where id = ?", orgId)) return apiError(404, "ORG_NOT_FOUND", "Organisasi tidak ditemukan");
  const safeOrgId = orgId.replace(/[^a-zA-Z0-9_-]/g, "");
  if (!platformType && orgId && !admin && !isOrgOwnerOrAdmin(db, user.id, orgId) && !hasOrgPerm(db, user.id, orgId, "reports.read") && !hasOrgPerm(db, user.id, orgId, "attendees.read") && !hasOrgPerm(db, user.id, orgId, "finance.read")) {
    return apiError(403, "FORBIDDEN", "Tidak ada akses ekspor untuk organisasi ini");
  }

  let csv = "";
  let filename = "export.csv";
  if (type === "orders" && orgId) {
    if (!hasOrgPerm(db, user.id, orgId, "reports.read") && !hasOrgPerm(db, user.id, orgId, "attendees.read")) return apiError(403, "FORBIDDEN", "Butuh izin laporan");
    const rows = orgOrders(db, orgId);
    csv = toCsv(["order_id", "created_at", "buyer", "email", "status", "subtotal", "discount", "platform_fee", "total", "currency"], rows.map((o) => [o.id, o.createdAt, o.name, o.email, o.status, o.subtotal, o.discount, o.platformFee, o.total, o.currency]));
    filename = `orders-${safeOrgId}.csv`;
  } else if (type === "attendees" && orgId) {
    if (!hasOrgPerm(db, user.id, orgId, "attendees.read")) return apiError(403, "FORBIDDEN", "Butuh izin attendees.read");
    const rows: unknown[][] = [];
    for (const e of listOrgEvents(orgId, db)) for (const a of listEventAttendees(e.id, db)) rows.push([e.title, a.ticketId, a.orderId, a.holderName, a.email, a.category, a.status, a.issuedAt, a.checkedInAt ?? ""]);
    csv = toCsv(["event", "ticket_id", "order_id", "holder", "email", "category", "status", "issued_at", "checked_in_at"], rows);
    filename = `attendees-${safeOrgId}.csv`;
  } else if (type === "settlement" && orgId) {
    if (!hasOrgPerm(db, user.id, orgId, "finance.read")) return apiError(403, "FORBIDDEN", "Butuh izin finance.read");
    const rows = settlementLines(db, orgId);
    csv = toCsv(["order_id", "date", "sales", "platform_fees", "refunds", "fee_returns", "net"], rows.map((r) => [r.orderId, r.createdAt, r.sales, r.platformFees, r.refunds, r.feeReturns, r.net]));
    filename = `settlement-${safeOrgId}.csv`;
  } else if (type === "platform" && admin) {
    const s = platformSummary(db);
    csv = toCsv(["metric", "value"], Object.entries(s).map(([k, v]) => [k, v]));
    filename = "platform-summary.csv";
  } else if (type === "refunds" && admin) {
    const rows = listRefunds(db);
    csv = toCsv(["refund_id", "order_id", "buyer", "email", "amount", "status", "reason", "provider_ref", "created_at"], rows.map((r) => [r.id, r.orderId, r.requesterName, r.requesterEmail, r.amount, r.status, r.reason, r.providerRef ?? "", r.createdAt]));
    filename = "refunds.csv";
  } else {
    return apiError(400, "UNKNOWN_EXPORT", "Jenis ekspor tidak dikenal");
  }

  audit(db, {
    actorUserId: user.id,
    actorRole: admin ? "platform_admin" : "org_member",
    action: `export.${type}`,
    targetType: platformType ? "platform" : "organization",
    targetId: platformType ? "platform" : orgId,
  });

  return new NextResponse(`\uFEFF${csv}`, {
    status: 200,
    headers: { "Content-Type": "text/csv; charset=utf-8", "Content-Disposition": `attachment; filename="${filename}"`, "Cache-Control": "no-store, private" },
  });
}
