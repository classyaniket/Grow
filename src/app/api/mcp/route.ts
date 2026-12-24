import { verifyMcpToken } from "@/lib/mcpAuth";
import { TOOLS, callTool, SERVER_INFO } from "@/lib/mcp";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
export const maxDuration = 60;

function baseUrl(req: Request): string {
  const host = req.headers.get("host") || "";
  return (process.env.APP_URL || (host ? `${req.headers.get("x-forwarded-proto") || "https"}://${host}` : "")).replace(/\/$/, "");
}

async function authorized(req: Request): Promise<boolean> {
  const h = req.headers.get("authorization") || "";
  if (!h.startsWith("Bearer ")) return false;
  return verifyMcpToken(h.slice(7).trim());
}

interface RpcRequest { jsonrpc?: string; id?: string | number | null; method?: string; params?: Record<string, unknown> }

async function handleRpc(msg: RpcRequest): Promise<Record<string, unknown> | null> {
  const id = msg.id ?? null;
  const method = msg.method || "";
  const params = msg.params || {};
  const ok = (result: unknown) => ({ jsonrpc: "2.0", id, result });
  const fail = (code: number, message: string) => ({ jsonrpc: "2.0", id, error: { code, message } });

  if (method === "notifications/initialized" || method.startsWith("notifications/")) return null;

  try {
    if (method === "initialize") {
      const asked = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const supported = ["2025-06-18", "2025-03-26", "2024-11-05"];
      return ok({
        protocolVersion: supported.includes(asked) ? asked : supported[0],
        capabilities: { tools: { listChanged: false } },
        serverInfo: SERVER_INFO,
        instructions: "Tools for one creator's social media automation. When the owner asks if automation is working, call health_check and report exactly what it returns. Never say a follow was confirmed unless the data shows follow_confirmed=true or 'confirmed by Instagram API'. If a status is idle, stale or attention, say so plainly and give the reason. UPLOAD LOOP: when the owner asks to upload or post a video, call request_upload_link, give the link to the owner, wait for the owner to upload on the phone and confirm, then call check_upload. NEVER call post_to_platforms before check_upload says ARRIVED with status ready. You write the caption and description; the app never writes them for you. Call suggest_caption only when the owner asks for caption help.",
      });
    }
    if (method === "ping") return ok({});
    if (method === "tools/list") return ok({ tools: TOOLS });
    if (method === "resources/list") return ok({ resources: [] });
    if (method === "prompts/list") return ok({ prompts: [] });
    if (method === "tools/call") {
      const name = String(params.name || "");
      if (!TOOLS.some((t) => t.name === name)) return fail(-32602, `Unknown tool: ${name}`);
      const r = await callTool(name, (params.arguments as Record<string, unknown>) || {});
      return ok({ content: [{ type: "text", text: r.text }], isError: r.isError });
    }
    return fail(-32601, `Method not found: ${method}`);
  } catch (e) {
    return fail(-32603, e instanceof Error ? e.message : "Internal error");
  }
}

export async function POST(req: Request) {
  if (!(await authorized(req))) {
    return new Response(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32001, message: "Unauthorized. Connect with OAuth or a bearer token." } }), {
      status: 401,
      headers: { "content-type": "application/json", "www-authenticate": `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource"` },
    });
  }
  let body: RpcRequest | RpcRequest[];
  try {
    body = await req.json();
  } catch {
    return Response.json({ jsonrpc: "2.0", id: null, error: { code: -32700, message: "Parse error" } }, { status: 400 });
  }
  if (Array.isArray(body)) {
    const out = [];
    for (const m of body) { const r = await handleRpc(m); if (r) out.push(r); }
    if (!out.length) return new Response(null, { status: 202 });
    return Response.json(out);
  }
  const result = await handleRpc(body);
  if (!result) return new Response(null, { status: 202 });
  return Response.json(result, { headers: { "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  return new Response(JSON.stringify({ error: "Use POST for MCP JSON-RPC. OAuth metadata: /.well-known/oauth-protected-resource" }), {
    status: 405, headers: { allow: "POST", "content-type": "application/json", "www-authenticate": `Bearer resource_metadata="${baseUrl(req)}/.well-known/oauth-protected-resource"` },
  });
}

export async function DELETE() {
  return new Response(null, { status: 204 });
}
