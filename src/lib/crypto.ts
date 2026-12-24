import crypto from "node:crypto";

export const isMock = () => process.env.MOCK_MODE === "1" || process.env.MOCK_MODE === "true";

function key(): Buffer {
  const raw = process.env.TOKEN_ENC_KEY || process.env.APP_SECRET || "";
  if (!raw) return crypto.createHash("sha256").update("creator-hub-dev-only-key").digest();
  return crypto.createHash("sha256").update(raw).digest();
}

export function encrypt(plain: string): string {
  if (!plain) return "";
  const iv = crypto.randomBytes(12);
  const c = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const ct = Buffer.concat([c.update(plain, "utf8"), c.final()]);
  const tag = c.getAuthTag();
  return ["v1", iv.toString("base64"), tag.toString("base64"), ct.toString("base64")].join(":");
}

export function decrypt(enc: string): string {
  if (!enc) return "";
  if (!enc.startsWith("v1:")) return enc;
  try {
    const [, ivB, tagB, ctB] = enc.split(":");
    const d = crypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(ivB, "base64"));
    d.setAuthTag(Buffer.from(tagB, "base64"));
    return Buffer.concat([d.update(Buffer.from(ctB, "base64")), d.final()]).toString("utf8");
  } catch {
    return "";
  }
}

export function hmac(input: string): string {
  const secret = process.env.APP_SECRET || process.env.TOKEN_ENC_KEY || "creator-hub-dev-secret";
  return crypto.createHmac("sha256", secret).update(input).digest("base64url");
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
