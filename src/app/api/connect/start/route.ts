import { requireOwner } from "@/lib/auth";
import { b64url, hmac, isMock } from "@/lib/crypto";
import { bad, appUrl } from "@/lib/api";
import { getRepo } from "@/lib/repo";
import { ytAuthUrl } from "@/lib/youtube";
import { igAuthUrl } from "@/lib/instagram";
import { defaultAccountName, nextAccountColor } from "@/lib/accounts";
import { MAX_ACCOUNTS_PER_PLATFORM, type Account } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const url = new URL(req.url);
  const provider = url.searchParams.get("provider") === "instagram" ? "instagram" : "youtube";

  if (isMock()) {
    const repo = await getRepo();
    const accounts = await repo.listAccounts();
    const connected = accounts.filter((a) => a.provider === provider && a.status === "connected");
    if (connected.length >= MAX_ACCOUNTS_PER_PLATFORM) {
      return Response.redirect(`${appUrl(req)}/more?connect_error=${encodeURIComponent(`You already have ${MAX_ACCOUNTS_PER_PLATFORM} connected ${provider === "youtube" ? "YouTube" : "Instagram"} accounts. Disconnect one first. Mock mode: no real account was added.`)}`, 302);
    }
    const n = accounts.filter((a) => a.provider === provider).length + 1;
    const acc: Account = {
      id: `a_${provider === "youtube" ? "yt" : "ig"}_mock${n}_${Date.now().toString(36)}`, provider,
      platform_id: provider === "youtube" ? `UCmock${n}` : `1789mock${n}`,
      handle: provider === "youtube" ? `Mock Channel ${n}` : `mock.creator${n}`,
      name: defaultAccountName(provider, n - 1), color: nextAccountColor(accounts, provider),
      access_token_enc: "", refresh_token_enc: "", expires_at: null, scopes: "mock",
      status: "connected", detail: "Mock mode: no real account is connected.", connected_at: new Date().toISOString(),
    };
    await repo.addAccount(acc);
    return Response.redirect(`${appUrl(req)}/more?mock_connected=${provider}`, 302);
  }

  const base = appUrl(req);
  process.env.APP_URL = process.env.APP_URL || base;
  const payload = b64url(JSON.stringify({ p: provider, exp: Date.now() + 10 * 60_000 }));
  const state = `${payload}.${hmac(payload)}`;
  try {
    const target = provider === "youtube" ? ytAuthUrl(state) : igAuthUrl(state);
    return Response.redirect(target, 302);
  } catch (e) {
    return bad(e instanceof Error ? e.message : "Could not start the connection.");
  }
}
