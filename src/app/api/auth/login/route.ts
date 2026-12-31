import { checkPassphrase, makeSessionToken, COOKIE, SESSION_COOKIE_OPTIONS, appPassphrase } from "@/lib/auth";
import { bad, json, readJson } from "@/lib/api";
import { rateLimitRequest } from "@/lib/ratelimit";

// Login is authentication-sensitive: cap brute-force attempts per IP.
const LOGIN_LIMIT = 10;
const LOGIN_WINDOW_MS = 60_000;

export async function POST(req: Request) {
  const limited = await rateLimitRequest(req, "login", { limit: LOGIN_LIMIT, windowMs: LOGIN_WINDOW_MS });
  if (limited) return limited;

  const body = await readJson<{ passphrase?: string }>(req);
  if (!appPassphrase()) return bad("APP_PASSPHRASE is not set on the server. Add it before you log in.");
  if (!checkPassphrase(String(body.passphrase || ""))) return bad("Wrong passphrase.", 401);
  const res = json({ ok: true });
  res.headers.append("set-cookie", `${COOKIE}=${makeSessionToken()}; Path=/; HttpOnly; SameSite=Lax; Max-Age=${SESSION_COOKIE_OPTIONS.maxAge}${SESSION_COOKIE_OPTIONS.secure ? "; Secure" : ""}`);
  return res;
}
