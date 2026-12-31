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

export type RateLimitResult = {
  ok: boolean;
  remaining: number;
  retryAfterSec: number;
};

export function checkRateLimit(
  key: string,
  opts: { limit: number; windowMs: number; now?: number },
): RateLimitResult {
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

/**
 * Distributed-ready rate limiter. Uses Upstash Redis REST pipeline when
 * UPSTASH_REDIS_REST_URL & UPSTASH_REDIS_REST_TOKEN are configured, and falls
 * back safely to the local in-memory bucket otherwise or on transient errors.
 */
export async function checkRateLimitAsync(
  key: string,
  opts: { limit: number; windowMs: number; now?: number },
): Promise<RateLimitResult> {
  const redisUrl = process.env.UPSTASH_REDIS_REST_URL?.trim().replace(/\/+$/, "");
  const redisToken = process.env.UPSTASH_REDIS_REST_TOKEN?.trim();

  if (!redisUrl || !redisToken) {
    return checkRateLimit(key, opts);
  }

  const redisKey = `ruang:rl:${key}`;
  try {
    const res = await fetch(`${redisUrl}/pipeline`, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${redisToken}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify([
        ["INCR", redisKey],
        ["PEXPIRE", redisKey, String(opts.windowMs), "NX"],
        ["PTTL", redisKey],
      ]),
    });

    if (!res.ok) {
      return checkRateLimit(key, opts);
    }

    const data = (await res.json()) as Array<{ result?: number | string }>;
    const count = Number(data?.[0]?.result ?? 0);
    const pttl = Number(data?.[2]?.result ?? opts.windowMs);
    if (!Number.isFinite(count) || count <= 0) {
      return checkRateLimit(key, opts);
    }

    const retryAfterSec = Math.max(1, Math.ceil((pttl > 0 ? pttl : opts.windowMs) / 1000));
    if (count > opts.limit) {
      return { ok: false, remaining: 0, retryAfterSec };
    }

    return {
      ok: true,
      remaining: Math.max(0, opts.limit - count),
      retryAfterSec: 0,
    };
  } catch {
    return checkRateLimit(key, opts);
  }
}

export function resetRateLimits(): void {
  store().clear();
}
