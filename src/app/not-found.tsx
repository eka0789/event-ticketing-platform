import Link from "next/link";
import { Compass } from "lucide-react";

export default function NotFound() {
  return (
    <div className="ruang-page-narrow">
      <div className="ruang-empty" style={{ padding: "56px 28px" }}>
        <span className="ruang-empty-icon" aria-hidden="true">
          <Compass size={24} />
        </span>
        <p className="ruang-kicker" style={{ margin: "6px 0 0" }}>404</p>
        <h1 className="ruang-title" style={{ fontSize: 28 }}>Halaman tidak ditemukan</h1>
        <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: "#525c54", lineHeight: 1.6 }}>
          Alamat yang Anda buka tidak tersedia atau sudah dipindahkan. Kembali ke beranda atau jelajahi daftar event terbaru.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", marginTop: 10 }}>
          <Link href="/" className="ruang-btn ruang-btn-primary">Kembali ke Beranda</Link>
          <Link href="/events" className="ruang-btn ruang-btn-outline">Jelajahi Event</Link>
        </div>
      </div>
    </div>
  );
}
