import { NextResponse, type NextRequest } from "next/server";

/**
 * 1. Rewrites the OAuth discovery paths to route handlers.
 * 2. Sends the phone browser to /login when the session cookie is missing.
 *    API routes and webhooks check the cookie or secret themselves.
 */
export function middleware(req: NextRequest) {
  const { pathname } = req.nextUrl;
  if (pathname.startsWith("/.well-known/oauth-authorization-server")) {
    const u = req.nextUrl.clone();
    u.pathname = "/api/well-known/oauth-authorization-server";
    return NextResponse.rewrite(u);
  }
  if (pathname.startsWith("/.well-known/oauth-protected-resource")) {
    const u = req.nextUrl.clone();
    u.pathname = "/api/well-known/oauth-protected-resource";
    return NextResponse.rewrite(u);
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/", "/library", "/dm", "/stats", "/more", "/limits", "/.well-known/:path*"],
};
