import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { errText } from "@/lib/runs";
import { replyOldComments, runModeration, unhideComment } from "@/lib/assist";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;
export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<{ action?: string; id?: string; limit?: number }>(req);
  const action = String(body.action || "");
  try {
    if (action === "unhide") {
      const msg = await unhideComment(String(body.id || ""));
      return json({ ok: true, message: msg });
    }
    if (action === "reply_old") {
      const limit = Math.min(Math.max(Math.round(Number(body.limit || 8)), 1), 20);
      const r = await replyOldComments("manual", limit);
      if (!r.ok) return bad(r.error || "Reply to old comments failed.");
      return json({ ok: true, message: r.message });
    }
    if (action === "moderate") {
      const r = await runModeration("manual", 40);
      if (!r.ok) return bad(r.error || "Moderation failed.");
      return json({ ok: true, message: r.message });
    }
    return bad("Unknown action.");
  } catch (e) {
    return bad(errText(e));
  }
}
