import { describe, it, expect } from "vitest";
import { keepsakes, kindOf, bookPages, latestPage, pageOfMonth, monthsIn, quietBetween, daysBetween, totals } from "../lib/scrapbook.js";

const Z = "z", H = "h";
const m = (id, k, by, tag, x = {}) => ({ id, k, user_id: by, moment_tag: tag, moment_emoji: "✨", note: "", happened_at: k + "T12:00:00Z", ...x });
const MOMENTS = [
  m(1, "2026-08-14", Z, "just us", { note: "date night" }),
  m(3, "2026-08-28", Z, "cooked together", { note: "biryani night" }),
  m(6, "2026-12-02", H, "movie night", { note: "Dune" }),
  m(9, "2026-12-04", Z, "long walk", { photo_path: "c/z/park.jpg" }),
  m(13, "2026-12-05", Z, "cooked together", { note: "midnight biryani" }),
  m(20, "2026-12-05", H, "checked in"), m(21, "2026-12-05", H, "checked in"), // the feed's markers: never keepsakes
];
const CHECKINS = [
  { user_id: H, day: "2026-08-29", mood: "🥰", note: "promotion!" }, { user_id: Z, day: "2026-08-29", mood: "😊" },
  { user_id: H, day: "2026-12-05", mood: "🥰" },
  { user_id: H, day: "2026-12-06", mood: "🥰", photo_path: "c/h/today.jpg" },
];

describe("keepsakes", () => {
  const all = keepsakes({ moments: MOMENTS, checkins: CHECKINS, heartsBy: { 13: [{ user_id: H }], 20: [{ user_id: Z }] }, meId: Z, today: "2026-12-06" });
  it("each kind of moment gets its own look; a photo always makes a polaroid", () => {
    expect(kindOf({ moment_tag: "movie night" })).toBe("tix");
    expect(kindOf({ moment_tag: "cooked together" })).toBe("rec");
    expect(kindOf({ moment_tag: "long walk", photo_path: "x" })).toBe("pol");
    expect(kindOf({ moment_tag: "something new" })).toBe("pol");
  });
  it("leaves out the feed's 'checked in' markers and makes one photo-booth strip per check-in day", () => {
    expect(all.filter((x) => x.kind !== "booth").map((x) => x.id)).toEqual([1, 3, 6, 9, 13]);
    expect(all.filter((x) => x.kind === "booth").map((x) => x.k)).toEqual(["2026-08-29", "2026-12-05", "2026-12-06"]);
  });
  it("reads forward, and a day's check-in strip comes after its moments", () => {
    expect(all.map((x) => x.key)).toEqual(["m1", "m3", "c2026-08-29", "m6", "m9", "m13", "c2026-12-05", "c2026-12-06"]);
  });
  it("puts you first on a strip", () => {
    expect(all.find((x) => x.k === "2026-08-29").who.map((w) => w.user_id)).toEqual([Z, H]);
  });
  it("stamps a repeat with which time it is and how long since the last one", () => {
    expect(all.find((x) => x.id === 13).again).toEqual({ n: 2, days: 99 });
    expect(all.find((x) => x.id === 3).again).toBeNull();
  });
  it("keeps hearts, including the ones on a check-in's feed marker", () => {
    expect(all.find((x) => x.id === 13).hearts).toEqual([H]);
    expect(all.find((x) => x.key === "c2026-12-05").hearts).toEqual([Z]);
  });
  it("hides their check-in for today until you've posted yours — like Today does", () => {
    expect(all.find((x) => x.key === "c2026-12-06").who[0].hidden).toBe(true);
    const mine = keepsakes({ moments: [], checkins: [...CHECKINS, { user_id: Z, day: "2026-12-06", mood: "😊" }], meId: Z, today: "2026-12-06" });
    expect(mine.find((x) => x.key === "c2026-12-06").who.every((w) => !w.hidden)).toBe(true);
    expect(all.find((x) => x.key === "c2026-12-05").who[0].hidden).toBe(false); // only today
  });
});

describe("the book", () => {
  const items = keepsakes({ moments: MOMENTS, checkins: CHECKINS, meId: Z, today: "2026-12-06" });
  it("is a bookplate, four keepsakes a page, then the waiting page", () => {
    const p = bookPages(items);
    expect(p.map((x) => x.kind)).toEqual(["plate", "month", "month", "month", "end"]);
    expect(p[2].items.length).toBe(4); expect(p[3].items.length).toBe(1);
    expect(p[2].first).toBe(true); expect(p[3].first).toBe(false);
    expect(p[2].count).toEqual({ moments: 3, days: 2 });
  });
  it("says which months were quiet at the foot of a month's last page", () => {
    const p = bookPages(items);
    expect(p[1].quiet).toBe("Sep – Nov · quiet months 🍂");
    expect(quietBetween("2026-08", "2026-10")).toBe("Sep · a quiet month 🍂");
    expect(quietBetween("2026-11", "2026-12")).toBeNull();
    expect(quietBetween("2026-12", "2027-02")).toBe("Jan · a quiet month 🍂");
  });
  it("on a laptop has an even number of pages so every spread is whole", () => {
    expect(bookPages(items, { spread: true }).length % 2).toBe(0);
  });
  it("opens on the latest page; tabs find a month's first page", () => {
    const p = bookPages(items);
    expect(latestPage(p)).toBe(3);
    expect(pageOfMonth(p, "2026-12")).toBe(2);
    expect(pageOfMonth(p, "start")).toBe(0);
    expect(monthsIn(p)).toEqual(["2026-08", "2026-12"]);
  });
  it("an empty book is a bookplate and a waiting page", () => {
    const p = bookPages([]);
    expect(p.map((x) => x.kind)).toEqual(["plate", "end"]);
    expect(latestPage(p)).toBe(0);
  });
  it("counts days across months and years", () => {
    expect(daysBetween("2026-12-31", "2027-01-02")).toBe(2);
    expect(totals(items)).toEqual({ moments: 5, days: 3 });
  });
});
