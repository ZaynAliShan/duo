import { describe, it, expect } from "vitest";
import { expectedPct, jarStatus, fullBy, thisMonth, sharesBy, ringSegments, kRs, dreamLine } from "../lib/goals.js";

const NOW = new Date("2026-12-06T12:00:00Z");
const jar = (x) => ({ target: 300000, saved: 84500, created_at: "2026-09-01T10:00:00Z", target_date: "2026-12-20", ...x });

describe("a jar's chip", () => {
  it("knows where an even pace would be by now", () => {
    expect(expectedPct(jar(), NOW)).toBe(87); // 96 of 110 days
    expect(expectedPct(jar({ target_date: null }), NOW)).toBeNull();
  });
  it("says full, on track, needs love or no rush — never anything harsher", () => {
    expect(jarStatus(jar(), NOW).kind).toBe("slow");
    expect(jarStatus(jar({ saved: 270000 }), NOW).kind).toBe("ok");
    expect(jarStatus(jar({ saved: 300000 }), NOW)).toEqual({ kind: "full", label: "🎉 full" });
    expect(jarStatus(jar({ target_date: null }), NOW).label).toBe("🌱 no rush");
  });
});

describe("when it'll be full", () => {
  it("follows the pace kept since the jar started", () => {
    expect(fullBy(jar(), NOW)).toBe("~Aug 2027"); // 84.5k in ~3.2 months → ~8 more months
    expect(fullBy(jar({ saved: 11000, target: 200000 }), NOW)).toBe("a few years");
    expect(fullBy(jar({ saved: 0 }), NOW)).toBeNull();
    expect(fullBy(jar({ saved: 300000 }), NOW)).toBeNull();
  });
});

describe("the hub's numbers", () => {
  const c = [
    { user_id: "z", amount: 5000, created_at: "2026-12-03T10:00:00Z" }, { user_id: "h", amount: 2500, created_at: "2026-11-30T20:30:00Z" }, // 1 Dec in Karachi
    { user_id: "h", amount: 4000, created_at: "2026-11-20T10:00:00Z" },
  ];
  it("counts this month in the couple's timezone", () => {
    expect(thisMonth(c, "Asia/Karachi", NOW)).toEqual({ amount: 7500, count: 2 });
  });
  it("adds up each person's share", () => {
    expect(sharesBy(c)).toEqual({ z: 5000, h: 6500 });
  });
  it("draws one arc per jar, as a share of all targets", () => {
    const s = ringSegments([{ id: 1, color: "a", saved: 50, target: 100 }, { id: 2, color: "b", saved: 0, target: 100 }, { id: 3, color: "c", saved: 500, target: 200 }]);
    expect(s).toEqual([{ id: 1, color: "a", frac: 0.125 }, { id: 3, color: "c", frac: 0.5 }]);
    expect(ringSegments([])).toEqual([]);
  });
  it("shortens amounts for a tile", () => {
    expect([950, 84500, 300000, 1250000].map(kRs)).toEqual(["950", "84.5k", "300k", "1.3M"]);
  });
  it("picks the next dream and keeps the timeline short", () => {
    const b = [{ id: 1, done_at: "x" }, { id: 2 }, { id: 3 }, { id: 4 }, { id: 5 }, { id: 6 }, { id: 7 }];
    const d = dreamLine(b);
    expect(d.next.id).toBe(2);
    expect(d.dots.length).toBe(5);
    expect(d.more).toBe(2);
  });
});
