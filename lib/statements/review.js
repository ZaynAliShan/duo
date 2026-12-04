import { addDays, differenceInCalendarDays, format } from "date-fns";
import { norm, isHolder, round2 } from "./layout.js";

/** Turning a read statement into a review, and a review into what gets saved.
 *  Rules (money plan §5 flow 3, §7): a line you already logged matches on amount within Rs 1 and date within 3 days,
 *  nearest first, one to one; a bank charge rides with its payment; lines with a real name are one choice per name;
 *  a transfer to your own name starts as "moved to my own account", an ATM withdrawal as cash; everything else
 *  starts as the card's usual kind (Office on a card you use for office) and can be changed.
 *  A near miss — within 10% and a week of something you logged, or the same as something your partner logged with no
 *  card — is never matched or added by itself: it is asked about ("same one?"), and saving waits for the answer. */

const day = (k) => new Date(k + "T12:00:00");
const gap = (a, b) => Math.abs(differenceInCalendarDays(day(a), day(b)));
export const shiftDay = (k, n) => format(addDays(day(k), n), "yyyy-MM-dd");
/** "Food Panda" and "Foodpanda" are the same shop */
export const patternOf = (name) => (name ? norm(name).replace(/ /g, "").slice(0, 80) || null : null);
export const fingerprint = (l) => `${l.date}|${l.amount}|${l.dir}|${(l.desc || "").slice(0, 24)}`;

/** The rows a statement could match: yours, from a few days around the period, not already on a statement. */
export function candidates(rows, acct, cashIds) {
  const onThis = (a) => a === acct.id || a == null || cashIds.includes(a);
  const out = [], inn = [];
  for (const e of rows.entries || []) if (e.kind === "expense" && !e.statement_id && onThis(e.account_id)) out.push({ table: "entries", id: e.id, amount: Number(e.amount), day: e.day, row: e, moves: e.account_id !== acct.id });
  for (const o of rows.office || []) if (!o.statement_id && onThis(o.account_id)) out.push({ table: "office_expenses", id: o.id, amount: Number(o.amount), day: o.spent_on, row: o, moves: o.account_id !== acct.id });
  for (const m of rows.moves || []) if (!m.statement_id) {
    if (m.from_account === acct.id) out.push({ table: "account_moves", id: m.id, amount: Number(m.amount), day: m.moved_on, row: m });
    if (m.to_account === acct.id) inn.push({ table: "account_moves", id: m.id, amount: Number(m.amount), day: m.moved_on, row: m });
  }
  for (const i of rows.income || []) if (!i.statement_id && i.account_id === acct.id) inn.push({ table: "income", id: i.id, amount: Number(i.amount), day: i.received_on, row: i });
  return { out, inn };
}

/** One to one, best pairs first: closest date, then closest amount. A line may match its amount alone or with its charges. */
export function matchLines(lines, cands) {
  const pairs = [];
  lines.forEach((l, li) => {
    if (l.kind === "charge" && l.chargeOf != null) return;
    const pool = l.dir === "out" ? cands.out : cands.inn;
    pool.forEach((c, ci) => {
      const dd = Math.min(gap(c.day, l.txnDate || l.date), gap(c.day, l.date));
      if (dd > 3) return;
      const da = Math.min(Math.abs(c.amount - l.amount), Math.abs(c.amount - l.total));
      if (da > 1) return;
      pairs.push({ li, ci, dd, da });
    });
  });
  pairs.sort((a, b) => a.dd - b.dd || a.da - b.da);
  const usedL = new Set(), usedC = new Set(), out = [];
  for (const p of pairs) {
    if (usedL.has(p.li) || usedC.has(p.ci + (lines[p.li].dir === "out" ? "o" : "i"))) continue;
    usedL.add(p.li); usedC.add(p.ci + (lines[p.li].dir === "out" ? "o" : "i"));
    out.push({ li: p.li, cand: (lines[p.li].dir === "out" ? cands.out : cands.inn)[p.ci] });
  }
  return out;
}

/** How near a line must be to something logged for Duo to ask "same one?" (anything closer was matched already). */
export const NEAR = { days: 7, share: 0.1 };

/** Lines that look like something already logged: one to one, closest date first, then closest amount, yours before
 *  your partner's. `pools` = { out, inn } of candidates no line has matched. → [{ li, cand }] (li = the line's index) */
export function nearLines(lines, pools) {
  const pairs = [];
  for (const l of lines) {
    if (l.kind === "charge" && l.chargeOf != null) continue;
    const full = l.total ?? l.amount;
    (l.dir === "out" ? pools.out : pools.inn).forEach((c, ci) => {
      const dd = Math.min(gap(c.day, l.txnDate || l.date), gap(c.day, l.date));
      if (dd > NEAR.days) return;
      const da = Math.min(Math.abs(c.amount - l.amount), Math.abs(c.amount - full));
      if (da > Math.max(1, NEAR.share * full)) return;
      pairs.push({ li: l.i, ci, dir: l.dir, dd, da, theirs: c.theirs ? 1 : 0 });
    });
  }
  pairs.sort((a, b) => a.dd - b.dd || a.da - b.da || a.theirs - b.theirs);
  const usedL = new Set(), usedC = new Set(), out = [];
  for (const p of pairs) {
    if (usedL.has(p.li) || usedC.has(p.dir + p.ci)) continue;
    usedL.add(p.li); usedC.add(p.dir + p.ci);
    out.push({ li: p.li, cand: (p.dir === "out" ? pools.out : pools.inn)[p.ci] });
  }
  return out;
}

/** Office or General: what this card is usually used for (by what's logged on it), and only if you log office at all. */
export function usualKind(acct, rows, officeOn) {
  if (!officeOn) return "general";
  const office = (rows.office || []).filter((o) => o.account_id === acct.id).length;
  const general = (rows.entries || []).filter((e) => e.kind === "expense" && e.account_id === acct.id).length;
  return office > general ? "office" : "general";
}

/** The review: { matched, items, onlyInDuo, usual } — items are what you decide (one per name, bare lines alone).
 *  An item with `near` is a "same one?" question: `near` is the row it looks like (yours, or your partner's with
 *  `theirs: true`) and `start` is what it becomes if you say it's a different payment.
 *  `rows.theirs` = your partner's expenses with no card: [{ id, amount, day, category_id, note }]. */
export function buildReview(st, { acct, rows, myAccounts, rules = [], officeOn = false }) {
  const cashIds = myAccounts.filter((a) => a.kind === "cash").map((a) => a.id);
  const cash = myAccounts.find((a) => a.kind === "cash") || null;
  const others = myAccounts.filter((a) => a.id !== acct.id && a.kind !== "cash" && a.tracked);
  const lines = st.lines.map((l, i) => ({ ...l, i, total: l.amount }));
  for (const l of lines) if (l.kind === "charge" && l.chargeOf != null) lines[l.chargeOf].total = round2(lines[l.chargeOf].total + l.amount);
  const usual = usualKind(acct, rows, officeOn);
  const ruleOf = (p) => (p ? rules.find((r) => r.pattern === p) : null);

  const cands = candidates(rows, acct, cashIds);
  const matches = matchLines(lines, cands);
  const matchedIdx = new Set(matches.map((m) => m.li));
  const matched = matches.map((m) => ({ line: lines[m.li], ...m.cand })).sort((a, b) => a.line.date.localeCompare(b.line.date));
  // what's left over on both sides: anything close is a question, never a guess
  const taken = new Set(matches.map((m) => m.cand.table + m.cand.id));
  const free = (c) => !taken.has(c.table + c.id);
  const theirs = (rows.theirs || []).map((e) => ({ table: "entries", id: e.id, amount: Number(e.amount), day: e.day, row: e, theirs: true }));
  const nearOf = new Map(nearLines(lines.filter((l) => !matchedIdx.has(l.i)), { out: [...cands.out.filter(free), ...theirs], inn: cands.inn.filter(free) }).map((n) => [n.li, n.cand]));

  const items = [], byName = {};
  for (const l of lines) {
    if (matchedIdx.has(l.i) || (l.kind === "charge" && l.chargeOf != null)) continue;
    const own = isHolder(l.payee, st.holder);
    const pattern = own ? null : patternOf(l.payee);
    if (nearOf.has(l.i)) { // asked on its own, never folded into its name's row; what you once said about the name still sets its start
      items.push({ key: "l" + l.i, lines: [l], name: l.payee || bareName(l), dir: l.dir, pattern: null, known: l.kind === "atm" ? null : pattern, own, atm: l.kind === "atm", near: nearOf.get(l.i) });
      continue;
    }
    if (pattern && l.kind !== "atm") {
      const k = l.dir + ":" + pattern;
      if (byName[k]) { byName[k].lines.push(l); continue; }
      byName[k] = { key: "n" + k, lines: [l], name: l.payee, dir: l.dir, pattern, own: false };
      items.push(byName[k]); continue;
    }
    items.push({ key: "l" + l.i, lines: [l], name: l.payee || bareName(l), dir: l.dir, pattern: null, own, atm: l.kind === "atm" });
  }
  for (const x of items) {
    x.amount = round2(x.lines.reduce((s, l) => s + l.total, 0));
    x.date = x.lines[0].date;
    const rule = ruleOf(x.pattern || x.known);
    x.start = rule ? { t: rule.answer, cat: rule.category_id || null, to: rule.to_account || null, remembered: true }
      : x.dir === "in" ? (x.own ? { t: "from", to: others[0]?.id || null } : { t: "income" })
      : x.atm ? { t: "mine", to: cash?.id || null }
      : x.own ? { t: "mine", to: others[0]?.id || null }
      : { t: usual, cat: null };
  }
  items.sort((a, b) => a.date.localeCompare(b.date) || b.amount - a.amount);

  // logged on this card in the period, but the bank doesn't show it (its last 3 days may still be pending)
  const end = st.periodEnd ? shiftDay(st.periodEnd, -3) : null;
  const usedIds = new Set(matched.map((m) => m.table + m.id));
  const inPeriod = (d) => (!st.periodStart || d >= st.periodStart) && (!end || d <= end);
  const onlyInDuo = [
    ...(rows.entries || []).filter((e) => e.kind === "expense" && e.account_id === acct.id && !e.statement_id && inPeriod(e.day) && !usedIds.has("entries" + e.id)).map((e) => ({ table: "entries", row: e, amount: Number(e.amount), day: e.day })),
    ...(rows.office || []).filter((o) => o.account_id === acct.id && !o.statement_id && inPeriod(o.spent_on) && !usedIds.has("office_expenses" + o.id)).map((o) => ({ table: "office_expenses", row: o, amount: Number(o.amount), day: o.spent_on })),
  ].sort((a, b) => a.day.localeCompare(b.day));
  return { matched, items, onlyInDuo, usual };
}

/** A review with your answers applied: { same, open, items, onlyInDuo }.
 *  same = near misses you said are the one already logged · open = near misses still waiting for an answer ·
 *  items = everything that will be decided the usual way (near misses you called a different payment included) ·
 *  onlyInDuo = without the rows now claimed by `same`. */
export function settle(review, answers = {}) {
  const same = [], open = [], items = [];
  for (const x of review.items) {
    const a = answers[x.key];
    if (!x.near) items.push(x);
    else if (!a) open.push(x);
    else if (a.t === "same") same.push(x);
    else items.push(x);
  }
  const claimed = new Set(same.filter((x) => !x.near.theirs).map((x) => x.near.table + x.near.id));
  return { same, open, items, onlyInDuo: review.onlyInDuo.filter((o) => !claimed.has(o.table + o.row.id)) };
}
/** The answer in force for an item: yours, else its start. "Same one" only counts while the row it meant is still there. */
export const answerFor = (x, answers = {}) => { const a = answers[x.key]; return a && (a.t !== "same" || x.near) ? a : x.start; };
/** What your own entry becomes when you say "same one": the bank's amount (an expense with its bank charges; whole rupees for General). */
export const bankAmount = (x) => { const l = x.lines[0], c = x.near; return c.table === "entries" ? Math.max(1, Math.round(l.total)) : c.table === "office_expenses" ? round2(l.total) : round2(l.amount); };

function bareName(l) {
  if (l.kind === "atm") return "Cash from an ATM";
  if (l.kind === "card") return "Card payment (no name)";
  if (l.kind === "online") return "Online payment (no name)";
  if (l.kind === "charge") return "Bank charge";
  if (l.kind === "bill") return "Bill payment";
  return l.dir === "in" ? "Money in (no name)" : "Bank transfer (no name)";
}

/** Everything to save, for apply_statement(). `answers` = { [item.key]: { t, cat?, to? } } (unset = the item's start;
 *  { t: "same" } on a near miss = it's the row already logged — the page doesn't save while a near miss is unanswered);
 *  `noonOf(day)` stamps an expense at noon in the couple's timezone; `otherCat` is the "Other" category for General without one. */
export function payloadOf(st, review, answers, { acct, bank, noonOf, otherCat, accounts }) {
  const p = { account_id: acct.id, format: bank, tail: st.accountTail || null, period_start: st.periodStart, period_end: st.periodEnd || st.lines.at(-1)?.date,
    opening: st.opening, closing: st.closing, matched: review.matched.map((m) => ({ table: m.table, id: m.id })),
    entries: [], office: [], income: [], moves: [], rules: [], ignored: [],
    // the bank's name for each row you logged that this statement matched — saved after it by set_bank_names(),
    // so the Wallet's latest lines show the bank's line for it (apply_statement() itself ignores this key)
    names: review.matched.map((m) => ({ table: m.table, id: m.id, name: (m.line.payee || bareName(m.line) || "").slice(0, 60) })) };
  const acctOf = (id) => accounts.find((a) => a.id === id) || null;
  for (const x of review.items) {
    const a = answerFor(x, answers);
    if (x.near && a.t === "same") {
      // the one already logged: your partner's stays as it is and nothing is added; yours is linked and takes the bank's amount
      if (x.near.theirs) p.ignored.push(fingerprint(x.lines[0]));
      else { const amt = bankAmount(x); p.matched.push({ table: x.near.table, id: x.near.id, ...(Math.abs(amt - x.near.amount) > 0.004 ? { amount: amt } : {}) }); p.names.push({ table: x.near.table, id: x.near.id, name: (x.name || "").slice(0, 60) }); }
      continue;
    }
    for (const l of x.lines) {
      const d = l.txnDate || l.date, amt = l.total;
      if (a.t === "office") p.office.push({ item: x.name, amount: amt, spent_on: d });
      else if (a.t === "general") p.entries.push({ amount: amt, category_id: a.cat || otherCat || null, note: x.name.slice(0, 60), happened_at: noonOf(d) });
      else if (a.t === "mine") { const to = acctOf(a.to); p.moves.push({ kind: to?.kind === "cash" ? "cash_out" : "transfer", to_account: to?.id || null, amount: amt, moved_on: d, note: x.name }); }
      else if (a.t === "sent") p.moves.push({ kind: "sent", amount: amt, moved_on: d, note: x.name });
      else if (a.t === "income") p.income.push({ amount: amt, source_label: "Income", received_on: d, note: x.name });
      else if (a.t === "from") p.moves.push({ kind: "transfer", from_account: a.to || null, to_account: acct.id, amount: amt, moved_on: d, note: x.name });
      else if (a.t === "refund") p.moves.push({ kind: "refund", to_account: acct.id, amount: amt, moved_on: d, note: x.name });
      else p.ignored.push(fingerprint(l));
    }
    // a name you answered is remembered for next time
    if (x.pattern && answers[x.key] && a.t !== "same") p.rules.push({ pattern: x.pattern, answer: a.t, category_id: a.cat || null, to_account: a.to || null });
  }
  // a move "from my own account" with no account picked can't be saved as a move — it stays income
  p.moves = p.moves.filter((m) => { if (m.kind === "transfer" && !m.from_account && m.to_account === acct.id) { p.income.push({ amount: m.amount, source_label: "Income", received_on: m.moved_on, note: m.note }); return false; } return true; });
  // moved out to an account Duo doesn't know: the money still left this card
  p.moves = p.moves.map((m) => (m.kind === "transfer" && !m.to_account ? { ...m, kind: "sent" } : m));
  return p;
}

/** Before a review: is this the right file for this card? → [{ kind, text }] (empty = fine) */
export function warningsFor(st, { acct, bankId, bankName, existing }) {
  const w = [];
  if (acct.statement_format && acct.statement_format !== bankId) w.push({ kind: "bank", text: `This looks like a ${bankName} statement, but ${acct.name} has had other statements. Is it the right card?` });
  if (acct.account_tail && st.accountTail && acct.account_tail !== st.accountTail) w.push({ kind: "tail", text: `This statement is for an account ending ${st.accountTail}; ${acct.name} ends ${acct.account_tail}.` });
  const same = existing.find((s) => s.account_id === acct.id && s.entered === "read" && s.period_end === st.periodEnd && (s.period_start || null) === (st.periodStart || null));
  if (same) w.push({ kind: "dupe", text: "You've already added this statement." });
  return w;
}
