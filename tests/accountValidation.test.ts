import { describe, it, expect } from "vitest";
import { assertAccountReadyForPost } from "@/lib/accounts";
import type { Account } from "@/lib/types";

function acc(over: Partial<Account>): Account {
  return {
    id: "a1",
    provider: "youtube",
    platform_id: "UC1",
    handle: "@x",
    name: "X",
    color: "#fff",
    access_token_enc: "",
    refresh_token_enc: "",
    expires_at: null,
    scopes: "",
    status: "connected",
    detail: null,
    connected_at: new Date().toISOString(),
    ...over,
  };
}

describe("assertAccountReadyForPost", () => {
  it("passes for a connected account matching the platform", () => {
    expect(() => assertAccountReadyForPost(acc({}), "youtube")).not.toThrow();
  });

  it("rejects a missing account", () => {
    expect(() => assertAccountReadyForPost(null, "youtube")).toThrow(/not found|no account/i);
  });

  it("rejects an account that is not connected", () => {
    expect(() => assertAccountReadyForPost(acc({ status: "disconnected" }), "youtube")).toThrow(/not connected/i);
  });

  it("rejects an account on the wrong platform", () => {
    expect(() => assertAccountReadyForPost(acc({ provider: "instagram" }), "youtube")).toThrow(/YouTube|platform/i);
  });
});
