import { describe, it, expect } from "vitest";
import { together, longestRun, currentRun, lastWeek, keepsakes, streakLine, monthsName, whenIn } from "../lib/us.js";

describe("together", () => {
  it("counts the days and says them in years, months, days", () => {
    const t = together("2024-11-09", "2026-12-06");
    expect(t.days).toBe(757);
    expect(t.span).toBe("2 years, 27 days");
  });
  it("runs the bar between round hundreds", () => {
    const t = together("2024-11-09", "2026-12-06");
    expect(t.round).toMatchObject({ prev: 700, next: 800, on: "Mon 18 Jan 2027", in: "in 6 weeks" });
    expect(t.round.pct).toBeCloseTo(0.57);
  });
  it("names the next monthly mark", () => {
    const t = together("2024-11-09", "2026-12-06");
    expect(t.mark).toMatchObject({ k: 25, name: "25 months", today: false, on: "Wed 9 Dec", in: "in 3 days" });
  });
  it("says so on the day of a mark", () => {
    const t = together("2024-11-09", "2026-11-09");
    expect(t.mark).toMatchObject({ k: 24, name: "2 years", today: true, in: "today" });
    expect(t.span).toBe("2 years");
  });
  it("keeps month-end starts on the original day", () => {
    const t = together("2026-01-31", "2026-03-31");
    expect(t.span).toBe("2 months");
    expect(t.mark.today).toBe(true);
  });
  it("lists what's coming, soonest first, without repeating a year mark", () => {
    const t = together("2024-11-09", "2026-12-06");
    expect(t.soon.map((s) => s.what)).toEqual(["25 months", "800 days", "3 years 🎉"]);
    const y = together("2024-11-09", "2025-10-20");
    expect(y.soon.map((s) => s.what)).toEqual(["1 year", "400 days"]);
  });
  it("handles day one and a date in the future", () => {
    expect(together("2026-12-06", "2026-12-06")).toMatchObject({ days: 0, span: "starting today" });
    expect(together("2026-12-10", "2026-12-06")).toMatchObject({ future: true, startsIn: "in 4 days" });
    expect(together(null, "2026-12-06")).toBe(null);
  });
});

describe("streaks", () => {
  const keys = ["2026-08-21", "2026-08-22", "2026-08-23", "2026-11-30", "2026-12-01", "2026-12-02"];
  it("finds the longest run", () => expect(longestRun(keys)).toBe(3));
  it("a run still counts when today has nothing yet", () => {
    expect(currentRun(keys, "2026-12-03")).toBe(3);
    expect(currentRun(keys, "2026-12-02")).toBe(3);
    expect(currentRun(keys, "2026-12-04")).toBe(0);
  });
  it("gives the last seven days, oldest first", () => {
    const w = lastWeek(keys, "2026-12-02");
    expect(w).toHaveLength(7);
    expect(w.map((d) => d.on)).toEqual([false, false, false, false, true, true, true]);
    expect(w[6]).toMatchObject({ k: "2026-12-02", today: true });
  });
  it("words the tile kindly", () => {
    expect(streakLine({ longest: 7, now: 7 })).toBe("longest — and still going");
    expect(streakLine({ longest: 7, now: 2 })).toBe("longest · 2 days now");
    expect(streakLine({ longest: 7, now: 0 })).toBe("your longest run");
    expect(streakLine({ longest: 0, now: 0 })).toBe("your first day starts it");
  });
});

describe("keepsakes", () => {
  const goals = [{ id: "h", name: "Hunza trip", emoji: "🏔", target_amount: 300000 }, { id: "s", name: "New sofa", emoji: "🛋", target_amount: 120000 },
    { id: "p", name: "PS5", emoji: "🎮", target_amount: 200000, completed_at: "2026-11-01" }];
  const contribs = [{ goal_id: "h", amount: 89500, k: "2026-11-02" }, { goal_id: "s", amount: 45000, k: "2026-12-01" }];
  const entries = [{ kind: "expense", amount: 900, category_id: "f", k: "2026-10-03" }, { kind: "expense", amount: 500, category_id: "f", k: "2026-12-06", source: "statement" }];
  it("adds the jars and what stayed under a soft cap in finished months", () => {
    const k = keepsakes({ entries, contribs, goals, categories: [{ id: "f", monthly_cap: 1000 }], todayKey: "2026-12-06" });
    expect(k.saved).toBe(89500 + 45000 + 100 + 1000); // Oct: 100 left, Nov: quiet, full cap; Dec is not finished
    expect(k.thisMonth).toBe(45000);
  });
  it("picks the fullest open jar and the last goal done", () => {
    const k = keepsakes({ entries, contribs, goals, categories: [], todayKey: "2026-12-06" });
    expect(k.nearest).toMatchObject({ name: "New sofa", emoji: "🛋" });
    expect(k.nearest.pct).toBeCloseTo(0.375);
    expect(k).toMatchObject({ done: 1, lastDone: { name: "PS5" }, jars: 2 });
    expect(k.fill).toBeCloseTo((89500 + 45000) / 420000);
  });
  it("statement rows don't make a streak day", () => {
    const k = keepsakes({ entries, contribs, goals, categories: [], todayKey: "2026-12-06" });
    expect(k.now).toBe(0);
    expect(k.longest).toBe(1);
  });
});

describe("words", () => {
  it("names marks and distances", () => {
    expect(monthsName(1)).toBe("1 month");
    expect(monthsName(12)).toBe("1 year");
    expect(monthsName(36)).toBe("3 years");
    expect(whenIn(0)).toBe("today");
    expect(whenIn(1)).toBe("tomorrow");
    expect(whenIn(30)).toBe("in 4 weeks");
  });
});
