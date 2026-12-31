"use client";

import { useState } from "react";
import { AppShell, useApp } from "@/components/AppShell";
import { Btn, Card, Empty, Pill, Seg, Skeleton } from "@/components/ui";
import { fmtDateTime, fmtNum, timeAgo } from "@/lib/format";

type Tab = "videos" | "account" | "audience" | "ideas" | "comments";

function ReportBody({ r }: { r: any }) {
  const modelLine = String(r.data_summary || "").split("\n").filter((l: string) => l.startsWith("[model:")).pop();
  return (
    <div className="list-item">
      <div className="row between">
        <div className="title">{r.title}</div>
        <Pill tone={String(modelLine || "").includes("mock") ? "warn" : "info"}>{String(modelLine || "").includes("mock") ? "demo report" : "Gemini"}</Pill>
      </div>
      <div className="hint" style={{ marginBottom: 8 }}>{fmtDateTime(r.created_at)} ({timeAgo(r.created_at)})</div>
      <div className="report-body">{r.body}</div>
      {modelLine && <div className="hint" style={{ marginTop: 8 }}>{modelLine}</div>}
    </div>
  );
}

export default function StatsPage() {
  const { state, act, busy } = useApp();
  const [tab, setTab] = useState<Tab>("videos");
  const [accFilter, setAccFilter] = useState<string>("all");
  const videos = state?.videos || [];
  const vstats = state?.videoStats || [];
  const astats = state?.accountStats || [];
  const reports = state?.reports || [];
  const comments = state?.comments || [];
  const accounts = state?.accounts || [];
  const oldToday = state?.oldReplyToday;

  const accOf = (id: string) => accounts.find((a: any) => a.id === id);
  const accLabel = (id: string) => accOf(id)?.name || id;

  const filteredVstats = vstats.filter((s: any) => accFilter === "all" || s.account_id === accFilter);
  const latest = new Map<string, any>();
  for (const s of filteredVstats) {
    const k = `${s.video_id}|${s.platform}|${s.account_id}`;
    if (!latest.has(k)) latest.set(k, s);
  }
  const latestVideos = Array.from(latest.values());

  // Account tab: latest snapshot per account, plus a combined total.
  const latestAccounts = new Map<string, any>();
  for (const a of astats) if (!latestAccounts.has(a.account_id)) latestAccounts.set(a.account_id, a);
  const accountCards = Array.from(latestAccounts.values())
    .filter((a: any) => accFilter === "all" || a.account_id === accFilter)
    .sort((x: any, y: any) => x.platform.localeCompare(y.platform) || x.account_id.localeCompare(y.account_id));
  const combined = {
    followers: accountCards.reduce((n: number, a: any) => n + Number(a.followers || 0), 0),
    posts: accountCards.reduce((n: number, a: any) => n + Number(a.media_count || 0), 0),
    views: accountCards.reduce((n: number, a: any) => n + Number(a.views || 0), 0),
  };

  const filteredComments = comments.filter((c: any) => accFilter === "all" || c.account_id === accFilter);
  const hiddenCount = filteredComments.filter((c: any) => c.hidden_at).length;

  const vTitle = (id: string) => videos.find((v: any) => v.id === id)?.title || id;

  async function analyze(kind: string, videoId?: string) {
    await act("/api/analysis", { kind, videoId }, "Report saved.");
  }

  return (
    <AppShell title="Stats and reports">
      <Seg<Tab>
        value={tab}
        onChange={setTab}
        options={[{ key: "videos", label: "Videos" }, { key: "account", label: "Accounts" }, { key: "audience", label: "Audience" }, { key: "ideas", label: "Ideas" }, { key: "comments", label: "Comments" }]}
      />
      <div className="row between" style={{ marginBottom: 12 }}>
        <select value={accFilter} onChange={(e) => setAccFilter(e.target.value)} style={{ padding: 8, borderRadius: 10, background: "#0f1115", border: "1px solid #333a47" }}>
          <option value="all">All accounts (combined)</option>
          {accounts.map((a: any) => (
            <option key={a.id} value={a.id}>{a.provider === "youtube" ? "YouTube" : "Instagram"} · {a.name} ({a.handle})</option>
          ))}
        </select>
        <Btn small onClick={() => act("/api/sync", {}, "Sync finished.")} disabled={Boolean(busy)}>Sync stats and comments now</Btn>
      </div>

      {!state && (
        <Card title="Loading stats">
          <div className="stack">
            <Skeleton style={{ height: 28, width: "50%", marginBottom: 8 }} />
            <Skeleton style={{ height: 16, width: "90%", marginBottom: 8 }} />
            <Skeleton style={{ height: 16, width: "80%", marginBottom: 8 }} />
            <Skeleton style={{ height: 16, width: "70%" }} />
          </div>
        </Card>
      )}

      {tab === "videos" && (
        <>
          <Card title={`Per video (latest snapshot${accFilter === "all" ? ", all accounts" : `, ${accLabel(accFilter)}`})`}>
            {latestVideos.length === 0 && <Empty>No stats yet. Post a video, then tap &quot;Sync stats and comments now&quot;.</Empty>}
            {latestVideos.map((s) => {
              const acc = accOf(s.account_id);
              return (
                <div className="list-item" key={`${s.video_id}-${s.platform}-${s.account_id}`}>
                  <div className="row between">
                    <div className="grow">
                      <div className="title">{vTitle(s.video_id)}</div>
                      <div className="hint">
                        <span style={{ display: "inline-block", width: 9, height: 9, borderRadius: 99, background: acc?.color || "#888", marginRight: 5 }} />
                        {s.platform === "youtube" ? "YouTube" : "Instagram"} · {acc ? `${acc.name} (@${acc.handle})` : s.account_id} · snapshot {s.day}
                      </div>
                    </div>
                    <Pill tone="info">{s.platform === "youtube" ? "YT" : "IG"}</Pill>
                  </div>
                  <div className="stats-grid" style={{ marginTop: 8 }}>
                    <div className="stat"><div className="n">{fmtNum(s.views)}</div><div className="l">views</div></div>
                    <div className="stat"><div className="n">{fmtNum(s.likes)}</div><div className="l">likes</div></div>
                    <div className="stat"><div className="n">{fmtNum(s.comments)}</div><div className="l">comments</div></div>
                  </div>
                  <div className="hint" style={{ marginTop: 6 }}>
                    shares {fmtNum(s.shares)} · saves {s.saves == null ? "n/a" : fmtNum(s.saves)} · reach {s.reach == null ? "n/a" : fmtNum(s.reach)} · avg view {s.avg_view_pct == null ? "n/a" : `${s.avg_view_pct.toFixed(1)}%`}
                  </div>
                  <div className="row" style={{ marginTop: 8 }}>
                    <Btn small tone="primary" onClick={() => analyze("stuck", s.video_id)} disabled={Boolean(busy)}>Why did this get few views?</Btn>
                  </div>
                </div>
              );
            })}
          </Card>
          <Card title="Stuck-video reports">
            {reports.filter((r) => r.kind === "stuck").length === 0 && <Empty>No stuck-video reports yet. Tap the button on a video.</Empty>}
            {reports.filter((r) => r.kind === "stuck").map((r) => <ReportBody key={r.id} r={r} />)}
          </Card>
        </>
      )}

      {tab === "account" && (
        <>
          <Card title={accFilter === "all" ? "Combined (all accounts)" : "Account"} right={<Btn small tone="primary" onClick={() => analyze("advice")} disabled={Boolean(busy)}>Get advice</Btn>}>
            {accountCards.length === 0 && <Empty>No account stats yet. Connect an account and tap sync.</Empty>}
            {accountCards.length > 1 && accFilter === "all" && (
              <div className="list-item">
                <div className="title">All accounts combined</div>
                <div className="stats-grid" style={{ marginTop: 8 }}>
                  <div className="stat"><div className="n">{fmtNum(combined.followers)}</div><div className="l">followers</div></div>
                  <div className="stat"><div className="n">{fmtNum(combined.views)}</div><div className="l">views (day)</div></div>
                  <div className="stat"><div className="n">{fmtNum(combined.posts)}</div><div className="l">posts</div></div>
                </div>
              </div>
            )}
            {accountCards.map((a) => {
              const acc = accOf(a.account_id);
              return (
                <div className="list-item" key={`${a.account_id}-${a.platform}-${a.day}`}>
                  <div className="row between">
                    <div className="title">
                      <span style={{ display: "inline-block", width: 10, height: 10, borderRadius: 99, background: acc?.color || "#888", marginRight: 6 }} />
                      {acc ? `${acc.name} (@${acc.handle})` : `${a.platform} ${a.account_id}`}
                    </div>
                    <span className="hint">snapshot {a.day}</span>
                  </div>
                  <div className="stats-grid" style={{ marginTop: 8 }}>
                    <div className="stat"><div className="n">{fmtNum(a.followers)}</div><div className="l">followers</div></div>
                    <div className="stat"><div className="n">{a.views == null ? "n/a" : fmtNum(a.views)}</div><div className="l">views (day)</div></div>
                    <div className="stat"><div className="n">{fmtNum(a.media_count)}</div><div className="l">posts</div></div>
                  </div>
                </div>
              );
            })}
            {astats.length > 0 && (
              <>
                <div className="divider" />
                <h3>Recent days</h3>
                {astats.filter((a: any) => accFilter === "all" || a.account_id === accFilter).slice(0, 8).map((a: any) => (
                  <div className="log-row" key={`${a.account_id}-${a.day}`}>
                    <div className="row between"><span>{a.day} · {accLabel(a.account_id)} ({a.platform})</span><span className="hint">followers {fmtNum(a.followers)} · views {a.views == null ? "n/a" : fmtNum(a.views)}</span></div>
                  </div>
                ))}
              </>
            )}
          </Card>
          <Card title="Advice reports">
            {reports.filter((r) => r.kind === "advice").length === 0 && <Empty>No advice yet. Tap &quot;Get advice&quot;.</Empty>}
            {reports.filter((r) => r.kind === "advice").map((r) => <ReportBody key={r.id} r={r} />)}
          </Card>
        </>
      )}

      {tab === "audience" && (
        <>
          <Card title="What does my audience want?" right={<Btn small tone="primary" onClick={() => analyze("audience")} disabled={Boolean(busy)}>Summarize comments</Btn>}>
            <p className="hint">Gemini reads your stored comments from YouTube and Instagram and reports the themes, questions and asks. It uses only the stored comments.</p>
          </Card>
          <Card title="Audience reports">
            {reports.filter((r) => r.kind === "audience").length === 0 && <Empty>No audience summary yet.</Empty>}
            {reports.filter((r) => r.kind === "audience").map((r) => <ReportBody key={r.id} r={r} />)}
          </Card>
        </>
      )}

      {tab === "ideas" && (
        <>
          <Card title="New content ideas" right={<Btn small tone="primary" onClick={() => analyze("ideas")} disabled={Boolean(busy)}>Suggest ideas</Btn>}>
            <p className="hint">Ideas use your video stats and your comments. Each idea lists a format, a title and the data reason.</p>
          </Card>
          <Card title="Content idea reports">
            {reports.filter((r) => r.kind === "ideas").length === 0 && <Empty>No content ideas yet.</Empty>}
            {reports.filter((r) => r.kind === "ideas").map((r) => <ReportBody key={r.id} r={r} />)}
          </Card>
        </>
      )}

      {tab === "comments" && (
        <>
          <Card
            title={`Comments (${filteredComments.length})`}
            right={
              <div className="row">
                <Btn small onClick={() => act("/api/comments", { action: "moderate" }, "Comment check finished.")} disabled={Boolean(busy)}>Check new comments</Btn>
                <Btn small tone="primary" onClick={() => act("/api/comments", { action: "reply_old", limit: 8 }, "Old-comment replies done.")} disabled={Boolean(busy)}>Reply to old comments{oldToday ? ` (${oldToday.used}/${oldToday.cap} today)` : ""}</Btn>
              </div>
            }
          >
            <p className="hint" style={{ marginBottom: 8 }}>
              Spam and abuse comments are hidden automatically when Gemini flags them, and comments with your banned words are hidden too. Every hide is logged with the reason. Hidden: {hiddenCount}. &quot;Reply to old comments&quot; answers comments older than 7 days that have no reply yet, once each, in your voice, with the daily cap set in More.
            </p>
            {filteredComments.length === 0 && <Empty>No comments stored yet. Tap sync after your posts get comments.</Empty>}
            {filteredComments.map((c: any) => {
              const acc = accOf(c.account_id);
              return (
                <div className="list-item" key={c.id}>
                  <div className="row between">
                    <span className="title">@{c.author}</span>
                    <span className="row">
                      {c.hidden_at && <Pill tone="bad">hidden</Pill>}
                      {c.replied_at && <Pill tone="ok">replied</Pill>}
                      <Pill tone={c.platform === "youtube" ? "warn" : "info"}>{c.platform === "youtube" ? "YouTube" : "Instagram"}{acc ? ` · ${acc.name}` : ""}</Pill>
                    </span>
                  </div>
                  <div style={{ marginTop: 4 }}>{c.text}</div>
                  <div className="hint" style={{ marginTop: 4 }}>{c.like_count} likes · {fmtDateTime(c.published_at)} ({timeAgo(c.published_at)})</div>
                  {c.hidden_at && (
                    <div className="hint" style={{ marginTop: 4 }}>
                      Hidden {timeAgo(c.hidden_at)} · Reason: {c.hide_reason || "not recorded"}
                      {" "}<Btn small onClick={() => act("/api/comments", { action: "unhide", id: c.id }, "Comment is visible again.")} disabled={Boolean(busy)}>Undo hide</Btn>
                    </div>
                  )}
                  {c.replied_at && <div className="hint" style={{ marginTop: 4 }}>Replied {timeAgo(c.replied_at)}: &quot;{c.reply_text || ""}&quot;</div>}
                  {!c.hidden_at && !c.replied_at && c.published_at < new Date(Date.now() - 7 * 86400_000).toISOString() && <div className="hint" style={{ marginTop: 4 }}>Older than 7 days and no reply yet. &quot;Reply to old comments&quot; can answer it.</div>}
                </div>
              );
            })}
          </Card>
        </>
      )}
    </AppShell>
  );
}
