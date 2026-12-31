import Link from "next/link";
import { ArrowUpRight, CalendarDays, MapPin, Search } from "lucide-react";
import { listPublicEvents } from "@/lib/catalog";
import { idr } from "@/lib/core";
import { staggerDelayMs } from "@/lib/motion";

export const dynamic = "force-dynamic";

export default async function EventsPage({ searchParams }: { searchParams: Promise<{ q?: string; cat?: string; city?: string }> }) {
  const { q = "", cat = "", city = "" } = await searchParams;
  const events = listPublicEvents();
  const cats = [...new Set(events.map((e) => e.category))];
  const cities = [...new Set(events.map((e) => e.city))];
  const list = events.filter((e) =>
    (!q || (e.title + e.desc + e.city).toLowerCase().includes(q.toLowerCase())) &&
    (!cat || e.category === cat) && (!city || e.city === city));
  const hasFilter = Boolean(q || cat || city);

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Katalog publik</p>
          <h1 className="ruang-title">Temukan <span>Event</span></h1>
          <p className="ruang-subtitle">
            Pilih acara yang ingin Anda datangi. Harga dan stok tiket dihitung langsung dari inventori server.
          </p>
        </div>
        <span className="ruang-badge ruang-badge-neutral tabular-nums">
          {list.length} event tersedia
        </span>
      </header>

      <form
        className="ruang-card grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-[minmax(0,1.8fr)_minmax(0,1fr)_minmax(0,1fr)_auto] gap-2.5"
        style={{ padding: 14, marginBottom: 24 }}
      >
        <label className="min-w-0">
          <span className="sr-only">Cari event</span>
          <input name="q" defaultValue={q} placeholder="Cari judul, kota, atau deskripsi..." className="ruang-input" />
        </label>
        <label className="min-w-0">
          <span className="sr-only">Filter kategori</span>
          <select name="cat" defaultValue={cat} className="ruang-select">
            <option value="">Semua kategori</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <label className="min-w-0">
          <span className="sr-only">Filter kota</span>
          <select name="city" defaultValue={city} className="ruang-select">
            <option value="">Semua kota</option>
            {cities.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <div style={{ display: "flex", gap: 8 }}>
          <button type="submit" className="ruang-btn ruang-btn-primary">
            <Search size={15} aria-hidden="true" />
            Filter
          </button>
          {hasFilter && (
            <Link href="/events" className="ruang-btn ruang-btn-outline">
              Reset
            </Link>
          )}
        </div>
      </form>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {list.map((e, index) => {
          const isFree = e.tickets.some((t) => t.price === 0);
          const minPrice = e.tickets.length ? Math.min(...e.tickets.map((t) => t.price)) : 0;
          const remaining = e.tickets.reduce((sum, t) => sum + t.remaining, 0);
          return (
            <Link
              key={e.slug}
              href={`/events/${e.slug}`}
              className="ruang-card-interactive kn-stagger-item overflow-hidden flex flex-col"
              style={{ ["--stagger-delay" as string]: `${staggerDelayMs(index, list.length)}ms` }}
            >
              <div
                className={`bg-gradient-to-br ${e.color}`}
                style={{
                  height: 148,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  position: "relative",
                  ...(e.coverUrl
                    ? {
                        backgroundImage: `linear-gradient(180deg, rgba(20,29,25,0.12), rgba(20,29,25,0.45)), url("${e.coverUrl}")`,
                        backgroundSize: "cover",
                        backgroundPosition: "center",
                      }
                    : {}),
                }}
              >
                {!e.coverUrl && <span style={{ fontSize: 48 }} aria-hidden="true">{e.emoji}</span>}
                <span
                  style={{
                    position: "absolute",
                    top: 12,
                    left: 12,
                    padding: "4px 10px",
                    borderRadius: 6,
                    background: "#f7f6f0",
                    color: "#1d2925",
                    fontSize: 11,
                    fontWeight: 700,
                    letterSpacing: "0.04em",
                  }}
                >
                  {e.category}
                </span>
              </div>
              <div style={{ padding: 18, display: "flex", flexDirection: "column", flex: 1 }}>
                <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700, color: "#1d2925", lineHeight: 1.3 }}>{e.title}</h2>
                <div style={{ marginTop: 10, display: "grid", gap: 6, fontSize: 13, color: "#525c54" }}>
                  <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <CalendarDays size={14} style={{ color: "#3d5412", flexShrink: 0 }} aria-hidden="true" />
                    {e.date}
                  </span>
                  <span style={{ display: "flex", alignItems: "center", gap: 7 }}>
                    <MapPin size={14} style={{ color: "#3d5412", flexShrink: 0 }} aria-hidden="true" />
                    {e.city}
                  </span>
                </div>
                <div style={{ marginTop: "auto", paddingTop: 16 }}>
                  <div style={{ borderTop: "1px solid #d8d8ce", paddingTop: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 8 }}>
                    <div>
                      <div style={{ fontSize: 11, color: "#525c54" }}>{isFree ? "Tiket tersedia" : "Mulai dari"}</div>
                      <div className="tabular-nums" style={{ fontSize: 16, fontWeight: 700, color: "#1d2925" }}>
                        {isFree ? "Gratis" : idr(minPrice)}
                      </div>
                    </div>
                    <span className="ruang-badge ruang-badge-accent tabular-nums">
                      Sisa {remaining}
                      <ArrowUpRight size={13} aria-hidden="true" />
                    </span>
                  </div>
                </div>
              </div>
            </Link>
          );
        })}
      </div>

      {!list.length && (
        <div className="ruang-empty" style={{ marginTop: 24 }}>
          <span className="ruang-empty-icon" aria-hidden="true"><Search size={20} /></span>
          <strong style={{ fontSize: 16, color: "#1d2925" }}>Tidak ada event yang cocok</strong>
          <p style={{ margin: 0, fontSize: 14, color: "#525c54" }}>
            Coba kata kunci lain atau hapus filter kategori dan kota yang sedang aktif.
          </p>
          <Link href="/events" className="ruang-btn ruang-btn-outline" style={{ marginTop: 4 }}>
            Reset semua filter
          </Link>
        </div>
      )}
    </div>
  );
}
