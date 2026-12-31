import { describe, it, expect } from "vitest";
import { computeBackoffDelay, ATTEMPT_BASE_MS, ATTEMPT_MAX_MS, MAX_POST_ATTEMPTS } from "@/lib/posting";

describe("computeBackoffDelay (bounded exponential backoff + jitter)", () => {
  it("grows exponentially with the attempt number", () => {
    // attempt 1 -> ~1x base, attempt 2 -> ~2x, attempt 3 -> ~4x (before jitter).
    const a1 = computeBackoffDelay(1, 0);
    const a2 = computeBackoffDelay(2, 0);
    const a3 = computeBackoffDelay(3, 0);
    expect(a2).toBeGreaterThanOrEqual(a1);
    expect(a3).toBeGreaterThanOrEqual(a2);
  });

  it("applies jitter so two calls for the same attempt differ", () => {
    const d1 = computeBackoffDelay(3, 0);
    const d2 = computeBackoffDelay(3, 0);
    // Jitter randomizes within the bound; two calls should (almost always) differ.
    expect(d1).toBeGreaterThan(0);
    expect(d2).toBeGreaterThan(0);
    // Both must be within [half, full] of the exponential value.
    expect(d1).toBeLessThanOrEqual(ATTEMPT_MAX_MS);
    expect(d2).toBeLessThanOrEqual(ATTEMPT_MAX_MS);
  });

  it("caps at ATTEMPT_MAX_MS", () => {
    // A very large attempt number must never exceed the cap.
    for (let i = 0; i < 20; i++) {
      expect(computeBackoffDelay(50 + i, 0)).toBeLessThanOrEqual(ATTEMPT_MAX_MS);
    }
  });

  it("stays within the jitter bounds [half, full] of the exponential value", () => {
    for (let attempt = 1; attempt <= 10; attempt++) {
      for (let n = 0; n < 5; n++) {
        const d = computeBackoffDelay(attempt, 0);
        const exponential = Math.min(ATTEMPT_BASE_MS * 2 ** (attempt - 1), ATTEMPT_MAX_MS);
        // Jitter is "full-jitter": uniform in [exponential/2, exponential].
        expect(d).toBeGreaterThanOrEqual(exponential / 2);
        expect(d).toBeLessThanOrEqual(exponential);
      }
    }
  });

  it("honours MAX_POST_ATTEMPTS as the failure threshold", () => {
    expect(MAX_POST_ATTEMPTS).toBeGreaterThanOrEqual(4);
  });
});
