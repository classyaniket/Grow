import { getRepo } from "./repo";
import { isMock } from "./crypto";
import { timeAgo } from "./format";

export type HealthStatus = "ok" | "attention" | "stale" | "idle";

export interface HealthAnswer {
  key: "scheduler" | "posting" | "dm";
  question: string;
  status: HealthStatus;
  answer: string;
  last_worked_at: string | null;
  reason: string | null;
}

export interface HealthReport {
  generated_at: string;
  mock_mode: boolean;
  overall: HealthStatus;
  answers: HealthAnswer[];
  details: {
    scheduler: { last_tick_at: string | null; last_tick_source: string | null; heartbeats: { source: string; last_seen_at: string; detail: string | null }[] };
    posting: { last_ok_at: string | null; last_error_at: string | null; last_error: string | null; last_upload_at: string | null; failed_posts: number; overdue_posts: number; scheduled_posts: number };
    dm: {
      last_webhook_at: string | null; last_ok_at: string | null; last_error_at: string | null; last_error: string | null;
      enabled_flows: number; waiting_follow: number; waiting_follow_up: number;
      reply_last_ok_at: string | null; reply_last_error_at: string | null; reply_last_error: string | null;
    };
  };
}

const STALE_MIN = 15;
const DEAD_MIN = 90;

/** Answer the three health questions from stored heartbeats and run logs only. Never assumes success. */
export async function getHealth(nowMs = Date.now()): Promise<HealthReport> {
  const repo = await getRepo();
  const [heartbeats, runs, posts, entries, flows] = await Promise.all([
    repo.listHeartbeats(), repo.listRuns(300), repo.listPosts(200), repo.listEntries({ limit: 500 }), repo.listFlows(),
  ]);
  const nowIso = new Date(nowMs).toISOString();
  const ageMin = (iso: string | null) => (iso ? Math.max(0, (nowMs - new Date(iso).getTime()) / 60_000) : Infinity);

  // 1. Scheduler
  const ticks = heartbeats.filter((h) => h.source.startsWith("tick")).sort((a, b) => b.last_seen_at.localeCompare(a.last_seen_at));
  const lastTick = ticks[0] || null;
  const tickAge = ageMin(lastTick?.last_seen_at || null);
  let scheduler: HealthAnswer;
  if (!lastTick) {
    scheduler = {
      key: "scheduler", question: "Did the scheduler run?", status: "idle", answer: "No. No scheduler run has been recorded yet.",
      last_worked_at: null, reason: "No heartbeat from cron-job.org exists. Set up the cron job, or tap 'Run tick now'.",
    };
  } else if (tickAge <= STALE_MIN) {
    scheduler = {
      key: "scheduler", question: "Did the scheduler run?", status: "ok",
      answer: `Yes. It ran ${timeAgo(lastTick.last_seen_at, nowMs)} (${lastTick.source}).`,
      last_worked_at: lastTick.last_seen_at, reason: null,
    };
  } else if (tickAge <= DEAD_MIN) {
    scheduler = {
      key: "scheduler", question: "Did the scheduler run?", status: "stale",
      answer: `Late. The last scheduler run was ${timeAgo(lastTick.last_seen_at, nowMs)}. It should run every 5 minutes.`,
      last_worked_at: lastTick.last_seen_at, reason: `No heartbeat for ${Math.round(tickAge)} minutes. Check the cron-job.org job.`,
    };
  } else {
    scheduler = {
      key: "scheduler", question: "Did the scheduler run?", status: "stale",
      answer: `No. The last scheduler run was ${timeAgo(lastTick.last_seen_at, nowMs)}.`,
      last_worked_at: lastTick.last_seen_at, reason: `No heartbeat for ${Math.round(tickAge)} minutes. The scheduler looks stopped.`,
    };
  }

  // 2. Posting
  const postRuns = runs.filter((r) => r.kind.startsWith("post:"));
  const lastPostOkRun = postRuns.find((r) => r.status === "ok") || null;
  const lastPostErrRun = postRuns.find((r) => r.status === "error") || null;
  const lastUploadRun = postRuns.find((r) => r.status === "ok" && r.kind === "post:youtube") || lastPostOkRun;
  const failedPosts = posts.filter((p) => p.status === "failed").length;
  const overdue = posts.filter((p) => p.status === "scheduled" && p.scheduled_at <= new Date(nowMs - 10 * 60_000).toISOString());
  const scheduled = posts.filter((p) => p.status === "scheduled").length;
  let posting: HealthAnswer;
  if (!lastPostOkRun && !lastPostErrRun) {
    posting = {
      key: "posting", question: "Did posting work?", status: "idle", answer: "Nothing has been posted yet.",
      last_worked_at: null, reason: null,
    };
  } else if (lastPostErrRun && (!lastPostOkRun || lastPostErrRun.started_at > lastPostOkRun.started_at)) {
    posting = {
      key: "posting", question: "Did posting work?", status: "attention",
      answer: `The last post attempt failed ${timeAgo(lastPostErrRun.started_at, nowMs)}.`,
      last_worked_at: lastPostOkRun?.started_at || null,
      reason: lastPostErrRun.error || lastPostErrRun.message || "Unknown error.",
    };
  } else {
    posting = {
      key: "posting", question: "Did posting work?", status: "ok",
      answer: `Yes. The last successful post was ${timeAgo(lastPostOkRun!.started_at, nowMs)}.`,
      last_worked_at: lastPostOkRun!.started_at,
      reason: overdue.length > 0 ? `${overdue.length} post(s) are past their time and not posted yet. Check the log.` : null,
    };
  }
  if (overdue.length > 0 && posting.status !== "attention") {
    posting.status = "attention";
    posting.reason = `${overdue.length} post(s) are past their time and not posted yet. Check the log.`;
  }

  // 3. DM automation (DMs + public comment replies)
  const enabledFlows = flows.filter((f) => f.enabled).length;
  const webhookHb = heartbeats.find((h) => h.source === "webhook:instagram") || null;
  const dmRuns = runs.filter((r) => r.kind.startsWith("dm:") || r.kind === "webhook");
  const lastDmOkRun = dmRuns.find((r) => r.status === "ok") || null;
  const lastDmErrRun = dmRuns.find((r) => r.status === "error") || null;
  const replyRuns = runs.filter((r) => r.kind === "comment:reply");
  const lastReplyOkRun = replyRuns.find((r) => r.status === "ok") || null;
  const lastReplyErrRun = replyRuns.find((r) => r.status === "error") || null;
  const replyFailed = Boolean(lastReplyErrRun && (!lastReplyOkRun || lastReplyErrRun.started_at > lastReplyOkRun.started_at));
  const waitingFollow = entries.filter((e) => e.stage === "awaiting_follow" || e.stage === "awaiting_code").length;
  const waitingFollowUp = entries.filter((e) => e.next_check_at && e.next_check_at <= nowIso && !e.link_clicked_at && !["failed", "completed"].includes(e.stage)).length;
  let dm: HealthAnswer;
  if (enabledFlows === 0) {
    dm = {
      key: "dm", question: "Did DM automation work?", status: "idle", answer: "No DM flow is turned on.",
      last_worked_at: lastDmOkRun?.started_at || null, reason: null,
    };
  } else if (!webhookHb) {
    dm = {
      key: "dm", question: "Did DM automation work?", status: "idle",
      answer: "No Instagram webhook has arrived yet. DM automation is not proven.",
      last_worked_at: lastDmOkRun?.started_at || null,
      reason: "Waiting for the first webhook from Meta. Test with a second Instagram account.",
    };
  } else if (lastDmErrRun && (!lastDmOkRun || lastDmErrRun.started_at > lastDmOkRun.started_at)) {
    dm = {
      key: "dm", question: "Did DM automation work?", status: "attention",
      answer: `The last DM step failed ${timeAgo(lastDmErrRun.started_at, nowMs)}.`,
      last_worked_at: lastDmOkRun?.started_at || null,
      reason: lastDmErrRun.error || lastDmErrRun.message || "Unknown error.",
    };
  } else {
    dm = {
      key: "dm", question: "Did DM automation work?", status: "ok",
      answer: lastDmOkRun
        ? `Yes. The last DM step worked ${timeAgo(lastDmOkRun.started_at, nowMs)}.`
        : "Webhooks arrive, but no DM has been sent yet.",
      last_worked_at: lastDmOkRun?.started_at || null,
      reason: webhookHb ? null : "No webhook has arrived yet.",
    };
  }
  // A failed public comment reply is shown on the health card with the reason, even when the DM itself worked.
  if (replyFailed) {
    dm.status = "attention";
    dm.reason = `The public reply under the comment failed ${timeAgo(lastReplyErrRun!.started_at, nowMs)}: ${lastReplyErrRun!.error || lastReplyErrRun!.message || "unknown error"}. The DM itself may have gone out. Check the event list.`;
  }

  const answers = [scheduler, posting, dm];
  const overall: HealthStatus = answers.some((a) => a.status === "attention" || a.status === "stale")
    ? "attention"
    : answers.every((a) => a.status === "idle") ? "idle" : "ok";

  return {
    generated_at: nowIso,
    mock_mode: isMock(),
    overall,
    answers,
    details: {
      scheduler: { last_tick_at: lastTick?.last_seen_at || null, last_tick_source: lastTick?.source || null, heartbeats },
      posting: {
        last_ok_at: lastPostOkRun?.started_at || null, last_error_at: lastPostErrRun?.started_at || null,
        last_error: lastPostErrRun?.error || lastPostErrRun?.message || null, last_upload_at: lastUploadRun?.started_at || null,
        failed_posts: failedPosts, overdue_posts: overdue.length, scheduled_posts: scheduled,
      },
      dm: {
        last_webhook_at: webhookHb?.last_seen_at || null, last_ok_at: lastDmOkRun?.started_at || null,
        last_error_at: lastDmErrRun?.started_at || null, last_error: lastDmErrRun?.error || lastDmErrRun?.message || null,
        enabled_flows: enabledFlows, waiting_follow: waitingFollow, waiting_follow_up: waitingFollowUp,
        reply_last_ok_at: lastReplyOkRun?.started_at || null,
        reply_last_error_at: lastReplyErrRun?.started_at || null,
        reply_last_error: lastReplyErrRun ? (lastReplyErrRun.error || lastReplyErrRun.message || "Unknown error.") : null,
      },
    },
  };
}

export function healthAsText(h: HealthReport): string {
  const lines = h.answers.map((a) => {
    const mark = a.status === "ok" ? "[OK]" : a.status === "idle" ? "[NOT PROVEN YET]" : "[NEEDS ATTENTION]";
    return `${mark} ${a.question}\n  ${a.answer}${a.reason ? `\n  Reason: ${a.reason}` : ""}\n  Last worked: ${a.last_worked_at ? `${a.last_worked_at} (${timeAgo(a.last_worked_at)})` : "never"}`;
  });
  return `Health check at ${h.generated_at}${h.mock_mode ? " (MOCK MODE: demo data, no real platform calls)" : ""}\n\n${lines.join("\n\n")}`;
}
