export type TicketType = { id: string; name: string; price: number; quota: number; sold: number; desc: string };
export type EventItem = { slug: string; title: string; category: string; city: string; venue: string; date: string; emoji: string; color: string; desc: string; organizer: string; rating: number; attendees: number; tickets: TicketType[] };
export type Product = { id: string; name: string; category: string; price: number; stock: number; emoji: string; desc: string };

export const EVENTS: EventItem[] = [
  { slug: "jakarta-tech-summit-2026", title: "Jakarta Tech Summit 2026", category: "Konferensi", city: "Jakarta", venue: "Jakarta Convention Center", date: "2026-09-18", emoji: "🚀", color: "from-indigo-600 to-fuchsia-600", desc: "Konferensi teknologi terbesar: AI, cloud, dan product leadership dengan 40+ pembicara dari perusahaan global.", organizer: "AktifKoding Events", rating: 4.9, attendees: 2400, tickets: [
    { id: "jts-reg", name: "Regular", price: 350000, quota: 1500, sold: 1120, desc: "Semua sesi + sertifikat" },
    { id: "jts-vip", name: "VIP", price: 950000, quota: 300, sold: 241, desc: "Fast track, lounge, materi eksklusif" },
    { id: "jts-eb", name: "Early Bird", price: 225000, quota: 500, sold: 500, desc: "Habis" },
  ]},
  { slug: "nusantara-music-fest", title: "Nusantara Music Fest", category: "Musik", city: "Bandung", venue: "Lapangan Gasibu", date: "2026-10-03", emoji: "🎸", color: "from-rose-500 to-orange-500", desc: "24 musisi Indonesia dalam satu panggung: pop, rock, hingga elektronik matahari terbenam.", organizer: "NusaLive", rating: 4.8, attendees: 5800, tickets: [
    { id: "nmf-reg", name: "Festival Regular", price: 275000, quota: 4000, sold: 2910, desc: "Area festival" },
    { id: "nmf-vvip", name: "VVIP", price: 1450000, quota: 200, sold: 196, desc: "Panggung depan + minuman + meet & greet" },
  ]},
  { slug: "workshop-nextjs-masterclass", title: "Next.js Masterclass: Production App", category: "Workshop", city: "Online", venue: "Zoom + Recording", date: "2026-08-22", emoji: "⚛️", color: "from-slate-900 to-indigo-800", desc: "Workshop hands-on 2 hari membangun aplikasi produksi Next.js: SSR, auth, pembayaran, dan deployment.", organizer: "AktifKoding Academy", rating: 5.0, attendees: 640, tickets: [
    { id: "ws-reg", name: "Regular Online", price: 499000, quota: 800, sold: 633, desc: "Live + recording selamanya" },
    { id: "ws-student", name: "Student", price: 199000, quota: 200, sold: 154, desc: "Dengan kartu mahasiswa" },
  ]},
  { slug: "jakarta-food-festival", title: "Jakarta Food Festival", category: "Kuliner", city: "Jakarta", venue: "SMESCO Indonesia", date: "2026-09-05", emoji: "🍜", color: "from-amber-500 to-red-500", desc: "120+ stan kuliner Nusantara dan internasional, demo chef, dan lomba makan pedas.", organizer: "Rasa Events", rating: 4.7, attendees: 3200, tickets: [
    { id: "jff-free", name: "Free Entry", price: 0, quota: 3000, sold: 2104, desc: "Gratis, daftar dulu" },
    { id: "jff-group", name: "Group Package 4", price: 400000, quota: 400, sold: 188, desc: "4 tiket + voucher makan Rp100rb" },
  ]},
  { slug: "surabaya-marathon-2026", title: "Surabaya Marathon 2026", category: "Olahraga", city: "Surabaya", venue: "Tunjungan Plaza", date: "2026-11-15", emoji: "🏃", color: "from-emerald-500 to-teal-600", desc: "Kategori 5K, 10K, half dan full marathon menyusuri jantung kota Surabaya saat matahari terbit.", organizer: "RunID", rating: 4.8, attendees: 4500, tickets: [
    { id: "sby-5k", name: "5K Fun Run", price: 150000, quota: 2000, sold: 1430, desc: "Jersey + medali finisher" },
    { id: "sby-fm", name: "Full Marathon", price: 650000, quota: 600, sold: 412, desc: "Cut-off 7 jam, jersey premium" },
  ]},
  { slug: "bali-digital-nomad-meetup", title: "Bali Digital Nomad Meetup", category: "Komunitas", city: "Bali", venue: "Dojo Bali, Canggu", date: "2026-08-30", emoji: "🌴", color: "from-cyan-500 to-blue-600", desc: "Networking mingguan untuk remote worker: demo produk, lightning talk, dan kopi Bali.", organizer: "Nomad Collective", rating: 4.6, attendees: 180, tickets: [
    { id: "bdn-reg", name: "Regular", price: 75000, quota: 250, sold: 131, desc: "Termasuk 1 minuman" },
  ]},
];

export const PRODUCTS: Product[] = [
  { id: "p1", name: "Kaos Jakarta Tech Summit 2026", category: "Merchandise", price: 199000, stock: 340, emoji: "👕", desc: "Cotton combed 24s, sablon DTF premium." },
  { id: "p2", name: "Lanyard + ID Card Holder", category: "Aksesoris", price: 45000, stock: 1200, emoji: "🪪", desc: "Untuk semua event AktifKoding." },
  { id: "p3", name: "Tumbler Nusantara Fest", category: "Merchandise", price: 175000, stock: 210, emoji: "🥤", desc: "Stainless 500ml, tahan panas 8 jam." },
  { id: "p4", name: "Merch Pack Early Supporter", category: "Paket", price: 349000, stock: 75, emoji: "🎁", desc: "Kaos + tumbler + stiker pack edisi terbatas." },
  { id: "p5", name: "Buku: Jago Next.js Produksi", category: "Digital", price: 129000, stock: 9999, emoji: "📘", desc: "E-book 280 halaman + repo contoh." },
  { id: "p6", name: "Hoodie RunID Marathon", category: "Merchandise", price: 299000, stock: 160, emoji: "🧥", desc: "Fleece hangat untuk pagi hari." },
];

export const COUPONS: Record<string, { kind: "percent" | "fixed"; value: number; maxDiscount?: number }> = {
  HEMAT10: { kind: "percent", value: 10, maxDiscount: 100000 },
  WELCOME50: { kind: "fixed", value: 50000 },
};
export const remaining = (t: TicketType) => Math.max(0, t.quota - t.sold);
