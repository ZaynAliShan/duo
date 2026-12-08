import { addMonths, differenceInCalendarMonths, getDaysInMonth } from "date-fns";
import { dayKey, fromKey, keyOf } from "./format";
import { onceEach, statementCards } from "./balance";

/** The Budget page's maths (../docs/plans/plan-budgeting.md §0, v3: one plan per card, cash included). Pure.
 *  Months are "YYYY-MM-01" keys (as the database stores them); days are "YYYY-MM-DD" keys in the couple's
 *  timezone. Rows already carry their day as `k`, as on Spending.
 *
 *  months:   [{ account_id, month, total }]                                   ← budget_months
 *  lines:    [{ id, account_id, month, kind: 'category'|'goal', category_id, goal_id, name, emoji, amount, moved }]
 *  entries:  [{ kind, k, amount, category_id, account_id }]   only kind 'expense' counts; office is another table
 *  contribs: [{ goal_id, k, amount, account_id }]             k = the day it was put in
 *
 *  A card's plan counts only what was paid with that card, and only money put in a jar from that card. */

const n = (x) => Number(x) || 0;
const whole = (x) => Math.round(n(x));

/** "2026-12-04" or "2026-12" → "2026-12-01" */
export const monthOf = (k) => String(k).slice(0, 7) + "-01";
export const inMonth = (month, k) => !!k && String(k).startsWith(String(month).slice(0, 7));
export const shiftMonth = (month, by) => keyOf(addMonths(fromKey(monthOf(month)), by));

/** "category:<id>" · "goal:<id>" — a line whose category or jar was deleted keys on its own id instead */
const lineKey = (l) => (lineIdOf(l) ? `${l.kind}:${lineIdOf(l)}` : `line:${l.id}`);
const lineIdOf = (l) => (l.kind === "category" ? l.category_id : l.goal_id) || null;

/** The plan for `month`: its own rows when it has them, else the newest earlier month's plan carried forward
 *  (amounts only — a cover stays in its month). What isn't carried: a category archived (or gone) by now, a jar
 *  that's gone, and a jar that's full — full by now for the current month, full before the month began for an older
 *  one. The same rules the database uses when a month's first change copies the plan in (budget_open).
 *  Returns { month, own, from, total, account_id, lines: [{ key, kind, id, name, emoji, amount, moved, plan }] }.
 *  `from` is the month the plan came from (null when there is no plan at all). */
export function planFor(accountId, month, { months = [], lines = [], categories = [], goals = [] } = {}, today, tz) {
  month = monthOf(month);
  months = months.filter((m) => m.account_id === accountId);
  lines = lines.filter((l) => l.account_id === accountId);
  const own = months.find((m) => monthOf(m.month) === month);
  const src = own || [...months].filter((m) => monthOf(m.month) < month).sort((a, b) => monthOf(b.month).localeCompare(monthOf(a.month)))[0];
  if (!src) return { account_id: accountId, month, own: false, from: null, total: null, lines: [] };
  const from = monthOf(src.month);
  const cat = new Map(categories.map((c) => [c.id, c])), goal = new Map(goals.map((g) => [g.id, g]));
  const current = today && monthOf(today) === month;
  const fullBefore = (g) => {
    if (!g.completed_at) return false;
    if (current || !today) return true;
    return dayKey(g.completed_at, tz) < month;
  };
  const keep = (l) => {
    if (own) return true;
    if (!(n(l.amount) > 0)) return false;
    if (l.kind === "category") { const c = cat.get(l.category_id); return !!c && (!c.archived || !current); }
    const g = goal.get(l.goal_id); return !!g && !fullBefore(g);
  };
  const out = lines.filter((l) => monthOf(l.month) === from && keep(l)).map((l) => {
    const live = l.kind === "category" ? cat.get(l.category_id) : goal.get(l.goal_id);
    const moved = own ? whole(l.moved) : 0;
    return { key: lineKey(l), kind: l.kind, id: lineIdOf(l), name: live?.name ?? l.name, emoji: live?.emoji ?? l.emoji, amount: whole(l.amount), moved, plan: whole(l.amount) + moved };
  });
  return { account_id: accountId, month, own: !!own, from, total: src.total == null ? null : whole(src.total), lines: out };
}

/** What came into the picked card in `month`: income logged on it, plus money moved into it from another of your
 *  accounts. Money moved out isn't taken off. A transfer that two statements both saved (one from each side) is
 *  counted once: same accounts, same amount, within 3 days, from two different statements.
 *  rows = { income: [{ account_id, amount, received_on }], moves: [{ kind, from_account, to_account, amount, moved_on, statement_id }],
 *          statements?: [{ id, account_id }] (with them, only copies from two different cards' statements are twins) }
 *  Returns { total, income, movedIn } — or null when no card is picked. */
export function cameIn(month, rows, accountId) {
  if (!accountId) return null;
  let income = 0;
  for (const i of rows.income || []) if (i.account_id === accountId && inMonth(month, i.received_on)) income += n(i.amount);
  const moves = (rows.moves || []).filter((m) => m.to_account === accountId && m.from_account && (m.kind === "transfer" || m.kind === "cash_out") && inMonth(month, m.moved_on))
    .sort((a, b) => a.moved_on.localeCompare(b.moved_on));
  const movedIn = onceEach(moves, undefined, rows.statements ? statementCards(rows.statements) : null).reduce((s, m) => s + n(m.amount), 0);
  // a refund paid back onto the card is money in as well (the audit, 8 Dec)
  let refund = 0;
  for (const m of rows.moves || []) if (m.kind === "refund" && m.to_account === accountId && inMonth(month, m.moved_on)) refund += n(m.amount);
  return { total: r2(income + movedIn + refund), income: r2(income), movedIn: r2(movedIn), refund: r2(refund) };
}

/** What else left the picked card in `month`, besides General spending: Office items paid with it, and money moved
 *  out of it (to another card, to cash, or sent away; a transfer two statements both saved counts once). The money
 *  was in the account when the month began, so the ceiling adds it back (Zain, 6 Dec).
 *  Jar money isn't here: the Wallet never takes it off the card's balance, so it is still inside "what's in it now".
 *  rows = { office: [{ account_id, amount, spent_on }], moves: [{ from_account, to_account, amount, moved_on, statement_id }] }
 *  → { office, movedOut, total } */
export function paidOut(month, rows, accountId) {
  let office = 0;
  for (const o of rows?.office || []) if (o.account_id === accountId && inMonth(month, o.spent_on)) office += n(o.amount);
  const out = (rows?.moves || []).filter((m) => m.from_account === accountId && inMonth(month, m.moved_on));
  const movedOut = onceEach(out, undefined, rows?.statements ? statementCards(rows.statements) : null).reduce((s, m) => s + n(m.amount), 0);
  return { office: r2(office), movedOut: r2(movedOut), total: r2(office + movedOut) };
}
const r2 = (x) => Math.round(x * 100) / 100;

/** General spending in `month` (paid with `accountId`, when given): { total, byCategory: { [id|'none']: amount } } */
export function spentBy(month, entries, accountId) {
  const by = {}; let total = 0;
  for (const e of entries || []) {
    if (e.kind !== "expense" || !inMonth(month, e.k) || (accountId !== undefined && e.account_id !== accountId)) continue;
    const id = e.category_id || "none";
    by[id] = (by[id] || 0) + n(e.amount); total += n(e.amount);
  }
  return { total, byCategory: by };
}

/** What went into jars in `month` (from `accountId`, when given): { total, byGoal: { [id]: amount } } */
export function savedBy(month, contribs, accountId) {
  const by = {}; let total = 0;
  for (const c of contribs || []) {
    if (!inMonth(month, c.k) || (accountId !== undefined && c.account_id !== accountId)) continue;
    by[c.goal_id] = (by[c.goal_id] || 0) + n(c.amount); total += n(c.amount);
  }
  return { total, byGoal: by };
}

/** Everything the page shows for a month, from its plan and what happened.
 *  everyday: [{ key, kind, id, name, emoji, plan, done, left, past }]   done = spent; left/past never below zero
 *  savings:  [{ …, done, left, extra }]                                 done = put in; extra = more than planned
 *  notInPlan: { total, rows: [{ id (category id, or null for no category), amount, plannable }] }, biggest first
 *  planned = what the lines add up to · unplanned = total − planned (below zero = planned more than you have)
 *  left = total − all spent − all put in jars (null while the total isn't set)
 *  everydayLeft = what's left in the everyday piles together
 *  `categories` tells which unplanned categories can still be given a plan (they exist and aren't archived). */
export function picture(plan, spent, saved, categories = []) {
  const live = new Set(categories.filter((c) => !c.archived).map((c) => c.id));
  const everyday = [], savings = [];
  for (const l of plan.lines) {
    if (l.kind === "category") {
      const done = n(spent.byCategory[l.id]);
      everyday.push({ ...l, done, left: Math.max(0, l.plan - done), past: Math.max(0, done - l.plan) });
    } else {
      const done = n(saved.byGoal[l.id]);
      savings.push({ ...l, done, left: Math.max(0, l.plan - done), extra: Math.max(0, done - l.plan) });
    }
  }
  const planned = plan.lines.reduce((s, l) => s + l.plan, 0);
  const inPlan = new Set(everyday.map((l) => l.id));
  const rows = Object.entries(spent.byCategory).filter(([id]) => !inPlan.has(id))
    .map(([id, amount]) => ({ id: id === "none" ? null : id, amount, plannable: id !== "none" && live.has(id) }))
    .filter((r) => r.amount > 0)
    .sort((a, b) => b.amount - a.amount || String(a.id).localeCompare(String(b.id)));
  const total = plan.total;
  return {
    month: plan.month, total, planned,
    unplanned: total == null ? null : total - planned,
    everyday, savings,
    notInPlan: { total: rows.reduce((s, r) => s + r.amount, 0), rows },
    spent: spent.total, saved: saved.total,
    left: total == null ? null : total - spent.total - saved.total,
    everydayPlanned: everyday.reduce((s, l) => s + l.plan, 0),
    everydayLeft: everyday.reduce((s, l) => s + l.left, 0),
  };
}

/** How far through `month` today is. days = days in the month; day = today's date in it; toGo = days left
 *  counting today (0 once the month is over); share = how much of the month has passed by the end of today. */
export function paceOf(today, month) {
  month = monthOf(month);
  const days = getDaysInMonth(fromKey(month));
  if (monthOf(today) < month) return { days, day: 0, toGo: days, share: 0 };
  if (monthOf(today) > month) return { days, day: days, toGo: 0, share: 1 };
  const day = Number(today.slice(8, 10));
  return { days, day, toGo: days - day + 1, share: day / days };
}

/** "about Rs 1,800 a day for everyday things": shown only while there's a day to go and something left. */
export function perDay(pic, pace) {
  if (!pace.toGo || !(pic.everydayLeft > 0)) return null;
  return Math.floor(pic.everydayLeft / pace.toGo);
}

const nice = (x) => (x >= 1000 ? Math.round(x / 100) * 100 : Math.round(x));

/** One-tap amounts for a pile's sheet — only the ones Duo has data for, each once.
 *  history: { lastPlan, past: [amounts for the months before, newest first, only months you've been using Duo],
 *             goal: { target_amount, target_date }, savedSoFar }  (the last two for a jar with a date)
 *  Returns [{ key: 'last-plan'|'last-month'|'usual'|'need', amount }]. */
export function suggestionsFor(month, history = {}) {
  const out = [], seen = new Set();
  const add = (key, amount) => { amount = Math.round(amount); if (amount > 0 && !seen.has(amount)) { seen.add(amount); out.push({ key, amount }); } };
  if (history.lastPlan) add("last-plan", n(history.lastPlan));
  const past = (history.past || []).slice(0, 3).map(n);
  if (past.length) add("last-month", past[0]);
  if (past.length >= 2) add("usual", nice(past.reduce((s, x) => s + x, 0) / past.length));
  const g = history.goal;
  if (g && g.target_date) {
    const months = differenceInCalendarMonths(fromKey(monthOf(g.target_date)), fromKey(monthOf(month))) + 1;
    const need = n(g.target_amount) - n(history.savedSoFar);
    if (months >= 1 && need > 0) add("need", Math.ceil(need / months));
  }
  return out;
}

/** "cover it from another pile": the piles with at least `need` of room (plan not yet used), biggest first,
 *  then "not planned yet" when it has enough. `except` is the key of the pile being covered.
 *  Returns [{ key, kind, id, name, emoji, room }] — kind null and key 'unplanned' for "not planned yet". */
export function coverOptions(pic, need, except) {
  const piles = [...pic.everyday, ...pic.savings]
    .filter((l) => l.key !== except && l.left >= need)
    .map((l) => ({ key: l.key, kind: l.kind, id: l.id, name: l.name, emoji: l.emoji, room: l.left }))
    .sort((a, b) => b.room - a.room || a.name.localeCompare(b.name));
  if (pic.unplanned != null && pic.unplanned >= need) piles.push({ key: "unplanned", kind: null, id: null, name: "not planned yet", emoji: "", room: pic.unplanned });
  return piles;
}

/** The "saved together" part of a finished month that has a plan: the everyday piles as a whole, planned minus
 *  everything spent (planned or not), never below zero. Going over in one category eats into another's room. */
export const underPlan = (pic) => Math.max(0, pic.everydayPlanned - pic.spent);

/** One form for every jar label on the page, decided by the longest (plan §6), so a shelf never mixes "Rs 10.6M"
 *  with "Rs 5,100,000" and nothing wraps. amt: full up to "Rs 999,999", tight (a little smaller) up to
 *  "Rs 9,999,999", then short ("Rs 10.6M"). of (the small line, e.g. "left of 20,000"): full up to 15 letters, then short.
 *  amounts: the big numbers; smalls: [word, number] pairs. */
export function labelFit(amounts, smalls) {
  const a = Math.max(0, ...amounts.map((x) => ("Rs " + Math.round(n(x)).toLocaleString("en-PK")).length));
  const o = Math.max(0, ...smalls.map(([w, x]) => `${w} ${Math.round(n(x)).toLocaleString("en-PK")}`.length));
  return { amt: a <= 10 ? "full" : a <= 12 ? "tight" : "short", of: o <= 15 ? "full" : "short" };
}

/** The cards Budget shows, in order: yours first, then your partner's; within each, cards before cash, then the
 *  order they sit in the wallet. Archived ones are left out. The first one is what you see on a first visit. */
export function budgetCards(accounts = [], meId) {
  const rank = (a) => [a.owner_id === meId ? 0 : 1, a.kind === "cash" ? 1 : 0, a.sort ?? 0, String(a.created_at || "")];
  return accounts.filter((a) => !a.archived).sort((a, b) => {
    const x = rank(a), y = rank(b);
    for (let i = 0; i < x.length; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1;
    return 0;
  });
}

/** The months you can pick for a card, newest first: this month, and every month back to the card's first plan. */
export function monthsFor(accountId, months = [], today) {
  const now = monthOf(today);
  const first = months.filter((m) => m.account_id === accountId).map((m) => monthOf(m.month)).sort()[0];
  const out = [];
  for (let m = now; ; m = shiftMonth(m, -1)) { out.push(m); if (!first || m <= first || out.length >= 36) break; }
  return out;
}

/** General expenses in `month` that say nothing about what paid: { total, rows } — they count in no card's plan. */
export function untagged(month, entries = []) {
  const rows = entries.filter((e) => e.kind === "expense" && !e.account_id && inMonth(month, e.k));
  return { total: rows.reduce((s, e) => s + n(e.amount), 0), rows };
}

/** The most a card can have to plan this month: what's in the account now (Duo's estimate, as the Wallet shows it)
 *  plus what has already left it this month — General and Office paid with it, and money moved out (paidOut) —
 *  that money was in the account when the month began.
 *  null = no ceiling: cash, or a card whose balance Duo doesn't know. */
export function ceilingFor(card, balance, paidThisMonth = 0) {
  if (!card || card.kind === "cash" || balance == null) return null;
  return Math.max(0, Math.floor(n(balance) + n(paidThisMonth)));
}

/** One category's plan for `month`, every card added up — like "spent" on Spending, which counts every card.
 *  A removed (archived) card counts too, with the plan it had that month (a month's plan is often carried from an
 *  earlier one: Budget copies it only on the first change). The one exception is the current month: a card removed
 *  now has no plan going on, unless it was changed this month before it went. (Duo doesn't keep when a card was
 *  removed, so a past month after its removal still shows its carried plan.) */
export function planOfCategory(catId, month, accounts = [], data = {}, today, tz) {
  let plan = 0;
  for (const card of accounts) {
    const p = planFor(card.id, month, data, today, tz);
    if (card.archived && !p.own && today && monthOf(month) >= monthOf(today)) continue;
    for (const l of p.lines) if (l.kind === "category" && l.id === catId) plan += l.plan;
  }
  return plan;
}

/** What's left to give a pile on this card: the money to plan minus every other pile's plan (null = no total yet). */
export function roomFor(pic, key) {
  if (pic.total == null) return null;
  const others = [...pic.everyday, ...pic.savings].filter((l) => l.key !== key).reduce((s, l) => s + l.plan, 0);
  return Math.max(0, pic.total - others);
}
