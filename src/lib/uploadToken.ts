import crypto from "node:crypto";
import { getRepo } from "./repo";

export interface UploadToken {
  token: string;
  created_at: string;
  expires_at: string;
  used_at: string | null;
  video_id: string | null;
  note: string | null;
}

export const UPLOAD_TOKEN_MINUTES = 30;

const key = (t: string) => `upload_token:${t}`;

/** Create a short, single-use upload link token. Valid for 30 minutes. */
export async function createUploadToken(note: string | null = null): Promise<UploadToken> {
  const repo = await getRepo();
  const token = crypto.randomBytes(18).toString("base64url");
  const now = Date.now();
  const t: UploadToken = {
    token, created_at: new Date(now).toISOString(),
    expires_at: new Date(now + UPLOAD_TOKEN_MINUTES * 60_000).toISOString(),
    used_at: null, video_id: null, note,
  };
  await repo.setKV(key(token), t);
  return t;
}

export async function getUploadToken(token: string): Promise<UploadToken | null> {
  if (!token) return null;
  const repo = await getRepo();
  return repo.getKV<UploadToken>(key(token));
}

export async function saveUploadToken(t: UploadToken): Promise<void> {
  const repo = await getRepo();
  await repo.setKV(key(t.token), t);
}

export function tokenExpired(t: UploadToken): boolean {
  return Date.now() > new Date(t.expires_at).getTime();
}
