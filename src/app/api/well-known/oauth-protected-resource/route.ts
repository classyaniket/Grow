import { json } from "@/lib/api";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const host = req.headers.get("host") || "";
  const base = (process.env.APP_URL || (host ? `${req.headers.get("x-forwarded-proto") || "https"}://${host}` : "")).replace(/\/$/, "");
  return json({
    resource: base,
    authorization_servers: [base],
    bearer_methods_supported: ["header"],
    scopes_supported: ["mcp"],
    resource_name: "Creator Hub MCP",
  });
}
