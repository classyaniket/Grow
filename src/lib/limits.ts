import type { CloudinaryUsage } from "./cloudinary";

export interface ServiceLimit {
  name: string;
  use: string;
  free_limit: string;
  watch: string; // the free limit that is closest to being hit
  where: string;
}

export const SERVICE_LIMITS: ServiceLimit[] = [
  {
    name: "Vercel Hobby",
    use: "Hosts the app pages and the server code (the API).",
    free_limit: "Personal use only. About 1M function calls, 100 GB transfer and 4 CPU-hours a month. Each function call can run up to 300 seconds (this app sets 60). Vercel Cron: once a day only.",
    watch: "CPU-hours a month, because the YouTube upload reads the file from Cloudinary in 8 MB chunks. A 100 MB video takes about 13 short runs. Phone uploads go straight to Cloudinary, so they do not use Vercel time. A daily Vercel cron backs up the main scheduler.",
    where: "vercel.com/docs/plans/hobby",
  },
  {
    name: "cron-job.org",
    use: "Calls the app every 5 minutes to run the scheduler (posts, retries, follow checks, follow-ups, comment checks).",
    free_limit: "Free. Up to once a minute. Each call stops after 30 seconds. It keeps the last 50 runs. It turns a job off after 25 failures in a row.",
    watch: "The 30 second timeout. The tick is built to finish fast: one step per post per run, one 8 MB chunk per run. If the app fails 25 times in a row, the job stops. The health card then says the scheduler is late.",
    where: "cron-job.org/en/faq",
  },
  {
    name: "Neon Postgres",
    use: "Stores accounts, posts, logs, stats, comments, DM flows and reports.",
    free_limit: "1 GB database, 100 compute-hours a month per project, scales to zero after 5 minutes idle.",
    watch: "Compute hours. A 5-minute tick keeps it awake about 1/12 of the day, about 60 hours a month. Keep the project count at one.",
    where: "neon.com/docs/introduction/plans",
  },
  {
    name: "Cloudinary (free plan)",
    use: "Stores video files, delivers the secure link to Instagram and YouTube, deletes the file 3 days after posting, and serves poster images. Phone uploads are signed and go straight from the phone to Cloudinary.",
    free_limit: "No card needed. 25 credits a month, shared between storage, delivery and transformations. 1 credit = 1 GB stored, or 1 GB delivered (views), or 1,000 transformations. Up to 100 MB per video file. Admin API: about 500 requests per hour. Total storage on the free plan is limited to about 25 GB.",
    watch: "The 25 credits a month, shared three ways. 1 GB stored for a month costs 1 credit. Every 1 GB of video delivery (including the YouTube upload reading the file and Instagram fetching it) costs 1 credit. A 100 MB file viewed 10 times costs about 1 credit. That is why files auto-delete 3 days after posting, and why the app never plays videos inside itself. Check the used credits at the top of this page.",
    where: "cloudinary.com/pricing",
  },
  {
    name: "Google Gemini API",
    use: "Writes reports, advice, stuck-video reasons, comment auto-replies in the owner's voice, spam/abuse flags and optional caption suggestions.",
    free_limit: "Free tier, no card. Limits depend on the model and show in Google AI Studio. Quick tasks (replies, moderation, captions) use the flash-lite model (about 500 requests a day on the free tier). Reports use the flash model (about 20 requests a day).",
    watch: "Requests per day. Comment moderation batches up to 25 comments in one request. Old-comment replies use one request each and stop at the daily cap (default 20). Free-tier prompts may be used by Google to improve its products.",
    where: "aistudio.google.com/docs/rate-limits",
  },
  {
    name: "YouTube Data API",
    use: "Uploads videos and reads stats and comments, replies to comments.",
    free_limit: "100 uploads a day. 10,000 units a day for other calls. Uploads cost 1 unit, replies cost 50 units, stats and comment reads are cheap.",
    watch: "10,000 units a day. Comment replies cost 50 units each, so keep old-comment replies on YouTube modest. Connect the account again if the Google app stays in Testing mode, because tokens then last only 7 days.",
    where: "developers.google.com/youtube/v3/determine_quota_cost",
  },
  {
    name: "Instagram API (Meta)",
    use: "Publishes Reels, reads stats and comments, hides spam comments, replies under comments, receives webhooks, sends DMs.",
    free_limit: "No cost. Per professional account: 750 private replies to comments per hour, one private reply per comment, sent within 7 days. Replies in a conversation: 24 hours after the person's last message. Hiding comments and public replies are free of the 24 hour rule.",
    watch: "The 24-hour reply window and the one-private-reply rule. Follow-ups and DMs after the prompt need a reply from the person. Free with Standard Access for your own account. Webhooks from other people may need Advanced Access, which is free but needs App Review. Two Instagram accounts per app user are allowed in the app.",
    where: "developers.facebook.com/documentation/instagram-platform/overview",
  },
  {
    name: "GitHub",
    use: "Holds the code. Vercel deploys from it.",
    free_limit: "Free for private repositories.",
    watch: "Nothing close for one user.",
    where: "github.com/pricing",
  },
];

export interface UsageLine {
  label: string;
  value: string;
  pct: number | null;
}

/** Rough helpers for the limits page. These are estimates from stored rows, not live billing data. */
export function estimateUsage(
  counts: { videos: number; runs: number; dmEntries: number; comments: number; posts: number },
  storageMb: number,
  cloud: CloudinaryUsage | null,
): UsageLine[] {
  const lines: UsageLine[] = [];
  if (cloud) {
    const pct = cloud.credits_limit > 0 ? Math.min(100, (cloud.credits_used / cloud.credits_limit) * 100) : 0;
    lines.push({
      label: "Cloudinary credits used this month",
      value: `${cloud.credits_used.toFixed(2)} of ${cloud.credits_limit} credits`,
      pct,
    });
    const parts: string[] = [];
    if (cloud.storage_gb != null) parts.push(`stored ${cloud.storage_gb.toFixed(3)} GB`);
    if (cloud.bandwidth_gb != null) parts.push(`delivered ${cloud.bandwidth_gb.toFixed(3)} GB`);
    if (cloud.transformations != null) parts.push(`${Math.round(cloud.transformations)} transformations`);
    if (parts.length) lines.push({ label: "Cloudinary breakdown (live)", value: parts.join(", "), pct: null });
  } else {
    lines.push({
      label: "Cloudinary credits used this month",
      value: "Live usage not available yet. Add the Cloudinary keys to read it. Estimate below.",
      pct: null,
    });
  }
  lines.push({
    label: "Cloudinary storage now (estimate from the library)",
    value: `${storageMb.toFixed(1)} MB stored. 1024 MB stored for a month costs 1 credit.`,
    pct: Math.min(100, (storageMb / 1024 / 25) * 100),
  });
  lines.push({
    label: "Scheduler runs this month (estimate, 1 per 5 min)",
    value: "about 8,640 calls of unlimited free calls",
    pct: null,
  });
  lines.push({
    label: "DB rows stored",
    value: `${counts.runs + counts.dmEntries + counts.comments + counts.videos + counts.posts} rows of 1 GB`,
    pct: Math.min(100, (counts.runs + counts.dmEntries + counts.comments + counts.videos + counts.posts) / 2000),
  });
  return lines;
}
