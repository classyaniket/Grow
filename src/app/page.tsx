"use client";

import { AppShell, useApp } from "@/components/AppShell";
import { Btn, Card, Empty, Pill, Skeleton } from "@/components/ui";
import { timeAgo, fmtDateTime, POST_STATUS_LABEL } from "@/lib/format";

const HEALTH_TONE: Record<string, { pill: "" | "ok" | "warn" | "bad" | "info"; label: string }> = {
  ok: { pill: "ok", label: "OK" },
  attention: { pill: "bad", label: "Needs attention" },
  stale: { pill: "warn", label: "Late or stopped" },
  idle: { pill: "info", label: "Not proven yet" },
};

const STATUS_TONE: Record<string, "" | "ok" | "warn" | "bad" | "info"> = { ok: "ok", error: "bad", skipped: "", running: "info" };

export default function HomePage() {
  const { state, act, busy } = useApp();
  const health = state?.health;
  const posts = state?.posts || [];
  const scheduled = posts.filter((p) => p.status === "scheduled").sort((a, b) => a.scheduled_at.localeCompare(b.scheduled_at));
  const failed = posts.filter((p) => p.status === "failed");
  const next = scheduled[0];
  const waitingFollow = (state?.entries || []).filter((e) => ["awaiting_follow", "awaiting_code"].includes(e.stage)).length;

  return (
    <AppShell title="Creator Hub">
      {!state && (
        <>
          <Card title="Is my automation working?">
            <Skeleton style={{ height: 28, width: "40%", marginBottom: 12 }} />
            <Skeleton style={{ height: 16, width: "90%", marginBottom: 8 }} />
            <Skeleton style={{ height: 16, width: "75%", marginBottom: 8 }} />
            <Skeleton style={{ height: 16, width: "60%" }} />
          </Card>
          <Card title="Next post">
            <Skeleton style={{ height: 20, width: "50%", marginBottom: 10 }} />
            <Skeleton style={{ height: 16, width: "80%" }} />
          </Card>
        </>
      )}
      {state && (
        <>
      <Card
        title="Is my automation working?"
        right={<Btn small onClick={() => act("/api/tick", {}, "Scheduler tick finished.")} disabled={Boolean(busy)}>Run tick now</Btn>}
      >
        {!health && <Empty>Loading health…</Empty>}
        {health && (
          <>
            <div className="row" style={{ marginBottom: 10 }}>
              <Pill tone={HEALTH_TONE[health.overall]?.pill || ""}>{HEALTH_TONE[health.overall]?.label || health.overall}</Pill>
              <span className="hint">Checked {timeAgo(health.generated_at)} from stored logs and heartbeats.</span>
            </div>
            {(health.answers || []).map((a: any) => (
              <div className="health-item" key={a.key}>
                <div className="row between">
                  <div className="q">{a.question}</div>
                  <Pill tone={HEALTH_TONE[a.status]?.pill || ""}>{HEALTH_TONE[a.status]?.label || a.status}</Pill>
                </div>
                <div className="a">{a.answer}</div>
                {a.reason && <div className="r">Reason: {a.reason}</div>}
                <div className="t">Last time it worked: {a.last_worked_at ? `${fmtDateTime(a.last_worked_at)} (${timeAgo(a.last_worked_at)})` : "never"}</div>
              </div>
            ))}
            <p className="hint" style={{ marginTop: 10 }}>
              These answers come only from stored heartbeats and the run log. The app never marks something OK without a record.
            </p>
          </>
        )}
      </Card>

      {state?.mock && (
        <Card title="Mock mode demo controls">
          <p className="hint" style={{ marginBottom: 10 }}>
            These buttons pretend an Instagram comment, DM, button tap or link click arrived. They call the same code as the real webhook, so you can test the whole DM flow with no keys.
          </p>
          <div className="row">
            <Btn small tone="primary" onClick={() => act("/api/demo", { action: "comment" }, "Simulated a comment.")} disabled={Boolean(busy)}>Simulate comment</Btn>
            <Btn small onClick={() => act("/api/demo", { action: "dm" }, "Simulated a DM.")} disabled={Boolean(busy)}>Simulate DM keyword</Btn>
            <Btn small onClick={() => act("/api/demo", { action: "tap" }, "Simulated a follow button tap.")} disabled={Boolean(busy)}>Simulate follow tap</Btn>
            <Btn small onClick={() => act("/api/demo", { action: "click" }, "Simulated a link click.")} disabled={Boolean(busy)}>Simulate link click</Btn>
            <Btn small onClick={() => act("/api/demo", { action: "tick" }, "Demo tick ran.")} disabled={Boolean(busy)}>Run demo tick</Btn>
            <Btn small tone="danger" onClick={() => act("/api/demo", { action: "reset" }, "Demo data reset.")} disabled={Boolean(busy)}>Reset demo data</Btn>
          </div>
        </Card>
      )}

      <Card title="At a glance" right={<Btn small onClick={() => act("/api/sync", {}, "Sync finished.", "POST")} disabled={Boolean(busy)}>Sync stats now</Btn>}>
        <div className="stats-grid">
          <div className="stat"><div className="n">{scheduled.length}</div><div className="l">scheduled posts</div></div>
          <div className="stat"><div className="n">{failed.length}</div><div className="l">failed posts</div></div>
          <div className="stat"><div className="n">{waitingFollow}</div><div className="l">waiting for follow check</div></div>
        </div>
        <div className="divider" />
        <h3>Next scheduled post</h3>
        {next ? (
          <div className="row between">
            <div className="grow">
              <div className="title">{next.title || next.caption?.slice(0, 60) || "Untitled post"}</div>
              <div className="hint">{next.platform === "youtube" ? "YouTube" : "Instagram"} · {(state?.accounts || []).find((a: any) => a.id === next.account_id)?.name || ""} · {fmtDateTime(next.scheduled_at)} ({timeAgo(next.scheduled_at)})</div>
            </div>
            <Pill tone="info">{POST_STATUS_LABEL[next.status]}</Pill>
          </div>
        ) : <Empty>No post is scheduled. Open Library to add one.</Empty>}
        <div className="divider" />
        <div className="row between">
          <span className="hint">Accounts</span>
          <span className="row">
            {(state?.accounts || []).filter((c: any) => c.status === "connected").map((c: any) => (
              <Pill key={c.id} tone="ok">{c.name}: {c.handle}</Pill>
            ))}
            {(!state?.accounts || state.accounts.filter((c: any) => c.status === "connected").length === 0) && <Pill>none yet</Pill>}
          </span>
        </div>
      </Card>

      <Card title="Recent runs">
        {(state?.runs || []).slice(0, 8).map((r: any) => (
          <div className="log-row" key={r.id}>
            <div className="row between">
              <span className="mono">{r.kind} · {r.trigger}</span>
              <Pill tone={STATUS_TONE[r.status] || ""}>{r.status}</Pill>
            </div>
            <div>{r.message}</div>
            {r.error && <div className="error-text">{r.error}</div>}
            <div className="hint">{fmtDateTime(r.started_at)} ({timeAgo(r.started_at)})</div>
          </div>
        ))}
        {(!state?.runs || state.runs.length === 0) && <Empty>No runs recorded yet.</Empty>}
      </Card>
      </>
      )}
    </AppShell>
  );
}
