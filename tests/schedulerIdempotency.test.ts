/**
 * Idempotency / no-double-publish test for claimDuePosts.
 *
 * claimDuePosts uses SELECT ... FOR UPDATE SKIP LOCKED to atomically claim due
 * posts, marking them 'working'. Two concurrent claims must not return the same
 * post — the SKIP LOCKED locking guarantees each post is claimed at most once
 * per window, preventing double publishes.
 *
 * Opt-in: runs only when RUN_DB_TESTS=1 and DATABASE_URL is set.
 */
import { describe, it, expect, beforeAll } from "vitest";
import { PgRepo } from "@/lib/pg";
import type { Post } from "@/lib/types";

const run = process.env.RUN_DB_TESTS === "1";
const dbUrl = process.env.DATABASE_URL;
const describeDb = run && dbUrl ? describe : describe.skip;

const nowIso = () => new Date().toISOString();

function mkPost(id: string): Post {
  return {
    id, video_id: "vid_" + id, account_id: "acc_" + id, platform: "youtube",
    title: "T", caption: "", hashtags: "", scheduled_at: nowIso(), status: "scheduled",
    attempts: 0, next_try_at: nowIso(), external_id: null, external_url: null,
    last_error: null, keep_file: false, meta: {}, created_at: nowIso(), updated_at: nowIso(),
  };
}

describeDb("claimDuePosts — idempotent claim", () => {
  let repo: PgRepo;

  beforeAll(async () => {
    repo = new PgRepo();
    await repo.init();
  });

  it("two concurrent claims do not return the same post (no double publish)", async () => {
    // Create a fresh set of due posts.
    const ids = ["idem_a", "idem_b", "idem_c"];
    for (const id of ids) {
      const existing = await repo.getPost(id);
      if (existing) await repo.updatePost(id, { status: "cancelled", next_try_at: null });
      await repo.addPost(mkPost(id));
    }

    // Two concurrent claims for the same window.
    const [r1, r2] = await Promise.all([
      repo.claimDuePosts(nowIso(), 10),
      repo.claimDuePosts(nowIso(), 10),
    ]);

    const allClaimed = [...r1, ...r2].map((p) => p.id);
    // No post appears in both claim results.
    const seen = new Set<string>();
    for (const id of allClaimed) {
      expect(seen.has(id)).toBe(false);
      seen.add(id);
    }
    // All three posts were claimed exactly once across the two calls.
    expect(allClaimed.length).toBe(3);

    // Each claimed post is now 'working'.
    for (const id of ids) {
      const p = await repo.getPost(id);
      expect(p!.status).toBe("working");
    }
  });
});
