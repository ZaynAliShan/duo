import { describe, it, expect } from "vitest";
import { buildModel, cycleInfo, parseKey, nextOvulation } from "../lib/cycle.js";
const cycles = [
  { period_start: "2026-04-03", period_end: "2026-04-07" },
  { period_start: "2026-05-01", period_end: "2026-05-04" },
  { period_start: "2026-05-30", period_end: "2026-06-03" },
  { period_start: "2026-06-28", period_end: "2026-07-02" },
];
describe("cycle model", () => {
  const m = buildModel(cycles);
  it("averages cycle + period length", () => { expect(m.avgLen).toBe(29); expect(m.avgPeriod).toBe(5); });
  it("predicts the next start", () => expect(m.nextStart.getTime()).toBe(parseKey("2026-07-27").getTime()));
  it("phases for July 19 (prototype day)", () => {
    const i = cycleInfo(parseKey("2026-07-19"), m);
    expect(i.day).toBe(22); expect(i.phase).toBe("luteal"); expect(i.predicted).toBe(false);
  });
  it("period days are period", () => expect(cycleInfo(parseKey("2026-06-29"), m).phase).toBe("period"));
  it("predicted period after next start", () => {
    const i = cycleInfo(parseKey("2026-07-28"), m);
    expect(i.predicted).toBe(true); expect(i.phase).toBe("period");
  });
  it("ovulation ≈ 14 days before next period", () => {
    const i = cycleInfo(parseKey("2026-07-13"), m); expect(i.ovu).toBe(true); expect(i.fertile).toBe(true);
  });
  it("handles no logs / before first log", () => {
    expect(cycleInfo(parseKey("2026-01-01"), m)).toBeNull();
    expect(cycleInfo(parseKey("2026-07-01"), buildModel([]))).toBeNull();
  });
  it("single cycle falls back to defaults", () => {
    const one = buildModel([{ period_start: "2026-08-01", period_end: null }]);
    expect(one.avgLen).toBe(28); expect(one.avgPeriod).toBe(5); expect(one.nextStart.getDate()).toBe(29);
  });
  it("next ovulation is in the future", () => {
    const n = nextOvulation(parseKey("2026-07-19"), m); expect(n > parseKey("2026-07-19")).toBe(true);
  });
});

import { seasonView, SEASONS, PHASES } from "../lib/cycle.js";
describe("seasonView — the Her cycle window", () => {
  // starts 3 Apr … 28 Jun → avg 29 days, period 5; next due 27 Jul; ovulation on day 16
  const m = buildModel(cycles);
  const at = (k) => seasonView(parseKey(k), m);
  it("period → winter, spring next", () => {
    const v = at("2026-06-29"); // day 2
    expect(v.scene).toBe("period"); expect(v.day).toBe(2); expect(v.next).toEqual({ phase: "follicular", in: 4 });
    expect(SEASONS[v.phase].season).toBe("winter");
  });
  it("follicular → summer (ovulation) next", () => {
    const v = at("2026-07-06"); // day 9
    expect(v.phase).toBe("follicular"); expect(v.next).toEqual({ phase: "ovulation", in: 7 });
  });
  it("ovulation day → autumn tomorrow", () => {
    const v = at("2026-07-13"); expect(v.phase).toBe("ovulation"); expect(v.day).toBe(16); expect(v.next).toEqual({ phase: "luteal", in: 1 });
  });
  it("luteal → winter (period) in toNext days", () => {
    const v = at("2026-07-21"); expect(v.phase).toBe("luteal"); expect(v.next).toEqual({ phase: "period", in: 6 }); expect(v.toNext).toBe(6);
  });
  it("due today and late: dusk scene, still autumn, counting from the last logged start", () => {
    const due = at("2026-07-27"); expect(due.scene).toBe("late"); expect(due.late).toBe(0); expect(due.day).toBe(30); expect(due.pos).toBe(1);
    const late = at("2026-07-30"); expect(late.late).toBe(3); expect(late.phase).toBe("luteal"); expect(late.next).toBeNull();
  });
  it("ribbon parts add up to the cycle and the pin moves along it", () => {
    const v = at("2026-07-06");
    expect(v.parts.reduce((s, [, n]) => s + n, 0)).toBe(29);
    expect(v.parts.map(([p]) => p)).toEqual(["period", "follicular", "ovulation", "luteal"]);
    expect(v.pos).toBeGreaterThan(0.25); expect(v.pos).toBeLessThan(0.35);
  });
  it("paused / no logs → null", () => {
    expect(at("2026-12-01")).toBeNull();
    expect(seasonView(parseKey("2026-07-01"), buildModel([]))).toBeNull();
  });
  it("every care idea she can see has a short phrase", () => {
    for (const p of Object.values(PHASES)) for (const c of p.care) if (c.did) expect(c.did.length).toBeLessThanOrEqual(40);
  });
});

import { comingOvulation, calendarDay, winterAfter, cyclePaused, cycleInfo as infoAt } from "../lib/cycle.js";
describe("no fertile window while a period is late (decision 9, 6 Dec)", () => {
  const P = (k) => { const [y, mo, d] = k.split("-").map(Number); return new Date(y, mo - 1, d); };
  const m = buildModel([{ period_start: "2026-10-01", period_end: "2026-10-05" }, { period_start: "2026-10-29", period_end: "2026-11-02" }]);
  it("before the period is due, the cycle page shows the next ovulation", () => {
    expect(comingOvulation(P("2026-11-05"), m)).toEqual(nextOvulation(P("2026-11-05"), m));
    expect(comingOvulation(P("2026-11-05"), m)).not.toBeNull();
  });
  it("on the day it's due and while it's late, none — until the period is logged", () => {
    expect(comingOvulation(P("2026-11-26"), m)).toBeNull(); // due today
    expect(comingOvulation(P("2026-11-28"), m)).toBeNull(); // 2 days late
    expect(nextOvulation(P("2026-11-28"), m)).not.toBeNull(); // (the raw guess would be the cycle after next)
    const logged = buildModel([...[{ period_start: "2026-10-01", period_end: "2026-10-05" }, { period_start: "2026-10-29", period_end: "2026-11-02" }], { period_start: "2026-11-28", period_end: null }]);
    expect(comingOvulation(P("2026-11-28"), logged)).not.toBeNull();
  });
  it("the calendars drop the guess on predicted days only, and only while late", () => {
    const pred = { day: 12, phase: "follicular", predicted: true, fertile: true, ovu: false };
    expect(calendarDay(pred, "2026-12-10", "2026-11-28", true)).toMatchObject({ fertile: false, ovu: false, waiting: true });
    expect(calendarDay(pred, "2026-12-10", "2026-11-28", null)).toBe(pred);
    const real = { ...pred, predicted: false };
    expect(calendarDay(real, "2026-11-20", "2026-11-28", true)).toBe(real);
    expect(calendarDay(null, "2026-11-28", "2026-11-28", true)).toBeNull();
    expect(calendarDay({ ...pred, phase: "ovulation", ovu: true }, "2026-12-10", "2026-11-28", true)).toMatchObject({ ovu: false, fertile: false });
  });
});

describe("while a period is late, nothing further ahead is guessed either (decision 17, 6 Dec)", () => {
  const P = (k) => { const [y, mo, d] = k.split("-").map(Number); return new Date(y, mo - 1, d); };
  const rows = [{ period_start: "2026-10-01", period_end: "2026-10-05" }, { period_start: "2026-10-29", period_end: "2026-11-02" }];
  const m = buildModel(rows); // 28-day cycles: due 26 Nov, then 24 Dec
  it("the cycle page shows 'the winter after' only before the next period is due", () => {
    expect(winterAfter(P("2026-11-05"), m)).toEqual(m.next2);
    expect(winterAfter(P("2026-11-26"), m)).toBeNull(); // due today
    expect(winterAfter(P("2026-11-28"), m)).toBeNull(); // late
    expect(winterAfter(P("2026-11-28"), buildModel([...rows, { period_start: "2026-11-28", period_end: null }]))).not.toBeNull(); // logged
  });
  it("the calendar: days up to today are late, every predicted day after it waits — the period after next too", () => {
    const today = "2026-11-28", late = { scene: "late" };
    const day = (k) => calendarDay(infoAt(P(k), m), k, today, late);
    expect(day("2026-11-27")).toMatchObject({ lateDay: true });
    expect(day("2026-11-28")).toMatchObject({ lateDay: true });
    expect(day("2026-12-05")).toMatchObject({ waiting: true, fertile: false, ovu: false });
    const after = day("2026-12-25"); // a predicted period day of the cycle after next
    expect(infoAt(P("2026-12-25"), m)).toMatchObject({ phase: "period", predicted: true });
    expect(after).toMatchObject({ waiting: true, fertile: false, ovu: false });
    expect(day("2026-10-02")).not.toHaveProperty("waiting"); // logged days keep their phase
  });
});

describe("a period so long overdue that the cycle page is paused (Reviewer 5)", () => {
  const P = (k) => { const [y, mo, d] = k.split("-").map(Number); return new Date(y, mo - 1, d); };
  const m = buildModel([{ period_start: "2026-07-01", period_end: "2026-07-05" }, { period_start: "2026-07-29", period_end: "2026-08-02" }]);
  it("the calendar paints no guessed past days either", () => {
    const today = "2026-12-06";
    expect(cyclePaused(P(today), m)).toBe(true);
    expect(infoAt(P("2026-08-27"), m)).toMatchObject({ phase: "period", predicted: true }); // the raw guess
    expect(calendarDay(infoAt(P("2026-08-27"), m), "2026-08-27", today, null, true)).toBeNull();
    expect(calendarDay(infoAt(P("2026-07-02"), m), "2026-07-02", today, null, true)).toMatchObject({ predicted: false }); // logged stays
    expect(cyclePaused(P("2026-08-10"), m)).toBe(false);
  });
});
