"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Copy, Download, ExternalLink, Lock, LogOut, Printer, Ticket as TicketIcon } from "lucide-react";
import QRCode from "qrcode";
import { QrImg } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; holderName?: string; token: string; status: string; checkedInAt: string | null };
type Payment = { provider: string; status: string; instructions: string | null; redirectUrl?: string | null } | null;
type Order = { id: string; status: string; total: number; expiresAt?: string | null; payment?: Payment; tickets: Ticket[] };
type Refund = { id: string; orderId: string; amount: number; status: string };

const STATUS_LABEL: Record<string, string> = {
  valid: "Belum check-in",
  checked_in: "Sudah check-in",
  refunded: "Refund selesai",
  cancelled: "Dibatalkan",
};

const STATUS_BADGE: Record<string, string> = {
  valid: "ruang-badge-success",
  checked_in: "ruang-badge-neutral",
  refunded: "ruang-badge-danger",
  cancelled: "ruang-badge-danger",
};

function safeHttpsUrl(raw: string | null | undefined): string | null {
  if (!raw) return null;
  try {
    const u = new URL(raw);
    return u.protocol === "https:" ? u.toString() : null;
  } catch {
    return null;
  }
}

export default function TicketsPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgErr, setMsgErr] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [refundOrderId, setRefundOrderId] = useState<string | null>(null);
  const [refundReason, setRefundReason] = useState("");
  const [cancelOrderId, setCancelOrderId] = useState<string | null>(null);
  const [actionBusy, setActionBusy] = useState(false);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const res = await fetch("/api/orders");
      if (cancelled) return;
      if (res.status === 401) {
        setNeedLogin(true);
        setLoading(false);
        return;
      }
      const data = await res.json().catch(() => ({}));
      if (cancelled) return;
      setOrders(data.orders ?? []);
      const r2 = await fetch("/api/refunds");
      if (!cancelled && r2.ok) setRefunds((await r2.json()).refunds ?? []);
      if (!cancelled) setLoading(false);
    })().catch(() => {
      if (!cancelled) setLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [tick]);

  async function logout() {
    await fetch("/api/auth/sign-out", { method: "POST" });
    router.push("/sign-in");
  }

  async function copyToken(ticketId: string, token: string) {
    try {
      await navigator.clipboard.writeText(token);
      setCopiedId(ticketId);
      window.setTimeout(() => setCopiedId((prev) => (prev === ticketId ? null : prev)), 2000);
    } catch {
      setMsgErr(true);
      setMsg("Tidak dapat menyalin kode secara otomatis.");
    }
  }

  async function downloadTicketPng(t: Ticket & { orderId: string }) {
    try {
      const qrDataUrl = await QRCode.toDataURL(t.token, { width: 420, margin: 1 });
      const qrImage = new Image();
      await new Promise<void>((resolve, reject) => {
        qrImage.onload = () => resolve();
        qrImage.onerror = () => reject(new Error("Gagal merender QR"));
        qrImage.src = qrDataUrl;
      });

      const canvas = document.createElement("canvas");
      canvas.width = 760;
      canvas.height = 1020;
      const ctx = canvas.getContext("2d");
      if (!ctx) throw new Error("Canvas tidak tersedia");

      // Background paper
      ctx.fillStyle = "#f7f6f0";
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Card container
      ctx.fillStyle = "#ffffff";
      ctx.strokeStyle = "#d8d8ce";
      ctx.lineWidth = 3;
      ctx.fillRect(48, 48, 664, 924);
      ctx.strokeRect(48, 48, 664, 924);

      // Dark header band
      ctx.fillStyle = "#1d2925";
      ctx.fillRect(48, 48, 664, 152);
      ctx.fillStyle = "#d8f36a";
      ctx.font = "bold 24px Arial, sans-serif";
      ctx.fillText("RUANG · E-TIKET RESMI", 88, 108);
      ctx.fillStyle = "#f7f6f0";
      ctx.font = "bold 32px Arial, sans-serif";
      ctx.fillText(t.eventTitle.slice(0, 36), 88, 158);

      // Metadata
      ctx.fillStyle = "#525c54";
      ctx.font = "bold 18px Arial, sans-serif";
      ctx.fillText("KATEGORI", 88, 256);
      ctx.fillText("ORDER ID", 420, 256);
      ctx.fillStyle = "#1d2925";
      ctx.font = "bold 26px Arial, sans-serif";
      ctx.fillText(t.category.slice(0, 22), 88, 292);
      ctx.fillText(t.orderId, 420, 292);

      if (t.holderName) {
        ctx.fillStyle = "#525c54";
        ctx.font = "bold 18px Arial, sans-serif";
        ctx.fillText("PEMEGANG TIKET", 88, 352);
        ctx.fillStyle = "#1d2925";
        ctx.font = "bold 24px Arial, sans-serif";
        ctx.fillText(t.holderName.slice(0, 32), 88, 386);
      }

      // Divider
      ctx.strokeStyle = "#b8beb2";
      ctx.setLineDash([10, 8]);
      ctx.beginPath();
      ctx.moveTo(88, 424);
      ctx.lineTo(672, 424);
      ctx.stroke();
      ctx.setLineDash([]);

      // QR code frame
      ctx.fillStyle = "#faf9f4";
      ctx.strokeStyle = "#d8d8ce";
      ctx.lineWidth = 2;
      ctx.fillRect(170, 456, 420, 420);
      ctx.strokeRect(170, 456, 420, 420);
      ctx.drawImage(qrImage, 190, 476, 380, 380);

      // Footer code & hint
      ctx.fillStyle = "#525c54";
      ctx.font = "16px monospace";
      ctx.textAlign = "center";
      ctx.fillText(t.token.slice(0, 48), canvas.width / 2, 916);
      ctx.font = "16px Arial, sans-serif";
      ctx.fillText("Tunjukkan QR ini di pintu masuk · Berlaku satu kali check-in", canvas.width / 2, 946);

      const link = document.createElement("a");
      link.download = `tiket-${t.orderId}-${t.ticketId.slice(0, 8)}.png`;
      link.href = canvas.toDataURL("image/png");
      link.click();
    } catch {
      setMsgErr(true);
      setMsg("Gagal membuat file PNG tiket. Coba cetak melalui tombol Cetak Tiket.");
    }
  }

  async function submitRefund(e: React.FormEvent, orderId: string) {
    e.preventDefault();
    setActionBusy(true);
    setMsg("");
    setMsgErr(false);
    try {
      const res = await fetch("/api/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, reason: refundReason.trim() || "Diminta pembeli" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgErr(true);
        setMsg(data.error?.message ?? "Refund gagal diajukan");
      } else {
        setMsg("Permintaan refund terkirim dan menunggu review admin.");
        setRefundOrderId(null);
        setRefundReason("");
        setTick((t) => t + 1);
      }
    } catch {
      setMsgErr(true);
      setMsg("Gagal menghubungi server. Coba lagi.");
    } finally {
      setActionBusy(false);
    }
  }

  async function cancelOrder(orderId: string) {
    setActionBusy(true);
    setMsg("");
    setMsgErr(false);
    try {
      const res = await fetch(`/api/orders/${encodeURIComponent(orderId)}/cancel`, { method: "POST" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgErr(true);
        setMsg(data.error?.message ?? "Order gagal dibatalkan");
      } else {
        setMsg(`Order ${orderId} dibatalkan dan stok dilepaskan.`);
        setCancelOrderId(null);
        setTick((t) => t + 1);
      }
    } catch {
      setMsgErr(true);
      setMsg("Gagal menghubungi server. Coba lagi.");
    } finally {
      setActionBusy(false);
    }
  }

  const tickets = orders.flatMap((o) => o.tickets.map((t) => ({ ...t, orderId: o.id })));

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Dompet pribadi</p>
          <h1 className="ruang-title">Dompet Tiket Saya</h1>
          <p className="ruang-subtitle">Tunjukkan kode QR di pintu masuk. Satu QR hanya berlaku untuk satu kali check-in.</p>
        </div>
        {!needLogin && !loading && (
          <div className="no-print" style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
            {tickets.length > 0 && (
              <button type="button" onClick={() => window.print()} className="ruang-btn ruang-btn-outline">
                <Printer size={15} aria-hidden="true" />
                Cetak Tiket
              </button>
            )}
            <button type="button" onClick={logout} className="ruang-btn ruang-btn-outline">
              <LogOut size={15} aria-hidden="true" />
              Keluar
            </button>
          </div>
        )}
      </header>

      {msg && (
        <div role={msgErr ? "alert" : "status"} className={`no-print kn-surface-enter ruang-alert ${msgErr ? "ruang-alert-error" : "ruang-alert-success"}`} style={{ marginBottom: 20 }}>
          <span>{msg}</span>
        </div>
      )}

      {loading && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5" role="status" aria-label="Memuat tiket">
          {[0, 1, 2].map((i) => (
            <div key={i} className="ruang-card" style={{ display: "grid", gap: 12 }}>
              <div className="ruang-skeleton" style={{ height: 22, width: "65%" }} />
              <div className="ruang-skeleton" style={{ height: 14, width: "45%" }} />
              <div className="ruang-skeleton" style={{ height: 180, width: 180, margin: "8px auto" }} />
            </div>
          ))}
        </div>
      )}

      {needLogin && (
        <div className="ruang-empty">
          <span className="ruang-empty-icon" aria-hidden="true"><Lock size={22} /></span>
          <strong style={{ fontSize: 18, color: "#1d2925" }}>Masuk untuk melihat tiket Anda</strong>
          <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: "#525c54" }}>
            Tiket tersimpan aman di akun Anda dan hanya pemiliknya yang dapat melihat kode QR.
          </p>
          <Link href="/sign-in" className="ruang-btn ruang-btn-primary" style={{ marginTop: 6 }}>
            Masuk ke akun
          </Link>
        </div>
      )}

      {!loading && !needLogin && !tickets.length && (
        <div className="ruang-empty">
          <span className="ruang-empty-icon" aria-hidden="true"><TicketIcon size={22} /></span>
          <strong style={{ fontSize: 18, color: "#1d2925" }}>Belum ada tiket</strong>
          <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: "#525c54" }}>
            Selesaikan pembayaran satu event terlebih dahulu, lalu tiket QR akan muncul di sini.
          </p>
          <Link href="/events" className="ruang-btn ruang-btn-primary" style={{ marginTop: 6 }}>
            Cari Event
          </Link>
        </div>
      )}

      {!loading && !needLogin && tickets.length > 0 && (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
          {tickets.map((t) => (
            <article key={t.ticketId} className="ruang-ticket-pass ruang-reveal">
              <div className="ruang-ticket-pass-head">
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 8 }}>
                  <div style={{ minWidth: 0 }}>
                    <h2 style={{ margin: 0, fontSize: 17, fontWeight: 700, color: "#1d2925" }}>{t.eventTitle}</h2>
                    <p style={{ margin: "4px 0 0", fontSize: 12, color: "#525c54" }}>
                      {t.category} · <span className="ruang-code">{t.orderId}</span>
                    </p>
                  </div>
                  <span className={`ruang-badge ${STATUS_BADGE[t.status] ?? "ruang-badge-neutral"}`}>
                    {STATUS_LABEL[t.status] ?? t.status}
                  </span>
                </div>
              </div>
              <div className="ruang-ticket-pass-body">
                {(t.status === "valid" || t.status === "checked_in") && <QrImg value={t.token} />}
                <p className="ruang-code" style={{ margin: 0, wordBreak: "break-all" }}>
                  Kode: {t.token.slice(0, 22)}...
                </p>
                <div className="no-print" style={{ display: "flex", flexWrap: "wrap", justifyContent: "center", gap: 8, marginTop: 4 }}>
                  <button
                    type="button"
                    onClick={() => copyToken(t.ticketId, t.token)}
                    className="ruang-btn ruang-btn-outline ruang-btn-sm"
                  >
                    <Copy size={13} aria-hidden="true" />
                    {copiedId === t.ticketId ? "Tersalin" : "Salin kode"}
                  </button>
                  {(t.status === "valid" || t.status === "checked_in") && (
                    <button
                      type="button"
                      onClick={() => void downloadTicketPng(t)}
                      className="ruang-btn ruang-btn-outline ruang-btn-sm"
                    >
                      <Download size={13} aria-hidden="true" />
                      Unduh PNG
                    </button>
                  )}
                </div>
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !needLogin && orders.length > 0 && (
        <section className="no-print ruang-card" style={{ marginTop: 32 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Order &amp; Refund</h2>
          <p className="ruang-hint" style={{ margin: "6px 0 14px" }}>
            Refund penuh hanya tersedia untuk order berstatus paid yang tiketnya belum check-in. Dana kembali melalui kanal pembayaran asal setelah diproses admin.
          </p>
          <div style={{ display: "grid", gap: 10 }}>
            {orders.map((o) => {
              const latestRef = refunds.find((r) => r.orderId === o.id);
              const activeRef = refunds.find((r) => r.orderId === o.id && !["rejected", "failed"].includes(r.status));
              const payHref = safeHttpsUrl(o.payment?.redirectUrl);
              const canCancel = o.status === "awaiting_payment" || o.status === "pending";
              const canRefund = o.status === "paid" && !activeRef && o.total > 0;
              return (
                <div
                  key={o.id}
                  style={{
                    display: "grid",
                    gap: 10,
                    padding: "12px 14px",
                    borderRadius: 8,
                    border: "1px solid #d8d8ce",
                    background: "#faf9f4",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
                    <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13 }}>
                      <span className="ruang-code" style={{ fontWeight: 700 }}>{o.id}</span>
                      <strong className="tabular-nums">{idr(o.total)}</strong>
                      <span className={`ruang-badge ${o.status === "paid" ? "ruang-badge-success" : canCancel ? "ruang-badge-warning" : "ruang-badge-neutral"}`}>
                        {o.status}
                      </span>
                      {latestRef && <span className="ruang-badge ruang-badge-warning">refund: {latestRef.status}</span>}
                    </div>
                    <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                      {canCancel && payHref && (
                        <a href={payHref} target="_blank" rel="noopener noreferrer" className="ruang-btn ruang-btn-primary ruang-btn-sm">
                          Bayar
                          <ExternalLink size={13} aria-hidden="true" />
                        </a>
                      )}
                      {canCancel && cancelOrderId !== o.id && (
                        <button type="button" onClick={() => setCancelOrderId(o.id)} className="ruang-btn ruang-btn-danger ruang-btn-sm">
                          Batalkan Order
                        </button>
                      )}
                      {canRefund && refundOrderId !== o.id && (
                        <button
                          type="button"
                          onClick={() => {
                            setRefundOrderId(o.id);
                            setRefundReason("");
                          }}
                          className="ruang-btn ruang-btn-danger ruang-btn-sm"
                        >
                          Ajukan refund penuh
                        </button>
                      )}
                    </div>
                  </div>

                  {canCancel && o.payment?.instructions && (
                    <p className="ruang-hint" style={{ margin: 0 }}>{o.payment.instructions}</p>
                  )}

                  {cancelOrderId === o.id && (
                    <div className="kn-surface-enter" style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, paddingTop: 6, borderTop: "1px dashed #d8d8ce" }}>
                      <span style={{ fontSize: 12, fontWeight: 600, color: "#991b1b" }}>Batalkan order ini dan lepaskan stok?</span>
                      <button type="button" disabled={actionBusy} onClick={() => cancelOrder(o.id)} className="ruang-btn ruang-btn-danger ruang-btn-sm">
                        {actionBusy ? "Membatalkan..." : "Ya, batalkan"}
                      </button>
                      <button type="button" disabled={actionBusy} onClick={() => setCancelOrderId(null)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                        Tutup
                      </button>
                    </div>
                  )}

                  {refundOrderId === o.id && (
                    <form onSubmit={(e) => submitRefund(e, o.id)} className="kn-surface-enter" style={{ display: "grid", gap: 8, paddingTop: 8, borderTop: "1px dashed #d8d8ce" }}>
                      <label className="ruang-label" style={{ fontSize: 12 }}>
                        Alasan pengajuan refund penuh
                        <input
                          value={refundReason}
                          onChange={(e) => setRefundReason(e.target.value)}
                          maxLength={500}
                          className="ruang-input"
                          placeholder="Contoh: Berhalangan hadir karena jadwal berubah"
                        />
                      </label>
                      <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
                        <button type="submit" disabled={actionBusy} className="ruang-btn ruang-btn-danger ruang-btn-sm">
                          {actionBusy ? "Mengirim..." : "Kirim Permintaan Refund"}
                        </button>
                        <button type="button" disabled={actionBusy} onClick={() => setRefundOrderId(null)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                          Batal
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
