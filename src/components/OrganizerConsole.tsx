"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { PERMISSIONS } from "@/lib/permissions";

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
  const [ticketName, setTicketName] = useState("Regular");
  const [price, setPrice] = useState("100000");
  const [quota, setQuota] = useState("100");
  const [eventMsg, setEventMsg] = useState("");
  const [eventErr, setEventErr] = useState(false);
  const [eventBusy, setEventBusy] = useState(false);

  const [email, setEmail] = useState("");
  const [perms, setPerms] = useState<string[]>(["checkin.validate"]);
  const [teamMsg, setTeamMsg] = useState("");
  const [teamErr, setTeamErr] = useState(false);
  const [teamBusy, setTeamBusy] = useState(false);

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
          tickets: [{ name: ticketName, price: Number(price), quota: Number(quota) }],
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
        <fieldset style={{ border: "1px solid #d8d8ce", borderRadius: 10, padding: 14, background: "#faf9f4" }}>
          <legend style={{ fontSize: 13, fontWeight: 700, padding: "0 6px", color: "#1d2925" }}>Tipe tiket pertama</legend>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="ruang-label">
              Nama
              <input required value={ticketName} onChange={(e) => setTicketName(e.target.value)} className="ruang-input" />
            </label>
            <label className="ruang-label">
              Harga (Rp)
              <input required type="number" min={0} step={1} value={price} onChange={(e) => setPrice(e.target.value)} className="ruang-input tabular-nums" />
            </label>
            <label className="ruang-label">
              Kuota
              <input required type="number" min={1} step={1} value={quota} onChange={(e) => setQuota(e.target.value)} className="ruang-input tabular-nums" />
            </label>
          </div>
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
