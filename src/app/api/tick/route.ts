import { requireOwner } from "@/lib/auth";
import { json } from "@/lib/api";
import { runTick } from "@/lib/tick";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Manual "Run tick now" from the app. Same code as the scheduler path. */
export async function POST() {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const result = await runTick("manual", "tick:manual");
  return json(result, result.ok ? 200 : 500);
}
