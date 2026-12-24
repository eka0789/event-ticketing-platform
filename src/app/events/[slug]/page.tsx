import { notFound } from "next/navigation";
import Link from "next/link";
import { MapPin, CalendarDays, Users, Star } from "lucide-react";
import { getPublicEvent, listPublicEvents } from "@/lib/catalog";
import { TicketPicker } from "@/components/CartClient";

export const dynamic = "force-dynamic";

export default async function EventDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const e = getPublicEvent(slug);
  if (!e) notFound();
  const related = listPublicEvents().filter((x) => x.category === e.category && x.slug !== slug).slice(0, 3);
  return (
    <div className="mx-auto max-w-7xl px-4 py-8">
      <div className={`bg-gradient-to-br ${e.color} rounded-3xl text-white p-8 sm:p-12`}>
        <span className="bg-white/20 px-3 py-1 rounded-full text-xs font-bold">{e.category}</span>
        <h1 className="text-3xl sm:text-4xl font-extrabold mt-3">{e.emoji} {e.title}</h1>
        <p className="mt-3 flex flex-wrap gap-4 text-white/90 text-sm"><span className="flex gap-1 items-center"><CalendarDays size={16} />{e.date}</span><span className="flex gap-1 items-center"><MapPin size={16} />{e.venue}, {e.city}</span><span className="flex gap-1 items-center"><Users size={16} />{e.attendees.toLocaleString("id-ID")} peserta</span><span className="flex gap-1 items-center"><Star size={16} /> {e.rating}</span></p>
      </div>
      <div className="grid lg:grid-cols-5 gap-6 mt-6">
        <div className="lg:col-span-3 space-y-4">
          <section className="bg-white border rounded-2xl p-6"><h2 className="font-extrabold text-lg">Tentang Event</h2><p className="text-slate-600 mt-2 leading-relaxed">{e.desc}</p>
            <p className="mt-4 text-sm">Diselenggarakan oleh <b>{e.organizer}</b></p>
            <div className="mt-4 border rounded-xl overflow-hidden"><iframe title="Peta lokasi" className="w-full h-52" loading="lazy" src={`https://www.google.com/maps?q=${encodeURIComponent(e.venue + " " + e.city)}&output=embed`} /></div>
          </section>
          <section className="bg-white border rounded-2xl p-6"><h2 className="font-extrabold">Syarat & Ketentuan</h2><ul className="list-disc pl-5 text-sm text-slate-600 mt-2 space-y-1"><li>QR tiket bersifat pribadi dan hanya bisa dipakai satu kali.</li><li>Datang 60 menit sebelum acara dengan identitas yang sama dengan pemesan.</li><li>Refund penuh dapat diajukan selama order berstatus paid dan belum ada tiket yang check-in.</li></ul></section>
        </div>
        <aside className="lg:col-span-2"><h2 className="font-extrabold text-lg mb-3">Pilih Tiket</h2>
          <TicketPicker slug={e.slug} title={e.title} tickets={e.tickets.map((t) => ({ id: t.id, name: t.name, price: t.price, quota: t.quota, sold: t.quota - t.remaining, remaining: t.remaining, desc: t.desc }))} />
          <p className="text-xs text-slate-500 mt-3">Stok dihitung server dari inventori transaksional. Reservasi ditahan 10 menit selama pembayaran.</p></aside>
      </div>
      {related.length > 0 && <section className="mt-10"><h2 className="font-extrabold text-xl">Event Terkait</h2>
        <div className="flex gap-3 mt-3 flex-wrap">{related.map((r) => <Link key={r.slug} href={`/events/${r.slug}`} className="bg-white border rounded-full px-4 py-2 font-semibold text-sm hover:border-indigo-400">{r.emoji} {r.title}</Link>)}</div></section>}
    </div>
  );
}
