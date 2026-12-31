"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { Pencil, Plus, Trash2, Upload } from "lucide-react";
import { PERMISSIONS } from "@/lib/permissions";
import { idr } from "@/lib/core";
import { isSupabaseConfigured } from "@/lib/supabase/config";
import { createClient as createSupabaseBrowserClient } from "@/lib/supabase/client";
import { uploadEventMedia, validateEventMediaFile } from "@/lib/supabase/storage";

type TicketTierDraft = { name: string; price: string; quota: string; desc: string };

async function tryUploadPosterFile(file: File): Promise<{ url?: string; error?: string }> {
  const validationError = validateEventMediaFile(file);
  if (validationError) return { error: validationError };
  if (!isSupabaseConfigured()) {
    return { error: "Supabase Storage belum dikonfigurasi. Tempel URL HTTPS poster secara manual." };
  }
  try {
    const supabase = createSupabaseBrowserClient();
    const { data: userData } = await supabase.auth.getUser();
    if (!userData.user) {
      return { error: "Untuk mengunggah file ke Supabase Storage, masuk dulu lewat halaman /supabase-demo (Auth Supabase), atau tempel URL HTTPS poster." };
    }
    const uploaded = await uploadEventMedia(supabase, userData.user.id, file);
    return { url: uploaded.publicUrl };
  } catch (err) {
    return { error: err instanceof Error ? err.message : "Gagal mengunggah poster" };
  }
}

export function OrganizerEventEditor({
  event,
}: {
  event: {
    id: string;
    title: string;
    category: string;
    city: string;
    venue: string;
    date: string;
    desc: string;
    coverUrl?: string;
    status: "draft" | "published" | "cancelled";
  };
}) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState(event.title);
  const [category, setCategory] = useState(event.category);
  const [city, setCity] = useState(event.city);
  const [venue, setVenue] = useState(event.venue);
  const [date, setDate] = useState(event.date);
  const [description, setDescription] = useState(event.desc);
  const [coverUrl, setCoverUrl] = useState(event.coverUrl ?? "");
  const [tierName, setTierName] = useState("");
  const [tierPrice, setTierPrice] = useState("150000");
  const [tierQuota, setTierQuota] = useState("50");
  const [tierDesc, setTierDesc] = useState("");
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function saveDetails(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch(`/api/organizer/events/${encodeURIComponent(event.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          title,
          category,
          city,
          venue,
          date,
          description,
          coverUrl,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menyimpan perubahan event");
      setMsg("Detail event berhasil disimpan.");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal menyimpan");
    } finally {
      setBusy(false);
    }
  }

  async function addTier(e: React.FormEvent) {
    e.preventDefault();
    if (!tierName.trim()) return;
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch(`/api/organizer/events/${encodeURIComponent(event.id)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          addTicketType: {
            name: tierName.trim(),
            price: Number(tierPrice),
            quota: Number(tierQuota),
            desc: tierDesc.trim() || undefined,
          },
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menambah tipe tiket");
      setTierName("");
      setTierDesc("");
      setMsg("Tipe tiket baru ditambahkan.");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal menambah tiket");
    } finally {
      setBusy(false);
    }
  }

  async function handleFileChange(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploading(true);
    setMsg("");
    setErr(false);
    const out = await tryUploadPosterFile(file);
    setUploading(false);
    if (out.error) {
      setErr(true);
      setMsg(out.error);
    } else if (out.url) {
      setCoverUrl(out.url);
      setMsg("Poster berhasil diunggah ke Supabase Storage. Klik Simpan Event untuk menerapkan.");
    }
    e.target.value = "";
  }

  return (
    <div style={{ marginTop: 10 }}>
      <button type="button" onClick={() => setOpen((o) => !o)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
        <Pencil size={13} aria-hidden="true" />
        {open ? "Tutup Editor" : "Edit & Tambah Tiket"}
      </button>

      {open && (
        <div className="kn-surface-enter" style={{ marginTop: 12, padding: 14, borderRadius: 10, border: "1px solid #d8d8ce", background: "#ffffff", display: "grid", gap: 14 }}>
          <form onSubmit={saveDetails} style={{ display: "grid", gap: 10 }}>
            <div className="grid sm:grid-cols-2 gap-2.5">
              <label className="ruang-label" style={{ fontSize: 12 }}>
                Judul
                <input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
              <label className="ruang-label" style={{ fontSize: 12 }}>
                Kategori
                <input value={category} onChange={(e) => setCategory(e.target.value)} className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
              <label className="ruang-label" style={{ fontSize: 12 }}>
                Kota
                <input required value={city} onChange={(e) => setCity(e.target.value)} className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
              <label className="ruang-label" style={{ fontSize: 12 }}>
                Venue
                <input required value={venue} onChange={(e) => setVenue(e.target.value)} className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
              <label className="ruang-label" style={{ fontSize: 12 }}>
                Tanggal
                <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
              <label className="ruang-label" style={{ fontSize: 12 }}>
                URL Poster (HTTPS)
                <input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} placeholder="https://..." className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              </label>
            </div>
            <label className="ruang-label" style={{ fontSize: 12 }}>
              Deskripsi
              <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="ruang-textarea" style={{ minHeight: 64, fontSize: 13 }} />
            </label>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8, alignItems: "center" }}>
              <button type="submit" disabled={busy || uploading} className="ruang-btn ruang-btn-primary ruang-btn-sm">
                {busy ? "Menyimpan..." : "Simpan Event"}
              </button>
              <label className="ruang-btn ruang-btn-outline ruang-btn-sm" style={{ cursor: uploading ? "wait" : "pointer" }}>
                <Upload size={13} aria-hidden="true" />
                {uploading ? "Mengunggah..." : "Upload Poster"}
                <input type="file" accept="image/jpeg,image/png,image/webp" onChange={handleFileChange} className="sr-only" disabled={uploading} />
              </label>
            </div>
          </form>

          <form onSubmit={addTier} style={{ display: "grid", gap: 8, paddingTop: 12, borderTop: "1px dashed #d8d8ce" }}>
            <strong style={{ fontSize: 12, color: "#1d2925" }}>Tambah Tipe Tiket Baru</strong>
            <div className="grid sm:grid-cols-3 gap-2">
              <input required value={tierName} onChange={(e) => setTierName(e.target.value)} placeholder="Nama (mis. VIP)" className="ruang-input" style={{ minHeight: 38, fontSize: 13 }} />
              <input required type="number" min={0} step={1} value={tierPrice} onChange={(e) => setTierPrice(e.target.value)} placeholder="Harga" className="ruang-input tabular-nums" style={{ minHeight: 38, fontSize: 13 }} />
              <input required type="number" min={1} step={1} value={tierQuota} onChange={(e) => setTierQuota(e.target.value)} placeholder="Kuota" className="ruang-input tabular-nums" style={{ minHeight: 38, fontSize: 13 }} />
            </div>
            <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
              <input value={tierDesc} onChange={(e) => setTierDesc(e.target.value)} placeholder="Keterangan (opsional)" className="ruang-input" style={{ minHeight: 38, fontSize: 13, flex: "1 1 180px" }} />
              <button type="submit" disabled={busy} className="ruang-btn ruang-btn-success ruang-btn-sm">
                <Plus size={13} aria-hidden="true" />
                Tambah Tiket
              </button>
            </div>
          </form>

          {msg && (
            <div role={err ? "alert" : "status"} className={`ruang-alert ${err ? "ruang-alert-error" : "ruang-alert-success"}`} style={{ padding: "8px 12px", fontSize: 12 }}>
              <span>{msg}</span>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

export function OrganizerEventStatus({
  eventId,
  initialStatus,
}: {
  eventId: string;
  initialStatus: "draft" | "published" | "cancelled";
}) {
  const router = useRouter();
  const [status, setStatus] = useState(initialStatus);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function change(nextStatus: "draft" | "published" | "cancelled") {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch(`/api/organizer/events/${encodeURIComponent(eventId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ status: nextStatus }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal mengubah status event");
      setStatus(nextStatus);
      setMsg("Status diperbarui");
      router.refresh();
    } catch (e) {
      setErr(true);
      setMsg(e instanceof Error ? e.message : "Gagal mengubah status");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
      <label className="sr-only" htmlFor={`ev-status-${eventId}`}>Status event</label>
      <select
        id={`ev-status-${eventId}`}
        value={status}
        disabled={busy}
        onChange={(e) => change(e.target.value as "draft" | "published" | "cancelled")}
        className="ruang-select"
        style={{ minHeight: 34, fontSize: 12, padding: "0 8px", width: "auto" }}
      >
        <option value="published">published</option>
        <option value="draft">draft</option>
        <option value="cancelled">cancelled</option>
      </select>
      {msg && (
        <span role={err ? "alert" : "status"} style={{ fontSize: 11, fontWeight: 600, color: err ? "#991b1b" : "#166534" }}>
          {msg}
        </span>
      )}
    </div>
  );
}

export function RemoveStaffButton({ orgId, userId, name }: { orgId: string; userId: string; name: string }) {
  const router = useRouter();
  const [confirming, setConfirming] = useState(false);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");

  async function remove() {
    setBusy(true);
    setMsg("");
    try {
      const res = await fetch("/api/organizer/team", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menghapus staff");
      setConfirming(false);
      router.refresh();
    } catch (e) {
      setMsg(e instanceof Error ? e.message : "Gagal menghapus");
    } finally {
      setBusy(false);
    }
  }

  if (confirming) {
    return (
      <span style={{ display: "inline-flex", flexWrap: "wrap", alignItems: "center", gap: 6 }}>
        <button type="button" disabled={busy} onClick={remove} className="ruang-btn ruang-btn-danger ruang-btn-sm">
          {busy ? "Menghapus..." : "Hapus"}
        </button>
        <button type="button" disabled={busy} onClick={() => setConfirming(false)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
          Batal
        </button>
        {msg && <span role="alert" style={{ fontSize: 11, color: "#991b1b" }}>{msg}</span>}
      </span>
    );
  }

  return (
    <button
      type="button"
      onClick={() => setConfirming(true)}
      className="ruang-btn ruang-btn-danger ruang-btn-sm"
      aria-label={`Hapus staff ${name}`}
    >
      Hapus
    </button>
  );
}

export function OrganizerEventStaffPanel({
  events,
  assignments,
}: {
  events: { id: string; title: string }[];
  assignments: { eventId: string; eventTitle: string; userId: string; email: string; name: string }[];
}) {
  const router = useRouter();
  const [eventId, setEventId] = useState(events[0]?.id ?? "");
  const [email, setEmail] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function assign(e: React.FormEvent) {
    e.preventDefault();
    if (!eventId) return;
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/organizer/event-staff", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId, email }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menugaskan staff event");
      setEmail("");
      setMsg("Staff check-in berhasil ditugaskan ke event.");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal menugaskan");
    } finally {
      setBusy(false);
    }
  }

  async function unassign(targetEventId: string, userId: string) {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/organizer/event-staff", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ eventId: targetEventId, userId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal mencabut penugasan");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal mencabut");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruang-card" style={{ display: "grid", gap: 14, alignContent: "start" }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Staff Check-in Per Event</h2>
        <p className="ruang-hint" style={{ margin: "6px 0 0" }}>
          Tugaskan akun terdaftar untuk memindai tiket hanya pada satu event tertentu tanpa akses penuh ke organisasi.
        </p>
      </div>

      {events.length > 0 && (
        <form onSubmit={assign} className="grid sm:grid-cols-3 gap-3 items-end">
          <label className="ruang-label">
            Event
            <select value={eventId} onChange={(e) => setEventId(e.target.value)} className="ruang-select">
              {events.map((ev) => (
                <option key={ev.id} value={ev.id}>{ev.title}</option>
              ))}
            </select>
          </label>
          <label className="ruang-label">
            Email pengguna
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="ruang-input" placeholder="scanner@email.com" />
          </label>
          <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary">
            {busy ? "Menyimpan..." : "Tugaskan"}
          </button>
        </form>
      )}

      {msg && (
        <div role={err ? "alert" : "status"} className={`ruang-alert ${err ? "ruang-alert-error" : "ruang-alert-success"}`}>
          <span>{msg}</span>
        </div>
      )}

      {!assignments.length ? (
        <p className="ruang-hint" style={{ margin: 0 }}>Belum ada penugasan staff khusus event.</p>
      ) : (
        <div style={{ display: "grid", gap: 8 }}>
          {assignments.map((a) => (
            <div
              key={`${a.eventId}-${a.userId}`}
              style={{
                display: "flex",
                flexWrap: "wrap",
                alignItems: "center",
                justifyContent: "space-between",
                gap: 8,
                padding: "10px 12px",
                borderRadius: 8,
                border: "1px solid #d8d8ce",
                background: "#faf9f4",
              }}
            >
              <div style={{ fontSize: 13 }}>
                <strong>{a.name}</strong> <span style={{ color: "#525c54" }}>({a.email})</span>
                <div style={{ fontSize: 12, color: "#525c54", marginTop: 2 }}>{a.eventTitle}</div>
              </div>
              <button type="button" disabled={busy} onClick={() => unassign(a.eventId, a.userId)} className="ruang-btn ruang-btn-danger ruang-btn-sm">
                Cabut
              </button>
            </div>
          ))}
        </div>
      )}
    </section>
  );
}

export function OrganizerProductPanel({
  orgId,
  products,
}: {
  orgId: string;
  products: { id: string; name: string; category: string; price: number; stock: number; reserved: number; active: number }[];
}) {
  const router = useRouter();
  const [name, setName] = useState("");
  const [category, setCategory] = useState("Merchandise");
  const [price, setPrice] = useState("100000");
  const [stock, setStock] = useState("50");
  const [emoji, setEmoji] = useState("📦");
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState("");
  const [err, setErr] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch("/api/organizer/products", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          name,
          category,
          price: Number(price),
          stock: Number(stock),
          emoji: emoji || "📦",
          description,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menambahkan produk");
      setName("");
      setDescription("");
      setMsg(`Produk "${data.product.name}" ditambahkan.`);
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal menambahkan produk");
    } finally {
      setBusy(false);
    }
  }

  async function toggleActive(productId: string, active: boolean) {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch(`/api/organizer/products/${encodeURIComponent(productId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ active }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal memperbarui produk");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal memperbarui produk");
    } finally {
      setBusy(false);
    }
  }

  async function quickEditProduct(productId: string, nextPrice: number, nextStock: number) {
    setBusy(true);
    setMsg("");
    setErr(false);
    try {
      const res = await fetch(`/api/organizer/products/${encodeURIComponent(productId)}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ price: nextPrice, stock: nextStock }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal memperbarui harga/stok");
      setMsg("Harga dan stok produk diperbarui.");
      router.refresh();
    } catch (e2) {
      setErr(true);
      setMsg(e2 instanceof Error ? e2.message : "Gagal memperbarui harga/stok");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="ruang-card" style={{ display: "grid", gap: 16 }}>
      <div>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Kelola Merchandise</h2>
        <p className="ruang-hint" style={{ margin: "6px 0 0" }}>
          Tambah produk baru, ubah harga/stok langsung, atau aktif/nonaktifkan tampilan produk di katalog publik.
        </p>
      </div>

      {products.length > 0 && (
        <div className="ruang-table-wrap">
          <table className="ruang-table">
            <thead>
              <tr>
                <th>Produk</th>
                <th>Kategori</th>
                <th style={{ textAlign: "right" }}>Harga</th>
                <th style={{ textAlign: "right" }}>Stok</th>
                <th>Status</th>
                <th>Aksi</th>
              </tr>
            </thead>
            <tbody>
              {products.map((p) => {
                const isActive = p.active === 1;
                return (
                  <ProductRow
                    key={p.id}
                    product={p}
                    isActive={isActive}
                    busy={busy}
                    onToggle={() => toggleActive(p.id, !isActive)}
                    onSave={(priceVal, stockVal) => quickEditProduct(p.id, priceVal, stockVal)}
                  />
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <form onSubmit={create} style={{ display: "grid", gap: 12, paddingTop: 12, borderTop: "1px solid #d8d8ce" }}>
        <h3 style={{ margin: 0, fontSize: 15, fontWeight: 700 }}>Tambah Produk Baru</h3>
        <div className="grid sm:grid-cols-2 lg:grid-cols-5 gap-3">
          <label className="ruang-label lg:col-span-2">
            Nama produk
            <input required minLength={2} value={name} onChange={(e) => setName(e.target.value)} className="ruang-input" placeholder="Tote Bag Event" />
          </label>
          <label className="ruang-label">
            Kategori
            <input value={category} onChange={(e) => setCategory(e.target.value)} className="ruang-input" />
          </label>
          <label className="ruang-label">
            Harga (Rp)
            <input required type="number" min={0} step={1} value={price} onChange={(e) => setPrice(e.target.value)} className="ruang-input tabular-nums" />
          </label>
          <label className="ruang-label">
            Stok
            <input required type="number" min={0} step={1} value={stock} onChange={(e) => setStock(e.target.value)} className="ruang-input tabular-nums" />
          </label>
        </div>
        <div className="grid sm:grid-cols-4 gap-3">
          <label className="ruang-label">
            Emoji
            <input value={emoji} onChange={(e) => setEmoji(e.target.value)} maxLength={16} className="ruang-input" />
          </label>
          <label className="ruang-label sm:col-span-3">
            Deskripsi
            <input value={description} onChange={(e) => setDescription(e.target.value)} className="ruang-input" placeholder="Bahan, ukuran, atau catatan pengiriman" />
          </label>
        </div>
        {msg && (
          <div role={err ? "alert" : "status"} className={`ruang-alert ${err ? "ruang-alert-error" : "ruang-alert-success"}`}>
            <span>{msg}</span>
          </div>
        )}
        <div>
          <button type="submit" disabled={busy} className="ruang-btn ruang-btn-primary">
            {busy ? "Menyimpan..." : "Tambah Produk"}
          </button>
        </div>
      </form>
    </section>
  );
}

export function OrganizerAttendeesTable({
  attendees,
}: {
  attendees: { eventTitle: string; ticketId: string; orderId: string; holderName: string; email: string; category: string; status: string; checkedInAt: string | null }[];
}) {
  const [query, setQuery] = useState("");
  const [statusFilter, setStatusFilter] = useState("");

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return attendees.filter((a) => {
      if (statusFilter && a.status !== statusFilter) return false;
      if (!q) return true;
      return `${a.holderName} ${a.email} ${a.eventTitle} ${a.orderId}`.toLowerCase().includes(q);
    });
  }, [attendees, query, statusFilter]);

  return (
    <section className="ruang-card" style={{ display: "grid", gap: 14 }}>
      <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
        <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Daftar Peserta ({filtered.length})</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Cari nama, email, order..."
            className="ruang-input"
            style={{ minHeight: 38, width: 220 }}
          />
          <select value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="ruang-select" style={{ minHeight: 38, width: 150 }}>
            <option value="">Semua status</option>
            <option value="valid">valid</option>
            <option value="checked_in">checked_in</option>
            <option value="refunded">refunded</option>
            <option value="cancelled">cancelled</option>
          </select>
        </div>
      </div>

      {!filtered.length ? (
        <p className="ruang-hint" style={{ margin: 0 }}>Belum ada peserta yang cocok.</p>
      ) : (
        <div className="ruang-table-wrap">
          <table className="ruang-table">
            <thead>
              <tr>
                <th>Event</th>
                <th>Peserta</th>
                <th>Kategori</th>
                <th>Order</th>
                <th>Status</th>
              </tr>
            </thead>
            <tbody>
              {filtered.slice(0, 50).map((a) => (
                <tr key={a.ticketId}>
                  <td>{a.eventTitle}</td>
                  <td>
                    <div style={{ fontWeight: 600 }}>{a.holderName}</div>
                    <div style={{ fontSize: 12, color: "#525c54" }}>{a.email}</div>
                  </td>
                  <td>{a.category}</td>
                  <td><span className="ruang-code">{a.orderId}</span></td>
                  <td>
                    <span className={`ruang-badge ${a.status === "checked_in" ? "ruang-badge-success" : a.status === "refunded" ? "ruang-badge-danger" : "ruang-badge-neutral"}`}>
                      {a.status}
                    </span>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}

function ProductRow({
  product,
  isActive,
  busy,
  onToggle,
  onSave,
}: {
  product: { id: string; name: string; category: string; price: number; stock: number; reserved: number };
  isActive: boolean;
  busy: boolean;
  onToggle: () => void;
  onSave: (price: number, stock: number) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [price, setPrice] = useState(String(product.price));
  const [stock, setStock] = useState(String(product.stock));

  return (
    <tr>
      <td><strong>{product.name}</strong></td>
      <td>{product.category}</td>
      <td className="tabular-nums" style={{ textAlign: "right" }}>
        {editing ? (
          <input
            type="number"
            min={0}
            step={1}
            value={price}
            onChange={(e) => setPrice(e.target.value)}
            className="ruang-input tabular-nums"
            style={{ minHeight: 32, width: 100, fontSize: 12, padding: "0 6px" }}
          />
        ) : (
          idr(product.price)
        )}
      </td>
      <td className="tabular-nums" style={{ textAlign: "right" }}>
        {editing ? (
          <input
            type="number"
            min={product.reserved}
            step={1}
            value={stock}
            onChange={(e) => setStock(e.target.value)}
            className="ruang-input tabular-nums"
            style={{ minHeight: 32, width: 76, fontSize: 12, padding: "0 6px" }}
          />
        ) : (
          <>
            {product.stock} <span style={{ color: "#525c54", fontSize: 11 }}>(ditahan {product.reserved})</span>
          </>
        )}
      </td>
      <td>
        <span className={`ruang-badge ${isActive ? "ruang-badge-success" : "ruang-badge-neutral"}`}>
          {isActive ? "aktif" : "nonaktif"}
        </span>
      </td>
      <td>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          {editing ? (
            <>
              <button
                type="button"
                disabled={busy}
                onClick={() => {
                  onSave(Number(price), Number(stock));
                  setEditing(false);
                }}
                className="ruang-btn ruang-btn-success ruang-btn-sm"
              >
                Simpan
              </button>
              <button type="button" disabled={busy} onClick={() => setEditing(false)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                Batal
              </button>
            </>
          ) : (
            <button type="button" disabled={busy} onClick={() => setEditing(true)} className="ruang-btn ruang-btn-outline ruang-btn-sm">
              Edit
            </button>
          )}
          <button type="button" disabled={busy} onClick={onToggle} className="ruang-btn ruang-btn-outline ruang-btn-sm">
            {isActive ? "Nonaktifkan" : "Aktifkan"}
          </button>
        </div>
      </td>
    </tr>
  );
}

export function OrganizerConsole({
  orgId,
  canEvents = true,
  canTeam = true,
}: {
  orgId: string;
  events: { id: string; title: string }[];
  canEvents?: boolean;
  canTeam?: boolean;
}) {
  const router = useRouter();
  const [title, setTitle] = useState("");
  const [category, setCategory] = useState("Komunitas");
  const [city, setCity] = useState("");
  const [venue, setVenue] = useState("");
  const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [coverUrl, setCoverUrl] = useState("");
  const [coverUploading, setCoverUploading] = useState(false);
  const [tiers, setTiers] = useState<TicketTierDraft[]>([{ name: "Regular", price: "100000", quota: "100", desc: "" }]);
  const [eventMsg, setEventMsg] = useState("");
  const [eventErr, setEventErr] = useState(false);
  const [eventBusy, setEventBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [perms, setPerms] = useState<string[]>(["checkin.validate"]);
  const [teamMsg, setTeamMsg] = useState("");
  const [teamErr, setTeamErr] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);

  function updateTier(index: number, key: keyof TicketTierDraft, value: string) {
    setTiers((prev) => prev.map((t, i) => (i === index ? { ...t, [key]: value } : t)));
  }

  function addTier() {
    setTiers((prev) => (prev.length >= 8 ? prev : [...prev, { name: "", price: "150000", quota: "50", desc: "" }]));
  }

  function removeTier(index: number) {
    setTiers((prev) => (prev.length <= 1 ? prev : prev.filter((_, i) => i !== index)));
  }

  async function createEvent(e: React.FormEvent) {
    e.preventDefault();
    setEventBusy(true);
    setEventMsg("");
    setEventErr(false);
    try {
      const res = await fetch("/api/organizer/events", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          orgId,
          title,
          category,
          city,
          venue,
          date,
          description,
          coverUrl: coverUrl.trim() || undefined,
          tickets: tiers.map((t) => ({
            name: t.name,
            price: Number(t.price),
            quota: Number(t.quota),
            desc: t.desc.trim() || undefined,
          })),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal membuat event");
      setEventMsg(`Event "${data.event.title}" diterbitkan di /events/${data.event.slug}`);
      setTitle("");
      setCity("");
      setVenue("");
      setDate("");
      setDescription("");
      setCoverUrl("");
      setTiers([{ name: "Regular", price: "100000", quota: "100", desc: "" }]);
      router.refresh();
    } catch (err) {
      setEventErr(true);
      setEventMsg(err instanceof Error ? err.message : "Gagal membuat event");
    } finally {
      setEventBusy(false);
    }
  }

  async function saveStaff(e: React.FormEvent) {
    e.preventDefault();
    setTeamBusy(true);
    setTeamMsg("");
    setTeamErr(false);
    try {
      const res = await fetch("/api/organizer/team", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, email, permissions: perms }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menyimpan staff");
      setTeamMsg(`${data.member.email} disimpan sebagai staff dengan ${data.member.permissions.length} izin.`);
      setEmail("");
      router.refresh();
    } catch (err) {
      setTeamErr(true);
      setTeamMsg(err instanceof Error ? err.message : "Gagal menyimpan staff");
    } finally {
      setTeamBusy(false);
    }
  }

  const togglePerm = (key: string) =>
    setPerms((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]));

  return (
    <div className="grid lg:grid-cols-2 gap-5 mt-5">
      {canEvents && (
        <form onSubmit={createEvent} className="ruang-card" style={{ display: "grid", gap: 14 }}>
          <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Buat Event Baru</h2>
          <label className="ruang-label">
            Judul event
            <input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} className="ruang-input" placeholder="Jakarta Creative Market" />
          </label>
          <div className="grid sm:grid-cols-2 gap-3">
            <label className="ruang-label">
              Kategori
              <input value={category} onChange={(e) => setCategory(e.target.value)} className="ruang-input" />
            </label>
            <label className="ruang-label">
              Tanggal
              <input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className="ruang-input" />
            </label>
            <label className="ruang-label">
              Kota
              <input required value={city} onChange={(e) => setCity(e.target.value)} className="ruang-input" placeholder="Jakarta" />
            </label>
            <label className="ruang-label">
              Venue
              <input required value={venue} onChange={(e) => setVenue(e.target.value)} className="ruang-input" placeholder="M Bloc Space" />
            </label>
          </div>
          <label className="ruang-label">
            Deskripsi
            <textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="ruang-textarea" placeholder="Ceritakan singkat tentang acara ini." />
          </label>
          <div style={{ display: "grid", gap: 6 }}>
            <label className="ruang-label">
              <span>URL Poster Event <span className="ruang-hint">(opsional, HTTPS)</span></span>
              <input value={coverUrl} onChange={(e) => setCoverUrl(e.target.value)} className="ruang-input" placeholder="https://.../poster.jpg" />
            </label>
            <div>
              <label className="ruang-btn ruang-btn-outline ruang-btn-sm" style={{ cursor: coverUploading ? "wait" : "pointer" }}>
                <Upload size={13} aria-hidden="true" />
                {coverUploading ? "Mengunggah..." : "Upload Poster ke Supabase"}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp"
                  className="sr-only"
                  disabled={coverUploading}
                  onChange={async (e) => {
                    const file = e.target.files?.[0];
                    if (!file) return;
                    setCoverUploading(true);
                    setEventMsg("");
                    setEventErr(false);
                    const out = await tryUploadPosterFile(file);
                    setCoverUploading(false);
                    if (out.error) {
                      setEventErr(true);
                      setEventMsg(out.error);
                    } else if (out.url) {
                      setCoverUrl(out.url);
                      setEventMsg("Poster berhasil diunggah.");
                    }
                    e.target.value = "";
                  }}
                />
              </label>
            </div>
          </div>

          <fieldset style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: 14, background: "#faf9f4", display: "grid", gap: 12 }}>
            <legend style={{ fontSize: 13, fontWeight: 700, padding: "0 6px", color: "#1d2925" }}>
              Tipe tiket ({tiers.length}/8)
            </legend>
            {tiers.map((tier, idx) => (
              <div key={idx} style={{ display: "grid", gap: 8, paddingBottom: idx === tiers.length - 1 ? 0 : 10, borderBottom: idx === tiers.length - 1 ? 0 : "1px dashed #d8d8ce" }}>
                <div className="grid sm:grid-cols-3 gap-3">
                  <label className="ruang-label">
                    Nama
                    <input required value={tier.name} onChange={(e) => updateTier(idx, "name", e.target.value)} className="ruang-input" placeholder="VIP" />
                  </label>
                  <label className="ruang-label">
                    Harga (Rp)
                    <input required type="number" min={0} step={1} value={tier.price} onChange={(e) => updateTier(idx, "price", e.target.value)} className="ruang-input tabular-nums" />
                  </label>
                  <label className="ruang-label">
                    Kuota
                    <input required type="number" min={1} step={1} value={tier.quota} onChange={(e) => updateTier(idx, "quota", e.target.value)} className="ruang-input tabular-nums" />
                  </label>
                </div>
                <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
                  <input
                    value={tier.desc}
                    onChange={(e) => updateTier(idx, "desc", e.target.value)}
                    className="ruang-input"
                    placeholder="Keterangan singkat (opsional)"
                    style={{ minHeight: 38, fontSize: 13 }}
                  />
                  {tiers.length > 1 && (
                    <button
                      type="button"
                      onClick={() => removeTier(idx)}
                      aria-label={`Hapus tipe tiket ${idx + 1}`}
                      className="ruang-btn ruang-btn-danger"
                      style={{ minHeight: 38, minWidth: 38, padding: 0 }}
                    >
                      <Trash2 size={14} aria-hidden="true" />
                    </button>
                  )}
                </div>
              </div>
            ))}
            {tiers.length < 8 && (
              <div>
                <button type="button" onClick={addTier} className="ruang-btn ruang-btn-outline ruang-btn-sm">
                  <Plus size={14} aria-hidden="true" />
                  Tambah Tipe Tiket
                </button>
              </div>
            )}
          </fieldset>

          {eventMsg && (
            <div role="status" className={`ruang-alert ${eventErr ? "ruang-alert-error" : "ruang-alert-success"}`}>
              <span>{eventMsg}</span>
            </div>
          )}
          <div>
            <button type="submit" disabled={eventBusy} className="ruang-btn ruang-btn-primary">
              {eventBusy ? "Menyimpan..." : "Terbitkan Event"}
            </button>
          </div>
        </form>
      )}

      {canTeam && (
        <form onSubmit={saveStaff} className="ruang-card" style={{ display: "grid", gap: 14, alignContent: "start" }}>
          <div>
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Tambah / Ubah Staff</h2>
            <p className="ruang-hint" style={{ margin: "6px 0 0" }}>
              Pengguna harus sudah mendaftar di Ruang. Hanya owner yang dapat mengelola staff dan izin dicek ulang di server.
            </p>
          </div>
          <label className="ruang-label">
            Email pengguna
            <input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="ruang-input" placeholder="staff@email.com" />
          </label>
          <div className="grid sm:grid-cols-2 gap-2">
            {PERMISSIONS.map((p) => (
              <label key={p.key} className="ruang-perm-card">
                <input
                  type="checkbox"
                  checked={perms.includes(p.key)}
                  onChange={() => togglePerm(p.key)}
                  style={{ marginTop: 3, width: 16, height: 16, accentColor: "#1d2925", flexShrink: 0 }}
                />
                <span style={{ minWidth: 0 }}>
                  <span style={{ display: "block", fontSize: 13, fontWeight: 600, color: "#1d2925" }}>{p.label}</span>
                  <span className="ruang-code" style={{ display: "inline-block", marginTop: 3 }}>{p.key}</span>
                </span>
              </label>
            ))}
          </div>
          {teamMsg && (
            <div role="status" className={`ruang-alert ${teamErr ? "ruang-alert-error" : "ruang-alert-success"}`}>
              <span>{teamMsg}</span>
            </div>
          )}
          <div>
            <button type="submit" disabled={teamBusy} className="ruang-btn ruang-btn-primary">
              {teamBusy ? "Menyimpan..." : "Simpan Staff"}
            </button>
          </div>
        </form>
      )}
    </div>
  );
}
