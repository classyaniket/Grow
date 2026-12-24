import { requireOwner } from "@/lib/auth";
import { encrypt, hmac, isMock, safeEqual, unb64url } from "@/lib/crypto";
import { getRepo } from "@/lib/repo";
import { ytChannel, ytExchangeCode } from "@/lib/youtube";
import { igExchangeCode, igMe } from "@/lib/instagram";
import { appUrl } from "@/lib/api";
import { defaultAccountName, nextAccountColor } from "@/lib/accounts";
import { MAX_ACCOUNTS_PER_PLATFORM, type Account } from "@/lib/types";

export const dynamic = "force-dynamic";

export async function GET(req: Request) {
  const unauth = await requireOwner();
  if (unauth) return unauth;
  const url = new URL(req.url);
  const base = appUrl(req);
  const provider = url.searchParams.get("provider") === "instagram" ? "instagram" : "youtube";
  const back = (q: string) => Response.redirect(`${base}/more?${q}`, 302);

  if (isMock()) return back(`mock_connected=${provider}`);

  const oauthError = url.searchParams.get("error_description") || url.searchParams.get("error");
  if (oauthError) return back(`connect_error=${encodeURIComponent(`${provider}: ${oauthError}`)}`);
  const code = url.searchParams.get("code") || "";
  const state = url.searchParams.get("state") || "";
  const hashIdx = code.indexOf("#_");
  const cleanCode = hashIdx >= 0 ? code.slice(0, hashIdx) : code;

  // Check the state we made in /api/connect/start
  const [payload, sig] = state.split(".");
  try {
    if (!payload || !sig || !safeEqual(hmac(payload), sig)) throw new Error("bad state signature");
    const data = JSON.parse(unb64url(payload));
    if (data.p !== provider || data.exp < Date.now()) throw new Error("state expired");
  } catch {
    return back(`connect_error=${encodeURIComponent("The login link expired. Tap Connect again.")}`);
  }
  if (!cleanCode) return back(`connect_error=${encodeURIComponent("No code came back from the login page.")}`);

  process.env.APP_URL = process.env.APP_URL || base;
  const repo = await getRepo();
  try {
    // One platform id for one person/channel, one account row per platform id.
    const finish = async (platformId: string, handle: string, accessEnc: string, refreshEnc: string, expiresAt: string, scopes: string) => {
      const accounts = await repo.listAccounts();
      const existing = accounts.find((a) => a.provider === provider && a.platform_id === platformId);
      if (existing) {
        await repo.updateAccount(existing.id, {
          handle, access_token_enc: accessEnc, refresh_token_enc: refreshEnc,
          expires_at: expiresAt, scopes, status: "connected", detail: null,
        });
        return;
      }
      const connected = accounts.filter((a) => a.provider === provider && a.status === "connected");
      if (connected.length >= MAX_ACCOUNTS_PER_PLATFORM) {
        throw new Error(`You already have ${MAX_ACCOUNTS_PER_PLATFORM} connected ${provider === "youtube" ? "YouTube" : "Instagram"} accounts. Disconnect one in More, then connect this one.`);
      }
      const count = accounts.filter((a) => a.provider === provider).length;
      const acc: Account = {
        id: `a_${provider === "youtube" ? "yt" : "ig"}_${platformId.replace(/[^a-z0-9]/gi, "").slice(-8) || Date.now().toString(36)}`,
        provider, platform_id: platformId, handle,
        name: defaultAccountName(provider, count), color: nextAccountColor(accounts, provider),
        access_token_enc: accessEnc, refresh_token_enc: refreshEnc, expires_at: expiresAt, scopes,
        status: "connected", detail: null, connected_at: new Date().toISOString(),
      };
      await repo.addAccount(acc);
    };

    if (provider === "youtube") {
      const tok = await ytExchangeCode(cleanCode);
      const ch = await ytChannel(tok.access_token);
      await finish(ch.id, ch.title, encrypt(tok.access_token), encrypt(tok.refresh_token || ""), new Date(Date.now() + (tok.expires_in || 3600) * 1000).toISOString(), tok.scope || "");
    } else {
      const tok = await igExchangeCode(cleanCode);
      const me = await igMe(tok.long_token);
      await finish(me.id || tok.user_id, me.username, encrypt(tok.long_token), "", new Date(Date.now() + tok.expires_in * 1000).toISOString(), url.searchParams.get("granted_scopes") || "");
    }
    return back(`connected=${provider}`);
  } catch (e) {
    return back(`connect_error=${encodeURIComponent(e instanceof Error ? e.message : String(e))}`);
  }
}
