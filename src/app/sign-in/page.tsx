"use client";
import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState(""); const [password, setPassword] = useState("");
  const [error, setError] = useState(""); const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault(); setBusy(true); setError("");
    try {
      const res = await fetch("/api/auth/sign-in", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ email, password }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Masuk gagal");
      const me = await fetch("/api/auth/me").then((r) => r.json()).catch(() => ({}));
      if (me.user?.isPlatformAdmin) router.push("/admin");
      else if ((me.memberships ?? []).length) router.push("/organizer");
      else router.push("/tickets");
    } catch (err) { setError(err instanceof Error ? err.message : "Masuk gagal"); } finally { setBusy(false); }
  }

  return (
    <div className="mx-auto max-w-md px-4 py-12">
      <form onSubmit={submit} className="bg-white border rounded-3xl p-7 space-y-4">
        <h1 className="text-2xl font-extrabold">Masuk ke Ruang</h1>
        <p className="text-sm text-slate-500">Gunakan akun yang sudah terdaftar untuk checkout, dompet tiket, atau dashboard organizer.</p>
        <label className="block text-sm font-semibold">Email<input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="nama@email.com" /></label>
        <label className="block text-sm font-semibold">Kata sandi<input required type="password" autoComplete="current-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
        {error && <p role="alert" className="bg-red-50 text-red-700 rounded-xl p-3 text-sm">{error}</p>}
        <button disabled={busy} className="w-full bg-indigo-600 disabled:opacity-50 text-white py-3 rounded-full font-bold">{busy ? "Memeriksa..." : "Masuk"}</button>
        <p className="text-sm text-slate-500 text-center">Belum punya akun? <Link href="/sign-up" className="text-indigo-600 font-semibold">Daftar</Link></p>
      </form>
      <p className="text-xs text-slate-400 mt-5 text-center leading-relaxed">Akun demo lokal (mode pengembangan): admin@ruang.local / Admin#2026 · owner@ruang.local / Owner#2026 · staff@ruang.local / Staff#2026 · customer@ruang.local / Customer#2026</p>
    </div>
  );
}
