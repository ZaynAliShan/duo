/* Our scrapbook (was Memories) — the book's contents, worked out from plain rows so it can be tested.
   A keepsake is one kept moment (entries kind="moment", except the feed's "checked in" markers) or one day of
   check-ins (the checkins table: one per person per day) shown as a photo-booth strip. The book reads forward:
   a bookplate, then every month oldest → newest, four keepsakes a page, then "the next page is waiting". */

/** what a moment looks like on the page, by its tag; anything with a photo is a polaroid */
export const KIND_BY_TAG = { "movie night": "tix", "cooked together": "rec", "little win": "win", "just us": "note", "long walk": "walk" };
export const kindOf = (m) => (m.photo_path ? "pol" : KIND_BY_TAG[m.moment_tag] || "pol");
export const CHECKED_IN = "checked in";
export const PER_PAGE = 4;

/**
 * All keepsakes, oldest first.
 * @param moments  entries rows (kind "moment") with `k` = their day key in the couple's timezone
 * @param checkins checkins rows ({ user_id, day, mood, note, photo_path })
 * @param heartsBy { [entry_id]: [{ user_id }] }
 * @param meId, today  — a partner's check-in for today stays hidden until you've posted yours (same rule as Today)
 */
export function keepsakes({ moments = [], checkins = [], heartsBy = {}, meId, today }) {
  const kept = moments.filter((m) => m.moment_tag !== CHECKED_IN)
    .slice().sort((a, b) => a.k.localeCompare(b.k) || String(a.happened_at).localeCompare(String(b.happened_at)));
  const out = [];
  const lastByTag = {}, countByTag = {};
  for (const m of kept) {
    const tag = m.moment_tag || "";
    const prev = tag ? lastByTag[tag] : null;
    countByTag[tag] = (countByTag[tag] || 0) + 1;
    out.push({
      key: "m" + m.id, kind: kindOf(m), k: m.k, at: m.happened_at, id: m.id, by: m.user_id,
      tag, emoji: m.moment_emoji || "✨", note: (m.note || "").trim(), photo: m.photo_path || null,
      hearts: (heartsBy[m.id] || []).map((h) => h.user_id),
      again: tag && prev ? { n: countByTag[tag], days: daysBetween(prev, m.k) } : null,
    });
    if (tag) lastByTag[tag] = m.k;
  }
  // hearts on a check-in live on that day's "checked in" marker in the feed
  const ciHearts = {};
  moments.filter((m) => m.moment_tag === CHECKED_IN).forEach((m) => {
    const key = m.k + "|" + m.user_id;
    ciHearts[key] = [...new Set([...(ciHearts[key] || []), ...(heartsBy[m.id] || []).map((h) => h.user_id)])];
  });
  const days = {};
  checkins.forEach((c) => { (days[c.day] = days[c.day] || []).push(c); });
  const mineToday = (days[today] || []).some((c) => c.user_id === meId);
  for (const [day, cs] of Object.entries(days)) {
    const who = cs.slice().sort((a, b) => (a.user_id === meId ? -1 : b.user_id === meId ? 1 : 0)).map((c) => ({
      user_id: c.user_id, mood: c.mood || "✓", note: (c.note || "").trim(),
      photo: c.photo_path || null,
      hidden: day === today && c.user_id !== meId && !mineToday,
    }));
    out.push({ key: "c" + day, kind: "booth", k: day, who, hearts: [...new Set(who.flatMap((w) => ciHearts[day + "|" + w.user_id] || []))] });
  }
  // a day's moments first, its check-in strip after
  return out.sort((a, b) => a.k.localeCompare(b.k) || (a.kind === "booth") - (b.kind === "booth") || String(a.at || "").localeCompare(String(b.at || "")));
}

export function daysBetween(a, b) {
  return Math.round((Date.UTC(+b.slice(0, 4), +b.slice(5, 7) - 1, +b.slice(8, 10)) - Date.UTC(+a.slice(0, 4), +a.slice(5, 7) - 1, +a.slice(8, 10))) / 864e5);
}

const MONTHS = ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"];
export const monthName = (m) => MONTHS[+m.slice(5, 7) - 1];
const nextMonth = (m) => { let y = +m.slice(0, 4), mo = +m.slice(5, 7) + 1; if (mo > 12) { mo = 1; y++; } return `${y}-${String(mo).padStart(2, "0")}`; };

/** "Sep – Nov · quiet months 🍂" for the months between two that have something; null when they're next to each other */
export function quietBetween(m, next) {
  if (!next) return null;
  const gap = [];
  for (let k = nextMonth(m); k < next; k = nextMonth(k)) gap.push(k);
  if (!gap.length) return null;
  const s = (x) => monthName(x).slice(0, 3);
  return `${s(gap[0])}${gap.length > 1 ? " – " + s(gap[gap.length - 1]) : ""} · ${gap.length > 1 ? "quiet months" : "a quiet month"} 🍂`;
}

/**
 * The pages, in order. `spread` (a laptop) pads to an even count so the last spread has a left and a right page.
 * A month page: { kind: "month", m, items, first, cont, count: { moments, days }, quiet }.
 */
export function bookPages(items, { spread = false, perPage = PER_PAGE } = {}) {
  const pages = [{ kind: "plate" }];
  const byMonth = {};
  items.forEach((x) => { (byMonth[x.k.slice(0, 7)] = byMonth[x.k.slice(0, 7)] || []).push(x); });
  const months = Object.keys(byMonth).sort();
  months.forEach((m, mi) => {
    const its = byMonth[m];
    const count = { moments: its.filter((x) => x.kind !== "booth").length, days: its.filter((x) => x.kind === "booth").length };
    for (let i = 0; i < its.length; i += perPage) {
      const last = i + perPage >= its.length;
      pages.push({ kind: "month", m, items: its.slice(i, i + perPage), first: i === 0, count, quiet: last ? quietBetween(m, months[mi + 1]) : null });
    }
  });
  pages.push({ kind: "end" });
  if (spread && pages.length % 2) pages.push({ kind: "back" });
  return pages;
}

/** the page the book opens on: the last one with something on it */
export const latestPage = (pages) => pages.reduce((best, p, i) => (p.kind === "month" ? i : best), 0);
/** the first page of a month (for the paper tabs); 0 for the bookplate */
export const pageOfMonth = (pages, m) => (m === "start" ? 0 : Math.max(0, pages.findIndex((p) => p.kind === "month" && p.m === m)));
export const monthsIn = (pages) => [...new Set(pages.filter((p) => p.kind === "month").map((p) => p.m))];
/** totals for the bookplate */
export const totals = (items) => ({ moments: items.filter((x) => x.kind !== "booth").length, days: items.filter((x) => x.kind === "booth").length });
