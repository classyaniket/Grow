import { json, bad } from "@/lib/api";
import { isMock } from "@/lib/crypto";
import { getUploadToken, tokenExpired } from "@/lib/uploadToken";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** Check an upload link token without login. Used by the /upload page. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const t = url.searchParams.get("t") || "";
  if (!t) return bad("Missing upload token.", 400);
  const token = await getUploadToken(t);
  if (!token) return json({ ok: false, valid: false, reason: "This upload link is not known. Ask Claude for a new link." }, 404);
  if (token.video_id && token.used_at) {
    return json({ ok: true, valid: false, used: true, reason: "This upload link was already used. Ask Claude for a new link to upload another video.", note: token.note, video_id: token.video_id });
  }
  if (tokenExpired(token)) {
    return json({ ok: true, valid: false, expired: true, reason: "This upload link expired. Links last 30 minutes. Ask Claude for a new link." });
  }
  return json({ ok: true, valid: true, note: token.note, expires_at: token.expires_at, mock: isMock() });
}
