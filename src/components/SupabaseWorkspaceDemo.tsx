"use client";

import Image from "next/image";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { User } from "@supabase/supabase-js";
import {
  supabaseSignInSchema,
  supabaseSignUpSchema,
} from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/client";
import {
  invokeEventSummary,
  type EventSummaryResponse,
} from "@/lib/supabase/functions";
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

const cardStyle = {
  background: "#ffffff",
  border: "1px solid #deded5",
  borderRadius: 10,
  padding: 20,
} as const;

const buttonPrimaryStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 40,
  padding: "0 16px",
  borderRadius: 6,
  border: "1px solid #1d2925",
  background: "#1d2925",
  color: "#f7f6f0",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
} as const;

const buttonSecondaryStyle = {
  display: "inline-flex",
  alignItems: "center",
  justifyContent: "center",
  minHeight: 40,
  padding: "0 14px",
  borderRadius: 6,
  border: "1px solid #b7beae",
  background: "#f7f6f0",
  color: "#1d2925",
  fontSize: 13,
  fontWeight: 600,
  cursor: "pointer",
} as const;

const inputStyle = {
  width: "100%",
  minHeight: 40,
  padding: "0 12px",
  borderRadius: 6,
  border: "1px solid #bfc4b9",
  background: "#ffffff",
  color: "#1d2925",
  fontSize: 13,
} as const;

const focusRingClass =
  "focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#1d2925] disabled:cursor-not-allowed disabled:opacity-60";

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
        initError:
          err instanceof Error
            ? err.message
            : "Gagal menginisialisasi client Supabase.",
      };
    }
  }, []);

  // 1. Database health state
  const [healthLoading, setHealthLoading] = useState(true);
  const [health, setHealth] = useState<HealthResponse | null>(null);
  const [healthError, setHealthError] = useState<string | null>(null);

  // 2. Auth state
  const [authMode, setAuthMode] = useState<"sign_in" | "sign_up">("sign_in");
  const [authName, setAuthName] = useState("");
  const [authEmail, setAuthEmail] = useState("");
  const [authPassword, setAuthPassword] = useState("");
  const [authUser, setAuthUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<ProfileRow | null>(null);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [authMessage, setAuthMessage] = useState<string | null>(null);

  // 3. Storage state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [mediaItems, setMediaItems] = useState<StoredEventMediaItem[]>([]);
  const [mediaLoading, setMediaLoading] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [storageError, setStorageError] = useState<string | null>(null);
  const [storageMessage, setStorageMessage] = useState<string | null>(null);

  // 4. Realtime state
  const [realtimeStatus, setRealtimeStatus] =
    useState<RealtimeConnectionStatus>("CONNECTING");
  const [realtimeEvents, setRealtimeEvents] = useState<CatalogRealtimeEvent[]>(
    []
  );

  // 5. Edge Function state
  const [fnLoading, setFnLoading] = useState(false);
  const [fnResult, setFnResult] = useState<EventSummaryResponse | null>(null);
  const [fnError, setFnError] = useState<string | null>(null);

  const loadHealth = useCallback(async () => {
    setHealthLoading(true);
    setHealthError(null);
    try {
      const response = await fetch("/api/supabase/health", {
        cache: "no-store",
      });
      const data = (await response.json()) as HealthResponse;
      setHealth(data);
      if (!response.ok || !data.connected) {
        setHealthError(
          data.error ?? "Database Supabase belum siap atau migrasi belum di-push."
        );
      }
    } catch (err) {
      setHealth(null);
      setHealthError(
        err instanceof Error ? err.message : "Gagal memeriksa koneksi database."
      );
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
        setStorageError(
          err instanceof Error ? err.message : "Gagal memuat file media."
        );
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
          setHealthError(
            data.error ?? "Database Supabase belum siap atau migrasi belum di-push."
          );
        } else {
          setHealthError(null);
        }
      })
      .catch((err: unknown) => {
        if (!active) return;
        setHealth(null);
        setHealthError(
          err instanceof Error ? err.message : "Gagal memeriksa koneksi database."
        );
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

    const { data: subscription } = supabase.auth.onAuthStateChange(
      (_event, session) => {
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
      }
    );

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
        const parsed = supabaseSignInSchema.safeParse({
          email: authEmail,
          password: authPassword,
        });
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
          setAuthMessage(
            "Akun berhasil dibuat dan sesi aktif. Profil dibuat otomatis oleh trigger database."
          );
        } else {
          setAuthMessage(
            "Pendaftaran berhasil. Periksa email Anda untuk konfirmasi sebelum masuk."
          );
        }
      }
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
    } finally {
      setAuthLoading(false);
    }
  }

  async function handleUploadChange(
    event: React.ChangeEvent<HTMLInputElement>
  ) {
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
      setStorageError(
        err instanceof Error ? err.message : "Gagal mengunggah gambar."
      );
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
      setStorageError(
        err instanceof Error ? err.message : "Gagal menghapus file."
      );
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
      setFnError(
        err instanceof Error
          ? err.message
          : "Gagal memanggil Edge Function event-summary."
      );
    } finally {
      setFnLoading(false);
    }
  }

  const realtimeBadgeColors =
    realtimeStatus === "SUBSCRIBED"
      ? { bg: "#d8f36a", fg: "#1d2925", label: "Terhubung (Live)" }
      : realtimeStatus === "CONNECTING"
        ? { bg: "#ecece3", fg: "#1d2925", label: "Menghubungkan..." }
        : { bg: "#fde8e4", fg: "#8f2d1b", label: realtimeStatus };

  if (initError) {
    return (
      <div style={{ ...cardStyle, borderColor: "#c94a34", background: "#fff5f3" }}>
        <h2 style={{ margin: "0 0 8px", fontSize: 18, color: "#7a2315" }}>
          Konfigurasi Supabase belum lengkap
        </h2>
        <p style={{ margin: 0, fontSize: 14, color: "#4d1b13" }}>{initError}</p>
      </div>
    );
  }

  return (
    <div style={{ display: "grid", gap: 20 }}>
      {/* 1. Database */}
      <section aria-labelledby="sb-db-heading" style={cardStyle}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h2 id="sb-db-heading" style={{ margin: 0, fontSize: 18 }}>
              1. Database (Postgres + RLS)
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#4f5951" }}>
              Pemeriksaan read-only lewat <code>/api/supabase/health</code>{" "}
              menggunakan <code>createClient()</code> server.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void loadHealth()}
            disabled={healthLoading}
            className={focusRingClass}
            style={buttonSecondaryStyle}
          >
            {healthLoading ? "Memeriksa..." : "Cek Ulang Koneksi"}
          </button>
        </div>

        {healthLoading ? (
          <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
            Memuat status database Supabase...
          </p>
        ) : healthError ? (
          <div
            role="alert"
            style={{
              padding: 12,
              borderRadius: 6,
              background: "#fff5f3",
              border: "1px solid #e6b8af",
              color: "#7a2315",
              fontSize: 13,
            }}
          >
            <strong>Belum terhubung ke tabel katalog:</strong> {healthError}
          </div>
        ) : health?.connected ? (
          <div style={{ display: "grid", gap: 12 }}>
            <div
              style={{
                display: "flex",
                flexWrap: "wrap",
                gap: 10,
                fontSize: 13,
              }}
            >
              <span
                style={{
                  padding: "4px 10px",
                  borderRadius: 999,
                  background: "#d8f36a",
                  color: "#1d2925",
                  fontWeight: 700,
                }}
              >
                Terhubung
              </span>
              <span style={{ color: "#3b453d" }}>
                Event: <strong>{health.counts?.events ?? 0}</strong> · Tipe
                tiket: <strong>{health.counts?.ticketTypes ?? 0}</strong> ·
                Produk: <strong>{health.counts?.products ?? 0}</strong>
              </span>
            </div>

            {health.events && health.events.length > 0 ? (
              <ul
                style={{
                  margin: 0,
                  padding: "0 0 0 18px",
                  display: "grid",
                  gap: 6,
                  fontSize: 13,
                }}
              >
                {health.events.map((ev) => (
                  <li key={ev.id}>
                    <strong>{ev.title}</strong> — {ev.city} ({ev.status})
                  </li>
                ))}
              </ul>
            ) : (
              <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
                Tabel sudah siap di Supabase, tetapi belum ada baris di{" "}
                <code>public.events</code>.
              </p>
            )}
          </div>
        ) : null}
      </section>

      {/* 2. Auth */}
      <section aria-labelledby="sb-auth-heading" style={cardStyle}>
        <h2 id="sb-auth-heading" style={{ margin: "0 0 4px", fontSize: 18 }}>
          2. Supabase Auth
        </h2>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "#4f5951" }}>
          Autentikasi cookie SSR (<code>/auth/callback</code>) terpisah dari
          sesi lokal <code>ruang_session</code>. Trigger database otomatis
          membuat baris <code>public.profiles</code> saat pendaftaran.
        </p>

        {authError ? (
          <div
            role="alert"
            style={{
              marginBottom: 12,
              padding: 10,
              borderRadius: 6,
              background: "#fff5f3",
              border: "1px solid #e6b8af",
              color: "#7a2315",
              fontSize: 13,
            }}
          >
            {authError}
          </div>
        ) : null}

        {authMessage ? (
          <div
            role="status"
            style={{
              marginBottom: 12,
              padding: 10,
              borderRadius: 6,
              background: "#eff8cb",
              border: "1px solid #b6d148",
              color: "#1d2925",
              fontSize: 13,
            }}
          >
            {authMessage}
          </div>
        ) : null}

        {authUser ? (
          <div style={{ display: "grid", gap: 10, fontSize: 13 }}>
            <div>
              Masuk sebagai <strong>{authUser.email}</strong> (ID:{" "}
              <code>{authUser.id}</code>)
            </div>
            <div style={{ color: "#4f5951" }}>
              Profil <code>public.profiles</code>:{" "}
              {profile ? (
                <>
                  <strong>{profile.name}</strong> ({profile.email})
                </>
              ) : (
                "Belum ditemukan — pastikan migrasi sudah diterapkan."
              )}
            </div>
            <div>
              <button
                type="button"
                onClick={() => void handleSignOut()}
                disabled={authLoading}
                className={focusRingClass}
                style={buttonSecondaryStyle}
              >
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
                className={focusRingClass}
                style={
                  authMode === "sign_in" ? buttonPrimaryStyle : buttonSecondaryStyle
                }
              >
                Masuk
              </button>
              <button
                type="button"
                onClick={() => setAuthMode("sign_up")}
                className={focusRingClass}
                style={
                  authMode === "sign_up" ? buttonPrimaryStyle : buttonSecondaryStyle
                }
              >
                Daftar Baru
              </button>
            </div>

            {authMode === "sign_up" ? (
              <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
                <span>Nama lengkap (opsional)</span>
                <input
                  type="text"
                  value={authName}
                  onChange={(e) => setAuthName(e.target.value)}
                  placeholder="Contoh: Budi Santoso"
                  autoComplete="name"
                  className={focusRingClass}
                  style={inputStyle}
                />
              </label>
            ) : null}

            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>Email</span>
              <input
                type="email"
                required
                value={authEmail}
                onChange={(e) => setAuthEmail(e.target.value)}
                placeholder="nama@contoh.com"
                autoComplete="email"
                className={focusRingClass}
                style={inputStyle}
              />
            </label>

            <label style={{ display: "grid", gap: 4, fontSize: 13 }}>
              <span>Password (min. 8 karakter)</span>
              <input
                type="password"
                required
                minLength={8}
                value={authPassword}
                onChange={(e) => setAuthPassword(e.target.value)}
                placeholder="Minimal 8 karakter"
                autoComplete={
                  authMode === "sign_in" ? "current-password" : "new-password"
                }
                className={focusRingClass}
                style={inputStyle}
              />
            </label>

            <div>
              <button
                type="submit"
                disabled={authLoading}
                className={focusRingClass}
                style={buttonPrimaryStyle}
              >
                {authLoading
                  ? "Memproses..."
                  : authMode === "sign_in"
                    ? "Masuk dengan Supabase Auth"
                    : "Buat Akun Supabase"}
              </button>
            </div>
          </form>
        )}
      </section>

      {/* 3. Storage */}
      <section aria-labelledby="sb-storage-heading" style={cardStyle}>
        <h2 id="sb-storage-heading" style={{ margin: "0 0 4px", fontSize: 18 }}>
          3. Supabase Storage (<code>{EVENT_MEDIA_BUCKET}</code>)
        </h2>
        <p style={{ margin: "0 0 14px", fontSize: 13, color: "#4f5951" }}>
          Bucket publik dengan batas 5 MB (JPEG, PNG, WebP). Policy RLS hanya
          mengizinkan user mengunggah/mengubah/menghapus di dalam folder{" "}
          <code>{"<user_id>/"}</code> miliknya sendiri.
        </p>

        {storageError ? (
          <div
            role="alert"
            style={{
              marginBottom: 12,
              padding: 10,
              borderRadius: 6,
              background: "#fff5f3",
              border: "1px solid #e6b8af",
              color: "#7a2315",
              fontSize: 13,
            }}
          >
            {storageError}
          </div>
        ) : null}

        {storageMessage ? (
          <div
            role="status"
            style={{
              marginBottom: 12,
              padding: 10,
              borderRadius: 6,
              background: "#eff8cb",
              border: "1px solid #b6d148",
              color: "#1d2925",
              fontSize: 13,
            }}
          >
            {storageMessage}
          </div>
        ) : null}

        {!authUser ? (
          <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
            Masuk terlebih dahulu pada bagian <strong>Supabase Auth</strong> di
            atas untuk mengunggah dan mengelola file media Anda.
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
                className={focusRingClass}
                style={{ fontSize: 13 }}
                aria-label="Pilih file gambar event"
              />
              <button
                type="button"
                onClick={() => void loadMedia(authUser.id)}
                disabled={mediaLoading}
                className={focusRingClass}
                style={buttonSecondaryStyle}
              >
                {mediaLoading ? "Memuat..." : "Muat Ulang Daftar"}
              </button>
              {uploading ? (
                <span style={{ fontSize: 13, color: "#4f5951" }}>
                  Mengunggah...
                </span>
              ) : null}
            </div>

            {mediaItems.length === 0 ? (
              <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
                Belum ada file di folder Anda.
              </p>
            ) : (
              <div
                style={{
                  display: "grid",
                  gridTemplateColumns: "repeat(auto-fill, minmax(180px, 1fr))",
                  gap: 12,
                }}
              >
                {mediaItems.map((item) => (
                  <article
                    key={item.path}
                    style={{
                      border: "1px solid #deded5",
                      borderRadius: 8,
                      padding: 10,
                      display: "grid",
                      gap: 8,
                      background: "#faf9f4",
                    }}
                  >
                    <Image
                      src={item.publicUrl}
                      alt={item.name}
                      width={240}
                      height={140}
                      unoptimized
                      style={{
                        width: "100%",
                        height: 110,
                        objectFit: "cover",
                        borderRadius: 4,
                        background: "#eae9e1",
                      }}
                    />
                    <div
                      style={{
                        fontSize: 12,
                        fontWeight: 600,
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                      title={item.name}
                    >
                      {item.name}
                    </div>
                    <div style={{ fontSize: 11, color: "#4f5951" }}>
                      {formatFileSize(item.size)}
                    </div>
                    <div style={{ display: "flex", gap: 6 }}>
                      <a
                        href={item.publicUrl}
                        target="_blank"
                        rel="noreferrer"
                        className={focusRingClass}
                        style={{ ...buttonSecondaryStyle, minHeight: 32, padding: "0 10px", fontSize: 12 }}
                      >
                        Buka
                      </a>
                      <button
                        type="button"
                        onClick={() => void handleDeleteMedia(item)}
                        className={focusRingClass}
                        style={{
                          ...buttonSecondaryStyle,
                          minHeight: 32,
                          padding: "0 10px",
                          fontSize: 12,
                          borderColor: "#c94a34",
                          color: "#8f2d1b",
                        }}
                      >
                        Hapus
                      </button>
                    </div>
                  </article>
                ))}
              </div>
            )}
          </div>
        )}
      </section>

      {/* 4. Realtime */}
      <section aria-labelledby="sb-realtime-heading" style={cardStyle}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 10,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h2 id="sb-realtime-heading" style={{ margin: 0, fontSize: 18 }}>
              4. Supabase Realtime
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#4f5951" }}>
              Mendengarkan perubahan live pada tabel katalog{" "}
              <code>events</code>, <code>ticket_types</code>, dan{" "}
              <code>products</code>.
            </p>
          </div>
          <span
            style={{
              padding: "4px 10px",
              borderRadius: 999,
              background: realtimeBadgeColors.bg,
              color: realtimeBadgeColors.fg,
              fontSize: 12,
              fontWeight: 700,
            }}
          >
            {realtimeBadgeColors.label}
          </span>
        </div>

        {realtimeEvents.length === 0 ? (
          <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
            Belum ada perubahan diterima. Saat ada insert/update/delete di tabel
            katalog setelah migrasi aktif, log event akan muncul di sini secara
            otomatis.
          </p>
        ) : (
          <ul
            style={{
              margin: 0,
              padding: "0 0 0 18px",
              display: "grid",
              gap: 6,
              fontSize: 13,
            }}
          >
            {realtimeEvents.map((item, index) => (
              <li key={`${item.timestamp}-${index}`}>
                <strong>{item.eventType}</strong> pada{" "}
                <code>public.{item.table}</code> — {item.summary}{" "}
                <span style={{ color: "#5e685e" }}>
                  ({new Date(item.timestamp).toLocaleTimeString("id-ID")})
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>

      {/* 5. Edge Functions */}
      <section aria-labelledby="sb-fn-heading" style={cardStyle}>
        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 12,
            alignItems: "center",
            justifyContent: "space-between",
            marginBottom: 12,
          }}
        >
          <div>
            <h2 id="sb-fn-heading" style={{ margin: 0, fontSize: 18 }}>
              5. Supabase Edge Functions (<code>event-summary</code>)
            </h2>
            <p style={{ margin: "4px 0 0", fontSize: 13, color: "#4f5951" }}>
              Memanggil fungsi serverless Deno 2 untuk menghitung ringkasan
              katalog publik yang dipublikasikan.
            </p>
          </div>
          <button
            type="button"
            onClick={() => void handleInvokeFunction()}
            disabled={fnLoading}
            className={focusRingClass}
            style={buttonPrimaryStyle}
          >
            {fnLoading ? "Memanggil..." : "Panggil event-summary"}
          </button>
        </div>

        {fnError ? (
          <div
            role="alert"
            style={{
              padding: 12,
              borderRadius: 6,
              background: "#fff5f3",
              border: "1px solid #e6b8af",
              color: "#7a2315",
              fontSize: 13,
            }}
          >
            {fnError}
          </div>
        ) : fnResult ? (
          <pre
            style={{
              margin: 0,
              padding: 14,
              borderRadius: 6,
              background: "#1d2925",
              color: "#f7f6f0",
              fontSize: 12,
              overflowX: "auto",
            }}
          >
            {JSON.stringify(fnResult, null, 2)}
          </pre>
        ) : (
          <p style={{ margin: 0, fontSize: 13, color: "#4f5951" }}>
            Klik tombol di atas untuk menguji Edge Function{" "}
            <code>event-summary</code> setelah di-deploy ke Supabase.
          </p>
        )}
      </section>
    </div>
  );
}
