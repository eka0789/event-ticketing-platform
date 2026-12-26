"use client";

import { useEffect, useRef } from "react";
import { MOTION_TOKENS, prefersReducedMotion } from "@/lib/motion";

/**
 * Pointer-tracked 3D tilt & subtle parallax stage for the editorial hero ticket.
 * Mutates DOM transform directly (zero React re-renders per frame), pointer-fine
 * gated, and disabled cleanly under prefers-reduced-motion.
 */
export function HeroTicketStage({
  className = "",
  ariaLabel,
  children,
}: {
  className?: string;
  ariaLabel?: string;
  children: React.ReactNode;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = stageRef.current;
    if (!el || prefersReducedMotion()) return;
    if (
      typeof window === "undefined" ||
      typeof window.matchMedia !== "function" ||
      !window.matchMedia("(hover: hover) and (pointer: fine)").matches
    ) {
      return;
    }

    const ticket = el.querySelector<HTMLElement>(".art-ticket");
    const sun = el.querySelector<HTMLElement>(".art-sun");
    const sticker = el.querySelector<HTMLElement>(".art-sticker");

    function handleMove(event: PointerEvent) {
      if (!el) return;
      const rect = el.getBoundingClientRect();
      const nx = (event.clientX - rect.left) / rect.width - 0.5;
      const ny = (event.clientY - rect.top) / rect.height - 0.5;
      const rx = (-ny * 10).toFixed(2);
      const ry = (nx * 10).toFixed(2);
      const tx = (nx * 14).toFixed(1);
      const ty = (ny * 10).toFixed(1);

      if (ticket) {
        ticket.style.transition = "transform 120ms cubic-bezier(0.22, 1, 0.36, 1)";
        ticket.style.transform = `perspective(900px) rotate(-6deg) rotateX(${rx}deg) rotateY(${ry}deg) translate3d(${tx}px, ${ty}px, 0)`;
      }
      if (sun) {
        sun.style.transition = "transform 180ms cubic-bezier(0.22, 1, 0.36, 1)";
        sun.style.transform = `translate3d(${(-nx * 18).toFixed(1)}px, ${(-ny * 14).toFixed(1)}px, 0)`;
      }
      if (sticker) {
        sticker.style.transition = "transform 160ms cubic-bezier(0.22, 1, 0.36, 1)";
        sticker.style.transform = `rotate(6deg) translate3d(${(nx * 10).toFixed(1)}px, ${(ny * 8).toFixed(1)}px, 0)`;
      }
    }

    function handleLeave() {
      const glide = `transform ${MOTION_TOKENS.durations.travel}ms ${MOTION_TOKENS.easings.glide}`;
      if (ticket) {
        ticket.style.transition = glide;
        ticket.style.transform = "";
      }
      if (sun) {
        sun.style.transition = glide;
        sun.style.transform = "";
      }
      if (sticker) {
        sticker.style.transition = glide;
        sticker.style.transform = "";
      }
    }

    el.addEventListener("pointermove", handleMove);
    el.addEventListener("pointerleave", handleLeave);
    return () => {
      el.removeEventListener("pointermove", handleMove);
      el.removeEventListener("pointerleave", handleLeave);
    };
  }, []);

  return (
    <div ref={stageRef} className={`kn-hero-stage ${className}`.trim()} aria-label={ariaLabel}>
      {children}
    </div>
  );
}

/**
 * Scroll-linked reveal for below-the-fold editorial sections.
 * Never flashes or hides content already visible at mount or under reduced motion.
 */
export function ScrollReveal({
  className = "",
  children,
}: {
  className?: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof IntersectionObserver === "undefined") {
      return;
    }
    const rect = el.getBoundingClientRect();
    if (rect.top < window.innerHeight * 0.96) return;

    el.setAttribute("data-kn-reveal", "pending");
    const observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (entry.isIntersecting) {
            el.setAttribute("data-kn-reveal", "shown");
            observer.disconnect();
            break;
          }
        }
      },
      { threshold: 0.12, rootMargin: "0px 0px -24px 0px" },
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} className={className}>
      {children}
    </div>
  );
}

/**
 * Route transition wrapper following knu-motion-accessibility:
 * zero animation on first render/SSR hydration, subtle compositor fade+lift
 * on subsequent pathname changes.
 */
export function RouteMotion({
  pathname,
  children,
}: {
  pathname: string;
  children: React.ReactNode;
}) {
  const ref = useRef<HTMLDivElement | null>(null);
  const lastPathRef = useRef<string | null>(null);

  useEffect(() => {
    if (lastPathRef.current === null) {
      lastPathRef.current = pathname;
      return;
    }
    if (lastPathRef.current === pathname) return;
    lastPathRef.current = pathname;

    const el = ref.current;
    if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
    el.animate(
      [
        { opacity: 0.72, transform: "translate3d(0, 6px, 0)" },
        { opacity: 1, transform: "translate3d(0, 0, 0)" },
      ],
      {
        duration: MOTION_TOKENS.durations.base,
        easing: MOTION_TOKENS.easings.out,
      },
    );
  }, [pathname]);

  return (
    <div ref={ref} className="kn-route-shell">
      {children}
    </div>
  );
}
