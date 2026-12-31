"use client";

import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, Heart, MapPin, Search } from "lucide-react";
import { filterEvents, type EventItem } from "@/lib/events";
import { animatePop, morphRect, staggerDelayMs } from "@/lib/motion";

export function EventExplorer({ categories, events }: { categories: string[]; events: EventItem[] }) {
  const [activeCategory, setActiveCategory] = useState("All events");
  const [saved, setSaved] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  const trackRef = useRef<HTMLDivElement | null>(null);
  const pillRef = useRef<HTMLSpanElement | null>(null);
  const pillReadyRef = useRef(false);
  const gridRef = useRef<HTMLDivElement | null>(null);
  const prevRectsRef = useRef<Map<string, DOMRect>>(new Map());
  const firstFilterRef = useRef(true);

  useEffect(() => {
    function onSearch(event: Event) {
      const custom = event as CustomEvent<string>;
      captureRects();
      setQuery(custom.detail);
    }
    window.addEventListener("ruang:search", onSearch);
    return () => window.removeEventListener("ruang:search", onSearch);
  }, []);

  const visibleEvents = useMemo(() => filterEvents(events, activeCategory, query), [activeCategory, events, query]);

  const positionPill = useCallback((instant: boolean) => {
    const track = trackRef.current;
    const pill = pillRef.current;
    if (!track || !pill) return;
    const activeBtn = track.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if (!activeBtn) return;
    const totalW = Math.max(track.scrollWidth, track.clientWidth);
    const left = activeBtn.offsetLeft;
    const right = Math.max(0, totalW - (left + activeBtn.offsetWidth));
    const clip = `inset(0 ${right}px 0 ${left}px round 8px)`;
    pill.style.width = `${totalW}px`;
    if (instant) {
      pill.style.transition = "none";
      pill.style.clipPath = clip;
      pill.setAttribute("data-ready", "true");
      track.setAttribute("data-indicator-ready", "true");
      void pill.offsetWidth;
      pill.style.transition = "";
    } else {
      pill.style.clipPath = clip;
      pill.setAttribute("data-ready", "true");
      track.setAttribute("data-indicator-ready", "true");
    }
  }, []);

  useLayoutEffect(() => {
    positionPill(!pillReadyRef.current);
    pillReadyRef.current = true;
  }, [activeCategory, positionPill]);

  useEffect(() => {
    const onResize = () => positionPill(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [positionPill]);

  function captureRects() {
    const grid = gridRef.current;
    if (!grid) return;
    const next = new Map<string, DOMRect>();
    grid.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((el) => {
      const id = el.dataset.flipId;
      if (id) next.set(id, el.getBoundingClientRect());
    });
    prevRectsRef.current = next;
  }

  useLayoutEffect(() => {
    if (firstFilterRef.current) {
      firstFilterRef.current = false;
      return;
    }
    const grid = gridRef.current;
    if (!grid) return;
    const prev = prevRectsRef.current;
    grid.querySelectorAll<HTMLElement>("[data-flip-id]").forEach((el) => {
      const id = el.dataset.flipId;
      if (!id) return;
      const before = prev.get(id);
      if (before) morphRect(el, before);
    });
  }, [visibleEvents]);

  function selectCategory(category: string) {
    if (category === activeCategory) return;
    captureRects();
    setActiveCategory(category);
  }

  function toggleSaved(id: string, buttonEl: HTMLButtonElement | null) {
    animatePop(buttonEl);
    setSaved((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  return (
    <>
      <div
        ref={trackRef}
        className="kn-pill-track"
        role="group"
        aria-label="Filter event berdasarkan kategori"
        data-indicator-ready="false"
      >
        <span ref={pillRef} className="kn-pill-indicator" aria-hidden="true" data-ready="false" />
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            className={`category-chip ${activeCategory === category ? "active" : ""}`}
            aria-pressed={activeCategory === category}
            onClick={() => selectCategory(category)}
          >
            {category}
          </button>
        ))}
      </div>

      <div ref={gridRef} className="event-grid" id="event-list">
        {visibleEvents.map((event, index) => {
          const isSaved = saved.includes(event.id);
          return (
            <article
              className="event-card kn-stagger-item"
              data-flip-id={event.id}
              key={event.id}
              style={{ ["--stagger-delay" as string]: `${staggerDelayMs(index, visibleEvents.length)}ms` }}
            >
              <div
                className={`event-art event-${event.tone}`}
                style={event.coverUrl ? { backgroundImage: `linear-gradient(180deg, rgba(20,29,25,0.18), rgba(20,29,25,0.52)), url("${event.coverUrl}")`, backgroundSize: "cover", backgroundPosition: "center" } : undefined}
              >
                <span className="event-index" style={event.coverUrl ? { color: "#f7f6f0" } : undefined}>NO. {event.id}</span>
                {!event.coverUrl && <span className="event-monogram">{event.image}</span>}
                {!event.coverUrl && (
                  <span className="event-ornament" aria-hidden="true">
                    {event.tone === "sunset" ? "✳" : event.tone === "night" ? "◉" : event.tone === "lime" ? "✺" : "✳"}
                  </span>
                )}
                {event.featured && <span className="featured-badge">PILIHAN RUANG</span>}
                <button
                  type="button"
                  className={`save-button ${isSaved ? "saved" : ""}`}
                  aria-label={isSaved ? `Hapus ${event.title} dari daftar simpan` : `Simpan ${event.title}`}
                  aria-pressed={isSaved}
                  onClick={(e) => toggleSaved(event.id, e.currentTarget)}
                >
                  <Heart size={17} fill={isSaved ? "currentColor" : "none"} aria-hidden="true" />
                </button>
              </div>
              <div className="event-details">
                <div className="event-category" style={{ display: "flex", justifyContent: "space-between", gap: 6 }}>
                  <span>{event.category}</span>
                  {typeof event.remaining === "number" && (
                    <span className="tabular-nums" style={{ color: "#525c54", fontWeight: 600 }}>
                      Sisa {event.remaining}
                    </span>
                  )}
                </div>
                <h3>{event.title}</h3>
                <div className="event-meta">
                  <span><CalendarDays size={14} aria-hidden="true" />{event.date}</span>
                  <span><MapPin size={14} aria-hidden="true" />{event.place}</span>
                </div>
                <div className="event-card-foot">
                  <span>Mulai <strong className="tabular-nums">{event.price}</strong></span>
                  <Link
                    href={event.slug ? `/events/${event.slug}` : `/events?q=${encodeURIComponent(event.category.toLowerCase())}`}
                    className="event-open"
                    aria-label={`Lihat tiket untuk ${event.title}`}
                  >
                    <ArrowUpRight size={17} aria-hidden="true" />
                  </Link>
                </div>
              </div>
            </article>
          );
        })}
      </div>

      {visibleEvents.length === 0 && (
        <div className="empty-events kn-surface-enter">
          <strong>Belum ada event yang cocok dengan pencarian ini.</strong>
          <span>Coba reset filter kategori atau hapus kata kunci pencarian.</span>
          <button
            type="button"
            onClick={() => {
              captureRects();
              setActiveCategory("All events");
              window.dispatchEvent(new CustomEvent("ruang:search", { detail: "" }));
            }}
          >
            Tampilkan semua event
          </button>
        </div>
      )}

      <div className="events-note">
        <span><span className="live-dot" aria-hidden="true" /> Menampilkan {visibleEvents.length} dari {events.length} event sorotan</span>
        <span>{saved.length ? `${saved.length} event disimpan sementara` : "Klik ikon hati untuk menyimpan pilihan."}</span>
      </div>
    </>
  );
}

export function EventSearchPanel() {
  const [value, setValue] = useState("");
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    function focusSearch(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        inputRef.current?.focus();
      }
    }
    window.addEventListener("keydown", focusSearch);
    return () => window.removeEventListener("keydown", focusSearch);
  }, []);

  function search(next: string) {
    setValue(next);
    window.dispatchEvent(new CustomEvent("ruang:search", { detail: next }));
  }

  return (
    <div className="search-card">
      <div className="search-title">
        <span className="search-icon" aria-hidden="true"><Search size={18} /></span>
        <div>
          <strong>Mau cari suasana apa?</strong>
          <span>Filter daftar sorotan di bawah.</span>
        </div>
      </div>
      <label className="search-input">
        <span className="sr-only">Cari event</span>
        <Search size={17} aria-hidden="true" />
        <input
          ref={inputRef}
          value={value}
          onChange={(event) => search(event.target.value)}
          placeholder="Contoh: Music, Jakarta, Art"
        />
        <kbd aria-hidden="true">Ctrl+K</kbd>
      </label>
      <div className="location-label" aria-label="Lokasi sorotan saat ini">
        <MapPin size={16} aria-hidden="true" />
        <span>Jakarta, Indonesia</span>
      </div>
      <a className="button button-green search-submit" href="#event-list">
        Lihat hasil
        <ArrowRight size={16} aria-hidden="true" />
      </a>
    </div>
  );
}
