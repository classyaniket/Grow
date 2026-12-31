/**
 * Race-safety test for PgRepo.addAccount's per-platform limit.
 *
 * Fires many concurrent addAccount calls for the same platform and asserts that
 * exactly MAX_ACCOUNTS_PER_PLATFORM succeed and the rest throw AccountLimitError.
 * This proves the advisory-lock transaction serializes concurrent OAuth callbacks
 * so two racing callbacks cannot both pass the count check.
 *
 * Opt-in: runs only when RUN_DB_TESTS=1 and DATABASE_URL is set (uses the real
 * database; never makes external API calls).
 */
import { describe, it, expect, beforeAll } from "vitest";
import { PgRepo } from "@/lib/pg";
import { MAX_ACCOUNTS_PER_PLATFORM, type Account } from "@/lib/types";
import { AccountLimitError } from "@/lib/accounts";

const run = process.env.RUN_DB_TESTS === "1";
const dbUrl = process.env.DATABASE_URL;

const describeDb = run && dbUrl ? describe : describe.skip;

function acc(id: string, provider: "youtube" | "instagram"): Account {
  return {
    id, provider, platform_id: "P" + id, handle: "@" + id, name: id, color: "#fff",
    access_token_enc: "", refresh_token_enc: "", expires_at: null, scopes: "",
    status: "connected", detail: null, connected_at: new Date().toISOString(),
  };
}

describeDb("PgRepo.addAccount — concurrent limit enforcement", () => {
  let repo: PgRepo;

  beforeAll(async () => {
    repo = new PgRepo();
    await repo.init();
  });

  it("allows exactly MAX_ACCOUNTS_PER_PLATFORM concurrent adds and rejects the rest", async () => {
    // Clean slate: drop any test accounts for this platform first.
    const existing = await repo.listAccounts();
    for (const a of existing.filter((x) => x.id.startsWith("conc_yt_"))) {
      // PgRepo has no deleteAccount; disconnect instead so they don't count.
      await repo.updateAccount(a.id, { status: "disconnected" });
    }

    const N = MAX_ACCOUNTS_PER_PLATFORM + 4;
    const attempts = Array.from({ length: N }, (_, i) =>
      repo.addAccount(acc(`conc_yt_${i}`, "youtube")).then(
        () => "ok" as const,
        (e: unknown) => (e instanceof AccountLimitError ? "limit" : "err:" + (e as Error).message),
      ),
    );

    const results = await Promise.all(attempts);
    const ok = results.filter((r) => r === "ok").length;
    const limit = results.filter((r) => r === "limit").length;
    const err = results.filter((r) => typeof r === "string" && r.startsWith("err:"));

    expect(err).toHaveLength(0);
    expect(ok).toBe(MAX_ACCOUNTS_PER_PLATFORM);
    expect(limit).toBe(N - MAX_ACCOUNTS_PER_PLATFORM);
  });

  it("enforces the limit independently per platform under concurrency", async () => {
    const existing = await repo.listAccounts();
    for (const a of existing.filter((x) => x.id.startsWith("conc_ig_"))) {
      await repo.updateAccount(a.id, { status: "disconnected" });
    }

    const N = MAX_ACCOUNTS_PER_PLATFORM + 3;
    const attempts = Array.from({ length: N }, (_, i) =>
      repo.addAccount(acc(`conc_ig_${i}`, "instagram")).then(
        () => "ok" as const,
        (e: unknown) => (e instanceof AccountLimitError ? "limit" : "err:" + (e as Error).message),
      ),
    );

    const results = await Promise.all(attempts);
    const ok = results.filter((r) => r === "ok").length;
    expect(ok).toBe(MAX_ACCOUNTS_PER_PLATFORM);
  });
});
