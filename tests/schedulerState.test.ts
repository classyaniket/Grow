import { describe, it, expect, beforeAll, beforeEach } from "vitest";

// Force the repo dispatcher to return MockRepo (postFail calls getRepo() internally).
process.env.MOCK_MODE = "1";

import { postFail, computeBackoffDelay, ATTEMPT_MAX_MS, MAX_POST_ATTEMPTS } from "@/lib/posting";
import { getRepo } from "@/lib/repo";
import { MockRepo } from "@/lib/mock";
import type { Post, Video, Account } from "@/lib/types";

function mkPost(attempts: number, status: Post["status"] = "scheduled"): Post {
  return {
    id: "p1", video_id: "v1", account_id: "a1", platform: "youtube",
    title: "T", caption: "C", hashtags: "", scheduled_at: new Date().toISOString(),
    status, attempts, next_try_at: null, external_id: null, external_url: null,
    last_error: null, keep_file: false, meta: {}, created_at: new Date().toISOString(),
    updated_at: new Date().toISOString(),
  };
}

function mkVideo(): Video {
  return {
    id: "v1", title: "T", description: "", cloudinary_public_id: "x", secure_url: "https://x",
    size_bytes: 1024, mime: "video/mp4", duration_s: 1, status: "ready", deleted_at: null,
    created_at: new Date().toISOString(),
  };
}

function mkAccount(): Account {
  return {
    id: "a1", provider: "youtube", platform_id: "P", handle: "@a1", name: "A", color: "#fff",
    access_token_enc: "", refresh_token_enc: "", expires_at: null, scopes: "",
    status: "connected", detail: null, connected_at: new Date().toISOString(),
  };
}

describe("postFail state transitions", () => {
  let repo: MockRepo;
  beforeAll(async () => {
    repo = (await getRepo()) as MockRepo;
  });
  beforeEach(() => {
    // Clear state on the shared mock repo so tests start clean.
    repo.s.accounts = [mkAccount()];
    repo.s.videos = [mkVideo()];
    repo.s.posts = [];
    repo.s.postAttempts = [];
  });

  it("schedules a retry (status scheduled, next_try_at set) when attempts < MAX", async () => {
    const post = mkPost(0);
    await repo.addPost(post);
    await postFail(post, "boom");
    const after = await repo.getPost("p1");
    expect(after!.status).toBe("scheduled");
    expect(after!.attempts).toBe(1);
    expect(after!.next_try_at).not.toBeNull();
    expect(after!.last_error).toBe("boom");
  });

  it("marks the post failed (status failed, next_try_at null) when attempts >= MAX", async () => {
    // attempts is MAX-1 before this call, so postFail increments to MAX.
    const post = mkPost(MAX_POST_ATTEMPTS - 1);
    await repo.addPost(post);
    await postFail(post, "still booming");
    const after = await repo.getPost("p1");
    expect(after!.status).toBe("failed");
    expect(after!.attempts).toBe(MAX_POST_ATTEMPTS);
    expect(after!.next_try_at).toBeNull();
    expect(after!.last_error).toBe("still booming");
  });

  it("keeps the retry delay bounded by ATTEMPT_MAX_MS", async () => {
    for (let attempts = 1; attempts < MAX_POST_ATTEMPTS; attempts++) {
      const delay = computeBackoffDelay(attempts, 0.5);
      expect(delay).toBeGreaterThan(0);
      expect(delay).toBeLessThanOrEqual(ATTEMPT_MAX_MS);
    }
  });
});

describe("post attempt history is recorded", () => {
  let repo: MockRepo;
  beforeAll(async () => {
    repo = (await getRepo()) as MockRepo;
  });
  beforeEach(() => {
    repo.s.postAttempts = [];
  });

  it("lists post attempts newest-first", async () => {
    await repo.addPostAttempt({ id: "att1", post_id: "p1", attempt: 1, started_at: new Date().toISOString(), finished_at: null, status: "running", message: "", error: null });
    await repo.addPostAttempt({ id: "att2", post_id: "p1", attempt: 2, started_at: new Date().toISOString(), finished_at: null, status: "running", message: "", error: null });
    const attempts = await repo.listPostAttempts("p1");
    expect(attempts).toHaveLength(2);
    expect(attempts[0].attempt).toBe(2); // newest first
    expect(attempts[1].attempt).toBe(1);
  });

  it("finishes an attempt with a result", async () => {
    await repo.addPostAttempt({ id: "att1", post_id: "p1", attempt: 1, started_at: new Date().toISOString(), finished_at: null, status: "running", message: "", error: null });
    await repo.finishPostAttempt("att1", { finished_at: new Date().toISOString(), status: "ok", message: "done", error: null });
    const [a] = await repo.listPostAttempts("p1");
    expect(a.status).toBe("ok");
    expect(a.message).toBe("done");
    expect(a.finished_at).not.toBeNull();
  });
});
