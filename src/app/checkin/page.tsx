"use client";
import { useEffect, useState } from "react";
import Link from "next/link";
import { QrCode, CheckCircle2, XCircle } from "lucide-react";

type CheckinEvent = { id: string; title: string; slug: string };
const LABELS: Record<string, string> = {
  VALID: "VALID — tiket sah, silakan masuk.",
  ALREADY_CHECKED_IN: "ALREADY_CHECKED_IN — QR ini sudah pernah dipakai. Tolak.",
  WRONG_EVENT: "WRONG_EVENT — tiket ini milik event lain. Tolak.",
  REFUNDED: "REFUNDED — tiket sudah direfund/dibatalkan. Tolak.",
  INVALID: "INVALID — kode tidak dikenal.",
};

export default function CheckinPage() {
  const [code, setCode] = useState(""); const [result, setResult] = useState(""); const [detail, setDetail] = useState("");
  const [busy, setBusy] = useState(false); const [ready, setReady] = useState(false);
  const [events, setEvents] = useState<CheckinEvent[]>([]); const [eventId, setEventId] = useState("");
  const [needLogin, setNeedLogin] = useState(false); const [error, setError] = useState("");

  useEffect(() => {
    fetch("/api/auth/me").then(async (r) => {
      if (r.status === 401) { setNeedLogin(true); return; }
      const d = await r.json();
      setEvents(d.checkinEvents ?? []);
      if ((d.checkinEvents ?? []).length) setEventId(d.checkinEvents[0].id);
    }).catch(() => {}).finally(() => setReady(true));
  }, []);

  async function validate(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setResult(""); setDetail(""); setError("");
    try {
      const res = await fetch("/api/tickets/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: code, eventId: eventId || undefined }) });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(d.error?.message ?? "Validasi gagal");
      setResult(d.result); setDetail(d.ticket ? `${d.ticket.title} · ${d.ticket.category} · ${d.ticket.holderName}` : "");
      if (d.result === "VALID") setCode("");
    } catch (err) { setError(err instanceof Error ? err.message : "Validasi gagal"); } finally { setBusy(false); }
  }
  const ok = result === "VALID";
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-extrabold flex items-center gap-2"><QrCode /> Check-in Tiket</h1>
      <p className="text-slate-500 mt-1">Untuk staff pintu masuk. Pilih event yang ditugaskan, lalu tempel / pindai kode QR tiket.</p>
      {!ready && <p className="mt-6 text-slate-500">Memuat akses...</p>}
      {ready && needLogin && <div className="bg-white border rounded-3xl p-8 text-center mt-5"><p className="font-bold">Masuk sebagai staff check-in dulu</p><Link href="/sign-in" className="inline-block mt-3 bg-indigo-600 text-white px-5 py-2.5 rounded-full font-semibold">Masuk</Link></div>}
      {ready && !needLogin && !events.length && <div className="bg-white border rounded-3xl p-8 text-center mt-5"><p className="font-bold">Akun ini belum ditugaskan sebagai staff check-in</p><p className="text-sm text-slate-500 mt-1">Minta owner organizer menambahkan Anda ke staff event dengan izin check-in.</p></div>}
      {ready && !needLogin && events.length > 0 && (
        <form onSubmit={validate} className="bg-white border rounded-3xl p-6 mt-5 space-y-3">
          <label className="block text-sm font-semibold">Event yang Anda jaga
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5 bg-white">{events.map((ev) => <option key={ev.id} value={ev.id}>{ev.title}</option>)}</select>
          </label>
          <label className="block text-sm font-semibold">Kode tiket<input required value={code} onChange={(e) => setCode(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5 font-mono" placeholder="Tempel kode QR di sini" /></label>
          <button disabled={busy} className="w-full bg-slate-900 text-white py-3 rounded-full font-bold disabled:opacity-50">{busy ? "Memvalidasi..." : "Validasi & Check-in"}</button>
          {result && <p role="status" className={`flex items-start gap-2 rounded-xl p-3 font-semibold text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{ok ? <CheckCircle2 size={18} /> : <XCircle size={18} />}<span>{LABELS[result] ?? result}{detail && <><br /><span className="font-normal">{detail}</span></>}</span></p>}
          {error && <p role="alert" className="bg-red-50 text-red-700 rounded-xl p-3 text-sm font-semibold">{error}</p>}
        </form>
      )}
      <div className="text-sm text-slate-500 mt-4 space-y-1"><p>• <b>VALID</b> — pertama kali masuk.</p><p>• <b>ALREADY_CHECKED_IN</b> — QR yang sama dipakai lagi, tolak.</p><p>• <b>WRONG_EVENT</b> — tiket untuk event lain, tolak.</p><p>• <b>REFUNDED</b> — tiket sudah direfund, tolak.</p><p>• <b>INVALID</b> — kode tidak dikenal.</p></div>
    </div>
  );
}
