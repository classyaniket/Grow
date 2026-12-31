import type { Repo } from "./repo";
import type {
  Account, AccountStat, CommentRow, DmEntry, DmEvent, DmFlow, DmMessage, Heartbeat, Post, PostAttempt, Report,
  Run, UploadSession, Video, VideoStat,
} from "./types";
import { MAX_ACCOUNTS_PER_PLATFORM } from "./types";
import { AccountLimitError } from "./accounts";

// In-memory demo data for MOCK_MODE=1. Lives in the server process; resets on restart or via "Reset demo data".
interface MockState {
  kv: Map<string, unknown>;
  accounts: Account[];
  videos: Video[];
  posts: Post[];
  postAttempts: PostAttempt[];
  sessions: Map<string, UploadSession>;
  runs: Run[];
  heartbeats: Heartbeat[];
  videoStats: VideoStat[];
  accountStats: AccountStat[];
  comments: CommentRow[];
  reports: Report[];
  flows: DmFlow[];
  entries: DmEntry[];
  messages: DmMessage[];
  events: DmEvent[];
}

const g = globalThis as unknown as { __chMock?: MockState };

const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString();
const ahead = (min: number) => new Date(Date.now() + min * 60_000).toISOString();
const day = (daysAgo: number) => new Date(Date.now() - daysAgo * 86400_000).toISOString().slice(0, 10);
const cldUrl = (id: string) => `https://res.cloudinary.com/demo/video/upload/${id}.mp4`;

function seed(): MockState {
  const s: MockState = {
    kv: new Map(), accounts: [], videos: [], posts: [], postAttempts: [], sessions: new Map(), runs: [], heartbeats: [],
    videoStats: [], accountStats: [], comments: [], reports: [], flows: [], entries: [], messages: [], events: [],
  };
  s.accounts = [
    { id: "a_yt_main", provider: "youtube", platform_id: "UCdemo123", handle: "Demo Creator", name: "Main channel", color: "#4f8cff", access_token_enc: "", refresh_token_enc: "", expires_at: ahead(50), scopes: "youtube.upload youtube.readonly", status: "connected", detail: "Mock mode: no real upload.", connected_at: ago(60 * 24 * 9) },
    { id: "a_yt_shorts", provider: "youtube", platform_id: "UCdemoShorts", handle: "Demo Creator Shorts", name: "Shorts lab", color: "#f59e0b", access_token_enc: "", refresh_token_enc: "", expires_at: ahead(50), scopes: "youtube.upload youtube.readonly", status: "connected", detail: "Mock mode.", connected_at: ago(60 * 24 * 8) },
    { id: "a_ig_main", provider: "instagram", platform_id: "17890000000000001", handle: "demo.creator", name: "Demo Creator", color: "#ec4899", access_token_enc: "", refresh_token_enc: "", expires_at: ahead(60 * 24 * 50), scopes: "instagram_business_basic instagram_business_content_publish instagram_business_manage_comments instagram_business_manage_insights instagram_business_manage_messages", status: "connected", detail: "Mock mode: no real messages.", connected_at: ago(60 * 24 * 9) },
    { id: "a_ig_food", provider: "instagram", platform_id: "17890000000000002", handle: "demo.recipes", name: "Recipes", color: "#34d399", access_token_enc: "", refresh_token_enc: "", expires_at: ahead(60 * 24 * 50), scopes: "instagram_business_basic instagram_business_content_publish instagram_business_manage_comments instagram_business_manage_insights instagram_business_manage_messages", status: "connected", detail: "Mock mode.", connected_at: ago(60 * 24 * 7) },
  ];

  const mkVideo = (id: string, title: string, description: string, pub: string, sizeMb: number, minsAgo: number, status: Video["status"] = "ready", deleted_at: string | null = null): Video => ({
    id, title, description, cloudinary_public_id: `creator-hub/${pub}`, secure_url: cldUrl(`creator-hub/${pub}`),
    size_bytes: Math.round(sizeMb * 1048576), mime: "video/mp4", duration_s: 35, status, deleted_at, created_at: ago(minsAgo),
  });
  const v0 = mkVideo("v_demo0", "Old promo clip", "Spring promo demo file.", "demo-promo", 9.2, 60 * 24 * 6);
  const v1 = mkVideo("v_demo1", "48 hours in Lisbon", "Travel vlog demo file.", "demo-lisbon", 18.4, 60 * 24 * 5);
  const v2 = mkVideo("v_demo2", "3-ingredient pasta", "Recipe reel demo file.", "demo-pasta", 24.1, 60 * 24 * 3);
  const v3 = mkVideo("v_demo3", "Editing tricks for reels", "Tutorial short demo file.", "demo-editing", 12.0, 600);
  s.videos = [v3, v2, v1, v0];

  const mkPost = (p: Partial<Post> & { id: string; video_id: string; platform: Post["platform"]; account_id: string }): Post => ({
    title: "", caption: "", hashtags: "", scheduled_at: ago(60), status: "posted", attempts: 1, next_try_at: null,
    external_id: null, external_url: null, last_error: null, keep_file: false, meta: {}, created_at: ago(60), updated_at: ago(60), ...p,
  });
  s.posts = [
    mkPost({ id: "p_demo5", video_id: "v_demo2", platform: "youtube", account_id: "a_yt_shorts", title: "3-ingredient pasta (Shorts)", caption: "Pasta in 10 minutes.", hashtags: "#pasta #shorts", scheduled_at: ago(150), updated_at: ago(147), external_id: "yt_demo_2", external_url: "https://www.youtube.com/watch?v=demo2" }),
    mkPost({ id: "p_demo4", video_id: "v_demo1", platform: "youtube", account_id: "a_yt_main", title: "48 hours in Lisbon", caption: "Travel vlog.", hashtags: "#travel", scheduled_at: ago(60 * 20), status: "failed", attempts: 4, last_error: "YouTube said: quota exceeded. Try again after the daily reset.", updated_at: ago(60 * 19) }),
    mkPost({ id: "p_demo6", video_id: "v_demo3", platform: "instagram", account_id: "a_ig_food", caption: "Editing tricks I wish I knew sooner.", hashtags: "#reels #editing", scheduled_at: ago(2), status: "scheduled", next_try_at: ago(1) }),
    mkPost({ id: "p_demo3", video_id: "v_demo3", platform: "youtube", account_id: "a_yt_main", title: "Editing tricks for reels", caption: "Three edits that make Reels feel faster.", hashtags: "#editing #reels", scheduled_at: ahead(60 * 20), status: "scheduled", next_try_at: ahead(60 * 20) }),
    mkPost({ id: "p_demo2", video_id: "v_demo2", platform: "instagram", account_id: "a_ig_main", caption: "3-ingredient pasta. Save this.", hashtags: "#recipe #reels", scheduled_at: ago(60 * 49), updated_at: ago(60 * 48), external_id: "ig_demo_2", external_url: "https://www.instagram.com/reel/demo2" }),
    mkPost({ id: "p_demo1", video_id: "v_demo1", platform: "youtube", account_id: "a_yt_main", title: "48 hours in Lisbon", caption: "Travel vlog.", hashtags: "#travel #lisbon", scheduled_at: ago(60 * 72), updated_at: ago(60 * 72), external_id: "yt_demo_1", external_url: "https://www.youtube.com/watch?v=demo1" }),
    // All its posts succeeded more than 3 days ago, so the next tick auto-deletes the file (the record stays).
    mkPost({ id: "p_demo0", video_id: "v_demo0", platform: "instagram", account_id: "a_ig_main", caption: "Spring promo.", hashtags: "#promo", scheduled_at: ago(60 * 24 * 4.2), updated_at: ago(60 * 24 * 4.2), external_id: "ig_demo_0", external_url: "https://www.instagram.com/reel/demo0" }),
  ];

  const run = (kind: string, trigger: string, startMin: number, status: Run["status"], message: string, error: string | null = null, ref: string | null = null): Run => ({
    id: `r_${Math.random().toString(36).slice(2)}`, kind, trigger, ref_id: ref, started_at: ago(startMin), finished_at: ago(startMin - 0.2), status, message, error,
  });
  s.runs = [
    run("tick", "cron-job.org", 3, "ok", "Tick ok. 0 posts due, 0 follow checks, 0 follow-ups."),
    run("tick", "cron-job.org", 8, "ok", "Tick ok. 0 posts due, 1 follow check, 0 follow-ups."),
    run("comment:reply", "webhook", 26, "ok", "Public reply posted under @new.viewer's comment."),
    run("dm:follow_check", "tick", 1260, "ok", "@maya.eats: follow confirmed by Instagram API. Link sent.", null, "e_demo2"),
    run("comment:moderation", "tick", 20, "ok", "Gemini flagged 2 comments; 2 hidden."),
    run("post:youtube", "tick", 147, "ok", "Uploaded to YouTube as yt_demo_2.", null, "p_demo5"),
    run("tick", "cron-job.org", 13, "ok", "Tick ok. 0 posts due, 0 follow checks, 0 follow-ups."),
    run("dm:comment", "webhook", 26, "ok", "@leo.builds commented 'GUIDE'. Prompt DM sent as private reply.", null, "e_demo3"),
    run("tick", "cron-job.org", 18, "ok", "Tick ok. 0 posts due, 0 follow checks, 0 follow-ups."),
    run("post:youtube", "tick", 60 * 20, "error", "Upload failed. Retry 1 of 4 scheduled.", "YouTube said: quota exceeded. Try again after the daily reset.", "p_demo4"),
    run("post:instagram", "tick", 60 * 48, "ok", "Published to Instagram as ig_demo_2.", null, "p_demo2"),
    run("post:youtube", "tick", 60 * 72, "ok", "Uploaded to YouTube as yt_demo_1.", null, "p_demo1"),
  ];
  s.heartbeats = [
    { source: "tick:cron-job.org", last_seen_at: ago(3), detail: "Mock scheduler tick." },
    { source: "webhook:instagram", last_seen_at: ago(26), detail: "Last mock Instagram webhook." },
  ];

  const vs = (video_id: string, platform: VideoStat["platform"], account_id: string, external_id: string, daysAgo: number, views: number, likes: number, comments: number, shares: number, extra: Partial<VideoStat> = {}): VideoStat => ({
    video_id, platform, account_id, external_id, day: day(daysAgo), views, likes, comments, shares, saves: null, reach: null, watch_time_s: null, avg_view_pct: null, fetched_at: ago(5), ...extra,
  });
  s.videoStats = [
    vs("v_demo1", "youtube", "a_yt_main", "yt_demo_1", 2, 1800, 96, 14, 8, { watch_time_s: 3900, avg_view_pct: 44.2 }),
    vs("v_demo1", "youtube", "a_yt_main", "yt_demo_1", 0, 3120, 171, 22, 13, { watch_time_s: 7350, avg_view_pct: 40.5 }),
    vs("v_demo2", "instagram", "a_ig_main", "ig_demo_2", 0, 890, 104, 31, 15, { saves: 34, reach: 1240 }),
    vs("v_demo2", "youtube", "a_yt_shorts", "yt_demo_2", 0, 140, 9, 2, 1, { watch_time_s: 210, avg_view_pct: 52.0 }),
    vs("v_demo0", "instagram", "a_ig_main", "ig_demo_0", 3, 410, 22, 4, 2, { saves: 6, reach: 620 }),
  ];
  s.accountStats = [
    { account_id: "a_yt_main", platform: "youtube", day: day(0), followers: 1250, views: 3120, likes: 171, comments: 22, media_count: 59, fetched_at: ago(5) },
    { account_id: "a_yt_shorts", platform: "youtube", day: day(0), followers: 480, views: 140, likes: 9, comments: 2, media_count: 21, fetched_at: ago(5) },
    { account_id: "a_ig_main", platform: "instagram", day: day(0), followers: 3404, views: 890, likes: 104, comments: 31, media_count: 85, fetched_at: ago(5) },
    { account_id: "a_ig_food", platform: "instagram", day: day(0), followers: 912, views: 0, likes: 0, comments: 0, media_count: 12, fetched_at: ago(5) },
  ];

  const cm = (platform: CommentRow["platform"], account_id: string, external_id: string, video_id: string, author: string, text: string, likes: number, minsAgo: number, extra: Partial<CommentRow> = {}): CommentRow => ({
    id: `c_${external_id}`, platform, account_id, external_id, video_id, author, text, like_count: likes, published_at: ago(minsAgo), fetched_at: ago(5),
    replied_at: null, reply_text: null, hidden_at: null, hide_reason: null, moderated_at: ago(minsAgo), ...extra,
  });
  s.comments = [
    cm("instagram", "a_ig_main", "igc_1", "v_demo2", "maya.eats", "GUIDE please! Looks so good", 4, 60 * 30),
    cm("instagram", "a_ig_main", "igc_2", "v_demo2", "leo.builds", "guide", 1, 27),
    cm("instagram", "a_ig_main", "igc_3", "v_demo2", "sara.cooks", "Can you share the full recipe link?", 2, 600),
    cm("instagram", "a_ig_main", "igc_4", "v_demo2", "tom.travels", "How long does it take to make?", 1, 60 * 24 * 9),
    cm("instagram", "a_ig_main", "igc_5", "v_demo2", "nina.draws", "Please make a vegetarian version!", 6, 60 * 24 * 10),
    cm("instagram", "a_ig_main", "igc_6", "v_demo2", "raj.eats", "What camera do you use for your reels?", 3, 60 * 24 * 12),
    cm("instagram", "a_ig_main", "igc_spam1", "v_demo2", "growth.hack", "Buy cheap followers now, DM me for free gems", 0, 60 * 24 * 8, { moderated_at: null }),
    cm("instagram", "a_ig_main", "igc_spam2", "ig_demo_2", "promo.bot", "Check my page for free followers!!!", 0, 60 * 24 * 6, { moderated_at: null }),
    cm("youtube", "a_yt_main", "ytc_1", "yt_demo_1", "ana.wanders", "The tram 28 tip saved me so much time. Thanks!", 12, 60 * 40),
    cm("youtube", "a_yt_main", "ytc_2", "yt_demo_1", "ben.planes", "How much did the whole trip cost?", 7, 60 * 24 * 9),
    cm("youtube", "a_yt_main", "ytc_3", "yt_demo_1", "chen.li", "Please do a video on budget hotels in Lisbon.", 9, 60 * 24 * 11),
    cm("youtube", "a_yt_shorts", "ytc_4", "yt_demo_2", "dana.k", "The editing on this is so clean. Tutorial please!", 5, 100),
  ];

  const baseFlow = (f: Partial<DmFlow> & { id: string; name: string; trigger_type: DmFlow["trigger_type"] }): DmFlow => ({
    account_id: "a_ig_main", enabled: true, media_id: null, keywords: [], match_any: true, whole_word: true,
    prompt_text: "Hi! I have a free guide for you. Follow my account first, then tap the button below.",
    visit_button_label: "Visit profile", confirm_button_label: "I'm following", gate: true,
    link_text: "Here is your guide: https://example.com/free-guide", code_word: "DONE", follow_up: true,
    follow_up_text: "Just checking in. Here is your link again: https://example.com/free-guide",
    follow_up_delay_minutes: 1200, auto_reply: true, auto_reply_text: "link dm me bheja hai, dm check karo",
    created_at: ago(60 * 24 * 4), updated_at: ago(60 * 24), ...f,
  });
  s.flows = [
    baseFlow({ id: "f_demo1", name: "Comment GUIDE on any Reel", trigger_type: "any_post", keywords: ["guide", "link", "recipe"], match_any: false }),
    baseFlow({ id: "f_demo2", name: "DM keyword PRICE", trigger_type: "dm_keyword", keywords: ["price"], match_any: false, gate: false, prompt_text: "Here is my current price list.", link_text: "Prices: https://example.com/pricing", follow_up: false, follow_up_text: "", auto_reply: false }),
    baseFlow({ id: "f_demo3", account_id: "a_ig_food", name: "Story reply: free checklist", trigger_type: "story_reply", enabled: false, prompt_text: "Thanks for replying to my Story! Follow me, then tap the button.", link_text: "Checklist: https://example.com/checklist", follow_up_text: "Reminder: your checklist is here: https://example.com/checklist" }),
  ];

  const entry = (e: Partial<DmEntry> & { id: string; flow_id: string; igsid: string; stage: DmEntry["stage"] }): DmEntry => ({
    username: null, media_id: "ig_media_demo2", comment_id: null, follow_confirmed: false, follow_checks: 0, prompt_sent_at: ago(200),
    last_user_action_at: null, link_sent_at: null, link_clicked_at: null, follow_up_sent_at: null, next_check_at: null,
    attempts: 1, last_error: null, auto_reply_status: null, auto_reply_error: null, created_at: ago(210), updated_at: ago(190), ...e,
  });
  s.entries = [
    entry({ id: "e_demo1", flow_id: "f_demo1", igsid: "igsid_1001", username: "sara.cooks", stage: "completed", follow_confirmed: true, follow_checks: 1, last_user_action_at: ago(180), link_sent_at: ago(179), link_clicked_at: ago(150), updated_at: ago(150), auto_reply_status: "ok" }),
    entry({ id: "e_demo2", flow_id: "f_demo1", igsid: "igsid_1002", username: "maya.eats", stage: "link_sent", follow_confirmed: true, follow_checks: 2, last_user_action_at: ago(1260), link_sent_at: ago(1259), next_check_at: ago(0.5), updated_at: ago(1259), auto_reply_status: "ok" }),
    entry({ id: "e_demo3", flow_id: "f_demo1", igsid: "igsid_1003", username: "leo.builds", stage: "awaiting_follow", follow_checks: 1, next_check_at: ahead(1), updated_at: ago(25), auto_reply_status: "ok" }),
    entry({ id: "e_demo4", flow_id: "f_demo1", igsid: "igsid_1004", username: "tom.travels", stage: "failed", follow_checks: 0, attempts: 3, last_error: "Mock error: recipient has messages from everyone turned off.", updated_at: ago(60 * 6), auto_reply_status: "ok" }),
    entry({ id: "e_demo5", flow_id: "f_demo1", igsid: "igsid_1005", username: "nina.draws", stage: "completed", follow_confirmed: true, follow_checks: 1, last_user_action_at: ago(60 * 5), link_sent_at: ago(60 * 5), link_clicked_at: ago(60 * 4), updated_at: ago(60 * 4), auto_reply_status: "error", auto_reply_error: "Mock error: Instagram said the comment no longer exists." }),
    entry({ id: "e_demo6", flow_id: "f_demo2", igsid: "igsid_1006", username: "raj.eats", stage: "link_sent", prompt_sent_at: ago(48), last_user_action_at: ago(47), link_sent_at: ago(47), next_check_at: ago(0.2), updated_at: ago(47) }),
  ];

  s.messages = [
    { id: "m1", flow_id: "f_demo1", entry_id: "e_demo3", kind: "prompt", text: s.flows[0].prompt_text, platform_message_id: "mock_mid_1", status: "ok", error: null, created_at: ago(26) },
    { id: "m2", flow_id: "f_demo1", entry_id: "e_demo2", kind: "link", text: s.flows[0].link_text, platform_message_id: "mock_mid_2", status: "ok", error: null, created_at: ago(11) },
    { id: "m3", flow_id: "f_demo1", entry_id: "e_demo4", kind: "prompt", text: s.flows[0].prompt_text, platform_message_id: null, status: "error", error: "Mock error: recipient has messages from everyone turned off.", created_at: ago(60 * 6) },
  ];
  s.events = [
    { id: "ev1", type: "comment", summary: "@leo.builds commented 'guide' on Reel ig_media_demo2. Flow 'Comment GUIDE on any Reel' matched.", created_at: ago(26) },
    { id: "ev2", type: "comment_reply", summary: "Public reply posted under @leo.builds's comment: \"link dm me bheja hai, dm check karo\"", created_at: ago(26) },
    { id: "ev3", type: "comment_reply", summary: "Public reply FAILED for @nina.draws: Mock error: Instagram said the comment no longer exists.", created_at: ago(60 * 5) },
    { id: "ev4", type: "moderation", summary: "Hidden @growth.hack's comment on v_demo2: Gemini flagged spam.", created_at: ago(20) },
    { id: "ev5", type: "postback", summary: "@maya.eats tapped \"I'm following\". Follow check returned true.", created_at: ago(1260) },
    { id: "ev6", type: "message", summary: "@raj.eats sent 'price'. Flow 'DM keyword PRICE' matched.", created_at: ago(48) },
  ];
  return s;
}

function cmpDesc<T>(key: (x: T) => string | null) {
  return (a: T, b: T) => (key(b) || "").localeCompare(key(a) || "");
}

export class MockRepo implements Repo {
  s: MockState;
  constructor() {
    if (!g.__chMock) g.__chMock = seed();
    this.s = g.__chMock;
  }
  async init(): Promise<void> {}

  async getKV<T = unknown>(key: string): Promise<T | null> { return (this.s.kv.get(key) as T) ?? null; }
  async setKV(key: string, value: unknown): Promise<void> { this.s.kv.set(key, value); }
  async delKV(key: string): Promise<void> { this.s.kv.delete(key); }

  async listAccounts() { return [...this.s.accounts].sort((a, b) => a.connected_at.localeCompare(b.connected_at)); }
  async getAccount(id: string) { return this.s.accounts.find((a) => a.id === id) || null; }
  async findAccountByPlatform(provider: string, platformId: string) { return this.s.accounts.find((a) => a.provider === provider && a.platform_id === platformId) || null; }
  async addAccount(a: Account) {
    // Server-enforced limit: reject any add that would exceed the per-platform
    // cap. Mock mode is single-process, so a plain check is race-free here;
    // PgRepo enforces the same limit atomically in a transaction.
    const connected = this.s.accounts.filter((x) => x.provider === a.provider && x.status === "connected");
    if (connected.length >= MAX_ACCOUNTS_PER_PLATFORM) throw new AccountLimitError(a.provider);
    this.s.accounts.push(a);
  }
  async updateAccount(id: string, patch: Partial<Account>) {
    const a = this.s.accounts.find((x) => x.id === id);
    if (a) Object.assign(a, patch);
  }

  async listVideos() { return [...this.s.videos].sort(cmpDesc((v) => v.created_at)); }
  async getVideo(id: string) { return this.s.videos.find((v) => v.id === id) || null; }
  async addVideo(v: Video) { this.s.videos.unshift(v); }
  async updateVideo(id: string, patch: Partial<Video>) {
    const v = this.s.videos.find((x) => x.id === id);
    if (v) Object.assign(v, patch);
  }
  async removeVideo(id: string) { this.s.videos = this.s.videos.filter((v) => v.id !== id); }

  async listPosts(limit = 100) { return [...this.s.posts].sort(cmpDesc((p) => p.scheduled_at)).slice(0, limit); }
  async getPost(id: string) { return this.s.posts.find((p) => p.id === id) || null; }
  async addPost(p: Post) { this.s.posts.push(p); }
  async updatePost(id: string, patch: Partial<Post>) {
    const p = this.s.posts.find((x) => x.id === id);
    if (p) Object.assign(p, patch);
  }
  async addPostAttempt(a: PostAttempt) { this.s.postAttempts.push(a); }
  async finishPostAttempt(id: string, patch: Partial<PostAttempt>) {
    const a = this.s.postAttempts.find((x) => x.id === id);
    if (a) Object.assign(a, patch);
  }
  async listPostAttempts(postId: string, limit = 50) {
    return this.s.postAttempts.filter((x) => x.post_id === postId).sort((a, b) => b.attempt - a.attempt).slice(0, limit);
  }
  async claimDuePosts(nowIso: string, limit: number) {
    const out: Post[] = [];
    for (const p of this.s.posts) {
      if (out.length >= limit) break;
      if ((p.status === "scheduled" || p.status === "working") && (p.next_try_at || p.scheduled_at) <= nowIso) {
        p.status = "working"; p.next_try_at = ahead(10); p.updated_at = new Date().toISOString();
        out.push({ ...p });
      }
    }
    return out;
  }
  async releaseStuckPosts(cutoffIso: string) {
    let n = 0;
    for (const p of this.s.posts) {
      if (p.status === "working" && p.updated_at < cutoffIso) { p.status = "scheduled"; p.next_try_at = new Date().toISOString(); n++; }
    }
    return n;
  }

  async getSession(postId: string) { return this.s.sessions.get(postId) || null; }
  async saveSession(sess: UploadSession) { this.s.sessions.set(sess.post_id, sess); }
  async deleteSession(postId: string) { this.s.sessions.delete(postId); }

  async addRun(run: Run) { this.s.runs.push(run); if (this.s.runs.length > 600) this.s.runs.splice(0, this.s.runs.length - 600); }
  async updateRun(id: string, patch: Partial<Run>) {
    const r = this.s.runs.find((x) => x.id === id);
    if (r) Object.assign(r, patch);
  }
  async listRuns(limit: number, kindPrefix?: string) {
    return [...this.s.runs].filter((r) => !kindPrefix || r.kind.startsWith(kindPrefix)).sort(cmpDesc((r) => r.started_at)).slice(0, limit);
  }
  async lastRun(filter: { kindPrefix?: string; status?: string; since?: string }) {
    const rows = (await this.listRuns(600, filter.kindPrefix)).filter((r) =>
      (!filter.status || r.status === filter.status) && (!filter.since || r.started_at >= filter.since));
    return rows[0] || null;
  }
  async heartbeat(source: string, detail: string | null) {
    const h = this.s.heartbeats.find((x) => x.source === source);
    if (h) { h.last_seen_at = new Date().toISOString(); h.detail = detail; }
    else this.s.heartbeats.push({ source, last_seen_at: new Date().toISOString(), detail });
  }
  async listHeartbeats() { return [...this.s.heartbeats].sort((a, b) => a.source.localeCompare(b.source)); }

  async upsertVideoStat(v: VideoStat) {
    const i = this.s.videoStats.findIndex((x) => x.video_id === v.video_id && x.platform === v.platform && x.account_id === v.account_id && x.day === v.day);
    if (i >= 0) this.s.videoStats[i] = v; else this.s.videoStats.push(v);
  }
  async listVideoStats(opts: { videoId?: string; platform?: string; accountId?: string; limit?: number } = {}) {
    return this.s.videoStats
      .filter((x) => (!opts.videoId || x.video_id === opts.videoId) && (!opts.platform || x.platform === opts.platform) && (!opts.accountId || x.account_id === opts.accountId))
      .sort((a, b) => b.day.localeCompare(a.day)).slice(0, opts.limit ?? 200);
  }
  async upsertAccountStat(a: AccountStat) {
    const i = this.s.accountStats.findIndex((x) => x.account_id === a.account_id && x.day === a.day);
    if (i >= 0) this.s.accountStats[i] = a; else this.s.accountStats.push(a);
  }
  async listAccountStats(accountId?: string, limit = 60, platform?: string) {
    return this.s.accountStats
      .filter((x) => (!accountId || x.account_id === accountId) && (!platform || x.platform === platform))
      .sort((a, b) => b.day.localeCompare(a.day))
      .slice(0, limit);
  }

  async upsertComments(rows: CommentRow[]) {
    for (const c of rows) {
      const i = this.s.comments.findIndex((x) => x.platform === c.platform && x.external_id === c.external_id);
      if (i >= 0) {
        const cur = this.s.comments[i];
        this.s.comments[i] = { ...cur, text: c.text, like_count: c.like_count, fetched_at: c.fetched_at, video_id: cur.video_id || c.video_id, account_id: cur.account_id || c.account_id };
      } else this.s.comments.push(c);
    }
    return rows.length;
  }
  async getComment(id: string) { return this.s.comments.find((c) => c.id === id) || null; }
  async findComment(platform: string, externalId: string) { return this.s.comments.find((c) => c.platform === platform && c.external_id === externalId) || null; }
  async updateComment(id: string, patch: Partial<CommentRow>) {
    const c = this.s.comments.find((x) => x.id === id);
    if (c) Object.assign(c, patch);
  }
  async listComments(opts: { platform?: string; accountId?: string; videoId?: string; limit?: number; since?: string } = {}) {
    return this.s.comments
      .filter((c) => (!opts.platform || c.platform === opts.platform) && (!opts.accountId || c.account_id === opts.accountId) && (!opts.videoId || c.video_id === opts.videoId) && (!opts.since || c.published_at >= opts.since))
      .sort(cmpDesc((c) => c.published_at)).slice(0, opts.limit ?? 300);
  }

  async addReport(r: Report) { this.s.reports.unshift(r); }
  async listReports(kind?: string, limit = 20) { return this.s.reports.filter((r) => !kind || r.kind === kind).slice(0, limit); }

  async listFlows() { return [...this.s.flows].sort((a, b) => a.created_at.localeCompare(b.created_at)); }
  async getFlow(id: string) { return this.s.flows.find((f) => f.id === id) || null; }
  async addFlow(f: DmFlow) { this.s.flows.push(f); }
  async updateFlow(id: string, patch: Partial<DmFlow>) {
    const f = this.s.flows.find((x) => x.id === id);
    if (f) Object.assign(f, patch);
  }
  async deleteFlow(id: string) {
    this.s.flows = this.s.flows.filter((f) => f.id !== id);
    this.s.entries = this.s.entries.filter((e) => e.flow_id !== id);
  }

  async listEntries(opts: { flowId?: string; stage?: string; limit?: number } = {}) {
    return this.s.entries
      .filter((e) => (!opts.flowId || e.flow_id === opts.flowId) && (!opts.stage || e.stage === opts.stage))
      .sort(cmpDesc((e) => e.created_at)).slice(0, opts.limit ?? 200);
  }
  async getEntry(id: string) { return this.s.entries.find((e) => e.id === id) || null; }
  async findEntry(flowId: string, igsid: string, mediaId: string | null) {
    return this.s.entries.find((e) => e.flow_id === flowId && e.igsid === igsid && (e.media_id || "") === (mediaId || "")) || null;
  }
  async addEntry(e: DmEntry) { this.s.entries.push(e); }
  async updateEntry(id: string, patch: Partial<DmEntry>) {
    const e = this.s.entries.find((x) => x.id === id);
    if (e) Object.assign(e, patch);
  }
  async claimDueEntries(nowIso: string, limit: number) {
    const out: DmEntry[] = [];
    const active = ["entered", "prompt_sent", "awaiting_follow", "awaiting_code", "follow_confirmed", "link_sent"];
    for (const e of this.s.entries) {
      if (out.length >= limit) break;
      if (e.next_check_at && e.next_check_at <= nowIso && active.includes(e.stage)) {
        e.next_check_at = ahead(10); e.updated_at = new Date().toISOString();
        out.push({ ...e });
      }
    }
    return out;
  }
  async addMessage(m: DmMessage) { this.s.messages.unshift(m); }
  async listMessages(opts: { flowId?: string; entryId?: string; limit?: number } = {}) {
    return this.s.messages.filter((m) => (!opts.flowId || m.flow_id === opts.flowId) && (!opts.entryId || m.entry_id === opts.entryId)).slice(0, opts.limit ?? 200);
  }
  async addDmEvent(e: DmEvent) { this.s.events.unshift(e); if (this.s.events.length > 300) this.s.events.length = 300; }
  async listDmEvents(limit: number) { return this.s.events.slice(0, limit); }
  async countRows() {
    return { videos: this.s.videos.length, runs: this.s.runs.length, dmEntries: this.s.entries.length, comments: this.s.comments.length, posts: this.s.posts.length };
  }
}

export function resetMock(): void {
  g.__chMock = seed();
}
