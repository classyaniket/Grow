import { handleLinkClick } from "@/lib/dm";

export const dynamic = "force-dynamic";

/** Link click tracker for DMs. Records the click, then forwards to the real link. */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const entryId = url.searchParams.get("e") || "";
  const target = url.searchParams.get("u") || "";
  if (entryId) {
    try { await handleLinkClick(entryId); } catch { /* do not block the redirect */ }
  }
  if (!/^https?:\/\//i.test(target)) {
    return new Response("Invalid link.", { status: 400 });
  }
  return Response.redirect(target, 302);
}
