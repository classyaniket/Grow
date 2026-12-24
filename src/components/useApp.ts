"use client";

import { useCallback, useEffect, useState } from "react";

export interface AppState {
  mock: boolean;
  now: string;
  accounts: Array<Record<string, any>>;
  videos: Array<Record<string, any>>;
  posters: Record<string, string>;
  settings: { voice_samples: string; banned_words: string[]; old_reply_cap: number; moderation: boolean };
  oldReplyToday: { day: string; used: number; cap: number };
  cloud: { credits_used: number; credits_limit: number; storage_gb: number | null; bandwidth_gb: number | null; transformations: number | null; fetched_at: string } | null;
  posts: Array<Record<string, any>>;
  flows: Array<Record<string, any>>;
  flowStats: Array<Record<string, any>>;
  entries: Array<Record<string, any>>;
  messages: Array<Record<string, any>>;
  events: Array<Record<string, any>>;
  runs: Array<Record<string, any>>;
  reports: Array<Record<string, any>>;
  comments: Array<Record<string, any>>;
  videoStats: Array<Record<string, any>>;
  accountStats: Array<Record<string, any>>;
  heartbeats: Array<Record<string, any>>;
  health: any;
  counts: { videos: number; runs: number; dmEntries: number; comments: number; posts: number };
  usage: Array<{ label: string; value: string; pct: number | null }>;
  services: Array<{ name: string; use: string; free_limit: string; watch: string; where: string }>;
  mcp: { url: string; oauth: boolean; passphrase_set: boolean; static_token_set: boolean };
  setup: Record<string, any>;
}

export function useApp() {
  const [state, setState] = useState<AppState | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [flash, setFlash] = useState<{ text: string; bad?: boolean } | null>(null);

  const load = useCallback(async () => {
    try {
      const r = await fetch("/api/state", { cache: "no-store" });
      if (r.status === 401) {
        window.location.href = "/login";
        return;
      }
      if (!r.ok) {
        setLoadError(`Could not load app data (HTTP ${r.status}).`);
        return;
      }
      setLoadError(null);
      setState(await r.json());
    } catch (e) {
      setLoadError(e instanceof Error ? e.message : "Network error");
    }
  }, []);

  useEffect(() => {
    load();
    const t = setInterval(load, 20000);
    return () => clearInterval(t);
  }, [load]);

  /** POST JSON to an API route, show the returned message, then reload state. */
  const act = useCallback(async (url: string, body: Record<string, unknown> = {}, okMsg?: string, method = "POST") => {
    setBusy(url + JSON.stringify(body).slice(0, 40));
    setFlash(null);
    try {
      const r = await fetch(url, { method, headers: { "content-type": "application/json" }, body: method === "GET" ? undefined : JSON.stringify(body) });
      const data = await r.json().catch(() => ({}));
      await load();
      if (!r.ok) {
        setFlash({ text: String(data.error || data.message || `Error ${r.status}`), bad: true });
        return null;
      }
      setFlash({ text: String(data.message || data.summary || okMsg || "Done.") });
      return data;
    } catch (e) {
      setFlash({ text: e instanceof Error ? e.message : "Network error", bad: true });
      return null;
    } finally {
      setBusy(null);
    }
  }, [load]);

  return { state, loadError, busy, flash, setFlash, act, load };
}
