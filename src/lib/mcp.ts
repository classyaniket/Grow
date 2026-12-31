import { getRepo } from "./repo";
import { isMock, newId } from "./crypto";
import { getHealth, healthAsText } from "./health";
import { drivePost, createPost, deleteInfo } from "./posting";
import { runTick } from "./tick";
import { runReport, dataForMcp } from "./reports";
import { syncAll } from "./sync";
import { dmStats } from "./dm";
import { createFlow, updateFlow, TRIGGER_LABEL, type FlowInput } from "./flows";
import { fmtDateTime, STAGE_LABEL, POST_STATUS_LABEL } from "./format";
import { appUrl } from "./api";
import { createUploadToken, getUploadToken, tokenExpired } from "./uploadToken";
import { checkVideoSize, destroyVideo, mockSecureUrl, uploadFromUrl } from "./cloudinary";
import { replyOldComments, runModeration, suggestCaption } from "./assist";
import { getOldReplyCount, getSettings } from "./settings";
import { ytToken, listOwnChannels, listOwnVideos, getVideo, updateVideoSnippet, setThumbnail } from "./youtube";
import { MAX_VIDEO_MB, type Account, type DmFlow, type Platform, type Video } from "./types";

export interface McpTool {
  name: string;
  description: string;
  inputSchema: Record<string, unknown>;
}

const S = (props: Record<string, unknown> = {}, required: string[] = []) => ({ type: "object", properties: props, required, additionalProperties: false });
const str = (description: string) => ({ type: "string", description });
const num = (description: string) => ({ type: "number", description });
const bool = (description: string) => ({ type: "boolean", description });
const strArr = (description: string) => ({ type: "array", items: { type: "string" }, description });

export const TOOLS: McpTool[] = [
  { name: "health_check", description: "Answer three plain questions from stored logs and heartbeats: did the scheduler run, did posting work, did DM automation work. Each answer has the last time it worked and the reason if it did not. Shows a failed public comment reply with its reason. Call this first when asked if automation is working.", inputSchema: S() },
  { name: "get_dm_automation_health", description: "DM automation health only: last webhook, last DM success and failure, last public comment reply success and failure, enabled flows, entries waiting for a follow check or follow-up.", inputSchema: S() },
  { name: "list_accounts", description: "List the connected accounts (up to 3 YouTube and 3 Instagram). Use the account id or handle when posting or when creating a DM flow.", inputSchema: S() },

  // ----- the upload loop: request link -> owner uploads on phone -> check_upload -> post -----
  { name: "request_upload_link", description: "Start the upload loop. Returns a short single-use upload link (valid 30 minutes) that opens the app's upload page on the owner's phone. The owner uploads the video there (the file goes straight to Cloudinary and must be 100 MB or less), then says it is done. After that call check_upload.", inputSchema: S({ note: str("Optional note shown on the upload page, for example the reel title") }) },
  { name: "check_upload", description: "Say whether the video from an upload link has arrived in the library: its size, id, title and status. Pass upload_token (or video_id). NEVER call post_to_platforms until this says the video arrived with status ready.", inputSchema: S({ upload_token: str("The token from request_upload_link"), video_id: str("Or a known video id") }) },
  { name: "post_to_platforms", description: "Post a video that has already arrived (check_upload must say ready). Platforms: instagram, youtube, or both. Caption/description are written by you (Claude) and sent as given; the app never writes them for you. Without schedule_at the post goes out now; with schedule_at (ISO 8601 with timezone) it is scheduled. account: account id or handle (optional; the default account for that platform is used when there is only one).", inputSchema: S({
    video_id: str("Video id from check_upload or list_videos"), platforms: str("instagram | youtube | both"),
    caption: str("Caption for Instagram, or description fallback for YouTube"), title: str("YouTube title (optional)"), description: str("YouTube description (optional)"),
    hashtags: str("Hashtags (optional)"), account: str("Account id or handle for both platforms (optional)"),
    account_instagram: str("Instagram account id or handle (optional)"), account_youtube: str("YouTube account id or handle (optional)"),
    schedule_at: str("ISO 8601 time, for example 2026-12-25T18:00:00Z. Leave out to post now."), keep_file: bool("Keep the Cloudinary file after posting (default false, file deletes 3 days after posting)"),
  }, ["video_id", "platforms"]) },
  { name: "get_post_status", description: "Read the status of one post (or all posts of a video): scheduled, working, posted, failed or cancelled, with the platform link, last error and when the file will auto-delete.", inputSchema: S({ post_id: str("Post id (optional if video_id is given)"), video_id: str("Video id (optional)") }) },
  { name: "add_video_from_url", description: "Fetch a public video URL into the library through Cloudinary. Same 100 MB limit per video as the phone upload. Useful when the AI made a video and hosts it at a public URL.", inputSchema: S({ url: str("Public https video URL"), title: str("Video title"), description: str("Optional notes") }, ["url", "title"]) },

  // ----- DM flows -----
  { name: "list_dm_flows", description: "List all DM flows with the Instagram account they belong to, on/off state, trigger, keywords, gate, auto-reply and follow-up settings.", inputSchema: S() },
  { name: "get_dm_flow", description: "Read one DM flow in full, including account, all texts, button labels and auto-reply text.", inputSchema: S({ flow_id: str("Flow id") }, ["flow_id"]) },
  { name: "create_dm_flow", description: "Create a DM flow for one Instagram account (account_id optional when only one Instagram account exists). It starts turned OFF unless enabled=true. Trigger types: any_post, next_post, specific_post, story_reply, dm_keyword. Keywords ignore capital letters. When the prompt DM goes out on a keyword comment, the app also replies under that comment in the owner's voice using auto_reply_text.", inputSchema: S({
    account_id: str("Instagram account id from list_accounts (optional when one exists)"),
    name: str("Flow name"), trigger_type: str("any_post | next_post | specific_post | story_reply | dm_keyword"), media_id: str("Instagram media id, only for specific_post"),
    keywords: strArr("Keywords (case-insensitive). Not needed when match_any is true."), match_any: bool("true = any comment or any DM matches, no keyword needed"), whole_word: bool("true = keyword must be a separate word (default true)"),
    prompt_text: str("Prompt text shown before the follow gate"), visit_button_label: str("Visit profile button label (max 20 chars)"), confirm_button_label: str("I'm following button label (max 20 chars)"),
    gate: bool("true = ask to follow first and check with the Instagram API before sending the link"), link_text: str("The DM text that holds the link"),
    code_word: str("Word the person replies if Instagram refuses the follow check (default DONE)"), follow_up: bool("true = send one reminder inside the 24h window if the person replied and did not click"),
    follow_up_text: str("Reminder DM text"), follow_up_delay_minutes: num("Minutes after the person's last reply before the reminder (max 1400)"),
    auto_reply: bool("true = also reply under the keyword comment automatically (default true)"), auto_reply_text: str("Text of the public reply before voice rewrite. Default: link dm me bheja hai, dm check karo"),
    enabled: bool("Turn the flow on now (default false)"),
  }, ["name", "trigger_type", "prompt_text", "link_text"]) },
  { name: "update_dm_flow", description: "Change a DM flow: account, texts, keywords, gate, auto-reply, follow-up, trigger. Only the fields you pass change.", inputSchema: S({
    flow_id: str("Flow id"), account_id: str("Instagram account id"), name: str("Flow name"), trigger_type: str("any_post | next_post | specific_post | story_reply | dm_keyword"), media_id: str("Instagram media id or empty string"),
    keywords: strArr("Keywords"), match_any: bool("Any comment or DM matches"), whole_word: bool("Whole word matching"), prompt_text: str("Prompt text"),
    visit_button_label: str("Button label"), confirm_button_label: str("Button label"), gate: bool("Follow gate on/off"), link_text: str("Link DM text"),
    code_word: str("Code word"), follow_up: bool("Follow-up on/off"), follow_up_text: str("Reminder text"), follow_up_delay_minutes: num("Delay in minutes"),
    auto_reply: bool("Comment auto-reply on/off"), auto_reply_text: str("Public reply text"), enabled: bool("On/off"),
  }, ["flow_id"]) },
  { name: "set_dm_flow_enabled", description: "Turn one DM flow on or off.", inputSchema: S({ flow_id: str("Flow id"), enabled: bool("true to turn on, false to turn off") }, ["flow_id", "enabled"]) },
  { name: "get_dm_flow_stats", description: "Numbers for one flow or all flows: people entered, prompt sent, follow confirmed by the API, got the link, clicked, failed, comment auto-replies ok and failed.", inputSchema: S({ flow_id: str("Flow id (optional)") }) },
  { name: "list_dm_entries", description: "Recent people in DM flows with their stage, follow check result, comment auto-reply result and timestamps. Stage 'follow_confirmed' is set only by a true answer from the Instagram API.", inputSchema: S({ flow_id: str("Flow id (optional)"), stage: str("Filter by stage (optional)"), limit: num("Max rows (default 25)") }) },
  { name: "list_dm_events", description: "Recent DM and comment events: matched comments, DMs, button taps, code replies, public comment replies (ok and failed with reason), moderation hides, link clicks.", inputSchema: S({ limit: num("Max rows (default 30)") }) },

  // ----- posts -----
  { name: "list_posts", description: "List scheduled, posted, failed and cancelled posts for YouTube and Instagram, with the account name.", inputSchema: S({ status: str("Filter by status (optional)"), limit: num("Max rows (default 25)") }) },
  { name: "get_post", description: "Read one post: status, scheduled time, attempts, last error, platform link, keep-file flag.", inputSchema: S({ post_id: str("Post id") }, ["post_id"]) },
  { name: "list_videos", description: "List videos in the library with status (ready or deleted), size in MB, Cloudinary public id and when the file will auto-delete.", inputSchema: S() },
  { name: "schedule_post", description: "Schedule a library video on YouTube or Instagram at a future time (ISO 8601 with timezone). Pick the account with account (id or handle).", inputSchema: S({
    video_id: str("Video id from list_videos"), platform: str("youtube or instagram"), scheduled_at: str("ISO 8601 time, for example 2026-12-25T18:00:00Z"),
    account: str("Account id or handle (optional)"), title: str("YouTube title (optional)"), caption: str("Caption or description (optional)"), hashtags: str("Hashtags (optional)"), keep_file: bool("Keep the file after posting (optional)"),
  }, ["video_id", "platform", "scheduled_at"]) },
  { name: "publish_now", description: "Post a library video now on YouTube or Instagram. YouTube uploads in 8 MB chunks; any rest runs on the next scheduler tick.", inputSchema: S({
    video_id: str("Video id"), platform: str("youtube or instagram"), account: str("Account id or handle (optional)"), title: str("YouTube title (optional)"), caption: str("Caption (optional)"), hashtags: str("Hashtags (optional)"), keep_file: bool("Keep the file after posting (optional)"),
  }, ["video_id", "platform"]) },
  { name: "retry_post", description: "Retry a failed or scheduled post now.", inputSchema: S({ post_id: str("Post id") }, ["post_id"]) },
  { name: "cancel_post", description: "Cancel a post that is not published yet.", inputSchema: S({ post_id: str("Post id") }, ["post_id"]) },

  // ----- stats, comments, moderation, reports -----
  { name: "get_stats", description: "Stats for each connected account and for each video, from stored daily snapshots. Optional filters: video_id, platform, account.", inputSchema: S({ video_id: str("Optional video id"), platform: str("youtube or instagram (optional)"), account: str("Account id or handle (optional)") }) },
  { name: "get_data_summary", description: "Return a compact raw summary of the owner's stored account stats, per-video stats and recent comments. Use this as context before running an analysis or answering a data question. No AI call is made.", inputSchema: S() },
  // ----- YouTube video metadata (Phase 11) -----
  { name: "list_youtube_channels", description: "List the YouTube channels owned by the connected YouTube account. Returns each channel's id, title, handle and description. Use the channel id when the owner asks about a specific channel.", inputSchema: S({ account: str("Account id or handle (optional; the only connected YouTube account is used when there is just one)") }) },
  { name: "list_my_youtube_videos", description: "List the videos uploaded by the connected YouTube account, newest first, with id, title, description, tags, category and publish time. Cap at 50 by default; pass limit for fewer.", inputSchema: S({ account: str("Account id or handle (optional)"), limit: num("Max videos (default 50, max 50)") }) },
  { name: "get_youtube_video", description: "Read one YouTube video by id: its full snippet (title, description, tags, category, languages) and statistics (views, likes, comments). Use this before editing so you know what will be preserved.", inputSchema: S({ video_id: str("The YouTube video id"), account: str("Account id or handle (optional)") }, ["video_id"]) },
  { name: "update_youtube_video_metadata", description: "Update a YouTube video's metadata. Change title only, description only, or both. Tags may also be set. Every snippet field you do not send is preserved exactly. Call get_youtube_video first to see the current values.", inputSchema: S({ video_id: str("The YouTube video id"), title: str("New title (optional)"), description: str("New description (optional)"), tags: strArr("New tags (optional; replaces the whole tag list)") }, ["video_id"]) },
  { name: "set_youtube_video_thumbnail", description: "Set the thumbnail for a YouTube video. Pass the image as a base64-encoded JPEG (or a data:image/jpeg;base64,... URL). The image is sent to YouTube and set as the video's thumbnail.", inputSchema: S({ video_id: str("The YouTube video id"), thumbnail_base64: str("Base64-encoded JPEG image (or a data:image/jpeg;base64,... URL)") }, ["video_id", "thumbnail_base64"]) },
  { name: "get_comments", description: "Recent stored comments on the owner's posts, with hidden/replied state.", inputSchema: S({ platform: str("youtube or instagram (optional)"), account: str("Account id or handle (optional)"), limit: num("Max rows (default 40)") }) },
  { name: "run_moderation", description: "Check new comments now: hide spam/abuse flagged by Gemini and comments with the owner's banned words. Logs every hide. Undo one hide in the app.", inputSchema: S() },
  { name: "reply_old_comments", description: "Reply once to comments older than 7 days that have no reply yet, in the owner's voice, up to the daily cap (default 20). Works on Instagram and YouTube comments of connected accounts.", inputSchema: S({ limit: num("How many to try in this run (default 8, max 20)") }) },
  { name: "get_reports", description: "Saved AI reports: advice, stuck-video explanations, audience summary, content ideas.", inputSchema: S({ kind: str("advice | stuck | audience | ideas (optional)"), limit: num("Max rows (default 5)") }) },
  { name: "run_analysis", description: "Run a Gemini report now and save it: advice, audience, ideas, or stuck (needs video_id).", inputSchema: S({ kind: str("advice | audience | ideas | stuck"), video_id: str("Needed for stuck") }, ["kind"]) },
  { name: "suggest_caption", description: "OPTIONAL. Ask Gemini for a caption or description idea. Returns text only, saves nothing and never overwrites a caption you wrote. Only use it when the owner asks for caption help.", inputSchema: S({ title: str("Video title"), platform: str("instagram or youtube (optional)"), description: str("Video notes (optional)"), notes: str("Extra notes (optional)") }, ["title"]) },
  { name: "run_sync", description: "Pull fresh stats and comments from YouTube and Instagram for every connected account.", inputSchema: S() },
  { name: "run_tick", description: "Run the scheduler now: due posts, retries, follow checks, follow-ups, comment moderation, auto-delete if due, and sync if due.", inputSchema: S() },
  { name: "list_runs", description: "Read the automation run log: every post step, DM step, comment reply, moderation, file delete, sync, tick and webhook.", inputSchema: S({ kind_prefix: str("Filter, for example 'post:', 'dm:', 'comment:', 'storage:delete', 'tick', 'sync'"), limit: num("Max rows (default 30)"), only_errors: bool("Show errors only") }) },
];

function accountLine(a: Account): string {
  return `${a.id} | ${a.provider} | ${a.name} (${a.handle}) | colour ${a.color} | ${a.status}`;
}

function accountLabel(accounts: Account[], id: string): string {
  const a = accounts.find((x) => x.id === id);
  return a ? `${a.name} (${a.handle})` : id;
}

function flowText(f: DmFlow, accounts: Account[]): string {
  return [
    `Flow ${f.id}: "${f.name}" — ${f.enabled ? "ON" : "OFF"}`,
    `Instagram account: ${accounts.find((a) => a.id === f.account_id)?.name || f.account_id} (${accounts.find((a) => a.id === f.account_id)?.handle || "?"})`,
    `Trigger: ${TRIGGER_LABEL[f.trigger_type]}${f.media_id ? ` (post: ${f.media_id})` : ""}`,
    `Keywords: ${f.match_any ? `ANY ${f.trigger_type === "dm_keyword" ? "DM" : "comment"} (no keyword needed)` : f.keywords.join(", ") || "(none)"} · whole word: ${f.whole_word}`,
    `Gate: ${f.gate ? "on (real API follow check before the link)" : "off (link sent at once)"}`,
    `Prompt: ${f.prompt_text}`,
    `Buttons: "${f.visit_button_label}" / "${f.confirm_button_label}" · code word: ${f.code_word}`,
    `Link DM: ${f.link_text}`,
    `Comment auto-reply: ${f.auto_reply ? `on, text "${f.auto_reply_text}" (rewritten in the owner's voice when voice samples are saved)` : "off"}`,
    `Follow-up: ${f.follow_up && f.follow_up_text ? `on, ${f.follow_up_delay_minutes} min after the person's last reply, only inside the 24h window: "${f.follow_up_text}"` : "off"}`,
  ].join("\n");
}

function videoLine(v: Video): string {
  return `${v.id} | "${v.title}" | ${v.status} | ${(v.size_bytes / 1048576).toFixed(1)} MB | public_id ${v.cloudinary_public_id || "(none)"} | created ${v.created_at}${v.deleted_at ? ` | file deleted ${v.deleted_at}` : ""}`;
}

/**
 * Resolve the account an MCP tool call targets. Never silently default to the
 * first account when more than one is connected for the platform — that would
 * let Claude edit/post to an arbitrary account. Require an explicit selection
 * (id/handle/name) when the choice is ambiguous.
 */
export async function resolveAccountForTool(
  a: Record<string, unknown>, platform: Platform, accounts: Account[], specificKey?: string,
): Promise<Account> {
  const raw = (specificKey && a[specificKey] !== undefined ? String(a[specificKey]) : a.account !== undefined ? String(a.account) : "").trim().toLowerCase();
  const usable = accounts.filter((x) => x.provider === platform && x.status === "connected");
  if (raw) {
    const hit = usable.find((x) => x.id.toLowerCase() === raw || x.handle.toLowerCase().replace(/^@/, "") === raw.replace(/^@/, "") || x.name.toLowerCase() === raw);
    if (!hit) {
      const other = accounts.find((x) => x.id.toLowerCase() === raw || x.handle.toLowerCase().replace(/^@/, "") === raw.replace(/^@/, ""));
      if (other && other.provider !== platform) throw new Error(`Account ${other.name} is a ${other.provider} account, not ${platform}.`);
      throw new Error(`No connected ${platform} account matches "${raw}". Call list_accounts to see the accounts.`);
    }
    return hit;
  }
  if (usable.length === 0) throw new Error(`No ${platform} account is connected. Connect one in the app first (More → Connections).`);
  if (usable.length === 1) return usable[0];
  const listed = usable.map((x) => `${x.name} (${x.handle}, id ${x.id})`).join("; ");
  throw new Error(
    `More than one ${platform} account is connected (${listed}). Specify which one with the account id or handle.`,
  );
}

// Backwards-compatible internal alias used by execute().
const resolveAccount = resolveAccountForTool;

async function execute(name: string, a: Record<string, unknown>): Promise<string> {
  const repo = await getRepo();
  const s = (k: string) => (a[k] === undefined || a[k] === null ? "" : String(a[k]));
  const n = (k: string, d: number) => (a[k] === undefined || a[k] === null || isNaN(Number(a[k])) ? d : Math.min(Math.max(Math.round(Number(a[k])), 1), 200));

  switch (name) {
    case "health_check": {
      const h = await getHealth();
      return healthAsText(h);
    }
    case "get_dm_automation_health": {
      const h = await getHealth();
      const dmAns = h.answers.find((x) => x.key === "dm")!;
      const d = h.details.dm;
      return [
        `${dmAns.status === "ok" ? "[OK]" : dmAns.status === "idle" ? "[NOT PROVEN YET]" : "[NEEDS ATTENTION]"} Did DM automation work?`,
        dmAns.answer, dmAns.reason ? `Reason: ${dmAns.reason}` : "",
        `Last webhook: ${d.last_webhook_at || "never"}; last DM success: ${d.last_ok_at || "never"}; last DM failure: ${d.last_error_at || "never"}${d.last_error ? ` (${d.last_error})` : ""}`,
        `Last public comment reply success: ${d.reply_last_ok_at || "never"}; last failure: ${d.reply_last_error_at || "never"}${d.reply_last_error ? ` (${d.reply_last_error})` : ""}`,
        `Enabled flows: ${d.enabled_flows}; waiting for follow check: ${d.waiting_follow}; follow-ups due: ${d.waiting_follow_up}`,
        isMock() ? "MOCK MODE: this is demo data. No real Instagram calls were made." : "",
        `Checked at ${h.generated_at}.`,
      ].filter(Boolean).join("\n");
    }
    case "list_accounts": {
      const accounts = await repo.listAccounts();
      if (!accounts.length) return "No accounts connected. Connect up to 3 YouTube and 3 Instagram accounts in the app (More → Connections).";
      return accounts.map(accountLine).join("\n");
    }
    case "request_upload_link": {
      const t = await createUploadToken(s("note") || null);
      const link = `${appUrl()}/upload?t=${t.token}`;
      return [
        "Upload link ready. Single use, valid for 30 minutes.",
        `Link: ${link}`,
        `Token: ${t.token}`,
        `Tell the owner: open this link on the phone, pick the video (max ${MAX_VIDEO_MB} MB), upload it there, then come back and say it is done.`,
        "The video file goes straight from the phone to Cloudinary with a signed upload. It does not pass through the app server.",
        "After the owner confirms, call check_upload with this token. Do not call post_to_platforms before check_upload says the video arrived with status ready.",
      ].join("\n");
    }
    case "check_upload": {
      const tokenStr = s("upload_token");
      let videoId = s("video_id");
      const extra: string[] = [];
      if (tokenStr) {
        const t = await getUploadToken(tokenStr);
        if (!t) return "Unknown upload link. Call request_upload_link for a new one.";
        if (t.video_id) videoId = t.video_id;
        else if (tokenExpired(t)) return `The upload link expired at ${t.expires_at}. The video did not arrive. Call request_upload_link for a fresh link.`;
        else return `Not arrived yet. The owner has not finished the upload. The link is valid until ${t.expires_at}. Ask the owner to open the link and upload, then check again.`;
        extra.push(`upload link used at ${t.used_at || "?"}`);
      }
      if (!videoId) return "Pass upload_token (from request_upload_link) or video_id.";
      const v = await repo.getVideo(videoId);
      if (!v) return "Video not found in the library.";
      const ok = v.status === "ready";
      return [
        `${ok ? "ARRIVED" : "NOT READY"}: "${v.title}"`,
        `Video id: ${v.id}`,
        `Size: ${(v.size_bytes / 1048576).toFixed(1)} MB (${v.size_bytes} bytes)`,
        `Status: ${v.status}${v.deleted_at ? ` (file deleted ${v.deleted_at})` : ""}`,
        `Cloudinary public id: ${v.cloudinary_public_id || "(none)"}`,
        `Created: ${v.created_at}`,
        ...extra,
        ok ? "The file is in Cloudinary and ready. You can now call post_to_platforms." : "Do not post. If the upload failed, ask the owner to try again with a new upload link.",
      ].join("\n");
    }
    case "post_to_platforms": {
      const v = await repo.getVideo(s("video_id"));
      if (!v) throw new Error("Video not found. Upload it first and call check_upload.");
      if (v.status !== "ready") {
        throw new Error(v.status === "deleted"
          ? "That video file was deleted from Cloudinary after the 3-day rule (or by hand). The video has not arrived. Call request_upload_link to upload it again."
          : "The video has not arrived yet (status is not ready). Never post before check_upload says ARRIVED with status ready.");
      }
      const rawP = s("platforms").toLowerCase().replace(/[\s]+/g, "");
      const platforms: Platform[] = rawP === "both" || rawP === "instagram,youtube" || rawP === "youtube,instagram"
        ? ["instagram", "youtube"]
        : rawP === "instagram" ? ["instagram"] : rawP === "youtube" ? ["youtube"] : [];
      if (!platforms.length) throw new Error("platforms must be instagram, youtube or both.");
      const scheduleRaw = s("schedule_at");
      let when: string | null = null;
      if (scheduleRaw) {
        const ms = new Date(scheduleRaw).getTime();
        if (isNaN(ms)) throw new Error("schedule_at must be an ISO 8601 time, for example 2026-12-25T18:00:00Z");
        if (ms < Date.now() - 60_000) throw new Error("schedule_at is in the past. Leave schedule_at out to post now.");
        when = new Date(ms).toISOString();
      }
      const accounts = await repo.listAccounts();
      const lines: string[] = [];
      for (const platform of platforms) {
        const acc = await resolveAccount(a, platform, accounts, platform === "instagram" ? "account_instagram" : "account_youtube");
        const caption = s("caption");
        const description = s("description");
        const title = s("title") || (platform === "youtube" ? (description.split("\n")[0].slice(0, 90) || v.title) : v.title);
        const post = await createPost({
          videoId: v.id, platform, accountId: acc.id,
          title, caption: platform === "youtube" ? (description || caption || v.description || "") : caption,
          hashtags: s("hashtags"), scheduledAt: when || new Date().toISOString(), now: !when, keepFile: a.keep_file === true,
        });
        if (when) {
          lines.push(`${platform === "youtube" ? "YouTube" : "Instagram"} post ${post.id} scheduled for ${post.scheduled_at} on ${acc.name} (${acc.handle}). The scheduler starts within about 5 minutes of that time.`);
        } else {
          const msg = await drivePost(post.id, "mcp", 45000);
          lines.push(`${platform === "youtube" ? "YouTube" : "Instagram"} post ${post.id} on ${acc.name}: ${msg}`);
        }
      }
      return lines.join("\n");
    }
    case "get_post_status": {
      const pid = s("post_id");
      const vid = s("video_id");
      const accounts = await repo.listAccounts();
      if (pid) {
        const p = await repo.getPost(pid);
        if (!p) return "Post not found.";
        const v = await repo.getVideo(p.video_id);
        const info = v ? await deleteInfo(v, await repo.listPosts(1000)) : null;
        return [
          `Post ${p.id} | ${p.platform} | account ${accountLabel(accounts, p.account_id)} | ${POST_STATUS_LABEL[p.status] || p.status}`,
          `Scheduled: ${p.scheduled_at} | attempts: ${p.attempts}${p.next_try_at ? ` | next try: ${p.next_try_at}` : ""}`,
          p.external_url ? `Link: ${p.external_url}` : "Link: not posted yet",
          p.last_error ? `Last error: ${p.last_error}` : "",
          `Keep file: ${p.keep_file ? "yes" : "no"}${info && v ? ` | File: ${v.status}${info.eligible_at ? `, deletes after ${info.eligible_at}` : ""} (${info.reason})` : ""}`,
        ].filter(Boolean).join("\n");
      }
      if (vid) {
        const v = await repo.getVideo(vid);
        if (!v) return "Video not found.";
        const posts = (await repo.listPosts(1000)).filter((p) => p.video_id === vid);
        const info = await deleteInfo(v, posts);
        const lines = [`Video ${v.id} "${v.title}" | ${v.status} | ${(v.size_bytes / 1048576).toFixed(1)} MB | ${info.reason}`];
        if (!posts.length) lines.push("No posts for this video yet.");
        for (const p of posts) {
          lines.push(`- ${p.id} | ${p.platform} | ${accountLabel(accounts, p.account_id)} | ${POST_STATUS_LABEL[p.status] || p.status} | scheduled ${p.scheduled_at}${p.external_url ? ` | ${p.external_url}` : ""}${p.last_error ? ` | error="${p.last_error}"` : ""}`);
        }
        return lines.join("\n");
      }
      return "Pass post_id or video_id.";
    }
    case "add_video_from_url": {
      const url = s("url");
      if (!/^https?:\/\//i.test(url)) throw new Error("url must be a public https link.");
      const title = s("title").slice(0, 140) || "Video from URL";
      if (isMock()) {
        const id = newId();
        const publicId = `creator-hub/mock_${id.slice(0, 8)}`;
        const v: Video = {
          id, title, description: s("description"), cloudinary_public_id: publicId, secure_url: mockSecureUrl(publicId),
          size_bytes: 12 * 1048576, mime: "video/mp4", duration_s: null, status: "ready", deleted_at: null, created_at: new Date().toISOString(),
        };
        await repo.addVideo(v);
        return `Mock mode: fetched into the library as ${v.id} (12.0 MB, ready). No real download was made.`;
      }
      let headSize = 0;
      try {
        const h = await fetch(url, { method: "HEAD" });
        headSize = Number(h.headers.get("content-length") || 0);
      } catch {
        headSize = 0;
      }
      if (headSize > 0) {
        const sizeErr = checkVideoSize(headSize);
        if (sizeErr) throw new Error(sizeErr);
      }
      const up = await uploadFromUrl(url);
      const sizeErr = checkVideoSize(up.bytes);
      if (sizeErr) {
        await destroyVideo(up.public_id).catch(() => "not_found");
        throw new Error(`${sizeErr} The file was removed from Cloudinary again.`);
      }
      const id = newId();
      const v: Video = {
        id, title, description: s("description"), cloudinary_public_id: up.public_id, secure_url: up.secure_url,
        size_bytes: up.bytes, mime: "video/mp4", duration_s: null, status: "ready", deleted_at: null, created_at: new Date().toISOString(),
      };
      await repo.addVideo(v);
      return `Fetched into the library as ${v.id} (${(v.size_bytes / 1048576).toFixed(1)} MB, ready). Call post_to_platforms or schedule_post with this video_id.`;
    }

    // ----- flows -----
    case "list_dm_flows": {
      const flows = await repo.listFlows();
      if (!flows.length) return "No DM flows exist yet.";
      const accounts = await repo.listAccounts();
      return flows.map((f) => flowText(f, accounts)).join("\n\n");
    }
    case "get_dm_flow": {
      const f = await repo.getFlow(s("flow_id"));
      return f ? flowText(f, await repo.listAccounts()) : "Flow not found.";
    }
    case "create_dm_flow": {
      const input: FlowInput = { ...(a as FlowInput), enabled: a.enabled === true };
      const f = await createFlow(input);
      return `Created (turned ${f.enabled ? "ON" : "OFF"}).\n${flowText(f, await repo.listAccounts())}`;
    }
    case "update_dm_flow": {
      const flowId = s("flow_id");
      const { flow_id: _drop, ...patch } = a;
      void _drop;
      const f = await updateFlow(flowId, patch as FlowInput);
      return `Updated.\n${flowText(f, await repo.listAccounts())}`;
    }
    case "set_dm_flow_enabled": {
      const f = await updateFlow(s("flow_id"), { enabled: a.enabled === true });
      return `Flow "${f.name}" is now ${f.enabled ? "ON" : "OFF"}.${f.enabled && f.trigger_type === "next_post" ? " It will lock onto the first post or Reel that gets a comment from now on." : ""}`;
    }
    case "get_dm_flow_stats": {
      const stats = await dmStats(s("flow_id") || undefined);
      if (!stats.length) return "No flows.";
      const flows = await repo.listFlows();
      return stats.map((st) => {
        const f = flows.find((x) => x.id === st.flow_id);
        return `"${f?.name || st.flow_id}" (${f?.enabled ? "ON" : "OFF"}): entered=${st.entered}, prompt sent=${st.prompt_sent}, follow confirmed by API=${st.follow_confirmed}, got link=${st.got_link}, link clicked=${st.clicked}, comment auto-replies ok=${st.auto_replied}, comment auto-replies failed=${st.auto_reply_failed}, failed=${st.failed}, in progress=${st.in_progress}`;
      }).join("\n");
    }
    case "list_dm_entries": {
      const entries = await repo.listEntries({ flowId: s("flow_id") || undefined, stage: s("stage") || undefined, limit: n("limit", 25) });
      if (!entries.length) return "No entries.";
      return entries.map((e) => `${fmtDateTime(e.created_at)} @${e.username || e.igsid} flow=${e.flow_id} stage=${STAGE_LABEL[e.stage] || e.stage} follow_confirmed=${e.follow_confirmed} checks=${e.follow_checks} link_sent=${e.link_sent_at ? "yes" : "no"} clicked=${e.link_clicked_at ? "yes" : "no"} follow_up=${e.follow_up_sent_at ? "yes" : "no"} auto_reply=${e.auto_reply_status || "none"}${e.auto_reply_error ? ` (reason: ${e.auto_reply_error})` : ""}${e.last_error ? ` error="${e.last_error}"` : ""}`).join("\n");
    }
    case "list_dm_events": {
      const ev = await repo.listDmEvents(n("limit", 30));
      return ev.length ? ev.map((e) => `${fmtDateTime(e.created_at)} [${e.type}] ${e.summary}`).join("\n") : "No DM events yet.";
    }

    // ----- posts -----
    case "list_posts": {
      const status = s("status");
      const accounts = await repo.listAccounts();
      const posts = (await repo.listPosts(200)).filter((p) => !status || p.status === status).slice(0, n("limit", 25));
      if (!posts.length) return "No posts.";
      return posts.map((p) => `${p.id} | ${p.platform} | ${accountLabel(accounts, p.account_id)} | ${POST_STATUS_LABEL[p.status] || p.status} | scheduled ${p.scheduled_at} | attempts=${p.attempts}${p.external_url ? ` | ${p.external_url}` : ""}${p.keep_file ? " | keep-file" : ""}${p.last_error ? ` | last_error="${p.last_error}"` : ""}`).join("\n");
    }
    case "get_post": {
      const p = await repo.getPost(s("post_id"));
      if (!p) return "Post not found.";
      return JSON.stringify(p, null, 2);
    }
    case "list_videos": {
      const v = await repo.listVideos();
      return v.length ? v.map(videoLine).join("\n") : "The library is empty.";
    }
    case "schedule_post": {
      const platform = s("platform") === "instagram" ? "instagram" : "youtube";
      if (!["youtube", "instagram"].includes(s("platform"))) throw new Error("platform must be youtube or instagram");
      const whenMs = new Date(s("scheduled_at")).getTime();
      if (isNaN(whenMs)) throw new Error("scheduled_at must be an ISO 8601 time, for example 2026-12-25T18:00:00Z");
      if (whenMs < Date.now() - 60_000) throw new Error("scheduled_at is in the past. Use publish_now to post at once.");
      const acc = await resolveAccount(a, platform as Platform, await repo.listAccounts());
      const post = await createPost({ videoId: s("video_id"), platform, accountId: acc.id, title: s("title") || undefined, caption: s("caption") || undefined, hashtags: s("hashtags") || undefined, scheduledAt: new Date(whenMs).toISOString(), keepFile: a.keep_file === true });
      return `Scheduled ${platform} post ${post.id} for ${post.scheduled_at} on ${acc.name} (${acc.handle}). The scheduler starts it within about 5 minutes of that time.`;
    }
    case "publish_now": {
      const platform = s("platform") === "instagram" ? "instagram" : "youtube";
      if (!["youtube", "instagram"].includes(s("platform"))) throw new Error("platform must be youtube or instagram");
      const acc = await resolveAccount(a, platform as Platform, await repo.listAccounts());
      const post = await createPost({ videoId: s("video_id"), platform, accountId: acc.id, title: s("title") || undefined, caption: s("caption") || undefined, hashtags: s("hashtags") || undefined, scheduledAt: new Date().toISOString(), now: true, keepFile: a.keep_file === true });
      const msg = await drivePost(post.id, "mcp", 45000);
      return `Post ${post.id} on ${acc.name} (${acc.handle}): ${msg}`;
    }
    case "retry_post": {
      const post = await repo.getPost(s("post_id"));
      if (!post) throw new Error("Post not found.");
      await repo.updatePost(post.id, { status: "scheduled", attempts: 0, last_error: null, next_try_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      const msg = await drivePost(post.id, "mcp", 45000);
      return msg;
    }
    case "cancel_post": {
      const post = await repo.getPost(s("post_id"));
      if (!post) throw new Error("Post not found.");
      if (post.status === "posted") throw new Error("This post is already published. Cancel does not remove it from the platform.");
      await repo.updatePost(post.id, { status: "cancelled", next_try_at: null, updated_at: new Date().toISOString() });
      await repo.deleteSession(post.id);
      return `Post ${post.id} cancelled.`;
    }

    // ----- stats / comments / reports -----
    case "get_stats": {
      const videoId = s("video_id");
      const platform = s("platform");
      const accounts = await repo.listAccounts();
      const rawAcc = s("account").toLowerCase();
      const acc = rawAcc ? accounts.find((x) => x.id.toLowerCase() === rawAcc || x.handle.toLowerCase().replace(/^@/, "") === rawAcc.replace(/^@/, "")) : null;
      if (rawAcc && !acc) throw new Error(`No account matches "${rawAcc}". Call list_accounts.`);
      const vids = await repo.listVideos();
      const vstats = (await repo.listVideoStats({ videoId: videoId || undefined, platform: platform || undefined, accountId: acc?.id, limit: 400 }));
      const astats = acc
        ? await repo.listAccountStats(acc.id, 14)
        : await repo.listAccountStats(undefined, 28, platform || undefined);
      const latest = new Map<string, typeof vstats[number]>();
      for (const x of vstats) { const k = `${x.video_id}|${x.platform}|${x.account_id}`; if (!latest.has(k)) latest.set(k, x); }
      const lines: string[] = [];
      lines.push(acc ? `ACCOUNT ${acc.name} (${acc.handle}) latest:` : "ACCOUNTS (latest per account):");
      const seen = new Set<string>();
      for (const x of astats) { if (seen.has(x.account_id)) continue; seen.add(x.account_id); lines.push(`- ${x.day} ${x.platform} ${accountLabel(accounts, x.account_id)}: followers=${x.followers ?? "?"} views=${x.views ?? "?"} likes=${x.likes ?? "?"} comments=${x.comments ?? "?"} posts=${x.media_count ?? "?"}`); }
      lines.push("", "PER VIDEO (latest snapshot per account):");
      if (!latest.size) lines.push("- No stats yet. Run run_sync after posting.");
      for (const x of latest.values()) {
        const v = vids.find((y) => y.id === x.video_id);
        lines.push(`- "${v?.title || x.video_id}" (${x.video_id}) on ${x.platform} / ${accountLabel(accounts, x.account_id)}: views=${x.views} likes=${x.likes} comments=${x.comments} shares=${x.shares} saves=${x.saves ?? "n/a"} reach=${x.reach ?? "n/a"} avg_view_pct=${x.avg_view_pct ?? "n/a"}`);
      }
      return lines.join("\n");
    }
    case "list_youtube_channels": {
      const accounts = await repo.listAccounts();
      const acc = await resolveAccountForTool(a, "youtube", accounts, "account");
      const token = await ytToken(acc.id);
      const channels = await listOwnChannels(token);
      if (!channels.length) return "No YouTube channels found for this account.";
      return channels.map((c) => `- ${c.title} (id ${c.id}, handle ${c.handle || "n/a"})${c.description ? `\n  ${c.description.slice(0, 160)}` : ""}`).join("\n");
    }
    case "list_my_youtube_videos": {
      const accounts = await repo.listAccounts();
      const acc = await resolveAccountForTool(a, "youtube", accounts, "account");
      const token = await ytToken(acc.id);
      const limit = Math.min(Math.max(n("limit", 50), 1), 50);
      const videos = await listOwnVideos(token, limit);
      if (!videos.length) return "No videos found on this YouTube account.";
      return videos.map((v) => `- ${v.title} (id ${v.id}, ${v.published_at.slice(0, 10)})\n  tags: ${v.tags.join(", ") || "none"}; category: ${v.category_id || "n/a"}\n  ${v.description.slice(0, 120).replace(/\n/g, " ")}`).join("\n");
    }
    case "get_youtube_video": {
      const accounts = await repo.listAccounts();
      const acc = await resolveAccountForTool(a, "youtube", accounts, "account");
      const token = await ytToken(acc.id);
      const v = await getVideo(token, s("video_id"));
      const stats = Object.entries(v.statistics).map(([k, val]) => `${k}=${val}`).join(", ");
      return [
        `Video ${v.id}:`,
        `title: ${v.snippet.title ?? "(none)"}`,
        `description: ${(v.snippet.description || "(none)").slice(0, 400)}`,
        `tags: ${(v.snippet.tags || []).join(", ") || "none"}`,
        `category: ${v.snippet.categoryId || "n/a"}`,
        stats ? `statistics: ${stats}` : "",
      ].filter(Boolean).join("\n");
    }
    case "update_youtube_video_metadata": {
      const accounts = await repo.listAccounts();
      const acc = await resolveAccountForTool(a, "youtube", accounts, "account");
      const token = await ytToken(acc.id);
      const title = s("title");
      const description = s("description");
      const tagsRaw = a.tags;
      const tags = Array.isArray(tagsRaw) ? tagsRaw.map(String) : undefined;
      if (!title && !description && !tags) {
        throw new Error("Nothing to update: provide a title, description or tags.");
      }
      const updated = await updateVideoSnippet(token, s("video_id"), {
        ...(title ? { title } : {}),
        ...(description ? { description } : {}),
        ...(tags ? { tags } : {}),
      });
      return `Updated video ${s("video_id")}.\nNew snippet: title="${updated.title ?? "(unchanged)"}" description="${(updated.description || "(unchanged)").slice(0, 80)}..." tags=[${(updated.tags || []).join(", ") || "unchanged"}]`;
    }
    case "set_youtube_video_thumbnail": {
      const accounts = await repo.listAccounts();
      const acc = await resolveAccountForTool(a, "youtube", accounts, "account");
      const token = await ytToken(acc.id);
      const data = s("thumbnail_base64");
      if (!data) throw new Error("Provide the thumbnail as base64 (thumbnail_base64).");
      await setThumbnail(token, s("video_id"), data);
      return `Thumbnail set for video ${s("video_id")}.`;
    }
    case "get_comments": {
      const accounts = await repo.listAccounts();
      const rawAcc = s("account").toLowerCase();
      const acc = rawAcc ? accounts.find((x) => x.id.toLowerCase() === rawAcc || x.handle.toLowerCase().replace(/^@/, "") === rawAcc.replace(/^@/, "")) : null;
      const cs = await repo.listComments({ platform: s("platform") || undefined, accountId: acc?.id, limit: n("limit", 40) });
      return cs.length ? cs.map((c) => `${c.platform} | ${c.author} | likes ${c.like_count} | ${c.published_at.slice(0, 10)} | ${c.hidden_at ? `HIDDEN (${c.hide_reason || "no reason"})` : c.replied_at ? `REPLIED "${c.reply_text || ""}"` : "no reply"} | ${c.text}`).join("\n") : "No comments stored yet.";
    }
    case "run_moderation": {
      const r = await runModeration("mcp", 40);
      return r.ok ? r.message : `Moderation failed: ${r.error}`;
    }
    case "reply_old_comments": {
      const settings = await getSettings();
      const used = await getOldReplyCount(new Date().toISOString().slice(0, 10));
      const r = await replyOldComments("mcp", Math.min(n("limit", 8), 20));
      return `${r.ok ? "" : `Failed: ${r.error}. `}${r.message} (Daily cap: ${used}/${settings.old_reply_cap} used before this run.)`;
    }
    case "get_reports": {
      const rs = await repo.listReports(s("kind") || undefined, n("limit", 5));
      return rs.length ? rs.map((r) => `=== ${r.title} (${r.kind}, ${r.created_at}) ===\n${r.body}`).join("\n\n") : "No reports yet. Use run_analysis.";
    }
    case "run_analysis": {
      const kind = s("kind") as "advice" | "audience" | "ideas" | "stuck";
      if (!["advice", "audience", "ideas", "stuck"].includes(kind)) throw new Error("kind must be advice, audience, ideas or stuck");
      const r = await runReport(kind, { videoId: s("video_id") || undefined });
      return `${r.title} (saved ${r.created_at}):\n${r.body}`;
    }
    case "suggest_caption": {
      const text = await suggestCaption({ title: s("title"), description: s("description") || undefined, platform: s("platform") || "instagram", notes: s("notes") || undefined });
      return `${text}\n\n(Optional idea only. Nothing was saved and no post was changed. Use it only if the owner asks.)`;
    }
    case "run_sync": {
      const r = await syncAll("mcp");
      return r.ok ? r.message : `Sync failed: ${r.error}`;
    }
    case "run_tick": {
      const r = await runTick("mcp", "tick:mcp");
      return r.ok ? r.summary : `Tick failed: ${r.error}`;
    }
    case "list_runs": {
      let runs = await repo.listRuns(n("limit", 30) * 2, s("kind_prefix") || undefined);
      if (a.only_errors === true) runs = runs.filter((r) => r.status === "error");
      runs = runs.slice(0, n("limit", 30));
      return runs.length ? runs.map((r) => `${r.started_at} | ${r.kind} | ${r.trigger} | ${r.status} | ${r.message}${r.error ? ` | error="${r.error}"` : ""}`).join("\n") : "No runs match.";
    }
    case "get_data_summary":
      return dataForMcp();
    default:
      throw new Error(`Unknown tool: ${name}`);
  }
}

export async function callTool(name: string, args: Record<string, unknown> | undefined): Promise<{ text: string; isError: boolean }> {
  try {
    const text = await execute(name, args || {});
    return { text, isError: false };
  } catch (e) {
    return { text: `Error: ${e instanceof Error ? e.message : String(e)}`, isError: true };
  }
}

export const SERVER_INFO = { name: "creator-hub", version: "2.0.0" };
