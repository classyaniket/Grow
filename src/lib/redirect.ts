/**
 * Safe redirect target validation for the DM link-click tracker (/api/r).
 *
 * The tracker forwards the browser to the URL an owner put in a DM flow's link
 * text. Without validation, /api/r?u=<any https url> is an open redirect. We
 * tie the redirect to the entry: only hosts that actually appear in that
 * entry's flow link text are allowed, so an attacker cannot craft an arbitrary
 * redirect target.
 */

/** Extract the hostnames of every https:// URL found in a block of text. */
export function extractRedirectHosts(linkText: string): Set<string> {
  const hosts = new Set<string>();
  if (!linkText) return hosts;
  // Match http(s) URLs. We only keep https; the tracker should not forward to
  // plaintext http targets.
  const matches = linkText.matchAll(/https:\/\/[^\s<>"']+/gi);
  for (const m of matches) {
    try {
      const u = new URL(m[0]);
      if (u.protocol === "https:") hosts.add(u.hostname.toLowerCase());
    } catch {
      // Malformed URL: ignore it.
    }
  }
  return hosts;
}

/**
 * Decide whether a redirect target is allowed given the set of hosts extracted
 * from the entry's flow link text. The target must be a well-formed https URL
 * with no userinfo, whose hostname is in the allowlist.
 */
export function isRedirectTargetAllowed(target: string, allowedHosts: Set<string>): boolean {
  if (!target) return false;
  let u: URL;
  try {
    u = new URL(target);
  } catch {
    return false;
  }
  if (u.protocol !== "https:") return false;
  if (u.username || u.password) return false; // reject userinfo
  if (allowedHosts.size === 0) return false;
  return allowedHosts.has(u.hostname.toLowerCase());
}
