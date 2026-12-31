"use client";

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { LogOut, Menu, ShoppingBag, UserCircle2, X } from "lucide-react";
import { animatePop } from "@/lib/motion";
import { RouteMotion } from "@/components/MotionPrimitives";

type NavUser = { id: string; name: string; email: string; isPlatformAdmin: boolean } | null;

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
  const router = useRouter();
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuInput, setMenuInput] = useState<"pointer" | "keyboard">("pointer");
  const [cartCount, setCartCount] = useState(0);
  const [authUser, setAuthUser] = useState<NavUser>(null);
  const [signingOut, setSigningOut] = useState(false);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const navRef = useRef<HTMLElement | null>(null);
  const indicatorRef = useRef<HTMLSpanElement | null>(null);
  const indicatorReadyRef = useRef(false);
  const cartBadgeRef = useRef<HTMLSpanElement | null>(null);
  const prevCartRef = useRef<number>(0);

  const positionNavIndicator = useCallback((instant: boolean) => {
    const nav = navRef.current;
    const ind = indicatorRef.current;
    if (!nav || !ind) return;
    const activeEl = nav.querySelector<HTMLAnchorElement>('[aria-current="page"]');
    if (!activeEl) {
      ind.setAttribute("data-ready", "false");
      return;
    }
    const left = activeEl.offsetLeft + 11;
    const width = Math.max(0, activeEl.offsetWidth - 22);
    if (instant) {
      ind.style.transition = "none";
      ind.style.transform = `translate3d(${left}px, 0, 0) scaleX(${width})`;
      ind.setAttribute("data-ready", "true");
      void ind.offsetWidth;
      ind.style.transition = "";
    } else {
      ind.style.transform = `translate3d(${left}px, 0, 0) scaleX(${width})`;
      ind.setAttribute("data-ready", "true");
    }
  }, []);

  useLayoutEffect(() => {
    positionNavIndicator(!indicatorReadyRef.current);
    indicatorReadyRef.current = true;
  }, [pathname, positionNavIndicator]);

  useEffect(() => {
    const onResize = () => positionNavIndicator(true);
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
  }, [positionNavIndicator]);

  useEffect(() => {
    const syncCart = () => {
      const next = readCartCount();
      if (next > prevCartRef.current && prevCartRef.current >= 0) {
        if (next > 0 && prevCartRef.current !== next) {
          requestAnimationFrame(() => animatePop(cartBadgeRef.current));
        }
      }
      prevCartRef.current = next;
      setCartCount(next);
    };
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
    let active = true;
    const loadMe = () => {
      fetch("/api/auth/me", { cache: "no-store" })
        .then(async (res) => {
          if (!active) return;
          if (!res.ok) {
            setAuthUser(null);
            return;
          }
          const data = (await res.json().catch(() => ({}))) as { user?: NavUser };
          if (active) setAuthUser(data.user ?? null);
        })
        .catch(() => {
          if (active) setAuthUser(null);
        });
    };
    loadMe();
    window.addEventListener("ruang:auth-updated", loadMe);
    return () => {
      active = false;
      window.removeEventListener("ruang:auth-updated", loadMe);
    };
  }, [pathname]);

  async function handleSignOut() {
    setSigningOut(true);
    try {
      await fetch("/api/auth/sign-out", { method: "POST" });
      setAuthUser(null);
      setMenuOpen(false);
      window.dispatchEvent(new CustomEvent("ruang:auth-updated"));
      router.push("/sign-in");
      router.refresh();
    } finally {
      setSigningOut(false);
    }
  }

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

          <nav ref={navRef} className="ruang-shell-nav" aria-label="Navigasi utama">
            <span ref={indicatorRef} className="kn-nav-indicator" aria-hidden="true" data-ready="false" />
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
              {cartCount > 0 && (
                <span ref={cartBadgeRef} className="ruang-cart-badge">
                  {cartCount}
                </span>
              )}
            </Link>
            {authUser ? (
              <div className="ruang-hide-xs" style={{ display: "inline-flex", alignItems: "center", gap: 6 }}>
                <Link
                  href="/account"
                  className="ruang-btn ruang-btn-outline ruang-btn-sm"
                  aria-current={isRouteActive(pathname, "/account") ? "page" : undefined}
                  title={authUser.email}
                >
                  <UserCircle2 size={15} aria-hidden="true" />
                  <span>{authUser.name.split(" ")[0]}</span>
                </Link>
                <button
                  type="button"
                  disabled={signingOut}
                  onClick={handleSignOut}
                  className="ruang-btn ruang-btn-outline ruang-btn-sm"
                  aria-label="Keluar dari akun"
                  title="Keluar"
                  style={{ padding: "0 10px" }}
                >
                  <LogOut size={14} aria-hidden="true" />
                </button>
              </div>
            ) : (
              <Link
                href="/sign-in"
                className="ruang-btn ruang-btn-primary ruang-btn-sm ruang-hide-xs"
                aria-current={isRouteActive(pathname, "/sign-in") ? "page" : undefined}
              >
                Masuk
              </Link>
            )}
            <button
              ref={triggerRef}
              type="button"
              className="ruang-mobile-trigger"
              aria-expanded={menuOpen}
              aria-controls="ruang-mobile-nav"
              aria-label={menuOpen ? "Tutup menu navigasi" : "Buka menu navigasi"}
              onClick={(event) => {
                setMenuInput(event.detail === 0 ? "keyboard" : "pointer");
                setMenuOpen((open) => !open);
              }}
            >
              {menuOpen ? <X size={18} aria-hidden="true" /> : <Menu size={18} aria-hidden="true" />}
              <span>{menuOpen ? "Tutup" : "Menu"}</span>
            </button>
          </div>
        </div>

        <div
          className="kn-disclosure"
          data-open={menuOpen ? "true" : "false"}
          data-input={menuInput}
          aria-hidden={!menuOpen}
        >
          <div className="kn-disclosure-inner">
            <nav id="ruang-mobile-nav" className="ruang-mobile-drawer" aria-label="Menu navigasi seluler">
              <div className="ruang-mobile-drawer-grid">
                <Link
                  href="/"
                  className="ruang-mobile-link"
                  tabIndex={menuOpen ? undefined : -1}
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
                    tabIndex={menuOpen ? undefined : -1}
                    aria-current={isRouteActive(pathname, item.href) ? "page" : undefined}
                    onClick={() => setMenuOpen(false)}
                  >
                    {item.label}
                  </Link>
                ))}
                {authUser ? (
                  <>
                    <Link
                      href="/account"
                      className="ruang-mobile-link"
                      tabIndex={menuOpen ? undefined : -1}
                      aria-current={isRouteActive(pathname, "/account") ? "page" : undefined}
                      onClick={() => setMenuOpen(false)}
                    >
                      Akun ({authUser.name.split(" ")[0]})
                    </Link>
                    <button
                      type="button"
                      disabled={signingOut}
                      className="ruang-mobile-link"
                      tabIndex={menuOpen ? undefined : -1}
                      onClick={handleSignOut}
                      style={{ width: "100%", textAlign: "left", background: "transparent", border: 0 }}
                    >
                      Keluar
                    </button>
                  </>
                ) : (
                  <>
                    <Link
                      href="/sign-in"
                      className="ruang-mobile-link"
                      tabIndex={menuOpen ? undefined : -1}
                      aria-current={isRouteActive(pathname, "/sign-in") ? "page" : undefined}
                      onClick={() => setMenuOpen(false)}
                    >
                      Masuk
                    </Link>
                    <Link
                      href="/sign-up"
                      className="ruang-mobile-link"
                      tabIndex={menuOpen ? undefined : -1}
                      aria-current={isRouteActive(pathname, "/sign-up") ? "page" : undefined}
                      onClick={() => setMenuOpen(false)}
                    >
                      Daftar akun
                    </Link>
                  </>
                )}
              </div>
            </nav>
          </div>
        </div>
      </header>

      <main className="ruang-shell-main">
        <RouteMotion pathname={pathname}>{children}</RouteMotion>
      </main>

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
