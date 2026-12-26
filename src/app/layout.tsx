import type { Metadata } from "next";
import Link from "next/link";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ruang — Make room for something good",
  description: "Find good things happening around you. Discover local events and make plans with your people.",
  applicationName: "Ruang",
  openGraph: {
    title: "Ruang — Make room for something good",
    description: "Find your people at the things happening around you.",
    type: "website",
    locale: "id_ID",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>{children}
        <nav aria-label="Navigasi aplikasi" style={{ display: "flex", flexWrap: "wrap", gap: 14, justifyContent: "center", padding: "14px 16px", borderTop: "1px solid #deded5", fontSize: 13, fontWeight: 600 }}>
          <Link href="/">Beranda</Link><Link href="/events">Event</Link><Link href="/products">Merchandise</Link><Link href="/checkout">Checkout</Link><Link href="/tickets">Dompet Tiket</Link><Link href="/checkin">Check-in</Link><Link href="/organizer">Organizer</Link><Link href="/admin">Admin</Link><Link href="/supabase-demo">Supabase</Link><Link href="/sign-in">Masuk</Link><Link href="/sign-up">Daftar</Link>
        </nav>
      </body>
    </html>
  );
}
