import { describe, it, expect } from "vitest";
import { checkRateLimit, type RateStore } from "@/lib/ratelimit";

/** Faithful in-memory store: stores and returns the full record. The rate-limit
 * logic owns window expiry via `windowEnd` in the record, so the store itself
 * needs no TTL. */
function memStore(): RateStore & { data: Map<string, { count: number; windowEnd: number }> } {
  const data = new Map<string, { count: number; windowEnd: number }>();
  return {
    data,
    async get<T>(key: string): Promise<T | null> {
      const v = data.get(key);
      return v ? ({ ...v } as unknown as T) : null;
    },
    async set(key: string, value: unknown): Promise<void> {
      data.set(key, value as { count: number; windowEnd: number });
    },
  };
}

describe("ratelimit", () => {
  it("allows requests within the limit", async () => {
    const store = memStore();
    for (let i = 0; i < 5; i++) {
      const r = await checkRateLimit({ store, key: "ip-1", limit: 5, windowMs: 60_000 });
      expect(r.allowed).toBe(true);
    }
  });

  it("blocks after the limit is exceeded", async () => {
    const store = memStore();
    for (let i = 0; i < 5; i++) await checkRateLimit({ store, key: "ip-2", limit: 5, windowMs: 60_000 });
    const r = await checkRateLimit({ store, key: "ip-2", limit: 5, windowMs: 60_000 });
    expect(r.allowed).toBe(false);
    expect(r.retryAfterMs).toBeGreaterThan(0);
  });

  it("isolates counters by key", async () => {
    const store = memStore();
    for (let i = 0; i < 5; i++) await checkRateLimit({ store, key: "a", limit: 5, windowMs: 60_000 });
    const blocked = await checkRateLimit({ store, key: "a", limit: 5, windowMs: 60_000 });
    const ok = await checkRateLimit({ store, key: "b", limit: 5, windowMs: 60_000 });
    expect(blocked.allowed).toBe(false);
    expect(ok.allowed).toBe(true);
  });

  it("counts rejected attempts too (block persists within window)", async () => {
    const store = memStore();
    for (let i = 0; i < 5; i++) await checkRateLimit({ store, key: "k", limit: 5, windowMs: 60_000 });
    await checkRateLimit({ store, key: "k", limit: 5, windowMs: 60_000 });
    expect(store.data.get("ratelimit:k")?.count).toBe(6);
  });

  it("resets the counter after the window elapses", async () => {
    const store = memStore();
    const t0 = 1_000_000;
    for (let i = 0; i < 5; i++) await checkRateLimit({ store, key: "k", limit: 5, windowMs: 60_000, nowMs: t0 });
    const blocked = await checkRateLimit({ store, key: "k", limit: 5, windowMs: 60_000, nowMs: t0 + 1_000 });
    expect(blocked.allowed).toBe(false);
    // After the window resets, the count starts fresh and is allowed.
    const after = await checkRateLimit({ store, key: "k", limit: 5, windowMs: 60_000, nowMs: t0 + 61_000 });
    expect(after.allowed).toBe(true);
  });
});
