/** Our feed (A1 · classic golden hour, with a little sky): what the page shows, worked out from the entries.
 *  Pure — the page draws from this and the tests check it. Nothing here is stored. */
import { format, differenceInCalendarDays } from "date-fns";
import { dayKey, fromKey } from "./format";

/** What a statement added shows as ONE post, where its newest entry would be; everything else is one post each. */
export function toPosts(entries) {
  const out = [], groups = {};
  for (const e of entries || []) {
    if (e.source !== "statement" || !e.statement_id) { out.push({ e }); continue; }
    if (!groups[e.statement_id]) { groups[e.statement_id] = { group: true, id: "st-" + e.statement_id, entries: [] }; out.push(groups[e.statement_id]); }
    groups[e.statement_id].entries.push(e);
  }
  return out;
}
const whenOf = (p) => (p.group ? p.entries[0].happened_at : p.e.happened_at);

/** "Today" · "Yesterday" · "Thursday" (this week) · "24 November" (older; with the year when it isn't this year). */
export function dayLabel(key, todayK) {
  const d = fromKey(key), diff = differenceInCalendarDays(fromKey(todayK), d);
  if (diff === 0) return "Today";
  if (diff === 1) return "Yesterday";
  if (diff > 1 && diff < 7) return format(d, "EEEE");
  return format(d, key.slice(0, 4) === todayK.slice(0, 4) ? "d MMMM" : "d MMMM yyyy");
}

/** Posts split by calendar day in the couple's timezone, newest day first (the posts keep their order). */
export function byDay(posts, tz, now = new Date()) {
  const todayK = dayKey(now, tz), out = [];
  for (const p of posts) {
    const k = dayKey(whenOf(p), tz), last = out[out.length - 1];
    if (last && last.key === k) last.posts.push(p);
    else out.push({ key: k, label: dayLabel(k, todayK), date: format(fromKey(k), "EEE d MMM"), posts: [p] });
  }
  return out;
}

/** Today's moments, by who posted them, oldest first — the story circles. */
export function storiesOf(entries, tz, now = new Date()) {
  const todayK = dayKey(now, tz), by = {};
  for (const e of entries || []) {
    if (e.kind !== "moment" || dayKey(e.happened_at, tz) !== todayK) continue;
    (by[e.user_id] = by[e.user_id] || []).push(e);
  }
  for (const k in by) by[k].sort((a, b) => String(a.happened_at).localeCompare(String(b.happened_at)));
  return by;
}

/** What the story viewer plays when a circle is tapped: that person's moments, then the other's;
 *  it starts at the first one of theirs not watched yet (or their first, when all are watched). */
export function storyQueue(stories, tapped, other, seen = new Set()) {
  const mine = stories[tapped] || [], list = [...mine, ...(other ? stories[other] || [] : [])];
  const first = mine.find((m) => !seen.has(m.id)) || mine[0];
  return { list, start: Math.max(0, list.indexOf(first)) };
}

export const CHECKED_IN = "checked in";

/** For the "today" note: posts today (a statement's rows don't count), how many were moments, check-ins and spends.
 *  A check-in's "📸 checked in" marker is a post but not a moment — the same as the calendar and the scrapbook
 *  (Zain's decision 23, 7 Dec); it is said as its own "N check-in(s)". */
export function todayCounts(entries, tz, now = new Date()) {
  const todayK = dayKey(now, tz);
  const t = (entries || []).filter((e) => e.source !== "statement" && dayKey(e.happened_at, tz) === todayK);
  const checkins = t.filter((e) => e.kind === "moment" && e.moment_tag === CHECKED_IN).length;
  const moments = t.filter((e) => e.kind === "moment").length - checkins;
  return { posts: t.length, moments, checkins, spends: t.length - moments - checkins };
}
/** The today note's small line: "2 moments, 1 check-in, 1 spend" (only the ones there are). */
export const todayWords = (c) => [[c.moments, "moment"], [c.checkins, "check-in"], [c.spends, "spend"]]
  .filter(([k]) => k).map(([k, w]) => `${k} ${w}${k === 1 ? "" : "s"}`).join(", ");

/** "Loved by": the other person first, then you; each person once. */
export const lovedOrder = (userIds, meId) => [...new Set(userIds)].sort((a, b) => (a === meId) - (b === meId));

/** A caption longer than `max` is cut at a word and gets "… more"; a little over is left alone. */
export function clip(text, max = 64) {
  const s = String(text || "");
  if (s.length <= max + 8) return { short: s, cut: false };
  const at = s.lastIndexOf(" ", max - 6);
  return { short: s.slice(0, at > 20 ? at : max).replace(/[\s,.;:—-]+$/, ""), cut: true };
}

/** The post's own time, short, for the header: "now" · "5m" · "2h" · "yesterday" · "Thu" · "24 Nov". */
export function shortTime(ts, now = new Date()) {
  const d = new Date(ts), mins = (now - d) / 60000, days = differenceInCalendarDays(now, d);
  if (mins < 1) return "now";
  if (mins < 60) return Math.floor(mins) + "m";
  if (days === 0) return Math.floor(mins / 60) + "h";
  if (days === 1) return "yesterday";
  if (days < 7) return format(d, "EEE");
  return format(d, "d MMM");
}
/** …and spelled out, under the caption: "just now" · "5 minutes ago" · "2 hours ago" · "yesterday" · "Thursday" · "24 November". */
export function longTime(ts, now = new Date()) {
  const d = new Date(ts), mins = (now - d) / 60000, days = differenceInCalendarDays(now, d);
  const n = (v, w) => `${v} ${w}${v === 1 ? "" : "s"} ago`;
  if (mins < 1) return "just now";
  if (mins < 60) return n(Math.floor(mins), "minute");
  if (days === 0) return n(Math.floor(mins / 60), "hour");
  if (days === 1) return "yesterday";
  if (days < 7) return format(d, "EEEE");
  return format(d, "d MMMM");
}

/** A statement's carousel after its cover: one expense a slide when there are a few, pages of six when there are many. */
export function statementPages(entries, few = 8, per = 6) {
  const rows = entries || [];
  if (rows.length <= few) return rows.map((e) => [e]);
  const out = [];
  for (let i = 0; i < rows.length; i += per) out.push(rows.slice(i, i + per));
  return out;
}

/** Which watched stories to remember on this phone: the newest `cap` ids. */
export const keepSeen = (ids, cap = 300) => [...new Set(ids)].slice(-cap);
