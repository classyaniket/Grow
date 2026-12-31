"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { AppShell, useApp } from "@/components/AppShell";
import { Btn, Card, Empty, Field, Pill } from "@/components/ui";
import { fmtDateTime, timeAgo } from "@/lib/format";
import { MAX_ACCOUNTS_PER_PLATFORM } from "@/lib/types";

const STATUS_TONE: Record<string, "" | "ok" | "warn" | "bad" | "info"> = { ok: "ok", error: "bad", skipped: "", running: "info" };

function AccRow({ c, act, busy }: { c: any; act: any; busy: string | null }) {
  return (
    <div className="list-item">
      <div className="row between">
        <div className="grow">
          <div className="title">
            <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 99, background: c.color || "#888", marginRight: 6 }} />
            {c.name} <span className="hint">· {c.provider === "youtube" ? "YouTube" : "Instagram"}</span>
          </div>
          <div className="hint">{c.status === "connected" ? `@${c.handle} (${c.platform_id})` : `${c.status}${c.handle ? ` · @${c.handle}` : ""}`}{c.expires_at ? ` · token valid to ${fmtDateTime(c.expires_at)}` : ""}</div>
        </div>
        <Pill tone={c.status === "connected" ? "ok" : "warn"}>{c.status}</Pill>
      </div>
      {c.detail && <div className="hint" style={{ marginTop: 4 }}>{c.detail}</div>}
      <div className="row" style={{ marginTop: 8 }}>
        <Btn small tone="primary" href={`/api/connect/start?provider=${c.provider}`}>{c.status === "connected" ? "Reconnect" : "Connect again"}</Btn>
        {c.status === "connected" && <Btn small tone="danger" onClick={() => act("/api/connect/disconnect", { accountId: c.id }, "Disconnected. Saved tokens were deleted.")} disabled={Boolean(busy)}>Disconnect</Btn>}
      </div>
    </div>
  );
}

export default function MorePage() {
  const { state, act, busy, setFlash, load } = useApp();

  // Show the result of an OAuth redirect (?connected=youtube or ?connect_error=...).
  useEffect(() => {
    const q = new URLSearchParams(window.location.search);
    const connected = q.get("connected");
    const err = q.get("connect_error");
    const mockc = q.get("mock_connected");
    if (connected) { setFlash({ text: `${connected === "youtube" ? "YouTube" : "Instagram"} connected.` }); load(); }
    if (mockc) { setFlash({ text: `Mock mode: ${mockc} marked as connected. No real account was touched.` }); load(); }
    if (err) { setFlash({ text: `Connection failed: ${err}`, bad: true }); }
    if (connected || err || mockc) window.history.replaceState({}, "", "/more");
  }, [setFlash, load]);

  const setup = state?.setup || {};
  const checks: Array<[string, boolean | undefined, string]> = [
    ["App passphrase (APP_PASSPHRASE)", setup.app_passphrase, "Lets you log in on the phone."],
    ["Database (DATABASE_URL)", setup.database, "Stores logs, stats, comments, accounts and flows."],
    ["Cloudinary (CLOUDINARY_CLOUD_NAME / API_KEY / API_SECRET)", setup.cloudinary, "Stores your video files. Free plan, no card, 100 MB per video."],
    ["Gemini key (GEMINI_API_KEY)", setup.gemini, "Writes reports, voice replies, moderation flags and optional captions."],
    ["Google login (GOOGLE_CLIENT_ID / SECRET)", setup.google, "Needed to connect YouTube."],
    ["Meta app (IG_APP_ID / IG_APP_SECRET)", setup.meta, "Needed to connect Instagram and receive webhooks."],
    ["Scheduler secret (CRON_SECRET)", setup.cron_secret, "Protects the tick URL that cron-job.org calls."],
    ["Public app URL (APP_URL)", Boolean(setup.app_url), setup.app_url || "Set APP_URL in Vercel, for example https://your-app.vercel.app"],
  ];
  const accounts = state?.accounts || [];
  const yt = accounts.filter((a: any) => a.provider === "youtube");
  const ig = accounts.filter((a: any) => a.provider === "instagram");
  const connectedOf = (list: any[]) => list.filter((a: any) => a.status === "connected").length;

  return (
    <AppShell title="More">
      <Card title="Setup checklist">
        {checks.map(([label, ok, note]) => (
          <div className="row between" key={label} style={{ padding: "6px 0", alignItems: "flex-start" }}>
            <div className="grow">
              <div>{label}</div>
              <div className="hint">{note}</div>
            </div>
            <Pill tone={ok ? "ok" : "warn"}>{state?.mock ? "mock" : ok ? "set" : "missing"}</Pill>
          </div>
        ))}
        <p className="hint" style={{ marginTop: 8 }}>Step-by-step phone setup is in the file <span className="mono">SETUP-GUIDE.md</span> in the project.</p>
      </Card>

      <Card title={`Connections (${accounts.filter((a: any) => a.status === "connected").length} of 4 connected)`}>
        <p className="hint" style={{ marginBottom: 8 }}>Up to {MAX_ACCOUNTS_PER_PLATFORM} YouTube and {MAX_ACCOUNTS_PER_PLATFORM} Instagram accounts. Each account has its own tokens, name and colour. Pick the account when you upload, schedule or make a DM flow.</p>
        <h3>YouTube ({connectedOf(yt)} of {MAX_ACCOUNTS_PER_PLATFORM} connected)</h3>
        {yt.length === 0 && <Empty>No YouTube account yet.</Empty>}
        {yt.map((c: any) => <AccRow key={c.id} c={c} act={act} busy={busy} />)}
        {connectedOf(yt) < 2 && <div className="row" style={{ marginTop: 8 }}><Btn small tone="primary" href="/api/connect/start?provider=youtube">Connect YouTube</Btn></div>}

        <div className="divider" />
        <h3>Instagram ({connectedOf(ig)} of {MAX_ACCOUNTS_PER_PLATFORM} connected)</h3>
        <p className="hint" style={{ marginBottom: 6 }}>You need an Instagram Creator or Business account. DM flows and comment auto-replies belong to one Instagram account each.</p>
        {ig.length === 0 && <Empty>No Instagram account yet.</Empty>}
        {ig.map((c: any) => <AccRow key={c.id} c={c} act={act} busy={busy} />)}
        {connectedOf(ig) < 2 && <div className="row" style={{ marginTop: 8 }}><Btn small tone="primary" href="/api/connect/start?provider=instagram">Connect Instagram</Btn></div>}
      </Card>

      <OwnerVoiceCard key={state ? `${state.settings?.voice_samples?.length}-${state.settings?.old_reply_cap}-${state.settings?.banned_words?.length}-${state.settings?.moderation}` : "load"} state={state} act={act} busy={busy} />

      <Card title="Connect Claude (MCP)">
        <div className="field">
          <label>MCP server URL</label>
          <div className="mono pre" style={{ padding: 10, borderRadius: 10, background: "#0f1115", border: "1px solid #333a47" }}>{state?.mcp?.url || "Loading…"}</div>
        </div>
        <p className="hint" style={{ marginBottom: 8 }}>
          In Claude (the app or claude.ai in Chrome), open Settings → Connectors → Add custom connector. Paste the URL above. Claude opens a login page on this app. Type your MCP passphrase there. Claude then gets the tools listed in the setup guide.
        </p>
        <p className="hint" style={{ marginBottom: 8 }}>
          Main use: in Claude say &quot;upload my reel to Instagram and YouTube&quot;. Claude gives you a short upload link. Open it on the phone, upload the video, go back to Claude and say &quot;ho gayi&quot;. Claude checks the upload, then posts it where you said.
        </p>
        <div className="row">
          <Pill tone={state?.mcp?.passphrase_set ? "ok" : "warn"}>MCP passphrase: {state?.mcp?.passphrase_set ? "set" : "missing"}</Pill>
          <Pill tone={state?.mcp?.static_token_set ? "ok" : ""}>static bearer token: {state?.mcp?.static_token_set ? "set" : "not set (OAuth still works)"}</Pill>
        </div>
        <p className="hint" style={{ marginTop: 8 }}>The login uses OAuth. Claude registers itself, you approve it with the passphrase, and the token lasts 90 days. Secrets never go to the browser.</p>
      </Card>

      <Card title="Automation log" right={<Btn small onClick={() => act("/api/tick", {}, "Tick finished.")} disabled={Boolean(busy)}>Run tick now</Btn>}>
        {(state?.runs || []).length === 0 && <Empty>No runs yet.</Empty>}
        {(state?.runs || []).slice(0, 60).map((r: any) => (
          <div className="log-row" key={r.id}>
            <div className="row between">
              <span className="mono">{r.kind} · {r.trigger}</span>
              <Pill tone={STATUS_TONE[r.status] || ""}>{r.status}</Pill>
            </div>
            <div>{r.message}</div>
            {r.error && <div className="error-text">{r.error}</div>}
            <div className="hint">{fmtDateTime(r.started_at)} ({timeAgo(r.started_at)}){r.ref_id ? ` · ref ${r.ref_id}` : ""}</div>
          </div>
        ))}
      </Card>

      <Card title="Heartbeats">
        {(state?.heartbeats || []).map((h: any) => (
          <div className="log-row" key={h.source}>
            <div className="row between"><span className="mono">{h.source}</span><span className="hint">{fmtDateTime(h.last_seen_at)} ({timeAgo(h.last_seen_at)})</span></div>
            {h.detail && <div className="hint">{h.detail}</div>}
          </div>
        ))}
        {(!state?.heartbeats || state.heartbeats.length === 0) && <Empty>No heartbeat yet. Tap &quot;Run tick now&quot;, or wait for cron-job.org.</Empty>}
      </Card>

      <Card title="Other">
        <div className="stack">
          <Link className="btn block" href="/limits">Free services and limits</Link>
          <Btn block onClick={async () => { await fetch("/api/auth/logout", { method: "POST" }); window.location.href = "/login"; }}>Log out</Btn>
        </div>
      </Card>
    </AppShell>
  );
}

function OwnerVoiceCard({ state, act, busy }: { state: any; act: any; busy: string | null }) {
  const s = state?.settings || { voice_samples: "", banned_words: [], old_reply_cap: 20, moderation: true };
  const [voice, setVoice] = useState<string>(s.voice_samples || "");
  const [banned, setBanned] = useState<string>((s.banned_words || []).join(", "));
  const [cap, setCap] = useState<string>(String(s.old_reply_cap ?? 20));
  const [moderation, setModeration] = useState<boolean>(s.moderation !== false);
  const [saved, setSaved] = useState(false);

  async function save() {
    const res = await act("/api/settings", {
      voice_samples: voice, banned_words: banned,
      old_reply_cap: Number(cap.replace(/[^0-9]/g, "")) || 0, moderation,
    }, "Owner voice and comment settings saved.");
    if (res?.ok) setSaved(true);
  }

  const day = state?.oldReplyToday;

  return (
    <Card title="Owner voice and comments">
      <Field label="Owner voice: paste 5 to 10 real replies you wrote" hint="One reply per line. Gemini writes the public comment replies in this voice: short, casual, human, 1 sentence, your language and tone. No em dashes, no AI phrases, no emoji spam.">
        <textarea rows={6} value={voice} onChange={(e) => { setVoice(e.target.value); setSaved(false); }} placeholder={"link dm me bheja hai, dm check karo\nthank u so much!\nbhej diya hai, dm dekho"} />
      </Field>
      <Field label="Banned words (hide comments that contain them)" hint="Separate with commas. Capital letters are ignored. Example: cheap followers, free gems, promo">
        <input type="text" value={banned} onChange={(e) => { setBanned(e.target.value); setSaved(false); }} placeholder="cheap followers, free gems" />
      </Field>
      <div className="row">
        <div className="grow">
          <Field label="Daily cap for old-comment replies" hint={`Default 20. Used today: ${day ? `${day.used} of ${day.cap}` : "-"}.`}>
            <input type="text" inputMode="numeric" value={cap} onChange={(e) => { setCap(e.target.value.replace(/[^0-9]/g, "")); setSaved(false); }} />
          </Field>
        </div>
      </div>
      <div className="check">
        <input id="mod" type="checkbox" checked={moderation} onChange={(e) => { setModeration(e.target.checked); setSaved(false); }} />
        <label htmlFor="mod">Moderation on: Gemini flags spam and abuse, and comments with banned words are hidden automatically. Every hide is logged and you can undo one in Stats → Comments.</label>
      </div>
      <div className="row" style={{ marginTop: 10 }}>
        <Btn tone="primary" onClick={save} disabled={Boolean(busy)}>{saved ? "Saved" : "Save settings"}</Btn>
        <Btn small onClick={() => act("/api/comments", { action: "moderate" }, "Comment check finished.")} disabled={Boolean(busy)}>Check new comments now</Btn>
      </div>
    </Card>
  );
}
