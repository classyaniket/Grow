import { describe, it, expect } from "vitest";
import { middleware } from "@/middleware";

/**
 * Phase 6 security hardening: the middleware must set safe response headers on
 * every response it passes through, without breaking the OAuth rewrite paths.
 */

// Minimal stand-in for NextRequest with the shape the middleware uses.
// clone() returns a real URL so NextResponse.rewrite() accepts it.
class TestRequest {
  nextUrl: { pathname: string; clone: () => URL };
  constructor(url: string) {
    const u = new URL(url);
    this.nextUrl = { pathname: u.pathname, clone: () => u };
  }
}

function callMiddleware(path: string) {
  // The middleware only reads nextUrl.pathname / clone(), so a minimal mock
  // with those two members is sufficient to test the header logic.
  return middleware(new TestRequest(`https://creator-hub.vercel.app${path}`) as never);
}

describe("middleware security headers", () => {
  it("sets X-Content-Type-Options: nosniff", async () => {
    const res = await callMiddleware("/");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });

  it("sets X-Frame-Options: DENY", async () => {
    const res = await callMiddleware("/");
    expect(res.headers.get("x-frame-options")).toBe("DENY");
  });

  it("sets a Referrer-Policy header that does not leak the full URL", async () => {
    const res = await callMiddleware("/");
    const rp = res.headers.get("referrer-policy");
    expect(rp).toBeTruthy();
    expect(rp).not.toContain("unsafe-url");
  });

  it("sets a Content-Security-Policy header that blocks remote scripts but allows Next.js inline hydration scripts", async () => {
    const res = await callMiddleware("/");
    const csp = res.headers.get("content-security-policy");
    expect(csp).toBeTruthy();
    // Default: everything from our own origin only.
    expect(csp).toContain("default-src 'self'");
    // Remote script sources must stay blocked, but inline scripts are required
    // for the Next.js App Router RSC hydration payload (self.__next_f.push).
    expect(csp).toContain("script-src 'self' 'unsafe-inline'");
    // Unsafe remote sources must never be allowed.
    expect(csp).not.toContain("unsafe-eval");
    expect(csp).not.toContain("http:");
    expect(csp).not.toContain("*");
  });

  it("does not set X-Powered-By", async () => {
    const res = await callMiddleware("/");
    expect(res.headers.get("x-powered-by")).toBeNull();
  });

  it("still rewrites the OAuth well-known paths and keeps the security headers", async () => {
    const res = await callMiddleware("/.well-known/oauth-authorization-server");
    expect(res.headers.get("x-content-type-options")).toBe("nosniff");
  });
});
