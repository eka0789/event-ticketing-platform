/**
 * Canonical Knowns UI motion tokens & zero-dependency choreography runtime.
 * Follows knu-motion-tokens, knu-motion-choreography, knu-view-choreography,
 * and knu-motion-accessibility: compositor-only transforms, <= 240ms staggers,
 * faster asymmetric exits, and instant settlement under prefers-reduced-motion.
 */

export const MOTION_TOKENS = {
  durations: {
    fast: 120,
    base: 180,
    slow: 280,
    travel: 420,
  },
  easings: {
    out: "cubic-bezier(0.22, 1, 0.36, 1)",
    inOut: "cubic-bezier(0.65, 0, 0.35, 1)",
    glide: "cubic-bezier(0.19, 1, 0.22, 1)",
    pop: "cubic-bezier(0.34, 1.56, 0.64, 1)",
  },
  maxStaggerSpread: 240,
} as const;

export function prefersReducedMotion(): boolean {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return false;
  }
  return window.matchMedia("(prefers-reduced-motion: reduce)").matches;
}

/**
 * Computes a compressed stagger delay so total spread across any list length
 * never exceeds `maxSpread` (default 240ms per knu-motion-choreography).
 */
export function staggerDelayMs(
  index: number,
  count: number,
  maxSpread: number = MOTION_TOKENS.maxStaggerSpread,
): number {
  if (index <= 0 || count <= 1 || maxSpread <= 0) return 0;
  const steps = Math.max(1, count - 1);
  const perItem = Math.min(48, maxSpread / steps);
  return Math.round(Math.min(index * perItem, maxSpread));
}

/**
 * Zero-dependency WAAPI FLIP inversion for smooth card reorders and filter reflows.
 * Runs exclusively on the compositor (`transform`).
 */
export function morphRect(
  el: HTMLElement,
  fromRect: DOMRect,
  duration: number = MOTION_TOKENS.durations.slow,
): void {
  if (prefersReducedMotion() || typeof el.animate !== "function") return;
  const toRect = el.getBoundingClientRect();
  const dx = fromRect.left - toRect.left;
  const dy = fromRect.top - toRect.top;
  const sx = toRect.width > 0 ? fromRect.width / toRect.width : 1;
  const sy = toRect.height > 0 ? fromRect.height / toRect.height : 1;

  if (
    Math.abs(dx) < 0.5 &&
    Math.abs(dy) < 0.5 &&
    Math.abs(sx - 1) < 0.01 &&
    Math.abs(sy - 1) < 0.01
  ) {
    return;
  }

  el.animate(
    [
      { transformOrigin: "top left", transform: `translate3d(${dx}px, ${dy}px, 0) scale(${sx}, ${sy})` },
      { transformOrigin: "top left", transform: "translate3d(0, 0, 0) scale(1, 1)" },
    ],
    {
      duration,
      easing: MOTION_TOKENS.easings.glide,
    },
  );
}

/**
 * Tactile confirm beat (`--kn-dur`, `--kn-ease-pop`) for toggles, save hearts,
 * and cart badge increments. Never starts from scale(0).
 */
export function animatePop(el: HTMLElement | null): void {
  if (!el || prefersReducedMotion() || typeof el.animate !== "function") return;
  el.animate(
    [
      { transform: "scale(0.92)" },
      { transform: "scale(1.08)" },
      { transform: "scale(1)" },
    ],
    {
      duration: MOTION_TOKENS.durations.base,
      easing: MOTION_TOKENS.easings.pop,
    },
  );
}
