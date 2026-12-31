import crypto from "node:crypto";

export const isMock = () => process.env.MOCK_MODE === "1" || process.env.MOCK_MODE === "true";

/**
 * True when running as a real (non-mock) production server. We must never fall
 * back to a hardcoded key in production: a known key would make stored OAuth
 * tokens (AES-256-GCM) and session HMACs effectively unprotected.
 */
function isProduction(): boolean {
  return process.env.NODE_ENV === "production" && !isMock();
}

/** Fail closed in production if no encryption key is configured. Dev/mock keeps a stable fallback. */
function key(): Buffer {
  const raw = process.env.TOKEN_ENC_KEY || process.env.APP_SECRET || "";
  if (!raw) {
    if (isProduction()) {
      throw new Error(
        "TOKEN_ENC_KEY is not set. Refusing to encrypt/decrypt tokens with a default key. Set TOKEN_ENC_KEY in the environment and redeploy.",
      );
    }
    return crypto.createHash("sha256").update("creator-hub-dev-only-key").digest();
  }
  return crypto.createHash("sha256").update(raw).digest();
}

export function encrypt(plain: string): string {
  if (!plain) return "";
  // Resolve the key up-front so a missing production key fails fast and loudly.
  const k = key();
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", k, iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const tag = c.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decrypt(enc: string): string {
  if (!enc) return "";
  if (!enc.startsWith("v1:")) return enc; // Legacy/plain value: pass through unchanged.
  // Resolve the key up-front so a missing production key fails fast rather than
  // silently returning "" and masking a real data-decryption problem.
  const k = key();
  try {
    const [, ivB, tagB, ctB] = enc.split(":");
    const d = crypto.createDecipheriv("aes-256-gcm", k, Buffer.from(ivB, "base64"));
    d.setAuthTag(Buffer.from(tagB, "base64"));
    return Buffer.concat([d.update(Buffer.from(ctB, "base64")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function hmac(input: string): string {
  const raw = process.env.APP_SECRET || process.env.TOKEN_ENC_KEY || "";
  if (!raw) {
    if (isProduction()) {
      throw new Error(
        "APP_SECRET / TOKEN_ENC_KEY is not set. Refusing to sign with a default secret. Set the secret in the environment and redeploy.",
      );
    }
    return crypto.createHmac("sha256", "creator-hub-dev-secret").update(input).digest("base64url");
  }
  return crypto.createHmac("sha256", raw).update(input).digest("base64url");
}

export function safeEqual(a: string, b: string): boolean {
  const ba = Buffer.from(a || "");
  const bb = Buffer.from(b || "");
  if (ba.length !== bb.length) return false;
  return crypto.timingSafeEqual(ba, bb);
}

export function newId(): string {
  return crypto.randomUUID();
}

export function b64url(s: string): string {
  return Buffer.from(s, "utf8").toString("base64url");
}

export function unb64url(s: string): string {
  return Buffer.from(s, "base64url").toString("utf8");
}

export function verifyMetaSignature(rawBody: string, header: string | null, appSecret: string): boolean {
  if (!appSecret) return false;
  if (!header || !header.startsWith("sha256=")) return false;
  const expected = "sha256=" + crypto.createHmac("sha256", appSecret).update(rawBody, "utf8").digest("hex");
  return safeEqual(expected, header);
}
