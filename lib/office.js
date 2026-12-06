import { addDays, format } from "date-fns";
import { fromKey, keyOf } from "./format";

/** Office money keeps paisa (3,411.19) in the rows; the Office page shows whole rupees, like household money. */

/** "3,411.19" · "Rs 2,700" · 7950 → a number with at most 2 decimals; null when it isn't a positive amount. */
export function parseOfficeAmount(s) {
  if (typeof s === "number") return Number.isFinite(s) && s > 0 ? Math.round(s * 100) / 100 : null;
  const t = String(s ?? "").replace(/rs\.?|pkr|,|\s/gi, "");
  if (!/^\d{1,10}(\.\d{0,2})?$/.test(t)) return null;
  const n = Number(t);
  return n > 0 ? n : null;
}
/** 3411.19 → "3,411.19" · 3000 → "3,000" (paisa only when there are some) */
export function officeNum(n) {
  const v = Math.round(Number(n || 0) * 100) / 100;
  return Number.isInteger(v) ? v.toLocaleString("en-PK") : v.toLocaleString("en-PK", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}
export const officeFmt = (n) => "Rs " + officeNum(n);
/** What the Office page and its import show: whole rupees, lines as well as totals (Zain, 6 Dec) — 3411.19 → "3,411".
 *  The rows keep their paisa (edit sheets, the CSV and the bank matching use them). */
export const officeWhole = (n) => Math.round(Math.abs(Number(n) || 0)).toLocaleString("en-PK");

/** One key on an office amount: digits and one decimal point, at most 2 decimals. */
export function pressOfficeKey(amt, k) {
  if (k === "⌫") return amt.slice(0, -1);
  if (k === ".") return amt.includes(".") ? amt : (amt || "0") + ".";
  const [i, d] = (amt + k).split(".");
  if (d != null && d.length > 2) return amt;
  if (i.replace(/^0+/, "").length > 9) return amt;
  return (i.replace(/^0+(?=\d)/, "") || "") + (d != null ? "." + d : "");
}
/** "3411.1" as typed → "3,411.1" for the sentence (keeps what was typed after the point) */
export function typedOffice(amt) {
  if (!amt) return "0";
  const [i, d] = amt.split(".");
  return Number(i || 0).toLocaleString("en-PK") + (d != null ? "." + d : "");
}

export const isMisc = (item) => /^misc\b/i.test(String(item || "").trim());
const sum = (l) => l.reduce((s, x) => s + Number(x.amount || 0), 0);

/** The days of a set of rows, newest first. Each: { d, rows (biggest first, Misc. last), misc, real, amt, top }. */
export function officeDays(rows) {
  const m = new Map();
  rows.forEach((x) => { if (!m.has(x.spent_on)) m.set(x.spent_on, []); m.get(x.spent_on).push(x); });
  return [...m].sort((a, b) => b[0].localeCompare(a[0])).map(([d, l]) => {
    const big = (a, b) => Number(b.amount) - Number(a.amount) || String(a.item).localeCompare(String(b.item));
    const real = l.filter((x) => !isMisc(x.item)).sort(big), misc = l.filter((x) => isMisc(x.item)).sort(big);
    return { d, rows: [...real, ...misc], real, misc, amt: sum(l), top: (real.length ? real : misc).slice(0, 3).map((x) => x.item.trim()) };
  });
}

/** Every item you have logged, once each, newest first: [{ t, n (times logged), d (last day) }].
 *  Spelled the way you last wrote it; "tea" and "Tea" are one item. */
export function itemIndex(rows) {
  const m = new Map();
  rows.forEach((x) => {
    const t = String(x.item || "").trim(); if (!t) return;
    const k = t.toLowerCase(), stamp = (x.spent_on || "") + "|" + (x.created_at || "");
    const cur = m.get(k);
    if (!cur) m.set(k, { t, n: 1, d: x.spent_on, s: stamp });
    else { cur.n++; if (stamp > cur.s) Object.assign(cur, { t, d: x.spent_on, s: stamp }); }
  });
  return [...m.values()].sort((a, b) => b.s.localeCompare(a.s)).map(({ t, n, d }) => ({ t, n, d }));
}

/** "Type to find": nothing typed → your 3 latest items; typing → the items that start with it, then the ones that
 *  contain it (each by how often you log them), at most 4 — 3 when the last line offers what you typed as new. */
export function suggestItems(index, q, { recent = 3, max = 4 } = {}) {
  const typed = String(q || "").trim(), s = typed.toLowerCase();
  if (!s) return { recent: true, list: index.slice(0, recent), add: null };
  const starts = [], within = [];
  index.forEach((x) => { const t = x.t.toLowerCase(); if (t.startsWith(s)) starts.push(x); else if (t.includes(s)) within.push(x); });
  const byUse = (a, b) => b.n - a.n; // a stable sort: equal counts stay newest first
  const all = [...starts.sort(byUse), ...within.sort(byUse)];
  const exact = index.some((x) => x.t.toLowerCase() === s);
  return { recent: false, list: all.slice(0, exact ? max : max - 1), add: exact ? null : typed };
}

/** Items you log most, then the ones you logged lately. */
export function usualItems(rows, n = 6) {
  const count = new Map(), last = new Map();
  rows.forEach((x) => {
    const k = x.item.trim(); if (!k) return;
    count.set(k, (count.get(k) || 0) + 1);
    const t = x.spent_on + (x.created_at || "");
    if (!last.has(k) || t > last.get(k)) last.set(k, t);
  });
  return [...count.keys()].sort((a, b) => count.get(b) - count.get(a) || last.get(b).localeCompare(last.get(a))).slice(0, n);
}

/* ---------------- bringing in a sheet ---------------- */

const norm = (h) => String(h ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const isBlank = (row) => !row || row.every((c) => c === "" || c == null);

const SLASHED = /^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2,4})$/;

/** Which way a column of written dates goes. A sheet exported as CSV writes dates in its region's format, so
 *  "4/12/2026" is 4 Dec in one country and 12 Apr in another. One date with a first number above 12 settles it
 *  as day-first; one with a second number above 12 settles it as month-first. If nothing settles it, "ask".
 *  null: no written dates of that shape (Excel day numbers and 2026-11-14 are never ambiguous). */
export function dateOrderOf(values) {
  let dmy = false, mdy = false, any = false, unclear = false;
  values.forEach((v) => {
    if (typeof v === "number") return;
    const m = String(v ?? "").trim().match(SLASHED); if (!m) return;
    any = true;
    if (+m[1] > 12) dmy = true; else if (+m[2] > 12) mdy = true; else if (m[1] !== m[2]) unclear = true;
  });
  if (dmy && !mdy) return "dmy";
  if (mdy && !dmy) return "mdy";
  if (dmy && mdy) return "mixed"; // the column disagrees with itself: each date is read on its own
  return any && unclear ? "ask" : any ? "mdy" : null;
}

/** An Excel day number (46340) or a written date → "YYYY-MM-DD"; null when it isn't one.
 *  order: "dmy" | "mdy" for written dates like 4/12/2026; without it, a first number above 12 can only be a day. */
export function sheetDate(v, order) {
  if (typeof v === "number") {
    if (v < 20000 || v > 80000) return null; // 1954–2119: a day number, not an amount
    return keyOf(addDays(new Date(1899, 11, 30), Math.floor(v)));
  }
  const s = String(v ?? "").trim();
  let m = s.match(/^(\d{4})-(\d{1,2})-(\d{1,2})/);
  if (m) return valid(+m[1], +m[2], +m[3]);
  m = s.match(SLASHED);
  if (m) {
    const y = +m[3] < 100 ? 2000 + +m[3] : +m[3];
    const dayFirst = order === "dmy" ? true : order === "mdy" ? false : +m[1] > 12;
    return dayFirst ? valid(y, +m[2], +m[1]) : valid(y, +m[1], +m[2]);
  }
  if (/^\d{5}(\.\d+)?$/.test(s)) return sheetDate(Number(s));
  return null;
}
function valid(y, mo, d) {
  const dt = new Date(y, mo - 1, d);
  return dt.getFullYear() === y && dt.getMonth() === mo - 1 && dt.getDate() === d ? keyOf(dt) : null;
}

/** Which column is which, from the header row. Nothing about any one person's sheet is built in:
 *  it looks for a date, an amount (not a foreign currency) and a description. */
export function findColumns(header, body) {
  const H = header.map(norm);
  const numeric = (i) => { const vals = body.map((r) => r[i]).filter((v) => v !== "" && v != null); return vals.length > 0 && vals.filter((v) => parseOfficeAmount(v) != null).length / vals.length >= 0.6; };
  const dateCol = H.findIndex((h) => /\bdate\b|\bday\b|\bwhen\b/.test(h));
  const foreign = /usd|\$|dollar|eur|€|gbp|£|aed/;
  const amountish = /pkr|amount|total|expense|cost|price|\brs\b|rupee|spent|paid/;
  const texty = /name|item|breakdown|description|details|what|note/;
  const amounts = H.map((h, i) => i).filter((i) => i !== dateCol && amountish.test(H[i]) && !foreign.test(H[i]) && !texty.test(H[i]) && numeric(i));
  const amountCol = amounts.sort((a, b) => (/pkr|\brs\b|rupee/.test(H[b]) - /pkr|\brs\b|rupee/.test(H[a])) || a - b)[0] ?? -1;
  const pick = (re) => H.findIndex((h, i) => i !== dateCol && i !== amountCol && re.test(h));
  let itemCol = pick(/breakdown|item|description|details|\bwhat\b/);
  if (itemCol < 0) itemCol = pick(/name|note|title/);
  return { dateCol, amountCol, itemCol };
}

/** Rows of a sheet → what would be brought in.
 *  Returns { error } or { items:[{ item, amount, spent_on|null, future, row }], columns:{item,amount,date},
 *  leftOut:[header names], total:{ amount, says }|null, skipped, dateOrder, dateExample }.
 *  A row with no amount is skipped; a "Total …" row is read as the sheet's own total, never as an item.
 *  dateOrder "ask" means the written dates could go either way: pass { order: "dmy" | "mdy" } once the person says. */
export function mapSheet(rows, today, { order } = {}) {
  const at = rows.findIndex((r) => !isBlank(r));
  if (at < 0) return { error: "empty" };
  const header = rows[at], body = rows.slice(at + 1).filter((r) => !isBlank(r));
  const { dateCol, amountCol, itemCol } = findColumns(header, body);
  if (amountCol < 0) return { error: "no-amount" };
  const dateValues = dateCol >= 0 ? body.map((r) => r[dateCol]) : [];
  const dateOrder = dateOrderOf(dateValues);
  const use = order || (dateOrder === "dmy" || dateOrder === "mdy" ? dateOrder : undefined);
  // an example that reads differently each way, for the question ("4/12/2026: 4 Dec or 12 Apr?")
  const dateExample = dateOrder === "ask" ? String(dateValues.find((v) => { const m = String(v ?? "").trim().match(SLASHED); return m && +m[1] <= 12 && +m[2] <= 12 && m[1] !== m[2]; })).trim() : null;
  const items = []; let total = null, skipped = 0;
  body.forEach((r, i) => {
    const amount = parseOfficeAmount(r[amountCol]);
    const words = r.filter((c, j) => j !== amountCol && typeof c === "string").map((c) => c.trim()).filter(Boolean);
    if (words.some((w) => /^(grand )?total\b/i.test(w)) && (itemCol < 0 || !String(r[itemCol] ?? "").trim() || /^total/i.test(String(r[itemCol])))) {
      if (amount != null) total = { amount, says: words.find((w) => /total/i.test(w)) };
      return;
    }
    if (amount == null) { skipped++; return; }
    const item = String((itemCol >= 0 ? r[itemCol] : "") || words[0] || "").trim().replace(/\s+/g, " ").slice(0, 120) || "Misc.";
    const spent_on = dateCol >= 0 ? sheetDate(r[dateCol], use) : null;
    items.push({ item, amount, spent_on, future: !!spent_on && spent_on > today, row: at + 2 + i });
  });
  const used = new Set([dateCol, amountCol, itemCol]);
  return {
    items, total, skipped, dateOrder, dateExample,
    columns: { item: itemCol >= 0 ? String(header[itemCol]).trim() : null, amount: String(header[amountCol]).trim(), date: dateCol >= 0 ? String(header[dateCol]).trim() : null },
    leftOut: header.map((h, i) => (used.has(i) ? null : String(h ?? "").trim())).filter(Boolean),
  };
}

/** One-to-one: which incoming items look like rows already in Duo (same day, amounts within Rs 1).
 *  Returns a Set of indexes into `items`. */
export function alreadyIn(items, existing) {
  const pool = existing.map((x) => ({ d: x.spent_on, a: Number(x.amount), used: false }));
  const out = new Set();
  items.forEach((it, i) => {
    if (!it.spent_on) return;
    const hit = pool.filter((p) => !p.used && p.d === it.spent_on && Math.abs(p.a - it.amount) <= 1).sort((a, b) => Math.abs(a.a - it.amount) - Math.abs(b.a - it.amount))[0];
    if (hit) { hit.used = true; out.add(i); }
  });
  return out;
}

/** CSV of office rows, oldest first, ready for a spreadsheet. */
export function officeCsv(rows, accountName = () => "") {
  const q = (s) => /[",\n]/.test(s) ? `"${String(s).replace(/"/g, '""')}"` : String(s);
  const lines = [["Date", "Item", "Amount (PKR)", "Paid with", "Note"].join(",")];
  [...rows].sort((a, b) => a.spent_on.localeCompare(b.spent_on) || String(a.created_at || "").localeCompare(String(b.created_at || "")))
    .forEach((x) => lines.push([x.spent_on, q(x.item), Number(x.amount).toFixed(2).replace(/\.00$/, ""), q(accountName(x.account_id)), q(x.note || "")].join(",")));
  return lines.join("\n") + "\n";
}

export const dayName = (k) => format(fromKey(k), "EEE d MMM");

/* ───── ↻ regular bills (Zain, 6 Dec: "Duo guesses, you can correct it") ───── */
const MONTH_WORDS = /\b(january|february|march|april|may|june|july|august|september|october|november|december|jan|feb|mar|apr|jun|jul|aug|sept?|oct|nov|dec)\b\.?/gi;
/** An item's name for matching it across months: lowercased, month names and years taken out, punctuation and
 *  spaces squeezed — "Maintence Charges December" and "maintence charges, Nov 2026" are one bill. A name that is
 *  nothing but a month ("December") keeps itself. The same key is stored in office_regulars.name_key. */
export function itemKey(item) {
  const raw = String(item || "").trim().toLowerCase();
  const k = raw.replace(MONTH_WORDS, " ").replace(/\b(19|20)\d{2}\b/g, " ").replace(/'\d{2}\b/g, " ")
    .replace(/[\s\-–—_,.:;/()]+/g, " ").trim();
  return (k || raw.replace(/\s+/g, " ")).slice(0, 120);
}
const shiftMonth = (m, n) => { const [y, mo] = m.split("-").map(Number); return new Date(Date.UTC(y, mo - 1 + n, 1)).toISOString().slice(0, 7); };
const median = (l) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.floor((s.length - 1) / 2)] : null; };

/** Every item (by itemKey) up to `month` ("YYYY-MM") with what Duo knows about it — Misc. never counts.
 *  Duo's guess (`auto`): the item came in at least 2 of the 3 months before `month`. Your correction (`set`:
 *  true = "↻ comes every month", false = "not a regular bill", null = none) wins. Each:
 *  { key, name (as last written), auto, set, regular, seen (how many of the 3 months before had it),
 *    paid (this month's rows), amt (their total), last (the latest earlier month's total, else this month's),
 *    usual (the usual day of the month it came) }. */
export function itemsFor(rows, month, overrides = {}) {
  const ov = overrides instanceof Map ? overrides : new Map(Object.entries(overrides || {}));
  const before = [1, 2, 3].map((n) => shiftMonth(month, -n));
  const by = new Map();
  rows.forEach((x) => {
    if (isMisc(x.item)) return;
    const m = String(x.spent_on).slice(0, 7); if (m > month) return;
    const k = itemKey(x.item), stamp = x.spent_on + "|" + (x.created_at || "");
    if (!by.has(k)) by.set(k, { key: k, name: x.item.trim(), stamp, months: new Map() });
    const it = by.get(k);
    if (stamp > it.stamp) { it.name = x.item.trim(); it.stamp = stamp; }
    if (!it.months.has(m)) it.months.set(m, []);
    it.months.get(m).push(x);
  });
  return [...by.values()].map((it) => {
    const seen = before.filter((m) => it.months.has(m)).length, auto = seen >= 2;
    const set = ov.has(it.key) ? !!ov.get(it.key) : null;
    const paid = it.months.get(month) || [];
    const earlier = [...it.months.keys()].filter((m) => m < month).sort().reverse();
    const lastRows = earlier.length ? it.months.get(earlier[0]) : paid;
    const dayRows = earlier.length ? earlier.slice(0, 3).flatMap((m) => it.months.get(m)) : paid;
    return { key: it.key, name: it.name, auto, set, regular: set ?? auto, seen, paid, amt: sum(paid), last: sum(lastRows),
      usual: median(dayRows.map((x) => Number(String(x.spent_on).slice(8)))) };
  });
}

/** Just the regular bills for `month`: the paid ones first (by the day they came), then the ones still to come
 *  (by their usual day). */
export function regularsFor(rows, month, overrides = {}) {
  const firstDay = (r) => r.paid.map((x) => x.spent_on).sort()[0];
  return itemsFor(rows, month, overrides).filter((r) => r.regular)
    .sort((a, b) => (b.paid.length > 0) - (a.paid.length > 0) || (a.paid.length ? firstDay(a).localeCompare(firstDay(b)) : (a.usual ?? 99) - (b.usual ?? 99)) || a.name.localeCompare(b.name));
}
