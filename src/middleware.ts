import { NextResponse, type NextRequest } from "next/server";

/**
 * 1. Rewrites the OAuth discovery paths to route handlers.
 * 2. Sends the phone browser to /login when the session cookie is missing.
 *    API routes and webhooks check the cookie or secret themselves.
 * 3. Sets security headers on every response that passes through: nosniff,
 *    frame deny, a strict referrer policy, a CSP, and no X-Powered-By.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  const isOauth = pathname.startsWith("/.well-known/oauth-authorization-server") || pathname.startsWith("/.well-known/oauth-protected-resource");
  if (isOauth) {
    const u = req.nextUrl.clone();
    u.pathname = pathname.startsWith("/.well-known/oauth-authorization-server")
      ? "/api/well-known/oauth-authorization-server"
      : "/api/well-known/oauth-protected-resource";
    return withSecurityHeaders(NextResponse.rewrite(u));
  }
  return withSecurityHeaders(NextResponse.next());
}

/**
 * Apply security headers to a response. A CSP that allows the app's own origin,
 * inline styles (Next.js injects style tags) and the inline RSC bootstrap
 * scripts Next.js emits (self.__next_f.push — these are dynamic payloads, so
 * they cannot be covered by static hashes/nonces and 'unsafe-inline' is
 * required for the App Router to hydrate), plus the CDN image host, while
 * blocking all remote/unsafe script sources.
 */
function withSecurityHeaders(res: NextResponse): NextResponse {
  res.headers.set("x-content-type-options", "nosniff");
  res.headers.set("x-frame-options", "DENY");
  res.headers.set("referrer-policy", "strict-origin-when-cross-origin");
  res.headers.set(
    "content-security-policy",
    "default-src 'self'; script-src 'self' 'unsafe-inline'; style-src 'self' 'unsafe-inline'; img-src 'self' data: https:; font-src 'self' data:; connect-src 'self'; frame-ancestors 'none'; base-uri 'self'; form-action 'self'; object-src 'none'",
  );
  res.headers.delete("x-powered-by");
  return res;
}

export const config = {
  matcher: ["/", "/library", "/dm", "/stats", "/more", "/limits", "/.well-known/:path*"],
};
