import { safeEqual } from "@/lib/crypto";
import { buildRedirect, getClient, issueCode, mcpPassphrase } from "@/lib/mcpAuth";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

function page(opts: { clientName: string; hidden: Record<string, string>; error?: string }): Response {
  const hidden = Object.entries(opts.hidden).filter(([, v]) => v).map(([k, v]) => `<input type="hidden" name="${k.replace(/[^a-z_]/gi, "")}" value="${v.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]!))}">`).join("");
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Connect Claude to Creator Hub</title>
<style>body{font-family:system-ui,-apple-system,Segoe UI,Roboto,sans-serif;background:#0f1115;color:#eef1f6;margin:0;padding:24px;display:flex;justify-content:center}main{max-width:420px;width:100%;background:#171a21;border:1px solid #2a2f3a;border-radius:16px;padding:20px}h1{font-size:20px;margin:0 0 8px}p{color:#aab3c0;line-height:1.45;font-size:15px}label{display:block;margin:16px 0 6px;font-size:14px;color:#c9d1dc}input[type=password]{width:100%;box-sizing:border-box;padding:14px;border-radius:10px;border:1px solid #333a47;background:#0f1115;color:#fff;font-size:16px}button{margin-top:16px;width:100%;padding:14px;border-radius:10px;border:0;background:#3b82f6;color:#fff;font-size:16px;font-weight:600}.err{background:#3b1418;border:1px solid #7a2630;color:#ffb4bb;padding:10px;border-radius:10px;font-size:14px}</style></head>
<body><main><h1>Connect Claude to Creator Hub</h1><p><b>${opts.clientName}</b> asks to read your stats, comments and logs, and to run actions you allow (upload, schedule, DM flows, reports).</p>
${opts.error ? `<p class="err">${opts.error}</p>` : ""}
<form method="post">${hidden}<label for="p">Your MCP passphrase</label><input id="p" name="passphrase" type="password" autocomplete="current-password" required autofocus><button type="submit">Allow access</button></form>
<p style="font-size:13px">Enter the MCP passphrase you saved on the server. It is never shown to Claude.</p></main></body></html>`;
  return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" } });
}

export async function GET(req: Request) {
  const u = new URL(req.url);
  const clientId = u.searchParams.get("client_id") || "";
  const redirectUri = u.searchParams.get("redirect_uri") || "";
  const client = clientId ? await getClient(clientId) : null;
  if (!client) return new Response("Unknown MCP client. Open the connection again from Claude.", { status: 400 });
  if (!client.redirect_uris.includes(redirectUri)) return new Response("redirect_uri is not registered for this client.", { status: 400 });
  return page({
    clientName: client.client_name,
    hidden: {
      client_id: clientId, redirect_uri: redirectUri, state: u.searchParams.get("state") || "",
      code_challenge: u.searchParams.get("code_challenge") || "", code_challenge_method: u.searchParams.get("code_challenge_method") || "",
      response_type: u.searchParams.get("response_type") || "code", scope: u.searchParams.get("scope") || "mcp",
    },
  });
}

export async function POST(req: Request) {
  const form = await req.formData();
  const f = (k: string) => String(form.get(k) || "");
  const clientId = f("client_id");
  const redirectUri = f("redirect_uri");
  const client = clientId ? await getClient(clientId) : null;
  const hidden = {
    client_id: clientId, redirect_uri: redirectUri, state: f("state"), code_challenge: f("code_challenge"),
    code_challenge_method: f("code_challenge_method"), response_type: f("response_type") || "code", scope: f("scope") || "mcp",
  };
  if (!client || !client.redirect_uris.includes(redirectUri)) return new Response("Invalid client or redirect_uri.", { status: 400 });
  const expected = mcpPassphrase();
  if (!expected) return page({ clientName: client.client_name, hidden, error: "MCP_PASSPHRASE is not set on the server. Add it in Vercel, then try again." });
  if (!safeEqual(f("passphrase"), expected)) return page({ clientName: client.client_name, hidden, error: "Wrong passphrase. Try again." });
  const code = await issueCode({ client_id: clientId, redirect_uri: redirectUri, code_challenge: hidden.code_challenge || null });
  const target = buildRedirect(redirectUri, { code, ...(hidden.state ? { state: hidden.state } : {}) });
  return Response.redirect(target, 302);
}
