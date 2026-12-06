/* Calendars — pure helpers for the hub cards, the "picture a day" month and the day card.
   Days are 'YYYY-MM-DD' keys in the couple's timezone. No React, no Supabase. */
import { addDays, differenceInCalendarDays, getDaysInMonth, parseISO, format } from "date-fns";

export const CHECKED_IN = "checked in";

const fromK = (k) => parseISO(k);
const toK = (d) => format(d, "yyyy-MM-dd");

/** does a recurring date fall on day-key k? Day 29–31 marks land on the last day of shorter months. */
export function recursHits(markDay, recurs, k) {
  if (recurs === "none") return markDay === k;
  if (markDay > k) return false;
  const dim = getDaysInMonth(fromK(k));
  const dom = Number(markDay.slice(8, 10)), kd = Number(k.slice(8, 10));
  const hit = dom === kd || (kd === dim && dom > dim);
  if (recurs === "monthly") return hit;
  if (recurs === "yearly") return hit && markDay.slice(5, 7) === k.slice(5, 7);
  return false;
}

/** the 7 day-keys of k's week, Monday first */
export function weekKeys(k) {
  const d = fromK(k), back = (d.getDay() + 6) % 7;
  return Array.from({ length: 7 }, (_, i) => toK(addDays(d, i - back)));
}

/** months since the anniversary on a monthiversary day (0 if k isn't one) */
export function monthiversary(anniv, k) {
  if (!anniv || !recursHits(anniv, "monthly", k) || k <= anniv) return 0;
  const a = fromK(anniv), d = fromK(k);
  return (d.getFullYear() - a.getFullYear()) * 12 + d.getMonth() - a.getMonth();
}

/**
 * Everything one day holds, ready for the grid and the day card.
 * @param entries   entries of that day (expense + moment), newest first
 * @param contribs  goal_contributions of that day
 * @returns { expenses, moments, checkins: [userId…] (once per person), jars: [{user_id, goal_id, amount}] (summed per person per jar),
 *            spent, by: {userId: amount} }
 */
export function dayBundle(entries = [], contribs = []) {
  const expenses = entries.filter((e) => e.kind === "expense");
  const moms = entries.filter((e) => e.kind === "moment");
  const moments = moms.filter((e) => e.moment_tag !== CHECKED_IN);
  const checkins = [...new Set(moms.filter((e) => e.moment_tag === CHECKED_IN).map((e) => e.user_id))];
  const by = {};
  let spent = 0;
  for (const e of expenses) { const a = Number(e.amount) || 0; spent += a; by[e.user_id] = (by[e.user_id] || 0) + a; }
  const jm = new Map();
  for (const c of contribs) {
    const key = c.user_id + "|" + c.goal_id;
    const j = jm.get(key) || { user_id: c.user_id, goal_id: c.goal_id, amount: 0, notes: [] };
    j.amount += Number(c.amount) || 0; if (c.note) j.notes.push(c.note);
    jm.set(key, j);
  }
  return { expenses, moments, checkins, jars: [...jm.values()], spent, by };
}

/**
 * The one little picture for a day in the month grid.
 * Past/today: 💞 monthiversary › a moment's emoji › the biggest spend's category › 🫙 a jar add › a mark › 📸 a check-in.
 * Future: 💞 › a mark's emoji (plans show faintly) › nothing.
 */
export function dayPicture(b, { anniv = false, marks = [], future = false, catEmoji = () => "" } = {}) {
  if (anniv) return "💞";
  if (future) return marks[0]?.emoji || "";
  if (b.moments.length) return b.moments[0].moment_emoji || "✨";
  if (b.expenses.length) {
    const big = b.expenses.reduce((m, e) => (Number(e.amount) > Number(m.amount) ? e : m));
    return catEmoji(big.category_id) || "🛍";
  }
  if (b.jars.length) return "🫙";
  if (marks.length) return marks[0].emoji || "📌";
  if (b.checkins.length) return "📸";
  return "";
}

/** spend, moments and jar days for a month, counted up to today */
export function monthSummary(days, today) {
  let spent = 0, moments = 0, jarDays = 0;
  for (const [k, b] of Object.entries(days)) {
    if (k > today) continue;
    spent += b.spent; moments += b.moments.length; if (b.jars.length) jarDays++;
  }
  return { spent, moments, jarDays };
}

/** the little phase picture for one cycle day (cycleInfo result) */
export function phasePicture(info) {
  if (!info) return "";
  if (info.phase === "period") return "🌸";
  if (info.ovu) return "✨";
  if (info.fertile) return "🌼";
  return info.phase === "luteal" ? "🍂" : "🌱";
}

/**
 * A trip (mark kind "trip" or a dated goal) that starts within a week of the next predicted period —
 * so the cycle page can say "pack the comfy stuff". Returns { label, day, emoji } or null.
 */
export function tripNearPeriod(nextStart, trips = [], today) {
  if (!nextStart) return null;
  const p = typeof nextStart === "string" ? nextStart : toK(nextStart);
  const hits = trips.filter((t) => t.day && t.day >= today && Math.abs(differenceInCalendarDays(fromK(t.day), fromK(p))) <= 7)
    .sort((a, b) => a.day.localeCompare(b.day));
  return hits[0] || null;
}
