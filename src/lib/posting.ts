import { getRepo } from "./repo";
import { isMock } from "./crypto";
import { logStep, errText, finishRun, startRun } from "./runs";
import { destroyVideo, fetchRange } from "./cloudinary";
import { ytStartUpload, ytToken, ytUploadChunk } from "./youtube";
import { igContainerStatus, igCreateReelContainer, igPublish, igToken, igVersion } from "./instagram";
import { VIDEO_TTL_DAYS, type Post, type Video } from "./types";

const nowIso = () => new Date().toISOString();
const CHUNK = Number(process.env.YT_CHUNK_BYTES || 8 * 1024 * 1024);

/** Grace window so a time that is "just now" is not rejected by clock jitter. */
const SCHEDULING_GRACE_MS = 60_000;

/** Bounded exponential backoff for post retries. */
export const ATTEMPT_BASE_MS = 60_000; // first retry after ~1 minute
export const ATTEMPT_MAX_MS = 15 * 60_000; // cap at 15 minutes
export const MAX_POST_ATTEMPTS = 4; // after this many attempts, mark the post failed

/**
 * Compute the next retry delay with "full jitter": uniform in
 * [exponential/2, exponential], capped at ATTEMPT_MAX_MS. Full jitter avoids
 * the thundering-herd of synchronized retries and is bounded so a post can
 * never wait longer than ATTEMPT_MAX_MS before its next attempt.
 *
 * `attempt` is the attempt number that just failed (1-based). `jitter` is an
 * injected random value in [0, 1) for deterministic tests; omit for production.
 */
export function computeBackoffDelay(attempt: number, jitter: number): number {
  const safeAttempt = Math.max(1, Math.floor(attempt));
  const exponential = Math.min(ATTEMPT_BASE_MS * 2 ** (safeAttempt - 1), ATTEMPT_MAX_MS);
  const safeJitter = Math.min(Math.max(jitter, 0), 1);
  return Math.round(exponential / 2 + exponential * safeJitter / 2);
}

/**
 * Validate a scheduled time is a real date in the near future. Used by both the
 * schedule and reschedule actions so a post can never be scheduled into the past.
 */
export function validateScheduledTime(iso: string, nowMs = Date.now()): void {
  if (!iso) throw new Error("Pick a valid date and time.");
  const ms = new Date(iso).getTime();
  if (isNaN(ms)) throw new Error("Pick a valid date and time.");
  if (ms < nowMs - SCHEDULING_GRACE_MS) throw new Error("That time is in the past. Pick a future time, or use Post now.");
}

export async function postFail(post: Post, error: string): Promise<void> {
  const repo = await getRepo();
  const attempts = post.attempts + 1;
  if (attempts >= MAX_POST_ATTEMPTS) {
    await repo.updatePost(post.id, { status: "failed", attempts, last_error: error, next_try_at: null, updated_at: nowIso() });
  } else {
    // Bounded exponential backoff with full jitter; never longer than ATTEMPT_MAX_MS.
    const delay = computeBackoffDelay(attempts, Math.random());
    const next = new Date(Date.now() + delay).toISOString();
    await repo.updatePost(post.id, { status: "scheduled", attempts, last_error: error, next_try_at: next, updated_at: nowIso() });
  }
}

async function igPermalink(token: string, mediaId: string): Promise<string> {
  try {
    const res = await fetch(`https://graph.instagram.com/${igVersion()}/${mediaId}?fields=permalink&access_token=${encodeURIComponent(token)}`);
    const data = await res.json();
    if (data.permalink) return String(data.permalink);
  } catch {
    // fall through
  }
  return "https://www.instagram.com/";
}

function fileMissing(video: Video | null): string | null {
  if (!video || video.status === "deleted" || !video.secure_url) return "The video file is gone (it was deleted from Cloudinary 3 days after posting, or removed by hand). Upload the video again to post it.";
  return null;
}

async function stepYoutube(post: Post, video: Video): Promise<string> {
  const repo = await getRepo();
  const missing = fileMissing(video);
  if (missing) throw new Error(missing);
  if (isMock()) {
    const id = "ytmock" + post.id.replace(/[^a-z0-9]/gi, "").slice(-6);
    await repo.updatePost(post.id, {
      status: "posted", attempts: post.attempts + 1, external_id: id, external_url: `https://www.youtube.com/watch?v=${id}`,
      last_error: null, next_try_at: null, updated_at: nowIso(),
    });
    return "Mock mode: simulated upload to YouTube. No real video was sent.";
  }
  const token = await ytToken(post.account_id);
  const total = video.size_bytes;
  if (!total) throw new Error("The video size is unknown. Upload the video again.");

  let session = await repo.getSession(post.id);
  if (!session) {
    const tags = post.hashtags.split(/[#\s,]+/).filter(Boolean);
    const description = [post.caption, post.hashtags].filter(Boolean).join("\n\n");
    const uri = await ytStartUpload(token, {
      title: post.title || video.title, description, tags, privacy: process.env.YT_PRIVACY || "public", size: total, mime: video.mime || "video/mp4",
    });
    session = { post_id: post.id, session_uri: uri, offset_bytes: 0, total_bytes: total, updated_at: nowIso() };
    await repo.saveSession(session);
  }

  const start = session.offset_bytes;
  const end = Math.min(start + CHUNK, total) - 1;
  // The file is read from Cloudinary in 8 MB ranges. It is never loaded into the app UI.
  const chunk = await fetchRange(video.secure_url, start, end);
  const res = await ytUploadChunk(token, session.session_uri, chunk, start, total, video.mime || "video/mp4");
  if (res.done && res.videoId) {
    await repo.deleteSession(post.id);
    await repo.updatePost(post.id, {
      status: "posted", attempts: post.attempts + 1, external_id: res.videoId,
      external_url: `https://www.youtube.com/watch?v=${res.videoId}`, last_error: null, next_try_at: null, updated_at: nowIso(),
    });
    return `Uploaded to YouTube as ${res.videoId}.`;
  }
  await repo.saveSession({ ...session, offset_bytes: res.nextOffset, total_bytes: total, updated_at: nowIso() });
  await repo.updatePost(post.id, { status: "scheduled", next_try_at: nowIso(), updated_at: nowIso() });
  const mb = (n: number) => (n / 1048576).toFixed(1);
  return `Sent ${mb(res.nextOffset)} of ${mb(total)} MB to YouTube. The next chunk goes on the next run.`;
}

async function stepInstagram(post: Post, video: Video): Promise<string> {
  const repo = await getRepo();
  const missing = fileMissing(video);
  if (missing) throw new Error(missing);
  if (isMock()) {
    const meta = { ...(post.meta || {}) };
    if (!meta.container_id) {
      const cid = "mockcontainer" + post.id.replace(/[^a-z0-9]/gi, "").slice(-5);
      await repo.updatePost(post.id, { status: "scheduled", external_id: cid, meta: { ...meta, container_id: cid, step: "container" }, next_try_at: nowIso(), updated_at: nowIso() });
      return "Mock mode: Reel container created. Next run would check processing.";
    }
    const mid = "mockmedia" + post.id.replace(/[^a-z0-9]/gi, "").slice(-5);
    await repo.updatePost(post.id, {
      status: "posted", attempts: post.attempts + 1, external_id: mid, external_url: `https://www.instagram.com/reel/${mid}`,
      meta: { ...meta, step: "published" }, last_error: null, next_try_at: null, updated_at: nowIso(),
    });
    return "Mock mode: simulated publish to Instagram. No real Reel was posted.";
  }
  const { token, igId } = await igToken(post.account_id);
  const meta = { ...(post.meta || {}) };
  const containerId = (meta.container_id as string) || null;

  if (!containerId) {
    const caption = [post.caption, post.hashtags].filter(Boolean).join("\n\n");
    const id = await igCreateReelContainer(token, igId, video.secure_url, caption);
    await repo.updatePost(post.id, { status: "scheduled", external_id: id, meta: { ...meta, container_id: id, step: "container" }, next_try_at: nowIso(), updated_at: nowIso() });
    return "Instagram container created. Waiting for Instagram to process the video.";
  }

  const st = await igContainerStatus(token, containerId);
  if (st.status === "FINISHED") {
    const mediaId = await igPublish(token, igId, containerId);
    const link = await igPermalink(token, mediaId);
    await repo.updatePost(post.id, {
      status: "posted", attempts: post.attempts + 1, external_id: mediaId, external_url: link,
      meta: { ...meta, step: "published", container_id: containerId }, last_error: null, next_try_at: null, updated_at: nowIso(),
    });
    return `Published to Instagram as ${mediaId}.`;
  }
  if (st.status === "ERROR" || st.status === "EXPIRED") throw new Error(`Instagram could not process the video (${st.status}). ${st.detail}`.trim());
  await repo.updatePost(post.id, {
    status: "scheduled", meta: { ...meta, step: "container", container_id: containerId },
    next_try_at: new Date(Date.now() + 2 * 60_000).toISOString(), updated_at: nowIso(),
  });
  return `Instagram is still processing the video (${st.status}). The app checks again in 2 minutes.`;
}

/**
 * Process posts that are due. One short step per post per call. Safe to call
 * often. Each attempt is recorded in post_attempts (start on claim, finish with
 * the result) so the scheduler's work is observable and resumable.
 */
export async function runDuePosts(trigger: string, limit = 3): Promise<string> {
  const repo = await getRepo();
  await repo.releaseStuckPosts(new Date(Date.now() - 10 * 60_000).toISOString());
  const due = await repo.claimDuePosts(new Date().toISOString(), limit);
  if (!due.length) return "0 posts due";
  const notes: string[] = [];
  for (const post of due) {
    const kind = `post:${post.platform}`;
    // Record the attempt start (attempt = current attempts + 1, the one just made).
    const attemptNo = post.attempts + 1;
    const attemptId = crypto.randomUUID();
    await repo.addPostAttempt({ id: attemptId, post_id: post.id, attempt: attemptNo, started_at: nowIso(), finished_at: null, status: "running", message: "", error: null });
    const video = await repo.getVideo(post.video_id);
    const missing = fileMissing(video);
    try {
      if (missing) throw new Error(missing);
      const res = await logStep(kind, trigger, post.id, async () => (post.platform === "youtube" ? stepYoutube(post, video!) : stepInstagram(post, video!)));
      if (!res.ok) {
        const fresh = (await repo.getPost(post.id)) || post;
        await postFail(fresh, res.error || "Unknown error");
        await repo.finishPostAttempt(attemptId, { finished_at: nowIso(), status: "error", message: res.error || "Unknown error", error: res.error || "Unknown error" });
        notes.push(`${post.platform} post failed: ${res.error}`);
      } else {
        await repo.finishPostAttempt(attemptId, { finished_at: nowIso(), status: "ok", message: res.message, error: null });
        notes.push(`${post.platform}: ${res.message}`);
      }
    } catch (e) {
      // File missing or an unexpected throw: record the failure and schedule a retry.
      const err = errText(e);
      const fresh = (await repo.getPost(post.id)) || post;
      await postFail(fresh, err);
      await repo.finishPostAttempt(attemptId, { finished_at: nowIso(), status: "error", message: err, error: err });
      notes.push(`post ${post.id}: ${err}`);
    }
  }
  return notes.join(" | ");
}

export async function createPost(input: {
  videoId: string; platform: "youtube" | "instagram"; accountId: string; title?: string; caption?: string; hashtags?: string;
  scheduledAt: string; now?: boolean; keepFile?: boolean;
}): Promise<Post> {
  const repo = await getRepo();
  const video = await repo.getVideo(input.videoId);
  if (!video) throw new Error("Video not found in the library.");
  if (video.status !== "ready") throw new Error(video.status === "deleted" ? "The video file is gone. Upload it again first." : "The video file has not finished uploading yet.");
  const account = await repo.getAccount(input.accountId);
  if (!account || account.provider !== input.platform || account.status !== "connected") {
    throw new Error(`Pick a connected ${input.platform === "youtube" ? "YouTube" : "Instagram"} account for this post.`);
  }
  const now = nowIso();
  const post: Post = {
    id: crypto.randomUUID(), video_id: video.id, account_id: account.id, platform: input.platform,
    title: input.title ?? (input.platform === "youtube" ? video.title : ""),
    caption: input.caption ?? video.description ?? "", hashtags: input.hashtags ?? "",
    scheduled_at: input.now ? now : input.scheduledAt, status: "scheduled", attempts: 0,
    next_try_at: input.now ? now : input.scheduledAt, external_id: null, external_url: null, last_error: null,
    keep_file: Boolean(input.keepFile), meta: {}, created_at: now, updated_at: now,
  };
  await repo.addPost(post);
  return post;
}

/** Work on one post now, inside one server call, until it is posted or the time budget is used. */
export async function drivePost(postId: string, trigger: string, maxMs = 45000): Promise<string> {
  const repo = await getRepo();
  const started = Date.now();
  let post = await repo.getPost(postId);
  if (!post) throw new Error("Post not found.");
  if (post.status === "posted" || post.status === "cancelled") return `Post is already ${post.status}.`;
  const video = await repo.getVideo(post.video_id);
  const kind = `post:${post.platform}`;
  const id = await startRun(kind, trigger, post.id);
  const attemptNo = post.attempts + 1;
  const attemptId = crypto.randomUUID();
  await repo.addPostAttempt({ id: attemptId, post_id: postId, attempt: attemptNo, started_at: nowIso(), finished_at: null, status: "running", message: "", error: null });
  const notes: string[] = [];
  try {
    const missing = fileMissing(video);
    if (missing) throw new Error(missing);
    while (Date.now() - started < maxMs) {
      const msg = post.platform === "youtube" ? await stepYoutube(post, video!) : await stepInstagram(post, video!);
      notes.push(msg);
      post = (await repo.getPost(postId))!;
      if (post.status === "posted") break;
      const next = post.next_try_at ? new Date(post.next_try_at).getTime() : 0;
      if (next > Date.now() + 1000) break;
      if (post.platform === "instagram" && !isMock()) break;
    }
    const final = (await repo.getPost(postId))!;
    const text = notes.slice(-3).join(" | ") || "Step finished.";
    await finishRun(id, "ok", text);
    await repo.finishPostAttempt(attemptId, { finished_at: nowIso(), status: final.status === "posted" ? "ok" : "skipped", message: text, error: null });
    if (final.status === "posted") return `Posted. ${notes[notes.length - 1] || text}`;
    return `In progress: ${notes[notes.length - 1] || text}. The scheduler will continue on the next run.`;
  } catch (e) {
    const error = errText(e);
    await finishRun(id, "error", "Step failed.", error);
    const fresh = (await repo.getPost(postId)) || post;
    await postFail(fresh, error);
    await repo.finishPostAttempt(attemptId, { finished_at: nowIso(), status: "error", message: error, error });
    const after = await repo.getPost(postId);
    return `Failed: ${error}${after?.status === "scheduled" ? " A retry is scheduled." : " The post is marked failed. Retry it by hand after you fix the cause."}`;
  }
}

// ---------- auto-delete: 3 days after every post of a video succeeded ----------

export interface DeleteInfo {
  eligible_at: string | null; // when the 3-day clock ends
  will_delete: boolean; // true when all posts succeeded and the file is kept for now
  reason: string;
}

/** Explain when a video file will be deleted from Cloudinary. */
export async function deleteInfo(video: Video, posts: Post[]): Promise<DeleteInfo> {
  if (video.status === "deleted") return { eligible_at: null, will_delete: false, reason: "File already deleted from Cloudinary. The record, captions, stats and post links stay." };
  const mine = posts.filter((p) => p.video_id === video.id);
  if (mine.some((p) => p.keep_file)) return { eligible_at: null, will_delete: false, reason: "Kept: a post has the 'keep the file' switch on." };
  const pending = mine.filter((p) => ["scheduled", "working"].includes(p.status));
  if (pending.length) return { eligible_at: null, will_delete: false, reason: `Kept until ${pending.length} pending post(s) succeed.` };
  const failed = mine.filter((p) => p.status === "failed");
  if (failed.length) return { eligible_at: null, will_delete: false, reason: `Kept: ${failed.length} post is failed. Retry it, cancel it, or delete the file by hand.` };
  const posted = mine.filter((p) => p.status === "posted");
  if (!posted.length) return { eligible_at: null, will_delete: false, reason: "Kept: this video has no successful post yet." };
  const successAt = Math.max(...posted.map((p) => new Date(p.updated_at).getTime()));
  const eligible = successAt + VIDEO_TTL_DAYS * 86400_000;
  if (Date.now() < eligible) return { eligible_at: new Date(eligible).toISOString(), will_delete: true, reason: `Deletes ${VIDEO_TTL_DAYS} days after the last post succeeded.` };
  return { eligible_at: new Date(eligible).toISOString(), will_delete: true, reason: "Due for deletion on the next daily cleanup run." };
}

/** Daily cleanup: delete files from Cloudinary 3 days after all their posts succeeded. Keeps the record. */
export async function processAutoDeletes(trigger: string): Promise<string> {
  const repo = await getRepo();
  const [videos, posts] = await Promise.all([repo.listVideos(), repo.listPosts(1000)]);
  let deleted = 0;
  let kept = 0;
  const notes: string[] = [];
  for (const v of videos) {
    if (v.status !== "ready") continue;
    const mine = posts.filter((p) => p.video_id === v.id);
    if (mine.some((p) => p.keep_file)) { kept++; continue; }
    if (mine.some((p) => ["scheduled", "working", "failed"].includes(p.status))) { kept++; continue; }
    const posted = mine.filter((p) => p.status === "posted");
    if (!posted.length) { kept++; continue; }
    const successAt = Math.max(...posted.map((p) => new Date(p.updated_at).getTime()));
    if (Date.now() < successAt + VIDEO_TTL_DAYS * 86400_000) continue;
    const res = await logStep("storage:delete", trigger, v.id, async () => {
      if (!isMock() && v.cloudinary_public_id) {
        const r = await destroyVideo(v.cloudinary_public_id);
        await repo.updateVideo(v.id, { status: "deleted", deleted_at: nowIso() });
        return `Deleted the Cloudinary file for "${v.title}" (3 days after all its posts succeeded; Cloudinary result: ${r}). The record, captions, stats and post links stay.`;
      }
      await repo.updateVideo(v.id, { status: "deleted", deleted_at: nowIso() });
      return `Mock mode: marked the file for "${v.title}" as deleted (3 days after all its posts succeeded). The record stays.`;
    });
    if (res.ok) { deleted++; notes.push(res.message); }
    else notes.push(`delete failed for "${v.title}": ${res.error}`);
  }
  if (!deleted && !kept) return "No files to delete.";
  return notes.length ? notes.join(" | ") : `${deleted} deleted, ${kept} kept by rule.`;
}
