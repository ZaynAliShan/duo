import { describe, it, expect } from "vitest";
import { startOf, balanceOf, flowOf, compareBank, nextCheckOf, checkDue, moveKind, rowsOn } from "../lib/balance.js";

// made-up accounts and rows (never anyone's real numbers)
const bank = { id: "b", kind: "card", opening_balance: "1000.50", opening_on: "2026-01-10" };
const save = { id: "s", kind: "card", opening_balance: "500", opening_on: "2026-01-10" };
const cash = { id: "c", kind: "cash", opening_balance: null, opening_on: null };
const none = { id: "x", kind: "card", opening_balance: null, opening_on: null };

const rows = {
  statements: [],
  entries: [
    { id: "e1", account_id: "b", kind: "expense", amount: 100, day: "2026-01-10" }, // on the starting day: already in the number
    { id: "e2", account_id: "b", kind: "expense", amount: 40, day: "2026-01-12" },
    { id: "e3", account_id: "c", kind: "expense", amount: 70, day: "2026-01-12" }, // paid in cash: not the bank's
    { id: "e4", account_id: "b", kind: "moment", amount: null, day: "2026-01-13" },
  ],
  office: [{ id: "o1", account_id: "b", amount: "10.25", spent_on: "2026-01-11" }],
  income: [{ id: "i1", account_id: "b", amount: "300", received_on: "2026-01-15", source_label: "Freelance" }],
  moves: [
    { id: "m1", kind: "transfer", from_account: "b", to_account: "s", amount: "200", moved_on: "2026-01-16" },
    { id: "m2", kind: "cash_out", from_account: "b", to_account: "c", amount: "50", moved_on: "2026-01-17" },
    { id: "m3", kind: "sent", from_account: "s", to_account: null, amount: "25", moved_on: "2026-01-18" },
  ],
};

describe("balances", () => {
  it("starts from the starting balance and counts only what came after its day", () => {
    const b = balanceOf(bank, rows);
    // 1000.50 − 40 − 10.25 + 300 − 200 − 50
    expect(b.amount).toBe(1000.25);
    expect(b.since).toBe(-0.25);
    expect(b.items.map((x) => x.row.id)).toEqual(["o1", "e2", "i1", "m1", "m2"]);
    expect(balanceOf(save, rows).amount).toBe(675); // 500 + 200 − 25
  });
  it("has nothing to say without a starting balance or a statement", () => {
    expect(balanceOf(none, rows)).toBeNull();
    expect(balanceOf(cash, rows)).toBeNull();
  });
  it("follows the bank's latest number once there is one", () => {
    const withSt = { ...rows, statements: [
      { id: "st1", account_id: "b", period_end: "2026-01-12", closing_balance: "900", entered: "typed", created_at: "1" },
      { id: "st2", account_id: "b", period_end: "2026-01-15", closing_balance: "1200", entered: "typed", created_at: "2" },
    ] };
    const b = balanceOf(bank, withSt);
    expect(b.start.statement.id).toBe("st2");
    expect(b.amount).toBe(950); // 1200 − 200 − 50
  });
  it("a statement older than the starting balance doesn't replace it", () => {
    const old = { id: "old", account_id: "b", period_end: "2026-01-05", closing_balance: "1", entered: "read", created_at: "1" };
    expect(startOf(bank, [old]).statement).toBeNull();
    expect(balanceOf(bank, { ...rows, statements: [old] }).amount).toBe(1000.25);
  });
  it("a statement read from a file still counts its last three days", () => {
    const st = { id: "st", account_id: "b", period_end: "2026-01-17", closing_balance: "1000", entered: "read", created_at: "1" };
    expect(startOf(bank, [st]).after).toBe("2026-01-14");
    // rows already matched to a statement never count twice
    const r = { ...rows, statements: [st], moves: rows.moves.map((m) => (m.id === "m2" ? { ...m, statement_id: "st" } : m)) };
    expect(balanceOf(bank, r).amount).toBe(1100); // 1000 + 300 − 200
  });
  it("can say what Duo expected on a given day", () => {
    expect(balanceOf(bank, rows, { asOf: "2026-01-12" }).amount).toBe(950.25); // 1000.50 − 10.25 − 40
    expect(rowsOn(bank, rows, { after: "2026-01-10", upTo: "2026-01-11" }).length).toBe(1);
  });
});

describe("the bank's word", () => {
  it("compares to the rupee", () => {
    expect(compareBank(1000, 1000.4).same).toBe(true);
    expect(compareBank(1000, 990)).toEqual({ diff: -10, same: false });
    expect(compareBank(1000, 1012.5).diff).toBe(12.5);
  });
  it("asks again after 14 days", () => {
    const s = startOf(bank, []);
    expect(nextCheckOf(s)).toBe("2026-01-24");
    expect(checkDue(s, "2026-01-23")).toBe(false);
    expect(checkDue(s, "2026-01-24")).toBe(true);
    expect(checkDue(null, "2026-01-24")).toBe(false);
  });
});

describe("the month's flow", () => {
  it("follows the accounts with a balance", () => {
    const f = flowOf("2026-01", [bank, save], rows);
    expect(f).toEqual({ inc: 300, general: 140, office: 10.25, cashOut: 50, sent: 25, out: 225.25, left: 74.75 });
  });
  it("leaves out other months, cash spending and moves between your own accounts", () => {
    expect(flowOf("2026-02", [bank, save], rows).out).toBe(0);
    expect(flowOf("2026-01", [save], rows)).toMatchObject({ inc: 0, out: 25, left: -25 });
  });
});

describe("moves", () => {
  it("knows what kind a move is from where the money goes", () => {
    expect(moveKind(null)).toBe("sent");
    expect(moveKind(cash)).toBe("cash_out");
    expect(moveKind(save)).toBe("transfer");
  });
});
