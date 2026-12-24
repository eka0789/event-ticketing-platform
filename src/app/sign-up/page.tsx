"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState(""); const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [organizer, setOrganizer] = useState(false);
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/sign-up", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name, email, password, organizer }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Pendaftaran gagal");
      router.push(organizer ? "/organizer" : "/events");
    } catch (err) { setError(err instanceof Error ? err.message : "Pendaftaran gagal"); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <form onSubmit={submit} className="bg-white border rounded-3xl p-7 space-y-4">
        <h1 className="text-2xl font-extrabold">Buat akun Ruang</h1>
        <label className="block text-sm font-semibold">Nama lengkap<input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
        <label className="block text-sm font-semibold">Email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
        <label className="block text-sm font-semibold">Kata sandi<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="Minimal 8 karakter, huruf dan angka" /></label>
        <label className="flex items-start gap-2 text-sm"><input type="checkbox" checked={organizer} onChange={(e) => setOrganizer(e.target.checked)} className="mt-1" /><span><b>Daftar sebagai organizer</b><br /><span className="text-slate-500">Membuat organisasi baru yang Anda miliki, lengkap dengan dashboard, event, dan staff.</span></span></label>
        {error && <p role="alert" className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">{error}</p>}
        <button disabled={busy} className="w-full bg-slate-900 disabled:opacity-50 text-white py-3 rounded-full font-bold">{busy ? "Mendaftarkan..." : "Daftar"}</button>
        <p className="text-sm text-slate-500 text-center">Sudah punya akun? <Link href="/sign-in" className="text-indigo-600 font-semibold">Masuk</Link></p>
      </form>
    </div>
  );
}
