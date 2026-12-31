import { getRepo } from "./repo";

/**
 * Minimal, durable sliding-ish rate limiter backed by the repo KV store.
 *
 * Vercel functions can run on different containers, so an in-memory map alone
 * would not enforce a global limit. Persisting the counter in the database
 * makes the limit hold across instances and restarts.
 *
 * We use a fixed-window counter: each key maps to a { count, windowEnd } record.
 * The store is injected so the logic is unit-testable without a database.
 */
export interface RateStore {
  get<T = unknown>(key: string): Promise<T | null>;
  set(key: string, value: unknown): Promise<void>;
}

export interface RateLimitResult {
  allowed: boolean;
  /** Milliseconds until the window resets (0 when allowed). */
  retryAfterMs: number;
}

interface RateRecord {
  count: number;
  windowEnd: number;
}

function clientKey(req: Request): string {
  // Prefer the real client IP from common proxy headers set by Vercel.
  const fwd = req.headers.get("x-forwarded-for");
  if (fwd) return fwd.split(",")[0].trim();
  return req.headers.get("x-real-ip") || req.headers.get("cf-connecting-ip") || "unknown";
}

/**
 * Check a fixed-window rate limit. Returns whether the request is allowed and,
 * when blocked, how long until the window resets. Rejected attempts still
 * increment the counter so the block is not trivially bypassed by retrying.
 */
export async function checkRateLimit(opts: {
  store: RateStore;
  key: string;
  limit: number;
  windowMs: number;
  nowMs?: number;
}): Promise<RateLimitResult> {
  const now = opts.nowMs ?? Date.now();
  const recKey = `ratelimit:${opts.key}`;
  const prev = (await opts.store.get<RateRecord>(recKey)) || null;
  const windowEnd = prev && prev.windowEnd > now ? prev.windowEnd : now + opts.windowMs;
  const count = (prev && prev.windowEnd > now ? prev.count : 0) + 1;
  const record: RateRecord = { count, windowEnd };
  await opts.store.set(recKey, record);

  if (count > opts.limit) {
    return { allowed: false, retryAfterMs: Math.max(1, windowEnd - now) };
  }
  return { allowed: true, retryAfterMs: 0 };
}

/** Default store backed by the repo KV store (database-persisted). */
async function defaultStore(): Promise<RateStore> {
  const repo = await getRepo();
  return { get: (k) => repo.getKV(k), set: (k, v) => repo.setKV(k, v) };
}

/**
 * Rate-limit an incoming request by client IP for the given scope (e.g. "login",
 * "mcp-authorize"). Returns null when allowed, or a Response to return when blocked.
 */
export async function rateLimitRequest(
  req: Request,
  scope: string,
  opts: { limit: number; windowMs: number },
): Promise<Response | null> {
  const store = await defaultStore();
  const key = `${scope}:${clientKey(req)}`;
  const res = await checkRateLimit({ store, key, limit: opts.limit, windowMs: opts.windowMs });
  if (res.allowed) return null;
  const retrySec = Math.ceil(res.retryAfterMs / 1000);
  return Response.json(
    { error: "Too many requests. Please wait a moment and try again." },
    { status: 429, headers: { "retry-after": String(retrySec), "cache-control": "no-store" } },
  );
}
