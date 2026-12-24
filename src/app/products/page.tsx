import { listProducts } from "@/lib/catalog";
import { idr } from "@/lib/core";
import { ProductBuy } from "@/components/CartClient";

export const dynamic = "force-dynamic";

export default async function ProductsPage({ searchParams }: { searchParams: Promise<{ cat?: string }> }) {
  const { cat = "" } = await searchParams;
  const products = listProducts();
  const cats = [...new Set(products.map((p) => p.category))];
  const list = products.filter((p) => !cat || p.category === cat);
  return (
    <div className="mx-auto max-w-7xl px-4 py-10">
      <h1 className="text-3xl font-extrabold">Merchandise & Produk</h1>
      <p className="text-slate-500 mt-1">Resmi dari organizer. Bisa dibeli bersama tiket dalam satu checkout.</p>
      <form className="mt-5 flex gap-2">
        <select name="cat" defaultValue={cat} className="border bg-white rounded-full px-3 py-2"><option value="">Semua kategori</option>{cats.map((c) => <option key={c}>{c}</option>)}</select>
        <button className="bg-indigo-600 text-white px-5 py-2 rounded-full font-semibold">Filter</button>
      </form>
      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5 mt-6">
        {list.map((p) => (
          <div key={p.id} className="bg-white border rounded-3xl p-6">
            <div className="text-6xl text-center">{p.emoji}</div>
            <span className="text-xs font-bold bg-amber-50 text-amber-700 px-2 py-1 rounded-full mt-3 inline-block">{p.category}</span>
            <h3 className="font-bold mt-2">{p.name}</h3><p className="text-sm text-slate-500">{p.desc}</p>
            <div className="flex justify-between items-center mt-4"><b className="text-indigo-600">{idr(p.price)}</b><span className="text-xs text-slate-500">Stok {p.available.toLocaleString("id-ID")}</span></div>
            <div className="mt-3">{p.available > 0 ? <ProductBuy p={p} /> : <span className="text-sm text-slate-400 font-semibold">Stok habis</span>}</div>
          </div>))}
      </div>
    </div>
  );
}
