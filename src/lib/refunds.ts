import { randomUUID } from "crypto";
import type { AppDb } from "./db";
import { getDb, nowIso } from "./db";
import { assertTransition, type OrderStatus } from "./core";
import { latestPayment } from "./commerce";
import { audit, enqueueOutbox } from "./rbac";

export class RefundError extends Error {
  constructor(message: string, public status = 409) {
    super(message);
  }
}

export type RefundView = {
  id: string; orderId: string; requestedBy: string; requesterName?: string; requesterEmail?: string; reason: string; amount: number;
  status: "requested" | "approved" | "rejected" | "processing" | "succeeded" | "failed"; reviewedBy: string | null; providerRef: string | null;
  createdAt: string; updatedAt: string; orderStatus?: string; orderTotal?: number; provider?: string | null;
};

type RefundRow = { id: string; order_id: string; requested_by: string; reason: string; amount: number; status: RefundView["status"]; reviewed_by: string | null; provider_ref: string | null; created_at: string; updated_at: string };

function toView(r: RefundRow): RefundView {
  return { id: r.id, orderId: r.order_id, requestedBy: r.requested_by, reason: r.reason, amount: r.amount, status: r.status, reviewedBy: r.reviewed_by, providerRef: r.provider_ref, createdAt: r.created_at, updatedAt: r.updated_at };
}

export function listRefunds(db: AppDb = getDb(), filter: { userId?: string } = {}): RefundView[] {
  const rows = filter.userId
    ? db.all<RefundRow & { requester_name: string; requester_email: string; order_status: string; order_total: number; provider: string | null }>(
      `select r.*, u.name as requester_name, u.email as requester_email, o.status as order_status, o.total as order_total, o.provider as provider
         from refunds r join users u on u.id = r.requested_by join orders o on o.id = r.order_id where r.requested_by = ? order by r.created_at desc`, filter.userId,
    )
    : db.all<RefundRow & { requester_name: string; requester_email: string; order_status: string; order_total: number; provider: string | null }>(
      `select r.*, u.name as requester_name, u.email as requester_email, o.status as order_status, o.total as order_total, o.provider as provider
         from refunds r join users u on u.id = r.requested_by join orders o on o.id = r.order_id order by r.created_at desc`,
    );
  return rows.map((r) => ({ ...toView(r), requesterName: r.requester_name, requesterEmail: r.requester_email, orderStatus: r.order_status, orderTotal: r.order_total, provider: r.provider }));
}

/** Customer requests a full refund of their own paid order. Policy: order must be fully paid,
 *  no ticket may have been checked in, and no other refund may be open or completed. */
export function requestRefund(input: { orderId: string; userId: string; reason?: string; now?: string }, db: AppDb = getDb()): RefundView {
  return db.tx(() => {
    const now = input.now ?? nowIso();
    const order = db.get<{ id: string; user_id: string; status: OrderStatus; total: number }>("select id, user_id, status, total from orders where id = ?", input.orderId);
    if (!order || order.user_id !== input.userId) throw new RefundError("Order tidak ditemukan", 404);
    const existing = db.get<{ id: string; status: string }>("select id, status from refunds where order_id = ? and status in ('requested','approved','processing','succeeded')", order.id);
    if (existing) throw new RefundError("Sudah ada permintaan refund untuk order ini");
    if (order.status !== "paid") throw new RefundError(`Refund hanya untuk order berstatus paid (saat ini ${order.status})`);
    if (order.total <= 0) throw new RefundError("Order gratis tidak memiliki dana yang bisa direfund");
    const checkedIn = db.get<{ c: number }>("select count(*) as c from tickets where order_id = ? and status = 'checked_in'", order.id)?.c ?? 0;
    if (checkedIn > 0) throw new RefundError("Tiket sudah digunakan check-in, refund tidak tersedia");
    const id = `REF-${randomUUID().slice(0, 8).toUpperCase()}`;
    db.run("insert into refunds (id, order_id, requested_by, reason, amount, status, created_at, updated_at) values (?, ?, ?, ?, ?, 'requested', ?, ?)", id, order.id, input.userId, (input.reason ?? "").trim().slice(0, 500), order.total, now, now);
    assertTransition(order.status, "refund_pending");
    db.run("update orders set status = 'refund_pending', updated_at = ? where id = ?", now, order.id);
    db.run("insert into order_status_history (id, order_id, from_status, to_status, actor_user_id, actor_role, reason, created_at) values (?, ?, 'paid', 'refund_pending', ?, 'customer', ?, ?)", randomUUID(), order.id, input.userId, `Permintaan refund ${id}`, now);
    audit(db, { actorUserId: input.userId, actorRole: "customer", action: "refund.requested", targetType: "refund", targetId: id, meta: { orderId: order.id, amount: order.total } });
    enqueueOutbox(db, "refund.requested", { refundId: id, orderId: order.id, amount: order.total });
    return toView(db.get<RefundRow>("select * from refunds where id = ?", id)!);
  });
}

export type RefundAction = "approve" | "reject" | "execute" | "mark_succeeded";

/** Platform-admin refund review. `execute` performs the money movement only for the manual
 *  provider (offline transfer recorded); Midtrans/Xendit refunds must be completed in the provider
 *  dashboard and then recorded with `mark_succeeded`. No fake provider success is ever generated. */
export function reviewRefund(input: { refundId: string; adminUserId: string; action: RefundAction; providerRef?: string; now?: string }, db: AppDb = getDb()): RefundView {
  return db.tx(() => {
    const now = input.now ?? nowIso();
    const refund = db.get<RefundRow>("select * from refunds where id = ?", input.refundId);
    if (!refund) throw new RefundError("Refund tidak ditemukan", 404);
    const order = db.get<{ id: string; user_id: string; status: OrderStatus; total: number; coupon_code: string | null }>("select id, user_id, status, total, coupon_code from orders where id = ?", refund.order_id)!;
    const pay = latestPayment(db, order.id);
    const actor = input.adminUserId;

    if (input.action === "approve") {
      if (refund.status !== "requested") throw new RefundError(`Refund berstatus ${refund.status}, tidak bisa disetujui`);
      db.run("update refunds set status = 'approved', reviewed_by = ?, updated_at = ? where id = ?", actor, now, refund.id);
      audit(db, { actorUserId: actor, actorRole: "platform_admin", action: "refund.approved", targetType: "refund", targetId: refund.id });
      enqueueOutbox(db, "refund.approved", { refundId: refund.id, orderId: order.id, email: db.get<{ email: string }>("select email from users where id = ?", order.user_id)?.email });
    } else if (input.action === "reject") {
      if (refund.status !== "requested" && refund.status !== "approved") throw new RefundError(`Refund berstatus ${refund.status}, tidak bisa ditolak`);
      db.run("update refunds set status = 'rejected', reviewed_by = ?, updated_at = ? where id = ?", actor, now, refund.id);
      if (order.status === "refund_pending") {
        assertTransition(order.status, "paid");
        db.run("update orders set status = 'paid', updated_at = ? where id = ?", now, order.id);
        db.run("insert into order_status_history (id, order_id, from_status, to_status, actor_user_id, actor_role, reason, created_at) values (?, ?, 'refund_pending', 'paid', ?, 'platform_admin', ?, ?)", randomUUID(), order.id, actor, `Refund ${refund.id} ditolak`, now);
      }
      audit(db, { actorUserId: actor, actorRole: "platform_admin", action: "refund.rejected", targetType: "refund", targetId: refund.id });
      enqueueOutbox(db, "refund.rejected", { refundId: refund.id, orderId: order.id });
    } else if (input.action === "execute" || input.action === "mark_succeeded") {
      if (refund.status !== "approved" && refund.status !== "processing") throw new RefundError(`Refund berstatus ${refund.status}, setujui dulu sebelum dieksekusi`);
      if (order.status !== "refund_pending") throw new RefundError(`Order berstatus ${order.status}, bukan refund_pending`);
      const provider = pay?.provider ?? "manual";
      if (input.action === "execute" && provider !== "manual") {
        throw new RefundError(`Refund otomatis provider ${provider} belum diimplementasikan. Proses refund di dashboard ${provider}, lalu catat hasilnya dengan mark_succeeded.`, 501);
      }
      if (input.action === "mark_succeeded" && provider === "manual") {
        throw new RefundError("Untuk pembayaran manual gunakan aksi execute (transfer manual dicatat oleh admin)", 400);
      }
      if (input.action === "mark_succeeded" && !input.providerRef?.trim()) throw new RefundError("Sertakan referensi refund dari provider", 422);
      const used = db.get<{ c: number }>("select count(*) as c from tickets where order_id = ? and status = 'checked_in'", order.id)?.c ?? 0;
      if (used > 0) throw new RefundError("Tiket sudah check-in; refund tidak bisa diselesaikan", 409);

      db.run("update tickets set status = 'refunded' where order_id = ? and status = 'valid'", order.id);
      db.run("update payments set status = 'refunded', updated_at = ? where order_id = ?", now, order.id);
      const ref = input.providerRef?.trim() || `MANUAL-REFUND-${refund.id}`;
      db.run("update refunds set status = 'succeeded', reviewed_by = ?, provider_ref = ?, updated_at = ? where id = ?", actor, ref, now, refund.id);

      // Reverse the ledger exactly: sale -> refund (negative), platform_fee -> refund_fee_return (positive).
      const entries = db.all<{ org_id: string; kind: string; amount: number }>("select org_id, kind, amount from ledger where order_id = ?", order.id);
      for (const e of entries) {
        if (e.kind === "sale" && e.amount !== 0) db.run("insert into ledger (id, org_id, order_id, kind, amount, currency, memo, created_at) values (?, ?, ?, 'refund', ?, 'IDR', ?, ?)", randomUUID(), e.org_id, order.id, -e.amount, `Refund ${refund.id}`, now);
        if (e.kind === "platform_fee" && e.amount !== 0) db.run("insert into ledger (id, org_id, order_id, kind, amount, currency, memo, created_at) values (?, ?, ?, 'refund_fee_return', ?, 'IDR', ?, ?)", randomUUID(), e.org_id, order.id, -e.amount, `Pengembalian biaya platform ${refund.id}`, now);
      }
      assertTransition(order.status, "refunded");
      db.run("update orders set status = 'refunded', updated_at = ? where id = ?", now, order.id);
      db.run("insert into order_status_history (id, order_id, from_status, to_status, actor_user_id, actor_role, reason, created_at) values (?, ?, 'refund_pending', 'refunded', ?, 'platform_admin', ?, ?)", randomUUID(), order.id, actor, `Refund ${refund.id} selesai (${ref})`, now);
      audit(db, { actorUserId: actor, actorRole: "platform_admin", action: "refund.succeeded", targetType: "refund", targetId: refund.id, meta: { orderId: order.id, amount: refund.amount, provider, providerRef: ref } });
      enqueueOutbox(db, "refund.succeeded", { refundId: refund.id, orderId: order.id, amount: refund.amount });
    } else {
      throw new RefundError("Aksi refund tidak dikenal", 400);
    }
    return toView(db.get<RefundRow>("select * from refunds where id = ?", refund.id)!);
  });
}
