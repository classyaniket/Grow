import { checkCronAuth } from "@/lib/auth";
import { json } from "@/lib/api";
import { runTick } from "@/lib/tick";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

async function handle(req: Request) {
  if (!checkCronAuth(req)) return json({ error: "unauthorized" }, 401);
  const url = new URL(req.url);
  const asked = url.searchParams.get("source");
  const isVercelCron = req.headers.get("x-vercel-cron") === "1";
  const trigger = asked === "manual" ? "manual" : isVercelCron && !asked ? "vercel-daily" : "cron-job.org";
  const result = await runTick(trigger, `tick:${trigger}`);
  return json(result, result.ok ? 200 : 500);
}

export async function GET(req: Request) { return handle(req); }
export async function POST(req: Request) { return handle(req); }
