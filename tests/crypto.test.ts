import { describe, it, expect, beforeEach, afterEach } from "vitest";

const savedEnv = { ...process.env };

beforeEach(() => {
  // Isolate from the host environment for each test.
  for (const k of Object.keys(process.env)) {
    if (k.startsWith("TOKEN_ENC_KEY") || k.startsWith("APP_SECRET") || k.startsWith("MOCK_MODE") || k.startsWith("NODE_ENV")) {
      delete process.env[k];
    }
  }
});

afterEach(() => {
  process.env = { ...savedEnv };
});

describe("crypto token encryption", () => {
  it("encrypts and decrypts round-trip with a real key", async () => {
    process.env.TOKEN_ENC_KEY = "a-real-32-byte-test-key-value-0001";
    const { encrypt, decrypt } = await import("@/lib/crypto");
    const secret = "access-token-abc123";
    const enc = encrypt(secret);
    expect(enc).not.toContain(secret);
    expect(decrypt(enc)).toBe(secret);
  });

  it("uses a distinct ciphertext for the same plaintext (random IV)", async () => {
    process.env.TOKEN_ENC_KEY = "a-real-32-byte-test-key-value-0001";
    const { encrypt } = await import("@/lib/crypto");
    expect(encrypt("same")).not.toBe(encrypt("same"));
  });

  it("in MOCK_MODE, falls back to a stable dev key without throwing", async () => {
    process.env.MOCK_MODE = "1";
    const { encrypt, decrypt } = await import("@/lib/crypto");
    const enc = encrypt("mock-token");
    expect(decrypt(enc)).toBe("mock-token");
  });

  it("in production without TOKEN_ENC_KEY, encryption fails closed (throws)", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    // No TOKEN_ENC_KEY, no APP_SECRET, not mock.
    const { encrypt } = await import("@/lib/crypto");
    expect(() => encrypt("must-not-be-encrypted-with-a-known-key")).toThrow();
  });

  it("in production without TOKEN_ENC_KEY, hmac fails closed (throws)", async () => {
    (process.env as Record<string, string>).NODE_ENV = "production";
    const { hmac } = await import("@/lib/crypto");
    expect(() => hmac("payload")).toThrow();
  });

  it("hmac is deterministic with a real key", async () => {
    process.env.APP_SECRET = "a-real-secret-value-for-hmac-testing";
    const { hmac } = await import("@/lib/crypto");
    expect(hmac("x")).toBe(hmac("x"));
    expect(hmac("x")).not.toBe(hmac("y"));
  });

  it("decrypt of a non-v1 blob is returned as-is (backward compat)", async () => {
    process.env.TOKEN_ENC_KEY = "a-real-32-byte-test-key-value-0001";
    const { decrypt } = await import("@/lib/crypto");
    expect(decrypt("plain-legacy-value")).toBe("plain-legacy-value");
  });
});
