"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { ArrowRight, ArrowUpRight, CalendarDays, Heart, MapPin, Search } from "lucide-react";
import { filterEvents, type EventItem } from "@/lib/events";

export function EventExplorer({ categories, events }: { categories: string[]; events: EventItem[] }) {
  const [activeCategory, setActiveCategory] = useState("All events");
  const [saved, setSaved] = useState<string[]>([]);
  const [query, setQuery] = useState("");

  useEffect(() => {
    function onSearch(event: Event) {
      const custom = event as CustomEvent<string>;
      setQuery(custom.detail);
    }
    window.addEventListener("ruang:search", onSearch);
    return () => window.removeEventListener("ruang:search", onSearch);
  }, []);

  const visibleEvents = useMemo(() => filterEvents(events, activeCategory, query), [activeCategory, events, query]);

  function toggleSaved(id: string) {
    setSaved((current) => current.includes(id) ? current.filter((item) => item !== id) : [...current, id]);
  }

  return (
    <>
      <div className="category-list" role="group" aria-label="Filter event berdasarkan kategori">
        {categories.map((category) => (
          <button
            key={category}
            type="button"
            className={`category-chip ${activeCategory === category ? "active" : ""}`}
            aria-pressed={activeCategory === category}
            onClick={() => setActiveCategory(category)}
          >
            {category}
          </button>
        ))}
      </div>

      <div className="event-grid" id="event-list">
        {visibleEvents.map((event) => {
          const isSaved = saved.includes(event.id);
          return (
            <article className="event-card ruang-reveal" key={event.id}>
              <div className={`event-art event-${event.tone}`}>
                <span className="event-index">NO. {event.id}</span>
                <span className="event-monogram">{event.image}</span>
                <span className="event-ornament" aria-hidden="true">
                  {event.tone === "sunset" ? "✳" : event.tone === "night" ? "◉" : event.tone === "lime" ? "✺" : "✳"}
                </span>
                {event.featured && <span className="featured-badge">PILIHAN RUANG</span>}
                <button
                  type="button"
                  className={`save-button ${isSaved ? "saved" : ""}`}
                  aria-label={isSaved ? `Hapus ${event.title} dari daftar simpan` : `Simpan ${event.title}`}
                  aria-pressed={isSaved}
                  onClick={() => toggleSaved(event.id)}
                >
                  <Heart size={17} fill={isSaved ? "currentColor" : "none"} aria-hidden="true" />
                </button>
              </div>
              <div className="event-details">
                <div className="event-category">{event.category}</div>
                <h3>{event.title}</h3>
                <div className="event-meta">
                  <span><CalendarDays size={14} aria-hidden="true" />{event.date}</span>
                  <span><MapPin size={14} aria-hidden="true" />{event.place}</span>
                </div>
                <div className="event-card-foot">
                  <span>Mulai <strong className="tabular-nums">{event.price}</strong></span>
                  <Link
                    href={`/events?q=${encodeURIComponent(event.category.toLowerCase())}`}
                    className="event-open"
                    aria-label={`Lihat tiket kategori ${event.category} untuk ${event.title}`}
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
        <div className="empty-events">
          <strong>Belum ada event yang cocok dengan pencarian ini.</strong>
          <span>Coba reset filter kategori atau hapus kata kunci pencarian.</span>
          <button
            type="button"
            onClick={() => {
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
