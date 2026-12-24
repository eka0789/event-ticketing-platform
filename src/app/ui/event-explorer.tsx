"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { ArrowRight, ArrowUpRight, CalendarDays, ChevronDown, Heart, MapPin, Search } from "lucide-react";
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

  return <>
    <div className="category-list" role="group" aria-label="Filter events by category">{categories.map((category) => <button key={category} className={`category-chip ${activeCategory === category ? "active" : ""}`} aria-pressed={activeCategory === category} onClick={() => setActiveCategory(category)}>{category}</button>)}</div>
    <div className="event-grid" id="event-list">{visibleEvents.map((event) => <article className="event-card" key={event.id}>
      <div className={`event-art event-${event.tone}`}><span className="event-index">NO. {event.id}</span><span className="event-monogram">{event.image}</span><span className="event-ornament" aria-hidden="true">{event.tone === "sunset" ? "✳" : event.tone === "night" ? "◉" : event.tone === "lime" ? "✺" : "✳"}</span>
        {event.featured && <span className="featured-badge">A RUANG PICK <span>✳</span></span>}
        <button className={`save-button ${saved.includes(event.id) ? "saved" : ""}`} aria-label={saved.includes(event.id) ? `Remove ${event.title} from saved events` : `Save ${event.title}`} aria-pressed={saved.includes(event.id)} onClick={() => toggleSaved(event.id)}><Heart size={17} fill={saved.includes(event.id) ? "currentColor" : "none"} /></button>
      </div>
      <div className="event-details"><div className="event-category">{event.category}</div><h3>{event.title}</h3><div className="event-meta"><span><CalendarDays size={14} />{event.date}</span><span><MapPin size={14} />{event.place}</span></div><div className="event-card-foot"><span>From <strong>{event.price}</strong></span><button className="event-open" aria-label={`Explore ${event.title}`}><ArrowUpRight size={17} /></button></div></div>
    </article>)}</div>
    {visibleEvents.length === 0 && <div className="empty-events"><span>✳</span><strong>No plans match that search just yet.</strong><button onClick={() => { setActiveCategory("All events"); window.dispatchEvent(new CustomEvent("ruang:search", { detail: "" })); }}>See everything instead</button></div>}
    <div className="events-note"><span><span className="live-dot" /> A little something for everyone</span><span>{saved.length ? `${saved.length} ${saved.length === 1 ? "plan" : "plans"} saved` : "Good days start with a good plan."}</span></div>
  </>;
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
  return <div className="search-card"><div className="search-title"><span className="search-icon"><Search size={19} /></span><div><strong>What are you in the mood for?</strong><span>Find a plan that feels like you.</span></div></div><label className="search-input"><span className="sr-only">Search events</span><Search size={18} /><input ref={inputRef} value={value} onChange={(event) => search(event.target.value)} placeholder="Try ‘live music’ or ‘Sunday market’" /><kbd>⌘ K</kbd></label><div className="location-select"><MapPin size={17} /><span>Jakarta, Indonesia</span><ChevronDown size={15} /></div><a className="button button-green search-submit" href="#event-list">Explore <ArrowRight size={16} /></a></div>;
}
