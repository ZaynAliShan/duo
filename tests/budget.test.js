import { describe, it, expect } from "vitest";
import { monthOf, shiftMonth, planFor, cameIn, spentBy, savedBy, picture, paceOf, perDay, suggestionsFor, coverOptions, underPlan, budgetCards, monthsFor, untagged } from "../lib/budget.js";

const TZ = "Asia/Karachi";
const TODAY = "2026-12-12";
const cats = [
  { id: "food", name: "Food", emoji: "🍜" },
  { id: "groc", name: "Groceries", emoji: "🥕" },
  { id: "fun", name: "Fun", emoji: "🎬" },
  { id: "old", name: "Old", emoji: "🌀", archived: true },
];
const goals = [
  { id: "ps5", name: "PS5", emoji: "🎮", target_amount: 150000, target_date: "2027-03-15" },
  { id: "trip", name: "Trip", emoji: "✈️", target_amount: 50000, completed_at: "2026-12-02T10:00:00Z" },
];
const L = (month, kind, id, amount, moved = 0, extra = {}) => ({ id: `${month}-${id}`, account_id: "fay", month, kind, category_id: kind === "category" ? id : null, goal_id: kind === "goal" ? id : null, name: id, emoji: "•", amount, moved, ...extra });

describe("months", () => {
  it("are first-of-month keys and step without drifting", () => {
    expect(monthOf("2026-12-31")).toBe("2026-12-01");
    expect(monthOf("2026-12")).toBe("2026-12-01");
    expect(shiftMonth("2026-12-01", 1)).toBe("2027-01-01");
    expect(shiftMonth("2026-03-31", -1)).toBe("2026-02-01");
  });
});

describe("planFor — carry forward", () => {
  const months = [{ month: "2026-10-01", total: 90000, account_id: "fay" }, { month: "2026-11-01", total: 100000, account_id: "fay" }];
  const lines = [
    L("2026-10-01", "category", "food", 15000),
    L("2026-11-01", "category", "food", 20000, -2000), L("2026-11-01", "category", "fun", 5000, 2000),
    L("2026-11-01", "category", "old", 1000), L("2026-11-01", "goal", "ps5", 20000), L("2026-11-01", "goal", "trip", 10000),
  ];
  const data = { months, lines, categories: cats, goals };

  it("a month with its own plan reads its own rows, covers included", () => {
    const p = planFor("fay", "2026-11-01", data, TODAY, TZ);
    expect(p).toMatchObject({ own: true, from: "2026-11-01", total: 100000, account_id: "fay" });
    expect(p.lines.find((l) => l.id === "food")).toMatchObject({ amount: 20000, moved: -2000, plan: 18000, name: "Food", emoji: "🍜" });
    expect(p.lines).toHaveLength(5); // its own rows stay, even the archived category and the jar that filled since
  });
  it("a new month inherits the newest earlier plan: amounts only, no covers", () => {
    const p = planFor("fay", "2026-12-01", data, TODAY, TZ);
    expect(p).toMatchObject({ own: false, from: "2026-11-01", total: 100000, account_id: "fay" });
    expect(p.lines.find((l) => l.id === "food")).toMatchObject({ amount: 20000, moved: 0, plan: 20000 });
    expect(p.lines.find((l) => l.id === "fun").plan).toBe(5000);
  });
  it("the current month leaves behind archived categories and full jars", () => {
    const ids = planFor("fay", "2026-12-01", data, TODAY, TZ).lines.map((l) => l.id);
    expect(ids).toEqual(["food", "fun", "ps5"]);
  });
  it("an older, never-opened month keeps what was still true then", () => {
    // pretend November had no row of its own: it inherits October; a month in the past keeps archived categories
    const p = planFor("fay", "2026-11-01", { ...data, months: [months[0]] }, TODAY, TZ);
    expect(p).toMatchObject({ own: false, from: "2026-10-01", total: 90000 });
    expect(p.lines.map((l) => l.id)).toEqual(["food"]);
    // a jar that filled in December was still being saved for in November
    const withJar = planFor("fay", "2026-11-01", { ...data, months: [months[0]], lines: [...lines, L("2026-10-01", "goal", "trip", 5000)] }, TODAY, TZ);
    expect(withJar.lines.map((l) => l.id)).toContain("trip");
  });
  it("no plan at all yet", () => {
    expect(planFor("fay", "2026-12-01", { categories: cats }, TODAY, TZ)).toEqual({ account_id: "fay", month: "2026-12-01", own: false, from: null, total: null, lines: [] });
    expect(planFor("fay", "2026-09-01", data, TODAY, TZ).from).toBe(null); // before the first plan
  });
  it("an unset total stays unset; a renamed category shows its new name; a deleted jar keeps its copy", () => {
    const p = planFor("fay", "2026-11-01", { months: [{ account_id: "fay", month: "2026-11-01", total: null }], lines: [L("2026-11-01", "category", "food", 100), L("2026-11-01", "goal", null, 50, 0, { name: "Gone", emoji: "🫙" })], categories: [{ ...cats[0], name: "Eating out" }], goals }, TODAY, TZ);
    expect(p.total).toBe(null);
    expect(p.lines[0].name).toBe("Eating out");
    expect(p.lines[1]).toMatchObject({ name: "Gone", emoji: "🫙", id: null, key: "line:2026-11-01-null" });
  });
  it("each card has its own plan: another card's rows never leak in", () => {
    const alf = { months: [...months, { account_id: "alf", month: "2026-12-01", total: 60000 }], lines: [...lines, { ...L("2026-12-01", "category", "food", 7000), account_id: "alf" }], categories: cats, goals };
    expect(planFor("alf", "2026-12-01", alf, TODAY, TZ)).toMatchObject({ own: true, total: 60000 });
    expect(planFor("alf", "2026-12-01", alf, TODAY, TZ).lines.map((l) => [l.id, l.plan])).toEqual([["food", 7000]]);
    expect(planFor("fay", "2026-12-01", alf, TODAY, TZ)).toMatchObject({ own: false, from: "2026-11-01", total: 100000 });
    expect(planFor("cash", "2026-12-01", alf, TODAY, TZ).from).toBe(null);
  });

});

describe("cameIn — the picked card", () => {
  const rows = {
    income: [{ account_id: "alf", amount: 250000, received_on: "2026-12-01" }, { account_id: "per", amount: 9000, received_on: "2026-12-03" }, { account_id: "alf", amount: 1, received_on: "2026-11-30" }],
    moves: [
      { kind: "transfer", from_account: "per", to_account: "alf", amount: 5000, moved_on: "2026-12-05", statement_id: "s1" },
      { kind: "transfer", from_account: "per", to_account: "alf", amount: 5000, moved_on: "2026-12-06", statement_id: "s2" }, // the same one, from the other statement
      { kind: "transfer", from_account: "per", to_account: "alf", amount: 5000, moved_on: "2026-12-20", statement_id: "s2" }, // a second, real one
      { kind: "transfer", from_account: "alf", to_account: "per", amount: 70000, moved_on: "2026-12-02" },                  // out: not taken off
      { kind: "refund", from_account: null, to_account: "alf", amount: 300, moved_on: "2026-12-07" },                    // a refund paid back onto it: money in (8 Dec)
    ],
  };
  it("income on it plus money moved into it, the same transfer once", () => {
    expect(cameIn("2026-12-01", rows, "alf")).toEqual({ total: 260300, income: 250000, movedIn: 10000, refund: 300 });
  });
  it("two hand-logged transfers of the same amount both count", () => {
    const r = { moves: [{ kind: "transfer", from_account: "a", to_account: "b", amount: 10, moved_on: "2026-12-01" }, { kind: "transfer", from_account: "a", to_account: "b", amount: 10, moved_on: "2026-12-01" }] };
    expect(cameIn("2026-12-01", r, "b").total).toBe(20);
  });
  it("money in from one of your own cards Duo keeps no balance for, or from your cash, came in — twins once (decision 24)", () => {
    const st = [{ id: "sx", account_id: "untracked" }, { id: "sa", account_id: "alf" }, { id: "sx2", account_id: "untracked" }];
    const r = { statements: st, income: [], moves: [
      { kind: "transfer", from_account: "untracked", to_account: "alf", amount: 8000, moved_on: "2026-12-10", statement_id: "sx" },
      { kind: "transfer", from_account: "untracked", to_account: "alf", amount: 8000, moved_on: "2026-12-11", statement_id: "sa" },  // its twin, from this card's statement
      { kind: "transfer", from_account: "untracked", to_account: "alf", amount: 8000, moved_on: "2026-12-12", statement_id: "sx2" }, // a second, real one (the same card's next statement)
      { kind: "transfer", from_account: "cash", to_account: "alf", amount: 700, moved_on: "2026-12-13" },                              // cash put in
    ] };
    expect(cameIn("2026-12-01", r, "alf")).toEqual({ total: 16700, income: 0, movedIn: 16700, refund: 0 });
  });
  it("another card, and no card picked", () => {
    expect(cameIn("2026-12-01", rows, "per").total).toBe(79000);
    expect(cameIn("2026-12-01", rows, null)).toBe(null);
  });
});

describe("spent and saved", () => {
  const entries = [
    { kind: "expense", k: "2026-12-01", amount: 500, category_id: "food" },
    { kind: "expense", k: "2026-12-31", amount: 700, category_id: "food" },
    { kind: "expense", k: "2027-01-01", amount: 9999, category_id: "food" },
    { kind: "expense", k: "2026-12-10", amount: 300, category_id: null },
    { kind: "moment", k: "2026-12-10", amount: 0 },
  ];
  it("every General expense in the month, by category", () => {
    expect(spentBy("2026-12-01", entries)).toEqual({ total: 1500, byCategory: { food: 1200, none: 300 } });
  });
  it("a card counts only what it paid for", () => {
    const tagged = [{ kind: "expense", k: "2026-12-02", amount: 400, category_id: "food", account_id: "fay" }, { kind: "expense", k: "2026-12-02", amount: 90, category_id: "food", account_id: "cash" }, ...entries];
    expect(spentBy("2026-12-01", tagged, "fay")).toEqual({ total: 400, byCategory: { food: 400 } });
    expect(spentBy("2026-12-01", tagged, "cash").total).toBe(90);
    expect(savedBy("2026-12-01", [{ goal_id: "ps5", k: "2026-12-03", amount: 2000, account_id: "fay" }, { goal_id: "ps5", k: "2026-12-03", amount: 50 }], "fay")).toEqual({ total: 2000, byGoal: { ps5: 2000 } });
  });
  it("untagged expenses are counted apart", () => {
    const u = untagged("2026-12-01", [...entries, { kind: "expense", k: "2026-12-05", amount: 10, account_id: "fay" }]);
    expect(u.total).toBe(1500);
    expect(u.rows).toHaveLength(3);
  });
  it("what went into jars in the month", () => {
    expect(savedBy("2026-12-01", [{ goal_id: "ps5", k: "2026-12-03", amount: 2000 }, { goal_id: "ps5", k: "2026-11-30", amount: 5 }])).toEqual({ total: 2000, byGoal: { ps5: 2000 } });
  });
});

describe("picture", () => {
  const plan = { month: "2026-12-01", total: 100000, lines: [
    { key: "category:food", kind: "category", id: "food", name: "Food", emoji: "🍜", amount: 20000, moved: 0, plan: 20000 },
    { key: "category:fun", kind: "category", id: "fun", name: "Fun", emoji: "🎬", amount: 5000, moved: 0, plan: 5000 },
    { key: "goal:ps5", kind: "goal", id: "ps5", name: "PS5", emoji: "🎮", amount: 20000, moved: 0, plan: 20000 },
  ] };
  const spent = { total: 25300, byCategory: { food: 15000, fun: 8000, groc: 2000, old: 100, none: 200 } };
  const saved = { total: 25000, byGoal: { ps5: 25000 } };
  const pic = picture(plan, spent, saved, cats);

  it("each pile: planned, done, left, past", () => {
    expect(pic.everyday[0]).toMatchObject({ id: "food", plan: 20000, done: 15000, left: 5000, past: 0 });
    expect(pic.everyday[1]).toMatchObject({ id: "fun", done: 8000, left: 0, past: 3000 });
    expect(pic.savings[0]).toMatchObject({ id: "ps5", done: 25000, left: 0, extra: 5000 });
  });
  it("the headline", () => {
    expect(pic).toMatchObject({ total: 100000, planned: 45000, unplanned: 55000, spent: 25300, saved: 25000, left: 49700, everydayPlanned: 25000, everydayLeft: 5000 });
  });
  it("spending with no plan, biggest first; only live categories can be planned", () => {
    expect(pic.notInPlan).toEqual({ total: 2300, rows: [
      { id: "groc", amount: 2000, plannable: true }, { id: null, amount: 200, plannable: false }, { id: "old", amount: 100, plannable: false },
    ] });
  });
  it("planning more than you have, and no total yet", () => {
    expect(picture({ ...plan, total: 40000 }, spent, saved, cats).unplanned).toBe(-5000);
    const none = picture({ ...plan, total: null }, spent, saved, cats);
    expect(none.unplanned).toBe(null);
    expect(none.left).toBe(null);
    expect(none.planned).toBe(45000);
  });
  it("a cover counts in the pile's plan", () => {
    const covered = picture({ ...plan, lines: [{ ...plan.lines[0], moved: -3000, plan: 17000 }, { ...plan.lines[1], moved: 3000, plan: 8000 }, plan.lines[2]] }, spent, saved, cats);
    expect(covered.everyday[1]).toMatchObject({ left: 0, past: 0 });
    expect(covered.everyday[0].left).toBe(2000);
    expect(covered.planned).toBe(45000);
  });
  it("cover options: room, biggest first, then not planned yet", () => {
    expect(coverOptions(pic, 3000, "category:fun").map((o) => o.key)).toEqual(["category:food", "unplanned"]);
    expect(coverOptions(pic, 6000, "category:fun").map((o) => o.key)).toEqual(["unplanned"]);
    expect(coverOptions(picture({ ...plan, total: null }, spent, saved, cats), 6000, "category:fun")).toEqual([]);
    const withJarRoom = picture(plan, spent, { total: 0, byGoal: {} }, cats);
    expect(coverOptions(withJarRoom, 3000, "category:fun").map((o) => o.key)).toEqual(["goal:ps5", "category:food", "unplanned"]);
  });
  it("saved together: the everyday piles as a whole, never below zero", () => {
    expect(underPlan(pic)).toBe(0); // 25,000 planned, 25,300 spent (unplanned spending counts too)
    expect(underPlan(picture(plan, { total: 23000, byCategory: { food: 15000, fun: 8000 } }, saved, cats))).toBe(2000);
  });
});

describe("pace", () => {
  it("days to go count today; the mark is the end of today", () => {
    expect(paceOf("2026-12-12", "2026-12-01")).toEqual({ days: 31, day: 12, toGo: 20, share: 12 / 31 });
    expect(paceOf("2026-12-31", "2026-12-01")).toMatchObject({ toGo: 1, share: 1 });
    expect(paceOf("2027-01-01", "2026-12-01")).toMatchObject({ toGo: 0, share: 1 });
    expect(paceOf("2026-11-30", "2026-12-01")).toMatchObject({ toGo: 31, share: 0 });
    expect(paceOf("2028-02-10", "2028-02-01").days).toBe(29);
  });
  it("a day's worth only while there's a day to go and something left", () => {
    expect(perDay({ everydayLeft: 36000 }, { toGo: 20 })).toBe(1800);
    expect(perDay({ everydayLeft: 100 }, { toGo: 1 })).toBe(100);
    expect(perDay({ everydayLeft: 100 }, { toGo: 0 })).toBe(null);
    expect(perDay({ everydayLeft: 0 }, { toGo: 5 })).toBe(null);
  });
});

describe("suggestions", () => {
  it("last plan, last month, your usual — only with data, each amount once", () => {
    expect(suggestionsFor("2026-12-01", { lastPlan: 20000, past: [18000, 21000, 24000] })).toEqual([
      { key: "last-plan", amount: 20000 }, { key: "last-month", amount: 18000 }, { key: "usual", amount: 21000 },
    ]);
    expect(suggestionsFor("2026-12-01", { lastPlan: 18000, past: [18000] })).toEqual([{ key: "last-plan", amount: 18000 }]);
    expect(suggestionsFor("2026-12-01", { past: [0, 0] })).toEqual([]);
    expect(suggestionsFor("2026-12-01", {})).toEqual([]);
    expect(suggestionsFor("2026-12-01", { past: [1234, 1111] })[1]).toEqual({ key: "usual", amount: 1200 });
  });
  it("a jar with a date: what it needs each month to get there", () => {
    // Rs 150,000 by March, 60,000 saved: December, January, February, March → 22,500 a month
    expect(suggestionsFor("2026-12-01", { goal: goals[0], savedSoFar: 60000 })).toEqual([{ key: "need", amount: 22500 }]);
    expect(suggestionsFor("2027-04-01", { goal: goals[0], savedSoFar: 0 })).toEqual([]);          // the date has passed
    expect(suggestionsFor("2026-12-01", { goal: goals[0], savedSoFar: 150000 })).toEqual([]);      // already there
  });
});

import { labelFit } from "../lib/budget.js";
describe("jar labels never wrap", () => {
  it("one form for the whole page, decided by the longest", () => {
    expect(labelFit([20000, 999999], [["left of", 20000]])).toEqual({ amt: "full", of: "full" });
    expect(labelFit([20000, 1000000], [["left of", 100000]])).toEqual({ amt: "tight", of: "full" });
    expect(labelFit([20000, 10600000], [["left of", 1000000]])).toEqual({ amt: "short", of: "short" }); // "left of 1,000,000" is 17
    expect(labelFit([], [])).toEqual({ amt: "full", of: "full" });
  });
});

describe("the cards Budget shows", () => {
  const accts = [
    { id: "hcash", owner_id: "h", kind: "cash", sort: 0 },
    { id: "zcash", owner_id: "z", kind: "cash", sort: 0 },
    { id: "office", owner_id: "z", kind: "card", sort: 2 },
    { id: "fay", owner_id: "z", kind: "card", sort: 0 },
    { id: "vault", owner_id: "z", kind: "card", sort: 1 },
    { id: "old", owner_id: "z", kind: "card", sort: 3, archived: true },
  ];
  it("yours first, cards before cash, in wallet order; your first card is the first view", () => {
    expect(budgetCards(accts, "z").map((a) => a.id)).toEqual(["fay", "vault", "office", "zcash", "hcash"]);
    expect(budgetCards(accts, "h").map((a) => a.id)).toEqual(["hcash", "fay", "vault", "office", "zcash"]);
  });
  it("months to pick: this one and back to the card's first plan", () => {
    const months = [{ account_id: "fay", month: "2026-09-01" }, { account_id: "alf", month: "2026-01-01" }];
    expect(monthsFor("fay", months, "2026-12-12")).toEqual(["2026-12-01", "2026-11-01", "2026-10-01", "2026-09-01"]);
    expect(monthsFor("cash", months, "2026-12-12")).toEqual(["2026-12-01"]);
  });
});

import { ceilingFor, roomFor } from "../lib/budget.js";
describe("keeping a card's plan in step with its money", () => {
  it("a card can't plan more than it has (plus what it already paid this month); cash has no ceiling", () => {
    expect(ceilingFor({ kind: "card" }, 40000.75, 10000)).toBe(50000);
    expect(ceilingFor({ kind: "card" }, -500, 0)).toBe(0);
    expect(ceilingFor({ kind: "cash" }, 40000, 0)).toBe(null);
    expect(ceilingFor({ kind: "card" }, null, 0)).toBe(null); // no balance known
  });
  it("a pile can have what the others leave", () => {
    const pic = { total: 50000, everyday: [{ key: "a", plan: 5005 }, { key: "b", plan: 20000 }], savings: [{ key: "g", plan: 5000 }] };
    expect(roomFor(pic, "b")).toBe(39995);
    expect(roomFor(pic, "new")).toBe(19995);
    expect(roomFor({ ...pic, total: null }, "a")).toBe(null);
    expect(roomFor({ ...pic, total: 1000 }, "new")).toBe(0);
  });
});

import { paidOut } from "../lib/budget.js";
describe("the ceiling adds back Office and moves out (decision 5, 6 Dec)", () => {
  const rows = {
    office: [
      { account_id: "per", amount: 3411.19, spent_on: "2026-12-02" },
      { account_id: "per", amount: 500, spent_on: "2026-11-30" },      // last month: not added
      { account_id: "vault", amount: 900, spent_on: "2026-12-03" },     // another card
    ],
    moves: [
      { kind: "transfer", from_account: "per", to_account: "vault", amount: 10000, moved_on: "2026-12-01", statement_id: "s-per" },
      { kind: "transfer", from_account: "per", to_account: "vault", amount: 10000, moved_on: "2026-12-02", statement_id: "s-vault" }, // the same transfer, saved by Vault's statement
      { kind: "cash_out", from_account: "per", to_account: "cash", amount: 2000, moved_on: "2026-12-04" },
      { kind: "sent", from_account: "per", to_account: null, amount: 1500, moved_on: "2026-12-05" },
      { kind: "transfer", from_account: "vault", to_account: "per", amount: 7000, moved_on: "2026-12-05" }, // money in: not here
    ],
  };
  it("counts Office paid with the card and every move out of it, a twin transfer once", () => {
    expect(paidOut("2026-12-01", rows, "per")).toEqual({ office: 3411.19, movedOut: 13500, total: 16911.19 });
    expect(paidOut("2026-12-01", rows, "vault")).toEqual({ office: 900, movedOut: 7000, total: 7900 });
    expect(paidOut("2026-12-01", {}, "per")).toEqual({ office: 0, movedOut: 0, total: 0 });
  });
  it("two real transfers of the same amount (not from two statements) both count", () => {
    const two = { moves: [
      { from_account: "per", to_account: "vault", amount: 5000, moved_on: "2026-12-01" },
      { from_account: "per", to_account: "vault", amount: 5000, moved_on: "2026-12-02" },
    ] };
    expect(paidOut("2026-12-01", two, "per").movedOut).toBe(10000);
  });
  it("feeds the ceiling: what's in it now + General + the rest that left this month", () => {
    expect(ceilingFor({ kind: "card" }, 29772.4, 4000 + paidOut("2026-12-01", rows, "per").total)).toBe(50683);
  });
});

import { planOfCategory } from "../lib/budget.js";
describe("Spending's planned line counts every card (decision 6, 6 Dec)", () => {
  const categories = [{ id: "food", name: "Food" }];
  const months = [
    { account_id: "live", month: "2026-11-01", total: 50000 },
    { account_id: "gone", month: "2026-11-01", total: 20000 },
    { account_id: "gone2", month: "2026-12-01", total: 9000 },
  ];
  const lines = [
    { id: "l1", account_id: "live", month: "2026-11-01", kind: "category", category_id: "food", amount: 10000, moved: 0 },
    { id: "l2", account_id: "gone", month: "2026-11-01", kind: "category", category_id: "food", amount: 4000, moved: 0 },
    { id: "l3", account_id: "gone2", month: "2026-12-01", kind: "category", category_id: "food", amount: 3000, moved: 0 },
  ];
  const accounts = [{ id: "live", archived: false }, { id: "gone", archived: true }, { id: "gone2", archived: true }];
  const data = { months, lines, categories, goals: [] };
  it("a removed card's plan counts for past months (carried ones too); this month only if it had its own", () => {
    expect(planOfCategory("food", "2026-11-01", accounts, data, "2026-12-06", "Asia/Karachi")).toBe(14000);
    expect(planOfCategory("food", "2026-12-01", accounts, data, "2026-12-06", "Asia/Karachi")).toBe(13000); // live carried + gone2's own
    // "gone" set its plan in November and didn't change it in December: December (now past) still shows it
    expect(planOfCategory("food", "2026-12-01", accounts, data, "2027-01-10", "Asia/Karachi")).toBe(17000);
    expect(planOfCategory("other", "2026-12-01", accounts, data, "2026-12-06", "Asia/Karachi")).toBe(0);
  });
});
