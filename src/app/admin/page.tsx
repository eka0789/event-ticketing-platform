import Link from "next/link";
import { redirect } from "next/navigation";
import { ShieldCheck, Users, Store, CreditCard, ScrollText, Download, RotateCcw, Ticket } from "lucide-react";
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
  requested: "bg-amber-50 text-amber-700", approved: "bg-indigo-50 text-indigo-700", rejected: "bg-slate-100 text-slate-500",
  processing: "bg-indigo-50 text-indigo-700", succeeded: "bg-emerald-50 text-emerald-700", failed: "bg-red-50 text-red-700",
};

export default async function AdminPage() {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  const db = getDb();
  if (!isPlatformAdmin(db, user.id)) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-20">
        <h1 className="text-2xl font-extrabold">Area khusus admin platform</h1>
        <p className="mt-3 text-slate-600">Akun <b>{user.email}</b> tidak memiliki hak admin platform. Dashboard organizer ada di menu Organizer, dan dompet tiket ada di menu Dompet Tiket.</p>
        <div className="mt-5 flex gap-3 flex-wrap"><Link href="/organizer" className="bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Dashboard Organizer</Link><Link href="/tickets" className="border px-5 py-2.5 rounded-full font-semibold">Dompet Tiket</Link></div>
      </div>
    );
  }

  db.tx(() => expireStaleOrders(db));
  const s = platformSummary(db);
  const orders = listAllOrders(db);
  const payments = listPayments(db);
  const refunds = listRefunds(db);
  const logs = auditLogs(db, 18);
  const orgs = db.all<{ id: string; name: string; slug: string; fee_bps: number; status: string }>("select id, name, slug, fee_bps, status from organizations order by name");

  const cards = [
    { icon: <CreditCard />, label: "Pendapatan platform (fee bersih)", value: idr(s.platformRevenue) },
    { icon: <Store />, label: "Penjualan kotor organizer", value: idr(s.grossSales) },
    { icon: <RotateCcw />, label: "Refund diproses / menunggu", value: `${idr(s.refunds - s.feeReturns)} · ${s.pendingRefunds} antrean` },
    { icon: <Ticket />, label: "Tiket terbit / check-in", value: `${s.ticketsIssued} / ${s.checkedIn}` },
  ];

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap justify-between gap-3">
        <div>
          <h1 className="text-3xl font-extrabold flex items-center gap-2"><ShieldCheck className="text-indigo-600" /> Super Admin Platform</h1>
          <p className="text-slate-500">{s.organizations} organizer · {s.users} pengguna · {s.ordersTotal} order ({s.paidOrders} lunas) · {s.events} event</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm h-fit">
          <Link href="/api/organizer/export?type=platform" className="flex items-center gap-1 border bg-white rounded-full px-4 py-2 font-semibold"><Download size={15} /> Ringkasan CSV</Link>
          <Link href="/api/organizer/export?type=refunds" className="flex items-center gap-1 border bg-white rounded-full px-4 py-2 font-semibold"><Download size={15} /> Refund CSV</Link>
        </div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {cards.map((c) => <div key={c.label} className="bg-white border rounded-2xl p-5"><span className="text-indigo-600">{c.icon}</span><p className="text-2xl font-extrabold mt-2">{c.value}</p><p className="text-sm text-slate-500">{c.label}</p></div>)}
      </div>

      <section className="bg-white border rounded-3xl p-6 mt-5 overflow-x-auto">
        <h2 className="font-extrabold">Antrean Refund</h2>
        <p className="text-xs text-slate-500 mt-1">Alur: setujui → refund manual dicatat selesai oleh admin (transfer ke pembeli), atau untuk Midtrans/Xendit proses di dashboard provider lalu catat referensinya. Ledger dibalik otomatis hanya saat refund selesai.</p>
        {!refunds.length && <p className="text-sm text-slate-500 mt-3">Belum ada permintaan refund.</p>}
        {refunds.length > 0 && <table className="w-full text-sm mt-3 min-w-175"><thead><tr className="text-left text-slate-400"><th className="py-1">Refund</th><th>Order</th><th>Pembeli</th><th className="text-right">Nominal</th><th>Provider</th><th>Status</th><th>Aksi</th></tr></thead>
          <tbody>{refunds.map((r) => <tr key={r.id} className="border-t align-top"><td className="py-2 font-mono text-xs">{r.id}<br /><span className="text-slate-400">{r.reason}</span></td><td className="font-semibold">{r.orderId}</td><td>{r.requesterName}<br /><span className="text-xs text-slate-400">{r.requesterEmail}</span></td><td className="text-right font-bold">{idr(r.amount)}</td><td>{r.provider ?? "-"}</td><td><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${REFUND_BADGE[r.status] ?? "bg-slate-100"}`}>{r.status}</span>{r.providerRef && <><br /><span className="text-[11px] font-mono text-slate-400">{r.providerRef}</span></>}</td><td><RefundActions refund={r} /></td></tr>)}</tbody></table>}
      </section>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6 overflow-x-auto">
          <h2 className="font-extrabold">Order Terbaru</h2>
          {!orders.length && <p className="text-slate-500 text-sm mt-3">Belum ada order.</p>}
          {orders.length > 0 && <table className="w-full text-sm mt-3"><thead><tr className="text-left text-slate-400"><th className="py-1">Order</th><th>Pembeli</th><th className="text-right">Total</th><th>Status</th><th>Aksi</th></tr></thead>
            <tbody>{orders.slice(0, 12).map((o) => <tr key={o.id} className="border-t align-top"><td className="py-2 font-semibold">{o.id}<br /><span className="text-xs text-slate-400 font-normal">{o.createdAt.slice(0, 16).replace("T", " ")}</span></td><td>{o.name}<br /><span className="text-xs text-slate-400">{o.email}</span></td><td className="text-right font-bold">{idr(o.total)}</td><td><span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full text-xs font-bold">{o.status}</span><br /><span className="text-[11px] text-slate-400">{o.provider ?? "-"}</span></td><td>{o.status === "awaiting_payment" && o.provider === "manual" ? <ConfirmManualButton orderId={o.id} /> : <span className="text-xs text-slate-400">—</span>}</td></tr>)}</tbody></table>}
        </section>

        <section className="bg-white border rounded-3xl p-6 overflow-x-auto">
          <h2 className="font-extrabold">Pembayaran Terbaru</h2>
          {!payments.length && <p className="text-slate-500 text-sm mt-3">Belum ada transaksi pembayaran.</p>}
          {payments.length > 0 && <table className="w-full text-sm mt-3"><thead><tr className="text-left text-slate-400"><th className="py-1">Order</th><th>Provider</th><th className="text-right">Nominal</th><th>Status</th></tr></thead>
            <tbody>{payments.slice(0, 12).map((p) => <tr key={p.id} className="border-t"><td className="py-2 font-semibold">{p.orderId}</td><td>{p.provider}<br /><span className="text-[11px] font-mono text-slate-400">{p.providerRef}</span></td><td className="text-right">{idr(p.amount)}</td><td><span className={`px-2 py-0.5 rounded-full text-xs font-bold ${p.status === "paid" ? "bg-emerald-50 text-emerald-700" : p.status === "late_paid" ? "bg-red-50 text-red-700" : "bg-slate-100 text-slate-600"}`}>{p.status}</span></td></tr>)}</tbody></table>}
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6">
          <h2 className="font-extrabold flex items-center gap-2"><ScrollText size={18} /> Audit Log Terbaru</h2>
          <div className="mt-3 space-y-2 text-xs">{logs.map((l) => <div key={l.id} className="border-b pb-2"><div className="flex justify-between gap-2"><b className="font-mono">{l.action}</b><span className="text-slate-400">{l.created_at.slice(0, 19).replace("T", " ")}</span></div><p className="text-slate-500">{l.actor_role} · {l.target_type}:{l.target_id}</p></div>)}</div>
        </section>

        <div className="space-y-5">
          <section className="bg-white border rounded-3xl p-6">
            <h2 className="font-extrabold flex items-center gap-2"><Users size={18} /> Organizer</h2>
            <div className="mt-3 space-y-2 text-sm">{orgs.map((o) => <div key={o.id} className="flex justify-between gap-3 border rounded-xl px-3 py-2.5"><span><b>{o.name}</b><br /><span className="text-xs text-slate-400 font-mono">{o.slug}</span></span><span className="text-xs text-right">fee {o.fee_bps / 100}%<br /><span className="font-semibold uppercase text-indigo-600">{o.status}</span></span></div>)}</div>
          </section>
          <section className="bg-white border rounded-3xl p-6">
            <h2 className="font-extrabold">Matriks RBAC</h2>
            <div className="mt-3 space-y-2">{RBAC_MATRIX.map((r) => <div key={r.role} className="border rounded-xl px-3 py-2.5 text-sm"><div className="flex justify-between gap-3"><b>{r.role}</b><span className="text-xs font-semibold text-indigo-600">{r.scope}</span></div><p className="text-xs text-slate-500 mt-0.5">{r.description}</p></div>)}</div>
          </section>
        </div>
      </div>
    </div>
  );
}
