import { describe, it, expect } from "vitest";
import { safeNext, coupleNoonISO } from "../lib/format.js";

describe("safeNext — where signing in may send you", () => {
  it("keeps same-site paths, with their query and hash", () => {
    expect(safeNext("/accounts/statement?a=abc-123&x=1")).toBe("/accounts/statement?a=abc-123&x=1");
    expect(safeNext("/today#top")).toBe("/today#top");
    expect(safeNext("/onboarding")).toBe("/onboarding");
  });
  it("refuses anything that leaves the site, however it is spelled", () => {
    for (const p of ["//evil.com", "/\\evil.com", "/\t/evil.com", "/a/..//evil.com", "/%2e%2e//evil.com", "https://evil.com", "javascript:alert(1)", null, ""]) {
      expect(safeNext(p)).toBe("/today");
    }
  });
  it("never sends you back to login or the auth callback", () => {
    expect(safeNext("/login?next=/today")).toBe("/today");
    expect(safeNext("/auth/callback")).toBe("/today");
    expect(safeNext("/./login")).toBe("/today");
  });
});

describe("coupleNoonISO", () => {
  it("is 12:00 in the couple's timezone", () => {
    expect(coupleNoonISO("2026-12-06", "Asia/Karachi")).toBe("2026-12-06T07:00:00.000Z");
    expect(coupleNoonISO("2026-07-01", "Europe/London")).toBe("2026-07-01T11:00:00.000Z");
  });
});
