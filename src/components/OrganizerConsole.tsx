"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import { PERMISSIONS } from "@/lib/permissions";

export function OrganizerConsole({ orgId }: { orgId: string; events: { id: string; title: string }[] }) {
  const router = useRouter();
  // Create event form
  const [title, setTitle] = useState(""); const [category, setCategory] = useState("Komunitas");
  const [city, setCity] = useState(""); const [venue, setVenue] = useState(""); const [date, setDate] = useState("");
  const [description, setDescription] = useState("");
  const [ticketName, setTicketName] = useState("Regular"); const [price, setPrice] = useState("100000"); const [quota, setQuota] = useState("100");
  const [eventMsg, setEventMsg] = useState(""); const [eventBusy, setEventBusy] = useState(false);
  // Team form
  const [email, setEmail] = useState(""); const [perms, setPerms] = useState<string[]>(["checkin.validate"]);
  const [teamMsg, setTeamMsg] = useState(""); const [teamBusy, setTeamBusy] = useState(false);

  async function createEvent(e: React.FormEvent) {
    e.preventDefault(); setEventBusy(true); setEventMsg("");
    try {
      const res = await fetch("/api/organizer/events", { method: "POST", headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ orgId, title, category, city, venue, date, description, tickets: [{ name: ticketName, price: Number(price), quota: Number(quota) }] }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal membuat event");
      setEventMsg(`Event "${data.event.title}" diterbitkan di /events/${data.event.slug}`);
      setTitle(""); setCity(""); setVenue(""); setDate(""); setDescription("");
      router.refresh();
    } catch (err) { setEventMsg(err instanceof Error ? err.message : "Gagal membuat event"); } finally { setEventBusy(false); }
  }

  async function saveStaff(e: React.FormEvent) {
    e.preventDefault(); setTeamBusy(true); setTeamMsg("");
    try {
      const res = await fetch("/api/organizer/team", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ orgId, email, permissions: perms }) });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(data.error?.message ?? "Gagal menyimpan staff");
      setTeamMsg(`${data.member.email} disimpan sebagai staff dengan ${data.member.permissions.length} izin.`);
      setEmail("");
      router.refresh();
    } catch (err) { setTeamMsg(err instanceof Error ? err.message : "Gagal menyimpan staff"); } finally { setTeamBusy(false); }
  }

  const togglePerm = (key: string) => setPerms((p) => (p.includes(key) ? p.filter((x) => x !== key) : [...p, key]));

  return (
    <div className="grid lg:grid-cols-2 gap-5 mt-5">
      <form onSubmit={createEvent} className="bg-white border rounded-3xl p-6 space-y-3">
        <h2 className="font-extrabold">Buat Event Baru</h2>
        <label className="block text-sm font-semibold">Judul event<input required minLength={3} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="Jakarta Creative Market" /></label>
        <div className="grid sm:grid-cols-2 gap-3">
          <label className="block text-sm font-semibold">Kategori<input value={category} onChange={(e) => setCategory(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
          <label className="block text-sm font-semibold">Tanggal<input required type="date" value={date} onChange={(e) => setDate(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
          <label className="block text-sm font-semibold">Kota<input required value={city} onChange={(e) => setCity(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
          <label className="block text-sm font-semibold">Venue<input required value={venue} onChange={(e) => setVenue(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
        </div>
        <label className="block text-sm font-semibold">Deskripsi<textarea value={description} onChange={(e) => setDescription(e.target.value)} rows={2} className="mt-1 w-full border rounded-xl px-3 py-2.5" /></label>
        <fieldset className="border rounded-xl p-3"><legend className="text-sm font-semibold px-1">Tipe tiket pertama</legend>
          <div className="grid sm:grid-cols-3 gap-3">
            <label className="block text-xs font-semibold">Nama<input required value={ticketName} onChange={(e) => setTicketName(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-2" /></label>
            <label className="block text-xs font-semibold">Harga (Rp)<input required type="number" min={0} step={1} value={price} onChange={(e) => setPrice(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-2" /></label>
            <label className="block text-xs font-semibold">Kuota<input required type="number" min={1} step={1} value={quota} onChange={(e) => setQuota(e.target.value)} className="mt-1 w-full border rounded-lg px-2 py-2" /></label>
          </div>
        </fieldset>
        {eventMsg && <p role="status" className="bg-indigo-50 text-indigo-800 rounded-xl p-3 text-sm">{eventMsg}</p>}
        <button disabled={eventBusy} className="bg-indigo-600 disabled:opacity-50 text-white px-5 py-2.5 rounded-full font-bold">{eventBusy ? "Menyimpan..." : "Terbitkan Event"}</button>
      </form>

      <form onSubmit={saveStaff} className="bg-white border rounded-3xl p-6 space-y-3">
        <h2 className="font-extrabold">Tambah / Ubah Staff</h2>
        <p className="text-xs text-slate-500">Pengguna harus sudah mendaftar di Ruang. Hanya owner yang dapat mengelola staff. Izin dicek ulang di server pada setiap permintaan.</p>
        <label className="block text-sm font-semibold">Email pengguna<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full border rounded-xl px-3 py-2.5" placeholder="staff@email.com" /></label>
        <div className="grid sm:grid-cols-2 gap-2 text-sm">{PERMISSIONS.map((p) => <label key={p.key} className="flex items-start gap-2 border rounded-xl px-3 py-2 cursor-pointer"><input type="checkbox" checked={perms.includes(p.key)} onChange={() => togglePerm(p.key)} className="mt-1" /><span>{p.label}<br /><span className="text-xs text-slate-400 font-mono">{p.key}</span></span></label>)}</div>
        {teamMsg && <p role="status" className="bg-indigo-50 text-indigo-800 rounded-xl p-3 text-sm">{teamMsg}</p>}
        <button disabled={teamBusy} className="bg-slate-900 disabled:opacity-50 text-white px-5 py-2.5 rounded-full font-bold">{teamBusy ? "Menyimpan..." : "Simpan Staff"}</button>
      </form>
    </div>
  );
}
