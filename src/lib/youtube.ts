import { getRepo } from "./repo";
import { decrypt, encrypt } from "./crypto";

export const YT_SCOPES = [
  "https://www.googleapis.com/auth/youtube.upload",
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/yt-analytics.readonly",
];

export function ytRedirectUri(): string {
  return `${process.env.APP_URL?.replace(/\/$/, "") || ""}/api/connect/callback?provider=youtube`;
}

export function ytAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.GOOGLE_CLIENT_ID || "",
    redirect_uri: ytRedirectUri(),
    response_type: "code",
    scope: YT_SCOPES.join(" "),
    access_type: "offline",
    include_granted_scopes: "true",
    prompt: "consent",
    state,
  });
  return `https://accounts.google.com/o/oauth2/v2/auth?${p.toString()}`;
}

export async function ytExchangeCode(code: string): Promise<{ access_token: string; refresh_token: string; expires_in: number; scope: string }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code, client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      redirect_uri: ytRedirectUri(), grant_type: "authorization_code",
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google token exchange failed: ${data.error_description || data.error || res.status}`);
  return data;
}

async function ytRefresh(refreshToken: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch("https://oauth2.googleapis.com/token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: refreshToken, client_id: process.env.GOOGLE_CLIENT_ID || "", client_secret: process.env.GOOGLE_CLIENT_SECRET || "",
      grant_type: "refresh_token",
    }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Google token refresh failed: ${data.error_description || data.error || res.status}`);
  return data;
}

/** Valid YouTube access token for one connected account. Refreshes and saves it when needed. */
export async function ytToken(accountId: string): Promise<string> {
  const repo = await getRepo();
  const c = await repo.getAccount(accountId);
  if (!c || c.provider !== "youtube" || c.status === "disconnected") throw new Error("This YouTube account is not connected.");
  const access = decrypt(c.access_token_enc);
  const refresh = decrypt(c.refresh_token_enc);
  const expiresMs = c.expires_at ? new Date(c.expires_at).getTime() : 0;
  if (access && expiresMs > Date.now() + 120_000) return access;
  if (!refresh) throw new Error("The YouTube token expired and no refresh token is saved. Connect the account again in More.");
  const r = await ytRefresh(refresh);
  await repo.updateAccount(c.id, {
    access_token_enc: encrypt(r.access_token), status: "connected", detail: null,
    expires_at: new Date(Date.now() + (r.expires_in || 3600) * 1000).toISOString(),
  });
  return r.access_token;
}

export async function ytChannel(token: string): Promise<{ id: string; title: string; followers: number; views: number; media_count: number }> {
  const res = await fetch("https://www.googleapis.com/youtube/v3/channels?part=snippet,statistics&mine=true", { headers: { authorization: `Bearer ${token}` } });
  const data = await res.json();
  if (!res.ok) throw new Error(`YouTube channel read failed: ${data?.error?.message || res.status}`);
  const item = data.items?.[0];
  if (!item) throw new Error("No YouTube channel found for this Google account.");
  return {
    id: item.id, title: item.snippet?.title || "YouTube channel",
    followers: Number(item.statistics?.subscriberCount || 0), views: Number(item.statistics?.viewCount || 0),
    media_count: Number(item.statistics?.videoCount || 0),
  };
}

export async function ytStartUpload(token: string, opts: { title: string; description: string; tags: string[]; privacy: string; size: number; mime: string }): Promise<string> {
  const res = await fetch("https://www.googleapis.com/upload/youtube/v3/videos?uploadType=resumable&part=snippet,status", {
    method: "POST",
    headers: {
      authorization: `Bearer ${token}`, "content-type": "application/json; charset=UTF-8",
      "X-Upload-Content-Length": String(opts.size), "X-Upload-Content-Type": opts.mime || "video/mp4",
    },
    body: JSON.stringify({
      snippet: { title: opts.title.slice(0, 100), description: opts.description.slice(0, 4900), tags: opts.tags.slice(0, 15), categoryId: "22" },
      status: { privacyStatus: opts.privacy || "private", selfDeclaredMadeForKids: false },
    }),
  });
  if (!res.ok) throw new Error(`YouTube upload start failed (${res.status}): ${(await res.text()).slice(0, 300)}`);
  const loc = res.headers.get("location");
  if (!loc) throw new Error("YouTube did not return an upload session link.");
  return loc;
}

export interface ChunkResult {
  done: boolean;
  nextOffset: number;
  videoId?: string;
}

export async function ytUploadChunk(token: string, sessionUri: string, chunk: Buffer, start: number, total: number, mime: string): Promise<ChunkResult> {
  const end = start + chunk.length - 1;
  const res = await fetch(sessionUri, {
    method: "PUT",
    headers: {
      authorization: `Bearer ${token}`, "content-type": mime || "video/mp4",
      "content-length": String(chunk.length), "content-range": `bytes ${start}-${end}/${total}`,
    },
    body: new Uint8Array(chunk),
  });
  if (res.status === 308) {
    const range = res.headers.get("range");
    return { done: false, nextOffset: range ? Number(range.split("-")[1]) + 1 : end + 1 };
  }
  if (res.status === 200 || res.status === 201) {
    const data = await res.json().catch(() => ({}));
    return { done: true, nextOffset: total, videoId: data.id };
  }
  throw new Error(`YouTube upload chunk failed (${res.status}): ${(await res.text().catch(() => "")).slice(0, 300)}`);
}

export async function ytVideoStats(token: string, ids: string[]): Promise<Record<string, { views: number; likes: number; comments: number }>> {
  const out: Record<string, { views: number; likes: number; comments: number }> = {};
  for (let i = 0; i < ids.length; i += 50) {
    const batch = ids.slice(i, i + 50).filter(Boolean);
    if (!batch.length) continue;
    const res = await fetch(`https://www.googleapis.com/youtube/v3/videos?part=statistics&id=${batch.join(",")}`, { headers: { authorization: `Bearer ${token}` } });
    const data = await res.json();
    if (!res.ok) throw new Error(`YouTube stats read failed: ${data?.error?.message || res.status}`);
    for (const item of data.items || []) {
      out[item.id] = {
        views: Number(item.statistics?.viewCount || 0), likes: Number(item.statistics?.likeCount || 0),
        comments: Number(item.statistics?.commentCount || 0),
      };
    }
  }
  return out;
}

/** Optional: average view percentage per video from YouTube Analytics. Returns {} when not available. */
export async function ytAnalyticsPct(token: string, ids: string[]): Promise<Record<string, { avg_view_pct: number; watch_time_s: number }>> {
  const out: Record<string, { avg_view_pct: number; watch_time_s: number }> = {};
  try {
    const end = new Date();
    const start = new Date(end.getTime() - 28 * 86400_000);
    const fmt = (d: Date) => d.toISOString().slice(0, 10);
    const params = new URLSearchParams({
      ids: "channel==MINE", "start-date": fmt(start), "end-date": fmt(end),
      metrics: "averageViewPercentage,estimatedMinutesWatched", dimensions: "video", maxResults: "200",
    });
    const res = await fetch(`https://youtubeanalytics.googleapis.com/v2/reports?${params.toString()}`, { headers: { authorization: `Bearer ${token}` } });
    if (!res.ok) return out;
    const data = await res.json();
    for (const row of data.rows || []) {
      const id = String(row[0]);
      if (ids.includes(id)) out[id] = { avg_view_pct: Number(row[1] || 0), watch_time_s: Number(row[2] || 0) * 60 };
    }
  } catch {
    // analytics scope is optional
  }
  return out;
}

export async function ytComments(token: string, videoIds: string[], maxPerVideo = 40): Promise<{ external_id: string; video_id: string; author: string; text: string; like_count: number; published_at: string }[]> {
  const out: { external_id: string; video_id: string; author: string; text: string; like_count: number; published_at: string }[] = [];
  for (const vid of videoIds.slice(0, 5)) {
    const res = await fetch(`https://www.googleapis.com/youtube/v3/commentThreads?part=snippet&maxResults=${maxPerVideo}&order=time&videoId=${encodeURIComponent(vid)}`, {
      headers: { authorization: `Bearer ${token}` },
    });
    if (!res.ok) continue;
    const data = await res.json();
    for (const item of data.items || []) {
      const c = item.snippet?.topLevelComment?.snippet;
      if (!c || !item.snippet?.topLevelComment?.id) continue;
      out.push({
        external_id: item.snippet.topLevelComment.id, video_id: vid, author: c.authorDisplayName || "YouTube user",
        text: c.textOriginal || c.textDisplay || "", like_count: Number(c.likeCount || 0), published_at: c.publishedAt || new Date().toISOString(),
      });
    }
  }
  return out;
}

/** Public reply to a top-level YouTube comment. Costs 50 quota units. */
export async function ytReplyToComment(token: string, parentCommentId: string, text: string): Promise<void> {
  const res = await fetch("https://www.googleapis.com/youtube/v3/comments?part=snippet", {
    method: "POST",
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
    body: JSON.stringify({ snippet: { parentId: parentCommentId, textOriginal: text.slice(0, 1500) } }),
  });
  if (!res.ok) {
    const data = await res.json().catch(() => ({}));
    throw new Error(`YouTube reply failed: ${data?.error?.message || res.status}`);
  }
}
