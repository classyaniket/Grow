import { describe, it, expect } from "vitest";
import { extractRedirectHosts, isRedirectTargetAllowed } from "@/lib/redirect";

describe("redirect allowlist helpers", () => {
  it("extracts https hosts from a link text", () => {
    const hosts = extractRedirectHosts("Here is your guide: https://drive.google.com/x and https://example.com/y");
    expect(hosts.has("drive.google.com")).toBe(true);
    expect(hosts.has("example.com")).toBe(true);
  });

  it("ignores non-http links", () => {
    const hosts = extractRedirectHosts("Visit javascript:alert(1) or ftp://x and https://ok.com");
    expect(hosts.has("ok.com")).toBe(true);
    expect(hosts.has("x")).toBe(false);
  });

  it("allows a target whose host is in the allowlist", () => {
    const hosts = extractRedirectHosts("https://drive.google.com/doc");
    expect(isRedirectTargetAllowed("https://drive.google.com/other", hosts)).toBe(true);
  });

  it("rejects a target whose host is not in the allowlist", () => {
    const hosts = extractRedirectHosts("https://drive.google.com/doc");
    expect(isRedirectTargetAllowed("https://evil.example.net/phish", hosts)).toBe(false);
  });

  it("rejects non-https targets", () => {
    const hosts = extractRedirectHosts("https://ok.com");
    expect(isRedirectTargetAllowed("http://ok.com", hosts)).toBe(false);
    expect(isRedirectTargetAllowed("javascript:alert(1)", hosts)).toBe(false);
    expect(isRedirectTargetAllowed("//evil.com", hosts)).toBe(false);
  });

  it("rejects when the allowlist is empty", () => {
    expect(isRedirectTargetAllowed("https://anything.com", new Set())).toBe(false);
  });

  it("rejects credentials in the target URL (userinfo)", () => {
    const hosts = extractRedirectHosts("https://ok.com");
    expect(isRedirectTargetAllowed("https://user:pass@ok.com/x", hosts)).toBe(false);
  });
});
