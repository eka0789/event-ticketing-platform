"use client";
import { useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { idr } from "@/lib/core";

export type CartLine = { kind: "ticket" | "product"; refId: string; name: string; price: number; qty: number };
const KEY = "tiketku_cart";
export const loadCart = (): CartLine[] => { try { return JSON.parse(localStorage.getItem(KEY) ?? "[]"); } catch { return []; } };
export const saveCart = (c: CartLine[]) => localStorage.setItem(KEY, JSON.stringify(c));
export function addToCart(line: CartLine) {
  const cart = loadCart(); const ex = cart.find(c => c.refId === line.refId);
  if (ex) ex.qty = Math.min(10, ex.qty + line.qty); else cart.push(line);
  saveCart(cart);
}

export function QrImg({ value, size = 180 }: { value: string; size?: number }) {
  const [src, setSrc] = useState("");
  QRCode.toDataURL(value, { width: size, margin: 1 }).then(setSrc).catch(() => {});
  if (!src) return <div style={{ width: size, height: size }} className="bg-slate-100 animate-pulse rounded" />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="QR tiket" width={size} height={size} className="rounded bg-white p-1" />;
}

export function TicketPicker({ slug, title, tickets }: { slug: string; title?: string; tickets: { id: string; name: string; price: number; quota: number; sold: number; remaining?: number; desc: string }[] }) {
  const router = useRouter();
  return (
    <div className="space-y-3">
      {tickets.map(t => {
        const left = t.remaining ?? Math.max(0, t.quota - t.sold); const pct = Math.min(100, Math.round(t.sold / t.quota * 100));
        return (
          <div key={t.id} className="border rounded-2xl p-4 bg-white flex flex-wrap items-center gap-3 justify-between">
            <div><b>{t.name}</b><p className="text-sm text-slate-500">{t.desc}</p>
              <div className="w-48 h-2 bg-slate-100 rounded mt-2"><div className="h-2 bg-indigo-500 rounded" style={{ width: pct + "%" }} /></div>
              <p className="text-xs mt-1">{left > 0 ? `Sisa ${left} tiket` : "Habis"}</p></div>
            <div className="text-right"><b>{t.price === 0 ? "GRATIS" : idr(t.price)}</b><br />
              <button disabled={left <= 0} onClick={() => { addToCart({ kind: "ticket", refId: t.id, name: `${title ?? slug} - ${t.name}`, price: t.price, qty: 1 }); router.push("/checkout"); }}
                className="mt-1 bg-indigo-600 disabled:bg-slate-300 text-white px-4 py-2 rounded-full text-sm font-semibold">Beli</button></div>
          </div>); })}
    </div>
  );
}

export function ProductBuy({ p }: { p: { id: string; name: string; price: number } }) {
  const router = useRouter();
  return <button onClick={() => { addToCart({ kind: "product", refId: p.id, name: p.name, price: p.price, qty: 1 }); router.push("/checkout"); }} className="bg-slate-900 text-white px-4 py-2 rounded-full text-sm font-semibold hover:bg-indigo-600">+ Keranjang</button>;
}
