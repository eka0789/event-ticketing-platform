import { EVENTS, PRODUCTS } from "@/lib/data";
import { idr } from "@/lib/core";
import { listOrders, orderStats } from "@/lib/store";
import { ShieldCheck, Users, Store, CreditCard, ScrollText } from "lucide-react";
import { isProduction } from "@/lib/demo-guard";

export const dynamic = "force-dynamic";

const RBAC = [
  ["Super Admin", "Semua modul, approve organizer, refund, komisi, audit"],
  ["Organizer Owner", "Profil org, event, tiket, produk, settlement, laporan"],
  ["Organizer Staff", "Event & order sesuai izin owner"],
  ["Customer", "Beli, dompet tiket, refund, profil"],
  ["Check-in Staff", "Hanya validasi tiket event yang ditugaskan"],
];

export default async function AdminPage() {
  if (isProduction()) return <div className="mx-auto max-w-3xl px-4 py-20"><h1 className="text-2xl font-bold">Admin access is not configured</h1><p className="mt-3 text-slate-600">Configure user authentication and platform-admin permissions before showing transaction data in production.</p></div>;
  const orders = await listOrders(); const s = orderStats(orders);
  const cards = [
    { i: <CreditCard/>, label: "Revenue live (lunas)", value: idr(s.revenue) },
    { i: <Users/>, label: "Event aktif", value: String(EVENTS.length) },
    { i: <Store/>, label: "Produk aktif", value: String(PRODUCTS.length) },
    { i: <ScrollText/>, label: "Tiket live diterbitkan", value: String(s.ticketsIssued) },
  ];
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-extrabold flex items-center gap-2"><ShieldCheck className="text-indigo-600"/> Super Admin</h1>
      <p className="text-slate-500">Kontrol platform: transaksi, organizer, komisi, dan audit. Di produksi halaman ini dilindungi Supabase Auth + RLS per peran.</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4 mt-6">{cards.map(c => <div key={c.label} className="bg-white border rounded-2xl p-5"><span className="text-indigo-600">{c.i}</span><p className="text-2xl font-extrabold mt-2">{c.value}</p><p className="text-sm text-slate-500">{c.label}</p></div>)}</div>
      <div className="grid lg:grid-cols-2 gap-5 mt-5">
        <section className="bg-white border rounded-3xl p-6"><h2 className="font-extrabold">Matriks RBAC</h2>
          <div className="mt-3 space-y-2">{RBAC.map(([r, d]) => <div key={r} className="flex justify-between gap-3 border rounded-xl px-3 py-2.5 text-sm"><b>{r}</b><span className="text-slate-500 text-right">{d}</span></div>)}</div></section>
        <section className="bg-white border rounded-3xl p-6"><h2 className="font-extrabold">Audit Transaksi Live</h2>
          {!orders.length && <p className="text-slate-500 text-sm mt-3">Belum ada transaksi live.</p>}
          <div className="mt-3 space-y-2">{orders.slice(0, 6).map(o => <div key={o.id} className="flex justify-between text-sm border-b pb-2"><span><b>{o.id}</b> · {o.items.length} item · {o.providerRef ?? "-"}</span><span className="font-bold">{idr(o.total)} · {o.status}</span></div>)}</div>
          <p className="text-xs text-slate-400 mt-3">Biaya platform 5% dari nilai bersih (setelah diskon). Refund & settlement dicatat immutable di tabel financial_ledger.</p></section>
      </div>
    </div>
  );
}
