import { requireOwner } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { isMock, newId } from "@/lib/crypto";
import { getRepo } from "@/lib/repo";
import { handleComment, handleLinkClick, handleMessage, mockSetFollowed, processDueEntries } from "@/lib/dm";
import { resetMock } from "@/lib/mock";
import { runTick } from "@/lib/tick";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Demo helpers. They work only when MOCK_MODE=1. Nothing here calls a real platform. */
export async function POST(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  if (!isMock()) return bad("Demo actions work only in mock mode (MOCK_MODE=1).", 403);
  const body = await readJson<{ action?: string }>(req);
  const action = String(body.action || "");
  const repo = await getRepo();

  if (action === "reset") {
    resetMock();
    return json({ ok: true, message: "Demo data reset to the first seed." });
  }
  if (action === "tick") {
    const r = await runTick("manual", "tick:manual");
    return json({ ok: r.ok, message: r.summary || r.error || "done" });
  }
  if (action === "comment") {
    const flows = (await repo.listFlows()).filter((f) => f.enabled && ["any_post", "next_post", "specific_post"].includes(f.trigger_type));
    const flow = flows[0];
    if (!flow) return bad("Turn on a comment flow first.");
    const kw = flow.keywords[0] || "guide";
    const mediaId = flow.trigger_type === "specific_post" || flow.trigger_type === "next_post" ? flow.media_id || "ig_media_demo2" : "ig_media_demo2";
    const igsid = "igsid_" + newId().slice(0, 6);
    await handleComment({ commentId: "cmt_" + newId().slice(0, 6), mediaId, text: `${kw} please!`, igsid, username: "new.viewer", accountId: flow.account_id }, "demo");
    return json({ ok: true, message: `Simulated a comment "${kw} please!" from @new.viewer on post ${mediaId} (${flow.name}). The DM and the public reply under the comment are posted in mock mode.` });
  }
  if (action === "dm") {
    const flows = (await repo.listFlows()).filter((f) => f.enabled && f.trigger_type === "dm_keyword");
    const flow = flows[0] || (await repo.listFlows()).find((f) => f.enabled);
    if (!flow) return bad("Turn on a DM keyword flow first.");
    const kw = flow.keywords[0] || "price";
    const igsid = "igsid_" + newId().slice(0, 6);
    await handleMessage({ igsid, username: "price.asker", text: kw, accountId: flow.account_id }, "demo");
    return json({ ok: true, message: `Simulated a DM "${kw}" from @price.asker on the flow "${flow.name}".` });
  }
  if (action === "tap") {
    const entries = (await repo.listEntries({ limit: 500 })).filter((e) => e.stage === "awaiting_follow" && e.flow_id === "f_demo1");
    const entry = entries[0];
    if (!entry) return bad("No entry is waiting for the follow button right now. Simulate a comment first.");
    mockSetFollowed(entry.igsid, true);
    await handleMessage({ igsid: entry.igsid, username: entry.username, postbackPayload: "FOLLOW_CONFIRM", accountId: "a_ig_main" }, "demo");
    return json({ ok: true, message: `Simulated a tap on "I'm following" by @${entry.username || entry.igsid}. The mock follow check now returns true, so the link DM went out.` });
  }
  if (action === "click") {
    const entry = (await repo.listEntries({ limit: 500 })).find((e) => e.link_sent_at && !e.link_clicked_at);
    if (!entry) return bad("No sent link is waiting for a click.");
    await handleLinkClick(entry.id);
    return json({ ok: true, message: `Simulated a link click by @${entry.username || entry.igsid}.` });
  }
  if (action === "followup") {
    const msg = await processDueEntries("manual", 5);
    return json({ ok: true, message: msg });
  }
  return bad("Unknown demo action.");
}
