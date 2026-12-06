import { describe, it, expect } from "vitest";
import { paceLine } from "../lib/pace.js";
const now = new Date(2026, 7, 28);
describe("paceLine is kind in every branch", () => {
  const cases = [
    paceLine({ saved: 0, target: 100000 }, now),
    paceLine({ saved: 50000, target: 100000 }, now),
    paceLine({ saved: 90000, target: 100000 }, now),
    paceLine({ saved: 20000, target: 300000, target_date: "2026-12-20" }, now),
    paceLine({ saved: 290000, target: 300000, target_date: "2026-12-20" }, now),
    paceLine({ saved: 1000, target: 300000, target_date: "2026-01-01" }, now),
    paceLine({ saved: 1000, target: 300000, target_date: "2026-09-05" }, now),
    paceLine({ saved: 300000, target: 300000 }, now),
  ];
  it("never scolds", () => {
    for (const c of cases) {
      expect(c).toBeTruthy();
      expect(c).not.toMatch(/behind|late|fail|over|missed|only|should/i);
    }
  });
  it("gives a weekly number when there's a date", () => {
    expect(cases[3]).toBe("Rs 16,500/week makes 20 Dec 💛"); // 280,000 over 17 weeks
  });
  it("says 'on time' only when the jar is where an even pace would have it", () => {
    const g = { saved: 150000, target: 300000, target_date: "2026-12-20", created_at: "2026-06-01T10:00:00Z" };
    expect(paceLine(g, now)).toMatch(/keeps you on time/);
    expect(paceLine({ ...g, saved: 20000 }, now)).toMatch(/makes 20 Dec/);
  });
  it("stays short — one line on a phone, and never repeats the card's 'to go'", () => {
    for (const c of cases) { expect(c.length).toBeLessThanOrEqual(40); expect(c).not.toMatch(/to go/); }
  });
  it("handles a passed date softly", () => expect(cases[5]).toMatch(/no rush/));
  it("celebrates full", () => expect(cases[7]).toMatch(/🎉/));
});

describe("paceLine on the target day itself (Reviewer 4)", () => {
  it("doesn't say the date has passed on the day", () => {
    const at = new Date("2026-12-06T09:00:00");
    expect(paceLine({ saved: 1000, target: 5000, target_date: "2026-12-06" }, at)).not.toMatch(/passed/);
    expect(paceLine({ saved: 1000, target: 5000, target_date: "2026-12-05" }, at)).toMatch(/passed/);
  });
});
