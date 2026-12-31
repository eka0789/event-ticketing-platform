import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Compass, Ticket } from "lucide-react";
import { listPublicEvents } from "@/lib/catalog";
import { idr } from "@/lib/core";
import { EventExplorer, EventSearchPanel } from "./ui/event-explorer";
import { HeroTicketStage, ScrollReveal } from "@/components/MotionPrimitives";

export const dynamic = "force-dynamic";

const TONES = ["sunset", "night", "lime", "blue"] as const;

function monogram(title: string): string {
  const words = title.replace(/[^a-zA-Z0-9\s]/g, "").trim().split(/\s+/).filter(Boolean);
  if (!words.length) return "EV";
  if (words.length === 1) return words[0].slice(0, 3).toUpperCase();
  return words.slice(0, 3).map((w) => w[0]).join("").toUpperCase();
}

export default function Home() {
  const catalog = listPublicEvents();
  const events = catalog.slice(0, 6).map((e, idx) => {
    const isFree = e.tickets.some((t) => t.price === 0);
    const minPrice = e.tickets.length ? Math.min(...e.tickets.map((t) => t.price)) : 0;
    const remaining = e.tickets.reduce((sum, t) => sum + t.remaining, 0);
    return {
      id: String(idx + 1).padStart(2, "0"),
      slug: e.slug,
      title: e.title,
      category: e.category.toUpperCase(),
      date: e.date,
      place: `${e.venue}, ${e.city}`,
      price: isFree ? "Gratis" : idr(minPrice),
      tone: TONES[idx % TONES.length],
      image: monogram(e.title),
      featured: idx === 0,
      remaining,
      coverUrl: e.coverUrl || undefined,
    };
  });
  const categories = ["All events", ...new Set(catalog.slice(0, 6).map((e) => e.category))];
  return (
    <>
      <div className="announcement">
        <Ticket size={14} aria-hidden="true" />
        <span>Jadwal baru hadir minggu ini.</span>
        <Link href="/events" style={{ textDecoration: "underline", textUnderlineOffset: 3 }}>Lihat katalog tiket</Link>
      </div>

      <section className="hero wrap">
        <div className="hero-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            YOUR CITY, IN GOOD COMPANY
          </p>
          <h1>
            Make room
            <br />
            for <span>something</span>
            <br />
            good.
          </h1>
          <p className="hero-description">
            Kurangi waktu scroll, perbanyak rencana nyata. Temukan event lokal, simpan tiket QR resmi, dan hadir bersama orang-orang Anda.
          </p>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 18, marginTop: 22 }}>
            <Link className="button button-dark" href="/events">
              Lihat semua event
              <ArrowUpRight size={16} aria-hidden="true" />
            </Link>
            <a className="text-link" style={{ marginTop: 0 }} href="#discover">
              Jelajahi pilihan
              <ArrowDown size={16} aria-hidden="true" />
            </a>
          </div>
          <div className="hero-note">
            <span className="note-avatars" aria-hidden="true"><i>R</i><i>A</i><i>M</i></span>
            <span>Tiket QR terverifikasi &amp; inventori real-time.<br /><strong>Checkout dengan harga resmi server.</strong></span>
          </div>
        </div>

        <HeroTicketStage className="hero-art" ariaLabel="Ilustrasi kartu tiket Ruang">
          <div className="art-sun" aria-hidden="true" />
          <div className="art-orbit orbit-one" aria-hidden="true" />
          <div className="art-orbit orbit-two" aria-hidden="true" />
          <div className="art-label label-top">
            <span>THE WEEKEND,</span>
            <strong>well spent.</strong>
          </div>
          <div className="art-sticker" aria-hidden="true">
            <span>OUT<br />THERE</span>
            <ArrowUpRight size={18} />
          </div>
          <div className="art-ticket">
            <span className="ticket-notch left" aria-hidden="true" />
            <span className="ticket-notch right" aria-hidden="true" />
            <span className="ticket-kicker">A GOOD PLAN</span>
            <strong>See you<br />out there.</strong>
            <span className="ticket-rule" aria-hidden="true" />
            <span className="ticket-meta"><span>JAKARTA, ID</span><span>QR PASS</span></span>
          </div>
          <div className="art-flower flower-one" aria-hidden="true">✳</div>
          <div className="art-flower flower-two" aria-hidden="true">✳</div>
          <div className="art-caption"><span>01 / {String(Math.max(1, events.length)).padStart(2, "0")}</span><span>{catalog[0]?.city.toUpperCase() ?? "JAKARTA"} · ID</span></div>
        </HeroTicketStage>
      </section>

      <section className="search-section wrap" aria-label="Pencarian event">
        <EventSearchPanel />
        <div className="search-foot">
          <span><span className="live-dot" aria-hidden="true" /> Filter langsung berdasarkan kategori atau kata kunci</span>
          <span>Tekan Ctrl/Cmd + K untuk fokus ke pencarian.</span>
        </div>
      </section>

      <section className="discover wrap" id="discover">
        <div className="section-heading">
          <div>
            <p className="eyebrow">PILIHAN MINGGU INI</p>
            <h2>Plans worth <span>leaving home for.</span></h2>
          </div>
          <Link className="text-link all-events" href="/events">
            Buka katalog lengkap
            <ArrowRight size={16} aria-hidden="true" />
          </Link>
        </div>
        <EventExplorer categories={categories} events={events} />
      </section>

      <ScrollReveal className="editorial wrap">
        <div id="how-it-works" style={{ display: "contents" }}>
        <div className="editorial-card">
          <div className="editorial-top">
            <span>THE RUANG WAY / 001</span>
            <ArrowUpRight size={18} aria-hidden="true" />
          </div>
          <div className="editorial-word">Make<br /><em>the</em> moment.</div>
          <div className="editorial-bottom">
            <span>Rencana datang dan pergi.<br />Ceritanya bertahan lebih lama.</span>
            <span aria-hidden="true">↗</span>
          </div>
        </div>

        <div className="editorial-copy">
          <p className="eyebrow">
            <span className="eyebrow-dot" aria-hidden="true" />
            SATU ALUR TERPADU
          </p>
          <h2>Less “we should”.<br /><span>More “remember when?”</span></h2>
          <p>
            Ruang menyatukan pencarian acara, pembelian tiket &amp; merchandise, dompet QR pribadi, dan validasi check-in per event dalam satu aplikasi.
          </p>
          <div className="editorial-points">
            <div>
              <span className="point-icon" aria-hidden="true"><Compass size={19} /></span>
              <span>
                <strong>Temukan acara yang pas</strong>
                <small>Saring berdasarkan kategori, kota, dan stok tiket yang tersedia.</small>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </div>
            <div>
              <span className="point-icon" aria-hidden="true"><Ticket size={19} /></span>
              <span>
                <strong>Masuk dengan satu QR unik</strong>
                <small>Hanya pemilik akun yang dapat melihat token; validasi satu kali di pintu masuk.</small>
              </span>
              <ArrowRight size={16} aria-hidden="true" />
            </div>
          </div>
          <Link className="button button-dark" href="/events">
            Mulai cari event
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        </div>
      </ScrollReveal>

      <ScrollReveal className="organizer wrap">
        <div id="organizers">
        <div className="organizer-line" />
        <p className="eyebrow">UNTUK PENYELENGGARA EVENT</p>
        <div className="organizer-row">
          <h2>You make the good stuff.<br /><span>We’ll help it find its people.</span></h2>
          <Link className="button button-outline" href="/organizer">
            Buka Dashboard Organizer
            <ArrowUpRight size={16} aria-hidden="true" />
          </Link>
        </div>
        </div>
      </ScrollReveal>
    </>
  );
}
