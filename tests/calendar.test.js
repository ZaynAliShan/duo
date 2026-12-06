import { describe, it, expect } from "vitest";
import { recursHits, weekKeys, monthiversary, dayBundle, dayPicture, monthSummary, phasePicture, tripNearPeriod, CHECKED_IN } from "../lib/calendar.js";

const Z = "z", H = "h";
const ex = (user_id, amount, category_id = "food") => ({ kind: "expense", user_id, amount, category_id });
const mo = (user_id, moment_emoji, moment_tag = "just us") => ({ kind: "moment", user_id, moment_emoji, moment_tag });
const ci = (user_id) => ({ kind: "moment", user_id, moment_emoji: "📸", moment_tag: CHECKED_IN });

describe("recursHits", () => {
  it("once, monthly, yearly", () => {
    expect(recursHits("2026-12-20", "none", "2026-12-20")).toBe(true);
    expect(recursHits("2026-12-20", "none", "2027-01-20")).toBe(false);
    expect(recursHits("2026-11-27", "monthly", "2026-12-27")).toBe(true);
    expect(recursHits("2026-11-27", "monthly", "2026-10-27")).toBe(false); // not before it starts
    expect(recursHits("2026-12-28", "yearly", "2027-12-28")).toBe(true);
    expect(recursHits("2026-12-28", "yearly", "2027-01-28")).toBe(false);
  });
  it("the 31st lands on the last day of short months", () => {
    expect(recursHits("2026-01-31", "monthly", "2026-02-28")).toBe(true);
    expect(recursHits("2026-01-31", "monthly", "2026-04-30")).toBe(true);
  });
});

describe("weekKeys", () => {
  it("Monday first, 7 days", () => {
    expect(weekKeys("2026-12-06")).toEqual(["2026-11-30", "2026-12-01", "2026-12-02", "2026-12-03", "2026-12-04", "2026-12-05", "2026-12-06"]);
    expect(weekKeys("2026-11-30")[0]).toBe("2026-11-30");
  });
});

describe("monthiversary", () => {
  it("counts months on the day", () => {
    expect(monthiversary("2024-11-09", "2026-12-09")).toBe(25);
    expect(monthiversary("2024-11-09", "2026-11-09")).toBe(24);
    expect(monthiversary("2024-11-09", "2026-12-10")).toBe(0);
    expect(monthiversary("2024-11-09", "2024-11-09")).toBe(0);
    expect(monthiversary(null, "2026-12-09")).toBe(0);
  });
});

describe("dayBundle", () => {
  it("check-ins once per person, jars summed per person per jar, spend split by person", () => {
    const b = dayBundle([ex(Z, 2400), ex(H, 850), ci(H), ci(H), ci(Z), mo(H, "💛")],
      [{ user_id: H, goal_id: "g1", amount: 2500 }, { user_id: H, goal_id: "g1", amount: "2500" }, { user_id: Z, goal_id: "g2", amount: 1000 }]);
    expect(b.spent).toBe(3250);
    expect(b.by).toEqual({ z: 2400, h: 850 });
    expect(b.checkins.sort()).toEqual(["h", "z"]);
    expect(b.moments).toHaveLength(1);
    expect(b.jars).toEqual([{ user_id: H, goal_id: "g1", amount: 5000, notes: [] }, { user_id: Z, goal_id: "g2", amount: 1000, notes: [] }]);
  });
});

describe("dayPicture", () => {
  const cat = (id) => ({ food: "🍜", shop: "🛒" })[id];
  it("follows the priority", () => {
    expect(dayPicture(dayBundle([mo(H, "💛")]), { anniv: true })).toBe("💞");
    expect(dayPicture(dayBundle([ex(Z, 9000, "shop"), mo(H, "💛")]), { catEmoji: cat })).toBe("💛");
    expect(dayPicture(dayBundle([ex(Z, 900, "food"), ex(H, 5400, "shop")]), { catEmoji: cat })).toBe("🛒");
    expect(dayPicture(dayBundle([ex(Z, 900, "nope")]), { catEmoji: cat })).toBe("🛍");
    expect(dayPicture(dayBundle([], [{ user_id: H, goal_id: "g", amount: 1 }]))).toBe("🫙");
    expect(dayPicture(dayBundle([ci(Z)]))).toBe("📸");
    expect(dayPicture(dayBundle([]))).toBe("");
  });
  it("future days only show plans", () => {
    expect(dayPicture(dayBundle([]), { future: true, marks: [{ emoji: "🏔" }] })).toBe("🏔");
    expect(dayPicture(dayBundle([]), { future: true })).toBe("");
  });
});

describe("monthSummary", () => {
  it("counts up to today only", () => {
    const days = { "2026-12-01": dayBundle([ex(Z, 950)]), "2026-12-03": dayBundle([mo(H, "🎬")], [{ user_id: H, goal_id: "g", amount: 5 }]), "2026-12-20": dayBundle([ex(Z, 99999)]) };
    expect(monthSummary(days, "2026-12-06")).toEqual({ spent: 950, moments: 1, jarDays: 1 });
  });
});

describe("phasePicture", () => {
  it("maps phases", () => {
    expect(phasePicture({ phase: "period" })).toBe("🌸");
    expect(phasePicture({ phase: "ovulation", ovu: true, fertile: true })).toBe("✨");
    expect(phasePicture({ phase: "follicular", fertile: true })).toBe("🌼");
    expect(phasePicture({ phase: "luteal" })).toBe("🍂");
    expect(phasePicture({ phase: "follicular" })).toBe("🌱");
    expect(phasePicture(null)).toBe("");
  });
});

describe("tripNearPeriod", () => {
  it("finds a trip within a week of the next period", () => {
    const trips = [{ day: "2026-12-20", label: "Hunza trip", emoji: "🏔" }, { day: "2027-03-01", label: "far" }];
    expect(tripNearPeriod("2026-12-17", trips, "2026-12-06")?.label).toBe("Hunza trip");
    expect(tripNearPeriod(new Date(2026, 11, 17), trips, "2026-12-06")?.label).toBe("Hunza trip");
    expect(tripNearPeriod("2027-01-20", trips, "2026-12-06")).toBe(null);
    expect(tripNearPeriod("2026-12-17", trips, "2026-12-21")).toBe(null); // already gone
    expect(tripNearPeriod(null, trips, "2026-12-06")).toBe(null);
  });
});
