import crypto from "node:crypto";
import { MAX_VIDEO_MB } from "./types";

export const CLOUD_CREDITS_PER_MONTH = 25;

export function cloudinaryConfigured(): boolean {
  return Boolean(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET);
}

export function cloudName(): string {
  const c = process.env.CLOUDINARY_CLOUD_NAME;
  if (!c) throw new Error("Cloudinary is not configured. Add CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY and CLOUDINARY_API_SECRET.");
  return c;
}

export function uploadFolder(): string {
  return (process.env.CLOUDINARY_FOLDER || "creator-hub").replace(/[^\w\-/]+/g, "");
}

function apiKey(): string {
  return process.env.CLOUDINARY_API_KEY || "";
}

function apiSecret(): string {
  const s = process.env.CLOUDINARY_API_SECRET || "";
  if (!s) throw new Error("CLOUDINARY_API_SECRET is not set.");
  return s;
}

/** Cloudinary signature: SHA1 of sorted "key=value" pairs joined with "&", then the API secret. */
function sign(params: Record<string, string>): string {
  const toSign = Object.keys(params).sort().map((k) => `${k}=${params[k]}`).join("&");
  return crypto.createHash("sha1").update(toSign + apiSecret()).digest("hex");
}

export interface SignedUpload {
  uploadUrl: string;
  apiKey: string;
  timestamp: string;
  folder: string;
  signature: string;
}

/** Parameters for a signed browser upload. The file goes from the phone straight to Cloudinary. */
export function signedUpload(folder = uploadFolder(), timestamp = String(Math.floor(Date.now() / 1000))): SignedUpload {
  const params = { folder, timestamp };
  return {
    uploadUrl: `https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName())}/video/upload`,
    apiKey: apiKey(),
    timestamp,
    folder,
    signature: sign(params),
  };
}

interface CldResource {
  public_id: string;
  secure_url: string;
  bytes?: number;
  format?: string;
  resource_type?: string;
}

/** Server-side upload from a public URL. Cloudinary fetches the file itself. */
export async function uploadFromUrl(url: string): Promise<{ public_id: string; secure_url: string; bytes: number }> {
  const folder = uploadFolder();
  const timestamp = String(Math.floor(Date.now() / 1000));
  const form = new FormData();
  form.set("file", url);
  form.set("api_key", apiKey());
  form.set("timestamp", timestamp);
  form.set("folder", folder);
  form.set("signature", sign({ folder, timestamp }));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName())}/video/upload`, { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as CldResource & { error?: { message?: string } };
  if (!res.ok || !data.public_id) throw new Error(`Cloudinary upload from URL failed: ${data.error?.message || `HTTP ${res.status}`}`);
  return { public_id: data.public_id, secure_url: data.secure_url, bytes: Number(data.bytes || 0) };
}

/** Read the file info from Cloudinary (size, format, URL). */
export async function resourceInfo(publicId: string): Promise<{ bytes: number; secure_url: string; format?: string } | null> {
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName())}/resources/video/upload/${encodeURIComponent(publicId)}`, {
      headers: { authorization: `Basic ${Buffer.from(`${apiKey()}:${apiSecret()}`).toString("base64")}` },
    });
    if (!res.ok) return null;
    const d = (await res.json()) as CldResource;
    return { bytes: Number(d.bytes || 0), secure_url: d.secure_url, format: d.format };
  } catch {
    return null;
  }
}

/** Delete the video file from Cloudinary. "not found" counts as removed. */
export async function destroyVideo(publicId: string): Promise<"deleted" | "not_found"> {
  if (!publicId) return "not_found";
  const timestamp = String(Math.floor(Date.now() / 1000));
  const form = new FormData();
  form.set("public_id", publicId);
  form.set("invalidate", "true");
  form.set("api_key", apiKey());
  form.set("timestamp", timestamp);
  form.set("signature", sign({ invalidate: "true", public_id: publicId, timestamp }));
  const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName())}/video/destroy`, { method: "POST", body: form });
  const data = (await res.json().catch(() => ({}))) as { result?: string; error?: { message?: string } };
  if (!res.ok) throw new Error(`Cloudinary delete failed: ${data.error?.message || `HTTP ${res.status}`}`);
  if (data.result === "ok" || data.result === "not found") {
    return data.result === "not found" ? "not_found" : "deleted";
  }
  throw new Error(`Cloudinary delete returned: ${data.result || "unknown"}`);
}

export interface CloudinaryUsage {
  credits_used: number;
  credits_limit: number;
  storage_gb: number | null;
  bandwidth_gb: number | null;
  transformations: number | null;
  fetched_at: string;
}

/** Monthly credits used vs the limit (usage API). Cached for 10 minutes in the kv store. */
export async function getUsage(cache?: { get: (k: string) => Promise<unknown>; set: (k: string, v: unknown) => Promise<void> }): Promise<CloudinaryUsage | null> {
  const cacheKey = "cloudinary_usage";
  if (cache) {
    const hit = (await cache.get(cacheKey)) as CloudinaryUsage | null;
    if (hit && Date.now() - new Date(hit.fetched_at).getTime() < 10 * 60_000) return hit;
  }
  if (!cloudinaryConfigured()) return null;
  try {
    const res = await fetch(`https://api.cloudinary.com/v1_1/${encodeURIComponent(cloudName())}/usage`, {
      headers: { authorization: `Basic ${Buffer.from(`${apiKey()}:${apiSecret()}`).toString("base64")}` },
    });
    if (!res.ok) return null;
    const d = (await res.json()) as {
      credits?: { usage?: number; limit?: number };
      storage?: { usage?: number };
      bandwidth?: { usage?: number };
      transformations?: { usage?: number };
    };
    const usage: CloudinaryUsage = {
      credits_used: Number(d.credits?.usage ?? 0),
      credits_limit: Number(d.credits?.limit ?? CLOUD_CREDITS_PER_MONTH),
      storage_gb: d.storage?.usage != null ? Number(d.storage.usage) : null,
      bandwidth_gb: d.bandwidth?.usage != null ? Number(d.bandwidth.usage) : null,
      transformations: d.transformations?.usage != null ? Number(d.transformations.usage) : null,
      fetched_at: new Date().toISOString(),
    };
    if (cache) await cache.set(cacheKey, usage);
    return usage;
  } catch {
    return null;
  }
}

/** Byte range download for the chunked YouTube upload. Falls back to slicing when Range is ignored. */
export async function fetchRange(url: string, start: number, endInclusive: number): Promise<Buffer> {
  const res = await fetch(url, { headers: { Range: `bytes=${start}-${endInclusive}` } });
  if (!res.ok) throw new Error(`Could not read the video file from Cloudinary (HTTP ${res.status}).`);
  const buf = Buffer.from(await res.arrayBuffer());
  if (res.status === 206) return buf;
  return buf.subarray(start, endInclusive + 1);
}

/** Check a file size before upload. Phone checks first, server checks again. */
export function checkVideoSize(bytes: number): string | null {
  if (!bytes || bytes <= 0) return "The file size is unknown. Pick the video again.";
  if (bytes > MAX_VIDEO_MB * 1024 * 1024) {
    const mb = (bytes / 1048576).toFixed(1);
    return `This file is ${mb} MB. The Cloudinary free plan accepts up to ${MAX_VIDEO_MB} MB per video. Pick a smaller file, or compress it on your phone first.`;
  }
  return null;
}

/** Poster image URL (first frame JPEG). Used only as a picture; the app never loads the video for playback. */
export function posterUrl(publicId: string, width = 240): string {
  if (!publicId || !process.env.CLOUDINARY_CLOUD_NAME) return "";
  return `https://res.cloudinary.com/${encodeURIComponent(cloudName())}/video/upload/so_0,w_${width}/c_fill,q_auto/${publicId}.jpg`;
}

export function mockSecureUrl(publicId: string): string {
  return `https://res.cloudinary.com/demo/video/upload/${publicId}.mp4`;
}
