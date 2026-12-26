"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Clock, ShieldCheck, ShoppingBag, Trash2 } from "lucide-react";
import { loadCart, saveCart, type CartLine } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; status: string; token: string };
type Order = { id: string; total: number; status: string; provider?: string; providerRef?: string; tickets: Ticket[] };
type Payment = { provider: string; providerRef: string; status: string; instructions: string | null };

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [coupon, setCoupon] = useState("");
  const [msg, setMsg] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [user, setUser] = useState<{ name: string; email: string } | null>(null);
  const [checked, setChecked] = useState(false);
  const idemRef = useRef<{ sig: string; key: string } | null>(null);

  useEffect(() => {
    const frame = requestAnimationFrame(() => setCart(loadCart()));
    fetch("/api/auth/me")
      .then(async (r) => {
        if (r.ok) {
          const d = await r.json();
          setUser(d.user);
          setName((n) => n || d.user.name);
          setEmail((e) => e || d.user.email);
        }
      })
      .catch(() => {})
      .finally(() => setChecked(true));
    return () => cancelAnimationFrame(frame);
  }, []);

  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);

  function getIdempotencyKey() {
    const sig = JSON.stringify({
      email: email.trim().toLowerCase(),
      coupon: coupon.trim().toUpperCase(),
      items: cart.map((c) => [c.kind, c.refId, c.qty]),
    });
    if (!idemRef.current || idemRef.current.sig !== sig) {
      idemRef.current = { sig, key: crypto.randomUUID() };
    }
    return idemRef.current.key;
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          couponCode: coupon || undefined,
          idempotencyKey: getIdempotencyKey(),
          items: cart.map((c) => ({ kind: c.kind, refId: c.refId, qty: c.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? data.error ?? "Checkout gagal");
      idemRef.current = null;
      setOrder(data.order);
      setPayment(data.payment);
      saveCart([]);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Checkout gagal");
    } finally {
      setBusy(false);
    }
  }

  async function payDemo() {
    if (!order) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/payments", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId: order.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? data.error ?? "Pembayaran gagal");
      setOrder(data.order);
      setPayment((p) => (p ? { ...p, status: "paid" } : p));
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Pembayaran gagal");
    } finally {
      setBusy(false);
    }
  }

  if (order) {
    const isPaid = order.status === "paid";
    return (
      <div className="ruang-page-narrow">
        <div className="ruang-card" style={{ padding: 28, textAlign: "center" }}>
          <div
            style={{
              width: 56,
              height: 56,
              borderRadius: 12,
              margin: "0 auto",
              display: "grid",
              placeItems: "center",
              background: isPaid ? "#ecfdf5" : "#fff7ed",
              color: isPaid ? "#166534" : "#9a3412",
              border: `1px solid ${isPaid ? "#a7f3d0" : "#fed7aa"}`,
            }}
          >
            {isPaid ? <CheckCircle2 size={28} aria-hidden="true" /> : <Clock size={28} aria-hidden="true" />}
          </div>
          <h1 className="ruang-title" style={{ marginTop: 16, fontSize: 26 }}>Order {order.id}</h1>
          <p className="tabular-nums" style={{ margin: "8px 0 0", color: "#525c54", fontSize: 15 }}>
            Total <strong style={{ color: "#1d2925" }}>{idr(order.total)}</strong> · Status{" "}
            <span className={`ruang-badge ${isPaid ? "ruang-badge-success" : "ruang-badge-warning"}`}>
              {order.status}
            </span>
          </p>

          {!isPaid ? (
            <>
              <div className="ruang-alert ruang-alert-warning" style={{ marginTop: 20, textAlign: "left" }}>
                <div>
                  <div style={{ fontWeight: 600 }}>{payment?.instructions ?? "Menunggu pembayaran."}</div>
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    Order ditahan sampai {order.status === "expired" ? "kedaluwarsa" : "batas waktu pembayaran"}.
                    Status lunas hanya dari webhook terverifikasi atau konfirmasi admin.
                  </div>
                </div>
              </div>
              {order.status === "awaiting_payment" && payment?.provider === "manual" && (
                <button
                  type="button"
                  disabled={busy}
                  onClick={payDemo}
                  className="ruang-btn ruang-btn-primary"
                  style={{ marginTop: 18 }}
                >
                  {busy ? "Memproses..." : "Konfirmasi Bayar Demo (khusus pengembangan)"}
                </button>
              )}
              {order.status === "awaiting_payment" && payment?.provider !== "manual" && payment?.status === "pending" && (
                <p className="ruang-hint" style={{ marginTop: 14 }}>
                  Selesaikan pembayaran di halaman provider. Status akan berubah otomatis setelah webhook terverifikasi.
                </p>
              )}
            </>
          ) : (
            <>
              <div className="ruang-alert ruang-alert-success" style={{ marginTop: 20, justifyContent: "center" }}>
                <span>Pembayaran terkonfirmasi. {order.tickets?.length ?? 0} tiket QR diterbitkan.</span>
              </div>
              <button
                type="button"
                onClick={() => router.push("/tickets")}
                className="ruang-btn ruang-btn-primary"
                style={{ marginTop: 18 }}
              >
                Lihat Tiket Saya
              </button>
            </>
          )}

          {msg && (
            <div role="alert" className="ruang-alert ruang-alert-error" style={{ marginTop: 16, textAlign: "left" }}>
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <span>{msg}</span>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Transaksi terverifikasi</p>
          <h1 className="ruang-title">Checkout</h1>
          <p className="ruang-subtitle">Harga, diskon kupon, biaya platform 5%, dan stok dihitung ulang oleh server saat order dibuat.</p>
        </div>
      </header>

      <div className="grid lg:grid-cols-5 gap-6 items-start">
        <form onSubmit={submit} className="lg:col-span-3 ruang-card" style={{ display: "grid", gap: 16 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Data Pemesan</h2>

          {checked && !user && (
            <div className="ruang-alert ruang-alert-warning">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <span>
                Anda belum masuk.{" "}
                <Link href="/sign-in" style={{ fontWeight: 700, textDecoration: "underline" }}>Masuk</Link>{" "}
                atau{" "}
                <Link href="/sign-up" style={{ fontWeight: 700, textDecoration: "underline" }}>daftar</Link>{" "}
                dulu agar tiket tersimpan di dompet Anda.
              </span>
            </div>
          )}

          <label className="ruang-label">
            Nama lengkap
            <input
              required
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="ruang-input"
              placeholder="Sesuai KTP"
              autoComplete="name"
            />
          </label>

          <label className="ruang-label">
            Email
            <input
              required
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="ruang-input"
              placeholder="nama@email.com"
              autoComplete="email"
            />
          </label>

          <label className="ruang-label">
            <span>Kode kupon <span className="ruang-hint">(opsional, coba HEMAT10)</span></span>
            <input
              value={coupon}
              onChange={(e) => setCoupon(e.target.value.toUpperCase())}
              className="ruang-input"
              placeholder="HEMAT10"
              style={{ textTransform: "uppercase", letterSpacing: "0.04em" }}
            />
          </label>

          <div>
            <div className="ruang-hint" style={{ marginBottom: 8 }}>Metode pembayaran yang didukung:</div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
              {["QRIS", "Virtual Account", "E-Wallet", "Kartu Kredit/Debit", "Manual Transfer"].map((m) => (
                <span key={m} className="ruang-badge ruang-badge-neutral">{m}</span>
              ))}
            </div>
          </div>

          {msg && (
            <div role="alert" className="ruang-alert ruang-alert-error">
              <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
              <span>{msg}</span>
            </div>
          )}

          <button
            type="submit"
            disabled={busy || !cart.length || !user}
            className="ruang-btn ruang-btn-primary tabular-nums"
            style={{ width: "100%" }}
          >
            {busy ? "Memproses..." : `Buat Order · ${idr(subtotal)}`}
          </button>

          <p className="ruang-hint" style={{ margin: 0, display: "flex", alignItems: "center", justifyContent: "center", gap: 6 }}>
            <ShieldCheck size={14} aria-hidden="true" />
            Stok ditahan selama 10 menit setelah order dibuat.
          </p>
        </form>

        <aside className="lg:col-span-2 ruang-card lg:sticky lg:top-20">
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
            <ShoppingBag size={18} aria-hidden="true" />
            Keranjang ({cart.reduce((s, c) => s + c.qty, 0)})
          </h2>

          {!cart.length ? (
            <div style={{ marginTop: 16, padding: "20px 12px", textAlign: "center", borderRadius: 8, background: "#f2f1e8", border: "1px dashed #b8beb2" }}>
              <p style={{ margin: 0, fontSize: 13, color: "#525c54" }}>Keranjang masih kosong.</p>
              <Link href="/events" className="ruang-btn ruang-btn-outline ruang-btn-sm" style={{ marginTop: 10 }}>
                Pilih tiket event
              </Link>
            </div>
          ) : (
            <ul style={{ listStyle: "none", margin: "14px 0 0", padding: 0, display: "grid", gap: 10 }}>
              {cart.map((c, i) => (
                <li
                  key={`${c.refId}-${i}`}
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 10,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid #d8d8ce",
                    background: "#faf9f4",
                  }}
                >
                  <div style={{ minWidth: 0 }}>
                    <div style={{ fontWeight: 600, fontSize: 13, color: "#1d2925" }}>{c.name}</div>
                    <div className="tabular-nums" style={{ fontSize: 12, color: "#525c54", marginTop: 2 }}>
                      {c.qty} × {idr(c.price)}
                    </div>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexShrink: 0 }}>
                    <strong className="tabular-nums" style={{ fontSize: 13 }}>{idr(c.price * c.qty)}</strong>
                    <button
                      type="button"
                      aria-label={`Hapus ${c.name} dari keranjang`}
                      onClick={() => {
                        const n = cart.filter((_, j) => j !== i);
                        setCart(n);
                        saveCart(n);
                      }}
                      className="ruang-btn ruang-btn-danger"
                      style={{ minHeight: 38, minWidth: 38, padding: 0 }}
                    >
                      <Trash2 size={15} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div style={{ borderTop: "1px solid #d8d8ce", marginTop: 16, paddingTop: 14, display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <span style={{ fontWeight: 600, fontSize: 14 }}>Subtotal*</span>
            <strong className="tabular-nums" style={{ fontSize: 18 }}>{idr(subtotal)}</strong>
          </div>
          <p className="ruang-hint" style={{ margin: "6px 0 0" }}>
            *Diskon kupon dan biaya platform 5% dihitung server saat order dibuat.
          </p>
        </aside>
      </div>
    </div>
  );
}
