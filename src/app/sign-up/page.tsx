"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";

export default function SignUpPage() {
  const router = useRouter();
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [organizer, setOrganizer] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/sign-up", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name, email, password, organizer }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Pendaftaran gagal");
      window.dispatchEvent(new CustomEvent("ruang:auth-updated"));
      router.push(organizer ? "/organizer" : "/events");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Pendaftaran gagal");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ruang-page-auth">
      <form onSubmit={submit} className="ruang-card" style={{ padding: 28, display: "grid", gap: 16 }}>
        <div>
          <p className="ruang-kicker">Mulai di Ruang</p>
          <h1 className="ruang-title" style={{ fontSize: 28 }}>Buat akun Ruang</h1>
          <p className="ruang-subtitle" style={{ fontSize: 13 }}>
            Satu akun untuk menyimpan tiket QR, melakukan checkout, atau mengelola event Anda sendiri.
          </p>
        </div>

        <label className="ruang-label">
          Nama lengkap
          <input required minLength={2} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} className="ruang-input" placeholder="Nama sesuai identitas" />
        </label>

        <label className="ruang-label">
          Email
          <input required type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} className="ruang-input" placeholder="nama@email.com" />
        </label>

        <label className="ruang-label">
          Kata sandi
          <input
            required
            type="password"
            minLength={8}
            autoComplete="new-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="ruang-input"
            placeholder="Minimal 8 karakter, huruf dan angka"
          />
        </label>

        <label className="ruang-perm-card">
          <input
            type="checkbox"
            checked={organizer}
            onChange={(e) => setOrganizer(e.target.checked)}
            style={{ marginTop: 3, width: 16, height: 16, accentColor: "#1d2925", flexShrink: 0 }}
          />
          <span>
            <strong style={{ display: "block", fontSize: 13, color: "#1d2925" }}>Daftar sebagai organizer</strong>
            <span className="ruang-hint">
              Membuat organisasi baru milik Anda lengkap dengan dashboard, manajemen event, dan tim staff.
            </span>
          </span>
        </label>

        {error && (
          <div role="alert" className="ruang-alert ruang-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary" style={{ width: "100%" }}>
          {busy ? "Mendaftarkan..." : "Buat akun"}
        </button>

        <p style={{ margin: 0, fontSize: 13, color: "#525c54", textAlign: "center" }}>
          Sudah punya akun?{" "}
          <Link href="/sign-in" style={{ color: "#1d2925", fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 }}>
            Masuk
          </Link>
        </p>
      </form>
    </div>
  );
}
