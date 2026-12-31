import { describe, it, expect } from "vitest";
import { resolveAccountForTool } from "@/lib/mcp";
import type { Account } from "@/lib/types";

function acc(id: string, provider: "youtube" | "instagram", status: "connected" | "disconnected"): Account {
  return {
    id, provider, platform_id: "P", handle: "@" + id, name: id, color: "#fff",
    access_token_enc: "", refresh_token_enc: "", expires_at: null, scopes: "",
    status, detail: null, connected_at: new Date().toISOString(),
  };
}

describe("resolveAccountForTool (MCP ambiguity guard)", () => {
  it("returns the single connected account when there is exactly one", async () => {
    const accounts = [acc("a1", "youtube", "connected")];
    const r = await resolveAccountForTool({}, "youtube", accounts);
    expect(r.id).toBe("a1");
  });

  it("throws a clear error when multiple connected accounts exist and none is specified", async () => {
    const accounts = [acc("a1", "youtube", "connected"), acc("a2", "youtube", "connected")];
    await expect(resolveAccountForTool({}, "youtube", accounts)).rejects.toThrow(/pick|specify|select|multiple|more than one/i);
  });

  it("returns the matching account when an explicit id is given among many", async () => {
    const accounts = [acc("a1", "youtube", "connected"), acc("a2", "youtube", "connected")];
    const r = await resolveAccountForTool({ account: "a2" }, "youtube", accounts);
    expect(r.id).toBe("a2");
  });

  it("throws when no account matches the given id", async () => {
    const accounts = [acc("a1", "youtube", "connected")];
    await expect(resolveAccountForTool({ account: "nope" }, "youtube", accounts)).rejects.toThrow(/no connected/i);
  });

  it("throws when no account is connected for the platform", async () => {
    await expect(resolveAccountForTool({}, "youtube", [])).rejects.toThrow(/no .* account is connected/i);
  });
});
