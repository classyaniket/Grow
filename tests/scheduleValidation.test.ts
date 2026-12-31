import { describe, it, expect } from "vitest";
import { validateScheduledTime } from "@/lib/posting";

describe("validateScheduledTime", () => {
  const now = 1_000_000_000_000; // fixed reference

  it("accepts a time in the future", () => {
    expect(() => validateScheduledTime(new Date(now + 60 * 60_000).toISOString(), now)).not.toThrow();
  });

  it("accepts a time slightly in the future (within grace)", () => {
    expect(() => validateScheduledTime(new Date(now + 30_000).toISOString(), now)).not.toThrow();
  });

  it("rejects a time in the past", () => {
    expect(() => validateScheduledTime(new Date(now - 5 * 60_000).toISOString(), now)).toThrow(/past/i);
  });

  it("rejects an invalid date", () => {
    expect(() => validateScheduledTime("not-a-date", now)).toThrow(/valid date and time/i);
  });

  it("rejects an empty value", () => {
    expect(() => validateScheduledTime("", now)).toThrow(/valid date and time/i);
  });
});
