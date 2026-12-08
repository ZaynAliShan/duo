import { describe, it, expect } from "vitest";
import { cacheKey, savedLabel, peek, remember } from "../lib/page-cache";

describe("page cache", () => {
  it("keys carry the person, the page and its inputs", () => {
    const a = cacheKey("u1", "today", ["c1", "2026-12-08", true]);
    expect(a).toContain("|u1|today|");
    expect(a).not.toBe(cacheKey("u2", "today", ["c1", "2026-12-08", true])); // another person on the same phone
    expect(a).not.toBe(cacheKey("u1", "today", ["c1", "2026-12-09", true])); // tomorrow is a different page
    expect(a).not.toBe(cacheKey("u1", "feed", ["c1", "2026-12-08", true]));
  });
  it("remembers in memory and paints it back", () => {
    const k = cacheKey("u1", "goals", ["c1"]);
    expect(peek(k)).toBe(null);
    remember(k, { goals: [1] });
    expect(peek(k).data).toEqual({ goals: [1] });
    expect(typeof peek(k).at).toBe("number");
    remember(k, null); // nothing fetched: the last good copy stays
    expect(peek(k).data).toEqual({ goals: [1] });
  });
  it("says when it was saved: the time today, the date before", () => {
    const now = new Date(2026, 11, 8, 23, 0).getTime();
    expect(savedLabel(new Date(2026, 11, 8, 14, 5).getTime(), now)).toBe("2:05 pm");
    expect(savedLabel(new Date(2026, 11, 8, 0, 30).getTime(), now)).toBe("12:30 am");
    expect(savedLabel(new Date(2026, 11, 7, 9, 41).getTime(), now)).toBe("7 Dec, 9:41 am");
    expect(savedLabel(null, now)).toBe("");
  });
});
