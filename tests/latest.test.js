import { describe, it, expect } from "vitest";
import { linesOn, tidyName, newestFirst, byDay } from "../lib/latest.js";

// made-up cards and rows (never anyone's real numbers)
const card = { id: "f", name: "Personal" };
const vault = { id: "v", name: "Vault", emoji: "🔐" };
const cats = { g: { name: "Groceries", emoji: "🛒" }, food: { name: "Food", emoji: "🍕" } };
const opts = { catOf: (id) => cats[id] || null, accountOf: (id) => [card, vault].find((a) => a.id === id) || null };
const names = (rows) => linesOn(card, rows, opts).map((l) => l.name);

describe("the latest on a card — newest on top, always", () => {
  // 5 Dec: groceries logged by hand
  const groceries = { id: "g1", kind: "expense", account_id: "f", amount: 500, category_id: "g", note: "", day: "2026-12-05", created_at: "2026-12-05T15:40:00Z", user_id: "z" };
  const older = [
    { id: "c1", kind: "expense", account_id: "f", amount: 640, category_id: null, note: "CAREEM", source: "statement", statement_id: "s0", day: "2026-12-03", created_at: "2026-12-04T09:00:00Z", user_id: "z" },
  ];

  it("a hand entry shows at once, on top", () => {
    const l = linesOn(card, { entries: [...older, groceries] }, opts);
    expect(l[0].name).toBe("Groceries");
    expect(l[0].bank).toBe(false);
    expect(l[1].name).toBe("Careem"); // a statement's capitals made readable
  });

  it("next day's statement: the same payment shows once, as the bank's; the pizza after it goes on top", () => {
    const matched = { ...groceries, statement_id: "s1", bank_name: "IMTIAZ SUPER MARKET" };
    const pizza = { id: "p1", kind: "expense", account_id: "f", amount: 1850, category_id: "food", note: "BROADWAY PIZZA", source: "statement", statement_id: "s1",
      day: "2026-12-05", created_at: "2026-12-06T10:00:00Z", user_id: "z" };
    const l = linesOn(card, { entries: [...older, matched, pizza] }, opts);
    expect(l.map((x) => x.name)).toEqual(["Broadway Pizza", "Imtiaz Super Market", "Careem"]);
    expect(l.filter((x) => x.amount === 500)).toHaveLength(1);
    expect(l[1].bank).toBe(true);
    expect(l[1].what).toBe("🛒 Groceries"); // still counts as what you said
    expect(l[1]).toMatchObject({ hand: true, handName: "Groceries" }); // logged by hand, then confirmed
    expect(l[0]).toMatchObject({ hand: false, bank: true });           // only on the statement
  });

  it("then a cold drink logged after the statement goes on top", () => {
    const drink = { id: "d1", kind: "expense", account_id: "f", amount: 400, category_id: "food", note: "Cold drink", day: "2026-12-06", created_at: "2026-12-06T13:15:00Z", user_id: "z" };
    const pizza = { id: "p1", kind: "expense", account_id: "f", amount: 1850, category_id: "food", note: "BROADWAY PIZZA", source: "statement", statement_id: "s1", day: "2026-12-05", created_at: "2026-12-06T10:00:00Z", user_id: "z" };
    expect(names({ entries: [...older, groceries, pizza, drink] }).slice(0, 3)).toEqual(["Cold drink", "Broadway Pizza", "Groceries"]);
  });

  it("anything logged after the statement, even for the same day, goes above the statement's lines", () => {
    const pizza = { id: "p1", kind: "expense", account_id: "f", amount: 1850, category_id: "food", note: "BROADWAY PIZZA", source: "statement", statement_id: "s1", day: "2026-12-05", created_at: "2026-12-06T10:00:00Z", user_id: "z" };
    const late = { id: "l1", kind: "expense", account_id: "f", amount: 90, category_id: "food", note: "Chai", day: "2026-12-05", created_at: "2026-12-06T18:00:00Z", user_id: "z" };
    expect(names({ entries: [pizza, late] })).toEqual(["Chai", "Broadway Pizza"]);
  });

  it("a hand entry's bank name only shows while it's on a statement (removing the statement brings your name back)", () => {
    const unlinked = { ...groceries, statement_id: null, bank_name: "IMTIAZ SUPER MARKET" };
    expect(names({ entries: [unlinked] })).toEqual(["Groceries"]);
  });
});

describe("every kind of line", () => {
  const rows = {
    entries: [{ id: "e", kind: "expense", account_id: "f", amount: 100, category_id: "g", note: "milk", day: "2026-11-01", created_at: "a", user_id: "z" },
      { id: "x", kind: "expense", account_id: "other", amount: 5, day: "2026-11-09", created_at: "z", user_id: "z" }],
    office: [{ id: "o", account_id: "f", amount: 2350.5, item: "Tea & milk", spent_on: "2026-11-02", created_at: "a", user_id: "z", statement_id: "s", bank_name: "SOME SHOP" }],
    income: [{ id: "i", account_id: "f", amount: 42000, source_label: "Freelance", note: "", received_on: "2026-11-03", created_at: "a", user_id: "z" },
      { id: "j", account_id: "f", amount: 18500, source_label: "Income", note: "NORTHWIND LTD", statement_id: "s", received_on: "2026-11-04", created_at: "a", user_id: "z" }],
    moves: [{ id: "m", kind: "transfer", from_account: "f", to_account: "v", amount: 30000, moved_on: "2026-11-05", created_at: "a", user_id: "z" },
      { id: "n", kind: "cash_out", from_account: "f", to_account: "cash", amount: 5000, moved_on: "2026-11-06", created_at: "a", user_id: "z" },
      { id: "r", kind: "refund", from_account: null, to_account: "f", amount: 300, note: "DARAZ", statement_id: "s", moved_on: "2026-11-07", created_at: "a", user_id: "z" }],
  };
  const l = linesOn(card, rows, opts);
  const by = (k) => l.find((x) => x.key.startsWith(k));

  it("only this card's rows", () => expect(l.some((x) => x.key === "ex")).toBe(false));
  it("an office item keeps your name for it", () => expect(by("oo").name).toBe("Tea & milk"));
  it("income: your source when there's no name; the statement's name otherwise", () => {
    expect(by("ii")).toMatchObject({ name: "Freelance", dir: "in", emoji: "🧑‍💻" });
    expect(by("ij").name).toBe("Northwind Ltd");
  });
  it("moves say where the money went", () => {
    expect(by("mmo")).toMatchObject({ name: "to Vault", dir: "out", emoji: "🔐" });
    expect(by("mno")).toMatchObject({ name: "Cash taken out", dir: "out" });
    expect(by("mri")).toMatchObject({ name: "Refund · Daraz", dir: "in" });
  });
  it("newest first across every kind", () => expect(l.map((x) => x.day)).toEqual([...l.map((x) => x.day)].sort().reverse()));
  it("grouped by day for See all", () => {
    const g = byDay(l);
    expect(g[0].day).toBe("2026-11-07");
    expect(g.reduce((s, d) => s + d.lines.length, 0)).toBe(l.length);
  });
});

describe("a transfer both cards' statements saved (decision 13)", () => {
  // Personal → Vault: Personal's statement saved it on 30 Nov, Vault's (before 6 Dec's fix) saved its own copy on 1 Dec
  const rows = { moves: [
    { id: "p", kind: "transfer", from_account: "f", to_account: "v", amount: 10000, moved_on: "2026-11-30", statement_id: "sf", created_at: "a", user_id: "z" },
    { id: "q", kind: "transfer", from_account: "f", to_account: "v", amount: 10000, moved_on: "2026-12-01", statement_id: "sv", created_at: "b", user_id: "z" },
    { id: "t", kind: "transfer", from_account: "f", to_account: "v", amount: 10000, moved_on: "2026-12-20", created_at: "c", user_id: "z" },
  ] };
  const statementAccount = (s) => ({ sf: "f", sv: "v" })[s] || null;
  it("shows once on each card, with that card's own day", () => {
    expect(linesOn(card, rows, { ...opts, statementAccount }).map((l) => l.key)).toEqual(["mto", "mpo"]);
    expect(linesOn(vault, rows, { ...opts, statementAccount }).map((l) => l.key)).toEqual(["mti", "mqi"]);
  });
  it("keeps the first copy when it can't tell whose statement is whose", () => {
    expect(linesOn(vault, rows, opts).map((l) => l.key)).toEqual(["mti", "mpi"]);
  });
});

describe("tidyName", () => {
  it("makes shouting readable and leaves the rest alone", () => {
    expect(tidyName("IMTIAZ  SUPER MARKET")).toBe("Imtiaz Super Market");
    expect(tidyName("K-ELECTRIC")).toBe("K-Electric");
    expect(tidyName("Daraz.pk")).toBe("Daraz.pk");
    expect(tidyName("")).toBe("");
  });
  it("sorting is stable for equal days and times", () => {
    const a = { day: "2026-01-01", at: "t", key: "a" }, b = { day: "2026-01-01", at: "t", key: "b" };
    expect([a, b].sort(newestFirst)).toEqual([b, a]);
  });
});
