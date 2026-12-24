import { json } from "@/lib/api";
import { exchangeCode } from "@/lib/mcpAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** OAuth token endpoint for MCP clients. Accepts form posts. */
export async function POST(req: Request) {
  let p: Record<string, string> = {};
  const ct = req.headers.get("content-type") || "";
  try {
    if (ct.includes("application/json")) {
      p = (await req.json()) as Record<string, string>;
    } else {
      const form = await req.formData();
      for (const [k, v] of form.entries()) p[k] = String(v);
    }
  } catch {
    return json({ error: "invalid_request" }, 400);
  }
  if (p.grant_type !== "authorization_code") {
    return json({ error: "unsupported_grant_type", error_description: "Only authorization_code is supported. Connect again from Claude when the token expires." }, 400);
  }
  try {
    const tok = await exchangeCode({ code: p.code || "", client_id: p.client_id, redirect_uri: p.redirect_uri, code_verifier: p.code_verifier });
    return json(tok);
  } catch (e) {
    return json({ error: "invalid_grant", error_description: e instanceof Error ? e.message : "Token exchange failed" }, 400);
  }
}
