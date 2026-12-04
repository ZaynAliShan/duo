import { describe, it, expect } from "vitest";
import { alfalah, scb, faysal, detectBank, cleanName } from "../lib/statements/banks.js";
import { rowsOf, cell, isHolder } from "../lib/statements/layout.js";
import { buildReview, payloadOf, warningsFor, patternOf, settle, bankAmount } from "../lib/statements/review.js";

/* Made-up statements in each bank's layout: names, numbers and accounts are invented for the tests. */
const W = 4.6; // a letter's width, roughly
const t = (x, y, s, w) => ({ x, y, s, w: w ?? s.length * W });
/** a word printed in pieces, the way some banks do it ("A" + "TM WDR") */
const split = (x, y, s, at) => [t(x, y, s.slice(0, at)), t(x + at * W, y, s.slice(at))];

function alfalahPages() {
  const head = (n) => [t(45, 727, `Page ${n} of 2`), t(220, 727, "Statement Of Account"), t(358, 727, "From Date:"), t(413, 727, "2026-"), t(436, 727, "01-01"), t(467, 727, "To Date"), t(496, 727, ":"), t(511, 727, "2026-"), t(534, 727, "01-31"),
    t(40, 698, "Date"), t(111, 698, "Description"), t(237, 698, "Cheq/Inst#"), t(352, 698, "Debit"), t(429, 698, "Credit"), t(500, 698, "Balance")];
  const p1 = [...head(1),
    t(111, 680, "Opening Balance"), t(500, 680, "10,000.00"),
    t(40, 660, "02-"), t(52, 660, "01-2026"), t(111, 660, "POS TRAN-Merchant |SUNNY"), t(352, 660, "500"), t(501, 660, "9500"),
    t(111, 650, "BAKERS LAHORE PK | MID 1"),
    t(40, 630, "03-"), t(52, 630, "01-2026"), t(111, 630, "IBFT Charges"), t(352, 630, "2.5"), t(501, 630, "9497.5"),
    t(40, 610, "03-"), t(52, 610, "01-2026"), t(111, 610, "IBFT From ALEX"), t(352, 610, "2500"), t(501, 610, "6997.5"),
    t(111, 600, "STONE - Bank"), t(111, 590, "Alfalah Limited -"), t(111, 580, "00001234567890 To"), t(111, 570, "ALEX STONE - Other"), t(111, 560, "Bank - 99887766"),
  ];
  const p2 = [...head(2),
    t(40, 680, "04-"), t(52, 680, "01-2026"), t(111, 680, "POS TRAN-Merchant |SUNNY"), t(352, 680, "300"), t(501, 680, "6697.5"),
    t(111, 670, "BAKERS LAHORE PK"),
    t(40, 650, "05-"), t(52, 650, "01-2026"), t(111, 650, "Funds Transfer"), t(236, 650, "RAAST"), t(352, 650, "1000"), t(501, 650, "5697.5"),
    t(40, 630, "06-"), t(52, 630, "01-2026"), t(111, 630, "Commercial Remittance"), t(429, 630, "20000"), t(501, 630, "25697.5"),
    t(111, 610, "Closing Balance"), t(500, 610, "25,697.50"),
  ];
  return [p1, p2];
}

function scbPages() {
  const p = [t(54, 743, "Deposits Statement"), t(324, 712, "From"), t(345, 712, "Date:"), t(402, 712, "01/0"), t(415, 712, "1/2026"),
    t(324, 701, "To"), t(336, 701, "Date:"), t(402, 701, "31/0"), t(415, 701, "1/2026"), t(61, 678, "SAM"), t(78, 678, "RIVERS"),
    t(58, 574, "Date"), t(107, 574, "Description"), t(352, 574, "Withdrawal"), t(428, 574, "Deposit"), t(511, 574, "Balance"),
    t(58, 562, "01Jan26"), t(107, 562, "BALANCE B/F"), t(506, 562, "5,000.00"),
    ...split(107, 552, "ATM WDR AT 123", 1), t(58, 548, "05Jan26"), t(363, 548, "1,000.00"), t(506, 548, "4,000.00"),
    ...split(107, 542, "ATM CHARGES", 1), t(58, 537, "05Jan26"), t(376, 537, "35.00"), t(506, 537, "3,965.00"),
    t(107, 520, "DC TXN PKR 650.00 ON 07/JAN"), t(58, 516, "09Jan26"), t(367, 516, "650.00"), t(506, 516, "3,315.00"), t(107, 512, "GREEN LEAF CAFE LAHORE PK"),
    t(107, 495, "IBFT 10/01/2026 627100"), t(58, 491, "10Jan26"), t(426, 491, "2,000.00"), t(506, 491, "5,315.00"),
    t(54, 300, "This is an electronic statement"),
  ];
  return [p];
}

function faysalPages() {
  const p = [t(242, 735, "Account Statement"), t(38, 714, "Statement Issuance Date:"), t(133, 714, "Feb 01, 2026"), t(384, 714, "Duration From:"), t(441, 714, "Jan 01, 2026"), t(496, 714, "To:"), t(510, 714, "Jan 31, 2026"),
    t(43, 689, "Title:"), t(107, 689, "SAM RIVERS"),
    t(61, 527, "Date"), t(189, 527, "Description"), t(335, 527, "Withdrawals"), t(423, 527, "Deposits"), t(505, 527, "Balance"),
    t(47, 504, "Jan 01, 2026"), t(107, 504, "Opening Balance"), t(530, 504, "100.00"),
    t(107, 482, "FUNDS RECEIVED FROM PAT LEE FAYSAL BANK A/C#"), t(47, 477, "Jan 02, 2026"), t(376, 477, "0.00"), t(439, 477, "5,000.00"), t(520, 477, "5,100.00"), t(107, 472, "*2390 VIA FAYSAL DIGITAL REF# 1"),
    t(107, 450, "DEBIT CARD PURCHASE AT GREEN LEAF CAFE, LAHORE,"), t(47, 445, "Jan 03, 2026"), t(362, 445, "1,200.00"), t(457, 445, "0.00"), t(520, 445, "3,900.00"), t(107, 440, "PAK REF # 2"),
    t(47, 420, "Jan 03, 2026"), t(107, 420, "ATM TRANSACTION FEE REF # 3"), t(368, 420, "20.00"), t(457, 420, "0.00"), t(520, 420, "3,880.00"),
    t(107, 398, "RAAST FUND TRANSFERRED TO SAM RIVERS"), t(47, 393, "Jan 04, 2026"), t(358, 393, "800.00"), t(457, 393, "0.00"), t(520, 393, "3,080.00"), t(107, 388, "A/C# *4763 REF# 4"),
    t(47, 360, "Jan 05, 2026"), t(107, 360, "ATM CASH WITHDRAWAL"), t(362, 360, "1,000.00"), t(457, 360, "0.00"), t(520, 360, "2,080.00"),
    t(148, 50, "For further details, please visit your branch or call faysalbank"),
  ];
  return [p];
}

describe("reading positioned text", () => {
  it("stitches pieces that touch and spaces real gaps", () => {
    const [r] = rowsOf([...split(10, 100, "ATM WDR", 1), t(80, 100.5, "X")]);
    expect(cell(r, 0, 70)).toBe("ATM WDR");
    expect(cell(r, 0, 999)).toBe("ATM WDR X");
  });
  it("tidies a shop or person's name", () => {
    expect(cleanName("AL SHAMIA CNG AND FILL LAHORE PK")).toBe("Al Shamia Cng And Fill");
    expect(cleanName("PAT LEE FAYSAL BANK A/C#")).toBe("Pat Lee");
    expect(cleanName("MUHAMMAD UMER- Allied Bank Limited")).toBe("Muhammad Umer");
    expect(cleanName("Upwork -966032306REF Dublin IE")).toBe("Upwork");
    expect(cleanName("BAFL")).toBeNull();
    expect(isHolder("Sam Rivers", "SAM RIVERS")).toBe(true);
    expect(isHolder("Sam Rivers Khan", "Sam Rivers")).toBe(true);
    expect(isHolder("Sam", "Sam Rivers")).toBe(false);
  });
  it("knows which bank wrote it", () => {
    expect(detectBank(alfalahPages())?.id).toBe("alfalah");
    expect(detectBank(scbPages())?.id).toBe("scb");
    expect(detectBank(faysalPages())?.id).toBe("faysal");
    expect(detectBank([[t(10, 10, "Some other bank")]])).toBeNull();
  });
});

describe("Bank Alfalah", () => {
  const r = alfalah.read(alfalahPages());
  it("reads every line across pages and checks the sums", () => {
    expect(r.periodStart).toBe("2026-01-01"); expect(r.periodEnd).toBe("2026-01-31");
    expect(r.opening).toBe(10000); expect(r.closing).toBe(25697.5);
    expect(r.lines).toHaveLength(6);
    expect(r.check).toMatchObject({ addsUp: true, badLines: 0 });
  });
  it("names the shop, the payee and the holder; a charge rides with the payment after it", () => {
    expect(r.lines[0]).toMatchObject({ kind: "card", payee: "Sunny Bakers", amount: 500, dir: "out", date: "2026-01-02" });
    expect(r.lines[1]).toMatchObject({ kind: "charge", chargeOf: 2 });
    expect(r.lines[2]).toMatchObject({ kind: "transfer", payee: "Alex Stone" });
    expect(r.holder).toBe("Alex Stone");
    expect(r.accountTail).toBe("7890");
    expect(r.lines[4]).toMatchObject({ kind: "transfer", payee: null });
    expect(r.lines[5]).toMatchObject({ dir: "in", amount: 20000 });
  });
});

describe("Standard Chartered", () => {
  const r = scb.read(scbPages());
  it("finds descriptions around their amounts and takes the closing from the last line", () => {
    expect(r.periodStart).toBe("2026-01-01"); expect(r.periodEnd).toBe("2026-01-31");
    expect(r.opening).toBe(5000); expect(r.closing).toBe(5315);
    expect(r.check).toMatchObject({ addsUp: true, badLines: 0, lines: 4 });
    expect(r.holder).toBe("Sam Rivers");
  });
  it("cash, its charge, and a card payment dated when it was made", () => {
    expect(r.lines[0]).toMatchObject({ kind: "atm", amount: 1000 });
    expect(r.lines[1]).toMatchObject({ kind: "charge", chargeOf: 0 });
    expect(r.lines[2]).toMatchObject({ kind: "card", payee: "Green Leaf Cafe", date: "2026-01-09", txnDate: "2026-01-07" });
    expect(r.lines[3]).toMatchObject({ dir: "in", amount: 2000, kind: "transfer" });
  });
});

describe("Faysal Bank", () => {
  const r = faysal.read(faysalPages());
  it("reads the period, the holder and every line", () => {
    expect(r.periodStart).toBe("2026-01-01"); expect(r.periodEnd).toBe("2026-01-31");
    expect(r.holder).toBe("Sam Rivers");
    expect(r.opening).toBe(100); expect(r.closing).toBe(2080);
    expect(r.check).toMatchObject({ addsUp: true, badLines: 0, lines: 5 });
  });
  it("names people and shops; a fee rides with the payment before it", () => {
    expect(r.lines[0]).toMatchObject({ dir: "in", payee: "Pat Lee" });
    expect(r.lines[1]).toMatchObject({ kind: "card", payee: "Green Leaf Cafe" });
    expect(r.lines[2]).toMatchObject({ kind: "charge", chargeOf: 1 });
    expect(r.lines[3]).toMatchObject({ kind: "transfer", payee: "Sam Rivers" });
    expect(r.lines[4]).toMatchObject({ kind: "atm" });
  });
});

describe("the review", () => {
  const st = faysal.read(faysalPages());
  const acct = { id: "A", name: "Made-up Card", kind: "card", tracked: true };
  const vault = { id: "V", name: "Savings", kind: "card", tracked: true }, cash = { id: "C", name: "Cash", kind: "cash" };
  const myAccounts = [acct, vault, cash];
  const rows = {
    entries: [{ id: "e1", kind: "expense", account_id: null, amount: 1220, day: "2026-01-04" }, // the cafe + its fee, logged as one, a day late, no card
      { id: "e9", kind: "expense", account_id: "A", amount: 77, day: "2026-01-10" }],             // logged on this card, not on the statement
    office: [], income: [], moves: [],
  };
  const rv = buildReview(st, { acct, rows, myAccounts });
  it("matches what you logged (with its fee, a day off, onto this card)", () => {
    expect(rv.matched).toHaveLength(1);
    expect(rv.matched[0]).toMatchObject({ table: "entries", id: "e1", moves: true });
    // the bank's name for it travels with the payload, for set_bank_names() after the statement is saved
    const p = payloadOf(st, rv, {}, { acct, bank: "faysal", noonOf: (d) => d + "T07:00:00Z", otherCat: "other", accounts: myAccounts });
    expect(p.names).toEqual([{ table: "entries", id: "e1", name: "Green Leaf Cafe" }]);
  });
  it("starts each new line as what it most likely is", () => {
    const byName = Object.fromEntries(rv.items.map((x) => [x.name, x.start.t]));
    expect(byName["Pat Lee"]).toBe("income");
    expect(byName["Sam Rivers"]).toBe("mine");             // to your own name
    expect(byName["Cash from an ATM"]).toBe("mine");
    expect(rv.items.find((x) => x.name === "Cash from an ATM").start.to).toBe("C");
    expect(rv.onlyInDuo.map((o) => o.row.id)).toEqual(["e9"]);
  });
  it("groups lines with the same name, and remembers answers", () => {
    const two = { ...st, lines: [...st.lines, { ...st.lines[1], date: "2026-01-20", txnDate: "2026-01-20" }] };
    const g = buildReview(two, { acct, rows: { entries: [], office: [], income: [], moves: [] }, myAccounts, rules: [{ pattern: patternOf("Green Leaf Cafe"), answer: "general", category_id: "food" }] });
    const cafe = g.items.find((x) => x.name === "Green Leaf Cafe");
    expect(cafe.lines).toHaveLength(2);
    expect(cafe.start).toMatchObject({ t: "general", cat: "food", remembered: true });
    expect(cafe.amount).toBe(2420); // both payments, one with its fee
  });
  it("builds what gets saved", () => {
    const cafe = { ...st, lines: st.lines };
    const r2 = buildReview(cafe, { acct, rows: { entries: [], office: [], income: [], moves: [] }, myAccounts, officeOn: true });
    const answers = { [r2.items.find((x) => x.name === "Green Leaf Cafe").key]: { t: "general", cat: "food" } };
    const p = payloadOf(st, r2, answers, { acct, bank: "faysal", noonOf: (d) => d + "T07:00:00Z", otherCat: "other", accounts: myAccounts });
    expect(p).toMatchObject({ account_id: "A", format: "faysal", period_start: "2026-01-01", period_end: "2026-01-31", closing: 2080 });
    expect(p.entries).toEqual([{ amount: 1220, category_id: "food", note: "Green Leaf Cafe", happened_at: "2026-01-03T07:00:00Z" }]);
    expect(p.income).toEqual([expect.objectContaining({ amount: 5000, received_on: "2026-01-02" })]);
    expect(p.moves.map((m) => m.kind).sort()).toEqual(["cash_out", "transfer"]);
    expect(p.rules).toEqual([{ pattern: "greenleafcafe", answer: "general", category_id: "food", to_account: null }]);
  });
  // "same one?" — the statement has the cafe on 3 Jan (Rs 1,200 + a Rs 20 fee), a Rs 800 transfer on 4 Jan, an ATM Rs 1,000 on 5 Jan
  describe("near misses are asked about, never guessed", () => {
    const none = { office: [], income: [], moves: [] }, ctx = { acct, bank: "faysal", noonOf: (d) => d + "T07:00:00Z", otherCat: "other", accounts: myAccounts };
    const mine = { ...none, entries: [{ id: "n1", kind: "expense", account_id: null, amount: 1150, day: "2026-01-08", category_id: "food" }] }; // Rs 70 less, 5 days late
    const r = buildReview(st, { acct, rows: mine, myAccounts });
    const cafe = r.items.find((x) => x.name === "Green Leaf Cafe");
    it("doesn't match it and doesn't add it: it becomes a question", () => {
      expect(r.matched).toHaveLength(0);
      expect(cafe.near).toMatchObject({ table: "entries", id: "n1", amount: 1150 });
      expect(cafe.start.t).toBe("general"); // what it becomes if it's a different payment
      expect(settle(r, {})).toMatchObject({ open: [cafe], same: [] });
      expect(settle(r, {}).items).not.toContain(cafe);
    });
    it("yes: your entry is linked and takes the bank's amount; nothing is added", () => {
      const p = payloadOf(st, r, { [cafe.key]: { t: "same" } }, ctx);
      expect(bankAmount(cafe)).toBe(1220);
      expect(p.matched).toEqual([{ table: "entries", id: "n1", amount: 1220 }]);
      expect(p.entries).toEqual([]);
      expect(p.names).toEqual([{ table: "entries", id: "n1", name: "Green Leaf Cafe" }]); // the Wallet shows the bank's name for it
      expect(settle(r, { [cafe.key]: { t: "same" } }).same).toEqual([cafe]);
    });
    it("no: it's an ordinary new line again", () => {
      const ans = { [cafe.key]: { t: "general", cat: null, to: null } };
      expect(settle(r, ans).items).toContain(cafe);
      const p = payloadOf(st, r, ans, ctx);
      expect(p.matched).toEqual([]);
      expect(p.entries).toEqual([expect.objectContaining({ amount: 1220, note: "Green Leaf Cafe" })]);
      expect(p.rules).toEqual([]); // one answer about one line isn't a rule for the shop
    });
    it("leaves alone what's too far off: more than 10%, or more than a week", () => {
      const far = (e) => buildReview(st, { acct, rows: { ...none, entries: [{ id: "f", kind: "expense", account_id: null, ...e }] }, myAccounts }).items.some((x) => x.name === "Green Leaf Cafe" && x.near);
      expect(far({ amount: 1050, day: "2026-01-03" })).toBe(false);  // 14% less than the cafe
      expect(far({ amount: 1220, day: "2026-01-12" })).toBe(false);  // 9 days late
      expect(far({ amount: 1220, day: "2026-01-09" })).toBe(true);   // right amount, 6 days late: ask
      expect(far({ amount: 1300, day: "2026-01-03", account_id: "V" })).toBe(false); // paid with another card: not this payment
    });
    it("asks about your partner's entry with no card, even when it's exact, and never touches it", () => {
      const rp = buildReview(st, { acct, rows: { ...none, entries: [], theirs: [{ id: "h1", amount: 1220, day: "2026-01-03", category_id: "food" }] }, myAccounts });
      const c = rp.items.find((x) => x.name === "Green Leaf Cafe");
      expect(rp.matched).toHaveLength(0);
      expect(c.near).toMatchObject({ id: "h1", theirs: true });
      const p = payloadOf(st, rp, { [c.key]: { t: "same" } }, ctx);
      expect(p.matched).toEqual([]);
      expect(p.entries).toEqual([]);
      expect(p.ignored).toHaveLength(1); // the line is left out; her entry stays hers
    });
    it("prefers yours to your partner's, and uses each logged row once", () => {
      const both = buildReview(st, { acct, rows: { ...none, entries: [{ id: "n1", kind: "expense", account_id: null, amount: 1200, day: "2026-01-07" }], theirs: [{ id: "h1", amount: 1200, day: "2026-01-07" }, { id: "h2", amount: 990, day: "2026-01-05" }] }, myAccounts });
      expect(both.items.find((x) => x.name === "Green Leaf Cafe").near.id).toBe("n1");
      expect(both.items.find((x) => x.name === "Cash from an ATM").near.id).toBe("h2"); // Rs 10 off, same day
      expect(both.items.filter((x) => x.near)).toHaveLength(2);
    });
    it("an exact match still needs no question, and a stale \"same\" answer falls back to the line's start", () => {
      expect(rv.items.some((x) => x.near)).toBe(false);
      const atm = rv.items.find((x) => x.name === "Cash from an ATM");
      expect(payloadOf(st, rv, { [atm.key]: { t: "same" } }, ctx).moves.some((m) => m.kind === "cash_out")).toBe(true);
    });
    it("takes a claimed row out of \"you logged that the bank doesn't show\"", () => {
      const on = buildReview(st, { acct, rows: { ...none, entries: [{ id: "n2", kind: "expense", account_id: "A", amount: 1180, day: "2026-01-06" }] }, myAccounts });
      const c = on.items.find((x) => x.near);
      expect(settle(on, {}).onlyInDuo.map((o) => o.row.id)).toEqual(["n2"]);
      expect(settle(on, { [c.key]: { t: "same" } }).onlyInDuo).toEqual([]);
    });
  });
  it("warns about the wrong card or a statement already added", () => {
    expect(warningsFor(st, { acct: { ...acct, statement_format: "scb" }, bankId: "faysal", bankName: "Faysal Bank", existing: [] }).map((w) => w.kind)).toEqual(["bank"]);
    expect(warningsFor(st, { acct, bankId: "faysal", bankName: "Faysal Bank", existing: [{ account_id: "A", entered: "read", period_start: "2026-01-01", period_end: "2026-01-31" }] }).map((w) => w.kind)).toEqual(["dupe"]);
  });
});
