import { getRepo } from "./repo";
import { isMock } from "./crypto";
import { errText, finishRun, startRun } from "./runs";
import { runDuePosts, processAutoDeletes } from "./posting";
import { processDueEntries } from "./dm";
import { syncAll } from "./sync";
import { igToken } from "./instagram";
import { replyOldComments, runModeration } from "./assist";
import { getSettings } from "./settings";

export interface TickResult {
  ok: boolean;
  source: string;
  summary: string;
  error: string | null;
  finished_at: string;
}

/**
 * One scheduler run. Short on purpose: each call moves each due post one step,
 * does a few follow checks or follow-ups, checks a few new comments for spam,
 * deletes old files once a day, and syncs stats at most every 6 hours.
 * Safe to call often; a lock in the database stops double work on the same post.
 */
export async function runTick(trigger: string, source: string): Promise<TickResult> {
  const repo = await getRepo();
  const runId = await startRun("tick", trigger, null, "Tick started.");
  await repo.heartbeat(source, "Tick started.");
  const parts: string[] = [];
  try {
    const posts = await runDuePosts(trigger, 2);
    parts.push(`Posts: ${posts}`);

    const dm = await processDueEntries(trigger, 5);
    parts.push(`DM: ${dm}`);

    // Comment moderation: only when new unchecked comments exist (one Gemini batch at most per tick).
    const settings = await getSettings();
    if (settings.moderation) {
      const comments = await repo.listComments({ limit: 500 });
      const unchecked = comments.filter((c) => !c.moderated_at && !c.hidden_at);
      if (unchecked.length) {
        const mod = await runModeration(trigger, 20);
        if (!mod.ok) parts.push(`Moderation: failed: ${mod.error}`);
        else if (!/^0 /.test(mod.message)) parts.push(`Moderation: ${mod.message}`);
      }
    }

    // Daily auto-delete: remove files from Cloudinary 3 days after all their posts succeeded.
    const lastDelete = await repo.lastRun({ kindPrefix: "storage:delete", status: "ok" });
    const dayAgo = new Date(Date.now() - 24 * 3600_000).toISOString();
    if (!lastDelete || lastDelete.started_at < dayAgo) {
      const del = await processAutoDeletes(trigger);
      parts.push(`Auto-delete: ${del}`);
    } else {
      parts.push("Auto-delete: not due yet");
    }

    // Token care for Instagram accounts (long-lived tokens last 60 days and are refreshed near expiry).
    if (!isMock()) {
      const accounts = (await repo.listAccounts()).filter((a) => a.provider === "instagram" && a.status === "connected");
      for (const acc of accounts) {
        try {
          await igToken(acc.id);
        } catch (e) {
          parts.push(`Instagram token check failed for ${acc.handle}: ${errText(e)}`);
        }
      }
    }

    // Sync stats at most every 6 hours.
    const sixHoursAgo = new Date(Date.now() - 6 * 3600_000).toISOString();
    const lastSync = await repo.lastRun({ kindPrefix: "sync", status: "ok" });
    if (!lastSync || lastSync.started_at < sixHoursAgo) {
      const sync = await syncAll(trigger);
      parts.push(`Sync: ${sync.ok ? "ok" : "failed: " + sync.error}`);
    } else {
      parts.push("Sync: not due yet");
    }

    const summary = parts.join(" || ");
    await finishRun(runId, "ok", summary);
    await repo.heartbeat(source, summary.slice(0, 500));
    return { ok: true, source, summary, error: null, finished_at: new Date().toISOString() };
  } catch (e) {
    const error = errText(e);
    await finishRun(runId, "error", parts.join(" || ") || "Tick failed.", error);
    await repo.heartbeat(source, `Tick failed: ${error}`.slice(0, 500));
    return { ok: false, source, summary: parts.join(" || "), error, finished_at: new Date().toISOString() };
  }
}

export { replyOldComments };
