"use client";
import { useState } from "react";
import { QrCode, CheckCircle2, XCircle } from "lucide-react";

export default function CheckinPage() {
  const [code, setCode] = useState(""); const [result, setResult] = useState<string>(""); const [busy, setBusy] = useState(false);
  async function validate(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setResult("");
    const res = await fetch("/api/tickets/validate", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ token: code }) });
    const d = await res.json().catch(() => ({}));
    setResult(res.ok ? `Hasil: ${d.result} — ${d.ticket?.title ?? ""}` : (d.error ?? "Gagal"));
    setBusy(false);
  }
  const ok = result.startsWith("Hasil: VALID");
  return (
    <div className="mx-auto max-w-xl px-4 py-10">
      <h1 className="text-3xl font-extrabold flex items-center gap-2"><QrCode/> Check-in Tiket</h1>
      <p className="text-slate-500 mt-1">Untuk staff pintu masuk: tempel / pindai kode QR tiket. Di produksi, kamera memindai QR langsung ke kolom ini.</p>
      <form onSubmit={validate} className="bg-white border rounded-3xl p-6 mt-5 space-y-3">
        <label className="block text-sm font-semibold">Kode tiket<input required value={code} onChange={e => setCode(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5 font-mono" placeholder="Tempel kode QR di sini" /></label>
        <button disabled={busy} className="w-full bg-slate-900 text-white py-3 rounded-full font-bold disabled:opacity-50">{busy ? "Memvalidasi..." : "Validasi & Check-in"}</button>
        {result && <p className={`flex items-center gap-2 rounded-xl p-3 font-semibold text-sm ${ok ? "bg-emerald-50 text-emerald-800" : "bg-red-50 text-red-700"}`}>{ok ? <CheckCircle2 size={18}/> : <XCircle size={18}/>}{result}</p>}
      </form>
      <div className="text-sm text-slate-500 mt-4 space-y-1"><p>• <b>VALID</b> pertama kali masuk.</p><p>• <b>ALREADY_CHECKED_IN</b> QR yang sama dipakai lagi — tolak.</p><p>• <b>INVALID</b> kode tidak dikenal.</p></div>
    </div>
  );
}
