import { describe, it, expect } from "vitest";
import { NAV, pagesFor, tabSlots, movedToMore, listOf, walletNames } from "../lib/nav.js";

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
    expect(ids(more)).toEqual(["scrapbook", "notes", "cycle", "cal", "us"]);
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
    expect(ids(movedToMore(ids(NAV), pagesFor()))).toEqual(["scrapbook", "notes", "cycle", "cal", "us"]);
  });
  it("lists names the way you'd say them", () => {
    expect(listOf(["Feed"])).toBe("Feed");
    expect(listOf(["Feed", "Goals"])).toBe("Feed and Goals");
    expect(listOf(["Memories", "Corkboard", "Us"])).toBe("Memories, Corkboard and Us");
  });
});

describe("the accounts page (step 4)", () => {
  const me = { id: "z", display_name: "Zain", office_on: true }, partner = { id: "h", display_name: "Hamna" };
  const card = (owner, extra = {}) => ({ id: owner + Math.random(), owner_id: owner, kind: "card", tracked: true, archived: false, ...extra });
  it("is there from day one (a new person only has Cash), called Accounts until someone keeps a balance", () => {
    expect(ids(pagesFor({ me, partner }))).not.toContain("money"); // code ahead of its migration: no page
    const cash = { id: "cash", owner_id: "z", kind: "cash", tracked: false, archived: false };
    for (const accounts of [[cash], [cash, card("z", { tracked: false })]]) {
      const pages = pagesFor({ me, partner, accounts, budgetReady: true });
      expect(pages.find((p) => p.id === "money").label).toBe("Accounts");
      expect(ids(tabSlots(pages).bar)).toEqual(["today", "spending", "budget", "money"]);
    }
  });
  it("is named for its owner once they keep a balance, and takes the third slot", () => {
    const pages = pagesFor({ me, partner, accounts: [card("z"), card("z", { archived: true })] });
    const money = pages.find((p) => p.id === "money");
    expect(money.label).toBe("Zain's money");
    expect(money.tab).toBe("Zain");
    expect(ids(tabSlots(pages).bar)).toEqual(["today", "spending", "money", "office"]);
  });
  it("is called Accounts when you both keep balances, or the name is long", () => {
    expect(pagesFor({ me, partner, accounts: [card("z"), card("h")] }).find((p) => p.id === "money").label).toBe("Accounts");
    const long = pagesFor({ me: { ...me, display_name: "Muhammad Zain" }, partner, accounts: [card("z")] }).find((p) => p.id === "money");
    expect(long.label).toBe("Muhammad Zain's money");
    expect(long.tab).toBe("Accounts");
  });
});

describe("the accounts page's own name", () => {
  const accounts = [{ id: "a", owner_id: "z", kind: "card", tracked: true, archived: false }];
  it("uses what the owner called it, with a short tab", () => {
    const n = walletNames({ me: { id: "z", display_name: "Zain", wallet_name: "His Income Stream" }, accounts });
    expect(n).toEqual({ label: "His Income Stream", tab: "Income" });
    expect(walletNames({ me: { id: "z", display_name: "Zain", wallet_name: "Vaults" }, accounts })).toEqual({ label: "Vaults", tab: "Vaults" });
    expect(walletNames({ me: { id: "z", display_name: "Zain", wallet_name: "Our big family pot" }, accounts }).tab).toBe("Zain");
  });
});

describe("the Budget page (budget step 2)", () => {
  const me = { id: "z", display_name: "Zain", office_on: true }, partner = { id: "h", display_name: "Hamna" };
  const card = { id: "c", owner_id: "z", kind: "card", tracked: true, archived: false };
  it("is there once its tables exist, right after Spending", () => {
    expect(ids(pagesFor({}))).not.toContain("budget"); // code ahead of its migration: no page
    expect(ids(tabSlots(pagesFor({ budgetReady: true })).bar)).toEqual(["today", "spending", "budget", "feed"]);
    expect(ids(pagesFor({ budgetReady: true })).slice(0, 3)).toEqual(["today", "spending", "budget"]); // the sidebar's Money group
  });
  it("with a wallet and office: Today · Spending · Budget · Wallet, and Office moves under More (told once)", () => {
    const pages = pagesFor({ me, partner, accounts: [card], budgetReady: true });
    const { bar, more } = tabSlots(pages);
    expect(ids(bar)).toEqual(["today", "spending", "budget", "money"]);
    expect(ids(more)[0]).toBe("office");
    expect(ids(movedToMore(["today", "spending", "money", "office"], pages))).toEqual(["office"]);
  });
});

describe("the cycle page's name (decision 2, 6 Dec)", () => {
  const label = (ctx) => pagesFor(ctx).find((p) => p.id === "cycle").label;
  it("says My cycle on the phone of the one who logs it, Her cycle on the partner's", () => {
    expect(label({ cycleMine: true })).toBe("My cycle");
    expect(label({ cycleMine: true, cycleTheirs: true })).toBe("My cycle"); // (both log: each phone shows its own)
    expect(label({ cycleTheirs: true })).toBe("Her cycle");
  });
  it("says plain Cycle until anyone has logged one (decision 21)", () => {
    expect(label({ cycleMine: false, cycleTheirs: false })).toBe("Cycle");
    expect(label({})).toBe("Cycle");
    expect(NAV.find((p) => p.id === "cycle").label).toBe("Cycle");
  });
  it("the tab stays short", () => {
    const pages = pagesFor({ cycleMine: true });
    expect(pages.find((p) => p.id === "cycle").tab).toBe("Cycle");
    expect(ids(tabSlots(pages).more)).toContain("cycle");
  });
});
