import { getRepo } from "./repo";
import { newId } from "./crypto";
import { geminiGenerate } from "./gemini";
import type { Report, Video } from "./types";

const SYSTEM = "You are a practical social media coach for one solo creator. Use only the data given. Be specific and short. Use simple English. If data is missing, say so. Do not invent numbers. Do not promise results.";

function truncate(s: string, n: number): string {
  return s.length > n ? s.slice(0, n) + "..." : s;
}

async function buildDataSummary(videoId?: string): Promise<{ text: string; video: Video | null; commentsCount: number; videosCount: number }> {
  const repo = await getRepo();
  const videos = await repo.listVideos();
  const vstats = await repo.listVideoStats({ limit: 500 });
  const astats = await repo.listAccountStats(undefined, 40);
  const accounts = await repo.listAccounts();
  const accName = (id: string) => accounts.find((a) => a.id === id)?.handle || id;
  const comments = await repo.listComments({ limit: 150 });
  const posts = await repo.listPosts(200);
  const video = videoId ? videos.find((v) => v.id === videoId) || null : null;

  const lines: string[] = [];
  lines.push("ACCOUNT STATS (latest per day, platform):");
  for (const a of astats.slice(0, 6)) {
    lines.push(`- ${a.day} ${a.platform} @${accName(a.account_id)}: followers=${a.followers ?? "?"} views=${a.views ?? "?"} likes=${a.likes ?? "?"} comments=${a.comments ?? "?"} posts=${a.media_count ?? "?"}`);
  }
  lines.push("", "VIDEO STATS (latest snapshot per video and platform):");
  const latest = new Map<string, (typeof vstats)[number]>();
  for (const s of vstats) {
    const k = `${s.video_id}|${s.platform}`;
    if (!latest.has(k)) latest.set(k, s);
  }
  for (const s of latest.values()) {
    const v = videos.find((x) => x.id === s.video_id);
    const p = posts.find((x) => x.video_id === s.video_id && x.platform === s.platform && x.status === "posted");
    lines.push(`- "${v?.title || s.video_id}" on ${s.platform} @${accName(s.account_id)} (posted ${p?.scheduled_at?.slice(0, 10) || "unknown"}): views=${s.views} likes=${s.likes} comments=${s.comments} shares=${s.shares} saves=${s.saves ?? "n/a"} reach=${s.reach ?? "n/a"} avg_view_pct=${s.avg_view_pct ?? "n/a"}${video && s.video_id === video.id ? "  <-- THIS VIDEO" : ""}`);
  }
  if (video && !latest.has(`${video.id}|youtube`) && !latest.has(`${video.id}|instagram`)) {
    lines.push(`- "${video.title}" (${video.id}): no stats yet. It may be unposted, or stats have not been synced.`);
  }
  lines.push("", "RECENT COMMENTS (platform | video | author | likes | text):");
  const vExternal = video ? posts.filter((p) => p.video_id === video.id && p.external_id).map((p) => p.external_id as string) : [];
  const filtered = video ? comments.filter((c) => (c.video_id ? vExternal.includes(c.video_id) : false) || c.video_id === video.id) : comments;
  const useComments = (filtered.length ? filtered : comments).slice(0, 120);
  for (const c of useComments) {
    lines.push(`- ${c.platform} | ${c.video_id || "?"} | ${c.author} | ${c.like_count} | ${truncate(c.text.replace(/\s+/g, " "), 240)}`);
  }
  if (!useComments.length) lines.push("- No comments stored yet.");
  return { text: lines.join("\n"), video, commentsCount: useComments.length, videosCount: latest.size };
}

function mockReport(kind: Report["kind"], summary: string, video: Video | null): string {
  const head = "This is a demo report made in mock mode. No Gemini call was made. Real reports use your connected data.\n";
  if (kind === "audience") {
    return `${head}
What your audience asks for (from the stored comments):
1. Recipes and step-by-step guides. Several people asked for the full recipe link or a guide.
2. Simpler versions of your recipes, for example a vegetarian option.
3. How you make your videos: camera, editing, and clean cuts. Editing tutorial requests repeat.
4. Travel costs and practical tips: total trip cost, budget hotels in Lisbon, and the tram tip.
Questions that repeat: "full recipe?", "how long does it take?", "what camera?".

Suggested reply to post or pin: "Full recipe link is in my DMs. Comment GUIDE and I will send it."
Data used: ${summary.split("\n").length} lines of stats and comments.`;
  }
  if (kind === "ideas") {
    return `${head}
Content ideas from your data:
1. "3-ingredient pasta: vegetarian version" (Reel). Reason: a comment asked for it and the pasta Reel has the highest save rate.
2. "How I edit my Reels in 30 minutes" (Reel). Reason: editing questions repeat in comments.
3. "Lisbon on a budget: what I really spent" (YouTube video). Reason: the highest-liked comments ask for cost and budget hotels.
4. "Tram 28 without the queues" (short). Reason: a comment said your tram tip saved time.
5. "Comment GUIDE test" post: reuse the comment-to-DM flow on every recipe Reel.

Next step: post idea 1 next and compare its views with the pasta Reel after 48 hours.`;
  }
  if (kind === "stuck") {
    const name = video ? `"${video.title}"` : "this video";
    return `${head}
Likely reasons ${name} got few views:
1. The video is new. Most views on your account arrive in the first 48 hours, so a low number 2 hours after posting is normal.
2. On YouTube, the average view percentage is 52%, which is good. The problem is most likely the click: the title is generic, so people do not tap it. Try a clearer title with a result, for example "3-ingredient pasta in 10 minutes".
3. On Instagram the reach is 1,240 and saves are 34. Saves are strong for a young account. Sharing to Stories and adding a question to the caption could help more people see it.
4. The video was posted as private on YouTube. Check this is not the case, because private videos get no views.
5. Comment-to-DM is on. Promote the Reel in a Story and ask for a keyword to raise comments.

What the data cannot tell us: traffic source and audience retention curve. Connect analytics sync and check again after 48 hours.`;
  }
  return `${head}
Advice from your current data:
1. Your pasta Reel on Instagram is your best performer per view: 890 views, 34 saves. Make one more recipe Reel this week.
2. On YouTube, the Lisbon vlog has 3,120 views and an average view percentage of 40.5%. That is healthy, but views arrive slowly. Shorten the next vlog to under 8 minutes.
3. Comments show three recurring asks: full recipes, editing tutorials and travel costs. Make one post for each ask.
4. One post is failed: the Lisbon upload hit the YouTube quota. It is already marked failed. Tap Retry after the quota resets, or it will not run on its own.
5. Your comment-to-DM flow sent 5 prompts and 3 people were confirmed by the API. Add the same flow to YouTube Shorts descriptions ("comment GUIDE") only when you connect a YouTube comment trigger.

Watch next: the scheduled Reel in the library. Check its views after 48 hours.`;
}

export async function runReport(kind: Report["kind"], opts: { videoId?: string; model?: string } = {}): Promise<Report> {
  const repo = await getRepo();
  const { text: summary, video, commentsCount } = await buildDataSummary(opts.videoId);
  if (kind === "stuck" && !video) throw new Error("Pick a video first. Stuck-video advice needs one video.");

  const ask: Record<Report["kind"], string> = {
    advice: "Give 5 specific pieces of advice for this account. Each one must cite a number from the data.",
    audience: "Summarize what the audience wants from the comments. List the top 4 themes, the questions that repeat, and quote one short phrase for each theme. Then suggest one post or DM reply that answers the top ask.",
    ideas: "Suggest 5 new content ideas based on the stats and comments. For each idea: format (Reel, Short, or YouTube video), a title, and the data reason. Put the strongest idea first.",
    stuck: `Explain the likely reasons "${video?.title}" got few views. Rank the reasons from most likely to least likely. Use the numbers. Say clearly what the data cannot tell us. Then give 3 concrete next steps.`,
  };

  const system = kind === "stuck"
    ? SYSTEM + " You explain slow video performance honestly. Never claim a shadow ban or a platform penalty without data."
    : SYSTEM;

  let res;
  try {
    res = await geminiGenerate({ system, prompt: `${ask[kind]}\n\nDATA:\n${summary}`, model: opts.model || process.env.GEMINI_MODEL_ADVICE || "gemini-3.8-flash", mockFallback: mockReport(kind, summary, video), maxTokens: 1600 });
  } catch (e) {
    // If Gemini fails, surface the error instead of saving a fake report.
    throw e;
  }

  const titles: Record<Report["kind"], string> = {
    advice: "Account advice", audience: "Audience summary", ideas: "Content ideas",
    stuck: `Why "${video?.title || "this video"}" got few views`,
  };
  const report: Report = {
    id: newId(), kind, title: titles[kind], body: res.text,
    subject: kind === "stuck" ? video?.id || null : null,
    data_summary: truncate(summary, 4000) + `\n\n[model: ${res.model}${res.mock ? ", mock demo report" : ""}; comments read: ${commentsCount}]`,
    created_at: new Date().toISOString(),
  };
  await repo.addReport(report);
  return report;
}

export async function dataForMcp(): Promise<string> {
  const { text } = await buildDataSummary();
  return text;
}
