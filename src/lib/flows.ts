import { getRepo } from "./repo";
import { newId } from "./crypto";
import { DEFAULT_AUTO_REPLY } from "./settings";
import type { DmFlow, TriggerType } from "./types";

export const TRIGGER_TYPES: TriggerType[] = ["any_post", "next_post", "specific_post", "story_reply", "dm_keyword"];

export const TRIGGER_LABEL: Record<TriggerType, string> = {
  any_post: "Comment on any post or Reel",
  next_post: "Comment on the next post or Reel",
  specific_post: "Comment on one specific post or Reel",
  story_reply: "Reply to a Story",
  dm_keyword: "Keyword in a DM",
};

export interface FlowInput {
  account_id?: string;
  name?: string;
  enabled?: boolean;
  trigger_type?: string;
  media_id?: string | null;
  keywords?: string[] | string;
  match_any?: boolean;
  whole_word?: boolean;
  prompt_text?: string;
  visit_button_label?: string;
  confirm_button_label?: string;
  gate?: boolean;
  link_text?: string;
  code_word?: string;
  follow_up?: boolean;
  follow_up_text?: string;
  follow_up_delay_minutes?: number;
  auto_reply?: boolean;
  auto_reply_text?: string;
}

function parseKeywords(v: string[] | string | undefined): string[] {
  if (Array.isArray(v)) return v.map((k) => String(k).trim().toLowerCase()).filter(Boolean).slice(0, 30);
  if (typeof v === "string") return v.split(/[\n,]+/).map((k) => k.trim().toLowerCase()).filter(Boolean).slice(0, 30);
  return [];
}

export function sanitizePatch(input: FlowInput): Partial<DmFlow> {
  const p: Partial<DmFlow> = {};
  if (input.account_id !== undefined) p.account_id = String(input.account_id);
  if (input.name !== undefined) p.name = String(input.name).slice(0, 120) || "Untitled flow";
  if (input.enabled !== undefined) p.enabled = Boolean(input.enabled);
  if (input.trigger_type !== undefined) {
    if (!TRIGGER_TYPES.includes(input.trigger_type as TriggerType)) throw new Error(`trigger_type must be one of: ${TRIGGER_TYPES.join(", ")}`);
    p.trigger_type = input.trigger_type as TriggerType;
  }
  if (input.media_id !== undefined) p.media_id = input.media_id ? String(input.media_id) : null;
  if (input.keywords !== undefined) p.keywords = parseKeywords(input.keywords);
  if (input.match_any !== undefined) p.match_any = Boolean(input.match_any);
  if (input.whole_word !== undefined) p.whole_word = Boolean(input.whole_word);
  if (input.prompt_text !== undefined) p.prompt_text = String(input.prompt_text).slice(0, 950);
  if (input.visit_button_label !== undefined) p.visit_button_label = String(input.visit_button_label).slice(0, 20) || "Visit profile";
  if (input.confirm_button_label !== undefined) p.confirm_button_label = String(input.confirm_button_label).slice(0, 20) || "I'm following";
  if (input.gate !== undefined) p.gate = Boolean(input.gate);
  if (input.link_text !== undefined) p.link_text = String(input.link_text).slice(0, 1000);
  if (input.code_word !== undefined) p.code_word = String(input.code_word).trim().slice(0, 24) || "DONE";
  if (input.follow_up !== undefined) p.follow_up = Boolean(input.follow_up);
  if (input.follow_up_text !== undefined) p.follow_up_text = String(input.follow_up_text).slice(0, 1000);
  if (input.follow_up_delay_minutes !== undefined) {
    const n = Number(input.follow_up_delay_minutes);
    p.follow_up_delay_minutes = Math.min(Math.max(isNaN(n) ? 1200 : Math.round(n), 1), 1400);
  }
  if (input.auto_reply !== undefined) p.auto_reply = Boolean(input.auto_reply);
  if (input.auto_reply_text !== undefined) p.auto_reply_text = String(input.auto_reply_text).slice(0, 300) || DEFAULT_AUTO_REPLY;
  return p;
}

export function validateFlow(flow: Pick<DmFlow, "trigger_type" | "match_any" | "keywords" | "link_text" | "gate" | "prompt_text">): string[] {
  const problems: string[] = [];
  if (!TRIGGER_TYPES.includes(flow.trigger_type)) problems.push("Pick a valid trigger.");
  if (!flow.match_any && flow.keywords.length === 0) problems.push("Add at least one keyword, or turn on 'any comment / any DM'.");
  if (flow.match_any && flow.trigger_type === "dm_keyword") problems.push("A DM keyword flow needs at least one keyword. Turn off 'any DM'.");
  if (!flow.link_text.trim()) problems.push("Add the link message text.");
  if (flow.gate && !flow.prompt_text.trim()) problems.push("Add the prompt text for the follow gate.");
  return problems;
}

async function resolveIgAccount(accountId: string | undefined): Promise<string> {
  const repo = await getRepo();
  const accounts = await repo.listAccounts();
  if (accountId) {
    const acc = accounts.find((a) => a.id === accountId);
    if (!acc || acc.provider !== "instagram") throw new Error("Pick an Instagram account for this flow.");
    return acc.id;
  }
  const ig = accounts.find((a) => a.provider === "instagram" && a.status === "connected");
  if (!ig) throw new Error("Connect an Instagram account first (More → Connections).");
  return ig.id;
}

export async function createFlow(input: FlowInput): Promise<DmFlow> {
  const repo = await getRepo();
  const now = new Date().toISOString();
  const patch = sanitizePatch(input);
  const flow: DmFlow = {
    id: newId(), account_id: await resolveIgAccount(input.account_id), name: "New flow", enabled: false, trigger_type: "any_post", media_id: null, keywords: [],
    match_any: false, whole_word: true,
    prompt_text: "Hi! I have a free guide for you. Follow my account first, then tap the button below.",
    visit_button_label: "Visit profile", confirm_button_label: "I'm following", gate: true,
    link_text: "", code_word: "DONE", follow_up: true, follow_up_text: "Just checking in. Here is your link again.",
    follow_up_delay_minutes: 1200, auto_reply: true, auto_reply_text: DEFAULT_AUTO_REPLY,
    created_at: now, updated_at: now, ...patch,
  };
  const problems = validateFlow(flow);
  if (problems.length) throw new Error(problems.join(" "));
  await repo.addFlow(flow);
  return flow;
}

export async function updateFlow(id: string, input: FlowInput): Promise<DmFlow> {
  const repo = await getRepo();
  const current = await repo.getFlow(id);
  if (!current) throw new Error("Flow not found.");
  const patch = sanitizePatch(input);
  if (input.account_id !== undefined) patch.account_id = await resolveIgAccount(input.account_id);
  const merged = { ...current, ...patch };
  // When the next-post flow is turned on, forget the old locked post and wait for a new one.
  if (input.trigger_type === "next_post" && input.enabled === true) merged.media_id = null;
  if (input.media_id === null) merged.media_id = null;
  const problems = validateFlow(merged);
  if (problems.length) throw new Error(problems.join(" "));
  await repo.updateFlow(id, { ...patch, ...(merged.media_id !== current.media_id ? { media_id: merged.media_id } : {}), updated_at: new Date().toISOString() });
  return (await repo.getFlow(id))!;
}
