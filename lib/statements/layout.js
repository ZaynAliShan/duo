/** Positioned text → rows and cells. A statement PDF arrives as pages of text pieces { x, y, w, s }
 *  (left edge, baseline, width, text). Banks often print a word in several pieces ("A","TM WDR"), so a cell
 *  stitches pieces that touch and puts a space only where there is a real gap. */

export const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };
export const pad2 = (n) => String(n).padStart(2, "0");
export const isoOf = (y, m, d) => `${y}-${pad2(m)}-${pad2(d)}`;

/** Pieces with the same baseline (within `tol`) make a row; rows run top to bottom, pieces left to right. */
export function rowsOf(items, tol = 2) {
  const rows = [];
  for (const it of items) {
    if (!it.s || !String(it.s).trim()) continue;
    let r = rows.find((r) => Math.abs(r.y - it.y) <= tol);
    if (!r) { r = { y: it.y, items: [] }; rows.push(r); }
    r.items.push(it);
  }
  for (const r of rows) r.items.sort((a, b) => a.x - b.x);
  return rows.sort((a, b) => b.y - a.y);
}

/** The text between x = lo and x = hi. Pieces closer than `gap` join without a space. Numbers join tight. */
export function cell(row, lo, hi, { tight = false, gap = 0.9 } = {}) {
  let out = "", end = null;
  for (const i of row.items) {
    if (i.x < lo || i.x >= hi) continue;
    const w = i.w ?? String(i.s).length * 5;
    if (end !== null && !tight && i.x - end > gap) out += " ";
    out += i.s;
    end = i.x + w;
  }
  return out.replace(/\s+/g, " ").trim();
}
export const textOf = (row) => cell(row, -1e9, 1e9);
export const flatOf = (row) => cell(row, -1e9, 1e9, { tight: true }).replace(/\s+/g, "");

/** "1,234.50" → 1234.5 · "" → 0 · anything else → NaN */
export function amountOf(s) {
  const t = String(s ?? "").replace(/[,\s]/g, "");
  if (!t) return 0;
  return /^\d+(\.\d{1,2})?$/.test(t) ? Number(t) : NaN;
}
export const isAmount = (s) => /^[\d,]+(\.\d{1,2})?$/.test(String(s ?? "").replace(/\s/g, "")) && /\d/.test(String(s ?? ""));

/** The x where a header word starts (first match), or null. */
export function headerX(row, word) {
  const t = word.toLowerCase();
  const hit = row.items.find((i) => String(i.s).toLowerCase().replace(/\s+/g, "").startsWith(t));
  return hit ? hit.x : null;
}

/** Run every line's balance from the opening; count lines that disagree with the printed balance. */
export function checkRun(opening, lines) {
  let bal = opening, bad = 0;
  for (const l of lines) {
    bal = Math.round((bal + (l.dir === "in" ? l.amount : -l.amount)) * 100) / 100;
    if (l.balance != null && Math.abs(bal - l.balance) > 0.005) { bad++; bal = l.balance; }
  }
  return { end: bal, bad };
}
export const round2 = (n) => Math.round(n * 100) / 100;

/** A name as it is compared: letters only, lower case, single spaces. */
export const norm = (s) => String(s || "").toLowerCase().replace(/[^a-z]+/g, " ").trim();
/** Is `payee` the account holder? ("MUHAMMAD ZAIN ALI SHAN" vs "Muhammad Zain") */
export function isHolder(payee, holder) {
  const p = norm(payee), h = norm(holder);
  if (!p || !h) return false;
  if (p === h || p.startsWith(h) || h.startsWith(p)) return p.split(" ").length >= 2;
  const hw = h.split(" ");
  return hw.length >= 2 && p.startsWith(hw.slice(0, 2).join(" "));
}
