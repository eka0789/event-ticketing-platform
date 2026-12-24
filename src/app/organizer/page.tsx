import Link from "next/link";
import { redirect } from "next/navigation";
import { TrendingUp, Ticket, Percent, Wallet, Download, CalendarDays, Users } from "lucide-react";
import { currentUser } from "@/lib/session";
import { getDb } from "@/lib/db";
import { getMemberships, isPlatformAdmin } from "@/lib/rbac";
import { idr } from "@/lib/core";
import { listOrgEvents, listOrgProducts } from "@/lib/catalog";
import { listOrgMembers } from "@/lib/orgs";
import { orgFinance, orgOrders, settlementLines } from "@/lib/reporting";
import { OrganizerConsole } from "@/components/OrganizerConsole";

export const dynamic = "force-dynamic";

export default async function OrganizerPage({ searchParams }: { searchParams: Promise<{ org?: string }> }) {
  const user = await currentUser();
  if (!user) redirect("/sign-in");
  const db = getDb();
  const admin = isPlatformAdmin(db, user.id);
  const memberships = getMemberships(db, user.id);
  const { org: requestedOrg } = await searchParams;
  let orgId = memberships[0]?.orgId;

  if (admin) {
    const all = db.all<{ id: string }>("select id from organizations order by name");
    if (requestedOrg && all.some((o) => o.id === requestedOrg)) orgId = requestedOrg;
    else if (!orgId) orgId = all[0]?.id;
  }
  if (!orgId) {
    return (
      <div className="mx-auto max-w-3xl px-4 py-16">
        <h1 className="text-3xl font-extrabold">Dashboard Organizer</h1>
        <p className="mt-2 text-slate-600">Akun <b>{user.email}</b> belum terhubung ke organisasi mana pun.</p>
        <p className="mt-1 text-sm text-slate-500">Daftar ulang sebagai organizer untuk membuat organisasi milik Anda, atau minta owner yang ada menambahkan email Anda sebagai staff lewat menu Tim di dashboard mereka.</p>
        <div className="mt-5 flex gap-3 flex-wrap">
          <Link href="/sign-up" className="bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Daftar sebagai organizer</Link>
          {admin && <Link href="/admin" className="border px-5 py-2.5 rounded-full font-semibold">Buka Admin Platform</Link>}
        </div>
      </div>
    );
  }

  const org = db.get<{ id: string; name: string; slug: string; fee_bps: number; status: string }>("select id, name, slug, fee_bps, status from organizations where id = ?", orgId)!;
  const finance = orgFinance(db, orgId);
  const events = listOrgEvents(orgId, db);
  const products = listOrgProducts(orgId, db);
  const orders = orgOrders(db, orgId);
  const lines = settlementLines(db, orgId);
  const members = listOrgMembers(db, orgId);
  const allOrgs = admin ? db.all<{ id: string; name: string }>("select id, name from organizations order by name") : [];

  const cards = [
    { icon: <TrendingUp />, label: "Penjualan kotor (ledger)", value: idr(finance.grossSales) },
    { icon: <Percent />, label: "Biaya platform", value: idr(finance.platformFees) },
    { icon: <Wallet />, label: "Refund + pengembalian fee", value: idr(finance.refunds) + (finance.feeReturns ? ` (+${idr(finance.feeReturns)})` : "") },
    { icon: <Ticket />, label: "Hak bersih organizer", value: idr(finance.net) },
  ];
  const exportQuery = `orgId=${encodeURIComponent(orgId)}`;

  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <p className="text-xs font-bold tracking-wide text-indigo-600">DASHBOARD ORGANIZER · {org.status.toUpperCase()}</p>
          <h1 className="text-3xl font-extrabold">{org.name}</h1>
          <p className="text-slate-500">Komisi platform {org.fee_bps / 100}% · {finance.paidOrders} order lunas · {events.length} event · {products.length} produk</p>
        </div>
        <div className="flex flex-wrap gap-2 text-sm">
          <Link href={`/api/organizer/export?${exportQuery}&type=orders`} className="flex items-center gap-1 border bg-white rounded-full px-4 py-2 font-semibold"><Download size={15} /> Order CSV</Link>
          <Link href={`/api/organizer/export?${exportQuery}&type=attendees`} className="flex items-center gap-1 border bg-white rounded-full px-4 py-2 font-semibold"><Download size={15} /> Peserta CSV</Link>
          <Link href={`/api/organizer/export?${exportQuery}&type=settlement`} className="flex items-center gap-1 border bg-white rounded-full px-4 py-2 font-semibold"><Download size={15} /> Settlement CSV</Link>
        </div>
      </div>

      {allOrgs.length > 0 && (
        <form className="mt-4 flex flex-wrap gap-2 items-center text-sm">
          <label className="font-semibold">Lihat organisasi:</label>
          <select name="org" defaultValue={orgId} className="border rounded-full bg-white px-3 py-1.5">{allOrgs.map((o) => <option key={o.id} value={o.id}>{o.name}</option>)}</select>
          <button className="bg-slate-900 text-white px-4 py-1.5 rounded-full font-semibold">Tampilkan</button>
        </form>
      )}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {cards.map((c) => <div key={c.label} className="bg-white border rounded-2xl p-5"><span className="text-indigo-600">{c.icon}</span><p className="text-2xl font-extrabold mt-2">{c.value}</p><p className="text-sm text-slate-500">{c.label}</p></div>)}
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6">
          <h2 className="font-extrabold flex items-center gap-2"><CalendarDays size={18} /> Event Organisasi</h2>
          {!events.length && <p className="text-slate-500 text-sm mt-3">Belum ada event. Buat lewat formulir di bawah.</p>}
          <div className="mt-4 space-y-4">
            {events.map((e) => (
              <div key={e.id} className="border rounded-2xl p-4">
                <div className="flex justify-between gap-2 flex-wrap"><b>{e.emoji} {e.title}</b><span className="text-xs text-slate-500">{e.date} · {e.city}</span></div>
                <div className="mt-2 space-y-1.5">
                  {e.tickets.map((t) => {
                    const pct = t.quota ? Math.min(100, Math.round(((t.quota - t.remaining) / t.quota) * 100)) : 0;
                    return <div key={t.id} className="text-xs"><div className="flex justify-between"><span>{t.name} · {idr(t.price)}</span><span>terjual {t.sold} · ditahan {t.reserved} · sisa <b>{t.remaining}</b> / {t.quota}</span></div>
                      <div className="h-2 bg-slate-100 rounded mt-1"><div className="h-2 bg-indigo-500 rounded" style={{ width: pct + "%" }} /></div></div>;
                  })}
                </div>
                <Link href={`/events/${e.slug}`} className="inline-block text-xs font-semibold text-indigo-600 mt-2">Lihat halaman publik →</Link>
              </div>
            ))}
          </div>
        </section>

        <section className="bg-white border rounded-3xl p-6 overflow-x-auto">
          <h2 className="font-extrabold flex items-center gap-2"><TrendingUp size={18} /> Order Terbaru</h2>
          {!orders.length && <p className="text-slate-500 text-sm mt-3">Belum ada order untuk organisasi ini.</p>}
          {orders.length > 0 && <table className="w-full text-sm mt-3"><thead><tr className="text-left text-slate-400"><th className="py-1">Order</th><th>Pembeli</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>{orders.slice(0, 10).map((o) => <tr key={o.id} className="border-t"><td className="py-2 font-semibold">{o.id}</td><td>{o.name}</td><td>{idr(o.total)}</td><td><span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full text-xs font-bold">{o.status}</span></td></tr>)}</tbody></table>}
        </section>
      </div>

      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6 overflow-x-auto">
          <h2 className="font-extrabold">Rekonsiliasi Settlement</h2>
          <p className="text-xs text-slate-500 mt-1">Setiap baris berasal dari ledger immutable. Pencairan dana ke rekening organizer masih diproses manual di luar aplikasi.</p>
          {!lines.length && <p className="text-slate-500 text-sm mt-3">Belum ada transaksi lunas.</p>}
          {lines.length > 0 && <table className="w-full text-sm mt-3"><thead><tr className="text-left text-slate-400"><th className="py-1">Order</th><th className="text-right">Penjualan</th><th className="text-right">Fee</th><th className="text-right">Refund</th><th className="text-right">Net</th></tr></thead>
            <tbody>{lines.slice(0, 12).map((l) => <tr key={l.orderId} className="border-t"><td className="py-2 font-semibold">{l.orderId}</td><td className="text-right">{idr(l.sales)}</td><td className="text-right">{idr(l.platformFees)}</td><td className="text-right">{idr(l.refunds - l.feeReturns)}</td><td className="text-right font-bold">{idr(l.net)}</td></tr>)}</tbody>
            <tfoot><tr className="border-t font-extrabold"><td className="py-2">Total</td><td className="text-right">{idr(finance.grossSales)}</td><td className="text-right">{idr(finance.platformFees)}</td><td className="text-right">{idr(finance.refunds - finance.feeReturns)}</td><td className="text-right">{idr(finance.net)}</td></tr></tfoot></table>}
        </section>

        <section className="bg-white border rounded-3xl p-6">
          <h2 className="font-extrabold flex items-center gap-2"><Users size={18} /> Tim Organisasi</h2>
          <div className="mt-3 space-y-2 text-sm">
            {members.map((m) => <div key={m.userId} className="border rounded-xl px-3 py-2.5"><div className="flex justify-between gap-2"><b>{m.name}</b><span className="text-xs uppercase font-bold text-indigo-600">{m.role}</span></div>
              <p className="text-xs text-slate-500">{m.email}{m.role === "staff" && <> · izin: {m.permissions.length ? m.permissions.join(", ") : "belum ada"}</>}</p></div>)}
          </div>
        </section>
      </div>

      <OrganizerConsole orgId={orgId} events={events.map((e) => ({ id: e.id, title: e.title }))} />
    </div>
  );
}
