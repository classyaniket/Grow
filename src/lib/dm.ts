import { getRepo } from "./repo";
import { isMock, newId } from "./crypto";
import { errText, finishRun, logStep, startRun } from "./runs";
import { FollowCheckConsentError, igCheckFollow, igPrivateReply, igProfileUrl, igReplyToComment, igSendDm, igToken } from "./instagram";
import { voiceRewrite } from "./assist";
import type { DmEntry, DmFlow, DmStage } from "./types";

const nowIso = () => new Date().toISOString();
const g = globalThis as unknown as { __chMockFollowed?: Set<string> };

function mockFollowed(igsid: string): boolean {
  if (!g.__chMockFollowed) g.__chMockFollowed = new Set(["igsid_1001", "igsid_1002", "igsid_1005", "igsid_1006"]);
  return g.__chMockFollowed.has(igsid);
}
export function mockSetFollowed(igsid: string, value: boolean): void {
  if (!g.__chMockFollowed) mockFollowed("x");
  if (value) g.__chMockFollowed!.add(igsid); else g.__chMockFollowed!.delete(igsid);
}

export interface CommentEvent { commentId: string; mediaId: string; text: string; igsid: string; username: string | null; accountId: string }
export interface MessageEvent { igsid: string; username?: string | null; text?: string | null; storyId?: string | null; postbackPayload?: string | null; accountId: string }

// ---------- keyword matching ----------

function escapeRe(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Keywords ignore capital letters. Whole-word mode matches the keyword as a separate word. */
export function matchKeywords(text: string, keywords: string[], matchAny: boolean, wholeWord: boolean): boolean {
  if (matchAny) return true;
  const words = keywords.map((k) => k.trim().toLowerCase()).filter(Boolean);
  if (!words.length) return false;
  const hay = text.toLowerCase();
  const hit = (kw: string) => wholeWord
    ? new RegExp(`(^|[^\\p{L}\\p{N}])${escapeRe(kw)}($|[^\\p{L}\\p{N}])`, "u").test(hay)
    : hay.includes(kw);
  return words.some(hit);
}

// ---------- flow lookup (flows belong to one Instagram account) ----------

async function findFlowForComment(accountId: string, mediaId: string, text: string): Promise<DmFlow | null> {
  const repo = await getRepo();
  const flows = (await repo.listFlows()).filter((f) => f.enabled && f.account_id === accountId && ["any_post", "next_post", "specific_post"].includes(f.trigger_type));
  for (const f of flows) {
    if (f.trigger_type === "specific_post" && f.media_id !== mediaId) continue;
    if (f.trigger_type === "next_post") {
      if (!f.media_id) await repo.updateFlow(f.id, { media_id: mediaId, updated_at: nowIso() });
      else if (f.media_id !== mediaId) continue;
    }
    if (matchKeywords(text, f.keywords, f.match_any, f.whole_word)) return f;
  }
  return null;
}

async function findFlowForDm(accountId: string, text: string): Promise<DmFlow | null> {
  const repo = await getRepo();
  const flows = (await repo.listFlows()).filter((f) => f.enabled && f.account_id === accountId && f.trigger_type === "dm_keyword");
  for (const f of flows) {
    if (matchKeywords(text, f.keywords, f.match_any, f.whole_word)) return f;
  }
  return null;
}

// ---------- sending ----------

function msgText(msg: Record<string, unknown>): string {
  const m = msg as { text?: string; attachment?: { payload?: { text?: string } } };
  return String(m.text || m.attachment?.payload?.text || "");
}

function wrapLinks(text: string, entryId: string): string {
  const base = (process.env.APP_URL || "").replace(/\/$/, "");
  if (!base) return text;
  return text.replace(/https?:\/\/[^\s]+/g, (u) => `${base}/api/r?e=${encodeURIComponent(entryId)}&u=${encodeURIComponent(u)}`);
}

async function sendRecorded(flow: DmFlow, entry: DmEntry, kind: string, msg: Record<string, unknown>, via: { commentId?: string | null }): Promise<string | null> {
  const repo = await getRepo();
  try {
    let messageId: string | null = null;
    if (isMock()) {
      messageId = "mock_mid_" + newId().slice(0, 8);
    } else {
      const { token, igId } = await igToken(flow.account_id);
      const r = via.commentId
        ? await igPrivateReply(token, igId, via.commentId, msg)
        : await igSendDm(token, igId, entry.igsid, msg);
      messageId = r.message_id;
    }
    await repo.addMessage({ id: newId(), flow_id: flow.id, entry_id: entry.id, kind, text: msgText(msg), platform_message_id: messageId, status: "ok", error: null, created_at: nowIso() });
    return messageId;
  } catch (e) {
    const error = errText(e);
    await repo.addMessage({ id: newId(), flow_id: flow.id, entry_id: entry.id, kind, text: msgText(msg), platform_message_id: null, status: "error", error, created_at: nowIso() });
    throw e;
  }
}

function promptMessage(flow: DmFlow, username: string | null): { msg: Record<string, unknown>; usesButtons: boolean } {
  const text = flow.prompt_text.slice(0, 900);
  if (!flow.gate) return { msg: { text }, usesButtons: false };
  const url = igProfileUrl(username || "");
  const buttons = [
    { type: "web_url", url, title: (flow.visit_button_label || "Visit profile").slice(0, 20) },
    { type: "postback", title: (flow.confirm_button_label || "I'm following").slice(0, 20), payload: "FOLLOW_CONFIRM" },
  ];
  if (text.length <= 620) {
    return { msg: { attachment: { type: "template", payload: { template_type: "button", text, buttons } } }, usesButtons: true };
  }
  return { msg: { text: `${text}\n\nProfile: ${url}\nAfter you follow, reply ${flow.code_word}.` }, usesButtons: false };
}

function codeFallbackText(flow: DmFlow): string {
  return `Please follow my account first. Then reply with the word ${flow.code_word} here. I will check and send your link.`;
}

function scheduleFollowUp(flow: DmFlow, actionIso: string | null): string | null {
  if (!actionIso || !flow.follow_up || !flow.follow_up_text.trim()) return null;
  const action = new Date(actionIso).getTime();
  const windowEnd = action + 24 * 3600_000 - 5 * 60_000;
  let due = action + Math.max(1, flow.follow_up_delay_minutes) * 60_000;
  if (due > windowEnd) due = windowEnd;
  if (due <= Date.now() - 60_000) return null;
  return new Date(Math.max(due, Date.now() + 20_000)).toISOString();
}

async function logEvent(type: string, summary: string): Promise<void> {
  const repo = await getRepo();
  await repo.addDmEvent({ id: newId(), type, summary, created_at: nowIso() });
}

/**
 * Return the link text configured for the flow that owns a DM entry. Used by the
 * /api/r click tracker to validate redirect targets against the owner's own links.
 */
export async function getEntryFlowLinkText(entryId: string): Promise<string> {
  if (!entryId) return "";
  const repo = await getRepo();
  const entry = await repo.getEntry(entryId);
  if (!entry) return "";
  const flow = await repo.getFlow(entry.flow_id);
  return flow?.link_text || "";
}

// ---------- delivery steps (throw on failure) ----------

async function deliverPrompt(entry: DmEntry, flow: DmFlow, via: { commentId?: string | null }): Promise<string> {
  const repo = await getRepo();
  const username = entry.username || "there";
  if (!flow.gate) return deliverLink(entry, flow, via, "Gate is off. ");
  const { msg, usesButtons } = promptMessage(flow, entry.username);
  try {
    await sendRecorded(flow, entry, "prompt", msg, via);
  } catch (e) {
    if (!usesButtons) throw e;
    const again = await sendRecorded(flow, entry, "prompt", { text: `${flow.prompt_text.slice(0, 500)}\n\n${codeFallbackText(flow)}` }, via);
    if (!again) throw e;
    await repo.updateEntry(entry.id, { stage: "awaiting_code", prompt_sent_at: nowIso(), attempts: entry.attempts + 1, last_error: null, next_check_at: null, updated_at: nowIso() });
    return `Instagram did not accept buttons in the private reply, so the text prompt with the code word ${flow.code_word} was sent to @${username}.`;
  }
  await repo.updateEntry(entry.id, {
    stage: "awaiting_follow", prompt_sent_at: nowIso(), attempts: entry.attempts + 1, last_error: null,
    next_check_at: usesButtons ? new Date(Date.now() + 60_000).toISOString() : null, updated_at: nowIso(),
  });
  if (!usesButtons) {
    await repo.updateEntry(entry.id, { stage: "awaiting_code" });
    return `Prompt DM sent to @${username} with the code word method. Waiting for the reply ${flow.code_word}.`;
  }
  return `Prompt DM sent to @${username} with the two buttons. Waiting for the tap.`;
}

async function deliverLink(entry: DmEntry, flow: DmFlow, via: { commentId?: string | null }, prefix = ""): Promise<string> {
  const repo = await getRepo();
  if (!flow.link_text.trim()) throw new Error("The flow has no link message text. Add it in the DM flow editor.");
  const text = wrapLinks(flow.link_text, entry.id).slice(0, 1000);
  await sendRecorded(flow, entry, "link", { text }, via);
  const next = scheduleFollowUp(flow, entry.last_user_action_at);
  await repo.updateEntry(entry.id, {
    stage: "link_sent", link_sent_at: nowIso(), follow_confirmed: entry.follow_confirmed, attempts: entry.attempts + 1,
    last_error: null, next_check_at: next, updated_at: nowIso(),
  });
  const note = !flow.follow_up || !flow.follow_up_text.trim()
    ? " Follow-up is off for this flow."
    : !entry.last_user_action_at
      ? " No follow-up is possible: the person has not replied, so Meta's 24 hour window is not open."
      : next ? " Follow-up reminder is scheduled inside the 24 hour window." : " No follow-up reminder will be sent: the 24 hour window is too close to closing.";
  return `${prefix}Link DM sent to @${entry.username || entry.igsid}.${note}`;
}

async function askForCode(entry: DmEntry, flow: DmFlow, via: { commentId?: string | null }, why: string): Promise<string> {
  const repo = await getRepo();
  if (entry.stage !== "awaiting_code") {
    await sendRecorded(flow, entry, "code_request", { text: codeFallbackText(flow).slice(0, 1000) }, via);
  }
  await repo.updateEntry(entry.id, { stage: "awaiting_code", next_check_at: null, last_error: null, updated_at: nowIso() });
  return `@${entry.username || entry.igsid}: ${why} Switched to the code-word method. Waiting for the reply ${flow.code_word}.`;
}

async function performFollowCheck(entry: DmEntry, flow: DmFlow, via: { commentId?: string | null }): Promise<string> {
  const repo = await getRepo();
  const tag = `@${entry.username || entry.igsid}`;
  let follows = false;
  let apiUsername: string | null = null;
  if (isMock()) {
    follows = mockFollowed(entry.igsid);
  } else {
    try {
      const { token } = await igToken(flow.account_id);
      const r = await igCheckFollow(token, entry.igsid);
      follows = r.follows;
      apiUsername = r.username;
    } catch (e) {
      if (e instanceof FollowCheckConsentError) return askForCode(entry, flow, via, "Instagram refused the follow check (no consent yet). Status: not confirmed.");
      throw e;
    }
  }
  const checks = entry.follow_checks + 1;
  const patch: Partial<DmEntry> = { follow_checks: checks, updated_at: nowIso() };
  if (apiUsername) patch.username = apiUsername;

  if (follows) {
    // TRUE answer from the Instagram API (or the mock flag in mock mode). Only here can the app say "follow confirmed".
    await repo.updateEntry(entry.id, { ...patch, follow_confirmed: true, stage: "follow_confirmed", last_error: null });
    const fresh = (await repo.getEntry(entry.id))!;
    return deliverLink({ ...fresh, follow_confirmed: true, follow_checks: checks }, flow, via, `${tag}: follow confirmed by Instagram API. `);
  }
  if (checks < 4) {
    await repo.updateEntry(entry.id, { ...patch, stage: "awaiting_follow", last_error: null, next_check_at: new Date(Date.now() + 60_000).toISOString() });
    return `${tag}: follow check ${checks} of 4 returned false (not following yet). Checking again in 1 minute.`;
  }
  return askForCode(entry, flow, via, "The follow check stayed false after 4 tries.");
}

/** Run a logged entry step. On error the entry is rescheduled or marked failed. */
async function runEntryStep(kind: string, trigger: string, entryId: string, fn: () => Promise<string>, failStage: DmStage | "keep" = "keep"): Promise<{ ok: boolean; message: string }> {
  const repo = await getRepo();
  const r = await logStep(kind, trigger, entryId, fn);
  if (r.ok) return { ok: true, message: r.message };
  const entry = await repo.getEntry(entryId);
  if (entry) {
    const attempts = entry.attempts + 1;
    if (attempts >= 4) {
      await repo.updateEntry(entryId, { attempts, stage: failStage === "keep" ? "failed" : failStage, last_error: r.error, next_check_at: null, updated_at: nowIso() });
    } else {
      await repo.updateEntry(entryId, { attempts, last_error: r.error, next_check_at: new Date(Date.now() + 5 * 60_000).toISOString(), updated_at: nowIso() });
    }
  }
  return { ok: false, message: r.error || "failed" };
}

// ---------- public comment auto-reply (same run as the DM) ----------

async function replyUnderComment(entry: DmEntry, flow: DmFlow, commentId: string, trigger: string): Promise<{ ok: boolean; message: string }> {
  const repo = await getRepo();
  if (!flow.auto_reply || !flow.auto_reply_text.trim()) {
    await repo.updateEntry(entry.id, { auto_reply_status: null, auto_reply_error: null });
    return { ok: true, message: "Auto reply is off for this flow." };
  }
  const tag = `@${entry.username || entry.igsid}`;
  const res = await logStep("comment:reply", trigger, entry.id, async () => {
    // The text is the owner's own default reply, rewritten in the owner's voice when voice samples are saved.
    const text = await voiceRewrite(flow.auto_reply_text);
    if (!isMock()) {
      const { token } = await igToken(flow.account_id);
      await igReplyToComment(token, commentId, text);
    }
    await repo.updateEntry(entry.id, { auto_reply_status: "ok", auto_reply_error: null, updated_at: nowIso() });
    return `Public reply posted under ${tag}'s comment: "${text}"`;
  });
  if (res.ok) {
    await logEvent("comment_reply", res.message);
    return { ok: true, message: res.message };
  }
  await repo.updateEntry(entry.id, { auto_reply_status: "error", auto_reply_error: res.error, updated_at: nowIso() });
  await logEvent("comment_reply", `Public reply FAILED for ${tag}: ${res.error}`);
  return { ok: false, message: res.error || "Comment reply failed." };
}

function newEntry(flow: DmFlow, igsid: string, username: string | null, mediaId: string | null, commentId: string | null, userActionIso: string | null): DmEntry {
  const now = nowIso();
  return {
    id: newId(), flow_id: flow.id, igsid, username, media_id: mediaId, comment_id: commentId, stage: "entered",
    follow_confirmed: false, follow_checks: 0, prompt_sent_at: null, last_user_action_at: userActionIso, link_sent_at: null,
    link_clicked_at: null, follow_up_sent_at: null, next_check_at: now, attempts: 0, last_error: null,
    auto_reply_status: null, auto_reply_error: null, created_at: now, updated_at: now,
  };
}

// ---------- webhook handlers ----------

export async function handleComment(evt: CommentEvent, trigger = "webhook"): Promise<void> {
  const repo = await getRepo();
  const acc = await repo.getAccount(evt.accountId);
  if (!acc || acc.provider !== "instagram" || evt.igsid === acc.platform_id) return; // unknown account, or the owner's own comment
  const flow = await findFlowForComment(acc.id, evt.mediaId, evt.text);
  if (!flow) {
    await logEvent("comment", `Comment from @${evt.username || evt.igsid} on ${acc.handle} did not match any active flow.`);
    return;
  }
  const existing = await repo.findEntry(flow.id, evt.igsid, evt.mediaId);
  if (existing) {
    await logEvent("comment", `Duplicate ignored: @${evt.username || evt.igsid} already entered "${flow.name}" from this post.`);
    return;
  }
  const entry = newEntry(flow, evt.igsid, evt.username, evt.mediaId, evt.commentId, null);
  await repo.addEntry(entry);
  await logEvent("comment", `@${evt.username || evt.igsid} commented "${evt.text.slice(0, 80)}" on ${acc.handle}. Flow "${flow.name}" matched.`);
  const res = await runEntryStep("dm:comment", trigger, entry.id, () => deliverPrompt(entry, flow, { commentId: evt.commentId }));
  if (res.ok) {
    await logEvent("dm", res.message);
    // The DM went out. Now reply under the comment in the owner's voice, without asking.
    const rep = await replyUnderComment(entry, flow, evt.commentId, trigger);
    if (rep.ok) await logEvent("dm", rep.message);
  } else {
    await logEvent("dm", `Prompt DM failed: ${res.message}. No public reply was posted, because the DM with the link did not go out.`);
  }
}

async function handleStory(evt: MessageEvent, trigger: string): Promise<void> {
  const repo = await getRepo();
  const acc = await repo.getAccount(evt.accountId);
  if (!acc) return;
  const flows = (await repo.listFlows()).filter((f) => f.enabled && f.account_id === acc.id && f.trigger_type === "story_reply");
  const flow = flows[0];
  if (!flow) {
    await logEvent("story_reply", `Story reply from @${evt.username || evt.igsid} on ${acc.handle} ignored: no Story reply flow is on.`);
    return;
  }
  const storyKey = `story:${evt.storyId || "unknown"}`;
  const existing = await repo.findEntry(flow.id, evt.igsid, storyKey);
  if (existing) {
    await repo.updateEntry(existing.id, { last_user_action_at: nowIso(), updated_at: nowIso() });
    await logEvent("story_reply", `Duplicate Story reply from @${evt.username || evt.igsid} ignored.`);
    return;
  }
  const entry = newEntry(flow, evt.igsid, evt.username || null, storyKey, null, nowIso());
  await repo.addEntry(entry);
  await logEvent("story_reply", `@${evt.username || evt.igsid} replied to a Story on ${acc.handle}. Flow "${flow.name}" matched.`);
  const res = await runEntryStep("dm:story", trigger, entry.id, () => deliverPrompt(entry, flow, { commentId: null }));
  await logEvent("dm", res.ok ? res.message : `Prompt DM failed: ${res.message}`);
}

async function handleDmText(evt: MessageEvent, trigger: string): Promise<void> {
  const repo = await getRepo();
  const acc = await repo.getAccount(evt.accountId);
  if (!acc) return;
  const text = (evt.text || "").trim();
  if (!text) return;

  // 1. Code word for an entry that is waiting for it (flow on this account only)
  const flows = await repo.listFlows();
  const mine = new Map(flows.filter((f) => f.account_id === acc.id).map((f) => [f.id, f]));
  const entries = (await repo.listEntries({ limit: 500 })).filter((e) => e.igsid === evt.igsid && e.stage === "awaiting_code" && mine.has(e.flow_id));
  for (const e of entries) {
    const flow = mine.get(e.flow_id)!;
    const isCode = text.toLowerCase() === flow.code_word.trim().toLowerCase();
    if (isCode) {
      await repo.updateEntry(e.id, { last_user_action_at: nowIso(), updated_at: nowIso() });
      await logEvent("code_reply", `@${evt.username || e.username || evt.igsid} replied ${flow.code_word}. Running the real follow check.`);
      const fresh = (await repo.getEntry(e.id))!;
      await runEntryStep("dm:follow_check", trigger, fresh.id, () => performFollowCheck(fresh, flow, { commentId: null }));
    } else {
      await repo.updateEntry(e.id, { last_user_action_at: nowIso(), updated_at: nowIso() });
    }
  }

  // 2. DM keyword flow
  const flow = await findFlowForDm(acc.id, text);
  if (!flow) {
    await logEvent("message", `DM from @${evt.username || evt.igsid} matched no flow.`);
    return;
  }
  const existing = await repo.findEntry(flow.id, evt.igsid, null);
  if (existing) {
    await repo.updateEntry(existing.id, { last_user_action_at: nowIso(), updated_at: nowIso() });
    await logEvent("message", `DM from @${evt.username || evt.igsid} matched "${flow.name}", but this person already entered it. Ignored.`);
    return;
  }
  const entry = newEntry(flow, evt.igsid, evt.username || null, null, null, nowIso());
  await repo.addEntry(entry);
  await logEvent("message", `@${evt.username || evt.igsid} sent "${text.slice(0, 60)}". Flow "${flow.name}" matched.`);
  const res = await runEntryStep("dm:keyword", trigger, entry.id, () => deliverPrompt(entry, flow, { commentId: null }));
  await logEvent("dm", res.ok ? res.message : `DM failed: ${res.message}`);
}

async function handlePostback(evt: MessageEvent, trigger: string): Promise<void> {
  const repo = await getRepo();
  if (evt.postbackPayload !== "FOLLOW_CONFIRM") return;
  const flows = await repo.listFlows();
  const mine = new Map(flows.filter((f) => f.account_id === evt.accountId).map((f) => [f.id, f]));
  const entries = (await repo.listEntries({ limit: 500 })).filter((e) => e.igsid === evt.igsid && ["awaiting_follow", "awaiting_code"].includes(e.stage) && mine.has(e.flow_id));
  if (!entries.length) {
    await logEvent("postback", `Button tap from @${evt.username || evt.igsid} ignored: no open entry is waiting for a follow check.`);
    return;
  }
  for (const e of entries) {
    const flow = mine.get(e.flow_id)!;
    await repo.updateEntry(e.id, { last_user_action_at: nowIso(), updated_at: nowIso() });
    await logEvent("postback", `@${evt.username || e.username || evt.igsid} tapped "${flow.confirm_button_label}". Running the real follow check.`);
    const fresh = (await repo.getEntry(e.id))!;
    await runEntryStep("dm:follow_check", trigger, fresh.id, () => performFollowCheck(fresh, flow, { commentId: null }));
  }
}

/** Entry point for parsed Instagram webhook events. */
export async function handleMessage(evt: MessageEvent, trigger = "webhook"): Promise<void> {
  if (evt.postbackPayload) { await handlePostback(evt, trigger); return; }
  if (evt.storyId) { await handleStory(evt, trigger); return; }
  await handleDmText(evt, trigger);
}

export async function handleLinkClick(entryId: string): Promise<void> {
  const repo = await getRepo();
  const e = await repo.getEntry(entryId);
  if (!e) return;
  if (!e.link_clicked_at) {
    await repo.updateEntry(entryId, { link_clicked_at: nowIso(), stage: e.link_sent_at ? "completed" : e.stage, updated_at: nowIso() });
    await logEvent("link_clicked", `@${e.username || e.igsid} clicked the link.`);
  }
}

// ---------- retries, follow-ups ----------

export async function processDueEntries(trigger: string, limit = 5): Promise<string> {
  const repo = await getRepo();
  const due = await repo.claimDueEntries(nowIso(), limit);
  if (!due.length) return "0 follow checks or follow-ups due";
  const notes: string[] = [];
  for (const entry of due) {
    const flow = await repo.getFlow(entry.flow_id);
    if (!flow) { await repo.updateEntry(entry.id, { next_check_at: null }); continue; }
    const via = { commentId: entry.comment_id };

    if (entry.stage === "entered") {
      const base = (await repo.getEntry(entry.id))!;
      const res = await runEntryStep("dm:retry", trigger, entry.id, () => deliverPrompt(base, flow, via));
      notes.push(res.ok ? res.message : `prompt retry failed for @${entry.username || entry.igsid}: ${res.message}`);
      continue;
    }
    if (entry.stage === "awaiting_follow") {
      const base = (await repo.getEntry(entry.id))!;
      const res = await runEntryStep("dm:follow_check", trigger, entry.id, () => performFollowCheck(base, flow, { commentId: null }));
      notes.push(res.ok ? res.message : `follow check failed for @${entry.username || entry.igsid}: ${res.message}`);
      continue;
    }
    if (entry.stage === "follow_confirmed") {
      const base = (await repo.getEntry(entry.id))!;
      const res = await runEntryStep("dm:retry", trigger, entry.id, () => deliverLink(base, flow, via));
      notes.push(res.ok ? res.message : `link retry failed for @${entry.username || entry.igsid}: ${res.message}`);
      continue;
    }
    if (entry.stage === "link_sent") {
      if (entry.link_clicked_at || entry.follow_up_sent_at || !flow.follow_up || !flow.follow_up_text.trim() || !entry.last_user_action_at) {
        await repo.updateEntry(entry.id, { next_check_at: null });
        continue;
      }
      const action = new Date(entry.last_user_action_at).getTime();
      const dueAt = action + Math.max(1, flow.follow_up_delay_minutes) * 60_000;
      const windowEnd = action + 24 * 3600_000 - 5 * 60_000;
      if (Date.now() < dueAt) {
        await repo.updateEntry(entry.id, { next_check_at: new Date(dueAt).toISOString() });
        continue;
      }
      if (Date.now() <= windowEnd) {
        const res = await logStep("dm:follow_up", trigger, entry.id, async () => {
          const text = wrapLinks(flow.follow_up_text, entry.id).slice(0, 1000);
          await sendRecorded(flow, entry, "follow_up", { text }, { commentId: null });
          await repo.updateEntry(entry.id, { follow_up_sent_at: nowIso(), next_check_at: null, updated_at: nowIso() });
          return `Follow-up reminder sent to @${entry.username || entry.igsid} inside the 24 hour window.`;
        });
        notes.push(res.message);
        if (!res.ok) await repo.updateEntry(entry.id, { next_check_at: new Date(Date.now() + 10 * 60_000).toISOString(), last_error: res.error });
      } else {
        await repo.updateEntry(entry.id, { next_check_at: null, updated_at: nowIso() });
        const id = await startRun("dm:follow_up", trigger, entry.id, "Follow-up skipped: the 24 hour reply window closed.");
        await finishRun(id, "skipped", `Follow-up skipped for @${entry.username || entry.igsid}: the 24 hour reply window closed.`);
        await logEvent("follow_up", `Follow-up skipped for @${entry.username || entry.igsid}: the 24 hour reply window closed.`);
      }
      continue;
    }
    await repo.updateEntry(entry.id, { next_check_at: null });
  }
  return notes.join(" | ");
}

export interface DmFlowStats {
  flow_id: string; entered: number; prompt_sent: number; follow_confirmed: number; got_link: number; clicked: number; failed: number; in_progress: number; auto_replied: number; auto_reply_failed: number;
}

export async function dmStats(flowId?: string): Promise<DmFlowStats[]> {
  const repo = await getRepo();
  const flows = (await repo.listFlows()).filter((f) => !flowId || f.id === flowId);
  const entries = await repo.listEntries({ limit: 2000 });
  return flows.map((f) => {
    const mine = entries.filter((e) => e.flow_id === f.id);
    return {
      flow_id: f.id, entered: mine.length,
      prompt_sent: mine.filter((e) => e.prompt_sent_at || e.link_sent_at).length,
      follow_confirmed: mine.filter((e) => e.follow_confirmed).length,
      got_link: mine.filter((e) => e.link_sent_at).length,
      clicked: mine.filter((e) => e.link_clicked_at).length,
      failed: mine.filter((e) => e.stage === "failed").length,
      in_progress: mine.filter((e) => !["completed", "failed"].includes(e.stage) || (e.link_sent_at && !e.link_clicked_at)).length,
      auto_replied: mine.filter((e) => e.auto_reply_status === "ok").length,
      auto_reply_failed: mine.filter((e) => e.auto_reply_status === "error").length,
    };
  });
}
