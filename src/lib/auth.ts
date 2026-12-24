import { cookies } from "next/headers";
import { hmac, safeEqual, b64url, unb64url } from "./crypto";
import { isMock } from "./crypto";

export const COOKIE = "ch_session";
const MAX_AGE_S = 60 * 60 * 24 * 30;

export function appPassphrase(): string {
  return process.env.APP_PASSPHRASE || (isMock() ? "demo" : "");
}

export function makeSessionToken(): string {
  const payload = b64url(JSON.stringify({ exp: Date.now() + MAX_AGE_S * 1000 }));
  return `${payload}.${hmac(payload)}`;
}

export function verifySessionToken(token: string | undefined | null): boolean {
  if (!token) return false;
  const [payload, sig] = token.split(".");
  if (!payload || !sig) return false;
  if (!safeEqual(hmac(payload), sig)) return false;
  try {
    const data = JSON.parse(unb64url(payload));
    return typeof data.exp === "number" && data.exp > Date.now();
  } catch {
    return false;
  }
}

export function checkPassphrase(input: string): boolean {
  const expected = appPassphrase();
  if (!expected) return false;
  return safeEqual(input, expected);
}

export async function isOwner(): Promise<boolean> {
  const jar = await cookies();
  return verifySessionToken(jar.get(COOKIE)?.value);
}

export function unauthorized(): Response {
  return Response.json({ error: "unauthorized" }, { status: 401 });
}

export async function requireOwner(): Promise<Response | null> {
  return (await isOwner()) ? null : unauthorized();
}

export function checkCronAuth(req: Request): boolean {
  const secret = process.env.CRON_SECRET || "";
  if (isMock() && !secret) return true;
  if (!secret) return false;
  const h = req.headers.get("authorization") || "";
  if (h.startsWith("Bearer ") && safeEqual(h.slice(7), secret)) return true;
  const x = req.headers.get("x-cron-secret") || "";
  return safeEqual(x, secret);
}

export const SESSION_COOKIE_OPTIONS = {
  httpOnly: true,
  sameSite: "lax" as const,
  path: "/",
  maxAge: MAX_AGE_S,
  secure: process.env.NODE_ENV === "production",
};
