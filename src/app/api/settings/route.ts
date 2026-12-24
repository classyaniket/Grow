import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { getSettings, saveSettings, getOldReplyCount } from "@/lib/settings";
import { errText } from "@/lib/runs";
import type { Settings } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function GET() {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const settings = await getSettings();
  const day = new Date().toISOString().slice(0, 10);
  return json({ ok: true, settings, oldReplyToday: { day, used: await getOldReplyCount(day), cap: settings.old_reply_cap } });
}

export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<Partial<Settings>>(req);
  try {
    const settings = await saveSettings(body);
    const day = new Date().toISOString().slice(0, 10);
    return json({ ok: true, settings, oldReplyToday: { day, used: await getOldReplyCount(day), cap: settings.old_reply_cap } });
  } catch (e) {
    return bad(errText(e));
  }
}
