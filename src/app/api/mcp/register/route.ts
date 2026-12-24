import { json } from "@/lib/api";
import { registerClient } from "@/lib/mcpAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/** OAuth dynamic client registration for MCP clients such as Claude. */
export async function POST(req: Request) {
  try {
    const body = (await req.json()) as { client_name?: string; redirect_uris?: string[] };
    const c = await registerClient(body);
    return json({
      client_id: c.client_id, client_name: c.client_name, redirect_uris: c.redirect_uris,
      grant_types: ["authorization_code"], response_types: ["code"], token_endpoint_auth_method: "none",
      client_id_issued_at: Math.floor(Date.now() / 1000),
    }, 201);
  } catch (e) {
    return json({ error: "invalid_client_metadata", error_description: e instanceof Error ? e.message : "Registration failed" }, 400);
  }
}
