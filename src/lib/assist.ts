import crypto from "node:crypto";
import { getRepo } from "./repo";
import { isMock, newId } from "./crypto";
import { geminiGenerate } from "./gemini";
import { errText, logStep } from "./runs";
import { getOldReplyCount, bumpOldReplyCount, getSettings } from "./settings";
import { igHideComment, igReplyToComment, igToken } from "./instagram";
import { ytReplyToComment, ytToken } from "./youtube";
import type { CommentRow } from "./types";

const nowIso = () => new Date().toISOString();
const today = () => new Date().toISOString().slice(0, 10);

const VOICE_RULES = [
  "Write like the creator writes in their own replies: short, casual, human, 1 sentence.",
  "Use the same language and tone as the samples (for example Hindi written in Latin letters, English, or a mix).",
  "No em dashes. No hashtags. No emoji unless the samples use them. At most one emoji.",
  "Never use AI phrases such as 'As an AI', 'I hope this helps', 'Absolutely', 'Great question', 'Feel free to'.",
  "Return only the reply text. No quotes, no explanation.",
].join(" ");

function cleanVoiceText(s: string): string {
  let t = s.replace(/[\u2014\u2013]/g, ",").replace(/^["'\s]+|["'\s]+$/g, "").split("\n")[0].trim();
  t = t.replace(/\b(as an ai|i hope this helps|absolutely|great question|feel free to)\b/gi, "").replace(/\s{2,}/g, " ").trim();
  if (t.length > 220) t = t.slice(0, 217).trimEnd() + "...";
  return t;
}

function samplesBlock(samples: string): string {
  const lines = samples.split("\n").map((l) => l.trim()).filter(Boolean).slice(0, 12);
  return lines.length ? `Here are real replies the creator wrote. Copy this style:\n${lines.map((l) => `- ${l}`).join("\n")}\n\n` : "No samples were given. Use a simple, warm, casual creator tone.\n\n";
}

/** Rewrite a fixed reply text in the owner's voice. Without voice samples, returns the text as written. */
export async function voiceRewrite(baseText: string): Promise<string> {
  const settings = await getSettings();
  const base = baseText.trim();
  if (!settings.voice_samples.trim() || isMock()) return base;
  const repo = await getRepo();
  const key = "voice:" + crypto.createHash("sha1").update(settings.voice_samples + "||" + base).digest("hex").slice(0, 24);
  const hit = await repo.getKV<string>(key);
  if (hit) return hit;
  try {
    const res = await geminiGenerate({
      system: "You rewrite one short social media reply in a creator's own voice. " + VOICE_RULES,
      prompt: `${samplesBlock(settings.voice_samples)}Rewrite this reply in the creator's voice. Keep the same meaning and language.\nReply: ${base}`,
      model: process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite",
      mockFallback: base, maxTokens: 120,
    });
    const out = cleanVoiceText(res.text) || base;
    if (!res.mock) await repo.setKV(key, out);
    return out;
  } catch {
    // Gemini failed (quota, network). Use the owner's own text instead of inventing one.
    return base;
  }
}

/** Write a fresh reply to a comment in the owner's voice. */
export async function voiceReply(commentText: string): Promise<string> {
  const settings = await getSettings();
  const fallback = "thank you so much, glad you liked it!";
  if (isMock()) return "thank you so much, glad you liked it!";
  try {
    const res = await geminiGenerate({
      system: "You write a public reply to a comment on a creator's post. " + VOICE_RULES,
      prompt: `${samplesBlock(settings.voice_samples)}Comment from a viewer: "${commentText.replace(/\s+/g, " ").slice(0, 300)}"\nWrite one short public reply in the creator's voice.`,
      model: process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite",
      mockFallback: fallback, maxTokens: 120,
    });
    return cleanVoiceText(res.text) || fallback;
  } catch {
    return fallback;
  }
}

/** Optional helper: Gemini writes a caption or description. Never called automatically and never overwrites owner text. */
export async function suggestCaption(input: { title: string; description?: string; platform: string; notes?: string }): Promise<string> {
  const settings = await getSettings();
  const fallback = `Mock caption for "${input.title}": ${input.description || "Save this for later."}`;
  const res = await geminiGenerate({
    system: "You help one creator write a social media caption. Short, clear, human. No em dashes. " + VOICE_RULES.replace("Return only the reply text. No quotes, no explanation.", "Return only the caption text."),
    prompt: `${samplesBlock(settings.voice_samples)}Platform: ${input.platform === "youtube" ? "YouTube (title + description)" : "Instagram Reel caption"}.\nVideo title: ${input.title}\nVideo notes: ${input.description || "(none)"}\nExtra notes from the creator: ${input.notes || "(none)"}\nWrite the caption.`,
    model: process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite",
    mockFallback: fallback, maxTokens: 300,
  });
  return res.text.trim();
}

// ---------- comment moderation (banned words + Gemini spam/abuse) ----------

const SPAM_HINTS = ["buy", "cheap followers", "free followers", "free gems", "check my page", "check my bio", "dm me for", "promo", "onlyfans", "crypto", "investment", "giveaway winner", "click here"];

function mockFlag(text: string): { action: "ok" | "spam" | "abuse"; reason: string } {
  const t = text.toLowerCase();
  if (SPAM_HINTS.some((h) => t.includes(h))) return { action: "spam", reason: "Looks like spam or promotion (mock demo rule)." };
  return { action: "ok", reason: "" };
}

async function hideOnPlatform(c: CommentRow, reason: string): Promise<void> {
  if (isMock()) return;
  if (!c.account_id) throw new Error("This comment has no Instagram account linked, so it cannot be hidden on Instagram.");
  if (c.platform === "instagram") {
    const { token } = await igToken(c.account_id);
    await igHideComment(token, c.external_id, true);
    return;
  }
  throw new Error("YouTube comments cannot be hidden through the YouTube Data API. Only Instagram comments can be hidden.");
}

async function logEvent(type: string, summary: string): Promise<void> {
  const repo = await getRepo();
  await repo.addDmEvent({ id: newId(), type, summary, created_at: nowIso() });
}

async function flagWithGemini(batch: CommentRow[]): Promise<Map<string, { action: "ok" | "spam" | "abuse"; reason: string }>> {
  const out = new Map<string, { action: "ok" | "spam" | "abuse"; reason: string }>();
  if (isMock()) {
    for (const c of batch) out.set(c.id, mockFlag(c.text));
    return out;
  }
  const list = batch.map((c, i) => `${i + 1}. @${c.author}: ${c.text.replace(/\s+/g, " ").slice(0, 240)}`).join("\n");
  const res = await geminiGenerate({
    system: "You are a comment moderator for one creator. Flag only clear spam or abuse. Normal criticism, questions and short comments are ok. Reply with JSON only.",
    prompt: `Read these comments and reply with a JSON array. One object per comment: {"i": number, "action": "ok" | "spam" | "abuse", "reason": "short reason"}.\n\n${list}`,
    model: process.env.GEMINI_MODEL_FAST || "gemini-3.5-flash-lite",
    mockFallback: "[]", maxTokens: 900,
  });
  const raw = res.text;
  const start = raw.indexOf("[");
  const end = raw.lastIndexOf("]");
  if (start < 0 || end <= start) throw new Error("Gemini did not return a usable moderation list.");
  const arr = JSON.parse(raw.slice(start, end + 1)) as { i: number; action: string; reason?: string }[];
  for (const item of arr) {
    const c = batch[Number(item.i) - 1];
    if (!c) continue;
    const action = item.action === "spam" || item.action === "abuse" ? item.action : "ok";
    out.set(c.id, { action, reason: String(item.reason || (action === "ok" ? "" : `Gemini flagged ${action}.`)).slice(0, 160) });
  }
  return out;
}

/** Check new comments: banned words first, then Gemini spam/abuse in one batch call. Hides and logs each hide. */
export async function runModeration(trigger: string, limit = 40): Promise<{ ok: boolean; message: string; error: string | null }> {
  const settings = await getSettings();
  if (!settings.moderation) return { ok: true, message: "Moderation is off in More settings.", error: null };
  return logStep("comment:moderation", trigger, null, async () => {
    const repo = await getRepo();
    const all = await repo.listComments({ limit: 500 });
    const unchecked = all.filter((c) => !c.moderated_at && !c.hidden_at).slice(0, limit);
    if (!unchecked.length) return "0 new comments to check.";

    let hidden = 0;
    let checked = 0;
    const errors: string[] = [];
    const geminiBatch: CommentRow[] = [];

    // 1. Banned words (no AI call needed)
    for (const c of unchecked) {
      const text = c.text.toLowerCase();
      const hit = settings.banned_words.find((w) => w && text.includes(w));
      if (hit) {
        try {
          await hideOnPlatform(c, `Banned word: "${hit}"`);
          await repo.updateComment(c.id, { hidden_at: nowIso(), hide_reason: `Banned word: "${hit}"`, moderated_at: nowIso() });
          await logEvent("moderation", `Hidden @${c.author}'s comment on ${c.video_id || "a post"}: banned word "${hit}".`);
          await repo.addRun({ id: newId(), kind: "comment:hide", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "ok", message: `Hidden @${c.author}'s comment: banned word "${hit}".`, error: null });
          hidden++; checked++;
        } catch (e) {
          errors.push(`@${c.author}: ${errText(e)}`);
          await logEvent("moderation", `Could not hide @${c.author}'s comment (banned word "${hit}"): ${errText(e)}`);
          await repo.addRun({ id: newId(), kind: "comment:hide", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "error", message: `Hide failed for @${c.author}'s comment.`, error: errText(e) });
        }
      } else if (c.platform === "instagram") {
        geminiBatch.push(c);
      } else {
        // YouTube comments cannot be hidden through the API. Mark them checked.
        await repo.updateComment(c.id, { moderated_at: nowIso() });
        checked++;
      }
    }

    // 2. Gemini for Instagram comments (Instagram is the only platform that allows hiding)
    for (let i = 0; i < geminiBatch.length; i += 25) {
      const chunk = geminiBatch.slice(i, i + 25);
      let flags: Map<string, { action: "ok" | "spam" | "abuse"; reason: string }>;
      try {
        flags = await flagWithGemini(chunk);
      } catch (e) {
        errors.push(errText(e));
        continue;
      }
      for (const c of chunk) {
        const f = flags.get(c.id) || { action: "ok" as const, reason: "" };
        if (f.action === "ok") {
          await repo.updateComment(c.id, { moderated_at: nowIso() });
          checked++;
          continue;
        }
        const reason = f.action === "abuse" ? `Gemini flagged abuse: ${f.reason}` : `Gemini flagged spam: ${f.reason}`;
        try {
          await hideOnPlatform(c, reason);
          await repo.updateComment(c.id, { hidden_at: nowIso(), hide_reason: reason, moderated_at: nowIso() });
          await logEvent("moderation", `Hidden @${c.author}'s comment on ${c.video_id || "a post"}: ${reason}`);
          await repo.addRun({ id: newId(), kind: "comment:hide", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "ok", message: `Hidden @${c.author}'s comment: ${reason}`, error: null });
          hidden++; checked++;
        } catch (e) {
          errors.push(`@${c.author}: ${errText(e)}`);
          await logEvent("moderation", `Could not hide @${c.author}'s comment (${reason}): ${errText(e)}`);
          await repo.addRun({ id: newId(), kind: "comment:hide", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "error", message: `Hide failed for @${c.author}'s comment.`, error: errText(e) });
        }
      }
    }

    const summary = `Checked ${checked} comment(s). Hidden: ${hidden}. ${errors.length ? `Failed: ${errors.length}. First error: ${errors[0]}` : ""}`.trim();
    if (errors.length && !hidden) throw new Error(summary);
    return summary;
  });
}

/** Show a hidden comment again (undo one hide). */
export async function unhideComment(commentId: string): Promise<string> {
  const repo = await getRepo();
  const c = await repo.getComment(commentId);
  if (!c) throw new Error("Comment not found.");
  if (!c.hidden_at) return "This comment is not hidden.";
  if (c.platform !== "instagram") throw new Error("Only Instagram comments can be shown again through the app.");
  return logStep("comment:unhide", "manual", c.id, async () => {
    if (!isMock()) {
      if (!c.account_id) throw new Error("This comment has no Instagram account linked.");
      const { token } = await igToken(c.account_id);
      await igHideComment(token, c.external_id, false);
    }
    await repo.updateComment(c.id, { hidden_at: null, hide_reason: null });
    await logEvent("moderation", `Unhid @${c.author}'s comment.`);
    return `@${c.author}'s comment is visible again.`;
  }).then((r) => {
    if (!r.ok) throw new Error(r.error || "Unhide failed.");
    return r.message;
  });
}

// ---------- reply to old comments (older than 7 days, no reply yet) ----------

/** Answer old comments once each, in the owner's voice, with a daily cap. */
export async function replyOldComments(trigger: string, perRun = 8): Promise<{ ok: boolean; message: string; error: string | null }> {
  const settings = await getSettings();
  const day = today();
  const used = await getOldReplyCount(day);
  const remaining = Math.max(0, settings.old_reply_cap - used);
  return logStep("comment:old_replies", trigger, null, async () => {
    const repo = await getRepo();
    if (remaining <= 0) return `Daily cap reached: ${used} of ${settings.old_reply_cap} replies today. Try again tomorrow (the count resets at midnight UTC).`;
    const accounts = (await repo.listAccounts()).filter((a) => a.status === "connected");
    const cutoff = new Date(Date.now() - 7 * 86400_000).toISOString();
    const all = await repo.listComments({ limit: 500 });
    const candidates = all.filter((c) =>
      !c.replied_at && !c.hidden_at && c.published_at < cutoff && c.account_id &&
      accounts.some((a) => a.id === c.account_id && a.provider === c.platform) &&
      !accounts.some((a) => a.id === c.account_id && a.handle.toLowerCase() === c.author.toLowerCase()),
    ).slice(0, Math.min(remaining, perRun));
    if (!candidates.length) return `No old comments need a reply (daily cap: ${used}/${settings.old_reply_cap} used today).`;

    let sent = 0;
    const errors: string[] = [];
    for (const c of candidates) {
      try {
        const text = await voiceReply(c.text);
        if (!isMock()) {
          if (c.platform === "instagram") {
            const { token } = await igToken(c.account_id!);
            await igReplyToComment(token, c.external_id, text);
          } else {
            const token = await ytToken(c.account_id!);
            await ytReplyToComment(token, c.external_id, text);
          }
        }
        await repo.updateComment(c.id, { replied_at: nowIso(), reply_text: text });
        await bumpOldReplyCount(day, 1);
        await repo.addRun({ id: newId(), kind: "comment:old_reply", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "ok", message: `Replied to @${c.author}'s old comment: "${text}"`, error: null });
        await logEvent("old_reply", `Replied to @${c.author}'s comment (older than 7 days): "${text}"`);
        sent++;
      } catch (e) {
        errors.push(`@${c.author}: ${errText(e)}`);
        await repo.addRun({ id: newId(), kind: "comment:old_reply", trigger, ref_id: c.id, started_at: nowIso(), finished_at: nowIso(), status: "error", message: `Reply failed for @${c.author}'s old comment.`, error: errText(e) });
        await logEvent("old_reply", `Reply FAILED for @${c.author}'s old comment: ${errText(e)}`);
      }
    }
    const summary = `Replied to ${sent} old comment(s). Daily cap: ${used + sent}/${settings.old_reply_cap}.${errors.length ? ` Failed: ${errors.length} (${errors[0]})` : ""}`;
    if (errors.length && sent === 0) throw new Error(summary);
    return summary;
  });
}
