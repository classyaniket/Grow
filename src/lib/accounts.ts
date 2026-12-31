import type { Account, Platform } from "./types";
import { MAX_ACCOUNTS_PER_PLATFORM } from "./types";

/**
 * Raised when a new account would exceed MAX_ACCOUNTS_PER_PLATFORM for its
 * platform. Thrown by the repo's addAccount (server-enforced), so the limit is
 * enforced even under concurrent OAuth callbacks.
 */
export class AccountLimitError extends Error {
  constructor(platform: Platform) {
    super(
      `You already have ${MAX_ACCOUNTS_PER_PLATFORM} connected ${
        platform === "youtube" ? "YouTube" : "Instagram"
      } accounts. Disconnect one first, then connect this one.`,
    );
    this.name = "AccountLimitError";
  }
}

export const ACCOUNT_COLORS = ["#4f8cff", "#f59e0b", "#ec4899", "#34d399", "#a78bfa", "#f87171"];

export function defaultAccountName(platform: Platform, existing: number): string {
  return platform === "youtube" ? `YouTube ${existing + 1}` : `Instagram ${existing + 1}`;
}

export function nextAccountColor(accounts: Account[], platform: Platform): string {
  const used = new Set(accounts.filter((a) => a.provider === platform && a.status === "connected").map((a) => a.color));
  // One distinct colour per allowed slot (MAX_ACCOUNTS_PER_PLATFORM = 3), then fall back to the palette.
  const free = platform === "youtube" ? ["#4f8cff", "#f59e0b", "#a78bfa"] : ["#ec4899", "#34d399", "#f87171"];
  return free.find((c) => !used.has(c)) || ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length];
}

/**
 * Number of currently connected accounts for a platform. Used for limit checks.
 */
export function connectedCount(accounts: Account[], platform: Platform): number {
  return accounts.filter((a) => a.provider === platform && a.status === "connected").length;
}

export async function limitReached(accounts: Account[], platform: Platform): Promise<boolean> {
  return connectedCount(accounts, platform) >= MAX_ACCOUNTS_PER_PLATFORM;
}

/**
 * Validate that an account is usable for a post on the requested platform.
 * Server-side ownership/existence/platform check — never trust the client's
 * accountId. Throws a clear, actionable error otherwise.
 */
export function assertAccountReadyForPost(account: Account | null, platform: Platform): Account {
  if (!account) throw new Error("That account was not found. Pick a connected account again.");
  if (account.status !== "connected") throw new Error("That account is not connected. Reconnect it, then try again.");
  if (account.provider !== platform) {
    throw new Error(
      `That ${account.provider === "youtube" ? "YouTube" : "Instagram"} account cannot be used for a ${
        platform === "youtube" ? "YouTube" : "Instagram"
      } post. Pick a connected ${platform === "youtube" ? "YouTube" : "Instagram"} account.`,
    );
  }
  return account;
}
