import Link from "next/link";
import { ArrowDown, ArrowRight, ArrowUpRight, Compass, Menu, Sparkles, Ticket } from "lucide-react";
import { EventExplorer, EventSearchPanel } from "./ui/event-explorer";

const events = [
  { id: "01", title: "The Jakarta Sessions", category: "MUSIC", date: "24 AUG · 19:00", place: "M Bloc Space, Jakarta", price: "Rp 185.000", tone: "sunset", image: "JKT", featured: true },
  { id: "02", title: "Afterhours / Vol. 04", category: "NIGHTLIFE", date: "30 AUG · 21:00", place: "Kuningan City, Jakarta", price: "Rp 120.000", tone: "night", image: "AH", featured: false },
  { id: "03", title: "Sunda on the Table", category: "FOOD & DRINK", date: "06 SEP · 11:00", place: "Taman Ismail Marzuki", price: "Rp 95.000", tone: "lime", image: "SOT", featured: false },
  { id: "04", title: "Good Things Take Time", category: "ART & CULTURE", date: "13 SEP · 10:00", place: "Dia.Lo.Gue, Kemang", price: "Rp 75.000", tone: "blue", image: "GTT", featured: false },
];

const categories = ["All events", "Music", "Art & culture", "Food & drink", "Nightlife", "Community"];

export default function Home() {
  return (
    <main>
      <div className="announcement"><Sparkles size={14} /> GOOD PLANS, GOOD PEOPLE. <span>Find your next thing.</span> <ArrowRight size={14} /></div>
      <header className="nav wrap">
        <Link className="brand" href="/" aria-label="Ruang home"><span className="brand-mark">r.</span>ruang<span className="brand-period">/</span></Link>
        <nav className="nav-links" aria-label="Main navigation"><a href="#discover">Discover</a><a href="#how-it-works">How it works</a><a href="#organizers">For organizers</a></nav>
        <div className="nav-actions"><details className="mobile-menu"><summary aria-label="Open menu"><Menu size={20} /></summary><div className="mobile-panel"><a href="#discover">Discover</a><a href="#how-it-works">How it works</a><a href="#organizers">For organizers</a><a href="#sign-in">Sign in</a></div></details><Link className="login-link" href="#sign-in">Sign in</Link><Link className="button button-dark button-small" href="#discover">Find an event <ArrowUpRight size={15} /></Link></div>
      </header>

      <section className="hero wrap">
        <div className="hero-copy"><p className="eyebrow"><span className="eyebrow-dot" /> YOUR CITY, IN GOOD COMPANY</p><h1>Make room<br />for <span>something</span><br />good.</h1><p className="hero-description">A little more living, a little less scrolling. Find your people at the things happening around you.</p><a className="text-link" href="#discover">Explore what’s on <ArrowDown size={16} /></a><div className="hero-note"><span className="note-avatars"><i>R</i><i>A</i><i>M</i></span><span>Good company is<br /><strong>closer than you think.</strong></span></div></div>
        <div className="hero-art" aria-label="Illustration for discovering local events"><div className="art-sun" /><div className="art-orbit orbit-one" /><div className="art-orbit orbit-two" /><div className="art-label label-top"><span>THE WEEKEND,</span><strong>well spent.</strong></div><div className="art-sticker"><span>OUT<br />THERE</span><ArrowUpRight size={20} /></div><div className="art-ticket"><span className="ticket-notch left" /><span className="ticket-notch right" /><span className="ticket-kicker">A GOOD PLAN</span><strong>See you<br />out there.</strong><span className="ticket-rule" /><span className="ticket-meta"><span>JAKARTA, ID</span><span>ANY DAY →</span></span></div><div className="art-flower flower-one">✳</div><div className="art-flower flower-two">✳</div><div className="art-caption"><span>01 / 04</span><span>JAKARTA · ID</span></div></div>
      </section>

      <section className="search-section wrap" aria-label="Search events"><EventSearchPanel /><div className="search-foot"><span><span className="live-dot" /> A few good things, right around the corner</span><span>Made for real life, right here.</span></div></section>

      <section className="discover wrap" id="discover"><div className="section-heading"><div><p className="eyebrow">A GOOD PLACE TO START</p><h2>Plans worth <span>leaving home for.</span></h2></div><Link className="text-link all-events" href="#event-list">See all events <ArrowRight size={16} /></Link></div><EventExplorer categories={categories} events={events} /></section>

      <section className="editorial wrap" id="how-it-works"><div className="editorial-card"><div className="editorial-top"><span>THE RUANG WAY / 001</span><ArrowUpRight size={18} /></div><div className="editorial-word">Make<br /><em>the</em> moment.</div><div className="editorial-bottom"><span>Plans come and go.<br />The stories stick around.</span><span className="editorial-squiggle">↗</span></div></div><div className="editorial-copy"><p className="eyebrow"><span className="eyebrow-dot" /> A LITTLE MORE HUMAN</p><h2>Less “we should”.<br /><span>More “remember when?”</span></h2><p>Ruang brings the good stuff in your city together, so making a plan is the easy part. Pick a thing. Bring your people. Let the rest happen.</p><div className="editorial-points"><div><span className="point-icon"><Compass size={19} /></span><span><strong>Find your kind of thing</strong><small>Small hangs, big nights, new corners of town.</small></span><ArrowRight size={16} /></div><div><span className="point-icon"><Ticket size={19} /></span><span><strong>Get in, without the fuss</strong><small>Your plans and tickets, all in one place.</small></span><ArrowRight size={16} /></div></div><Link className="button button-dark" href="#discover">Find your next thing <ArrowUpRight size={15} /></Link></div></section>

      <section className="organizer wrap" id="organizers"><div className="organizer-line" /><p className="eyebrow">FOR THE PEOPLE MAKING IT HAPPEN</p><div className="organizer-row"><h2>You make the good stuff.<br /><span>We’ll help it find its people.</span></h2><Link className="button button-outline" href="mailto:hello@ruang.events">Meet Ruang for organizers <ArrowUpRight size={15} /></Link></div></section>

      <footer className="footer wrap"><Link className="brand" href="/" aria-label="Ruang home"><span className="brand-mark">r.</span>ruang<span className="brand-period">/</span></Link><span>More living, together. © 2026 Ruang.</span><div><Link href="/events">Beli Tiket</Link><Link href="/products">Merchandise</Link><Link href="/tickets">Dompet Tiket</Link><Link href="/organizer">Organizer</Link><Link href="/admin">Admin</Link><Link href="/checkin">Check-in</Link></div></footer>
    </main>
  );
}
