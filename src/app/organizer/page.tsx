import { EVENTS } from "@/lib/data";
import { idr } from "@/lib/core";
import { listOrders, orderStats } from "@/lib/store";
import { TrendingUp, Ticket, ShoppingBag, Percent } from "lucide-react";
import { isProduction } from "@/lib/demo-guard";

export const dynamic = "force-dynamic";

export default async function OrganizerPage() {
  if (isProduction()) return <div className="mx-auto max-w-3xl px-4 py-20"><h1 className="text-2xl font-bold">Organizer access is not configured</h1><p className="mt-3 text-slate-600">Configure user authentication and organization permissions before showing organizer data in production.</p></div>;
  const orders = await listOrders();
  const s = orderStats(orders);
  const gross = EVENTS.reduce((sum, e) => sum + e.tickets.reduce((a, t) => a + t.price * t.sold, 0), 0);
  const cards = [
    { i: <TrendingUp/>, label: "Pendapatan kotor katalog", value: idr(gross) },
    { i: <Ticket/>, label: "Tiket terjual (katalog)", value: EVENTS.reduce((a, e) => a + e.tickets.reduce((x, t) => x + t.sold, 0), 0).toLocaleString("id-ID") },
    { i: <ShoppingBag/>, label: "Order live di sistem", value: String(s.orders) },
    { i: <Percent/>, label: "Check-in rate (live)", value: s.ticketsIssued ? Math.round(s.checkedIn / s.ticketsIssued * 100) + "%" : "—" },
  ];
  const max = Math.max(...EVENTS.map(e => e.attendees));
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">Dashboard Organizer</h1>
      <p className="text-slate-500">Ringkasan penjualan semua event organisasi Anda.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">
        {cards.map(c => <div key={c.label} className="bg-white border rounded-2xl p-5"><span className="text-indigo-600">{c.i}</span><p className="text-2xl font-extrabold mt-2">{c.value}</p><p className="text-sm text-slate-500">{c.label}</p></div>)}
      </div>
      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6">
          <h2 className="font-extrabold">Peserta per Event</h2>
          <div className="mt-4 space-y-3">{EVENTS.map(e => (
            <div key={e.slug}><div className="flex justify-between text-sm"><span>{e.emoji} {e.title}</span><b>{e.attendees.toLocaleString("id-ID")}</b></div>
              <div className="h-3 bg-slate-100 rounded mt-1"><div className={`h-3 rounded bg-gradient-to-r ${e.color}`} style={{ width: Math.round(e.attendees / max * 100) + "%" }} /></div></div>))}
          </div>
        </section>
        <section className="bg-white border rounded-3xl p-6 overflow-x-auto">
          <h2 className="font-extrabold">Order Terbaru (live)</h2>
          {!orders.length && <p className="text-slate-500 text-sm mt-3">Belum ada order live. Order dari checkout akan muncul di sini.</p>}
          <table className="w-full text-sm mt-3"><thead><tr className="text-left text-slate-400"><th className="py-1">Order</th><th>Pembeli</th><th>Total</th><th>Status</th></tr></thead>
            <tbody>{orders.slice(0, 8).map(o => <tr key={o.id} className="border-t"><td className="py-2 font-semibold">{o.id}</td><td>{o.name}</td><td>{idr(o.total)}</td><td><span className="bg-emerald-50 text-emerald-700 px-2 py-0.5 rounded-full text-xs font-bold">{o.status}</span></td></tr>)}</tbody></table>
          <p className="text-xs text-slate-400 mt-3">Ekspor CSV/Excel, settlement, dan manajemen staff tersedia di modul organizer penuh (lihat roadmap README).</p>
        </section>
      </div>
    </div>
  );
}
