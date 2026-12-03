import { describe, it, expect } from "vitest";
import { weekStart, periodOf, shiftPeriod, inPeriod, periodLabel, periodName, byCategory, byDay, byAccount, topN, trend, versusBefore, sumOf } from "../lib/spend.js";

const E = (k, amount, extra = {}) => ({ k, amount, ...extra });
const TODAY = "2026-12-04"; // a Friday

describe("weeks and months", () => {
  it("a week runs Monday to Sunday", () => {
    expect(weekStart("2026-12-04")).toBe("2026-11-30"); // Friday
    expect(weekStart("2026-11-30")).toBe("2026-11-30"); // Monday is its own start
    expect(weekStart("2026-12-06")).toBe("2026-11-30"); // Sunday belongs to the week before it ends
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
    expect(weekStart("2027-01-01")).toBe("2026-12-28"); // across the year
  });
  it("periods carry both ends", () => {
    expect(periodOf("week", TODAY)).toEqual({ mode: "week", start: "2026-11-30", end: "2026-12-06" });
    expect(periodOf("month", TODAY)).toEqual({ mode: "month", start: "2026-12-01", end: "2026-12-31" });
    expect(periodOf("month", "2028-02-10").end).toBe("2028-02-29"); // leap year
    expect(periodOf("month", "2027-02-10").end).toBe("2027-02-28");
  });
  it("steps back and forward without drifting", () => {
    const w = periodOf("week", TODAY);
    expect(shiftPeriod(w, -1)).toEqual({ mode: "week", start: "2026-11-23", end: "2026-11-29" });
    expect(shiftPeriod(shiftPeriod(w, -5), 5)).toEqual(w);
    const m = periodOf("month", "2027-01-31");
    expect(shiftPeriod(m, 1)).toEqual({ mode: "month", start: "2027-02-01", end: "2027-02-28" });
    expect(shiftPeriod(m, -1).start).toBe("2026-12-01");
  });
  it("labels read naturally", () => {
    expect(periodLabel(periodOf("week", TODAY), TODAY)).toBe("30 Nov – 6 Dec");
    expect(periodLabel(periodOf("week", "2026-11-25"), TODAY)).toBe("23 – 29 Nov");
    expect(periodLabel(periodOf("month", TODAY), TODAY)).toBe("December");
    expect(periodLabel(periodOf("month", "2025-12-10"), TODAY)).toBe("December 2025");
    expect(periodLabel(periodOf("week", "2025-12-31"), TODAY)).toBe("29 Dec – 4 Jan"); // ends in today's year → no year needed
    expect(periodLabel(periodOf("week", "2025-12-10"), TODAY)).toBe("8 – 14 Dec 2025");
  });
  it("names the current and the previous period", () => {
    expect(periodName(periodOf("week", TODAY), TODAY)).toBe("this week");
    expect(periodName(periodOf("week", "2026-11-27"), TODAY)).toBe("last week");
    expect(periodName(periodOf("month", "2026-11-27"), TODAY)).toBe("last month");
    expect(periodName(periodOf("week", "2026-11-18"), TODAY)).toBe("16 – 22 Nov");
  });
});

describe("splits", () => {
  const rows = [
    E("2026-12-01", 500, { category_id: "food", account_id: "zcash" }),
    E("2026-12-02", "1200", { category_id: "groc", account_id: "scb" }), // amounts arrive as strings from Postgres
    E("2026-12-03", 800, { category_id: "food", account_id: "hcash" }),
    E("2026-12-03", 300, { category_id: null, account_id: null }),
    E("2026-12-04", 700, { category_id: "groc", account_id: "gone" }), // a method that no longer exists
  ];
  const accounts = [
    { id: "zcash", kind: "cash", name: "Cash", owner_id: "z" }, { id: "hcash", kind: "cash", name: "Cash", owner_id: "h" },
    { id: "scb", kind: "card", name: "SCB", owner_id: "z" },
  ];
  it("categories, biggest first, with shares that add up", () => {
    const c = byCategory(rows);
    expect(c.map((x) => [x.id, x.amt])).toEqual([["groc", 1900], ["food", 1300], ["other", 300]]);
    expect(c.reduce((s, x) => s + x.share, 0)).toBeCloseTo(1);
    expect(c[1].rows.map((x) => x.k)).toEqual(["2026-12-03", "2026-12-01"]); // newest first
    expect(byCategory([])).toEqual([]);
    // savings split per jar with the same function
    expect(byCategory([{ k: "2026-12-01", amount: 5, goal_id: "a" }, { k: "2026-12-02", amount: 9, goal_id: "b" }], (x) => x.goal_id).map((x) => x.id)).toEqual(["b", "a"]);
  });
  it("his cash and her cash are one Cash; not tagged comes last", () => {
    const a = byAccount(rows, accounts);
    expect(a.map((x) => [x.key, x.name, x.amt])).toEqual([["cash", "Cash", 1300], ["scb", "SCB", 1200], ["none", "not tagged", 1000]]);
    expect(a[1].owner_id).toBe("z");
    // not tagged stays last even when it is the biggest
    expect(byAccount([E("2026-12-01", 9000), E("2026-12-01", 10, { account_id: "scb" })], accounts).map((x) => x.key)).toEqual(["scb", "none"]);
  });
  it("one total per day, later days flagged", () => {
    const d = byDay(rows, periodOf("week", TODAY), TODAY);
    expect(d).toHaveLength(7);
    expect(d.map((x) => x.amt)).toEqual([0, 500, 1200, 1100, 700, 0, 0]);
    expect(d.map((x) => x.future)).toEqual([false, false, false, false, false, true, true]);
    expect(byDay([], periodOf("month", "2027-02-10"), TODAY)).toHaveLength(28);
  });
  it("the biggest few", () => {
    expect(topN(rows, 2).map((x) => Number(x.amount))).toEqual([1200, 800]);
    expect(topN([E("2026-12-01", 100), E("2026-12-03", 100)], 5).map((x) => x.k)).toEqual(["2026-12-03", "2026-12-01"]);
  });
});

describe("trend and the comparison line", () => {
  const rows = [E("2026-11-23", 1000), E("2026-11-27", 4000), E("2026-11-30", 600), E("2026-12-04", 900), E("2026-10-12", 50), E("2026-06-02", 77)];
  it("eight weeks ending now, one selected", () => {
    const t = trend(rows, periodOf("week", "2026-11-25"), TODAY);
    expect(t).toHaveLength(8);
    expect(t[0].start).toBe("2026-10-12"); expect(t[7].start).toBe("2026-11-30");
    expect(t.map((x) => x.amt)).toEqual([50, 0, 0, 0, 0, 0, 5000, 1500]);
    expect(t.filter((x) => x.selected).map((x) => x.start)).toEqual(["2026-11-23"]);
    expect(t.filter((x) => x.current).map((x) => x.start)).toEqual(["2026-11-30"]);
  });
  it("six months, and the window follows a selection older than it", () => {
    const m = trend(rows, periodOf("month", TODAY), TODAY);
    expect(m.map((x) => x.start.slice(0, 7))).toEqual(["2026-07", "2026-08", "2026-09", "2026-10", "2026-11", "2026-12"]);
    const old = trend(rows, periodOf("month", "2026-06-15"), TODAY);
    expect(old[5].start).toBe("2026-06-01"); expect(old[5].selected).toBe(true); expect(old[5].amt).toBe(77);
    expect(old.some((x) => x.current)).toBe(false);
  });
  it("a running week is compared with the same days of the week before", () => {
    const v = versusBefore(rows, periodOf("week", TODAY), TODAY);
    expect(v.partial).toBe(true);
    expect(v.total).toBe(1500);
    expect(v.prev).toBe(5000); // Mon–Fri of last week: both rows
    const early = versusBefore(rows, periodOf("week", TODAY), "2026-12-02"); // Wednesday: only Mon–Wed of last week
    expect(early.prev).toBe(1000);
  });
  it("a finished period is compared in full, and a long month never reads past a short one", () => {
    const v = versusBefore(rows, periodOf("week", "2026-11-25"), TODAY);
    expect(v.partial).toBe(false); expect(v.total).toBe(5000); expect(v.prev).toBe(0);
    const mar = [E("2027-02-28", 10), E("2027-03-01", 99), E("2027-03-31", 5)];
    const m = versusBefore(mar, periodOf("month", "2027-03-31"), "2027-03-31");
    expect(m.prev).toBe(10); expect(m.before.end).toBe("2027-02-28"); expect(m.total).toBe(104);
  });
  it("sums tolerate strings and blanks", () => {
    expect(sumOf([{ amount: "12" }, { amount: null }, { amount: 3 }])).toBe(15);
    expect(inPeriod(rows, periodOf("week", TODAY))).toHaveLength(2);
  });
});
