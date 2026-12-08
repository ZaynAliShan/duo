import { describe, it, expect } from "vitest";
import { startOf, balanceOf, flowOf, compareBank, nextCheckOf, checkDue, moveKind, rowsOn, onceEach, statementCards } from "../lib/balance.js";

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
  it("a transfer matched on the sending card's statement still reaches the receiving card", () => {
    const st = { id: "st1", account_id: "b", period_end: "2026-01-31", closing_balance: "900", entered: "read", created_at: "2026-02-01" };
    const r = { ...rows, statements: [st], moves: [{ ...rows.moves[0], statement_id: "st1" }, rows.moves[2]] };
    expect(balanceOf(save, r).amount).toBe(675);          // 500 + 200 − 25: the bank of "s" hasn't said anything yet
    expect(balanceOf(bank, r).amount).toBe(900);          // inside b's own number
    // linked to s's own statement: inside s's number, not added again
    const r2 = { ...r, statements: [{ ...st, account_id: "s", period_end: "2026-01-12" }] };
    expect(balanceOf(save, r2).amount).toBe(875);         // 900 − 25 (the transfer is the bank's)
  });
  it("a transfer both statements saw is counted on neither side again, even in a read statement's last 3 days", () => {
    // b → s on the 29th; b's statement matched the hand-logged move, s's statement saved its own copy ("from b")
    const stB = { id: "sb", account_id: "b", period_end: "2026-01-31", closing_balance: "700", entered: "read", created_at: "2026-02-01" };
    const stS = { id: "ss", account_id: "s", period_end: "2026-01-31", closing_balance: "800", entered: "read", created_at: "2026-02-02" };
    const moves = [
      { id: "m1", kind: "transfer", from_account: "b", to_account: "s", amount: "200", moved_on: "2026-01-29", statement_id: "sb" },
      { id: "m9", kind: "transfer", from_account: "b", to_account: "s", amount: "200", moved_on: "2026-01-29", statement_id: "ss" },
    ];
    const r = { ...rows, statements: [stB, stS], moves, entries: [], office: [], income: [] };
    expect(balanceOf(bank, r).amount).toBe(700);
    expect(balanceOf(save, r).amount).toBe(800);
    // only one statement read: the other card still gets the transfer once its day is after that card's own number
    const onlyB = { ...r, statements: [stB], moves: [moves[0]] };
    expect(balanceOf(save, onlyB).amount).toBe(700); // 500 (from the 10th) + 200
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
  describe("a number typed for today is \"as of now\" (decision 28)", () => {
    // typed at 3 pm (Karachi) on 20 Jan for 20 Jan: rows logged that day before it are inside it, rows logged after count on top
    const T = "2026-01-20T10:00:00.000+00:00";
    const typed = { id: "t", account_id: "b", period_end: "2026-01-20", closing_balance: "5000", entered: "typed", created_at: T, made_on: "2026-01-20" };
    const day = {
      statements: [typed],
      entries: [
        { id: "lunch", account_id: "b", kind: "expense", amount: 300, day: "2026-01-20", created_at: "2026-01-20T07:00:00Z" },   // before: inside
        { id: "dinner", account_id: "b", kind: "expense", amount: 800, day: "2026-01-20", created_at: "2026-01-20T15:00:00Z" },  // after: on top
        { id: "old", account_id: "b", kind: "expense", amount: 50, day: "2026-01-20" },                                            // no time: inside, as before
        { id: "tmrw", account_id: "b", kind: "expense", amount: 10, day: "2026-01-21", created_at: "2026-01-21T05:00:00Z" },      // next day: on top
      ],
      office: [{ id: "o", account_id: "b", amount: 200, spent_on: "2026-01-20", created_at: "2026-01-20T10:00:01Z" }],            // a second after: on top
      income: [{ id: "i", account_id: "b", amount: 1000, received_on: "2026-01-20", created_at: "2026-01-20T09:59:59Z" }],         // a second before: inside
      moves: [
        { id: "mv", kind: "transfer", from_account: "b", to_account: "s", amount: 400, moved_on: "2026-01-20", created_at: "2026-01-20T12:00:00Z" },  // after: off b
        { id: "mv0", kind: "cash_out", from_account: "b", to_account: "c", amount: 70, moved_on: "2026-01-20", created_at: "2026-01-20T08:00:00Z" }, // before: inside
      ],
    };
    it("counts only what was saved after it, that day", () => {
      const b = balanceOf(bank, day);
      expect(b.start.at).toBe(T);
      expect(b.items.map((x) => x.row.id).sort()).toEqual(["dinner", "mv", "o", "tmrw"]);
      expect(b.amount).toBe(5000 - 800 - 200 - 400 - 10);
      // what Duo expects "now" when you type again later that day: the same rows
      expect(balanceOf(bank, day, { asOf: "2026-01-20" }).amount).toBe(5000 - 800 - 200 - 400);
    });
    it("an earlier day (or one typed the next morning for yesterday) keeps the end of that day", () => {
      const late = { ...day, statements: [{ ...typed, made_on: "2026-01-21", created_at: "2026-01-21T04:00:00Z" }] };
      expect(startOf(bank, late.statements).at).toBe(null);
      expect(balanceOf(bank, late).amount).toBe(5000 - 10);
      // without made_on (rows from elsewhere) nothing changes either
      expect(balanceOf(bank, { ...day, statements: [{ ...typed, made_on: undefined }] }).amount).toBe(5000 - 10);
    });
    it("a statement read from a file is not \"as of now\"; a starting balance with no moment known keeps the end of its day", () => {
      const read = { ...typed, entered: "read" };
      expect(startOf(bank, [read]).at).toBe(null);
      expect(startOf({ ...bank, opening_on: "2026-01-20" }, []).at).toBe(null);
    });
    // the audit, 8 Dec: a starting balance is as of the moment it was set (opening_set_at; before its migration, created_at)
    describe("a starting balance given for the day it was set", () => {
      const rows = (entries) => ({ tz: "Asia/Karachi", statements: [], income: [], moves: [], office: [], entries });
      const e = (id, amount, day, created_at) => ({ id, account_id: "v", kind: "expense", amount, day, created_at });
      const vault = { id: "v", opening_balance: 187954.83, opening_on: "2026-12-07", created_at: "2026-12-07T00:09:33Z", opening_set_at: "2026-12-07T00:09:33Z" };
      it("what is logged that day after it comes off (the Vault's Bills, 7 Dec)", () => {
        const b = balanceOf(vault, rows([e("bills", 4000, "2026-12-07", "2026-12-07T13:16:21Z"), e("food", 2298, "2026-12-04", "2026-12-08T10:27:47Z")]));
        expect(b.start.at).toBe("2026-12-07T00:09:33Z");
        expect(b.amount).toBe(183954.83);
      });
      it("an older card put in the wallet today: what is logged after that counts", () => {
        const old = { ...vault, opening_on: "2026-12-08", created_at: "2026-11-01T05:00:00Z", opening_set_at: "2026-12-08T05:00:00Z", opening_balance: 100000 };
        expect(balanceOf(old, rows([e("x", 2000, "2026-12-08", "2026-12-08T13:00:00Z")])).amount).toBe(98000);
      });
      it("what was logged before it is inside the number, not taken off twice", () => {
        const fresh = { ...vault, opening_on: "2026-12-08", created_at: "2026-12-08T03:00:00Z", opening_set_at: "2026-12-08T06:00:00Z", opening_balance: 50000 };
        expect(balanceOf(fresh, rows([e("y", 3000, "2026-12-08", "2026-12-08T04:00:00Z")])).amount).toBe(50000);
      });
      it("set on a later day than its own: the end of that day, as before", () => {
        const late = { ...vault, opening_set_at: "2026-12-08T05:00:00Z" };
        expect(balanceOf(late, rows([e("bills", 4000, "2026-12-07", "2026-12-07T13:16:21Z")])).amount).toBe(187954.83);
      });
      it("before the column exists, the card's creation stands in for it", () => {
        const { opening_set_at, ...noCol } = vault;
        expect(balanceOf(noCol, rows([e("bills", 4000, "2026-12-07", "2026-12-07T13:16:21Z")])).amount).toBe(183954.83);
      });
    });
    it("a transfer from another card's statement, saved after the number, reaches this card too", () => {
      const other = { id: "so", account_id: "s", period_end: "2026-01-25", closing_balance: "1", entered: "read", created_at: "2026-01-26" };
      const r = { ...day, statements: [typed, other], entries: [], office: [], income: [],
        moves: [{ id: "in", kind: "transfer", from_account: "s", to_account: "b", amount: 600, moved_on: "2026-01-20", statement_id: "so", created_at: "2026-01-26T00:00:00Z" }] };
      expect(balanceOf(bank, r).amount).toBe(5600);
    });
    it("the newest of two numbers typed the same day wins, and counts from its own moment", () => {
      const second = { ...typed, id: "t2", closing_balance: "4000", created_at: "2026-01-20T16:00:00.000+00:00" };
      const b = balanceOf(bank, { ...day, statements: [typed, second] });
      expect(b.start.statement.id).toBe("t2");
      expect(b.amount).toBe(4000 - 10); // dinner (15:00), office, the transfer: all before 16:00 → inside
    });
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
  it("asks again after 35 days (decisions 8 and 18, 6 Dec)", () => {
    const s = startOf(bank, []);
    expect(nextCheckOf(s)).toBe("2026-02-14");
    expect(checkDue(s, "2026-01-24")).toBe(false); // 14 days on: not yet
    expect(checkDue(s, "2026-02-09")).toBe(false); // 30 days on: not yet either
    expect(checkDue(s, "2026-02-13")).toBe(false);
    expect(checkDue(s, "2026-02-14")).toBe(true);
    expect(checkDue(null, "2026-02-14")).toBe(false);
    // a monthly statement ending 30 Nov asks on 4 Jan — after December's statement (ending 31 Dec) is out
    expect(nextCheckOf({ on: "2026-11-30" })).toBe("2027-01-04");
    expect(nextCheckOf({ on: "2026-12-31" })).toBe("2027-02-04");
  });
});

describe("the month's flow", () => {
  it("follows the accounts with a balance", () => {
    const f = flowOf("2026-01", [bank, save], rows);
    expect(f).toEqual({ inc: 300, movedIn: 0, refund: 0, came: 300, general: 140, office: 10.25, cashOut: 50, sent: 25, moved: 0, out: 225.25, left: 74.75 });
  });
  it("leaves out other months, cash spending and moves between your own accounts", () => {
    expect(flowOf("2026-02", [bank, save], rows).out).toBe(0);
    // (only `save` keeps a balance: the Rs 200 from `bank` now came in from outside the wallet — decision 24)
    expect(flowOf("2026-01", [save], rows)).toMatchObject({ inc: 0, movedIn: 200, came: 200, out: 25, left: 175 });
    // cash taken out of a card in the wallet never comes back in as "came in" on the cash side
    expect(flowOf("2026-01", [bank, save], rows)).toMatchObject({ movedIn: 0, came: 300 });
  });
  it("counts money moved to one of your own cards Duo keeps no balance for as out (decision 14)", () => {
    // only `bank` keeps a balance here: its Rs 200 to `save` left the wallet
    expect(flowOf("2026-01", [bank], rows)).toMatchObject({ inc: 300, moved: 200, out: 400.25, left: -100.25 });
    // …and on the other side it isn't income, but it did come in (decision 24)
    expect(flowOf("2026-01", [save], rows)).toMatchObject({ inc: 0, moved: 0, movedIn: 200, came: 200 });
  });
  it("counts money in from one of your own cards (or your cash) Duo keeps no balance for as came in (decision 24)", () => {
    const r = { statements: [], entries: [], office: [], income: [{ id: "i", account_id: "b", amount: "1000", received_on: "2026-03-02" }],
      moves: [
        { id: "u1", kind: "transfer", from_account: "x", to_account: "b", amount: "5000", moved_on: "2026-03-03" },  // untracked card → wallet: in
        { id: "u2", kind: "transfer", from_account: "c", to_account: "s", amount: "700", moved_on: "2026-03-04" },   // cash put into a card: in
        { id: "t1", kind: "transfer", from_account: "b", to_account: "s", amount: "9000", moved_on: "2026-03-05" },  // tracked → tracked: neither
        { id: "t2", kind: "transfer", from_account: "s", to_account: "b", amount: "3000", moved_on: "2026-03-06" },  // …either way
        { id: "r1", kind: "refund", from_account: null, to_account: "b", amount: "400", moved_on: "2026-03-07" },     // a refund: came in too (8 Dec), not "from other cards"
        { id: "u3", kind: "transfer", from_account: "x", to_account: "c", amount: "100", moved_on: "2026-03-08" },   // into cash: not the wallet
        { id: "u4", kind: "transfer", from_account: "x", to_account: "b", amount: "5000", moved_on: "2026-04-01" },  // next month
      ] };
    const f = flowOf("2026-03", [bank, save], r);
    expect(f).toMatchObject({ inc: 1000, movedIn: 5700, refund: 400, came: 7100, moved: 0, out: 0, left: 7100 });
  });
  it("counts a transfer from an untracked card that two statements both saved once (decision 24 + 13)", () => {
    const st = [{ id: "stX", account_id: "x" }, { id: "stB", account_id: "b" }];
    const a = { id: "a", kind: "transfer", from_account: "x", to_account: "b", amount: "8000", moved_on: "2026-03-30", statement_id: "stX" };
    const b2 = { id: "b", kind: "transfer", from_account: "x", to_account: "b", amount: "8000", moved_on: "2026-04-01", statement_id: "stB" };
    const r = { statements: st, entries: [], office: [], income: [], moves: [a, b2] };
    expect(flowOf("2026-03", [bank], r)).toMatchObject({ movedIn: 8000, came: 8000 });
    expect(flowOf("2026-04", [bank], r)).toMatchObject({ movedIn: 0, came: 0 }); // the pair is counted once, in its first month
    // two real transfers in (two statements of the same card) stay two
    const c = { ...b2, id: "c", statement_id: "stX2" }, r2 = { ...r, statements: [...st, { id: "stX2", account_id: "x" }], moves: [a, { ...c, moved_on: "2026-03-31" }] };
    expect(flowOf("2026-03", [bank], r2)).toMatchObject({ movedIn: 16000 });
    // …and the same out-side rule: one to an untracked card that two statements saved is moved out once
    const o1 = { ...a, from_account: "b", to_account: "x", statement_id: "stB" }, o2 = { ...b2, from_account: "b", to_account: "x", statement_id: "stX", moved_on: "2026-03-31" };
    expect(flowOf("2026-03", [bank], { ...r, moves: [o1, o2] })).toMatchObject({ moved: 8000, movedIn: 0 });
  });
});

describe("a transfer two statements both saved (decision 13)", () => {
  const a = { id: "ma", kind: "transfer", from_account: "b", to_account: "s", amount: "10000", moved_on: "2026-01-30", statement_id: "stB" };
  const b = { id: "mb", kind: "transfer", from_account: "b", to_account: "s", amount: "10000", moved_on: "2026-02-01", statement_id: "stS" };
  it("is kept once, the shown card's own copy when asked", () => {
    expect(onceEach([a, b]).map((m) => m.id)).toEqual(["ma"]);
    expect(onceEach([b, a], (m) => m.statement_id === "stS").map((m) => m.id)).toEqual(["mb"]);
  });
  it("two real transfers stay two: typed by hand, from one statement, other cards, or days apart", () => {
    expect(onceEach([a, { ...b, statement_id: null }])).toHaveLength(2);
    expect(onceEach([a, { ...b, statement_id: "stB" }])).toHaveLength(2);
    expect(onceEach([a, { ...b, to_account: "x" }])).toHaveLength(2);
    expect(onceEach([a, { ...b, moved_on: "2026-02-03" }])).toHaveLength(2);
    expect(onceEach([a, { ...b, amount: "10002" }])).toHaveLength(2);
  });
  it("two ATM withdrawals (or two payments sent) the same size around a statement's end are two (Reviewer 5)", () => {
    const atm = (id, day, st) => ({ id, kind: "cash_out", from_account: "b", to_account: "c", amount: "10000", moved_on: day, statement_id: st });
    expect(onceEach([atm("x1", "2026-11-29", "nov"), atm("x2", "2026-12-01", "dec")])).toHaveLength(2);
    const sent = (id, day, st) => ({ id, kind: "sent", from_account: "b", to_account: null, amount: "5000", moved_on: day, statement_id: st });
    expect(onceEach([sent("y1", "2026-11-29", "nov"), sent("y2", "2026-12-01", "dec")])).toHaveLength(2);
  });
  it("two transfers from two statements of the SAME card are two (a sweep each month), when the statements are known", () => {
    const st = statementCards([{ id: "nov", account_id: "b" }, { id: "dec", account_id: "b" }, { id: "stS", account_id: "s" }]);
    expect(onceEach([{ ...a, statement_id: "nov" }, { ...b, statement_id: "dec" }], undefined, st)).toHaveLength(2);
    expect(onceEach([{ ...a, statement_id: "nov" }, b], undefined, st)).toHaveLength(1); // B's and S's statements: one transfer
  });
});

describe("a transfer this card's statement noted as \"move:<id>\", whose other statement was taken out (Reviewer 5)", () => {
  // made-up: a hand-logged Personal → Vault move M, matched by Vault's statement; Personal's statement (to 30 Nov,
  // closing 40,000, already without the 10,000) noted it. Vault's statement is then removed: M is unlinked again.
  const P = { id: "P", opening_balance: 50000, opening_on: "2026-11-01" };
  const stP = { id: "sP", account_id: "P", period_end: "2026-11-30", closing_balance: 40000, entered: "read", created_at: "1", ignored: ["move:M"] };
  const M = { id: "M", kind: "transfer", from_account: "P", to_account: "V", amount: 10000, moved_on: "2026-11-29", statement_id: null };
  it("isn't taken off Personal a second time", () => {
    expect(balanceOf(P, { statements: [stP], moves: [M] }).amount).toBe(40000);
  });
});

describe("moves", () => {
  it("knows what kind a move is from where the money goes", () => {
    expect(moveKind(null)).toBe("sent");
    expect(moveKind(cash)).toBe("cash_out");
    expect(moveKind(save)).toBe("transfer");
  });
});
