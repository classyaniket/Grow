import crypto from "node:crypto";
import { getRepo } from "./repo";
import { b64url, safeEqual } from "./crypto";

export interface McpClient { client_id: string; client_name: string; redirect_uris: string[]; created_at: string }
export interface McpCode { client_id: string; redirect_uri: string; code_challenge: string | null; exp: number }
export interface McpToken { client_id: string; exp: number; created_at: string }

export const TOKEN_TTL_S = 90 * 24 * 3600;

export function mcpPassphrase(): string {
  return process.env.MCP_PASSPHRASE || process.env.APP_PASSPHRASE || (process.env.MOCK_MODE === "1" ? "demo" : "");
}

export async function registerClient(input: { client_name?: string; redirect_uris?: string[] }): Promise<McpClient> {
  const uris = Array.isArray(input.redirect_uris) ? input.redirect_uris.filter((u) => typeof u === "string" && u.length < 500).slice(0, 5) : [];
  if (!uris.length) throw new Error("redirect_uris is required.");
  const client: McpClient = { client_id: "mcp_" + crypto.randomBytes(12).toString("hex"), client_name: String(input.client_name || "MCP client").slice(0, 80), redirect_uris: uris, created_at: new Date().toISOString() };
  const repo = await getRepo();
  await repo.setKV(`mcp:client:${client.client_id}`, client);
  return client;
}

export async function getClient(clientId: string): Promise<McpClient | null> {
  const repo = await getRepo();
  return await repo.getKV<McpClient>(`mcp:client:${clientId}`);
}

export async function issueCode(input: { client_id: string; redirect_uri: string; code_challenge?: string | null }): Promise<string> {
  const code = crypto.randomBytes(24).toString("base64url");
  const data: McpCode = { client_id: input.client_id, redirect_uri: input.redirect_uri, code_challenge: input.code_challenge || null, exp: Date.now() + 10 * 60_000 };
  const repo = await getRepo();
  await repo.setKV(`mcp:code:${code}`, data);
  return code;
}

function pkceOk(verifier: string, challenge: string): boolean {
  const hash = crypto.createHash("sha256").update(verifier).digest("base64url");
  return safeEqual(hash, challenge);
}

export async function exchangeCode(input: { code: string; client_id?: string; redirect_uri?: string; code_verifier?: string }): Promise<{ access_token: string; token_type: string; expires_in: number }> {
  const repo = await getRepo();
  const data = await repo.getKV<McpCode>(`mcp:code:${input.code}`);
  if (!data || data.exp < Date.now()) throw new Error("invalid_grant: code is unknown or expired");
  if (input.client_id && input.client_id !== data.client_id) throw new Error("invalid_grant: client mismatch");
  if (input.redirect_uri && input.redirect_uri !== data.redirect_uri) throw new Error("invalid_grant: redirect_uri mismatch");
  if (data.code_challenge) {
    if (!input.code_verifier || !pkceOk(input.code_verifier, data.code_challenge)) throw new Error("invalid_grant: PKCE check failed");
  }
  await repo.delKV(`mcp:code:${input.code}`);
  const token = "mcp_at_" + crypto.randomBytes(24).toString("base64url");
  const rec: McpToken = { client_id: data.client_id, exp: Date.now() + TOKEN_TTL_S * 1000, created_at: new Date().toISOString() };
  await repo.setKV(`mcp:token:${token}`, rec);
  return { access_token: token, token_type: "Bearer", expires_in: TOKEN_TTL_S };
}

export async function verifyMcpToken(token: string): Promise<boolean> {
  if (!token) return false;
  const staticToken = process.env.MCP_TOKEN || "";
  if (staticToken && safeEqual(token, staticToken)) return true;
  const repo = await getRepo();
  const rec = await repo.getKV<McpToken>(`mcp:token:${token}`);
  return Boolean(rec && rec.exp > Date.now());
}

export function buildRedirect(redirectUri: string, params: Record<string, string>): string {
  const u = new URL(redirectUri);
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v);
  return u.toString();
}

export function randomState(): string {
  return b64url(crypto.randomBytes(8).toString("hex"));
}
