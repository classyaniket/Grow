import { requireOwner } from "@/lib/auth";
import { json } from "@/lib/api";
import { syncAll } from "@/lib/sync";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

export async function POST() {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const res = await syncAll("manual");
  return json(res, res.ok ? 200 : 502);
}
