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
/** A remembered answer belongs to one way of money: money in is kept under "in:" + the name, money out under the name
 *  alone (the audit, 8 Dec: "transferred to Ali" answered General made "received from Ali" a General expense next month). */
export const ruleKey = (pattern, dir) => (!pattern ? null : dir === "in" ? ("in:" + pattern).slice(0, 80) : pattern);
const FITS = { in: new Set(["income", "from", "refund", "skip"]), out: new Set(["office", "general", "mine", "sent", "skip"]) };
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

/** Lines Duo already has from another statement, so there is nothing to save for them (Reviewer 2's lead, 6 Dec):
 *  - a move between this card and another of yours, saved when the OTHER card's statement was read (Personal →
 *    Vault shows on both statements; without this the second one saved a twin, listed twice on the Wallet and,
 *    with different dates on the two sides, taken off the first card twice);
 *  - a row on this card that an EARLIER statement of this card saved, when the two periods overlap (it was added
 *    again and counted twice on Spending, Budget and "so far").
 *  Same direction, amount within Rs 1 and date within 3 days (as a match); an overlap: only rows of the earlier
 *  statement's period (± those 3 days). One to one, closest first. → [{ li, table, id, row, amount, day, other }] where
 *  `other` is the account whose statement saved it (null = this card's earlier statement). */
export function alreadySaved(lines, rows, acct) {
  const stmt = new Map((rows.statements || []).map((s) => [s.id, s]));
  const pool = [];
  const add = (dir, table, r, amount, d) => {
    const s = stmt.get(r.statement_id);
    if (!s) return;
    const own = s.account_id === acct.id;
    // inside the earlier period, give or take the 3 days a hand-logged row it matched may be off by
    if (own && !((!s.period_start || d >= shiftDay(s.period_start, -3)) && d <= shiftDay(s.period_end, 3))) return;
    pool.push({ dir, table, id: r.id, row: r, amount: Number(amount), day: d, other: own ? null : s.account_id, own });
  };
  for (const m of rows.moves || []) {
    if (!m.statement_id) continue;
    const own = stmt.get(m.statement_id)?.account_id === acct.id;
    // a twin from another card's statement is only ever a transfer between two of your cards
    if (m.from_account === acct.id && (own || m.to_account)) add("out", "account_moves", m, m.amount, m.moved_on);
    if (m.to_account === acct.id && (own || m.from_account)) add("in", "account_moves", m, m.amount, m.moved_on);
  }
  for (const e of rows.entries || []) if (e.statement_id && e.kind === "expense" && e.account_id === acct.id && stmt.get(e.statement_id)?.account_id === acct.id) add("out", "entries", e, e.amount, e.day);
  for (const o of rows.office || []) if (o.statement_id && o.account_id === acct.id && stmt.get(o.statement_id)?.account_id === acct.id) add("out", "office_expenses", o, o.amount, o.spent_on);
  for (const i of rows.income || []) if (i.statement_id && i.account_id === acct.id && stmt.get(i.statement_id)?.account_id === acct.id) add("in", "income", i, i.amount, i.received_on);
  const pairs = [];
  lines.forEach((l) => {
    if (l.kind === "charge" && l.chargeOf != null) return;
    pool.forEach((c, ci) => {
      if (c.dir !== l.dir) return;
      const dd = Math.min(gap(c.day, l.txnDate || l.date), gap(c.day, l.date));
      const da = Math.min(Math.abs(c.amount - l.amount), Math.abs(c.amount - (l.total ?? l.amount)));
      // the same tolerance as a match: a General row is saved in whole rupees (Rs 1,234.56 → 1,235), and a row the earlier
      // statement matched was logged by hand, up to Rs 1 and 3 days away from its line (Reviewer 4: an exact test re-added them)
      if (dd > 3 || da > 1) return;
      pairs.push({ li: l.i, ci, dd, da });
    });
  });
  pairs.sort((a, b) => a.dd - b.dd || a.da - b.da);
  const usedL = new Set(), usedC = new Set(), out = [];
  for (const p of pairs) {
    if (usedL.has(p.li) || usedC.has(p.ci)) continue;
    usedL.add(p.li); usedC.add(p.ci);
    const c = pool[p.ci];
    out.push({ li: p.li, table: c.table, id: c.id, row: c.row, amount: c.amount, day: c.day, other: c.other });
  }
  return out;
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

/** The review: { matched, already, items, onlyInDuo, usual } — items are what you decide (one per name, bare lines alone).
 *  An item with `near` is a "same one?" question: `near` is the row it looks like (yours, or your partner's with
 *  `theirs: true`) and `start` is what it becomes if you say it's a different payment.
 *  `rows.theirs` = your partner's expenses with no card: [{ id, amount, day, category_id, note }]. */
export function buildReview(st, { acct, rows, myAccounts, rules = [], officeOn = false }) {
  const cashIds = myAccounts.filter((a) => a.kind === "cash").map((a) => a.id);
  const cash = myAccounts.find((a) => a.kind === "cash") || null;
  // your other cards — every one, not only those Duo keeps a balance for: "which card?" offers them all, and money moved
  // to one Duo doesn't track still counts as "moved to other cards" (decision 14), not as "sent" (Reviewer 5)
  const others = myAccounts.filter((a) => a.id !== acct.id && a.kind !== "cash" && !a.archived);
  const lines = st.lines.map((l, i) => ({ ...l, i, total: l.amount }));
  for (const l of lines) if (l.kind === "charge" && l.chargeOf != null) lines[l.chargeOf].total = round2(lines[l.chargeOf].total + l.amount);
  const usual = usualKind(acct, rows, officeOn);
  // an answer saved before 8 Dec has no "in:" — it still counts, but only for the way of money it fits
  const ruleOf = (p, dir) => {
    if (!p) return null;
    const r = rules.find((x) => x.pattern === ruleKey(p, dir)) || (dir === "in" ? rules.find((x) => x.pattern === p) : null);
    return r && FITS[dir === "in" ? "in" : "out"].has(r.answer) ? r : null;
  };

  const cands = candidates(rows, acct, cashIds);
  const matches = matchLines(lines, cands);
  const matchedIdx = new Set(matches.map((m) => m.li));
  const matched = matches.map((m) => ({ line: lines[m.li], ...m.cand })).sort((a, b) => a.line.date.localeCompare(b.line.date));
  // already saved by another statement (the other card's, or an earlier one of this card's): nothing to add
  const already = alreadySaved(lines.filter((l) => !matchedIdx.has(l.i)), rows, acct).map((a) => ({ ...a, line: lines[a.li] }))
    .sort((a, b) => a.line.date.localeCompare(b.line.date));
  for (const a of already) matchedIdx.add(a.li);
  // what's left over on both sides: anything close is a question, never a guess
  const taken = new Set(matches.map((m) => m.cand.table + m.cand.id));
  const free = (c) => !taken.has(c.table + c.id);
  const theirs = (rows.theirs || []).map((e) => ({ table: "entries", id: e.id, amount: Number(e.amount), day: e.day, row: e, theirs: true }));
  // a transfer between this card and another of yours that the OTHER card's statement saved, but further than a match
  // (3 days, Rs 1) from this line — a credit that landed a week later: asked "same one?" too, never saved a second time
  // (the audit, 8 Dec: saved twice, it was taken off the sending card twice)
  const stAcct = new Map((rows.statements || []).map((x) => [x.id, x.account_id]));
  const takenTwin = new Set(already.map((a) => a.table + a.id));
  const twinOut = [], twinIn = [];
  for (const m of rows.moves || []) {
    const other = m.statement_id ? stAcct.get(m.statement_id) : null;
    if (!other || other === acct.id || takenTwin.has("account_moves" + m.id) || (m.kind && m.kind !== "transfer")) continue;
    const c = { table: "account_moves", id: m.id, amount: Number(m.amount), day: m.moved_on, row: m, twin: true, other };
    if (m.from_account === acct.id && m.to_account) twinOut.push(c);
    if (m.to_account === acct.id && m.from_account) twinIn.push(c);
  }
  const nearOf = new Map(nearLines(lines.filter((l) => !matchedIdx.has(l.i)), { out: [...cands.out.filter(free), ...theirs, ...twinOut], inn: [...cands.inn.filter(free), ...twinIn] }).map((n) => [n.li, n.cand]));

  // a line you said "don't add it" to (or your partner's "same one") on an earlier statement of this card, read again
  // because the two overlap: it stays left out, not asked again (the audit, 8 Dec — the list was saved but never read)
  const leftOut = new Set((rows.statements || []).filter((x) => x.account_id === acct.id && Array.isArray(x.ignored))
    .flatMap((x) => x.ignored.filter((f) => typeof f === "string" && !f.startsWith("move:") && !f.startsWith("theirs:"))));
  const skipped = [];
  const items = [], byName = {};
  for (const l of lines) {
    if (matchedIdx.has(l.i) || (l.kind === "charge" && l.chargeOf != null)) continue;
    if (leftOut.has(fingerprint(l))) { skipped.push(l); continue; }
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
  // money to or from your own name: with one other card it starts on that card; with more, Duo asks which and the
  // line waits for the answer like a "same one?" line (Zain, 6 Dec — decision 20: the first card could be the wrong one,
  // and a wrong card is off by that amount until its next statement)
  const onlyOther = others.length === 1 ? others[0].id : null;
  for (const x of items) {
    x.amount = round2(x.lines.reduce((s, l) => s + l.total, 0));
    x.date = x.lines[0].date;
    const rule = ruleOf(x.pattern || x.known, x.dir);
    // a remembered card that has since left (archived): ask which card again, rather than calling it "sent" or saving a
    // move from a card that's gone (the audit, 8 Dec)
    const gone = !!rule && (rule.answer === "mine" || rule.answer === "from") && !!rule.to_account && !myAccounts.some((a) => a.id === rule.to_account && !a.archived);
    x.start = rule ? { t: rule.answer, cat: rule.category_id || null, to: gone ? onlyOther : rule.to_account || null, remembered: true }
      : x.dir === "in" ? (x.own ? { t: "from", to: onlyOther } : { t: "income" })
      : x.atm ? { t: "mine", to: cash?.id || null }
      : x.own ? { t: "mine", to: onlyOther }
      : { t: usual, cat: null };
    x.askCard = (!rule && x.own && !x.atm && others.length > 1) || (gone && others.length > 1);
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
  return { matched, already, skipped, items, onlyInDuo, usual };
}

/** A review with your answers applied: { same, open, pick, items, onlyInDuo }.
 *  same = near misses you said are the one already logged · open = near misses still waiting for an answer ·
 *  items = everything that will be decided the usual way (near misses you called a different payment included) ·
 *  pick = those of `items` still waiting for "which card?" (decision 20) · onlyInDuo = without the rows now claimed by `same`. */
export function settle(review, answers = {}) {
  const same = [], open = [], items = [];
  for (const x of review.items) {
    const a = answers[x.key];
    if (!x.near) items.push(x);
    else if (!a) open.push(x);
    else if (a.t === "same") same.push(x);
    else items.push(x);
  }
  const claimed = new Set(same.filter((x) => !x.near.theirs && !x.near.twin).map((x) => x.near.table + x.near.id));
  return { same, open, pick: items.filter((x) => needsCard(x, answers)), items, onlyInDuo: review.onlyInDuo.filter((o) => !claimed.has(o.table + o.row.id)) };
}
/** Moved to / from your own account, with more than one card it could be, and no card picked yet (decision 20). */
export const needsCard = (x, answers = {}) => { const a = answerFor(x, answers); return !!x.askCard && (a.t === "mine" || a.t === "from") && !a.to; };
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
  // a transfer the OTHER card's statement already saved (nothing new is saved for it): this statement shows it too, so
  // it is inside this card's number — noted as "move:<id>" (lib/balance.js rowsOn reads it). Without this, a copy dated
  // on the other side's day (Vault credited 1 Dec, Personal's statement ending 30 Nov) was taken off Personal again.
  for (const a of review.already || []) if (a.table === "account_moves" && a.other) p.ignored.push("move:" + a.id);
  for (const l of review.skipped || []) p.ignored.push(fingerprint(l));
  for (const x of review.items) {
    const a = answerFor(x, answers);
    if (x.near && a.t === "same") {
      // the one already logged: your partner's stays as it is and nothing is added; yours is linked and takes the bank's amount
      if (x.near.twin) p.ignored.push("move:" + x.near.id); // already saved from the other card: inside this card's number too
      // your partner's row: nothing added, and "theirs:<id>" tells Spending and Budget it was paid from this card, so
      // they stop asking her to tag it with one of hers (tagged, her card's balance dropped too — the audit, 8 Dec)
      else if (x.near.theirs) p.ignored.push(fingerprint(x.lines[0]), "theirs:" + x.near.id);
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
      else if (a.t === "from") p.moves.push({ kind: "transfer", from_account: acctOf(a.to)?.id || null, to_account: acct.id, amount: amt, moved_on: d, note: x.name });
      else if (a.t === "refund") p.moves.push({ kind: "refund", to_account: acct.id, amount: amt, moved_on: d, note: x.name });
      else p.ignored.push(fingerprint(l));
    }
    // a name you answered is remembered for next time
    if (x.pattern && answers[x.key] && a.t !== "same") p.rules.push({ pattern: ruleKey(x.pattern, x.dir), answer: a.t, category_id: a.cat || null, to_account: a.to || null });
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
  // overlapping an earlier one is fine (lines it already saved aren't added again — alreadySaved); just say so
  const over = !same && st.periodEnd && existing.find((s) => s.account_id === acct.id && s.entered === "read" && s.period_end >= (st.periodStart || st.periodEnd) && (!s.period_start || s.period_start <= st.periodEnd));
  if (over) w.push({ kind: "overlap", text: `This statement overlaps one you added before (to ${format(day(over.period_end), "d MMM")}). Lines already saved from it won't be added again.` });
  return w;
}
