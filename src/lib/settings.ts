import { getRepo } from "./repo";
import type { Settings } from "./types";

export const DEFAULT_SETTINGS: Settings = {
  voice_samples: "",
  banned_words: [],
  old_reply_cap: 20,
  moderation: true,
};

const KEY = "settings";

export async function getSettings(): Promise<Settings> {
  const repo = await getRepo();
  const saved = await repo.getKV<Partial<Settings>>(KEY);
  return {
    voice_samples: saved?.voice_samples ?? DEFAULT_SETTINGS.voice_samples,
    banned_words: Array.isArray(saved?.banned_words) ? saved!.banned_words : [],
    old_reply_cap: typeof saved?.old_reply_cap === "number" ? saved!.old_reply_cap : DEFAULT_SETTINGS.old_reply_cap,
    moderation: typeof saved?.moderation === "boolean" ? saved!.moderation : DEFAULT_SETTINGS.moderation,
  };
}

export async function saveSettings(patch: Partial<Settings>): Promise<Settings> {
  const repo = await getRepo();
  const cur = await getSettings();
  const next: Settings = {
    voice_samples: patch.voice_samples !== undefined ? String(patch.voice_samples).slice(0, 4000) : cur.voice_samples,
    banned_words: patch.banned_words !== undefined
      ? (Array.isArray(patch.banned_words) ? patch.banned_words : String(patch.banned_words).split(/[\n,]+/))
        .map((w) => String(w).trim().toLowerCase()).filter(Boolean).slice(0, 200)
      : cur.banned_words,
    old_reply_cap: patch.old_reply_cap !== undefined ? Math.min(Math.max(Math.round(Number(patch.old_reply_cap) || 0), 0), 100) : cur.old_reply_cap,
    moderation: patch.moderation !== undefined ? Boolean(patch.moderation) : cur.moderation,
  };
  await repo.setKV(KEY, next);
  return next;
}

/** Small helper: the default comment reply text when the owner has not changed it. */
export const DEFAULT_AUTO_REPLY = "link dm me bheja hai, dm check karo";

export async function getOldReplyCount(day: string): Promise<number> {
  const repo = await getRepo();
  const n = await repo.getKV<number>(`old_reply_count:${day}`);
  return typeof n === "number" ? n : 0;
}

export async function bumpOldReplyCount(day: string, by = 1): Promise<void> {
  const repo = await getRepo();
  await repo.setKV(`old_reply_count:${day}`, (await getOldReplyCount(day)) + by);
}
