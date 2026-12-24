import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { runReport } from "@/lib/reports";
import { startRun, finishRun, errText } from "@/lib/runs";
import { suggestCaption } from "@/lib/assist";
import type { Report } from "@/lib/types";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

const KINDS: Report["kind"][] = ["advice", "audience", "ideas", "stuck"];

export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<{ kind?: string; videoId?: string; title?: string; description?: string; platform?: string; notes?: string }>(req);
  const kind = body.kind as Report["kind"];
  if (kind === "caption" as unknown as Report["kind"]) {
    // Optional caption idea from Gemini. It returns text only and never saves or overwrites a caption.
    const runId = await startRun("caption:suggest", "manual", null);
    try {
      if (!body.title) {
        await finishRun(runId, "error", "Caption suggestion failed.", "Add a title first.");
        return bad("Add a title first.");
      }
      const text = await suggestCaption({ title: body.title, description: body.description, platform: body.platform || "instagram", notes: body.notes });
      await finishRun(runId, "ok", "Caption idea written (not saved).");
      return json({ ok: true, text });
    } catch (e) {
      const error = errText(e);
      await finishRun(runId, "error", "Caption suggestion failed.", error);
      return bad(error, 502);
    }
  }
  if (!KINDS.includes(kind)) return bad("kind must be advice, audience, ideas, stuck or caption.");
  const runId = await startRun("analysis", "manual", body.videoId || null);
  try {
    const report = await runReport(kind, { videoId: body.videoId });
    await finishRun(runId, "ok", `${report.title} saved.`);
    return json({ ok: true, report });
  } catch (e) {
    const error = errText(e);
    await finishRun(runId, "error", "Report failed.", error);
    return bad(error, 502);
  }
}
