"use client";

import { useState } from "react";
import { AppShell, useApp } from "@/components/AppShell";
import { Btn, Card, Empty, Field, Pill, Skeleton } from "@/components/ui";
import { fmtDateTime, STAGE_LABEL, timeAgo } from "@/lib/format";

const TRIGGERS: { value: string; label: string }[] = [
  { value: "any_post", label: "Comment on any post or Reel" },
  { value: "next_post", label: "Comment on the next post or Reel" },
  { value: "specific_post", label: "Comment on one specific post or Reel" },
  { value: "story_reply", label: "Reply to a Story" },
  { value: "dm_keyword", label: "Keyword in a DM" },
];

const STAGE_TONE: Record<string, "" | "ok" | "warn" | "bad" | "info"> = {
  entered: "warn", prompt_sent: "warn", awaiting_follow: "warn", awaiting_code: "warn", follow_confirmed: "ok",
  link_sent: "info", completed: "ok", failed: "bad", no_follow_up: "",
};

interface Draft {
  id?: string;
  account_id: string;
  name: string; trigger_type: string; media_id: string; keywords: string; match_any: boolean; whole_word: boolean;
  gate: boolean; prompt_text: string; visit_button_label: string; confirm_button_label: string;
  link_text: string; code_word: string; follow_up: boolean; follow_up_text: string; follow_up_delay_minutes: number; enabled: boolean;
  auto_reply: boolean; auto_reply_text: string;
}

const BLANK: Draft = {
  account_id: "", name: "", trigger_type: "any_post", media_id: "", keywords: "", match_any: false, whole_word: true, gate: true,
  prompt_text: "Hi! I have a free guide for you. Follow my account first, then tap the button below.",
  visit_button_label: "Visit profile", confirm_button_label: "I'm following",
  link_text: "Here is your guide: https://", code_word: "DONE", follow_up: true,
  follow_up_text: "Just checking in. Here is your link again: https://", follow_up_delay_minutes: 1200, enabled: false,
  auto_reply: true, auto_reply_text: "link dm me bheja hai, dm check karo",
};

function toDraft(f: any): Draft {
  return {
    id: f.id, account_id: f.account_id || "", name: f.name, trigger_type: f.trigger_type, media_id: f.media_id || "", keywords: (f.keywords || []).join(", "),
    match_any: f.match_any, whole_word: f.whole_word, gate: f.gate, prompt_text: f.prompt_text,
    visit_button_label: f.visit_button_label, confirm_button_label: f.confirm_button_label, link_text: f.link_text,
    code_word: f.code_word, follow_up: f.follow_up, follow_up_text: f.follow_up_text,
    follow_up_delay_minutes: f.follow_up_delay_minutes, enabled: f.enabled,
    auto_reply: f.auto_reply !== false, auto_reply_text: f.auto_reply_text || "link dm me bheja hai, dm check karo",
  };
}

export default function DmPage() {
  const { state, act, busy } = useApp();
  const flows = state?.flows || [];
  const entries = state?.entries || [];
  const stats = state?.flowStats || [];
  const igAccounts = (state?.accounts || []).filter((a: any) => a.provider === "instagram");
  const accOf = (id: string) => (state?.accounts || []).find((a: any) => a.id === id);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [filter, setFilter] = useState("");

  async function save() {
    if (!draft) return;
    const body: Record<string, unknown> = {
      action: draft.id ? "update_flow" : "create_flow", flow_id: draft.id, name: draft.name || "Untitled flow",
      account_id: draft.account_id || undefined,
      trigger_type: draft.trigger_type, media_id: draft.media_id || null, keywords: draft.keywords,
      match_any: draft.match_any, whole_word: draft.whole_word, gate: draft.gate, prompt_text: draft.prompt_text,
      visit_button_label: draft.visit_button_label, confirm_button_label: draft.confirm_button_label,
      link_text: draft.link_text, code_word: draft.code_word, follow_up: draft.follow_up,
      follow_up_text: draft.follow_up_text, follow_up_delay_minutes: Number(draft.follow_up_delay_minutes || 1200),
      auto_reply: draft.auto_reply, auto_reply_text: draft.auto_reply_text,
    };
    if (draft.id) body.enabled = draft.enabled;
    const res = await act("/api/dm", body, draft.id ? "Flow saved." : "Flow created. It starts turned off; turn it on when you are ready.");
    if (res?.ok) setDraft(null);
  }

  const set = (patch: Partial<Draft>) => setDraft((d) => (d ? { ...d, ...patch } : d));
  const shownEntries = entries.filter((e) => !filter || e.flow_id === filter).slice(0, 40);
  const flowName = (id: string) => flows.find((f) => f.id === id)?.name || id;

  return (
    <AppShell title="DM automation">
      <Card title="How the follow check really works">
        <p className="hint">
          Instagram allows a real follow check through the Instagram API field <span className="mono">is_user_follow_business</span>. It answers only after the person sends a message or taps a button in the DM.
          The app shows <b>Follow confirmed</b> only when that API answer is true. If Instagram refuses the check, the app asks the person to reply with the code word (default DONE) and checks again.
          A comment alone cannot be checked. Follow-ups go out only after the person replies or taps, and only inside Instagram&apos;s 24 hour window. One private reply per comment.
        </p>
      </Card>

      <div className="row between" style={{ marginBottom: 10 }}>
        <h2>Flows ({flows.length})</h2>
        <Btn small tone="primary" onClick={() => setDraft({ ...BLANK, name: "", account_id: igAccounts[0]?.id || "" })}>+ New flow</Btn>
      </div>

      {draft && (
        <Card title={draft.id ? "Edit flow" : "New flow"}>
          <Field label="Instagram account for this flow" hint="The DMs, the follow check and the public comment reply come from this account. Each flow belongs to one Instagram account.">
            <select value={draft.account_id} onChange={(e) => set({ account_id: e.target.value })}>
              {igAccounts.length === 0 && <option value="">No Instagram account. Connect one in More.</option>}
              {igAccounts.map((a: any) => <option key={a.id} value={a.id}>{a.name} ({a.handle}){a.status !== "connected" ? " - not connected" : ""}</option>)}
            </select>
          </Field>
          <Field label="Flow name"><input type="text" value={draft.name} onChange={(e) => set({ name: e.target.value })} placeholder="For example: Comment GUIDE on any Reel" /></Field>
          <Field label="Trigger">
            <select value={draft.trigger_type} onChange={(e) => set({ trigger_type: e.target.value })}>
              {TRIGGERS.map((t) => <option key={t.value} value={t.value}>{t.label}</option>)}
            </select>
          </Field>
          {(draft.trigger_type === "specific_post" || draft.trigger_type === "next_post") && (
            <Field label="Instagram media id" hint={draft.trigger_type === "next_post" ? "Leave empty. The flow locks onto the first post or Reel that gets a comment after you turn it on." : "Paste the media id of one post or Reel. The app fills this in from stats or the log if you copy it from the post's webhook."}>
              <input type="text" value={draft.media_id} onChange={(e) => set({ media_id: e.target.value })} placeholder="1789..." disabled={draft.trigger_type === "next_post"} />
            </Field>
          )}
          <div className="check">
            <input id="ma" type="checkbox" checked={draft.match_any} onChange={(e) => set({ match_any: e.target.checked })} />
            <label htmlFor="ma">{draft.trigger_type === "dm_keyword" ? "Any DM matches (no keyword needed)" : "Any comment matches (no keyword needed)"}</label>
          </div>
          {!draft.match_any && (
            <>
              <Field label="Keywords" hint="Separate with commas. Capital letters are ignored. Example: guide, link, recipe">
                <input type="text" value={draft.keywords} onChange={(e) => set({ keywords: e.target.value })} placeholder="guide, link" />
              </Field>
              <div className="check">
                <input id="ww" type="checkbox" checked={draft.whole_word} onChange={(e) => set({ whole_word: e.target.checked })} />
                <label htmlFor="ww">Whole word only (guide matches &quot;GUIDE please&quot;, not &quot;guides&quot;)</label>
              </div>
            </>
          )}
          <div className="check">
            <input id="gate" type="checkbox" checked={draft.gate} onChange={(e) => set({ gate: e.target.checked })} />
            <label htmlFor="gate">Ask to follow first. Send the link only after the Instagram API confirms the follow (or the person replies with the code word).</label>
          </div>
          {draft.gate && (
            <>
              <Field label="Prompt text (first DM)"><textarea value={draft.prompt_text} onChange={(e) => set({ prompt_text: e.target.value })} /></Field>
              <div className="row">
                <div className="grow"><Field label="Button 1 label (max 20)"><input type="text" value={draft.visit_button_label} onChange={(e) => set({ visit_button_label: e.target.value })} /></Field></div>
                <div className="grow"><Field label="Button 2 label (max 20)"><input type="text" value={draft.confirm_button_label} onChange={(e) => set({ confirm_button_label: e.target.value })} /></Field></div>
              </div>
              <Field label="Code word" hint="If Instagram refuses the follow check, the app asks the person to reply with this word.">
                <input type="text" value={draft.code_word} onChange={(e) => set({ code_word: e.target.value })} />
              </Field>
            </>
          )}
          <Field label="Link DM text" hint="This DM holds your link. Link clicks are counted through a short redirect.">
            <textarea value={draft.link_text} onChange={(e) => set({ link_text: e.target.value })} />
          </Field>
          <div className="check">
            <input id="ar" type="checkbox" checked={draft.auto_reply} onChange={(e) => set({ auto_reply: e.target.checked })} />
            <label htmlFor="ar">Also reply under the keyword comment automatically when the DM goes out (1 short sentence, in your voice)</label>
          </div>
          {draft.auto_reply && (
            <Field label="Comment reply text" hint="Default: link dm me bheja hai, dm check karo. Gemini rewrites it in your voice from the samples you save in More → Owner voice. Without samples, this exact text is used.">
              <input type="text" value={draft.auto_reply_text} onChange={(e) => set({ auto_reply_text: e.target.value })} />
            </Field>
          )}
          <div className="check">
            <input id="fu" type="checkbox" checked={draft.follow_up} onChange={(e) => set({ follow_up: e.target.checked })} />
            <label htmlFor="fu">Send one reminder DM if the person replied or tapped, did not click the link, and the 24 hour window is still open.</label>
          </div>
          {draft.follow_up && (
            <>
              <Field label="Reminder text"><textarea value={draft.follow_up_text} onChange={(e) => set({ follow_up_text: e.target.value })} /></Field>
              <Field label="Minutes after the person's last reply" hint="Default 1200 = 20 hours. The app never sends after 24 hours from their last action.">
                <input type="text" inputMode="numeric" value={String(draft.follow_up_delay_minutes)} onChange={(e) => set({ follow_up_delay_minutes: Number(e.target.value.replace(/[^0-9]/g, "")) || 0 })} />
              </Field>
            </>
          )}
          {draft.id && (
            <div className="check">
              <input id="en" type="checkbox" checked={draft.enabled} onChange={(e) => set({ enabled: e.target.checked })} />
              <label htmlFor="en">Flow is ON</label>
            </div>
          )}
          <div className="row">
            <Btn tone="primary" onClick={save} disabled={Boolean(busy)}>Save flow</Btn>
            <Btn tone="ghost" onClick={() => setDraft(null)}>Close</Btn>
          </div>
        </Card>
      )}

      {!state && (
        <Card title="Loading flows">
          <div className="stack">
            <Skeleton style={{ height: 40 }} />
            <Skeleton style={{ height: 40 }} />
          </div>
        </Card>
      )}
      {state && flows.length === 0 && !draft && <Card><Empty>No DM flows yet. Tap &quot;New flow&quot; to make one.</Empty></Card>}

      {flows.map((f: any) => {
        const st = stats.find((s: any) => s.flow_id === f.id) || { entered: 0, prompt_sent: 0, follow_confirmed: 0, got_link: 0, clicked: 0, failed: 0, auto_replied: 0, auto_reply_failed: 0 };
        const followUps = entries.filter((e) => e.flow_id === f.id && e.follow_up_sent_at).length;
        const trg = TRIGGERS.find((t) => t.value === f.trigger_type)?.label || f.trigger_type;
        const acc = accOf(f.account_id);
        return (
          <Card
            key={f.id}
            title={f.name}
            right={<Pill tone={f.enabled ? "ok" : ""}>{f.enabled ? "ON" : "OFF"}</Pill>}
          >
            <div className="hint" style={{ marginBottom: 4 }}>
              <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 99, background: acc?.color || "#888", marginRight: 5 }} />
              Account: {acc ? `${acc.name} (${acc.handle})` : f.account_id || "none"} · {trg}{f.trigger_type === "specific_post" && f.media_id ? ` · ${f.media_id}` : ""}
            </div>
            <div className="hint" style={{ marginBottom: 8 }}>
              {f.match_any ? `Any ${f.trigger_type === "dm_keyword" ? "DM" : f.trigger_type === "story_reply" ? "Story reply" : "comment"}` : `Keywords: ${(f.keywords || []).join(", ")}`}
              {!f.match_any && f.whole_word ? " (whole word)" : ""} · Gate: {f.gate ? "on (real API check)" : "off"} · Comment auto-reply: {f.auto_reply ? `on ("${f.auto_reply_text}")` : "off"} · Follow-up: {f.follow_up && f.follow_up_text ? "on" : "off"}
            </div>
            <div className="steps">
              <div className="step"><b>{st.entered}</b>Trigger</div>
              <div className="step arrow">→</div>
              <div className="step"><b>{st.prompt_sent}</b>DM</div>
              <div className="step arrow">→</div>
              <div className="step"><b>{st.follow_confirmed}</b>Follow check</div>
              <div className="step arrow">→</div>
              <div className="step"><b>{st.got_link}</b>Link</div>
              <div className="step arrow">→</div>
              <div className="step"><b>{followUps}</b>Follow-up</div>
            </div>
            <div className="hint" style={{ marginTop: 6 }}>Link clicked: {st.clicked} · Failed: {st.failed} · Comment auto-replies: {st.auto_replied} ok, {st.auto_reply_failed} failed · &quot;Follow check&quot; counts only true answers from the Instagram API.</div>
            {f.follow_up_text && f.trigger_type !== "dm_keyword" && (
              <div className="hint" style={{ marginTop: 4 }}>Comment-only people get one private reply and cannot get a reminder, because Instagram needs a reply from them first.</div>
            )}
            <div className="row" style={{ marginTop: 10 }}>
              <Btn small tone={f.enabled ? "" : "primary"} onClick={() => act("/api/dm", { action: "toggle_flow", flow_id: f.id, enabled: !f.enabled }, f.enabled ? "Flow turned off." : "Flow turned on.")} disabled={Boolean(busy)}>{f.enabled ? "Turn off" : "Turn on"}</Btn>
              <Btn small onClick={() => setDraft(toDraft(f))}>Edit</Btn>
              <Btn small onClick={() => setFilter(f.id)}>Show people</Btn>
              <Btn small tone="danger" onClick={() => { if (confirm("Delete this flow and its entry list? Sent DMs stay on Instagram.")) act("/api/dm", { action: "delete_flow", flow_id: f.id }, "Flow deleted."); }}>Delete</Btn>
            </div>
          </Card>
        );
      })}

      <Card title="People in flows" right={
        <select value={filter} onChange={(e) => setFilter(e.target.value)} style={{ padding: 8, borderRadius: 10, background: "#0f1115", border: "1px solid #333a47" }}>
          <option value="">All flows</option>
          {flows.map((f: any) => <option key={f.id} value={f.id}>{f.name}</option>)}
        </select>
      }>
        {shownEntries.length === 0 && <Empty>No one has entered a flow yet.</Empty>}
        {shownEntries.map((e: any) => (
          <div className="list-item" key={e.id}>
            <div className="row between">
              <div className="grow">
                <div className="title">@{e.username || e.igsid}</div>
                <div className="hint">{flowName(e.flow_id)} · {fmtDateTime(e.created_at)}</div>
              </div>
              <Pill tone={STAGE_TONE[e.stage] || ""}>{STAGE_LABEL[e.stage] || e.stage}</Pill>
            </div>
            <div className="hint" style={{ marginTop: 4 }}>
              Follow confirmed: {e.follow_confirmed ? "yes (API returned true)" : "no"} · checks: {e.follow_checks} · link sent: {e.link_sent_at ? timeAgo(e.link_sent_at) : "no"} · clicked: {e.link_clicked_at ? timeAgo(e.link_clicked_at) : "no"} · follow-up: {e.follow_up_sent_at ? timeAgo(e.follow_up_sent_at) : "no"}
            </div>
            {!e.last_user_action_at && e.link_sent_at && <div className="hint">No follow-up possible: the person has not replied.</div>}
            {e.auto_reply_status === "ok" && <div className="hint">Public reply under the comment: sent.</div>}
            {e.auto_reply_status === "error" && <div className="error-text" style={{ marginTop: 4 }}>Public reply under the comment FAILED: {e.auto_reply_error || "unknown reason"}</div>}
            {e.last_error && <div className="error-text" style={{ marginTop: 4 }}>{e.last_error}</div>}
            {["failed", "awaiting_follow", "entered"].includes(e.stage) && (
              <div className="row" style={{ marginTop: 6 }}>
                <Btn small onClick={() => act("/api/dm", { action: "retry_entry", entry_id: e.id }, "Retry done.")} disabled={Boolean(busy)}>Retry step now</Btn>
              </div>
            )}
          </div>
        ))}
      </Card>

      <Card title="Recent DM events">
        {(state?.events || []).slice(0, 15).map((ev: any) => (
          <div className="log-row" key={ev.id}>
            <div className="row between"><span className="mono">{ev.type}</span><span className="hint">{timeAgo(ev.created_at)}</span></div>
            <div>{ev.summary}</div>
          </div>
        ))}
        {(!state?.events || state.events.length === 0) && <Empty>No DM events yet.</Empty>}
      </Card>
    </AppShell>
  );
}
