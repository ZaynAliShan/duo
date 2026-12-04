import { describe, it, expect } from "vitest";
import { NAV, pagesFor, tabSlots, movedToMore, listOf } from "../lib/nav.js";

const ids = (l) => l.map((p) => p.id);
// what steps 3 and 4 will add: pages that only exist once someone uses them
const LATER = [
  ...NAV.slice(0, 2),
  { id: "money", href: "/money", label: "Accounts", tab: "Zain", group: "money", bar: 3, when: (c) => !!c.tracked },
  { id: "office", href: "/office", label: "Office", tab: "Office", group: "money", bar: 4, when: (c) => !!c.office },
  ...NAV.slice(2),
];

describe("the phone tab bar", () => {
  it("today: Today · Spending · Feed · Goals, the rest under More", () => {
    const { bar, more } = tabSlots(pagesFor());
    expect(ids(bar)).toEqual(["today", "spending", "feed", "goals"]);
    expect(ids(more)).toEqual(["mems", "notes", "cycle", "cal", "us"]);
  });
  it("every page is in exactly one place", () => {
    const { bar, more } = tabSlots(pagesFor());
    expect([...ids(bar), ...ids(more)].sort()).toEqual(ids(pagesFor()).sort());
    expect(ids(pagesFor())).not.toContain("office"); // nobody logs office: no Office page at all
  });
  it("Office takes a tab once either of you logs office, and Goals moves under More", () => {
    for (const ctx of [{ me: { office_on: true } }, { partner: { office_on: true } }]) {
      const { bar, more } = tabSlots(pagesFor(ctx));
      expect(ids(bar)).toEqual(["today", "spending", "office", "feed"]);
      expect(ids(more)[0]).toBe("goals");
    }
    expect(ids(movedToMore(["today", "spending", "feed", "goals"], pagesFor({ me: { office_on: true } })))).toEqual(["goals"]);
  });
  it("accounts and office take their slots only when the couple has them", () => {
    expect(ids(tabSlots(pagesFor({}, LATER)).bar)).toEqual(["today", "spending", "feed", "goals"]);
    expect(ids(tabSlots(pagesFor({ office: true }, LATER)).bar)).toEqual(["today", "spending", "office", "feed"]);
    const both = tabSlots(pagesFor({ tracked: true, office: true }, LATER));
    expect(ids(both.bar)).toEqual(["today", "spending", "money", "office"]);
    expect(ids(both.more).slice(0, 2)).toEqual(["feed", "goals"]); // More keeps the sidebar's order
  });
  it("says what moved, once the slots change", () => {
    const pages = pagesFor({ tracked: true, office: true }, LATER);
    expect(ids(movedToMore(["today", "spending", "feed", "goals"], pages))).toEqual(["feed", "goals"]);
    expect(movedToMore(["today", "spending", "money", "office"], pages)).toEqual([]);
    // the old bar held every page: all five that left it are named
    expect(ids(movedToMore(ids(NAV), pagesFor()))).toEqual(["mems", "notes", "cycle", "cal", "us"]);
  });
  it("lists names the way you'd say them", () => {
    expect(listOf(["Feed"])).toBe("Feed");
    expect(listOf(["Feed", "Goals"])).toBe("Feed and Goals");
    expect(listOf(["Memories", "Corkboard", "Us"])).toBe("Memories, Corkboard and Us");
  });
});
