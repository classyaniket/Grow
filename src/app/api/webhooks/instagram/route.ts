import { getRepo } from "@/lib/repo";
import { isMock, verifyMetaSignature } from "@/lib/crypto";
import { errText, finishRun, startRun } from "@/lib/runs";
import { handleComment, handleMessage } from "@/lib/dm";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

/** Meta webhook verification (GET). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token");
  const challenge = url.searchParams.get("hub.challenge") || "";
  const expected = process.env.IG_WEBHOOK_VERIFY_TOKEN || process.env.META_WEBHOOK_VERIFY_TOKEN || "";
  if (mode === "subscribe" && expected && token === expected) {
    return new Response(challenge, { status: 200, headers: { "content-type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

interface IgMessaging {
  sender?: { id?: string; username?: string };
  message?: { mid?: string; text?: string; is_echo?: boolean; reply_to?: { story?: { id?: string } } };
  postback?: { payload?: string; title?: string };
}
interface IgChange {
  field?: string;
  value?: { id?: string; text?: string; from?: { id?: string; username?: string }; media?: { id?: string } };
}
interface IgEntry {
  id?: string;
  messaging?: IgMessaging[];
  changes?: IgChange[];
}

/** Meta webhook events (POST): comments, messages, Story replies and button taps. entry.id is the Instagram account id. */
export async function POST(req: Request) {
  const raw = await req.text();
  const secret = process.env.IG_APP_SECRET || process.env.META_APP_SECRET || "";
  if (!isMock()) {
    if (!secret) return new Response("Webhook secret is not set.", { status: 500 });
    if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"), secret)) {
      return new Response("Invalid signature.", { status: 401 });
    }
  }
  let payload: { object?: string; entry?: IgEntry[] };
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad JSON", { status: 400 });
  }

  const repo = await getRepo();
  await repo.heartbeat("webhook:instagram", "Webhook received.");
  const receivedAt = new Date().toISOString();
  const runId = await startRun("webhook", "webhook", null, "Instagram webhook received.");
  const notes: string[] = [];
  try {
    for (const entry of payload.entry || []) {
      // Each webhook entry belongs to one Instagram account. Find that account by its platform id.
      const acc = entry.id ? await repo.findAccountByPlatform("instagram", entry.id) : null;
      if (!acc || acc.status === "disconnected") {
        notes.push(`ignored entry for unknown account ${entry.id || "?"}`);
        continue;
      }
      const own = acc.platform_id;
      for (const ch of entry.changes || []) {
        if (ch.field !== "comments") continue;
        const v = ch.value || {};
        if (!v.id || !v.media?.id || !v.from?.id) continue;
        if (own && v.from.id === own) continue;
        await handleComment({ commentId: v.id, mediaId: v.media.id, text: v.text || "", igsid: v.from.id, username: v.from.username || null, accountId: acc.id });
        notes.push(`comment ${v.id} on ${acc.handle}`);
      }
      for (const m of entry.messaging || []) {
        const igsid = m.sender?.id;
        if (!igsid) continue;
        if (own && igsid === own) continue;
        if (m.message?.is_echo) continue;
        if (m.postback?.payload) {
          await handleMessage({ igsid, username: m.sender?.username || null, postbackPayload: m.postback.payload, accountId: acc.id });
          notes.push(`postback from ${igsid} on ${acc.handle}`);
          continue;
        }
        const storyId = m.message?.reply_to?.story?.id;
        if (storyId) {
          await handleMessage({ igsid, username: m.sender?.username || null, storyId, text: m.message?.text || "", accountId: acc.id });
          notes.push(`story reply from ${igsid} on ${acc.handle}`);
          continue;
        }
        if (m.message?.text) {
          await handleMessage({ igsid, username: m.sender?.username || null, text: m.message.text, accountId: acc.id });
          notes.push(`message from ${igsid} on ${acc.handle}`);
        }
      }
    }
    await finishRun(runId, "ok", notes.length ? `Handled: ${notes.join(", ")}.` : "Webhook received. Nothing to handle.");
  } catch (e) {
    await finishRun(runId, "error", "Webhook handler error.", errText(e));
  }
  await repo.heartbeat("webhook:instagram", `Last webhook at ${receivedAt}: ${notes.length} event(s).`);
  return new Response("EVENT_RECEIVED", { status: 200 });
}
