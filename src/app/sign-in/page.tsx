"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { AlertCircle } from "lucide-react";

const SHOW_DEMO_ACCOUNTS = process.env.NODE_ENV !== "production";

const DEMO_ACCOUNTS = [
  { role: "Admin", email: "admin@ruang.local", pass: "Admin#2026" },
  { role: "Owner", email: "owner@ruang.local", pass: "Owner#2026" },
  { role: "Staff", email: "staff@ruang.local", pass: "Staff#2026" },
  { role: "Customer", email: "customer@ruang.local", pass: "Customer#2026" },
];

export default function SignInPage() {
  const router = useRouter();
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/sign-in", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email, password }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Masuk gagal");
      window.dispatchEvent(new CustomEvent("ruang:auth-updated"));
      const me = await fetch("/api/auth/me").then((r) => r.json()).catch(() => ({}));
      if (me.user?.isPlatformAdmin) router.push("/admin");
      else if ((me.memberships ?? []).length) router.push("/organizer");
      else router.push("/tickets");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Masuk gagal");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="ruang-page-auth">
      <form onSubmit={submit} className="ruang-card" style={{ padding: 28, display: "grid", gap: 16 }}>
        <div>
          <p className="ruang-kicker">Akun Ruang</p>
          <h1 className="ruang-title" style={{ fontSize: 28 }}>Masuk ke Ruang</h1>
          <p className="ruang-subtitle" style={{ fontSize: 13 }}>
            Gunakan akun terdaftar untuk checkout, melihat dompet tiket, atau mengelola dashboard organizer.
          </p>
        </div>

        <label className="ruang-label">
          Email
          <input
            required
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            className="ruang-input"
            placeholder="nama@email.com"
          />
        </label>

        <label className="ruang-label">
          Kata sandi
          <input
            required
            type="password"
            autoComplete="current-password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="ruang-input"
          />
        </label>

        {error && (
          <div role="alert" className="ruang-alert ruang-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{error}</span>
          </div>
        )}

        <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary" style={{ width: "100%" }}>
          {busy ? "Memeriksa..." : "Masuk"}
        </button>

        <p style={{ margin: 0, fontSize: 13, color: "#525c54", textAlign: "center" }}>
          Belum punya akun?{" "}
          <Link href="/sign-up" style={{ color: "#1d2925", fontWeight: 700, textDecoration: "underline", textUnderlineOffset: 3 }}>
            Daftar akun baru
          </Link>
        </p>
      </form>

      {SHOW_DEMO_ACCOUNTS && (
      <div className="ruang-card" style={{ marginTop: 16, padding: 16, background: "#f2f1e8" }}>
        <p style={{ margin: "0 0 10px", fontSize: 12, fontWeight: 700, color: "#1d2925" }}>
          Akun demo lokal (khusus pengembangan)
        </p>
        <div style={{ display: "grid", gap: 8 }}>
          {DEMO_ACCOUNTS.map((acc) => (
            <div key={acc.role} style={{ display: "grid", gridTemplateColumns: "72px minmax(0, 1fr)", alignItems: "center", gap: 8, fontSize: 12, color: "#3c463e" }}>
              <strong>{acc.role}</strong>
              <span className="ruang-code" style={{ overflowWrap: "anywhere" }}>{acc.email} / {acc.pass}</span>
            </div>
          ))}
        </div>
      </div>
      )}
    </div>
  );
}
