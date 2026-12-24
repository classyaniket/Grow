import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { getRepo } from "@/lib/repo";
import { createPost, drivePost } from "@/lib/posting";
import { errText } from "@/lib/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<Record<string, unknown>>(req);
  const action = String(body.action || "");
  const repo = await getRepo();

  try {
    if (action === "schedule") {
      const videoId = String(body.videoId || "");
      const platform = body.platform === "instagram" ? "instagram" : "youtube";
      const when = String(body.scheduledAt || "");
      const whenMs = new Date(when).getTime();
      if (!videoId) return bad("Pick a video.");
      if (!when || isNaN(whenMs)) return bad("Pick a date and time.");
      if (whenMs < Date.now() - 60_000) return bad("That time is in the past. Pick a future time, or use Post now.");
      const accountId = String(body.accountId || "");
      if (!accountId) return bad(`Pick a connected ${platform === "youtube" ? "YouTube" : "Instagram"} account for this post.`);
      const post = await createPost({
        videoId, platform, accountId,
        title: body.title !== undefined ? String(body.title).slice(0, 100) : undefined,
        caption: body.caption !== undefined ? String(body.caption).slice(0, 2200) : undefined,
        hashtags: body.hashtags !== undefined ? String(body.hashtags).slice(0, 400) : undefined,
        scheduledAt: new Date(whenMs).toISOString(), keepFile: body.keepFile === true,
      });
      return json({ ok: true, id: post.id });
    }
  } catch (e) {
    return bad(errText(e));
  }

  const id = String(body.id || "");
  const post = await repo.getPost(id);
  if (!post) return bad("Post not found.", 404);

  if (action === "retry") {
    await repo.updatePost(id, { status: "scheduled", attempts: 0, last_error: null, next_try_at: new Date().toISOString(), updated_at: new Date().toISOString() });
    const msg = await drivePost(id, "manual");
    return json({ ok: true, message: msg });
  }
  if (action === "publish_now") {
    const now = new Date().toISOString();
    await repo.updatePost(id, { status: "scheduled", scheduled_at: now, next_try_at: now, updated_at: now });
    const msg = await drivePost(id, "manual");
    return json({ ok: true, message: msg });
  }
  if (action === "cancel") {
    if (post.status === "posted") return bad("This post is already published. Cancel does not remove it from the platform.");
    await repo.updatePost(id, { status: "cancelled", next_try_at: null, updated_at: new Date().toISOString() });
    await repo.deleteSession(id);
    return json({ ok: true });
  }
  if (action === "delete") {
    if (post.status === "posted") return bad("Published posts stay in the log. Use Cancel for posts that are not posted.");
    await repo.updatePost(id, { status: "cancelled", next_try_at: null, updated_at: new Date().toISOString() });
    await repo.deleteSession(id);
    return json({ ok: true });
  }
  if (action === "reschedule") {
    const whenMs = new Date(String(body.scheduledAt || "")).getTime();
    if (isNaN(whenMs)) return bad("Pick a valid date and time.");
    await repo.updatePost(id, { status: "scheduled", scheduled_at: new Date(whenMs).toISOString(), next_try_at: new Date(whenMs).toISOString(), updated_at: new Date().toISOString() });
    return json({ ok: true });
  }
  if (action === "keep_file") {
    // Per-post "keep the file" switch. When on, the 3-day auto-delete skips this video.
    await repo.updatePost(id, { keep_file: body.keepFile === true, updated_at: new Date().toISOString() });
    return json({ ok: true, keepFile: body.keepFile === true });
  }
  if (action === "set_account") {
    const accountId = String(body.accountId || "");
    const acc = await repo.getAccount(accountId);
    if (!acc || acc.provider !== post.platform || acc.status !== "connected") {
      return bad(`Pick a connected ${post.platform === "youtube" ? "YouTube" : "Instagram"} account.`);
    }
    if (post.status === "posted") return bad("This post is already published. The account cannot change now.");
    await repo.updatePost(id, { account_id: acc.id, updated_at: new Date().toISOString() });
    return json({ ok: true });
  }
  return bad("Unknown action.");
}

export async function GET() {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const repo = await getRepo();
  return json({ posts: await repo.listPosts(200) });
}
