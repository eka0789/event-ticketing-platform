"use client";

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { Menu, ShoppingBag, X } from "lucide-react";

const CART_KEY = "tiketku_cart";

const NAV_ITEMS = [
  { href: "/events", label: "Event" },
  { href: "/products", label: "Merchandise" },
  { href: "/tickets", label: "Dompet Tiket" },
  { href: "/checkin", label: "Check-in" },
  { href: "/organizer", label: "Organizer" },
  { href: "/admin", label: "Admin" },
  { href: "/supabase-demo", label: "Supabase" },
] as const;

function readCartCount(): number {
  try {
    const raw = window.localStorage.getItem(CART_KEY);
    if (!raw) return 0;
    const parsed = JSON.parse(raw) as Array<{ qty?: number }>;
    if (!Array.isArray(parsed)) return 0;
    return parsed.reduce((sum, item) => sum + (Number(item?.qty) || 0), 0);
  } catch {
    return 0;
  }
}

function isRouteActive(pathname: string, href: string): boolean {
  if (href === "/") return pathname === "/";
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const [menuOpen, setMenuOpen] = useState(false);
  const [cartCount, setCartCount] = useState(0);
  const triggerRef = useRef<HTMLButtonElement | null>(null);

  useEffect(() => {
    const syncCart = () => setCartCount(readCartCount());
    const frame = requestAnimationFrame(syncCart);
    window.addEventListener("storage", syncCart);
    window.addEventListener("ruang:cart-updated", syncCart);
    return () => {
      cancelAnimationFrame(frame);
      window.removeEventListener("storage", syncCart);
      window.removeEventListener("ruang:cart-updated", syncCart);
    };
  }, [pathname]);

  useEffect(() => {
    if (!menuOpen) return;
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        setMenuOpen(false);
        triggerRef.current?.focus();
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [menuOpen]);

  return (
    <div className="ruang-shell">
      <header className="ruang-shell-header">
        <div className="wrap ruang-shell-bar">
          <Link className="brand" href="/" aria-label="Beranda Ruang">
            <span className="brand-mark" aria-hidden="true">r.</span>
            ruang<span className="brand-period">/</span>
          </Link>

          <nav className="ruang-shell-nav" aria-label="Navigasi utama">
            {NAV_ITEMS.map((item) => {
              const active = isRouteActive(pathname, item.href);
              return (
                <Link
                  key={item.href}
                  href={item.href}
                  className="ruang-shell-nav-link"
                  aria-current={active ? "page" : undefined}
                >
                  {item.label}
                </Link>
              );
            })}
          </nav>

          <div className="ruang-shell-actions">
            <Link
              href="/checkout"
              className="ruang-btn ruang-btn-outline ruang-btn-sm"
              aria-label={cartCount > 0 ? `Checkout, ${cartCount} item di keranjang` : "Checkout"}
            >
              <ShoppingBag size={15} aria-hidden="true" />
              <span className="ruang-hide-xs">Checkout</span>
              {cartCount > 0 && <span className="ruang-cart-badge">{cartCount}</span>}
            </Link>
            <Link
              href="/sign-in"
              className="ruang-btn ruang-btn-primary ruang-btn-sm ruang-hide-xs"
              aria-current={isRouteActive(pathname, "/sign-in") ? "page" : undefined}
            >
              Masuk
            </Link>
            <button
              ref={triggerRef}
              type="button"
              className="ruang-mobile-trigger"
              aria-expanded={menuOpen}
              aria-controls="ruang-mobile-nav"
              aria-label={menuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
              onClick={() => setMenuOpen((open) => !open)}
            >
              {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              <span>{menuOpen ? "Tutup" : "Menu"}</span>
            </button>
          </div>
        </div>

        {menuOpen && (
          <nav id="ruang-mobile-nav" className="ruang-mobile-drawer" aria-label="Menu navigasi seluler">
            <div className="ruang-mobile-drawer-grid">
              <Link
                href="/"
                className="ruang-mobile-link"
                aria-current={isRouteActive(pathname, "/") ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                Beranda
              </Link>
              {NAV_ITEMS.map((item) => (
                <Link
                  key={item.href}
                  href={item.href}
                  className="ruang-mobile-link"
                  aria-current={isRouteActive(pathname, item.href) ? "page" : undefined}
                  onClick={() => setMenuOpen(false)}
                >
                  {item.label}
                </Link>
              ))}
              <Link
                href="/sign-in"
                className="ruang-mobile-link"
                aria-current={isRouteActive(pathname, "/sign-in") ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                Masuk
              </Link>
              <Link
                href="/sign-up"
                className="ruang-mobile-link"
                aria-current={isRouteActive(pathname, "/sign-up") ? "page" : undefined}
                onClick={() => setMenuOpen(false)}
              >
                Daftar akun
              </Link>
            </div>
          </nav>
        )}
      </header>

      <main className="ruang-shell-main">{children}</main>

      <footer className="footer">
        <div className="wrap footer-inner">
          <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <Link className="brand" href="/" aria-label="Beranda Ruang">
              <span className="brand-mark" aria-hidden="true">r.</span>
              ruang<span className="brand-period">/</span>
            </Link>
            <span>© 2026 Ruang. Platform tiket &amp; merchandise event lokal.</span>
          </div>
          <nav className="footer-links" aria-label="Tautan footer">
            <Link href="/events">Beli Tiket</Link>
            <Link href="/products">Merchandise</Link>
            <Link href="/tickets">Dompet Tiket</Link>
            <Link href="/checkin">Check-in</Link>
            <Link href="/organizer">Organizer</Link>
            <Link href="/admin">Admin</Link>
            <Link href="/supabase-demo">Supabase</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
