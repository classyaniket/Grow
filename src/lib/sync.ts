import { getRepo } from "./repo";
import { isMock, newId } from "./crypto";
import { logStep } from "./runs";
import { igComments, igMediaStats, igMe, igToken } from "./instagram";
import { ytAnalyticsPct, ytChannel, ytComments, ytToken, ytVideoStats } from "./youtube";

function today(): string {
  return new Date().toISOString().slice(0, 10);
}

/** Pull account stats, per-video stats and comments for every connected account. Logs one run row. */
export async function syncAll(trigger: string): Promise<{ ok: boolean; message: string; error: string | null }> {
  return logStep("sync", trigger, null, async () => {
    const repo = await getRepo();
    if (isMock()) return "Mock mode: sync simulated. Demo stats and comments stay as seeded.";
    const now = new Date().toISOString();
    const day = today();
    const errors: string[] = [];
    const notes: string[] = [];
    const accounts = (await repo.listAccounts()).filter((a) => a.status === "connected");
    const posts = (await repo.listPosts(1000)).filter((p) => p.status === "posted" && p.external_id);

    for (const acc of accounts) {
      const label = `${acc.provider === "youtube" ? "YouTube" : "Instagram"} ${acc.handle}`;
      try {
        if (acc.provider === "youtube") {
          const token = await ytToken(acc.id);
          const ch = await ytChannel(token);
          await repo.upsertAccountStat({ account_id: acc.id, platform: "youtube", day, followers: ch.followers, views: ch.views, likes: null, comments: null, media_count: ch.media_count, fetched_at: now });
          const mine = posts.filter((p) => p.platform === "youtube" && p.account_id === acc.id);
          const ids = mine.map((p) => p.external_id!).filter(Boolean);
          const stats = await ytVideoStats(token, ids);
          const pct = await ytAnalyticsPct(token, ids);
          for (const p of mine) {
            const s = stats[p.external_id!];
            if (!s) continue;
            const a = pct[p.external_id!];
            await repo.upsertVideoStat({
              video_id: p.video_id, platform: "youtube", account_id: acc.id, external_id: p.external_id!, day,
              views: s.views, likes: s.likes, comments: s.comments, shares: 0, saves: null, reach: null,
              watch_time_s: a?.watch_time_s ?? null, avg_view_pct: a?.avg_view_pct ?? null, fetched_at: now,
            });
          }
          const comments = await ytComments(token, ids);
          await repo.upsertComments(comments.map((c) => ({
            id: newId(), platform: "youtube" as const, account_id: acc.id, external_id: c.external_id, video_id: c.video_id,
            author: c.author, text: c.text, like_count: c.like_count, published_at: c.published_at, fetched_at: now,
            replied_at: null, reply_text: null, hidden_at: null, hide_reason: null, moderated_at: null,
          })));
          notes.push(`${label}: ${ids.length} videos, ${comments.length} comments`);
        } else {
          const { token } = await igToken(acc.id);
          const me = await igMe(token);
          await repo.upsertAccountStat({ account_id: acc.id, platform: "instagram", day, followers: me.followers, views: null, likes: null, comments: null, media_count: me.media_count, fetched_at: now });
          const mine = posts.filter((p) => p.platform === "instagram" && p.account_id === acc.id);
          let cc = 0;
          for (const p of mine) {
            try {
              const s = await igMediaStats(token, p.external_id!);
              await repo.upsertVideoStat({
                video_id: p.video_id, platform: "instagram", account_id: acc.id, external_id: p.external_id!, day,
                views: s.views, likes: s.likes, comments: s.comments, shares: s.shares, saves: s.saves, reach: s.reach,
                watch_time_s: null, avg_view_pct: null, fetched_at: now,
              });
            } catch (e) {
              errors.push(`${label} stats for one post: ${e instanceof Error ? e.message : String(e)}`);
            }
            try {
              const cs = await igComments(token, p.external_id!);
              cc += cs.length;
              await repo.upsertComments(cs.map((c) => ({
                id: newId(), platform: "instagram" as const, account_id: acc.id, external_id: c.external_id, video_id: p.external_id,
                author: c.author, text: c.text, like_count: c.like_count, published_at: c.published_at, fetched_at: now,
                replied_at: null, reply_text: null, hidden_at: null, hide_reason: null, moderated_at: null,
              })));
            } catch (e) {
              errors.push(`${label} comments for one post: ${e instanceof Error ? e.message : String(e)}`);
            }
          }
          notes.push(`${label}: ${mine.length} posts, ${cc} comments`);
        }
      } catch (e) {
        errors.push(`${label}: ${e instanceof Error ? e.message : String(e)}`);
      }
    }

    if (notes.length === 0 && errors.length === 0) return "No account is connected. Nothing to sync.";
    if (errors.length && notes.length === 0) throw new Error(errors.join(" | "));
    return `Synced. ${notes.join("; ")}.${errors.length ? " Some reads failed: " + errors.join(" | ") : ""}`;
  });
}
