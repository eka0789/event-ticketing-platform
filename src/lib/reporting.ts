import type { AppDb } from "./db";
import { getDb } from "./db";
import { allocateOrderByOrg, loadFeeBpsByOrg, rowToOrder, type OrderRow, type OrderView } from "./commerce";
import { sendOutboxNotification } from "./mailer";
import { audit } from "./rbac";

type LedgerSum = { kind: string; total: number | null };

export type OrgFinance = { grossSales: number; platformFees: number; refunds: number; feeReturns: number; net: number; paidOrders: number };

/** Finance summary for one organization, derived only from the immutable ledger. */
export function orgFinance(db: AppDb, orgId: string): OrgFinance {
  const rows = db.all<LedgerSum>("select kind, sum(amount) as total from ledger where org_id = ? group by kind", orgId);
  const get = (kind: string) => Number(rows.find((r) => r.kind === kind)?.total ?? 0);
  const grossSales = get("sale");
  const platformFees = 0 - get("platform_fee");
  const refunds = 0 - get("refund");
  const feeReturns = get("refund_fee_return");
  const net = grossSales - platformFees - refunds + feeReturns;
  const paidOrders = db.get<{ c: number }>("select count(distinct order_id) as c from ledger where org_id = ? and kind = 'sale'", orgId)?.c ?? 0;
  return { grossSales, platformFees, refunds, feeReturns, net, paidOrders };
}

export type SettlementLine = { orderId: string; sales: number; platformFees: number; refunds: number; feeReturns: number; net: number; createdAt: string };

/** Per-order reconciliation lines for settlement. Payout execution is a manual bank process today. */
export function settlementLines(db: AppDb, orgId: string): SettlementLine[] {
  return db.all<{ order_id: string; sales: number; fees: number; refunds: number; fee_returns: number; created_at: string }>(
    `select order_id,
            sum(case when kind = 'sale' then amount else 0 end) as sales,
            -sum(case when kind = 'platform_fee' then amount else 0 end) as fees,
            -sum(case when kind = 'refund' then amount else 0 end) as refunds,
            sum(case when kind = 'refund_fee_return' then amount else 0 end) as fee_returns,
            min(created_at) as created_at
       from ledger where org_id = ? group by order_id order by min(created_at) desc`,
    orgId,
  ).map((r) => ({ orderId: r.order_id, sales: Number(r.sales), platformFees: Number(r.fees), refunds: Number(r.refunds), feeReturns: Number(r.fee_returns), net: Number(r.sales) - Number(r.fees) - Number(r.refunds) + Number(r.fee_returns), createdAt: r.created_at }));
}

/** Orders scoped to one organization: filters line items and allocates subtotal, discount,
 *  fee and total so cross-tenant order data never leaks between organizers. */
export function orgOrders(db: AppDb, orgId: string): OrderView[] {
  return db
    .all<OrderRow>("select distinct o.* from orders o join order_items i on i.order_id = o.id where i.org_id = ? order by o.created_at desc", orgId)
    .map((r) => {
      const full = rowToOrder(db, r);
      const feeBpsByOrg = loadFeeBpsByOrg(db, full.items.map((i) => i.orgId));
      const split = allocateOrderByOrg(full.items, full.discount, full.platformFee, feeBpsByOrg).find((s) => s.orgId === orgId);
      const orgItems = full.items.filter((i) => i.orgId === orgId);
      if (!split) return { ...full, items: orgItems };
      return {
        ...full,
        subtotal: split.subtotal,
        discount: split.discount,
        platformFee: split.fee,
        total: split.net + split.fee,
        items: orgItems,
      };
    });
}

export type PlatformSummary = {
  ordersTotal: number; paidOrders: number; grossSales: number; feesCollected: number; feeReturns: number; refunds: number;
  platformRevenue: number; organizerNet: number; ticketsIssued: number; checkedIn: number; users: number; organizations: number; events: number; pendingRefunds: number;
};

export function platformSummary(db: AppDb = getDb()): PlatformSummary {
  const rows = db.all<LedgerSum>("select kind, sum(amount) as total from ledger group by kind");
  const get = (kind: string) => Number(rows.find((r) => r.kind === kind)?.total ?? 0);
  const grossSales = get("sale");
  const feesCollected = 0 - get("platform_fee");
  const feeReturns = get("refund_fee_return");
  const refunds = 0 - get("refund");
  const count = (sql: string) => db.get<{ c: number }>(sql)?.c ?? 0;
  return {
    ordersTotal: count("select count(*) as c from orders"),
    paidOrders: count("select count(*) as c from orders where status in ('paid','processing','partially_fulfilled','completed','refund_pending','partially_refunded','refunded')"),
    grossSales, feesCollected, feeReturns, refunds,
    platformRevenue: feesCollected - feeReturns,
    organizerNet: grossSales - feesCollected - refunds + feeReturns,
    ticketsIssued: count("select count(*) as c from tickets"),
    checkedIn: count("select count(*) as c from tickets where status = 'checked_in'"),
    users: count("select count(*) as c from users"),
    organizations: count("select count(*) as c from organizations"),
    events: count("select count(*) as c from events"),
    pendingRefunds: count("select count(*) as c from refunds where status in ('requested','approved')"),
  };
}

export function auditLogs(db: AppDb = getDb(), limit = 100) {
  return db.all<{ id: string; actor_user_id: string | null; actor_role: string; action: string; target_type: string; target_id: string; meta: string; created_at: string }>(
    "select * from audit_logs order by created_at desc, rowid desc limit ?", limit,
  );
}

export function outboxPending(db: AppDb = getDb(), limit = 50) {
  return db.all<{ id: string; topic: string; payload: string; status: string; attempts: number; created_at: string }>("select * from outbox order by created_at desc limit ?", limit);
}

/** Minimal synchronous outbox dispatcher: marks pending notifications as sent via the local audit sink. */
export function dispatchOutbox(db: AppDb = getDb(), limit = 50): number {
  return db.tx(() => {
    const rows = db.all<{ id: string }>("select id from outbox where status = 'pending' order by created_at limit ?", limit);
    for (const r of rows) {
      db.run("update outbox set status = 'sent', attempts = attempts + 1, sent_at = ? where id = ?", new Date().toISOString(), r.id);
    }
    return rows.length;
  });
}

const MAX_OUTBOX_ATTEMPTS = 5;

/**
 * Async outbox dispatcher wired to the transactional email sink (Resend).
 * Falls back cleanly to audit-sink marking when RESEND_API_KEY / MAIL_FROM are unset.
 */
export async function dispatchOutboxAsync(
  db: AppDb = getDb(),
  limit = 50,
): Promise<{ sent: number; failed: number; skipped: number; mode: "resend" | "audit_sink" }> {
  const rows = db.all<{ id: string; topic: string; payload: string; attempts: number }>(
    "select id, topic, payload, attempts from outbox where status = 'pending' order by created_at limit ?",
    limit,
  );
  let sent = 0;
  let failed = 0;
  let skipped = 0;
  let lastMode: "resend" | "audit_sink" = "audit_sink";

  for (const r of rows) {
    let payload: Record<string, unknown> = {};
    try {
      const parsed = JSON.parse(r.payload) as unknown;
      if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) {
        payload = parsed as Record<string, unknown>;
      }
    } catch {
      payload = {};
    }

    const res = await sendOutboxNotification(r.topic, payload);
    lastMode = res.mode;
    const nextAttempts = r.attempts + 1;
    const now = new Date().toISOString();

    if (res.delivered || res.mode === "audit_sink") {
      db.run(
        "update outbox set status = 'sent', attempts = ?, sent_at = ? where id = ?",
        nextAttempts,
        now,
        r.id,
      );
      if (res.delivered) sent += 1;
      else skipped += 1;
    } else {
      const nextStatus = nextAttempts >= MAX_OUTBOX_ATTEMPTS ? "failed" : "pending";
      db.run(
        "update outbox set status = ?, attempts = ? where id = ?",
        nextStatus,
        nextAttempts,
        r.id,
      );
      audit(db, {
        actorRole: "system",
        action: "outbox.dispatch_failed",
        targetType: "outbox",
        targetId: r.id,
        meta: { topic: r.topic, attempts: nextAttempts, status: nextStatus, error: res.error ?? "unknown" },
      });
      failed += 1;
    }
  }

  return { sent, failed, skipped, mode: lastMode };
}
