"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { QrImg } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; token: string; status: string; checkedInAt: string | null };
type Order = { id: string; status: string; total: number; tickets: Ticket[] };
type Refund = { id: string; orderId: string; amount: number; status: string };

const STATUS_LABEL: Record<string, string> = { valid: "Belum check-in", checked_in: "Sudah check-in", refunded: "Refund selesai", cancelled: "Dibatalkan" };

export default function TicketsPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [msg, setMsg] = useState("");
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/orders");
      if (cancelled) return;
      if (res.status === 401) { setNeedLogin(true); setLoading(false); return; }
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      setOrders(data.orders ?? []);
      const r2 = await fetch("/api/refunds");
      if (!cancelled && r2.ok) setRefunds((await r2.json()).refunds ?? []);
      if (!cancelled) setLoading(false);
    })().catch(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tick]);

  async function logout() { await fetch("/api/auth/sign-out", { method: "POST" }); router.push("/sign-in"); }

  async function requestRefund(orderId: string) {
    if (!window.confirm("Ajukan refund penuh untuk order ini? Tiket akan diblokir selama refund diproses.")) return;
    setMsg("");
    const res = await fetch("/api/refunds", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId, reason: "Diminta pembeli" }) });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) setMsg(data.error?.message ?? "Refund gagal diajukan"); else { setMsg("Permintaan refund terkirim dan menunggu review admin."); setTick((t) => t + 1); }
  }

  const tickets = orders.flatMap((o) => o.tickets.map((t) => ({ ...t, orderId: o.id })));
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <div className="flex flex-wrap justify-between gap-3 items-start">
        <div><h1 className="text-3xl font-extrabold">Dompet Tiket Saya</h1>
          <p className="text-slate-500 mt-1">Tunjukkan QR ini di pintu masuk. Satu QR hanya bisa dipakai satu kali.</p></div>
        {!needLogin && !loading && <button onClick={logout} className="text-sm border rounded-full px-4 py-2 font-semibold">Keluar</button>}
      </div>
      {loading && <p className="mt-6 text-slate-500">Memuat tiket...</p>}
      {msg && <p role="status" className="mt-4 bg-indigo-50 text-indigo-800 rounded-xl p-3 text-sm">{msg}</p>}
      {needLogin && (
        <div className="bg-white border rounded-3xl p-10 text-center mt-6"><p className="text-4xl">🔐</p><p className="font-bold mt-2">Masuk untuk melihat tiket Anda</p><p className="text-sm text-slate-500">Tiket tersimpan aman di akun Anda dan hanya bisa dilihat oleh pemiliknya.</p>
          <Link href="/sign-in" className="inline-block mt-4 bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Masuk</Link></div>)}
      {!loading && !needLogin && !tickets.length && (
        <div className="bg-white border rounded-3xl p-10 text-center mt-6"><p className="text-4xl">🎫</p><p className="font-bold mt-2">Belum ada tiket</p><p className="text-sm text-slate-500">Selesaikan pembayaran satu event, tiket QR akan muncul di sini.</p>
          <Link href="/events" className="inline-block mt-4 bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Cari Event</Link></div>)}
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
        {tickets.map((t) => (
          <div key={t.ticketId} className="bg-white border rounded-3xl p-5 text-center">
            <h3 className="font-extrabold">{t.eventTitle}</h3><p className="text-sm text-slate-500">{t.category} · {t.orderId}</p>
            {(t.status === "valid" || t.status === "checked_in") && <div className="flex justify-center my-3"><QrImg value={t.token} /></div>}
            <p className="text-xs font-mono break-all text-slate-400">Kode: {t.token.slice(0, 22)}...</p>
            <span className={`inline-block mt-2 text-xs font-bold px-2 py-1 rounded-full ${t.status === "checked_in" ? "bg-slate-100 text-slate-500" : t.status === "valid" ? "bg-emerald-50 text-emerald-700" : "bg-red-50 text-red-700"}`}>{STATUS_LABEL[t.status] ?? t.status}</span>
          </div>))}
      </div>
      {!loading && !needLogin && orders.length > 0 && (
        <section className="mt-10 bg-white border rounded-3xl p-6">
          <h2 className="font-extrabold text-lg">Order & Refund</h2>
          <div className="mt-3 space-y-2 text-sm">
            {orders.map((o) => {
              const ref = refunds.find((r) => r.orderId === o.id);
              return <div key={o.id} className="flex flex-wrap items-center justify-between gap-2 border-b pb-2">
                <span><b>{o.id}</b> · {idr(o.total)} · <span className="font-semibold">{o.status}</span>{ref && <> · refund <b>{ref.status}</b></>}</span>
                {o.status === "paid" && !ref && o.total > 0 && <button onClick={() => requestRefund(o.id)} className="border border-red-300 text-red-700 rounded-full px-4 py-1.5 font-semibold text-xs">Ajukan refund penuh</button>}
              </div>;
            })}
          </div>
          <p className="text-xs text-slate-400 mt-3">Refund penuh hanya untuk order berstatus paid yang tiketnya belum check-in. Refund diproses admin; dana kembali lewat kanal pembayaran asal.</p>
        </section>)}
    </div>
  );
}
