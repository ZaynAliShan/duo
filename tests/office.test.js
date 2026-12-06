import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";
import { unzip, readXlsx, readCsv, colIndex, xmlText } from "../lib/sheet.js";
import { parseOfficeAmount, officeNum, pressOfficeKey, typedOffice, isMisc, officeDays, usualItems, itemIndex, suggestItems, sheetDate, dateOrderOf, findColumns, mapSheet, alreadyIn, officeCsv, itemKey, itemsFor, regularsFor } from "../lib/office.js";

/* ---- a tiny zip writer, so the tests build their own made-up .xlsx (never a real one) ---- */
function crc32(buf) { let c, crc = ~0; for (const b of buf) { c = (crc ^ b) & 0xff; for (let k = 0; k < 8; k++) c = c & 1 ? (c >>> 1) ^ 0xedb88320 : c >>> 1; crc = (crc >>> 8) ^ c; } return ~crc >>> 0; }
function zip(files, deflate = true) {
  const parts = [], dir = []; let off = 0;
  for (const [name, text] of Object.entries(files)) {
    const raw = Buffer.from(text, "utf8"), data = deflate ? deflateRawSync(raw) : raw, nm = Buffer.from(name), crc = crc32(raw);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(deflate ? 8 : 0, 8); h.writeUInt32LE(crc, 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 6); c.writeUInt16LE(deflate ? 8 : 0, 10); c.writeUInt32LE(crc, 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    parts.push(h, nm, data); dir.push(c, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(dir), e = Buffer.alloc(22); e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(dir.length / 2, 8); e.writeUInt16LE(dir.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return new Uint8Array(Buffer.concat([...parts, cd, e]));
}
const S = (strings) => `<?xml version="1.0"?><sst>${strings.map((s) => `<si><t xml:space="preserve">${s}</t></si>`).join("")}</sst>`;
// A made-up office sheet in the same shape Google Sheets exports: a label column, the item, PKR, USD, a day number; a total row at the end
const STR = ["Kind", "Breakdown", "Total (PKR)", "Total USD", "Date", "Office", "Desk lamp", "Misc.", "Paper &amp; pens", "Grand total"];
const ROWS = [
  [["s", 0], ["s", 1], ["s", 2], ["s", 3], ["s", 4]],
  [["s", 5], ["s", 6], ["n", "1250"], ["n", "4.49"], ["n", "46340"]],
  [["s", 5], ["s", 7], ["n", "1.25"], ["n", "0.0045"], ["n", "46340"]],
  [["s", 5], ["s", 8], ["n", "880.5"], ["n", "3.16"], null],
  [["s", 5], ["inline", "Door lock"], ["n", "3550"], ["n", "12.7"], ["n", "46375"]],
  [["s", 9], null, ["n", "4800"], ["n", "17"], null],
];
const cell = (c, i, r) => { if (!c) return ""; const ref = "ABCDE"[i] + r; if (c[0] === "s") return `<c r="${ref}" t="s"><v>${c[1]}</v></c>`; if (c[0] === "inline") return `<c r="${ref}" t="inlineStr"><is><t>${c[1]}</t></is></c>`; return `<c r="${ref}"><f>X</f><v>${c[1]}</v></c>`; };
const SHEET = `<?xml version="1.0"?><worksheet><sheetData>${ROWS.map((row, i) => `<row r="${i + 1}">${row.map((c, j) => cell(c, j, i + 1)).join("")}</row>`).join("")}</sheetData></worksheet>`;
const XLSX = {
  "xl/workbook.xml": `<workbook><sheets><sheet name="Expense" sheetId="1" r:id="rId9"/></sheets></workbook>`,
  "xl/_rels/workbook.xml.rels": `<Relationships><Relationship Id="rId9" Type="x" Target="worksheets/sheet7.xml"/></Relationships>`,
  "xl/sharedStrings.xml": S(STR),
  "xl/worksheets/sheet7.xml": SHEET,
};
const TODAY = "2026-12-04";

describe("reading the file", () => {
  it("unzips stored and deflated entries", async () => {
    for (const d of [true, false]) {
      const z = await unzip(zip({ "a.txt": "hello", "b/c.xml": "<x/>" }, d));
      expect(new TextDecoder().decode(z["a.txt"])).toBe("hello");
      expect(Object.keys(z)).toEqual(["a.txt", "b/c.xml"]);
    }
    await expect(unzip(new Uint8Array([1, 2, 3, 4, 5]))).rejects.toThrow(/zip/);
  });
  it("reads the workbook's first sheet through its relationship, with shared, inline and number cells", async () => {
    const rows = await readXlsx(zip(XLSX));
    expect(rows[0]).toEqual(["Kind", "Breakdown", "Total (PKR)", "Total USD", "Date"]);
    expect(rows[1]).toEqual(["Office", "Desk lamp", 1250, 4.49, 46340]);
    expect(rows[3][1]).toBe("Paper & pens");      // entities decoded
    expect(rows[3][4]).toBeUndefined();            // a missing date stays missing
    expect(rows[4][1]).toBe("Door lock");          // inline string
    expect(rows[5][1]).toBe("");                   // a gap inside a row is filled
  });
  it("reads CSV with quotes, commas inside quotes and CRLF", () => {
    expect(readCsv('Date,Item,Amount\r\n11/14/2026,"Chairs, two",42500\r\n11/15/2026,"Say ""hi""",10\n')).toEqual([
      ["Date", "Item", "Amount"], ["11/14/2026", "Chairs, two", "42500"], ["11/15/2026", 'Say "hi"', "10"]]);
    expect(readCsv("a;b\n1;2")).toEqual([["a", "b"], ["1", "2"]]);
  });
  it("small helpers", () => {
    expect(colIndex("A1")).toBe(0); expect(colIndex("Z9")).toBe(25); expect(colIndex("AB3")).toBe(27);
    expect(xmlText("a &amp; b &#39; &#x41;")).toBe("a & b ' A");
  });
});

describe("mapping a sheet", () => {
  it("finds item, amount (not the USD column) and date by their headers", async () => {
    const rows = await readXlsx(zip(XLSX));
    const m = mapSheet(rows, TODAY);
    expect(m.columns).toEqual({ item: "Breakdown", amount: "Total (PKR)", date: "Date" });
    expect(m.leftOut).toEqual(["Kind", "Total USD"]);
    expect(m.items.map((x) => [x.item, x.amount, x.spent_on])).toEqual([
      ["Desk lamp", 1250, "2026-11-14"], ["Misc.", 1.25, "2026-11-14"], ["Paper & pens", 880.5, null], ["Door lock", 3550, "2026-12-19"]]);
    expect(m.items[3].future).toBe(true);                       // a day still to come is flagged, never guessed
    expect(m.total).toEqual({ amount: 4800, says: "Grand total" }); // the total row is read as the sheet's own total
  });
  it("works from a CSV export too, and says when it can't find amounts", () => {
    const m = mapSheet(readCsv("Date,What,Amount (Rs)\n11/14/2026,Tea,\"1,250.50\"\n,,\n14/11/2026,Milk,80\n"), TODAY);
    expect(m.items.map((x) => [x.item, x.amount, x.spent_on])).toEqual([["Tea", 1250.5, "2026-11-14"], ["Milk", 80, "2026-11-14"]]);
    expect(mapSheet(readCsv("Name,Colour\nA,red\n"), TODAY).error).toBe("no-amount");
    expect(mapSheet([[], [""]], TODAY).error).toBe("empty");
  });
  it("prefers a rupee column, and never takes a name column as the amount", () => {
    const h = ["Expense Name", "Breakdown", "Cost USD", "Total Expense (PKR)", "Date"];
    expect(findColumns(h, [["Office", "x", 1, 100, 46340]])).toEqual({ dateCol: 4, amountCol: 3, itemCol: 1 });
  });
  it("reads day numbers and written dates", () => {
    expect(sheetDate(46340)).toBe("2026-11-14");
    expect(sheetDate(46375.75)).toBe("2026-12-19");
    expect(sheetDate("2026-11-14")).toBe("2026-11-14");
    expect(sheetDate("11/14/2026")).toBe("2026-11-14");
    expect(sheetDate("14/11/2026")).toBe("2026-11-14");
    expect(sheetDate("2/30/2026")).toBeNull();
    expect(sheetDate(1250)).toBeNull();
    expect(sheetDate("")).toBeNull();
  });
  it("a CSV's written dates: the column decides which way they go, and asks when it can't", () => {
    expect(dateOrderOf(["4/12/2026", "19/11/2026"])).toBe("dmy");      // 19 can only be a day
    expect(dateOrderOf(["4/12/2026", "11/19/2026"])).toBe("mdy");      // 19 can only be a day, second
    expect(dateOrderOf(["4/12/2026", "3/11/2026"])).toBe("ask");       // could be either: ask
    expect(dateOrderOf(["1/1/2026", "12/12/2026"])).toBe("mdy");       // same both ways: nothing to ask
    expect(dateOrderOf([46340, "2026-11-14", ""])).toBeNull();         // day numbers and ISO dates are never ambiguous
    expect(dateOrderOf(["19/11/2026", "11/19/2026"])).toBe("mixed");
    // a day-first sheet (Pakistan, UK…) is read day-first for every row, not only the ones above 12
    const dmy = mapSheet(readCsv("Date,Item,Amount\n4/12/2026,Rent,100\n19/11/2026,Tea,5\n"), TODAY);
    expect(dmy.dateOrder).toBe("dmy"); expect(dmy.items.map((x) => x.spent_on)).toEqual(["2026-12-04", "2026-11-19"]);
    // ambiguous: flagged with an example, and read the way the person says
    const amb = readCsv("Date,Item,Amount\n4/12/2026,Rent,100\n3/11/2026,Tea,5\n");
    const m = mapSheet(amb, TODAY);
    expect(m.dateOrder).toBe("ask"); expect(m.dateExample).toBe("4/12/2026");
    expect(mapSheet(amb, TODAY, { order: "dmy" }).items.map((x) => x.spent_on)).toEqual(["2026-12-04", "2026-11-03"]);
    expect(mapSheet(amb, TODAY, { order: "mdy" }).items.map((x) => x.spent_on)).toEqual(["2026-04-12", "2026-03-11"]);
    expect(sheetDate("4/12/2026", "dmy")).toBe("2026-12-04"); expect(sheetDate("4/12/2026", "mdy")).toBe("2026-04-12");
  });
  it("spots rows already in Duo, one to one, within Rs 1", () => {
    const items = [{ spent_on: "2026-11-14", amount: 1250 }, { spent_on: "2026-11-14", amount: 1250 }, { spent_on: "2026-11-14", amount: 679.46 }, { spent_on: null, amount: 5 }];
    const got = alreadyIn(items, [{ spent_on: "2026-11-14", amount: "1250.00" }, { spent_on: "2026-11-14", amount: 680 }, { spent_on: "2026-11-15", amount: 5 }]);
    expect([...got].sort()).toEqual([0, 2]); // the second 1,250 has nothing left to match
  });
});

describe("office money and days", () => {
  it("amounts keep paisa", () => {
    expect(parseOfficeAmount("3,411.19")).toBe(3411.19);
    expect(parseOfficeAmount("Rs 2,700")).toBe(2700);
    expect(parseOfficeAmount(2700.418)).toBe(2700.42);
    expect(parseOfficeAmount("12.345")).toBeNull();
    expect(parseOfficeAmount("0")).toBeNull();
    expect(parseOfficeAmount("abc")).toBeNull();
    expect(officeNum(3411.19)).toBe("3,411.19"); expect(officeNum(3000)).toBe("3,000"); expect(officeNum(1.5)).toBe("1.50");
  });
  it("number keys allow one point and two decimals", () => {
    let a = ""; for (const k of ["3", "4", "1", "1", ".", "1", "9", "9", "."]) a = pressOfficeKey(a, k);
    expect(a).toBe("3411.19");
    expect(pressOfficeKey("", ".")).toBe("0.");
    expect(pressOfficeKey("0", "5")).toBe("5");
    expect(pressOfficeKey("12", "⌫")).toBe("1");
    expect(typedOffice("3411.1")).toBe("3,411.1"); expect(typedOffice("")).toBe("0");
  });
  it("groups a day: biggest first, Misc. rows last", () => {
    const rows = [{ item: "Misc.", amount: 4, spent_on: "2026-11-14" }, { item: "Rent", amount: 900, spent_on: "2026-11-14" }, { item: "Tea", amount: "50", spent_on: "2026-11-14" },
      { item: "misc ", amount: 2, spent_on: "2026-11-14" }, { item: "Lamp", amount: 10, spent_on: "2026-11-15" }];
    const d = officeDays(rows);
    expect(d.map((x) => [x.d, x.amt])).toEqual([["2026-11-15", 10], ["2026-11-14", 956]]);
    expect(d[1].rows.map((x) => x.item)).toEqual(["Rent", "Tea", "Misc.", "misc "]);
    expect(d[1].misc).toHaveLength(2); expect(d[1].top).toEqual(["Rent", "Tea"]);
    expect(isMisc("Misc.")).toBe(true); expect(isMisc("Miscellaneous")).toBe(false);
  });
  it("usual items: most logged first, then the latest", () => {
    const rows = [{ item: "Tea", spent_on: "2026-11-01" }, { item: "Tea ", spent_on: "2026-11-02" }, { item: "Lamp", spent_on: "2026-11-20" }, { item: "Rent", spent_on: "2026-11-03" }];
    expect(usualItems(rows, 3)).toEqual(["Tea", "Lamp", "Rent"]);
  });
  it("type to find: recent first, then matches, then what you typed as new", () => {
    const rows = [
      { item: "Misc.", spent_on: "2026-11-14" }, { item: "PTCL Flash Fiber", spent_on: "2026-12-04" }, { item: "misc.", spent_on: "2026-11-16" },
      { item: "Panda KFC Guests", spent_on: "2026-11-16" }, { item: "Payoneer Account Annual Fee", spent_on: "2026-11-19" }, { item: "Misc.", spent_on: "2026-11-19" },
      { item: "Claude Max Subscription", spent_on: "2026-12-04", created_at: "2026-12-04T10:00" }, { item: "Panda Copy and Pencils", spent_on: "2026-11-18" },
    ];
    const ix = itemIndex(rows);
    expect(ix[0].t).toBe("Claude Max Subscription");                 // newest first (same day: the later entry)
    expect(ix.find((x) => x.t === "Misc.")).toEqual({ t: "Misc.", n: 3, d: "2026-11-19" }); // one item, whatever the capitals
    const empty = suggestItems(ix, "  ");
    expect(empty.recent).toBe(true); expect(empty.list.map((x) => x.t)).toEqual(["Claude Max Subscription", "PTCL Flash Fiber", "Misc."]);
    const pa = suggestItems(ix, "pa");
    expect(pa.list.map((x) => x.t)).toEqual(["Payoneer Account Annual Fee", "Panda Copy and Pencils", "Panda KFC Guests"]); // starts-with, 3 + the new line
    expect(pa.add).toBe("pa");
    const pt = suggestItems(ix, "pt");
    expect(pt.list.map((x) => x.t)).toEqual(["PTCL Flash Fiber", "Claude Max Subscription"]); // starts-with first, then "subscri-pt-ion"
    const exact = suggestItems(ix, "misc.");
    expect(exact.add).toBeNull(); expect(exact.list[0].t).toBe("Misc.");   // typing an item you have: no "new" line
    expect(suggestItems([], "Printer paper")).toEqual({ recent: false, list: [], add: "Printer paper" });
  });
  it("exports a CSV a spreadsheet can read back", () => {
    const csv = officeCsv([{ spent_on: "2026-11-15", item: "Chairs, two", amount: "42500.00", account_id: "a" }, { spent_on: "2026-11-14", item: "Misc.", amount: 1.5, note: 'say "hi"' }], (id) => (id === "a" ? "Alfalah" : ""));
    expect(csv).toBe('Date,Item,Amount (PKR),Paid with,Note\n2026-11-14,Misc.,1.50,,"say ""hi"""\n2026-11-15,"Chairs, two",42500,Alfalah,\n');
    const back = mapSheet(readCsv(csv), TODAY);
    expect(back.items.map((x) => [x.item, x.amount, x.spent_on])).toEqual([["Misc.", 1.5, "2026-11-14"], ["Chairs, two", 42500, "2026-11-15"]]);
  });
});

describe("↻ regular bills", () => {
  const r = (item, spent_on, amount, extra = {}) => ({ item, spent_on, amount, created_at: spent_on + "T10:00:00Z", ...extra });
  it("itemKey leaves out month names and years, so one bill matches itself across months", () => {
    expect(itemKey("Maintence Charges December")).toBe("maintence charges");
    expect(itemKey("maintence charges, Nov 2026")).toBe("maintence charges");
    expect(itemKey("  PTCL   Flash Fiber ")).toBe("ptcl flash fiber");
    expect(itemKey("Rent - Sept. '26")).toBe("rent");
    expect(itemKey("December")).toBe("december"); // nothing but a month keeps itself
    expect(itemKey("Decorations")).toBe("decorations"); // a word that starts like a month stays whole
  });
  const rows = [
    r("Maintence Charges September", "2026-09-04", 22890), r("Maintence Charges October", "2026-10-05", 22890), r("Maintence Charges November", "2026-11-04", 23000),
    r("Internet", "2026-10-12", 5930), r("Internet", "2026-11-14", 5930), r("Internet", "2026-12-04", 5930),
    r("Courier", "2026-11-20", 2532),
    r("Misc.", "2026-10-02", 300), r("Misc.", "2026-11-02", 400),
    r("Printer toner", "2026-12-01", 6800),
    r("Maintence Charges January", "2027-01-04", 22890), // after the month on show: ignored
  ];
  it("Duo's guess: the same item in 2 of the 3 months before; Misc. never", () => {
    const regs = regularsFor(rows, "2026-12");
    expect(regs.map((x) => x.key)).toEqual(["internet", "maintence charges"]); // paid first, then still to come
    const maint = regs.find((x) => x.key === "maintence charges");
    expect(maint.paid).toHaveLength(0);
    expect(maint.last).toBe(23000);          // the latest earlier month
    expect(maint.usual).toBe(4);             // the usual day (4, 5, 4)
    expect(maint.name).toBe("Maintence Charges November"); // as last written up to December
    expect(maint.seen).toBe(3);
    const net = regs.find((x) => x.key === "internet");
    expect(net.amt).toBe(5930); expect(net.paid).toHaveLength(1);
    expect(regs.some((x) => x.key.startsWith("misc"))).toBe(false);
  });
  it("one month of history is not enough to guess", () => {
    expect(regularsFor(rows, "2026-12").some((x) => x.key === "courier")).toBe(false);
    expect(regularsFor(rows, "2026-11").map((x) => x.key)).toEqual(["maintence charges"]); // September and October; internet only in October
  });
  it("your corrections win: true makes it regular, false takes it out", () => {
    const regs = regularsFor(rows, "2026-12", { courier: true, "maintence charges": false });
    expect(regs.map((x) => x.key).sort()).toEqual(["courier", "internet"]);
    const c = itemsFor(rows, "2026-12", new Map([["courier", true]])).find((x) => x.key === "courier");
    expect(c.auto).toBe(false); expect(c.set).toBe(true); expect(c.regular).toBe(true); expect(c.usual).toBe(20);
    const t = itemsFor(rows, "2026-12", {}).find((x) => x.key === "printer toner");
    expect(t.regular).toBe(false); expect(t.usual).toBe(1); expect(t.last).toBe(6800); // only this month: its own day and amount
  });
});

describe("the Office page shows whole rupees (decision 3, 6 Dec)", () => {
  it("rounds lines the same way as the totals", async () => {
    const { officeWhole } = await import("../lib/office.js");
    expect(officeWhole(3411.19)).toBe("3,411");
    expect(officeWhole(3411.5)).toBe("3,412");
    expect(officeWhole(3000)).toBe("3,000");
    expect(officeWhole(0.4)).toBe("0");
    expect(officeWhole(null)).toBe("0");
  });
});
