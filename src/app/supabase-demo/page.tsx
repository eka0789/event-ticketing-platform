import Link from "next/link";
import SupabaseWorkspaceDemo from "@/components/SupabaseWorkspaceDemo";

export const dynamic = "force-dynamic";

export default function SupabaseDemoPage() {
  return (
    <main className="wrap" style={{ paddingTop: 40, paddingBottom: 60 }}>
      <header style={{ marginBottom: 28 }}>
        <p
          style={{
            margin: "0 0 8px",
            fontSize: 12,
            fontWeight: 700,
            letterSpacing: "0.12em",
            textTransform: "uppercase",
            color: "#4f5951",
          }}
        >
          Integrasi Supabase
        </p>
        <h1 style={{ margin: "0 0 10px", fontSize: 32, lineHeight: 1.15 }}>
          Database, Auth, Storage, Realtime &amp; Edge Functions
        </h1>
        <p style={{ margin: 0, maxWidth: 680, fontSize: 14, color: "#4f5951", lineHeight: 1.6 }}>
          Halaman uji coba untuk memverifikasi kelima komponen Supabase pada
          proyek <code>event-ticketing-platform</code> tanpa mengganggu alur
          autentikasi dan checkout lokal (<code>ruang_session</code>).{" "}
          <Link href="/" style={{ textDecoration: "underline", fontWeight: 600 }}>
            Kembali ke beranda
          </Link>
        </p>
      </header>

      <SupabaseWorkspaceDemo />
    </main>
  );
}
