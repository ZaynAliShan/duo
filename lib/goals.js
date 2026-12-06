/** Goals (D · rings & tiles, Zain's pick from duo-goals-cards.html): the little facts the cards show, worked out from
 *  the jars and contributions you already have. Pure — the page draws from this and the tests check it. */
import { addMonths, differenceInCalendarDays, format } from "date-fns";
import { dayKey } from "./format";

const day = (d) => (typeof d === "string" && d.length === 10 ? new Date(d + "T12:00:00") : new Date(d));

/** Where the jar would be by now if it filled evenly from the day it started to its date (0–100), or null with no date. */
export function expectedPct({ created_at, target_date }, now = new Date()) {
  if (!target_date || !created_at) return null;
  const total = differenceInCalendarDays(day(target_date), day(created_at));
  if (total <= 0) return 100;
  return Math.max(0, Math.min(100, Math.round((differenceInCalendarDays(now, day(created_at)) / total) * 100)));
}

/** The chip on a jar: full · on track · needs love · no rush (no date). Never scolds. */
export function jarStatus(g, now = new Date()) {
  const target = Number(g.target) || 0, saved = Number(g.saved) || 0;
  if (target > 0 && saved >= target) return { kind: "full", label: "🎉 full" };
  const ex = expectedPct(g, now);
  if (ex == null) return { kind: "free", label: "🌱 no rush" };
  const pct = target > 0 ? (saved / target) * 100 : 0;
  return pct >= ex ? { kind: "ok", label: "✓ on track" } : { kind: "slow", label: "🐢 needs love" };
}

/** At the pace kept since the jar started, roughly when it'll be full: "~Aug 2027", "a few years", or null (full / nothing yet). */
export function fullBy(g, now = new Date()) {
  const target = Number(g.target) || 0, saved = Number(g.saved) || 0;
  if (target <= 0 || saved >= target || saved <= 0 || !g.created_at) return null;
  const months = Math.max(1, differenceInCalendarDays(now, day(g.created_at)) / 30.44);
  const left = Math.max(1, Math.round((target - saved) / (saved / months)));
  if (left > 36) return "a few years";
  return "~" + format(addMonths(now, left), "MMM yyyy");
}

/** What went into the jars this calendar month (couple's timezone): the amount and how many times. */
export function thisMonth(contribs, tz, now = new Date()) {
  const m = dayKey(now, tz).slice(0, 7);
  const rows = (contribs || []).filter((c) => dayKey(c.created_at, tz).slice(0, 7) === m);
  return { amount: rows.reduce((s, c) => s + Number(c.amount || 0), 0), count: rows.length };
}

/** How much each person has put in: { userId: amount }. */
export function sharesBy(contribs) {
  const out = {};
  for (const c of contribs || []) out[c.user_id] = (out[c.user_id] || 0) + Number(c.amount || 0);
  return out;
}

/** The ring on "In the jars": one arc per jar, as its share of all the targets together. */
export function ringSegments(jars) {
  const all = (jars || []).reduce((s, g) => s + (Number(g.target) || 0), 0);
  if (all <= 0) return [];
  return jars.map((g) => ({ id: g.id, color: g.color, frac: Math.min(Number(g.saved) || 0, Number(g.target) || 0) / all })).filter((s) => s.frac > 0);
}

/** 84,500 → "84.5k" · 300,000 → "300k" · 950 → "950" — short enough for a tile. */
export const kRs = (n) => {
  n = Math.round(Number(n) || 0);
  if (n >= 999500) return Math.round(n / 1e5) / 10 + "M";
  if (n >= 1000) return (Math.round(n / 100) / 10).toString().replace(/\.0$/, "") + "k";
  return String(n);
};

/** The same with its "Rs", as every other amount in Duo says it: "Rs 84.5k" (Zain, 6 Dec). */
export const rsK = (n) => "Rs\u00a0" + kRs(n);

/** The jar's quick amounts (decision 22, Zain 6 Dec): never more than what's left. Only the steps smaller than what's
 *  left are offered; "fill it" adds exactly what's left, so a nearly full jar shows "+Rs 1k · fill it" and can't
 *  be overfilled from here. → { steps: [amounts], fill: amount | null } */
export const QUICK = [1000, 5000, 10000];
export function quickAdds(target, saved) {
  const left = Math.max(0, (Number(target) || 0) - (Number(saved) || 0));
  return { steps: QUICK.filter((a) => a < left), fill: left > 0 && left <= 2000000 ? left : null };
}

/** The bucket list's next dream (the oldest not done) and the little timeline under it (at most `max` dots). */
export function dreamLine(bucket, max = 5) {
  const items = bucket || [];
  return { next: items.find((b) => !b.done_at) || null, dots: items.slice(0, max), more: Math.max(0, items.length - max) };
}
