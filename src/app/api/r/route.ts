import { handleLinkClick, getEntryFlowLinkText } from "@/lib/dm";
import { extractRedirectHosts, isRedirectTargetAllowed } from "@/lib/redirect";

export const dynamic = "force-dynamic";

/**
 * Link click tracker for DMs. Records the click, then forwards the browser to
 * the real link. The redirect target is validated against the hosts that appear
 * in the entry's flow link text, so this is not an open redirect.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const entryId = url.searchParams.get("e") || "";
  const target = url.searchParams.get("u") || "";

  if (entryId) {
    try { await handleLinkClick(entryId); } catch { /* do not block the redirect */ }
  }

  if (!/^https:\/\//i.test(target)) {
    return new Response("Invalid link.", { status: 400 });
  }

  // Only forward to hosts the owner actually configured in this entry's flow.
  const linkText = entryId ? await getEntryFlowLinkText(entryId) : "";
  const allowedHosts = extractRedirectHosts(linkText);
  if (!isRedirectTargetAllowed(target, allowedHosts)) {
    return new Response("This link is not allowed.", { status: 400 });
  }

  return Response.redirect(target, 302);
}
