"use client";

import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import QRCode from "qrcode";
import { ShoppingBag, Ticket } from "lucide-react";
import { idr } from "@/lib/core";

export type CartLine = { kind: "ticket" | "product"; refId: string; name: string; price: number; qty: number };
const KEY = "tiketku_cart";
export const loadCart = (): CartLine[] => {
  try {
    const parsed = JSON.parse(localStorage.getItem(KEY) ?? "[]");
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
};
export const saveCart = (c: CartLine[]) => {
  localStorage.setItem(KEY, JSON.stringify(c));
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("ruang:cart-updated"));
  }
};
export function addToCart(line: CartLine) {
  const cart = loadCart();
  const ex = cart.find((c) => c.kind === line.kind && c.refId === line.refId);
  if (ex) ex.qty = Math.min(10, ex.qty + line.qty);
  else cart.push(line);
  saveCart(cart);
}

export function QrImg({ value, size = 180 }: { value: string; size?: number }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    let active = true;
    QRCode.toDataURL(value, { width: size, margin: 1 })
      .then((url) => {
        if (active) setSrc(url);
      })
      .catch(() => {
        if (active) setSrc("");
      });
    return () => {
      active = false;
    };
  }, [value, size]);

  if (!src) {
    return (
      <div
        style={{ width: size, height: size }}
        className="ruang-skeleton"
        role="status"
        aria-label="Menyiapkan kode QR"
      />
    );
  }
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt="Kode QR tiket" width={size} height={size} style={{ borderRadius: 8, background: "#ffffff", padding: 6, border: "1px solid #d8d8ce" }} />;
}

export function TicketPicker({
  slug,
  title,
  tickets,
}: {
  slug: string;
  title?: string;
  tickets: { id: string; name: string; price: number; quota: number; sold: number; remaining?: number; desc: string }[];
}) {
  const router = useRouter();
  return (
    <div style={{ display: "grid", gap: 12 }}>
      {tickets.map((t) => {
        const left = t.remaining ?? Math.max(0, t.quota - t.sold);
        const pct = t.quota > 0 ? Math.min(100, Math.round((t.sold / t.quota) * 100)) : 0;
        const soldOut = left <= 0;
        return (
          <article key={t.id} className="ruang-card" style={{ padding: 18 }}>
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "flex-start", justifyContent: "space-between", gap: 12 }}>
              <div style={{ flex: "1 1 180px", minWidth: 0 }}>
                <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap" }}>
                  <h3 style={{ margin: 0, fontSize: 16, fontWeight: 700, color: "#1d2925" }}>{t.name}</h3>
                  {soldOut ? (
                    <span className="ruang-badge ruang-badge-danger">Habis</span>
                  ) : left <= 15 ? (
                    <span className="ruang-badge ruang-badge-warning">Sisa sedikit</span>
                  ) : null}
                </div>
                {t.desc && <p style={{ margin: "6px 0 0", fontSize: 13, color: "#525c54", lineHeight: 1.5 }}>{t.desc}</p>}
              </div>
              <div style={{ textAlign: "right", flexShrink: 0 }}>
                <div className="tabular-nums" style={{ fontSize: 17, fontWeight: 700, color: "#1d2925" }}>
                  {t.price === 0 ? "GRATIS" : idr(t.price)}
                </div>
              </div>
            </div>

            <div style={{ marginTop: 14 }}>
              <div className="ruang-progress-track" aria-hidden="true">
                <div
                  className={soldOut ? "ruang-progress-fill" : "ruang-progress-fill-accent"}
                  style={{ transform: `scaleX(${pct / 100})` }}
                />
              </div>
              <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, marginTop: 10, flexWrap: "wrap" }}>
                <span className="tabular-nums" style={{ fontSize: 12, color: "#525c54" }}>
                  {soldOut ? "Kuota tiket habis" : `Tersisa ${left} dari ${t.quota} tiket`}
                </span>
                <button
                  type="button"
                  disabled={soldOut}
                  onClick={() => {
                    addToCart({ kind: "ticket", refId: t.id, name: `${title ?? slug} - ${t.name}`, price: t.price, qty: 1 });
                    router.push("/checkout");
                  }}
                  className="ruang-btn ruang-btn-primary ruang-btn-sm"
                >
                  <Ticket size={15} aria-hidden="true" />
                  {soldOut ? "Habis" : "Pilih tiket"}
                </button>
              </div>
            </div>
          </article>
        );
      })}
    </div>
  );
}

export function ProductBuy({ p }: { p: { id: string; name: string; price: number } }) {
  const router = useRouter();
  return (
    <button
      type="button"
      onClick={() => {
        addToCart({ kind: "product", refId: p.id, name: p.name, price: p.price, qty: 1 });
        router.push("/checkout");
      }}
      className="ruang-btn ruang-btn-primary"
      style={{ width: "100%" }}
    >
      <ShoppingBag size={16} aria-hidden="true" />
      Tambah ke keranjang
    </button>
  );
}
