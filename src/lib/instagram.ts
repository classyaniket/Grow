import { getRepo } from "./repo";
import { decrypt, encrypt } from "./crypto";

export const IG_SCOPES = [
  "instagram_business_basic",
  "instagram_business_content_publish",
  "instagram_business_manage_comments",
  "instagram_business_manage_insights",
  "instagram_business_manage_messages",
];

export function igVersion(): string {
  return process.env.IG_API_VERSION || "v26.0";
}

export function igRedirectUri(): string {
  return `${process.env.APP_URL?.replace(/\/$/, "") || ""}/api/connect/callback?provider=instagram`;
}

export function igAuthUrl(state: string): string {
  const p = new URLSearchParams({
    client_id: process.env.IG_APP_ID || process.env.META_APP_ID || "",
    redirect_uri: igRedirectUri(), response_type: "code", scope: IG_SCOPES.join(","), state,
  });
  return `https://www.instagram.com/oauth/authorize?${p.toString()}`;
}

export async function igExchangeCode(code: string): Promise<{ access_token: string; user_id: string; long_token: string; expires_in: number }> {
  const appId = process.env.IG_APP_ID || process.env.META_APP_ID || "";
  const appSecret = process.env.IG_APP_SECRET || process.env.META_APP_SECRET || "";
  const res = await fetch("https://api.instagram.com/oauth/access_token", {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: appId, client_secret: appSecret, grant_type: "authorization_code", redirect_uri: igRedirectUri(), code }),
  });
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Instagram token exchange failed: ${JSON.stringify(data).slice(0, 300)}`);
  const longRes = await fetch(`https://graph.instagram.com/access_token?${new URLSearchParams({ grant_type: "ig_exchange_token", client_secret: appSecret, access_token: data.access_token })}`);
  const longData = await longRes.json();
  if (!longRes.ok || !longData.access_token) throw new Error(`Instagram long-lived token exchange failed: ${JSON.stringify(longData).slice(0, 300)}`);
  return { access_token: data.access_token, user_id: String(data.user_id || ""), long_token: longData.access_token, expires_in: Number(longData.expires_in || 5184000) };
}

export async function igRefresh(longToken: string): Promise<{ access_token: string; expires_in: number }> {
  const res = await fetch(`https://graph.instagram.com/refresh_access_token?${new URLSearchParams({ grant_type: "ig_refresh_token", access_token: longToken })}`);
  const data = await res.json();
  if (!res.ok || !data.access_token) throw new Error(`Instagram token refresh failed: ${JSON.stringify(data).slice(0, 300)}`);
  return { access_token: data.access_token, expires_in: Number(data.expires_in || 5184000) };
}

/** Token for one connected Instagram account. Long-lived tokens last 60 days and are refreshed near expiry. */
export async function igToken(accountId: string): Promise<{ token: string; igId: string; username: string }> {
  const repo = await getRepo();
  const c = await repo.getAccount(accountId);
  if (!c || c.provider !== "instagram" || c.status === "disconnected") throw new Error("This Instagram account is not connected.");
  let token = decrypt(c.access_token_enc);
  const expiresMs = c.expires_at ? new Date(c.expires_at).getTime() : 0;
  if (!token || expiresMs < Date.now() + 2 * 86400_000) {
    try {
      const r = await igRefresh(token);
      token = r.access_token;
      await repo.updateAccount(c.id, { access_token_enc: encrypt(token), status: "connected", detail: null, expires_at: new Date(Date.now() + r.expires_in * 1000).toISOString() });
    } catch (e) {
      if (!token) throw e;
    }
  }
  return { token, igId: c.platform_id, username: c.handle };
}

async function igGet<T = Record<string, unknown>>(path: string, token: string, params: Record<string, string> = {}): Promise<T> {
  const url = new URL(`https://graph.instagram.com/${igVersion()}/${path}`);
  for (const [k, v] of Object.entries(params)) url.searchParams.set(k, v);
  url.searchParams.set("access_token", token);
  const res = await fetch(url.toString());
  const data = await res.json();
  if (!res.ok) throw new Error(`Instagram error: ${data?.error?.message || JSON.stringify(data).slice(0, 200)}`);
  return data as T;
}

export async function igMe(token: string): Promise<{ id: string; username: string; followers: number; media_count: number }> {
  const d = await igGet<{ id: string; username: string; followers_count?: number; media_count?: number }>("me", token, { fields: "id,username,followers_count,media_count" });
  return { id: String(d.id), username: d.username, followers: Number(d.followers_count || 0), media_count: Number(d.media_count || 0) };
}

export async function igCreateReelContainer(token: string, igId: string, videoUrl: string, caption: string): Promise<string> {
  const res = await fetch(`https://graph.instagram.com/${igVersion()}/${igId}/media`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ media_type: "REELS", video_url: videoUrl, caption: caption.slice(0, 2200), share_to_feed: true }),
  });
  const data = await res.json();
  if (!res.ok || !data.id) throw new Error(`Instagram container failed: ${data?.error?.message || JSON.stringify(data).slice(0, 200)}`);
  return String(data.id);
}

export async function igContainerStatus(token: string, containerId: string): Promise<{ status: string; detail: string }> {
  const d = await igGet<{ status_code?: string; status?: string }>(containerId, token, { fields: "status_code,status" });
  return { status: String(d.status_code || "UNKNOWN"), detail: String(d.status || "") };
}

export async function igPublish(token: string, igId: string, containerId: string): Promise<string> {
  const res = await fetch(`https://graph.instagram.com/${igVersion()}/${igId}/media_publish`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ creation_id: containerId }),
  });
  const data = await res.json();
  if (!res.ok || !data.id) throw new Error(`Instagram publish failed: ${data?.error?.message || JSON.stringify(data).slice(0, 200)}`);
  return String(data.id);
}

export async function igMediaStats(token: string, mediaId: string): Promise<{ views: number; reach: number; likes: number; comments: number; shares: number; saves: number }> {
  const d = await igGet<{ data?: { name: string; values?: { value: number }[] }[] }>(`${mediaId}/insights`, token, { metric: "views,reach,likes,comments,shares,saved" });
  const out = { views: 0, reach: 0, likes: 0, comments: 0, shares: 0, saves: 0 };
  for (const m of d.data || []) {
    const v = Number(m.values?.[m.values.length - 1]?.value || 0);
    if (m.name in out) (out as Record<string, number>)[m.name] = v;
  }
  return out;
}

export async function igComments(token: string, mediaId: string, limit = 40): Promise<{ external_id: string; author: string; text: string; like_count: number; published_at: string }[]> {
  const d = await igGet<{ data?: { id: string; text?: string; username?: string; timestamp?: string; like_count?: number }[] }>(`${mediaId}/comments`, token, { fields: "id,text,username,timestamp,like_count", limit: String(limit) });
  return (d.data || []).map((c) => ({
    external_id: c.id, author: c.username || "Instagram user", text: c.text || "", like_count: Number(c.like_count || 0),
    published_at: c.timestamp || new Date().toISOString(),
  }));
}

/** Public reply under a comment (top-level comments only, not hidden ones). */
export async function igReplyToComment(token: string, commentId: string, message: string): Promise<{ id: string | null }> {
  const res = await fetch(`https://graph.instagram.com/${igVersion()}/${encodeURIComponent(commentId)}/replies`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ message: message.slice(0, 2200) }),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Instagram comment reply failed: ${data?.error?.message || JSON.stringify(data).slice(0, 200)}`);
  return { id: data.id ? String(data.id) : null };
}

/** Hide (hide=true) or show again (hide=false) a comment. */
export async function igHideComment(token: string, commentId: string, hide: boolean): Promise<void> {
  const res = await fetch(`https://graph.instagram.com/${igVersion()}/${encodeURIComponent(commentId)}`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` },
    body: JSON.stringify({ hide }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Instagram ${hide ? "hide" : "unhide"} comment failed: ${data?.error?.message || JSON.stringify(data).slice(0, 160)}`);
}

// ---------- Messaging ----------

async function igSend(token: string, igId: string, payload: Record<string, unknown>): Promise<{ message_id: string | null; recipient_id: string | null }> {
  const res = await fetch(`https://graph.instagram.com/${igVersion()}/${igId}/messages`, {
    method: "POST", headers: { "content-type": "application/json", authorization: `Bearer ${token}` }, body: JSON.stringify(payload),
  });
  const data = await res.json();
  if (!res.ok) throw new Error(`Instagram send failed: ${data?.error?.message || JSON.stringify(data).slice(0, 250)}`);
  return { message_id: data.message_id ? String(data.message_id) : null, recipient_id: data.recipient_id ? String(data.recipient_id) : null };
}

/** The first DM to a commenter: a private reply. One per comment, within 7 days. */
export async function igPrivateReply(token: string, igId: string, commentId: string, message: Record<string, unknown>) {
  return igSend(token, igId, { recipient: { comment_id: commentId }, message });
}

/** A DM to a person who already messaged the account (inside the 24 hour window). */
export async function igSendDm(token: string, igId: string, igsid: string, message: Record<string, unknown>) {
  return igSend(token, igId, { recipient: { id: igsid }, message });
}

export class FollowCheckConsentError extends Error {
  constructor() {
    super("Instagram refused the profile read: user consent is required. The person must send a message or tap a button first.");
    this.name = "FollowCheckConsentError";
  }
}

export interface FollowCheckResult {
  follows: boolean;
  username: string | null;
}

/**
 * Real follow check through the Instagram User Profile API field `is_user_follow_business`.
 * It answers only after the person has interacted in DMs. It never guesses.
 */
export async function igCheckFollow(token: string, igsid: string): Promise<FollowCheckResult> {
  try {
    const d = await igGet<{ is_user_follow_business?: boolean; username?: string }>(igsid, token, { fields: "is_user_follow_business,username" });
    if (typeof d.is_user_follow_business !== "boolean") throw new Error("Instagram returned no follow status for this person.");
    return { follows: d.is_user_follow_business, username: d.username || null };
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/consent|not available|unsupported|cannot be loaded|does not exist|missing permission|permission/i.test(msg)) throw new FollowCheckConsentError();
    throw e;
  }
}

export function igProfileUrl(username: string): string {
  return `https://www.instagram.com/${username.replace(/^@/, "")}/`;
}
