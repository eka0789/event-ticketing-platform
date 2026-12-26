import type { Metadata } from "next";
import { AppShell } from "@/components/AppShell";
import "./globals.css";

export const metadata: Metadata = {
  title: "Ruang: Make room for something good",
  description: "Temukan event lokal, beli tiket resmi dengan QR terverifikasi, dan kelola acara dari satu tempat.",
  applicationName: "Ruang",
  openGraph: {
    title: "Ruang: Make room for something good",
    description: "Find your people at the things happening around you.",
    type: "website",
    locale: "id_ID",
  },
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="id">
      <body>
        <AppShell>{children}</AppShell>
      </body>
    </html>
  );
}
