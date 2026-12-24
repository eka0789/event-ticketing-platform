import Link from "next/link";
import { listPublicEvents } from "@/lib/catalog";
import { idr } from "@/lib/core";

export const dynamic = "force-dynamic";

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; city?: string }> }) {
  const { q = "", cat = "", city = "" } = await searchParams;
  const events = listPublicEvents();
  const cats = [...new Set(events.map((e) => e.category))];
  const cities = [...new Set(events.map((e) => e.city))];
  const list = events.filter((e) =>
    (!q || (e.title + e.desc + e.city).toLowerCase().includes(q.toLowerCase())) &&
    (!cat || e.category === cat) && (!city || e.city === city));
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">Temukan Event</h1>
      <form className="flex flex-wrap gap-2 mt-5 bg-white border rounded-2xl p-3">
        <input name="q" defaultValue={q} placeholder="Cari event..." className="border rounded-full px-4 py-2 flex-1 min-w-40" />
        <select name="cat" defaultValue={cat} className="border rounded-full px-3 py-2"><option value="">Semua kategori</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <select name="city" defaultValue={city} className="border rounded-full px-3 py-2"><option value="">Semua kota</option>{cities.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="bg-indigo-600 text-white px-5 py-2 rounded-full font-semibold">Filter</button>
      </form>
      <p className="text-sm text-slate-500 mt-4">{list.length} event ditemukan</p>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-4">
        {list.map((e) => (
          <Link key={e.slug} href={`/events/${e.slug}`} className="bg-white border rounded-3xl overflow-hidden hover:shadow-lg">
            <div className={`bg-gradient-to-br ${e.color} h-32 flex items-center justify-center text-5xl`}>{e.emoji}</div>
            <div className="p-5"><span className="text-xs font-bold bg-indigo-50 text-indigo-700 px-2 py-1 rounded-full">{e.category}</span>
              <h3 className="font-bold mt-2">{e.title}</h3><p className="text-sm text-slate-500">{e.date} · {e.city}</p>
              <p className="font-extrabold text-indigo-600 mt-3">{e.tickets.some((t) => t.price === 0) ? "Gratis" : "Mulai " + idr(Math.min(...e.tickets.map((t) => t.price)))}</p></div>
          </Link>))}
      </div>
      {!list.length && <div className="text-center py-16 text-slate-500">Tidak ada event cocok. Coba kata kunci lain.</div>}
    </div>
  );
}
