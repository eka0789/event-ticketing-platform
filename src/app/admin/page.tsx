import Link from "next/link";
import { redirect } from "next/navigation";
import { CreditCard, Download, RotateCcw, ScrollText, ShieldCheck, Store, Ticket, Users } from "lucide-react";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { isPlatformAdmin } from "@/lib/rbac";
import { RBAC_MATRIX } from "@/lib/permissions";
import { idr } from "@/lib/core";
import { expireStaleOrders, listAllOrders, listPayments } from "@/lib/commerce";
import { listRefunds } from "@/lib/refunds";
import { auditLogs, platformSummary } from "@/lib/reporting";
import { RefundActions, ConfirmManualButton } from "@/components/AdminActions";

export const dynamic = "force-dynamic";

const REFUND_BADGE: Record<string, string> = {
  requested: "ruang-badge-warning",
  approved: "ruang-badge-accent",
  rejected: "ruang-badge-neutral",
  processing: "ruang-badge-accent",
  succeeded: "ruang-badge-success",
  failed: "ruang-badge-danger",
};

export default async function AdminPage() {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return (
      <div className="ruang-page-narrow">
        <div className="ruang-card" style={{ padding: 28 }}>
          <p className="ruang-kicker">Akses dibatasi</p>
          <h1 className="ruang-title" style={{ fontSize: 28 }}>Area khusus admin platform</h1>
          <p style={{ margin: "12px 0 0", color: "#3c463e", fontSize: 14, lineHeight: 1.6 }}>
            Akun <strong>{user.email}</strong> tidak memiliki hak admin platform. Gunakan Dashboard Organizer atau Dompet Tiket sesuai peran akun Anda.
          </p>
          <div style={{ marginTop: 20, display: "flex", gap: 10, flexWrap: "wrap" }}>
            <Link href="/organizer" className="ruang-btn ruang-btn-primary">Dashboard Organizer</Link>
            <Link href="/tickets" className="ruang-btn ruang-btn-outline">Dompet Tiket</Link>
          </div>
        </div>
      </div>
    );
  }

  db.tx(() => expireStaleOrders(db));
  const s = platformSummary(db);
  const orders = listAllOrders(db);
  const payments = listPayments(db);
  const refunds = listRefunds(db);
  const logs = auditLogs(db, 18);
  const orgs = db.all<{ id: string; name: string; slug: string; fee_bps: number; status: string }>(
    "select id, name, slug, fee_bps, status from organizations order by name"
  );

  const cards = [
    { icon: <CreditCard size={18} aria-hidden="true" />, label: "Pendapatan platform (fee bersih)", value: idr(s.platformRevenue), featured: true },
    { icon: <Store size={18} aria-hidden="true" />, label: "Penjualan kotor organizer", value: idr(s.grossSales), featured: false },
    { icon: <RotateCcw size={18} aria-hidden="true" />, label: "Refund diproses / menunggu", value: `${idr(s.refunds - s.feeReturns)} · ${s.pendingRefunds} antrean`, featured: false },
    { icon: <Ticket size={18} aria-hidden="true" />, label: "Tiket terbit / check-in", value: `${s.ticketsIssued} / ${s.checkedIn}`, featured: false },
  ];

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Kontrol platform</p>
          <h1 className="ruang-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <ShieldCheck size={28} style={{ color: "#3d5412" }} aria-hidden="true" />
            Super Admin Platform
          </h1>
          <p className="ruang-subtitle tabular-nums">
            {s.organizations} organizer · {s.users} pengguna · {s.ordersTotal} order ({s.paidOrders} lunas) · {s.events} event
          </p>
        </div>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <Link href="/api/organizer/export?type=platform" className="ruang-btn ruang-btn-outline ruang-btn-sm">
            <Download size={14} aria-hidden="true" /> Ringkasan CSV
          </Link>
          <Link href="/api/organizer/export?type=refunds" className="ruang-btn ruang-btn-outline ruang-btn-sm">
            <Download size={14} aria-hidden="true" /> Refund CSV
          </Link>
        </div>
      </header>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {cards.map((c) => (
          <div key={c.label} className={c.featured ? "ruang-kpi-featured ruang-reveal" : "ruang-kpi ruang-reveal"}>
            <span className="ruang-kpi-icon">{c.icon}</span>
            <p className="ruang-kpi-value">{c.value}</p>
            <p className="ruang-kpi-label">{c.label}</p>
          </div>
        ))}
      </div>

      <section className="ruang-card" style={{ marginTop: 24 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Antrean Refund</h2>
        <p className="ruang-hint" style={{ margin: "6px 0 12px" }}>
          Alur: setujui lalu catat refund manual selesai oleh admin, atau untuk Midtrans/Xendit selesaikan di dashboard provider dan catat referensinya. Ledger dibalik otomatis saat refund selesai.
        </p>
        {!refunds.length ? (
          <p style={{ margin: 0, fontSize: 13, color: "#525c54" }}>Belum ada permintaan refund.</p>
        ) : (
          <div className="ruang-table-wrap">
            <table className="ruang-table" style={{ minWidth: 700 }}>
              <thead>
                <tr>
                  <th>Refund</th>
                  <th>Order</th>
                  <th>Pembeli</th>
                  <th style={{ textAlign: "right" }}>Nominal</th>
                  <th>Provider</th>
                  <th>Status</th>
                  <th>Aksi</th>
                </tr>
              </thead>
              <tbody>
                {refunds.map((r) => (
                  <tr key={r.id}>
                    <td>
                      <span className="ruang-code">{r.id}</span>
                      {r.reason && <div style={{ fontSize: 12, color: "#525c54", marginTop: 4 }}>{r.reason}</div>}
                    </td>
                    <td><span className="ruang-code" style={{ fontWeight: 700 }}>{r.orderId}</span></td>
                    <td>
                      <div style={{ fontWeight: 600 }}>{r.requesterName}</div>
                      <div style={{ fontSize: 12, color: "#525c54" }}>{r.requesterEmail}</div>
                    </td>
                    <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 700 }}>{idr(r.amount)}</td>
                    <td>{r.provider ?? "-"}</td>
                    <td>
                      <span className={`ruang-badge ${REFUND_BADGE[r.status] ?? "ruang-badge-neutral"}`}>{r.status}</span>
                      {r.providerRef && <div className="ruang-code" style={{ marginTop: 4 }}>{r.providerRef}</div>}
                    </td>
                    <td><RefundActions refund={r} /></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="ruang-card">
          <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700 }}>Order Terbaru</h2>
          {!orders.length ? (
            <p style={{ margin: 0, fontSize: 13, color: "#525c54" }}>Belum ada order.</p>
          ) : (
            <div className="ruang-table-wrap">
              <table className="ruang-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Pembeli</th>
                    <th style={{ textAlign: "right" }}>Total</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>
                <tbody>
                  {orders.slice(0, 12).map((o) => (
                    <tr key={o.id}>
                      <td>
                        <span className="ruang-code" style={{ fontWeight: 700 }}>{o.id}</span>
                        <div className="tabular-nums" style={{ fontSize: 11, color: "#525c54", marginTop: 3 }}>
                          {o.createdAt.slice(0, 16).replace("T", " ")}
                        </div>
                      </td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{o.name}</div>
                        <div style={{ fontSize: 12, color: "#525c54" }}>{o.email}</div>
                      </td>
                      <td className="tabular-nums" style={{ textAlign: "right", fontWeight: 700 }}>{idr(o.total)}</td>
                      <td>
                        <span className={`ruang-badge ${o.status === "paid" ? "ruang-badge-success" : "ruang-badge-neutral"}`}>{o.status}</span>
                        <div style={{ fontSize: 11, color: "#525c54", marginTop: 3 }}>{o.provider ?? "-"}</div>
                      </td>
                      <td>
                        {o.status === "awaiting_payment" && o.provider === "manual" ? (
                          <ConfirmManualButton orderId={o.id} />
                        ) : (
                          <span style={{ fontSize: 12, color: "#525c54" }}>-</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>

        <section className="ruang-card">
          <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700 }}>Pembayaran Terbaru</h2>
          {!payments.length ? (
            <p style={{ margin: 0, fontSize: 13, color: "#525c54" }}>Belum ada transaksi pembayaran.</p>
          ) : (
            <div className="ruang-table-wrap">
              <table className="ruang-table">
                <thead>
                  <tr>
                    <th>Order</th>
                    <th>Provider</th>
                    <th style={{ textAlign: "right" }}>Nominal</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {payments.slice(0, 12).map((p) => (
                    <tr key={p.id}>
                      <td><span className="ruang-code" style={{ fontWeight: 700 }}>{p.orderId}</span></td>
                      <td>
                        <div style={{ fontWeight: 600 }}>{p.provider}</div>
                        <div className="ruang-code" style={{ marginTop: 3 }}>{p.providerRef}</div>
                      </td>
                      <td className="tabular-nums" style={{ textAlign: "right" }}>{idr(p.amount)}</td>
                      <td>
                        <span className={`ruang-badge ${p.status === "paid" ? "ruang-badge-success" : p.status === "late_paid" ? "ruang-badge-danger" : "ruang-badge-neutral"}`}>
                          {p.status}
                        </span>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="ruang-card">
          <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <ScrollText size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
            Audit Log Terbaru
          </h2>
          <div style={{ display: "grid", gap: 8 }}>
            {logs.map((l) => (
              <div key={l.id} style={{ borderBottom: "1px solid #d8d8ce", paddingBottom: 8 }}>
                <div style={{ display: "flex", justifyContent: "space-between", gap: 8, flexWrap: "wrap", alignItems: "center" }}>
                  <span className="ruang-code" style={{ fontWeight: 700 }}>{l.action}</span>
                  <span className="tabular-nums" style={{ fontSize: 11, color: "#525c54" }}>
                    {l.created_at.slice(0, 19).replace("T", " ")}
                  </span>
                </div>
                <p style={{ margin: "4px 0 0", fontSize: 12, color: "#525c54" }}>
                  {l.actor_role} · {l.target_type}:{l.target_id}
                </p>
              </div>
            ))}
          </div>
        </section>

        <div style={{ display: "grid", gap: 20, alignContent: "start" }}>
          <section className="ruang-card">
            <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
              <Users size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
              Organizer
            </h2>
            <div style={{ display: "grid", gap: 8 }}>
              {orgs.map((o) => (
                <div key={o.id} style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, border: "1px solid #d8d8ce", borderRadius: 10, padding: "10px 14px", background: "#faf9f4" }}>
                  <div>
                    <div style={{ fontWeight: 700, fontSize: 14 }}>{o.name}</div>
                    <div className="ruang-code" style={{ marginTop: 2 }}>{o.slug}</div>
                  </div>
                  <div style={{ textAlign: "right" }}>
                    <div className="tabular-nums" style={{ fontSize: 12, color: "#525c54" }}>fee {o.fee_bps / 100}%</div>
                    <span className="ruang-badge ruang-badge-accent" style={{ marginTop: 4 }}>{o.status}</span>
                  </div>
                </div>
              ))}
            </div>
          </section>

          <section className="ruang-card">
            <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700 }}>Matriks RBAC</h2>
            <div style={{ display: "grid", gap: 8 }}>
              {RBAC_MATRIX.map((r) => (
                <div key={r.role} style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: "10px 14px", background: "#faf9f4" }}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "center" }}>
                    <strong style={{ fontSize: 14 }}>{r.role}</strong>
                    <span className="ruang-badge ruang-badge-neutral">{r.scope}</span>
                  </div>
                  <p style={{ margin: "4px 0 0", fontSize: 12, color: "#525c54", lineHeight: 1.5 }}>{r.description}</p>
                </div>
              ))}
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
