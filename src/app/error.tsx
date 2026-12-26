"use client";

import Link from "next/link";
import { AlertCircle } from "lucide-react";

export default function GlobalError({
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="ruang-page-narrow">
      <div className="ruang-empty" style={{ padding: "56px 28px" }}>
        <span className="ruang-empty-icon" style={{ color: "#991b1b", background: "#fef2f2", borderColor: "#fecaca" }} aria-hidden="true">
          <AlertCircle size={24} />
        </span>
        <p className="ruang-kicker" style={{ margin: "6px 0 0", color: "#991b1b" }}>Terjadi gangguan</p>
        <h1 className="ruang-title" style={{ fontSize: 28 }}>Tidak dapat memuat halaman</h1>
        <p style={{ margin: 0, maxWidth: 420, fontSize: 14, color: "#525c54", lineHeight: 1.6 }}>
          Terjadi kesalahan saat memproses permintaan ini. Silakan coba lagi atau kembali ke beranda.
        </p>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 10, justifyContent: "center", marginTop: 10 }}>
          <button type="button" onClick={() => reset()} className="ruang-btn ruang-btn-primary">
            Coba lagi
          </button>
          <Link href="/" className="ruang-btn ruang-btn-outline">Kembali ke Beranda</Link>
        </div>
      </div>
    </div>
  );
}
