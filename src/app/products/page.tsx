import Link from "next/link";
import { Package } from "lucide-react";
import { listProducts } from "@/lib/catalog";
import { idr } from "@/lib/core";
import { staggerDelayMs } from "@/lib/motion";
import { ProductBuy } from "@/components/CartClient";

export const dynamic = "force-dynamic";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const { cat = "" } = await searchParams;
  const products = listProducts();
  const cats = [...new Set(products.map((p) => p.category))];
  const list = products.filter((p) => !cat || p.category === cat);

  return (
    <div className="ruang-page">
      <header className="ruang-page-header">
        <div>
          <p className="ruang-kicker">Merchandise resmi</p>
          <h1 className="ruang-title">Merchandise &amp; <span>Produk</span></h1>
          <p className="ruang-subtitle">
            Produk resmi dari organizer. Dapat digabung dengan tiket dalam satu transaksi checkout.
          </p>
        </div>
        <span className="ruang-badge ruang-badge-neutral tabular-nums">
          {list.length} produk
        </span>
      </header>

      <form className="ruang-card" style={{ display: "flex", flexWrap: "wrap", gap: 10, padding: 14, marginBottom: 24, alignItems: "center" }}>
        <label style={{ minWidth: 200, flex: "0 1 280px" }}>
          <span className="sr-only">Filter kategori produk</span>
          <select name="cat" defaultValue={cat} className="ruang-select">
            <option value="">Semua kategori</option>
            {cats.map((c) => <option key={c} value={c}>{c}</option>)}
          </select>
        </label>
        <button type="submit" className="ruang-btn ruang-btn-primary">Filter</button>
        {cat && (
          <Link href="/products" className="ruang-btn ruang-btn-outline">Reset</Link>
        )}
      </form>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
        {list.map((p, index) => {
          const outOfStock = p.available <= 0;
          return (
            <article
              key={p.id}
              className="ruang-card kn-stagger-item"
              style={{ display: "flex", flexDirection: "column", ["--stagger-delay" as string]: `${staggerDelayMs(index, list.length)}ms` }}
            >
              <div
                style={{
                  height: 140,
                  borderRadius: 10,
                  background: "#f2f1e8",
                  border: "1px solid #d8d8ce",
                  display: "grid",
                  placeItems: "center",
                  fontSize: 54,
                  marginBottom: 14,
                }}
                aria-hidden="true"
              >
                {p.emoji}
              </div>
              <div>
                <span className="ruang-badge ruang-badge-warning">{p.category}</span>
                <h2 style={{ margin: "10px 0 6px", fontSize: 17, fontWeight: 700, color: "#1d2925" }}>{p.name}</h2>
                <p style={{ margin: 0, fontSize: 13, color: "#525c54", lineHeight: 1.55 }}>{p.desc}</p>
              </div>
              <div style={{ marginTop: "auto", paddingTop: 16 }}>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", paddingTop: 12, borderTop: "1px solid #d8d8ce", marginBottom: 12 }}>
                  <strong className="tabular-nums" style={{ fontSize: 17, color: "#1d2925" }}>{idr(p.price)}</strong>
                  <span className={`ruang-badge tabular-nums ${outOfStock ? "ruang-badge-danger" : "ruang-badge-neutral"}`}>
                    {outOfStock ? "Habis" : `Stok ${p.available.toLocaleString("id-ID")}`}
                  </span>
                </div>
                {outOfStock ? (
                  <button type="button" disabled className="ruang-btn ruang-btn-outline" style={{ width: "100%" }}>
                    Stok habis
                  </button>
                ) : (
                  <ProductBuy p={p} />
                )}
              </div>
            </article>
          );
        })}
      </div>

      {!list.length && (
        <div className="ruang-empty" style={{ marginTop: 24 }}>
          <span className="ruang-empty-icon" aria-hidden="true"><Package size={20} /></span>
          <strong style={{ fontSize: 16 }}>Belum ada produk di kategori ini</strong>
          <p style={{ margin: 0, fontSize: 14, color: "#525c54" }}>Pilih kategori lain untuk melihat merchandise yang tersedia.</p>
          <Link href="/products" className="ruang-btn ruang-btn-outline">Lihat semua produk</Link>
        </div>
      )}
    </div>
  );
}
