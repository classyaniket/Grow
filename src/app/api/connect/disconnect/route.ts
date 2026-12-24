import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { getRepo } from "@/lib/repo";

export const dynamic = "force-dynamic";

export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const body = await readJson<{ accountId?: string }>(req);
  const repo = await getRepo();
  const c = await repo.getAccount(String(body.accountId || ""));
  if (!c) return bad("That account is not connected.", 404);
  await repo.updateAccount(c.id, { status: "disconnected", access_token_enc: "", refresh_token_enc: "", detail: "Disconnected by the owner." });
  return json({ ok: true });
}
