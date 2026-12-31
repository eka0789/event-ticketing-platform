export type EventItem = {
  id: string;
  title: string;
  category: string;
  date: string;
  place: string;
  price: string;
  tone: string;
  image: string;
  featured: boolean;
  slug?: string;
  remaining?: number;
  coverUrl?: string;
};

export function filterEvents(events: EventItem[], category: string, query: string): EventItem[] {
  const normalizedQuery = query.trim().toLocaleLowerCase();
  return events.filter((event) => {
    const inCategory = category === "All events" || event.category.toLocaleLowerCase() === category.toLocaleLowerCase();
    const searchableText = `${event.title} ${event.category} ${event.place}`.toLocaleLowerCase();
    return inCategory && searchableText.includes(normalizedQuery);
  });
}
