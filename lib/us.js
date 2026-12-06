/** Us page (C · warm & clear, Zain's pick from duo-us-reskin.html): the little facts the hero and the keepsakes show.
 *  Pure — every function takes day keys ('YYYY-MM-DD', already in the couple's timezone) so tests can pin "today". */
import { addDays, addMonths, differenceInCalendarDays, format } from "date-fns";
import { fromKey, keyOf } from "./format";

const plural = (n, w) => `${n} ${w}${n === 1 ? "" : "s"}`;

/** "25 months" · "1 year" · "2 years" — a monthly mark's name. */
export const monthsName = (k) => (k % 12 === 0 ? plural(k / 12, "year") : plural(k, "month"));

/** "today" · "tomorrow" · "in 3 days" · "in 6 weeks" */
export function whenIn(n) {
  if (n <= 0) return "today";
  if (n === 1) return "tomorrow";
  if (n < 21) return `in ${n} days`;
  return `in ${Math.round(n / 7)} weeks`;
}

/** "Wed 9 Dec", with the year only when it isn't this year. */
export const dayName = (d, today) => format(d, d.getFullYear() === today.getFullYear() ? "EEE d MMM" : "EEE d MMM yyyy");

/** Everything the hero says about the day it started. null without a date.
 *  Months are always added to the ORIGINAL date (a 31 Jan start has its mark on the last day of short months). */
export function together(sinceKey, todayKey) {
  if (!sinceKey) return null;
  const S = fromKey(sinceKey), T = fromKey(todayKey);
  const days = differenceInCalendarDays(T, S);
  if (days < 0) return { days, future: true, startsIn: whenIn(-days), startsOn: dayName(S, T) };
  let months = 0;
  while (addMonths(S, months + 1) <= T) months++;
  const rest = differenceInCalendarDays(T, addMonths(S, months));
  const y = Math.floor(months / 12), m = months % 12;
  const span = [y && plural(y, "year"), m && plural(m, "month"), rest && plural(rest, "day")].filter(Boolean).join(", ") || "starting today";

  // the bar runs between round hundreds of days
  const prev = Math.floor(days / 100) * 100, next = prev + 100;
  const round = { prev, next, pct: (days - prev) / 100, on: dayName(addDays(S, next), T), in: whenIn(next - days) };

  // the next monthly mark — or today's, when today is one
  const isMark = rest === 0 && months > 0;
  const k = isMark ? months : months + 1, markDay = addMonths(S, k);
  const mark = { k, name: monthsName(k), today: isMark, on: dayName(markDay, T), in: whenIn(differenceInCalendarDays(markDay, T)) };

  // what's coming, soonest first: the monthly mark, the next round hundred, the next full year (when it isn't the mark)
  const yearK = (y + 1) * 12, yearDay = addMonths(S, yearK);
  const soon = [
    { what: mark.name, d: markDay },
    { what: `${next} days`, d: addDays(S, next) },
    ...(yearK !== k ? [{ what: `${plural(y + 1, "year")} 🎉`, d: yearDay }] : []),
  ].filter((x) => x.d >= T).sort((a, b) => a.d - b.d)
   .map((x) => ({ what: x.what, on: dayName(x.d, T), in: whenIn(differenceInCalendarDays(x.d, T)) }));

  return { days, span, round, mark, soon };
}

/** Longest run of consecutive days in a sorted list of distinct day keys. */
export function longestRun(keys) {
  let best = 0, run = 0, prev = null;
  for (const k of keys) {
    run = prev && differenceInCalendarDays(fromKey(k), fromKey(prev)) === 1 ? run + 1 : 1;
    best = Math.max(best, run); prev = k;
  }
  return best;
}

/** The run that is still going: ends today, or yesterday when today has nothing yet (the day isn't over). */
export function currentRun(keys, todayKey) {
  const set = new Set(keys);
  let d = fromKey(todayKey);
  if (!set.has(todayKey)) d = addDays(d, -1);
  let n = 0;
  while (set.has(keyOf(d))) { n++; d = addDays(d, -1); }
  return n;
}

/** The last seven days, oldest first: [{ k, on, today }]. */
export function lastWeek(keys, todayKey) {
  const set = new Set(keys), T = fromKey(todayKey);
  return Array.from({ length: 7 }, (_, i) => { const k = keyOf(addDays(T, i - 6)); return { k, on: set.has(k), today: k === todayKey }; });
}

/** The keepsakes. entries/contribs carry `k` (their day key). Saved together = everything in the jars + what stayed
 *  under the soft caps in every FINISHED month since the first entry (a quiet month counts its full caps). */
export function keepsakes({ entries, contribs, goals, categories, todayKey }) {
  let saved = contribs.reduce((s, c) => s + Number(c.amount), 0);
  const capped = categories.filter((c) => c.monthly_cap && !c.archived);
  if (capped.length && entries.length) {
    const first = entries.reduce((min, e) => (e.k < min ? e.k : min), entries[0].k).slice(0, 7);
    for (let m = fromKey(first + "-01"); ; m = addMonths(m, 1)) {
      const mk = format(m, "yyyy-MM");
      if (mk >= todayKey.slice(0, 7)) break;
      capped.forEach((c) => {
        const spent = entries.filter((e) => e.kind === "expense" && e.category_id === c.id && e.k.startsWith(mk)).reduce((s, e) => s + Number(e.amount), 0);
        saved += Math.max(0, Number(c.monthly_cap) - spent);
      });
    }
  }
  const thisMonth = contribs.filter((c) => c.k.startsWith(todayKey.slice(0, 7))).reduce((s, c) => s + Number(c.amount), 0);

  // a streak day = a day either of you wrote something by hand (statement rows don't count)
  const days = [...new Set(entries.filter((e) => e.source !== "statement").map((e) => e.k))].sort();
  const longest = longestRun(days), now = currentRun(days, todayKey);

  const byGoal = {};
  contribs.forEach((c) => { byGoal[c.goal_id] = (byGoal[c.goal_id] || 0) + Number(c.amount); });
  const done = goals.filter((g) => g.completed_at).sort((a, b) => String(b.completed_at).localeCompare(String(a.completed_at)));
  const open = goals.filter((g) => !g.completed_at && Number(g.target_amount) > 0)
    .map((g) => ({ name: g.name, emoji: g.emoji || "🫙", pct: Math.min(1, (byGoal[g.id] || 0) / Number(g.target_amount)) }))
    .sort((a, b) => b.pct - a.pct);

  // how full the little jar on the tile looks: what's in the open jars over what they're aiming for
  const openGoals = goals.filter((g) => !g.completed_at && Number(g.target_amount) > 0);
  const aim = openGoals.reduce((s, g) => s + Number(g.target_amount), 0);
  const fill = aim ? Math.min(1, openGoals.reduce((s, g) => s + (byGoal[g.id] || 0), 0) / aim) : 0;

  return {
    saved, thisMonth, fill, jars: goals.filter((g) => !g.completed_at).length,
    longest, now, week: lastWeek(days, todayKey),
    done: done.length, lastDone: done[0] ? { name: done[0].name, emoji: done[0].emoji || "🎉" } : null,
    nearest: open[0] || null,
  };
}

/** The streak tile's small line. */
export function streakLine({ longest, now }) {
  if (!longest) return "your first day starts it";
  if (now && now === longest) return now === 1 ? "day one — keep it going 💛" : "longest — and still going"; // a 1-day run may be yesterday's
  if (now) return `longest · ${plural(now, "day")} now`;
  return "your longest run";
}
