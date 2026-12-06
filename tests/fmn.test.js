import { describe, it, expect } from "vitest";
import { parseDayMonth, daysUntil, countdown, isAllergy, fitsOnLine, quizQuestion, quizLine, specials } from "../lib/fmn.js";

const now = new Date(2026, 11, 6, 15, 0); // 6 Dec 2026, mid-afternoon

describe("parseDayMonth reads dates the way people type them", () => {
  it.each([
    ["14 Mar", { day: 14, month: 2 }], ["14 March 1998", { day: 14, month: 2 }], ["March 14", { day: 14, month: 2 }],
    ["2nd of Jan", { day: 2, month: 0 }], ["14/03", { day: 14, month: 2 }], ["14.03.1998", { day: 14, month: 2 }],
    ["1998-03-14", { day: 14, month: 2 }], ["29 Feb", { day: 29, month: 1 }],
  ])("%s", (t, want) => expect(parseDayMonth(t)).toEqual(want));
  it.each(["", "doodh patti", "31 Feb", "14/13", "soon"])("not a date: %s", (t) => expect(parseDayMonth(t)).toBeNull());
});

describe("daysUntil counts to the next one", () => {
  it("later this year, next year, today", () => {
    expect(daysUntil("25 Dec", now)).toBe(19);
    expect(daysUntil("14 Mar", now)).toBe(98);
    expect(daysUntil("2 Jan", now)).toBe(27);
    expect(daysUntil("6 Dec", now)).toBe(0);
    expect(daysUntil("5 Dec", now)).toBe(364);
  });
  it("29 Feb in a normal year lands on the 28th", () => expect(daysUntil("29 Feb", now)).toBe(daysUntil("28 Feb", now)));
});

describe("countdown", () => {
  const f = (value, section = "dates") => ({ section, value });
  it("only for dates that parse", () => {
    expect(countdown(f("14 Mar", "favs"), now)).toBeNull();
    expect(countdown(f("the day we met"), now)).toBeNull();
    expect(countdown(f(""), now)).toBeNull();
  });
  it("soon within a month, plain after", () => {
    expect(countdown(f("2 Jan"), now)).toEqual({ days: 27, soon: true, text: "soon! 27 days ✦" });
    expect(countdown(f("14 Mar"), now)).toEqual({ days: 98, soon: false, text: "98 days to go" });
    expect(countdown(f("6 Dec"), now).text).toBe("today! 🎉");
    expect(countdown(f("7 Dec"), now).text).toBe("tomorrow! ✦");
  });
});

describe("small rules", () => {
  it("allergies get the notice", () => { expect(isAllergy({ label: "Allergies" })).toBe(true); expect(isAllergy({ label: "Shoe size" })).toBe(false); });
  it("short values sit on the line", () => { expect(fitsOnLine("38")).toBe(true); expect(fitsOnLine("doodh patti, less sugar")).toBe(false); expect(fitsOnLine("")).toBe(false); });
  it("quiz questions use the name, or 'our'", () => {
    expect(quizQuestion({ label: "Shoe size" }, "Hamna")).toBe("Hamna's shoe size?");
    expect(quizQuestion({ label: "Our song" }, null)).toBe("Our song?");
    expect(quizQuestion({ label: "Anniversary" }, null)).toBe("Our anniversary?");
  });
  it("quiz line is kind at every count", () => {
    expect(quizLine(0, 5, "Hamna")).toMatch(/guess/);
    expect(quizLine(2, 5, "Hamna")).toBe("2 of 5 checked ✦");
    expect(quizLine(5, 5, "Hamna")).toMatch(/know Hamna/);
    expect(quizLine(0, 0, "Hamna")).toBe("");
  });
});

describe("specials (the corkboard card's rotating line)", () => {
  const partner = { id: "h", display_name: "Hamna" };
  const facts = [
    { id: "1", about_profile_id: "h", section: "favs", emoji: "☕", label: "Coffee/tea order", value: "doodh patti" },
    { id: "2", about_profile_id: "h", section: "dates", emoji: "🎂", label: "Birthday", value: "14 Mar" },
    { id: "3", about_profile_id: "z", section: "dates", emoji: "🎂", label: "Birthday", value: "2 Jan" },
    { id: "4", about_profile_id: null, section: "dates", emoji: "🥂", label: "Anniversary", value: "20 Dec" },
    { id: "5", about_profile_id: "h", section: "favs", emoji: "🥨", label: "Snacks", value: "" },
  ];
  const s = specials(facts, partner, now);
  it("a date coming up goes first, never things about yourself or blanks", () => {
    expect(s[0]).toBe("🥂 Anniversary · in 14 days");
    expect(s.join(" ")).not.toMatch(/2 Jan|in 27 days|Snacks/);
    expect(s).toContain("☕ Hamna's coffee/tea order: doodh patti");
    expect(s.length).toBeLessThanOrEqual(3);
  });
  it("nothing filled → nothing to say", () => expect(specials([], partner, now)).toEqual([]));
});
