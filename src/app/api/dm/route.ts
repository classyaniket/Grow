import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { getRepo } from "@/lib/repo";
import { createFlow, updateFlow, type FlowInput } from "@/lib/flows";
import { dmStats, processDueEntries } from "@/lib/dm";
import { errText } from "@/lib/runs";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<FlowInput & { action?: string; id?: string; flow_id?: string; entry_id?: string; enabled?: boolean }>(req);
  const action = String(body.action || "");
  const repo = await getRepo();

  try {
    if (action === "create_flow") {
      const flow = await createFlow({ ...body, enabled: false });
      return json({ ok: true, flow });
    }
    if (action === "update_flow") {
      const id = String(body.flow_id || body.id || "");
      if (!id) return bad("Missing flow id.");
      const flow = await updateFlow(id, body);
      return json({ ok: true, flow });
    }
    if (action === "toggle_flow") {
      const id = String(body.flow_id || body.id || "");
      const flow = await repo.getFlow(id);
      if (!flow) return bad("Flow not found.", 404);
      const enabled = body.enabled !== undefined ? Boolean(body.enabled) : !flow.enabled;
      const updated = await updateFlow(id, { enabled });
      return json({ ok: true, flow: updated });
    }
    if (action === "delete_flow") {
      const id = String(body.flow_id || body.id || "");
      if (!id) return bad("Missing flow id.");
      await repo.deleteFlow(id);
      return json({ ok: true });
    }
    if (action === "retry_entry") {
      await repo.updateEntry(String(body.entry_id || ""), { next_check_at: new Date().toISOString(), updated_at: new Date().toISOString() });
      const msg = await processDueEntries("manual", 5);
      return json({ ok: true, message: msg });
    }
    if (action === "stats") {
      return json({ ok: true, stats: await dmStats(body.flow_id) });
    }
  } catch (e) {
    return bad(errText(e));
  }
  return bad("Unknown action.");
}
