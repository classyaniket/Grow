import type { Account, Platform } from "./types";

export const ACCOUNT_COLORS = ["#4f8cff", "#f59e0b", "#ec4899", "#34d399", "#a78bfa", "#f87171"];

export function defaultAccountName(platform: Platform, existing: number): string {
  return platform === "youtube" ? `YouTube ${existing + 1}` : `Instagram ${existing + 1}`;
}

export function nextAccountColor(accounts: Account[], platform: Platform): string {
  const used = new Set(accounts.filter((a) => a.provider === platform && a.status === "connected").map((a) => a.color));
  const free = platform === "youtube" ? ["#4f8cff", "#f59e0b"] : ["#ec4899", "#34d399"];
  return free.find((c) => !used.has(c)) || ACCOUNT_COLORS[accounts.length % ACCOUNT_COLORS.length];
}

export async function limitReached(accounts: Account[], platform: Platform): Promise<boolean> {
  return accounts.filter((a) => a.provider === platform && a.status === "connected").length >= 2;
}
