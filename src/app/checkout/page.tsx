"use client";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { loadCart, saveCart, type CartLine } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Order = { id: string; total: number; status: string; providerRef?: string; tickets: { ticketId: string; title: string; category: string; token: string }[] };

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [name, setName] = useState(""); const [email, setEmail] = useState("");
  const [coupon, setCoupon] = useState(""); const [msg, setMsg] = useState("");
  const [order, setOrder] = useState<Order | null>(null); const [busy, setBusy] = useState(false);
  useEffect(() => { const id = requestAnimationFrame(() => setCart(loadCart())); return () => cancelAnimationFrame(id); }, []);
  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setMsg("");
    try {
      const res = await fetch("/api/checkout", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, couponCode: coupon || undefined, idempotencyKey: crypto.randomUUID(),
          items: cart.map(c => ({ kind: c.kind, refId: c.refId, qty: c.qty })) }) });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Checkout gagal");
      setOrder(data.order); saveCart([]);
    } catch (err) { setMsg(err instanceof Error ? err.message : "Error"); } finally { setBusy(false); }
  }

  async function pay() {
    if (!order) return; setBusy(true);
    const res = await fetch("/api/payments", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orderId: order.id }) });
    const data = await res.json();
    if (res.ok) { setOrder(data.order); const ids = [data.order.id]; localStorage.setItem("tiketku_orders", JSON.stringify([...ids, ...(JSON.parse(localStorage.getItem("tiketku_orders") ?? "[]") as string[])])); }
    else setMsg(data.error ?? "Pembayaran gagal");
    setBusy(false);
  }

  if (order) return (
    <div className="mx-auto max-w-2xl px-4 py-10">
      <div className="bg-white border rounded-3xl p-6 text-center">
        <p className="text-4xl">{order.status === "paid" ? "🎉" : "🧾"}</p>
        <h1 className="text-2xl font-extrabold mt-2">Order {order.id}</h1>
        <p className="text-slate-500 mt-1">Total <b className="text-indigo-600">{idr(order.total)}</b> · Status <b>{order.status}</b></p>
        {order.status !== "paid" ? (<>
          <p className="text-sm bg-amber-50 border border-amber-200 rounded-xl p-3 mt-4">Metode demo: <b>Manual VA</b> (Midtrans/Xendit aktif lewat env). Klik tombol di bawah untuk mensimulasikan webhook terverifikasi server.</p>
          <button disabled={busy} onClick={pay} className="mt-4 bg-indigo-600 text-white px-6 py-3 rounded-full font-bold disabled:opacity-50">Simulasi Bayar Terverifikasi</button>
        </>) : (<>
          <p className="mt-3 text-emerald-600 font-semibold">Pembayaran terkonfirmasi. {order.tickets.length} tiket QR diterbitkan.</p>
          <button onClick={() => router.push("/tickets")} className="mt-4 bg-slate-900 text-white px-6 py-3 rounded-full font-bold">Lihat Tiket Saya</button>
        </>)}
        {msg && <p className="text-red-600 mt-3">{msg}</p>}
      </div>
    </div>
  );

  return (
    <div className="mx-auto max-w-5xl px-4 py-10 grid lg:grid-cols-5 gap-6">
      <form onSubmit={submit} className="lg:col-span-3 bg-white border rounded-3xl p-6 space-y-4 h-fit">
        <h1 className="text-2xl font-extrabold">Checkout</h1>
        <label className="block text-sm font-semibold">Nama lengkap<input required value={name} onChange={e => setName(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="Sesuai KTP" /></label>
        <label className="block text-sm font-semibold">Email<input required type="email" value={email} onChange={e => setEmail(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="nama@email.com" /></label>
        <label className="block text-sm font-semibold">Kode kupon <span className="font-normal text-slate-400">(coba HEMAT10)</span><input value={coupon} onChange={e => setCoupon(e.target.value.toUpperCase())} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="HEMAT10" /></label>
        <div className="flex gap-2 text-xs flex-wrap">{["QRIS", "Virtual Account", "E-Wallet", "Kartu Kredit/Debit", "Manual Transfer"].map(m => <span key={m} className="border rounded-full px-3 py-1.5 font-semibold">{m}</span>)}</div>
        {msg && <p className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">{msg}</p>}
        <button disabled={busy || !cart.length} className="w-full bg-indigo-600 disabled:bg-slate-300 text-white py-3.5 rounded-full font-bold">{busy ? "Memproses..." : `Buat Order · ${idr(subtotal)}`}</button>
        <p className="text-xs text-slate-400 text-center">Harga & stok divalidasi ulang di server. Status lunas hanya dari webhook pembayaran.</p>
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
