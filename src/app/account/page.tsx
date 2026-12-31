"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { KeyRound, Lock, LogOut, ShieldCheck, UserCircle2 } from "lucide-react";

type Profile = { id: string; name: string; email: string; isPlatformAdmin: boolean };
type SessionItem = { id: string; createdAt: string; expiresAt: string; isCurrent: boolean };

export default function AccountPage() {
  const [user, setUser] = useState<Profile | null>(null);
  const [sessions, setSessions] = useState<SessionItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [needLogin, setNeedLogin] = useState(false);

  const [name, setName] = useState("");
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMsg, setProfileMsg] = useState("");
  const [profileErr, setProfileErr] = useState(false);

  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMsg, setPwMsg] = useState("");
  const [pwErr, setPwErr] = useState(false);

  const [sessBusy, setSessBusy] = useState(false);
  const [sessMsg, setSessMsg] = useState("");
  const [sessErr, setSessErr] = useState(false);

  const loadData = useCallback(async () => {
    const res = await fetch("/api/account/profile", { cache: "no-store" });
    if (res.status === 401) {
      setNeedLogin(true);
      setLoading(false);
      return;
    }
    const profileData = await res.json().catch(() => ({}));
    if (profileData.user) {
      setUser(profileData.user);
      setName(profileData.user.name);
    }
    const sessRes = await fetch("/api/account/sessions", { cache: "no-store" });
    if (sessRes.ok) {
      const sessData = await sessRes.json().catch(() => ({}));
      setSessions(sessData.sessions ?? []);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    const t = window.setTimeout(() => {
      void loadData().catch(() => setLoading(false));
    }, 0);
    return () => window.clearTimeout(t);
  }, [loadData]);

  async function saveProfile(e: React.FormEvent) {
    e.preventDefault();
    setProfileBusy(true);
    setProfileMsg("");
    setProfileErr(false);
    try {
      const res = await fetch("/api/account/profile", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menyimpan profil");
      setUser(data.user);
      setProfileMsg("Nama profil berhasil diperbarui.");
      window.dispatchEvent(new CustomEvent("ruang:auth-updated"));
    } catch (err) {
      setProfileErr(true);
      setProfileMsg(err instanceof Error ? err.message : "Gagal menyimpan profil");
    } finally {
      setProfileBusy(false);
    }
  }

  async function savePassword(e: React.FormEvent) {
    e.preventDefault();
    setPwMsg("");
    setPwErr(false);
    if (newPassword !== confirmPassword) {
      setPwErr(true);
      setPwMsg("Konfirmasi kata sandi baru tidak cocok.");
      return;
    }
    setPwBusy(true);
    try {
      const res = await fetch("/api/account/password", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ currentPassword, newPassword }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal mengubah kata sandi");
      setCurrentPassword("");
      setNewPassword("");
      setConfirmPassword("");
      setPwMsg(`Kata sandi diperbarui. ${data.revokedSessions ?? 0} sesi perangkat lain dicabut.`);
      void loadData();
    } catch (err) {
      setPwErr(true);
      setPwMsg(err instanceof Error ? err.message : "Gagal mengubah kata sandi");
    } finally {
      setPwBusy(false);
    }
  }

  async function revokeOthers() {
    setSessBusy(true);
    setSessMsg("");
    setSessErr(false);
    try {
      const res = await fetch("/api/account/sessions", { method: "DELETE" });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal mencabut sesi");
      setSessMsg(`${data.revoked ?? 0} sesi perangkat lain berhasil dikeluarkan.`);
      void loadData();
    } catch (err) {
      setSessErr(true);
      setSessMsg(err instanceof Error ? err.message : "Gagal mencabut sesi");
    } finally {
      setSessBusy(false);
    }
  }

  const otherSessionsCount = sessions.filter((s) => !s.isCurrent).length;

  return (
    <div className="ruang-page-narrow">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Pengaturan pribadi</p>
          <h1 className="ruang-title" style={{ display: "flex", alignItems: "center", gap: 10 }}>
            <UserCircle2 size={28} style={{ color: "#3d5412" }} aria-hidden="true" />
            Akun &amp; Keamanan
          </h1>
          <p className="ruang-subtitle">Kelola profil, kata sandi, dan sesi login aktif di seluruh perangkat Anda.</p>
        </div>
      </header>

      {loading && (
        <div className="ruang-card" style={{ display: "grid", gap: 12 }} role="status" aria-label="Memuat pengaturan akun">
          <div className="ruang-skeleton" style={{ height: 42 }} />
          <div className="ruang-skeleton" style={{ height: 42 }} />
          <div className="ruang-skeleton" style={{ height: 42 }} />
        </div>
      )}

      {needLogin && (
        <div className="ruang-empty">
          <span className="ruang-empty-icon" aria-hidden="true"><Lock size={22} /></span>
          <strong style={{ fontSize: 18 }}>Masuk untuk mengelola akun Anda</strong>
          <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: "#525c54" }}>
            Halaman ini dilindungi dan hanya dapat diakses oleh pemilik akun.
          </p>
          <Link href="/sign-in" className="ruang-btn ruang-btn-primary">Masuk</Link>
        </div>
      )}

      {!loading && !needLogin && user && (
        <div style={{ display: "grid", gap: 20 }}>
          <form onSubmit={saveProfile} className="ruang-card" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Profil</h2>
              {user.isPlatformAdmin && <span className="ruang-badge ruang-badge-accent">Super Admin</span>}
            </div>
            <label className="ruang-label">
              Email
              <input value={user.email} disabled className="ruang-input" style={{ background: "#f2f1e8", color: "#525c54" }} />
            </label>
            <label className="ruang-label">
              Nama tampilan
              <input required minLength={2} maxLength={120} value={name} onChange={(e) => setName(e.target.value)} className="ruang-input" />
            </label>
            {profileMsg && (
              <div role={profileErr ? "alert" : "status"} className={`kn-surface-enter ruang-alert ${profileErr ? "ruang-alert-error" : "ruang-alert-success"}`}>
                <span>{profileMsg}</span>
              </div>
            )}
            <div>
              <button type="submit" disabled={profileBusy} className="ruang-btn ruang-btn-primary">
                {profileBusy ? "Menyimpan..." : "Simpan Profil"}
              </button>
            </div>
          </form>

          <form onSubmit={savePassword} className="ruang-card" style={{ display: "grid", gap: 14 }}>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
              <KeyRound size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
              Ganti Kata Sandi
            </h2>
            <p className="ruang-hint" style={{ margin: 0 }}>
              Mengganti kata sandi otomatis mengeluarkan seluruh sesi aktif di perangkat lain.
            </p>
            <label className="ruang-label">
              Kata sandi saat ini
              <input required type="password" autoComplete="current-password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="ruang-input" />
            </label>
            <div className="grid sm:grid-cols-2 gap-3">
              <label className="ruang-label">
                Kata sandi baru
                <input required type="password" minLength={8} autoComplete="new-password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="ruang-input" placeholder="Min. 8 karakter, huruf & angka" />
              </label>
              <label className="ruang-label">
                Ulangi kata sandi baru
                <input required type="password" minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="ruang-input" />
              </label>
            </div>
            {pwMsg && (
              <div role={pwErr ? "alert" : "status"} className={`kn-surface-enter ruang-alert ${pwErr ? "ruang-alert-error" : "ruang-alert-success"}`}>
                <span>{pwMsg}</span>
              </div>
            )}
            <div>
              <button type="submit" disabled={pwBusy} className="ruang-btn ruang-btn-primary">
                {pwBusy ? "Memperbarui..." : "Perbarui Kata Sandi"}
              </button>
            </div>
          </form>

          <section className="ruang-card" style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
              <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, display: "flex", alignItems: "center", gap: 8 }}>
                <ShieldCheck size={18} style={{ color: "#3d5412" }} aria-hidden="true" />
                Sesi Aktif ({sessions.length})
              </h2>
              <button
                type="button"
                disabled={sessBusy || otherSessionsCount === 0}
                onClick={revokeOthers}
                className="ruang-btn ruang-btn-danger ruang-btn-sm"
              >
                <LogOut size={14} aria-hidden="true" />
                {sessBusy ? "Memproses..." : "Keluar dari perangkat lain"}
              </button>
            </div>

            {sessMsg && (
              <div role={sessErr ? "alert" : "status"} className={`kn-surface-enter ruang-alert ${sessErr ? "ruang-alert-error" : "ruang-alert-success"}`}>
                <span>{sessMsg}</span>
              </div>
            )}

            <div style={{ display: "grid", gap: 8 }}>
              {sessions.map((s) => (
                <div
                  key={s.id}
                  style={{
                    display: "flex",
                    flexWrap: "wrap",
                    justifyContent: "space-between",
                    alignItems: "center",
                    gap: 8,
                    padding: "10px 12px",
                    borderRadius: 8,
                    border: "1px solid #d8d8ce",
                    background: "#faf9f4",
                    fontSize: 12,
                  }}
                >
                  <div>
                    <span className="ruang-code" style={{ fontWeight: 700 }}>sesi-{s.id}</span>
                    <div className="tabular-nums" style={{ color: "#525c54", marginTop: 3 }}>
                      Dibuat {s.createdAt.slice(0, 16).replace("T", " ")} · Kedaluwarsa {s.expiresAt.slice(0, 16).replace("T", " ")}
                    </div>
                  </div>
                  <span className={`ruang-badge ${s.isCurrent ? "ruang-badge-success" : "ruang-badge-neutral"}`}>
                    {s.isCurrent ? "Saat ini" : "Perangkat lain"}
                  </span>
                </div>
              ))}
            </div>
          </section>
        </div>
      )}
    </div>
  );
}
