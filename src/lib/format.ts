export function timeAgo(iso: string | null | undefined, nowMs = Date.now()): string {
  if (!iso) return "never";
  const diff = Math.max(0, nowMs - new Date(iso).getTime());
  const m = Math.floor(diff / 60_000);
  if (m < 1) return "just now";
  if (m < 60) return `${m} min ago`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.floor(h / 24);
  return `${d} day${d === 1 ? "" : "s"} ago`;
}

export function fmtDateTime(iso: string | null | undefined, timezone?: string): string {
  if (!iso) return "-";
  try {
    return new Date(iso).toLocaleString("en-GB", {
      day: "2-digit", month: "short", hour: "2-digit", minute: "2-digit", hour12: false,
      timeZone: timezone || undefined,
    });
  } catch {
    return new Date(iso).toISOString().slice(0, 16).replace("T", " ");
  }
}

export function fmtNum(n: number | null | undefined): string {
  if (n == null) return "-";
  if (n >= 1_000_000) return (n / 1_000_000).toFixed(1) + "M";
  if (n >= 10_000) return (n / 1_000).toFixed(1) + "k";
  return String(n);
}

export function toLocalInput(iso: string | null | undefined): string {
  if (!iso) return "";
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function fromLocalInput(v: string): string | null {
  if (!v) return null;
  const d = new Date(v);
  return isNaN(d.getTime()) ? null : d.toISOString();
}

export const STAGE_LABEL: Record<string, string> = {
  entered: "Entered",
  prompt_sent: "Prompt sent",
  awaiting_follow: "Waiting for follow",
  awaiting_code: "Waiting for DONE reply",
  follow_confirmed: "Follow confirmed by API",
  link_sent: "Link sent",
  completed: "Link clicked",
  failed: "Failed",
  no_follow_up: "No follow-up possible",
};

export const POST_STATUS_LABEL: Record<string, string> = {
  scheduled: "Scheduled",
  working: "Working",
  posted: "Posted",
  failed: "Failed",
  cancelled: "Cancelled",
};
