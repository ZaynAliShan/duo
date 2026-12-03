import { addDays, addMonths, differenceInCalendarDays, endOfMonth, format } from "date-fns";
import { fromKey, keyOf } from "./format";

/** The Spending page's maths. Pure: every row already carries `k`, its day (YYYY-MM-DD) in the couple's
 *  timezone, and `amount`. A period is { mode: 'week'|'month', start, end } with both ends as day keys. */

const amt = (x) => Number(x.amount) || 0;
export const sumOf = (rows) => rows.reduce((s, x) => s + amt(x), 0);

/** The Monday on or before `key` — weeks run Monday to Sunday. */
export function weekStart(key) {
  const d = fromKey(key);
  return keyOf(addDays(d, -((d.getDay() + 6) % 7)));
}

/** The week or calendar month that holds `key`. */
export function periodOf(mode, key) {
  if (mode === "month") {
    const start = key.slice(0, 7) + "-01";
    return { mode: "month", start, end: keyOf(endOfMonth(fromKey(start))) };
  }
  const start = weekStart(key);
  return { mode: "week", start, end: keyOf(addDays(fromKey(start), 6)) };
}

/** `n` periods later (or earlier, when negative). */
export function shiftPeriod(p, n) {
  const d = fromKey(p.start);
  return periodOf(p.mode, keyOf(p.mode === "month" ? addMonths(d, n) : addDays(d, 7 * n)));
}

export const holds = (p, key) => key >= p.start && key <= p.end;
export const inPeriod = (rows, p) => rows.filter((x) => holds(p, x.k));

/** "30 Nov – 6 Dec" · "23 – 29 Nov" · "December" — the year is added only when it isn't today's. */
export function periodLabel(p, today) {
  const a = fromKey(p.start), b = fromKey(p.end), yr = p.end.slice(0, 4) !== today.slice(0, 4) ? " " + p.end.slice(0, 4) : "";
  if (p.mode === "month") return format(a, "MMMM") + yr;
  return (a.getMonth() === b.getMonth() ? format(a, "d") : format(a, "d MMM")) + " – " + format(b, "d MMM") + yr;
}

/** "this week" · "last month" · otherwise the label. */
export function periodName(p, today) {
  const now = periodOf(p.mode, today);
  if (p.start === now.start) return "this " + p.mode;
  if (p.start === shiftPeriod(now, -1).start) return "last " + p.mode;
  return periodLabel(p, today);
}

/** Totals per category, biggest first. Each: { id, amt, share (0–1), rows (newest first) }. No category → "other".
 *  `idOf` picks the bucket, so savings can be split per jar the same way. */
export function byCategory(rows, idOf = (x) => x.category_id || "other") {
  const total = sumOf(rows), map = new Map();
  rows.forEach((x) => { const id = idOf(x); if (!map.has(id)) map.set(id, []); map.get(id).push(x); });
  return [...map].map(([id, list]) => ({ id, amt: sumOf(list), share: total ? sumOf(list) / total : 0, rows: [...list].sort(newestFirst) }))
    .sort((a, b) => b.amt - a.amt || String(a.id).localeCompare(String(b.id)));
}
const newestFirst = (a, b) => b.k.localeCompare(a.k) || String(b.happened_at || "").localeCompare(String(a.happened_at || ""));

/** One total per day of the period; days after `today` are flagged so the chart can leave them empty. */
export function byDay(rows, p, today) {
  const sums = {}; rows.forEach((x) => { sums[x.k] = (sums[x.k] || 0) + amt(x); });
  const out = [];
  for (let d = fromKey(p.start), k = p.start; k <= p.end; d = addDays(d, 1), k = keyOf(d)) out.push({ k, amt: sums[k] || 0, future: k > today });
  return out;
}

/** The "paid with" split, biggest first. Everyone's cash counts as one "Cash"; each card stands alone;
 *  rows with no method (or one that no longer exists) are "not tagged" and always come last.
 *  Each: { key, kind: 'cash'|'card'|'none', name, owner_id, amt, share }. */
export function byAccount(rows, accounts) {
  const total = sumOf(rows), byId = new Map(accounts.map((a) => [a.id, a])), map = new Map();
  rows.forEach((x) => {
    const a = x.account_id ? byId.get(x.account_id) : null;
    const key = !a ? "none" : a.kind === "cash" ? "cash" : a.id;
    if (!map.has(key)) map.set(key, { key, kind: !a ? "none" : a.kind === "cash" ? "cash" : "card", name: !a ? "not tagged" : a.kind === "cash" ? "Cash" : a.name, owner_id: a && a.kind !== "cash" ? a.owner_id : null, amt: 0 });
    map.get(key).amt += amt(x);
  });
  return [...map.values()].map((r) => ({ ...r, share: total ? r.amt / total : 0 }))
    .sort((a, b) => (a.kind === "none") - (b.kind === "none") || b.amt - a.amt || a.name.localeCompare(b.name));
}

/** The biggest single expenses; equal amounts show the newer one first. */
export const topN = (rows, n = 5) => [...rows].sort((a, b) => amt(b) - amt(a) || newestFirst(a, b)).slice(0, n);

/** The trend bars: `n` periods in a row (8 weeks or 6 months unless told otherwise), ending at the current one —
 *  or at the selected one, when that is older than the window. Each: { ...period, amt, selected, current }. */
export function trend(rows, p, today, n = p.mode === "week" ? 8 : 6) {
  const now = periodOf(p.mode, today);
  const last = p.start < shiftPeriod(now, -(n - 1)).start ? p : now;
  return Array.from({ length: n }, (_, i) => {
    const q = shiftPeriod(last, i - (n - 1));
    return { ...q, amt: sumOf(inPeriod(rows, q)), selected: q.start === p.start, current: q.start === now.start };
  });
}

/** The comparison behind the one kind line: this period against the one before. While the period is still
 *  running, the earlier one is cut at the same point (4 days in → its first 4 days), so it is like for like.
 *  Returns { total, prev, before (the earlier period), partial }. */
export function versusBefore(rows, p, today) {
  const before = shiftPeriod(p, -1), partial = holds(p, today);
  let cut = before.end;
  if (partial) {
    const same = keyOf(addDays(fromKey(before.start), differenceInCalendarDays(fromKey(today), fromKey(p.start))));
    if (same < cut) cut = same;
  }
  return { total: sumOf(inPeriod(rows, p)), prev: sumOf(rows.filter((x) => x.k >= before.start && x.k <= cut)), before, partial };
}
