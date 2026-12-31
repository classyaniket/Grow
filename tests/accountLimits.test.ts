import { describe, it, expect, beforeEach } from "vitest";
import { MAX_ACCOUNTS_PER_PLATFORM, type Account, type Platform } from "@/lib/types";
import { connectedCount, limitReached, defaultAccountName, AccountLimitError } from "@/lib/accounts";
import { MockRepo, resetMock } from "@/lib/mock";

function acc(id: string, provider: Platform, status: "connected" | "disconnected" = "connected"): Account {
  return {
    id, provider, platform_id: "P" + id, handle: "@" + id, name: id, color: "#fff",
    access_token_enc: "", refresh_token_enc: "", expires_at: null, scopes: "",
    status, detail: null, connected_at: new Date().toISOString(),
  };
}

describe("MAX_ACCOUNTS_PER_PLATFORM", () => {
  it("is 3 per platform", () => {
    expect(MAX_ACCOUNTS_PER_PLATFORM).toBe(3);
  });
});

describe("connectedCount / limitReached (0/1/2/3)", () => {
  it("counts 0 connected accounts and is not at the limit", async () => {
    expect(connectedCount([], "youtube")).toBe(0);
    expect(await limitReached([], "youtube")).toBe(false);
  });

  it("does not reach the limit at 1 or 2 connected accounts", async () => {
    expect(connectedCount([acc("a1", "youtube")], "youtube")).toBe(1);
    expect(await limitReached([acc("a1", "youtube"), acc("a2", "youtube")], "youtube")).toBe(false);
  });

  it("reaches the limit at exactly 3 connected accounts", async () => {
    const three = [acc("a1", "youtube"), acc("a2", "youtube"), acc("a3", "youtube")];
    expect(connectedCount(three, "youtube")).toBe(3);
    expect(await limitReached(three, "youtube")).toBe(true);
  });

  it("does not count disconnected accounts", async () => {
    const list = [acc("a1", "youtube"), acc("a2", "youtube"), acc("a3", "youtube", "disconnected")];
    expect(connectedCount(list, "youtube")).toBe(2);
    expect(await limitReached(list, "youtube")).toBe(false);
  });

  it("counts independently per platform", async () => {
    const list = [acc("y1", "youtube"), acc("y2", "youtube"), acc("y3", "youtube"), acc("i1", "instagram")];
    expect(connectedCount(list, "youtube")).toBe(3);
    expect(connectedCount(list, "instagram")).toBe(1);
    expect(await limitReached(list, "youtube")).toBe(true);
    expect(await limitReached(list, "instagram")).toBe(false);
  });
});

describe("MockRepo.addAccount (server-enforced limit)", () => {
  let repo: MockRepo;
  beforeEach(() => {
    // MockRepo shares global seeded state; reset to a clean slate and drop
    // the seeded demo accounts so limit checks start from zero.
    resetMock();
    repo = new MockRepo();
    repo.s.accounts = [];
  });

  it("accepts accounts up to the limit (3) for a platform", async () => {
    await repo.addAccount(acc("y1", "youtube"));
    await repo.addAccount(acc("y2", "youtube"));
    await repo.addAccount(acc("y3", "youtube"));
    expect(await repo.listAccounts()).toHaveLength(3);
  });

  it("throws AccountLimitError when adding beyond the limit", async () => {
    await repo.addAccount(acc("y1", "youtube"));
    await repo.addAccount(acc("y2", "youtube"));
    await repo.addAccount(acc("y3", "youtube"));
    await expect(repo.addAccount(acc("y4", "youtube"))).rejects.toBeInstanceOf(AccountLimitError);
  });

  it("enforces the limit independently per platform", async () => {
    await repo.addAccount(acc("y1", "youtube"));
    await repo.addAccount(acc("y2", "youtube"));
    await repo.addAccount(acc("y3", "youtube"));
    // Instagram still has room.
    await repo.addAccount(acc("i1", "instagram"));
    await repo.addAccount(acc("i2", "instagram"));
    await repo.addAccount(acc("i3", "instagram"));
    await expect(repo.addAccount(acc("y4", "youtube"))).rejects.toBeInstanceOf(AccountLimitError);
    await expect(repo.addAccount(acc("i4", "instagram"))).rejects.toBeInstanceOf(AccountLimitError);
  });

  it("does not count disconnected accounts toward the limit", async () => {
    await repo.addAccount(acc("y1", "youtube"));
    await repo.addAccount(acc("y2", "youtube"));
    await repo.addAccount(acc("y3", "youtube"));
    // Disconnect one, then a new connection is allowed again.
    await repo.updateAccount("y2", { status: "disconnected" });
    await expect(repo.addAccount(acc("y4", "youtube"))).resolves.toBeUndefined();
  });
});

describe("defaultAccountName", () => {
  it("numbers from the current count", () => {
    expect(defaultAccountName("youtube", 0)).toBe("YouTube 1");
    expect(defaultAccountName("youtube", 2)).toBe("YouTube 3");
    expect(defaultAccountName("instagram", 0)).toBe("Instagram 1");
  });
});
