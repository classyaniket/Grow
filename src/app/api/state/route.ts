import { requireOwner } from "@/lib/auth";
import { json } from "@/lib/api";
import { getRepo } from "@/lib/repo";
import { isMock } from "@/lib/crypto";
import { getHealth } from "@/lib/health";
import { dmStats } from "@/lib/dm";
import { estimateUsage, SERVICE_LIMITS } from "@/lib/limits";
import { getUsage, posterUrl } from "@/lib/cloudinary";
import { getSettings, getOldReplyCount } from "@/lib/settings";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const repo = await getRepo();
  const [accounts, videos, posts, flows, entries, messages, events, runs, reports, comments, videoStats, accountStats, heartbeats, health, counts] = await Promise.all([
    repo.listAccounts(), repo.listVideos(), repo.listPosts(150), repo.listFlows(), repo.listEntries({ limit: 300 }),
    repo.listMessages({ limit: 100 }), repo.listDmEvents(80), repo.listRuns(80), repo.listReports(undefined, 12),
    repo.listComments({ limit: 200 }), repo.listVideoStats({ limit: 300 }), repo.listAccountStats(undefined, 40),
    repo.listHeartbeats(), getHealth(), repo.countRows(),
  ]);
  const flowStats = await dmStats();
  const settings = await getSettings();
  const day = new Date().toISOString().slice(0, 10);
  const [oldReplyCount, cloud] = await Promise.all([
    getOldReplyCount(day),
    getUsage({ get: (k) => repo.getKV(k), set: (k, v) => repo.setKV(k, v) }),
  ]);
  const storageMb = videos.filter((v) => v.status !== "deleted").reduce((a, v) => a + v.size_bytes, 0) / 1048576;
  const host = (process.env.APP_URL || (req.headers.get("host") ? `https://${req.headers.get("host")}` : "")).replace(/\/$/, "");
  const posters: Record<string, string> = {};
  for (const v of videos) {
    if (v.status !== "deleted" && v.cloudinary_public_id) posters[v.id] = posterUrl(v.cloudinary_public_id);
  }
  return json({
    mock: isMock(),
    now: new Date().toISOString(),
    accounts, videos, posters, posts, flows, flowStats, entries, messages, events, runs, reports, comments,
    videoStats, accountStats, heartbeats, health, counts,
    settings, oldReplyToday: { day, used: oldReplyCount, cap: settings.old_reply_cap },
    cloud,
    usage: estimateUsage(counts, storageMb, cloud),
    services: SERVICE_LIMITS,
    mcp: {
      url: `${host}/api/mcp`,
      oauth: Boolean(host),
      passphrase_set: Boolean(process.env.MCP_PASSPHRASE || process.env.APP_PASSPHRASE || isMock()),
      static_token_set: Boolean(process.env.MCP_TOKEN),
    },
    setup: {
      app_passphrase: Boolean(process.env.APP_PASSPHRASE || isMock()),
      database: Boolean(process.env.DATABASE_URL || isMock()),
      cloudinary: Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET || isMock()),
      gemini: Boolean(process.env.GEMINI_API_KEY || isMock()),
      google: Boolean(process.env.GOOGLE_CLIENT_ID && process.env.GOOGLE_CLIENT_SECRET || isMock()),
      meta: Boolean((process.env.IG_APP_ID || process.env.META_APP_ID) && (process.env.IG_APP_SECRET || process.env.META_APP_SECRET) || isMock()),
      cron_secret: Boolean(process.env.CRON_SECRET || isMock()),
      app_url: host,
    },
  });
}
