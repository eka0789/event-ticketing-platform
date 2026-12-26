type Bucket = { count: number; resetAt: number };

type StoreHolder = { __ruangRateLimits?: Map<string, Bucket> };
const holder = globalThis as unknown as StoreHolder;

function store(): Map<string, Bucket> {
  if (!holder.__ruangRateLimits) {
    holder.__ruangRateLimits = new Map<string, Bucket>();
  }
  return holder.__ruangRateLimits;
}

export function clientIp(req: Request): string {
  const forwarded = req.headers.get("x-forwarded-for");
  if (forwarded) {
    const first = forwarded.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.headers.get("x-real-ip")?.trim() || "local";
}

export function checkRateLimit(
  key: string,
  opts: { limit: number; windowMs: number; now?: number }
): { ok: boolean; remaining: number; retryAfterSec: number } {
  const now = opts.now ?? Date.now();
  const map = store();

  if (map.size > 5000) {
    for (const [k, v] of map) {
      if (v.resetAt <= now) map.delete(k);
    }
  }

  const current = map.get(key);
  if (!current || current.resetAt <= now) {
    map.set(key, { count: 1, resetAt: now + opts.windowMs });
    return { ok: true, remaining: Math.max(0, opts.limit - 1), retryAfterSec: 0 };
  }

  if (current.count >= opts.limit) {
    return {
      ok: false,
      remaining: 0,
      retryAfterSec: Math.max(1, Math.ceil((current.resetAt - now) / 1000)),
    };
  }

  current.count += 1;
  return {
    ok: true,
    remaining: Math.max(0, opts.limit - current.count),
    retryAfterSec: 0,
  };
}

export function resetRateLimits(): void {
  store().clear();
}
