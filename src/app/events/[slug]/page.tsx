import { notFound } from "next/navigation";
import Link from "next/link";
import { ArrowLeft, CalendarDays, ExternalLink, MapPin, ShieldCheck, Star, Users, Video } from "lucide-react";
import { getPublicEvent, listPublicEvents } from "@/lib/catalog";
import { TicketPicker } from "@/components/CartClient";

export const dynamic = "force-dynamic";

export default async function EventDetail({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const e = getPublicEvent(slug);
  if (!e) notFound();
  const related = listPublicEvents().filter((x) => x.category === e.category && x.slug !== slug).slice(0, 3);

  return (
    <div className="ruang-page">
      <div style={{ marginBottom: 16 }}>
        <Link href="/events" className="ruang-btn ruang-btn-outline ruang-btn-sm">
          <ArrowLeft size={15} aria-hidden="true" />
          Kembali ke daftar event
        </Link>
      </div>

      <section
        className={`bg-gradient-to-br ${e.color}`}
        style={{
          borderRadius: 16,
          overflow: "hidden",
          border: "1px solid #d8d8ce",
          ...(e.coverUrl
            ? {
                backgroundImage: `url("${e.coverUrl}")`,
                backgroundSize: "cover",
                backgroundPosition: "center",
              }
            : {}),
        }}
      >
        <div style={{ background: "rgba(20, 29, 25, 0.56)", color: "#f7f6f0", padding: "clamp(24px, 4vw, 48px)" }}>
          <span
            style={{
              display: "inline-block",
              padding: "4px 10px",
              borderRadius: 6,
              background: "#d8f36a",
              color: "#1d2925",
              fontSize: 11,
              fontWeight: 700,
              letterSpacing: "0.06em",
            }}
          >
            {e.category}
          </span>
          <h1 style={{ margin: "14px 0 0", fontSize: "clamp(26px, 4vw, 40px)", fontWeight: 700, lineHeight: 1.15, letterSpacing: "-0.025em" }}>
            <span aria-hidden="true">{e.emoji} </span>
            {e.title}
          </h1>
          <p style={{ margin: "16px 0 0", display: "flex", flexWrap: "wrap", gap: "10px 20px", fontSize: 14, color: "#f5f4ee" }}>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <CalendarDays size={16} aria-hidden="true" />
              {e.date}
            </span>
            <span style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <MapPin size={16} aria-hidden="true" />
              {e.venue}, {e.city}
            </span>
            <span className="tabular-nums" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Users size={16} aria-hidden="true" />
              {e.attendees.toLocaleString("id-ID")} peserta
            </span>
            <span className="tabular-nums" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
              <Star size={16} aria-hidden="true" />
              {e.rating}
            </span>
          </p>
        </div>
      </section>

      <div className="grid lg:grid-cols-5 gap-6 mt-6 items-start">
        <div className="lg:col-span-3 space-y-5">
          <section className="ruang-card">
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Tentang Event</h2>
            <p style={{ margin: "10px 0 0", color: "#3c463e", fontSize: 14, lineHeight: 1.7 }}>{e.desc}</p>
            <p style={{ margin: "14px 0 0", fontSize: 13, color: "#525c54" }}>
              Diselenggarakan oleh <strong style={{ color: "#1d2925" }}>{e.organizer}</strong>
            </p>
            {(() => {
              const isOnline =
                e.city.toLowerCase() === "online" ||
                e.venue.toLowerCase().includes("zoom") ||
                e.venue.toLowerCase().includes("online");
              const mapsUrl = `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(e.venue + " " + e.city)}`;
              return (
                <div
                  style={{
                    marginTop: 16,
                    borderRadius: 10,
                    border: "1px solid #d8d8ce",
                    background: "#f2f1e8",
                    padding: 16,
                    display: "flex",
                    flexWrap: "wrap",
                    alignItems: "center",
                    justifyContent: "space-between",
                    gap: 12,
                  }}
                >
                  <div style={{ display: "flex", alignItems: "center", gap: 12, minWidth: 0 }}>
                    <span className="ruang-empty-icon" style={{ width: 42, height: 42, background: "#ffffff" }} aria-hidden="true">
                      {isOnline ? <Video size={18} /> : <MapPin size={18} />}
                    </span>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 14, color: "#1d2925" }}>
                        {isOnline ? "Event Daring (Online)" : e.venue}
                      </div>
                      <div style={{ fontSize: 13, color: "#525c54", marginTop: 2 }}>
                        {isOnline
                          ? `Akses: ${e.venue}. Tautan bergabung dikirim setelah pembayaran terkonfirmasi.`
                          : e.city}
                      </div>
                    </div>
                  </div>
                  {!isOnline && (
                    <a
                      href={mapsUrl}
                      target="_blank"
                      rel="noreferrer"
                      className="ruang-btn ruang-btn-outline ruang-btn-sm"
                    >
                      Buka di Google Maps
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  )}
                </div>
              );
            })()}
          </section>

          <section className="ruang-card">
            <h2 style={{ margin: 0, fontSize: 18, fontWeight: 700 }}>Syarat &amp; Ketentuan</h2>
            <ul style={{ margin: "12px 0 0", paddingLeft: 18, display: "grid", gap: 8, fontSize: 14, color: "#3c463e", lineHeight: 1.55 }}>
              <li>QR tiket bersifat pribadi dan hanya bisa dipakai satu kali di pintu masuk.</li>
              <li>Datang 60 menit sebelum acara dengan identitas yang sesuai data pemesan.</li>
              <li>Refund penuh dapat diajukan selama order berstatus paid dan belum ada tiket yang check-in.</li>
            </ul>
          </section>
        </div>

        <aside className="lg:col-span-2 lg:sticky lg:top-20">
          <h2 style={{ margin: "0 0 12px", fontSize: 18, fontWeight: 700 }}>Pilih Tiket</h2>
          <TicketPicker
            slug={e.slug}
            title={e.title}
            tickets={e.tickets.map((t) => ({
              id: t.id,
              name: t.name,
              price: t.price,
              quota: t.quota,
              sold: t.quota - t.remaining,
              remaining: t.remaining,
              desc: t.desc,
            }))}
          />
          <div className="ruang-alert ruang-alert-success" style={{ marginTop: 14 }}>
            <ShieldCheck size={16} style={{ flexShrink: 0, marginTop: 2 }} aria-hidden="true" />
            <span>Stok dihitung server dari inventori transaksional. Reservasi ditahan 10 menit selama pembayaran.</span>
          </div>
        </aside>
      </div>

      {related.length > 0 && (
        <section style={{ marginTop: 40, paddingTop: 24, borderTop: "1px solid #d8d8ce" }}>
          <h2 style={{ margin: "0 0 14px", fontSize: 20, fontWeight: 700 }}>Event Terkait</h2>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-4">
            {related.map((r) => (
              <Link key={r.slug} href={`/events/${r.slug}`} className="ruang-card-interactive" style={{ padding: 16, display: "flex", alignItems: "center", gap: 12 }}>
                <span style={{ fontSize: 28 }} aria-hidden="true">{r.emoji}</span>
                <div style={{ minWidth: 0 }}>
                  <div style={{ fontWeight: 700, fontSize: 14, color: "#1d2925" }}>{r.title}</div>
                  <div style={{ fontSize: 12, color: "#525c54", marginTop: 2 }}>{r.date} · {r.city}</div>
                </div>
              </Link>
            ))}
          </div>
        </section>
      )}
    </div>
  );
}
