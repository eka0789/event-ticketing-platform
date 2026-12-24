"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QrImg } from "@/components/CartClient";

type Ticket = { ticketId: string; title: string; category: string; token: string; checkedIn: boolean };
type Order = { id: string; status: string; tickets: Ticket[] };

export default function TicketsPage() {
  const [orders, setOrders] = useState<Order[]>([]);
  const [loading, setLoading] = useState(true);
  useEffect(() => {
    (async () => {
      try {
        const res = await fetch("/api/orders"); const data = await res.json();
        setOrders((data.orders ?? []).filter((o: Order) => o.status === "paid"));
      } catch { /* offline */ } finally { setLoading(false); }
    })();
  }, []);
  const tickets = orders.flatMap(o => o.tickets.map(t => ({ ...t, orderId: o.id })));
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">Dompet Tiket Saya</h1>
      <p className="text-slate-500 mt-1">Tunjukkan QR ini di pintu masuk. Satu QR hanya bisa dipakai satu kali.</p>
      {loading && <p className="mt-6 text-slate-500">Memuat tiket...</p>}
      {!loading && !tickets.length && (
        <div className="bg-white border rounded-3xl p-10 text-center mt-6"><p className="text-4xl">🎟️</p><p className="font-bold mt-2">Belum ada tiket</p><p className="text-sm text-slate-500">Selesaikan pembayaran satu event, tiket QR akan muncul di sini.</p>
          <Link href="/events" className="inline-block mt-4 bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Cari Event</Link></div>)}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
        {tickets.map(t => (
          <div key={t.ticketId} className="bg-white border rounded-3xl p-5 text-center">
            <h3 className="font-extrabold">{t.title}</h3><p className="text-sm text-slate-500">{t.category} · {t.orderId}</p>
            <div className="flex justify-center my-3"><QrImg value={t.token} /></div>
            <p className="text-xs font-mono break-all text-slate-400">Kode: {t.token.slice(0, 18)}...</p>
            <span className={`inline-block mt-2 text-xs font-bold px-2 py-1 rounded-full ${t.checkedIn ? "bg-slate-100 text-slate-500" : "bg-emerald-50 text-emerald-700"}`}>{t.checkedIn ? "Sudah check-in" : "Belum check-in"}</span>
          </div>))}
      </div>
    </div>
  );
}
