import { getRepo } from "./repo";
import { newId } from "./crypto";
import type { Run } from "./types";

export async function startRun(kind: string, trigger: string, refId: string | null, message = ""): Promise<string> {
  const repo = await getRepo();
  const id = newId();
  const run: Run = { id, kind, trigger, ref_id: refId, started_at: new Date().toISOString(), finished_at: null, status: "running", message, error: null };
  await repo.addRun(run);
  return id;
}

export async function finishRun(id: string, status: Run["status"], message: string, error: string | null = null): Promise<void> {
  const repo = await getRepo();
  await repo.updateRun(id, { status, message, error, finished_at: new Date().toISOString() });
}

export function errText(e: unknown): string {
  return e instanceof Error ? e.message : String(e);
}

/** Run a logged step. Always writes a finished row, even on error. Returns true on success. */
export async function logStep(kind: string, trigger: string, refId: string | null, fn: () => Promise<string>): Promise<{ ok: boolean; message: string; error: string | null }> {
  const id = await startRun(kind, trigger, refId);
  try {
    const message = await fn();
    await finishRun(id, "ok", message);
    return { ok: true, message, error: null };
  } catch (e) {
    const error = errText(e);
    await finishRun(id, "error", "Step failed.", error);
    return { ok: false, message: "Step failed.", error };
  }
}
