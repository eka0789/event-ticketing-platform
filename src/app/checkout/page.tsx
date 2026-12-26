"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle, CheckCircle2, Clock, ExternalLink, Minus, Plus, ShieldCheck, ShoppingBag, Tag, Trash2 } from "lucide-react";
import { loadCart, saveCart, type CartLine } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; status: string; token: string };
type Order = { id: string; total: number; status: string; expiresAt?: string | null; provider?: string; providerRef?: string; tickets: Ticket[] };
type Payment = { provider: string; providerRef: string; status: string; instructions: string | null; redirectUrl?: string | null };
type PricingPreview = { subtotal: number; discount: number; platformFee: number; total: number; couponCode: string | null; couponApplied: boolean };

function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

function formatCountdown(msLeft: number): string {
  if (msLeft <= 0) return "00:00";
  const totalSec = Math.floor(msLeft / 1000);
  const m = Math.floor(totalSec / 60);
  const s = totalSec % 60;
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export default function CheckoutPage() {
  const router = useRouter();
  const [cart, setCart] = useState<CartLine[]>([]);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [coupon, setCoupon] = useState("");
  const [appliedCoupon, setAppliedCoupon] = useState<string | null>(null);
  const [preview, setPreview] = useState<PricingPreview | null>(null);
  const [couponMsg, setCouponMsg] = useState("");
  const [couponErr, setCouponErr] = useState(false);
  const [couponBusy, setCouponBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [order, setOrder] = useState<Order | null>(null);
  const [payment, setPayment] = useState<Payment | null>(null);
  const [busy, setBusy] = useState(false);
  const [cancelConfirm, setCancelConfirm] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());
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

  useEffect(() => {
    if (!order || order.status !== "awaiting_payment" || !order.expiresAt) return;
    const timer = window.setInterval(() => setNowMs(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [order]);

  const subtotal = cart.reduce((s, c) => s + c.price * c.qty, 0);

  function updateQty(index: number, delta: number) {
    const next = cart.map((item, j) => {
      if (j !== index) return item;
      return { ...item, qty: Math.max(1, Math.min(10, item.qty + delta)) };
    });
    setCart(next);
    saveCart(next);
    setPreview(null);
    setCouponMsg("");
  }

  function removeItem(index: number) {
    const next = cart.filter((_, j) => j !== index);
    setCart(next);
    saveCart(next);
    setPreview(null);
    setCouponMsg("");
  }

  async function applyCoupon() {
    if (!cart.length) return;
    setCouponBusy(true);
    setCouponMsg("");
    setCouponErr(false);
    try {
      const code = coupon.trim().toUpperCase();
      const res = await fetch("/api/coupons/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          couponCode: code || undefined,
          items: cart.map((c) => ({ kind: c.kind, refId: c.refId, qty: c.qty })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Kupon tidak valid");
      setPreview(data.pricing);
      setAppliedCoupon(data.pricing.couponCode ?? null);
      if (data.pricing.couponApplied) {
        setCouponMsg(`Kupon ${data.pricing.couponCode} diterapkan: hemat ${idr(data.pricing.discount)}.`);
      } else {
        setCouponMsg("Estimasi biaya diperbarui dari server.");
      }
    } catch (err) {
      setCouponErr(true);
      setAppliedCoupon(null);
      setPreview(null);
      setCouponMsg(err instanceof Error ? err.message : "Gagal memeriksa kupon");
    } finally {
      setCouponBusy(false);
    }
  }

  function getIdempotencyKey() {
    const sig = JSON.stringify({
      email: email.trim().toLowerCase(),
      coupon: (appliedCoupon ?? coupon).trim().toUpperCase(),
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
      const codeToSend = coupon.trim() || undefined;
      const res = await fetch("/api/checkout", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          email,
          couponCode: codeToSend,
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

  async function cancelOrder() {
    if (!order) return;
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(order.id)}/cancel`, {
        method: "POST",
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal membatalkan order");
      setOrder((prev) => (prev ? { ...prev, status: data.order.status } : prev));
      setCancelConfirm(false);
    } catch (err) {
      setMsg(err instanceof Error ? err.message : "Gagal membatalkan order");
    } finally {
      setBusy(false);
    }
  }

  if (order) {
    const isPaid = order.status === "paid";
    const isOpen = order.status === "awaiting_payment";
    const redirectHref = safeHttpsUrl(payment?.redirectUrl);
    const msLeft = order.expiresAt ? Date.parse(order.expiresAt) - nowMs : null;
    return (
      <div className="ruang-page-narrow">
        <div className="ruang-card kn-surface-enter" style={{ padding: 28, textAlign: "center" }}>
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
            <span className={`ruang-badge ${isPaid ? "ruang-badge-success" : isOpen ? "ruang-badge-warning" : "ruang-badge-neutral"}`}>
              {order.status}
            </span>
          </p>

          {!isPaid ? (
            <>
              <div className="ruang-alert ruang-alert-warning" style={{ marginTop: 20, textAlign: "left" }}>
                <div style={{ width: "100%" }}>
                  <div style={{ fontWeight: 600 }}>{payment?.instructions ?? (isOpen ? "Menunggu pembayaran." : "Order ini tidak lagi menunggu pembayaran.")}</div>
                  {isOpen && msLeft !== null && (
                    <div className="tabular-nums" style={{ marginTop: 6, fontSize: 13, fontWeight: 700 }}>
                      Sisa waktu reservasi: {msLeft > 0 ? formatCountdown(msLeft) : "Kedaluwarsa"}
                    </div>
                  )}
                  <div style={{ marginTop: 6, fontSize: 12 }}>
                    Status lunas hanya berubah dari webhook terverifikasi atau konfirmasi admin.
                  </div>
                </div>
              </div>

              <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 10, marginTop: 18 }}>
                {isOpen && redirectHref && (
                  <a href={redirectHref} target="_blank" rel="noopener noreferrer" className="ruang-btn ruang-btn-primary">
                    Lanjutkan Pembayaran
                    <ExternalLink size={15} aria-hidden="true" />
                  </a>
                )}
                {isOpen && payment?.provider === "manual" && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={payDemo}
                    className="ruang-btn ruang-btn-primary"
                  >
                    {busy ? "Memproses..." : "Konfirmasi Bayar Demo (khusus pengembangan)"}
                  </button>
                )}
                {isOpen && !cancelConfirm && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => setCancelConfirm(true)}
                    className="ruang-btn ruang-btn-danger"
                  >
                    Batalkan Order
                  </button>
                )}
                {isOpen && cancelConfirm && (
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, width: "100%", marginTop: 4 }}>
                    <span style={{ fontSize: 13, color: "#991b1b", fontWeight: 600, width: "100%" }}>
                      Yakin batalkan order? Stok yang ditahan akan dikembalikan.
                    </span>
                    <button type="button" disabled={busy} onClick={cancelOrder} className="ruang-btn ruang-btn-danger ruang-btn-sm">
                      {busy ? "Membatalkan..." : "Ya, batalkan"}
                    </button>
                    <button type="button" disabled={busy} onClick={() => setCancelConfirm(false)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                      Kembali
                    </button>
                  </div>
                )}
              </div>

              {!isOpen && (
                <div style={{ marginTop: 16 }}>
                  <Link href="/events" className="ruang-btn ruang-btn-outline">Kembali ke Event</Link>
                </div>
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
          <p className="ruang-subtitle">Harga, diskon kupon, komisi platform per organizer, dan stok dihitung ulang oleh server saat order dibuat.</p>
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

          <div style={{ display: "grid", gap: 6 }}>
            <label htmlFor="coupon-input" className="ruang-label">
              <span>Kode kupon <span className="ruang-hint">(opsional, coba HEMAT10)</span></span>
            </label>
            <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
              <input
                id="coupon-input"
                value={coupon}
                onChange={(e) => {
                  setCoupon(e.target.value.toUpperCase());
                  setPreview(null);
                  setAppliedCoupon(null);
                  setCouponMsg("");
                }}
                className="ruang-input"
                placeholder="HEMAT10"
                style={{ flex: "1 1 180px", textTransform: "uppercase", letterSpacing: "0.04em" }}
              />
              <button
                type="button"
                disabled={couponBusy || !cart.length || !user}
                onClick={applyCoupon}
                className="ruang-btn ruang-btn-outline"
              >
                <Tag size={15} aria-hidden="true" />
                {couponBusy ? "Memeriksa..." : "Terapkan Kupon"}
              </button>
            </div>
            {couponMsg && (
              <div role="status" className={`kn-surface-enter ruang-alert ${couponErr ? "ruang-alert-error" : "ruang-alert-success"}`} style={{ padding: "8px 12px", fontSize: 12 }}>
                <span>{couponMsg}</span>
              </div>
            )}
          </div>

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
            {busy ? "Memproses..." : `Buat Order · ${idr(preview ? preview.total : subtotal)}`}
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
                  key={`${c.kind}-${c.refId}-${i}`}
                  style={{
                    display: "grid",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid #d8d8ce",
                    background: "#faf9f4",
                  }}
                >
                  <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 600, fontSize: 13, color: "#1d2925" }}>{c.name}</div>
                      <div className="tabular-nums" style={{ fontSize: 12, color: "#525c54", marginTop: 2 }}>
                        {idr(c.price)} / item
                      </div>
                    </div>
                    <strong className="tabular-nums" style={{ fontSize: 13, flexShrink: 0 }}>{idr(c.price * c.qty)}</strong>
                  </div>
                  <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                      <button
                        type="button"
                        aria-label={`Kurangi jumlah ${c.name}`}
                        disabled={c.qty <= 1}
                        onClick={() => updateQty(i, -1)}
                        className="ruang-btn ruang-btn-outline"
                        style={{ minHeight: 34, minWidth: 34, padding: 0 }}
                      >
                        <Minus size={14} aria-hidden="true" />
                      </button>
                      <span className="tabular-nums" style={{ minWidth: 24, textAlign: "center", fontWeight: 700, fontSize: 13 }}>
                        {c.qty}
                      </span>
                      <button
                        type="button"
                        aria-label={`Tambah jumlah ${c.name}`}
                        disabled={c.qty >= 10}
                        onClick={() => updateQty(i, 1)}
                        className="ruang-btn ruang-btn-outline"
                        style={{ minHeight: 34, minWidth: 34, padding: 0 }}
                      >
                        <Plus size={14} aria-hidden="true" />
                      </button>
                    </div>
                    <button
                      type="button"
                      aria-label={`Hapus ${c.name} dari keranjang`}
                      onClick={() => removeItem(i)}
                      className="ruang-btn ruang-btn-danger"
                      style={{ minHeight: 34, minWidth: 34, padding: 0 }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  </div>
                </li>
              ))}
            </ul>
          )}

          <div style={{ borderTop: "1px solid #d8d8ce", marginTop: 16, paddingTop: 14, display: "grid", gap: 6 }}>
            <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#525c54" }}>
              <span>Subtotal</span>
              <span className="tabular-nums">{idr(preview ? preview.subtotal : subtotal)}</span>
            </div>
            {preview && (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: preview.discount > 0 ? "#166534" : "#525c54" }}>
                  <span>Diskon{preview.couponCode ? ` (${preview.couponCode})` : ""}</span>
                  <span className="tabular-nums">-{idr(preview.discount)}</span>
                </div>
                <div style={{ display: "flex", justifyContent: "space-between", fontSize: 13, color: "#525c54" }}>
                  <span>Biaya platform</span>
                  <span className="tabular-nums">{idr(preview.platformFee)}</span>
                </div>
              </>
            )}
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 8, borderTop: "1px dashed #d8d8ce", marginTop: 4 }}>
              <span style={{ fontWeight: 700, fontSize: 14 }}>{preview ? "Total" : "Subtotal*"}</span>
              <strong className="tabular-nums" style={{ fontSize: 18 }}>{idr(preview ? preview.total : subtotal)}</strong>
            </div>
          </div>
          <p className="ruang-hint" style={{ margin: "6px 0 0" }}>
            {preview ? "Estimasi terverifikasi server. Nilai akhir dikunci saat order dibuat." : "*Klik Terapkan Kupon untuk melihat rincian diskon dan biaya platform dari server."}
          </p>
        </aside>
      </div>
    </div>
  );
}
