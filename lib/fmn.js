/** Forget-me-nots as "the house menu": a chalkboard of the little things about each of you.
 *  Pure helpers only — the page (app/(app)/notes/page.jsx) does the drawing. */

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const mon = (s) => MONTHS.indexOf(String(s).slice(0, 3).toLowerCase());

/** Day and month out of whatever someone typed: "14 Mar", "March 14", "14 March 1998", "14/03", "1998-03-14". */
export function parseDayMonth(text) {
  const t = String(text || "").trim();
  let m;
  if ((m = /\b(\d{4})-(\d{1,2})-(\d{1,2})\b/.exec(t))) return ok(+m[3], +m[2] - 1);
  if ((m = /\b(\d{1,2})(?:st|nd|rd|th)?\s+(?:of\s+)?([a-z]{3,})/i.exec(t)) && mon(m[2]) >= 0) return ok(+m[1], mon(m[2]));
  if ((m = /\b([a-z]{3,})\.?\s+(\d{1,2})(?:st|nd|rd|th)?\b/i.exec(t)) && mon(m[1]) >= 0) return ok(+m[2], mon(m[1]));
  if ((m = /\b(\d{1,2})[/.](\d{1,2})(?:[/.]\d{2,4})?\b/.exec(t))) return ok(+m[1], +m[2] - 1); // day first, the way it's written here
  return null;
}
function ok(day, month) {
  if (month < 0 || month > 11 || day < 1 || day > new Date(2024, month + 1, 0).getDate()) return null;
  return { day, month };
}

/** Days until the next time this date comes round (0 = today). null when it isn't a date. 29 Feb waits for a leap year's 28th. */
export function daysUntil(text, now = new Date()) {
  const dm = parseDayMonth(text);
  if (!dm) return null;
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  const on = (y) => new Date(y, dm.month, Math.min(dm.day, new Date(y, dm.month + 1, 0).getDate()));
  let d = on(today.getFullYear());
  if (d < today) d = on(today.getFullYear() + 1);
  return Math.round((d - today) / 864e5);
}

/** The little line under a date on the board, or null. `soon` = within a month (gets the chalk circle). */
export function countdown(fact, now = new Date()) {
  if (fact?.section !== "dates" || !fact.value) return null;
  const d = daysUntil(fact.value, now);
  if (d == null) return null;
  if (d === 0) return { days: 0, soon: true, text: "today! 🎉" };
  if (d === 1) return { days: 1, soon: true, text: "tomorrow! ✦" };
  if (d <= 30) return { days: d, soon: true, text: `soon! ${d} days ✦` };
  return { days: d, soon: false, text: `${d} days to go` };
}

/** Allergies get their own boxed "allergy notice" on the board instead of a menu line. */
export const isAllergy = (f) => /allerg/i.test(f?.label || "");

/** A value short enough to sit at the end of the dotted line, like a price; longer ones go on the line below. */
export const fitsOnLine = (v) => !!v && v.length <= 14 && !/\n/.test(v);

/** Menu headings for the three sections the table already has. */
export const MENU = [
  { key: "favs", title: "The usual" },
  { key: "dates", title: "Never forget" },
  { key: "other", title: "Good to know" },
];

/** The question on a face-down card in "quiz me": "Hamna's coffee/tea order?", "our song?". */
export function quizQuestion(fact, name) {
  const label = (fact.label || "this").trim();
  if (!name) return /^our\s/i.test(label) ? label.replace(/^our/i, "Our") + "?" : `Our ${label.toLowerCase()}?`;
  return `${name}'s ${label.toLowerCase()}?`;
}

/** Quiz score line. Kind whatever the count. */
export function quizLine(checked, total, name) {
  if (!total) return "";
  if (!checked) return "guess out loud, then tap to check ✦";
  if (checked < total) return `${checked} of ${total} checked ✦`;
  return name ? `all ${total} — you know ${name} so well 💛` : `all ${total} — you two know you two 💛`;
}

/** Up to three "today's special" lines for the corkboard card: things you remembered about your person and about
 *  the two of you (a date coming up first), never things about yourself. A different start each day. */
export function specials(facts, partner, now = new Date()) {
  const mine = (facts || []).filter((f) => f.value && (f.about_profile_id === null || (partner && f.about_profile_id === partner.id)));
  const name = (f) => (f.about_profile_id ? partner.display_name : null);
  const line = (f) => {
    const cd = countdown(f, now);
    if (cd) return name(f) ? `${f.emoji} ${name(f)}'s ${f.label.toLowerCase()} · ${cd.days === 1 ? "tomorrow" : cd.days ? `in ${cd.days} days` : "today! 🎉"}` : `${f.emoji} ${f.label.toLowerCase().replace(/^./, (c) => c.toUpperCase())} · ${cd.days === 1 ? "tomorrow" : cd.days ? `in ${cd.days} days` : "today! 🎉"}`;
    return name(f) ? `${f.emoji} ${name(f)}'s ${f.label.toLowerCase()}: ${f.value}` : `${f.emoji} ${f.label}: ${f.value}`;
  };
  const dates = mine.filter((f) => countdown(f, now)?.soon).sort((a, b) => countdown(a, now).days - countdown(b, now).days);
  const rest = mine.filter((f) => !dates.includes(f)).sort((a, b) => String(a.id).localeCompare(String(b.id)));
  const day = Math.floor(now.getTime() / 864e5);
  const turned = rest.length ? [...rest.slice(day % rest.length), ...rest.slice(0, day % rest.length)] : [];
  return [...dates, ...turned].slice(0, 3).map(line);
}
