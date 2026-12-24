"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { loadCart, saveCart, type CartLine } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; status: string; token: string };
type Order = { id: string; total: number; status: string; provider?: string; providerRef?: string; tickets: Ticket[] };
type Payment = { provider: string; providerRef: string; status: string; instructions: string | null };

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [coupon, setCoupon] = useState(""); const [msg, setMsg] = useState("");
  const [order, setOrder] = useState<Order | null>(null); const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false); const [user, setUser] = useState<{ name: string; email: string } | null>(null);
  const [checked, setChecked] = useState(false);
  useEffect(() => {
    const frame = requestAnimationFrame(() => setCart(loadCart()));
    fetch("/api/auth/me").then(async (r) => { if (r.ok) { const d = await r.json(); setUser(d.user); setName((n) => n || d.user.name); setEmail((e) => e || d.user.email); } }).catch(() => {}).finally(() => setChecked(true));
    return () => cancelAnimationFrame(frame);
  }, []);
  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, couponCode: coupon || undefined, idempotencyKey: crypto.randomUUID(),
          items: cart.map((c) => ({ kind: c.kind, refId: c.refId, qty: c.qty })) }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? data.error ?? "Checkout gagal");
      setOrder(data.order); setPayment(data.payment); saveCart([]);
    } catch (err) { setMsg(err instanceof Error ? err.message : "Checkout gagal"); } finally { setBusy(false); }
  }

  async function payDemo() {
    if (!order) return; setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: order.id }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? data.error ?? "Pembayaran gagal");
      setOrder(data.order); setPayment((p) => (p ? { ...p, status: "paid" } : p));
    } catch (err) { setMsg(err instanceof Error ? err.message : "Pembayaran gagal"); } finally { setBusy(false); }
  }

  if (order) return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="bg-white border rounded-3xl p-6 text-center">
        <p className="text-4xl">{order.status === "paid" ? "🎉" : "⏳"}</p>
        <h1 className="text-2xl font-extrabold mt-2">Order {order.id}</h1>
        <p className="text-slate-500 mt-1">Total <b className="text-indigo-600">{idr(order.total)}</b> · Status <b>{order.status}</b></p>
        {order.status !== "paid" ? (<>
          <p className="text-sm bg-amber-50 border border-amber-200 rounded-xl p-3 mt-4 text-left">
            {payment?.instructions ?? "Menunggu pembayaran."}<br />
            <span className="text-xs text-slate-500">Order ditahan sampai {order.status === "expired" ? "kedaluwarsa" : "batas waktu pembayaran"}. Status lunas hanya dari webhook terverifikasi atau konfirmasi admin.</span>
          </p>
          {order.status === "awaiting_payment" && payment?.provider === "manual" && (
            <button disabled={busy} onClick={payDemo} className="mt-4 bg-indigo-600 text-white px-6 py-3 rounded-full font-bold disabled:opacity-50">Konfirmasi Bayar Demo (khusus pengembangan)</button>
          )}
          {order.status === "awaiting_payment" && payment?.provider !== "manual" && payment?.status === "pending" && <p className="text-xs text-slate-500 mt-3">Selesaikan pembayaran di halaman provider, lalu status akan berubah otomatis setelah webhook terverifikasi.</p>}
        </>) : (<>
          <p className="mt-3 text-emerald-600 font-semibold">Pembayaran terkonfirmasi. {order.tickets?.length ?? 0} tiket QR diterbitkan.</p>
          <button onClick={() => router.push("/tickets")} className="mt-4 bg-slate-900 text-white px-6 py-3 rounded-full font-bold">Lihat Tiket Saya</button>
        </>)}
        {msg && <p role="alert" className="text-red-600 mt-3 text-sm">{msg}</p>}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 grid lg:grid-cols-5 gap-6">
      <form onSubmit={submit} className="lg:col-span-3 bg-white border rounded-3xl p-6 space-y-4 h-fit">
        <h1 className="text-2xl font-extrabold">Checkout</h1>
        {checked && !user && <p className="text-sm bg-amber-50 border border-amber-200 rounded-xl p-3">Anda belum masuk. <Link href="/sign-in" className="font-bold text-indigo-600">Masuk</Link> atau <Link href="/sign-up" className="font-bold text-indigo-600">daftar</Link> dulu agar tiket tersimpan di dompet Anda.</p>}
        <label className="block text-sm font-semibold">Nama lengkap<input required value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="Sesuai KTP" /></label>
        <label className="block text-sm font-semibold">Email<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="nama@email.com" /></label>
        <label className="block text-sm font-semibold">Kode kupon <span className="font-normal text-slate-400">(coba HEMAT10)</span><input value={coupon} onChange={(e) => setCoupon(e.target.value.toUpperCase())} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="HEMAT10" /></label>
        <div className="flex gap-2 text-xs flex-wrap">{["QRIS", "Virtual Account", "E-Wallet", "Kartu Kredit/Debit", "Manual Transfer"].map((m) => <span key={m} className="border rounded-full px-3 py-1.5 font-semibold">{m}</span>)}</div>
        {msg && <p role="alert" className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">{msg}</p>}
        <button disabled={busy || !cart.length || !user} className="w-full bg-indigo-600 disabled:bg-slate-300 text-white py-3.5 rounded-full font-bold">{busy ? "Memproses..." : `Buat Order · ${idr(subtotal)}`}</button>
        <p className="text-xs text-slate-400 text-center">Harga, kupon & stok dihitung ulang di server. Stok ditahan 10 menit selama pembayaran.</p>
      </form>
      <aside className="lg:col-span-2 bg-white border rounded-3xl p-6 h-fit">
        <h2 className="font-extrabold">Keranjang ({cart.reduce((s, c) => s + c.qty, 0)})</h2>
        {!cart.length && <p className="text-slate-500 text-sm mt-3">Keranjang kosong. Pilih tiket di halaman event.</p>}
        <ul className="mt-3 space-y-3">{cart.map((c, i) => (
          <li key={i} className="flex justify-between gap-2 text-sm"><span><b>{c.name}</b><br /><span className="text-slate-400">x{c.qty}</span></span>
            <span className="flex gap-2 items-start"><b>{idr(c.price * c.qty)}</b><button aria-label="hapus" onClick={() => { const n = cart.filter((_, j) => j !== i); setCart(n); saveCart(n); }} className="text-red-500">✕</button></span></li>))}</ul>
        <div className="border-t mt-4 pt-3 flex justify-between font-extrabold"><span>Subtotal*</span><span>{idr(subtotal)}</span></div>
        <p className="text-xs text-slate-400 mt-1">*Diskon kupon & biaya platform 5% dihitung server saat order dibuat.</p>
      </aside>
    </div>
  );
}
