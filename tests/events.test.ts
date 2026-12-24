import { describe, expect, it } from "vitest";
import { filterEvents, type EventItem } from "../src/lib/events";

const events: EventItem[] = [
  { id: "01", title: "The Jakarta Sessions", category: "MUSIC", date: "24 AUG", place: "M Bloc Space, Jakarta", price: "Rp 185.000", tone: "sunset", image: "JKT", featured: true },
  { id: "02", title: "Afterhours / Vol. 04", category: "NIGHTLIFE", date: "30 AUG", place: "Kuningan City, Jakarta", price: "Rp 120.000", tone: "night", image: "AH", featured: false },
  { id: "03", title: "Sunda on the Table", category: "FOOD & DRINK", date: "06 SEP", place: "Taman Ismail Marzuki", price: "Rp 95.000", tone: "lime", image: "SOT", featured: false },
];

describe("filterEvents", () => {
  it("returns all events when no filters are selected", () => {
    expect(filterEvents(events, "All events", "")).toHaveLength(3);
  });

  it("matches category without case sensitivity", () => {
    expect(filterEvents(events, "music", "").map((event) => event.id)).toEqual(["01"]);
  });

  it("searches title, category, and location without case sensitivity", () => {
    expect(filterEvents(events, "All events", "  JAKARTA ").map((event) => event.id)).toEqual(["01", "02"]);
  });

  it("combines category and search filters", () => {
    expect(filterEvents(events, "Nightlife", "kuningan").map((event) => event.id)).toEqual(["02"]);
    expect(filterEvents(events, "Nightlife", "M Bloc")).toEqual([]);
  });
});
