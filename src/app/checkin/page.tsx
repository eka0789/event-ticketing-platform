"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { AlertCircle, CheckCircle2, Lock, QrCode, XCircle } from "lucide-react";

type CheckinEvent = { id: string; title: string; slug: string };
const LABELS: Record<string, string> = {
  VALID: "VALID: tiket sah, silakan masuk.",
  ALREADY_CHECKED_IN: "ALREADY_CHECKED_IN: QR ini sudah pernah dipakai. Tolak.",
  WRONG_EVENT: "WRONG_EVENT: tiket ini milik event lain. Tolak.",
  REFUNDED: "REFUNDED: tiket sudah direfund atau dibatalkan. Tolak.",
  INVALID: "INVALID: kode tidak dikenal.",
};

const LEGEND = [
  { code: "VALID", text: "Tiket sah dan pertama kali digunakan.", tone: "ruang-badge-success" },
  { code: "ALREADY_CHECKED_IN", text: "QR yang sama dipakai ulang, tolak masuk.", tone: "ruang-badge-warning" },
  { code: "WRONG_EVENT", text: "Tiket terdaftar untuk event berbeda.", tone: "ruang-badge-danger" },
  { code: "REFUNDED", text: "Tiket sudah direfund atau dibatalkan.", tone: "ruang-badge-danger" },
  { code: "INVALID", text: "Kode tidak dikenal atau tanda tangan tidak valid.", tone: "ruang-badge-danger" },
] as const;

export default function CheckinPage() {
  const [code, setCode] = useState("");
  const [result, setResult] = useState("");
  const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false);
  const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<CheckinEvent[]>([]);
  const [eventId, setEventId] = useState("");
  const [needLogin, setNeedLogin] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/me")
      .then(async (r) => {
        if (r.status === 401) {
          setNeedLogin(true);
          return;
        }
        const d = await r.json();
        setEvents(d.checkinEvents ?? []);
        if ((d.checkinEvents ?? []).length) setEventId(d.checkinEvents[0].id);
      })
      .catch(() => {})
      .finally(() => setReady(true));
  }, []);

  async function validate(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setResult("");
    setDetail("");
    setError("");
    try {
      const res = await fetch("/api/tickets/validate", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token: code, eventId: eventId || undefined }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error?.message ?? "Validasi gagal");
      setResult(d.result);
      setDetail(d.ticket ? `${d.ticket.title} · ${d.ticket.category} · ${d.ticket.holderName}` : "");
      if (d.result === "VALID") setCode("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Validasi gagal");
    } finally {
      setBusy(false);
    }
  }

  const ok = result === "VALID";

  return (
    <div className="ruang-page-narrow">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Operasional pintu masuk</p>
          <h1 className="ruang-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <QrCode size={28} style={{ color: "#3d5412" }} aria-hidden="true" />
            Check-in Tiket
          </h1>
          <p className="ruang-subtitle">Pilih event yang ditugaskan, lalu tempel atau pindai token QR tiket pengunjung.</p>
        </div>
      </header>

      {!ready && (
        <div className="ruang-card" style={{ display: "grid", gap: 12 }} role="status" aria-label="Memuat akses staff">
          <div className="ruang-skeleton" style={{ height: 44 }} />
          <div className="ruang-skeleton" style={{ height: 44 }} />
          <div className="ruang-skeleton" style={{ height: 44 }} />
        </div>
      )}

      {ready && needLogin && (
        <div className="ruang-empty">
          <span className="ruang-empty-icon" aria-hidden="true"><Lock size={22} /></span>
          <strong style={{ fontSize: 17 }}>Masuk sebagai staff check-in</strong>
          <p style={{ margin: 0, fontSize: 14, color: "#525c54" }}>
            Validasi tiket dibatasi hanya untuk staff atau owner yang memiliki izin pada event terkait.
          </p>
          <Link href="/sign-in" className="ruang-btn ruang-btn-primary" style={{ marginTop: 4 }}>
            Masuk
          </Link>
        </div>
      )}

      {ready && !needLogin && !events.length && (
        <div className="ruang-empty">
          <span className="ruang-empty-icon" aria-hidden="true"><QrCode size={22} /></span>
          <strong style={{ fontSize: 17 }}>Belum ada penugasan event</strong>
          <p style={{ margin: 0, fontSize: 14, color: "#525c54" }}>
            Minta owner organizer menambahkan akun Anda sebagai staff dengan izin check-in.
          </p>
        </div>
      )}

      {ready && !needLogin && events.length > 0 && (
        <form onSubmit={validate} className="ruang-card" style={{ display: "grid", gap: 14 }}>
          <label className="ruang-label">
            Event yang Anda jaga
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className="ruang-select">
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          </label>

          <label className="ruang-label">
            Kode tiket QR
            <input
              required
              value={code}
              onChange={(e) => setCode(e.target.value)}
              className="ruang-input"
              placeholder="Tempel token QR di sini"
              style={{ fontFamily: "ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace", fontSize: 13 }}
            />
          </label>

          <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary" style={{ width: "100%" }}>
            {busy ? "Memvalidasi..." : "Validasi & Check-in"}
          </button>

          {result && (
            <div role="status" aria-live="polite" className={`ruang-alert ${ok ? "ruang-alert-success" : "ruang-alert-error"}`}>
              {ok ? <CheckCircle2 size={18} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" /> : <XCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />}
              <div>
                <div style={{ fontWeight: 700 }}>{LABELS[result] ?? result}</div>
                {detail && <div style={{ marginTop: 4 }}>{detail}</div>}
              </div>
            </div>
          )}

          {error && (
            <div role="alert" className="ruang-alert ruang-alert-error">
              <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
              <span style={{ fontWeight: 600 }}>{error}</span>
            </div>
          )}
        </form>
      )}

      <section className="ruang-card" style={{ marginTop: 20 }}>
        <h2 style={{ margin: "0 0 12px", fontSize: 15, fontWeight: 700 }}>Arti Kode Hasil Validasi</h2>
        <div className="grid sm:grid-cols-2 gap-3">
          {LEGEND.map((item) => (
            <div key={item.code} style={{ display: "grid", gap: 4, padding: 10, borderRadius: 8, background: "#faf9f4", border: "1px solid #d8d8ce" }}>
              <div><span className={`ruang-badge ${item.tone}`}>{item.code}</span></div>
              <span style={{ fontSize: 12, color: "#525c54" }}>{item.text}</span>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
