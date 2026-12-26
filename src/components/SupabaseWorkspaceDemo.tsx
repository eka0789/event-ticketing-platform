"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import { AlertCircle, CheckCircle2, RefreshCw } from "lucide-react";
import { supabaseSignInSchema, supabaseSignUpSchema } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/client";
import { invokeEventSummary, type EventSummaryResponse } from "@/lib/supabase/functions";
import {
  subscribeToCatalogChanges,
  type CatalogRealtimeEvent,
  type RealtimeConnectionStatus,
} from "@/lib/supabase/realtime";
import {
  deleteEventMedia,
  EVENT_MEDIA_BUCKET,
  listUserEventMedia,
  uploadEventMedia,
  validateEventMediaFile,
  type StoredEventMediaItem,
} from "@/lib/supabase/storage";

interface EventRow {
  id: string;
  slug: string;
  title: string;
  city: string;
  status: string;
  starts_at: string;
}

interface HealthResponse {
  connected: boolean;
  events?: EventRow[];
  counts?: {
    events: number;
    ticketTypes: number;
    products: number;
  };
  error?: string;
  checkedAt: string;
}

interface ProfileRow {
  id: string;
  email: string;
  name: string;
  is_platform_admin: boolean;
  created_at: string;
}

function formatFileSize(bytes: number | null): string {
  if (bytes === null) return "Ukuran tidak diketahui";
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

export default function SupabaseWorkspaceDemo() {
  const { supabase, initError } = useMemo(() => {
    try {
      return { supabase: createClient(), initError: null as string | null };
    } catch (err) {
      return {
        supabase: null,
        initError: err instanceof Error ? err.message : "Gagal menginisialisasi client Supabase.",
      };
    }
  }, []);

  const [healthLoading, setHealthLoading] = useState(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  const [authMode, setAuthMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaItems, setMediaItems] = useState<StoredEventMediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);

  const [realtimeStatus, setRealtimeStatus] = useState<RealtimeConnectionStatus>("CONNECTING");
  const [realtimeEvents, setRealtimeEvents] = useState<CatalogRealtimeEvent[]>([]);

  const [fnLoading, setFnLoading] = useState(false);
  const [fnResult, setFnResult] = useState<EventSummaryResponse | null>(null);
  const [fnError, setFnError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const response = await fetch("/api/supabase/health", { cache: "no-store" });
      const data = (await response.json()) as HealthResponse;
      setHealth(data);
      if (!response.ok || !data.connected) {
        setHealthError(data.error ?? "Database Supabase belum siap atau migrasi belum di-push.");
      }
    } catch (err) {
      setHealth(null);
      setHealthError(err instanceof Error ? err.message : "Gagal memeriksa koneksi database.");
    } finally {
      setHealthLoading(false);
    }
  }, []);

  const loadProfile = useCallback(
    async (userId: string) => {
      if (!supabase) return;
      const { data } = await supabase
        .from("profiles")
        .select("id, email, name, is_platform_admin, created_at")
        .eq("id", userId)
        .maybeSingle();
      setProfile((data as ProfileRow | null) ?? null);
    },
    [supabase]
  );

  const loadMedia = useCallback(
    async (userId: string) => {
      if (!supabase) return;
      setMediaLoading(true);
      setStorageError(null);
      try {
        const items = await listUserEventMedia(supabase, userId);
        setMediaItems(items);
      } catch (err) {
        setStorageError(err instanceof Error ? err.message : "Gagal memuat file media.");
      } finally {
        setMediaLoading(false);
      }
    },
    [supabase]
  );

  useEffect(() => {
    let active = true;
    void fetch("/api/supabase/health", { cache: "no-store" })
      .then(async (response) => {
        const data = (await response.json()) as HealthResponse;
        if (!active) return;
        setHealth(data);
        if (!response.ok || !data.connected) {
          setHealthError(data.error ?? "Database Supabase belum siap atau migrasi belum di-push.");
        } else {
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setHealth(null);
        setHealthError(err instanceof Error ? err.message : "Gagal memeriksa koneksi database.");
      })
      .finally(() => {
        if (!active) return;
        setHealthLoading(false);
      });
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    const authErr = new URLSearchParams(window.location.search).get("auth_error");
    if (authErr) {
      const frame = requestAnimationFrame(() => {
        setAuthError(
          authErr === "missing_code"
            ? "Tautan verifikasi tidak lengkap. Silakan coba masuk kembali."
            : "Verifikasi autentikasi gagal atau tautan sudah kedaluwarsa."
        );
      });
      return () => cancelAnimationFrame(frame);
    }
  }, []);

  useEffect(() => {
    if (!supabase) return;
    let active = true;

    void supabase.auth.getUser().then(({ data }) => {
      if (!active) return;
      setAuthUser(data.user ?? null);
      if (data.user) {
        void loadProfile(data.user.id);
        void loadMedia(data.user.id);
      }
    });

    const { data: subscription } = supabase.auth.onAuthStateChange((_event, session) => {
      if (!active) return;
      const user = session?.user ?? null;
      setAuthUser(user);
      if (user) {
        void loadProfile(user.id);
        void loadMedia(user.id);
      } else {
        setProfile(null);
        setMediaItems([]);
      }
    });

    return () => {
      active = false;
      subscription.subscription.unsubscribe();
    };
  }, [supabase, loadProfile, loadMedia]);

  useEffect(() => {
    if (!supabase) return;
    const unsubscribe = subscribeToCatalogChanges(supabase, {
      onStatusChange: (status) => {
        setRealtimeStatus(status);
      },
      onEvent: (event) => {
        setRealtimeEvents((prev) => [event, ...prev].slice(0, 15));
      },
    });
    return unsubscribe;
  }, [supabase]);

  async function handleAuthSubmit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!supabase) return;

    setAuthLoading(true);
    setAuthError(null);
    setAuthMessage(null);

    try {
      if (authMode === "sign_in") {
        const parsed = supabaseSignInSchema.safeParse({ email: authEmail, password: authPassword });
        if (!parsed.success) {
          setAuthError(parsed.error.issues[0]?.message ?? "Input tidak valid.");
          return;
        }
        const { error } = await supabase.auth.signInWithPassword(parsed.data);
        if (error) {
          setAuthError(error.message);
          return;
        }
        setAuthPassword("");
        setAuthMessage("Berhasil masuk dengan Supabase Auth.");
      } else {
        const parsed = supabaseSignUpSchema.safeParse({
          name: authName || undefined,
          email: authEmail,
          password: authPassword,
        });
        if (!parsed.success) {
          setAuthError(parsed.error.issues[0]?.message ?? "Input tidak valid.");
          return;
        }
        const { data, error } = await supabase.auth.signUp({
          email: parsed.data.email,
          password: parsed.data.password,
          options: {
            emailRedirectTo: `${window.location.origin}/auth/callback?next=/supabase-demo`,
            data: parsed.data.name ? { name: parsed.data.name } : undefined,
          },
        });
        if (error) {
          setAuthError(error.message);
          return;
        }
        setAuthPassword("");
        if (data.session) {
          setAuthMessage("Akun berhasil dibuat dan sesi aktif. Profil dibuat otomatis oleh trigger database.");
        } else {
          setAuthMessage("Pendaftaran berhasil. Periksa email Anda untuk konfirmasi sebelum masuk.");
        }
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Gagal menghubungi layanan Supabase Auth.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleSignOut() {
    if (!supabase) return;
    setAuthLoading(true);
    setAuthError(null);
    setAuthMessage(null);
    try {
      const { error } = await supabase.auth.signOut();
      if (error) {
        setAuthError(error.message);
        return;
      }
      setAuthMessage("Anda sudah keluar dari Supabase Auth.");
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : "Gagal keluar dari Supabase Auth.");
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleUploadChange(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    if (!file || !supabase || !authUser) return;

    setStorageError(null);
    setStorageMessage(null);

    const validationError = validateEventMediaFile(file);
    if (validationError) {
      setStorageError(validationError);
      event.target.value = "";
      return;
    }

    setUploading(true);
    try {
      await uploadEventMedia(supabase, authUser.id, file);
      setStorageMessage(`Berhasil mengunggah "${file.name}".`);
      await loadMedia(authUser.id);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : "Gagal mengunggah gambar.");
    } finally {
      setUploading(false);
      event.target.value = "";
    }
  }

  async function handleDeleteMedia(item: StoredEventMediaItem) {
    if (!supabase || !authUser) return;
    setStorageError(null);
    setStorageMessage(null);
    try {
      await deleteEventMedia(supabase, item.path);
      setStorageMessage(`File "${item.name}" dihapus.`);
      await loadMedia(authUser.id);
    } catch (err) {
      setStorageError(err instanceof Error ? err.message : "Gagal menghapus file.");
    }
  }

  async function handleInvokeFunction() {
    if (!supabase) return;
    setFnLoading(true);
    setFnError(null);
    try {
      const result = await invokeEventSummary(supabase);
      setFnResult(result);
    } catch (err) {
      setFnResult(null);
      setFnError(err instanceof Error ? err.message : "Gagal memanggil Edge Function event-summary.");
    } finally {
      setFnLoading(false);
    }
  }

  const realtimeBadgeClass =
    realtimeStatus === "SUBSCRIBED"
      ? "ruang-badge ruang-badge-accent"
      : realtimeStatus === "CONNECTING"
        ? "ruang-badge ruang-badge-neutral"
        : "ruang-badge ruang-badge-danger";

  const realtimeLabel =
    realtimeStatus === "SUBSCRIBED"
      ? "Terhubung (Live)"
      : realtimeStatus === "CONNECTING"
        ? "Menghubungkan..."
        : realtimeStatus;

  if (initError) {
    return (
      <div role="alert" className="ruang-alert ruang-alert-error">
        <AlertCircle size={18} style={{ flexShrink: 0, marginTop: 1 }} aria-hidden="true" />
        <div>
          <strong>Konfigurasi Supabase belum lengkap</strong>
          <div style={{ marginTop: 4 }}>{initError}</div>
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {/* 1. Database */}
      <section aria-labelledby="sb-db-heading" className="ruang-card ruang-reveal">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 14 }}>
          <div>
            <h2 id="sb-db-heading" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>1. Database (Postgres + RLS)</h2>
            <p className="ruang-hint" style={{ margin: "4px 0 0" }}>
              Pemeriksaan read-only lewat <span className="ruang-code">/api/supabase/health</span> menggunakan{" "}
              <span className="ruang-code">createClient()</span> server.
            </p>
          </div>
          <button type="button" onClick={() => void loadHealth()} disabled={healthLoading} className="ruang-btn ruang-btn-outline ruang-btn-sm">
            <RefreshCw size={14} aria-hidden="true" />
            {healthLoading ? "Memeriksa..." : "Cek Ulang"}
          </button>
        </div>

        {healthLoading ? (
          <div className="ruang-skeleton" style={{ height: 42 }} role="status" aria-label="Memuat status database Supabase" />
        ) : healthError ? (
          <div role="alert" className="ruang-alert ruang-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span><strong>Belum terhubung ke tabel katalog:</strong> {healthError}</span>
          </div>
        ) : health?.connected ? (
          <div style={{ display: "grid", gap: 12 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, fontSize: 13 }}>
              <span className="ruang-badge ruang-badge-accent">
                <CheckCircle2 size={13} aria-hidden="true" /> Terhubung
              </span>
              <span className="tabular-nums" style={{ color: "#3c463e" }}>
                Event: <strong>{health.counts?.events ?? 0}</strong> · Tipe tiket:{" "}
                <strong>{health.counts?.ticketTypes ?? 0}</strong> · Produk:{" "}
                <strong>{health.counts?.products ?? 0}</strong>
              </span>
            </div>

            {health.events && health.events.length > 0 ? (
              <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 13 }}>
                {health.events.map((ev) => (
                  <li key={ev.id}>
                    <strong>{ev.title}</strong> · {ev.city} ({ev.status})
                  </li>
                ))}
              </ul>
            ) : (
              <p className="ruang-hint" style={{ margin: 0 }}>
                Tabel sudah siap di Supabase, tetapi belum ada baris di <span className="ruang-code">public.events</span>.
              </p>
            )}
          </div>
        ) : null}
      </section>

      {/* 2. Auth */}
      <section aria-labelledby="sb-auth-heading" className="ruang-card ruang-reveal">
        <h2 id="sb-auth-heading" style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>2. Supabase Auth</h2>
        <p className="ruang-hint" style={{ margin: "0 0 14px" }}>
          Autentikasi cookie SSR (<span className="ruang-code">/auth/callback</span>) terpisah dari sesi lokal{" "}
          <span className="ruang-code">ruang_session</span>. Trigger database otomatis membuat baris{" "}
          <span className="ruang-code">public.profiles</span> saat pendaftaran.
        </p>

        {authError && (
          <div role="alert" className="ruang-alert ruang-alert-error" style={{ marginBottom: 12 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{authError}</span>
          </div>
        )}

        {authMessage && (
          <div role="status" className="ruang-alert ruang-alert-success" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{authMessage}</span>
          </div>
        )}

        {authUser ? (
          <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
            <div>
              Masuk sebagai <strong>{authUser.email}</strong> (ID: <span className="ruang-code">{authUser.id}</span>)
            </div>
            <div style={{ color: "#525c54" }}>
              Profil <span className="ruang-code">public.profiles</span>:{" "}
              {profile ? (
                <><strong>{profile.name}</strong> ({profile.email})</>
              ) : (
                "Belum ditemukan. Pastikan migrasi sudah diterapkan."
              )}
            </div>
            <div>
              <button type="button" onClick={() => void handleSignOut()} disabled={authLoading} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                {authLoading ? "Memproses..." : "Keluar"}
              </button>
            </div>
          </div>
        ) : (
          <form onSubmit={(e) => void handleAuthSubmit(e)} style={{ display: "grid", gap: 12, maxWidth: 420 }}>
            <div style={{ display: "flex", gap: 8 }}>
              <button
                type="button"
                onClick={() => setAuthMode("sign_in")}
                className={`ruang-btn ruang-btn-sm ${authMode === "sign_in" ? "ruang-btn-primary" : "ruang-btn-outline"}`}
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("sign_up")}
                className={`ruang-btn ruang-btn-sm ${authMode === "sign_up" ? "ruang-btn-primary" : "ruang-btn-outline"}`}
              >
                Daftar Baru
              </button>
            </div>

            {authMode === "sign_up" && (
              <label className="ruang-label">
                Nama lengkap (opsional)
                <input type="text" value={authName} onChange={(e) => setAuthName(e.target.value)} placeholder="Contoh: Budi Santoso" autoComplete="name" className="ruang-input" />
              </label>
            )}

            <label className="ruang-label">
              Email
              <input type="email" required value={authEmail} onChange={(e) => setAuthEmail(e.target.value)} placeholder="nama@contoh.com" autoComplete="email" className="ruang-input" />
            </label>

            <label className="ruang-label">
              Password (min. 8 karakter)
              <input
                type="password"
                required
                minLength={8}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete={authMode === "sign_in" ? "current-password" : "new-password"}
                className="ruang-input"
              />
            </label>

            <div>
              <button type="submit" disabled={authLoading} className="ruang-btn ruang-btn-primary">
                {authLoading ? "Memproses..." : authMode === "sign_in" ? "Masuk dengan Supabase Auth" : "Buat Akun Supabase"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 3. Storage */}
      <section aria-labelledby="sb-storage-heading" className="ruang-card ruang-reveal">
        <h2 id="sb-storage-heading" style={{ margin: "0 0 4px", fontSize: 18, fontWeight: 700 }}>
          3. Supabase Storage (<span className="ruang-code">{EVENT_MEDIA_BUCKET}</span>)
        </h2>
        <p className="ruang-hint" style={{ margin: "0 0 14px" }}>
          Bucket publik dengan batas 5 MB (JPEG, PNG, WebP). Policy RLS membatasi tulis, ubah, dan hapus hanya pada folder{" "}
          <span className="ruang-code">{"<user_id>/"}</span> milik sendiri.
        </p>

        {storageError && (
          <div role="alert" className="ruang-alert ruang-alert-error" style={{ marginBottom: 12 }}>
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{storageError}</span>
          </div>
        )}

        {storageMessage && (
          <div role="status" className="ruang-alert ruang-alert-success" style={{ marginBottom: 12 }}>
            <CheckCircle2 size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{storageMessage}</span>
          </div>
        )}

        {!authUser ? (
          <p className="ruang-hint" style={{ margin: 0 }}>
            Masuk terlebih dahulu pada bagian <strong>Supabase Auth</strong> di atas untuk mengunggah dan mengelola file media Anda.
          </p>
        ) : (
          <div style={{ display: "grid", gap: 14 }}>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center" }}>
              <input
                ref={fileInputRef}
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => void handleUploadChange(e)}
                disabled={uploading}
                aria-label="Pilih file gambar event"
                style={{ fontSize: 13 }}
              />
              <button type="button" onClick={() => void loadMedia(authUser.id)} disabled={mediaLoading} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                {mediaLoading ? "Memuat..." : "Muat Ulang Daftar"}
              </button>
              {uploading && <span className="ruang-hint">Mengunggah...</span>}
            </div>

            {mediaItems.length === 0 ? (
              <p className="ruang-hint" style={{ margin: 0 }}>Belum ada file di folder Anda.</p>
            ) : (
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))", gap: 12 }}>
                {mediaItems.map((item) => (
                  <article key={item.path} style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: 10, display: "grid", gap: 8, background: "#faf9f4" }}>
                    <Image
                      src={item.publicUrl}
                      alt={item.name}
                      width={240}
                      height={140}
                      unoptimized
                      style={{ width: "100%", height: 110, objectFit: "cover", borderRadius: 6, background: "#eae9e1" }}
                    />
                    <div style={{ fontSize: 12, fontWeight: 600, overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }} title={item.name}>
                      {item.name}
                    </div>
                    <div className="ruang-hint tabular-nums">{formatFileSize(item.size)}</div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <a href={item.publicUrl} target="_blank" rel="noreferrer" className="ruang-btn ruang-btn-outline ruang-btn-sm">Buka</a>
                      <button type="button" onClick={() => void handleDeleteMedia(item)} className="ruang-btn ruang-btn-danger ruang-btn-sm">Hapus</button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Realtime */}
      <section aria-labelledby="sb-realtime-heading" className="ruang-card ruang-reveal">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div>
            <h2 id="sb-realtime-heading" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>4. Supabase Realtime</h2>
            <p className="ruang-hint" style={{ margin: "4px 0 0" }}>
              Mendengarkan perubahan live pada tabel katalog <span className="ruang-code">events</span>,{" "}
              <span className="ruang-code">ticket_types</span>, dan <span className="ruang-code">products</span>.
            </p>
          </div>
          <span className={realtimeBadgeClass}>{realtimeLabel}</span>
        </div>

        {realtimeEvents.length === 0 ? (
          <p className="ruang-hint" style={{ margin: 0 }}>
            Belum ada perubahan diterima. Saat ada insert, update, atau delete di tabel katalog, log event akan tampil di sini.
          </p>
        ) : (
          <ul style={{ margin: 0, paddingLeft: 18, display: "grid", gap: 6, fontSize: 13 }}>
            {realtimeEvents.map((item, index) => (
              <li key={`${item.timestamp}-${index}`}>
                <strong>{item.eventType}</strong> pada <span className="ruang-code">public.{item.table}</span> · {item.summary}{" "}
                <span className="tabular-nums" style={{ color: "#525c54" }}>
                  ({new Date(item.timestamp).toLocaleTimeString("id-ID")})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5. Edge Functions */}
      <section aria-labelledby="sb-fn-heading" className="ruang-card ruang-reveal">
        <div style={{ display: "flex", flexWrap: "wrap", gap: 12, alignItems: "center", justifyContent: "space-between", marginBottom: 12 }}>
          <div>
            <h2 id="sb-fn-heading" style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>
              5. Supabase Edge Functions (<span className="ruang-code">event-summary</span>)
            </h2>
            <p className="ruang-hint" style={{ margin: "4px 0 0" }}>
              Memanggil fungsi serverless Deno 2 untuk menghitung ringkasan katalog publik yang dipublikasikan.
            </p>
          </div>
          <button type="button" onClick={() => void handleInvokeFunction()} disabled={fnLoading} className="ruang-btn ruang-btn-primary">
            {fnLoading ? "Memanggil..." : "Panggil event-summary"}
          </button>
        </div>

        {fnError ? (
          <div role="alert" className="ruang-alert ruang-alert-error">
            <AlertCircle size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>{fnError}</span>
          </div>
        ) : fnResult ? (
          <pre
            style={{
              margin: 0,
              padding: 16,
              borderRadius: 8,
              background: "#1d2925",
              color: "#f7f6f0",
              fontSize: 12,
              overflowX: "auto",
            }}
          >
            {JSON.stringify(fnResult, null, 2)}
          </pre>
        ) : (
          <p className="ruang-hint" style={{ margin: 0 }}>
            Klik tombol di atas untuk menguji Edge Function <span className="ruang-code">event-summary</span> secara langsung.
          </p>
        )}
      </section>
    </div>
  );
}
