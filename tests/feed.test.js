import { describe, it, expect } from "vitest";
import { toPosts, byDay, dayLabel, storiesOf, storyQueue, todayCounts, todayWords, lovedOrder, clip, shortTime, longTime, statementPages, keepSeen } from "../lib/feed.js";

const TZ = "Asia/Karachi";
const NOW = new Date("2026-12-06T12:00:00Z"); // 5 pm Sunday in Karachi
const e = (id, at, x = {}) => ({ id, happened_at: at, kind: "expense", user_id: "z", ...x });

describe("posts and days", () => {
  it("folds a statement into one post where its newest row was", () => {
    const p = toPosts([e(1, "2026-12-06T10:00:00Z"), e(2, "2026-12-05T10:00:00Z", { source: "statement", statement_id: "s" }), e(3, "2026-12-05T09:00:00Z"), e(4, "2026-12-04T10:00:00Z", { source: "statement", statement_id: "s" })]);
    expect(p.map((x) => (x.group ? x.id + ":" + x.entries.length : x.e.id))).toEqual([1, "st-s:2", 3]);
  });
  it("labels days the way people say them, in the couple's timezone", () => {
    expect(dayLabel("2026-12-06", "2026-12-06")).toBe("Today");
    expect(dayLabel("2026-12-05", "2026-12-06")).toBe("Yesterday");
    expect(dayLabel("2026-12-04", "2026-12-06")).toBe("Friday");
    expect(dayLabel("2026-11-24", "2026-12-06")).toBe("24 November");
    expect(dayLabel("2025-12-24", "2026-12-06")).toBe("24 December 2025");
    // 11:30 pm UTC on the 5th is already the 6th in Karachi
    const d = byDay(toPosts([e(1, "2026-12-05T23:30:00Z"), e(2, "2026-12-05T10:00:00Z")]), TZ, NOW);
    expect(d.map((x) => [x.label, x.date, x.posts.length])).toEqual([["Today", "Sun 6 Dec", 1], ["Yesterday", "Sat 5 Dec", 1]]);
  });
});

describe("stories", () => {
  const entries = [
    e(1, "2026-12-06T11:00:00Z", { kind: "moment", user_id: "h" }), e(2, "2026-12-06T08:00:00Z", { kind: "moment", user_id: "h" }),
    e(3, "2026-12-06T09:00:00Z", { kind: "moment", user_id: "z" }), e(4, "2026-12-06T09:30:00Z"), e(5, "2026-12-05T09:00:00Z", { kind: "moment", user_id: "z" }),
    e(6, "2026-12-06T07:00:00Z", { source: "statement", statement_id: "s" }),
  ];
  it("are today's moments by person, oldest first", () => {
    const s = storiesOf(entries, TZ, NOW);
    expect(s.h.map((m) => m.id)).toEqual([2, 1]);
    expect(s.z.map((m) => m.id)).toEqual([3]);
  });
  it("play the tapped person first, from their first unwatched one", () => {
    const s = storiesOf(entries, TZ, NOW);
    expect(storyQueue(s, "h", "z").list.map((m) => m.id)).toEqual([2, 1, 3]);
    expect(storyQueue(s, "h", "z", new Set([2])).start).toBe(1);
    expect(storyQueue(s, "h", "z", new Set([1, 2])).start).toBe(0);
    expect(storyQueue(s, "z", null).list.map((m) => m.id)).toEqual([3]);
  });
  it("count today's posts without a statement's rows", () => {
    expect(todayCounts(entries, TZ, NOW)).toEqual({ posts: 4, moments: 3, checkins: 0, spends: 1 });
  });
  it("count a check-in as a post but not a moment, like the calendar and the scrapbook (decision 23)", () => {
    const ci = e(7, "2026-12-06T10:00:00Z", { kind: "moment", user_id: "h", moment_emoji: "📸", moment_tag: "checked in" });
    const old = e(8, "2026-12-05T10:00:00Z", { kind: "moment", user_id: "z", moment_emoji: "📸", moment_tag: "checked in" }); // yesterday's
    const c = todayCounts([...entries, ci, old], TZ, NOW);
    expect(c).toEqual({ posts: 5, moments: 3, checkins: 1, spends: 1 });
    expect(todayWords(c)).toBe("3 moments, 1 check-in, 1 spend");
    expect(todayWords(todayCounts([ci], TZ, NOW))).toBe("1 check-in");
    expect(todayWords({ moments: 1, checkins: 2, spends: 0 })).toBe("1 moment, 2 check-ins");
  });
});

describe("little words", () => {
  it("puts the other person first in 'loved by', once each", () => {
    expect(lovedOrder(["z", "h", "z"], "z")).toEqual(["h", "z"]);
  });
  it("cuts only long captions, at a word", () => {
    expect(clip("pizza night")).toEqual({ short: "pizza night", cut: false });
    const long = "chai on the balcony — finally cold enough to sit outside with a blanket. this is my favourite week";
    const c = clip(long);
    expect(c.cut).toBe(true);
    expect(long.startsWith(c.short)).toBe(true);
    expect(c.short.length).toBeLessThanOrEqual(64);
    expect(c.short).not.toMatch(/[\s—]$/);
  });
  it("says times short in the header and in full under the caption", () => {
    const at = (h) => new Date(NOW - h * 3600e3).toISOString();
    expect([0, 0.1, 2].map((h) => shortTime(at(h), NOW))).toEqual(["now", "6m", "2h"]);
    expect([0, 0.1, 1, 2].map((h) => longTime(at(h), NOW))).toEqual(["just now", "6 minutes ago", "1 hour ago", "2 hours ago"]);
    expect(longTime(at(24), NOW)).toBe("yesterday");
    expect(shortTime(at(24 * 20), NOW)).toBe("16 Nov");
  });
});

describe("a statement's carousel", () => {
  it("shows a few expenses one by one and many in pages of six", () => {
    expect(statementPages(Array.from({ length: 8 }, (_, i) => i)).length).toBe(8);
    const p = statementPages(Array.from({ length: 23 }, (_, i) => i));
    expect(p.map((x) => x.length)).toEqual([6, 6, 6, 5]);
  });
  it("remembers only the newest watched stories", () => {
    expect(keepSeen([1, 2, 2, 3, 4], 3)).toEqual([2, 3, 4]);
  });
});
