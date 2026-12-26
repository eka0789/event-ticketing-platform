import Link from "next/link";
import { ArrowLeft } from "lucide-react";
import SupabaseWorkspaceDemo from "@/components/SupabaseWorkspaceDemo";

export const dynamic = "force-dynamic";

export default function SupabaseDemoPage() {
  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Integrasi Supabase</p>
          <h1 className="ruang-title">Database, Auth, Storage, Realtime &amp; Edge Functions</h1>
          <p className="ruang-subtitle">
            Halaman uji coba untuk memverifikasi kelima komponen Supabase pada proyek{" "}
            <span className="ruang-code">event-ticketing-platform</span> tanpa mengganggu sesi lokal{" "}
            <span className="ruang-code">ruang_session</span>.
          </p>
        </div>
        <Link href="/" className="ruang-btn ruang-btn-outline ruang-btn-sm">
          <ArrowLeft size={14} aria-hidden="true" />
          Kembali ke beranda
        </Link>
      </header>

      <SupabaseWorkspaceDemo />
    </div>
  );
}
