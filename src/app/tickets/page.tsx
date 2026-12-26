"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Lock, LogOut, Ticket as TicketIcon } from "lucide-react";
import { QrImg } from "@/components/CartClient";
import { idr } from "@/lib/core";

type Ticket = { ticketId: string; eventTitle: string; category: string; token: string; status: string; checkedInAt: string | null };
type Order = { id: string; status: string; total: number; tickets: Ticket[] };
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

export default function TicketsPage() {
  const router = useRouter();
  const [orders, setOrders] = useState<Order[]>([]);
  const [refunds, setRefunds] = useState<Refund[]>([]);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);
  const [msg, setMsg] = useState("");
  const [msgErr, setMsgErr] = useState(false);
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

  async function requestRefund(orderId: string) {
    if (!window.confirm("Ajukan refund penuh untuk order ini? Tiket akan diblokir selama refund diproses.")) return;
    setMsg("");
    setMsgErr(false);
    try {
      const res = await fetch("/api/refunds", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orderId, reason: "Diminta pembeli" }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setMsgErr(true);
        setMsg(data.error?.message ?? "Refund gagal diajukan");
      } else {
        setMsg("Permintaan refund terkirim dan menunggu review admin.");
        setTick((t) => t + 1);
      }
    } catch {
      setMsgErr(true);
      setMsg("Gagal menghubungi server. Coba lagi.");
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
          <button type="button" onClick={logout} className="ruang-btn ruang-btn-outline">
            <LogOut size={15} aria-hidden="true" />
            Keluar
          </button>
        )}
      </header>

      {msg && (
        <div role={msgErr ? "alert" : "status"} className={`ruang-alert ${msgErr ? "ruang-alert-error" : "ruang-alert-success"}`} style={{ marginBottom: 20 }}>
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
              </div>
            </article>
          ))}
        </div>
      )}

      {!loading && !needLogin && orders.length > 0 && (
        <section className="ruang-card" style={{ marginTop: 32 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Order &amp; Refund</h2>
          <p className="ruang-hint" style={{ margin: "6px 0 14px" }}>
            Refund penuh hanya tersedia untuk order berstatus paid yang tiketnya belum check-in. Dana kembali melalui kanal pembayaran asal setelah diproses admin.
          </p>
          <div style={{ display: "grid", gap: 10 }}>
            {orders.map((o) => {
              const latestRef = refunds.find((r) => r.orderId === o.id);
              const activeRef = refunds.find((r) => r.orderId === o.id && !["rejected", "failed"].includes(r.status));
              return (
                <div
                  key={o.id}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                    padding: "12px 14px",
                    borderRadius: 8,
                    border: "1px solid #d8d8ce",
                    background: "#faf9f4",
                  }}
                >
                  <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8, fontSize: 13 }}>
                    <span className="ruang-code" style={{ fontWeight: 700 }}>{o.id}</span>
                    <strong className="tabular-nums">{idr(o.total)}</strong>
                    <span className={`ruang-badge ${o.status === "paid" ? "ruang-badge-success" : "ruang-badge-neutral"}`}>
                      {o.status}
                    </span>
                    {latestRef && <span className="ruang-badge ruang-badge-warning">refund: {latestRef.status}</span>}
                  </div>
                  {o.status === "paid" && !activeRef && o.total > 0 && (
                    <button
                      type="button"
                      onClick={() => requestRefund(o.id)}
                      className="ruang-btn ruang-btn-danger ruang-btn-sm"
                    >
                      Ajukan refund penuh
                    </button>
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
