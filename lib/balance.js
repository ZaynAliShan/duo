import { addDays, format } from "date-fns";
import { fromKey, keyOf, dayKey } from "./format";

/** Balances and the month's flow, worked out from rows — no bank is named anywhere.
 *  rows = {
 *    statements: [{ id, account_id, period_end, closing_balance, entered, created_at, made_on? }],  ← made_on = the day it was
 *                 saved, in the couple's timezone (lib/queries/money.js): a number typed for that same day is "as of now"
 *    income:     [{ id, account_id, amount, received_on, source_label, statement_id?, created_at? }],
 *    moves:      [{ id, kind, from_account, to_account, amount, moved_on, statement_id?, created_at? }],
 *    office:     [{ id, account_id, amount, spent_on, statement_id?, created_at? }],
 *    entries:    [{ id, account_id, amount, kind, day, statement_id?, created_at? }]   ← day = the entry's day in the couple's timezone
 *  } */

const n = (x) => Number(x) || 0;
const r2 = (x) => Math.round(x * 100) / 100;
export const shiftDay = (k, d) => keyOf(addDays(fromKey(k), d));

/** The number a balance starts from: the bank's latest word, else the starting balance, else nothing. */
export function startOf(acct, statements = [], tz = undefined) {
  let st = statements.filter((s) => s.account_id === acct.id)
    .sort((a, b) => b.period_end.localeCompare(a.period_end) || String(b.created_at).localeCompare(String(a.created_at)))[0];
  // the newer of the two wins: a statement that ends before your starting balance's day doesn't replace it
  if (st && acct.opening_balance != null && acct.opening_on && acct.opening_on > st.period_end) st = null;
  // …and one given for the same day as the bank's number, set after it, is the newer word too (it was silently ignored
  // while the card said "in your wallet" — the audit, 8 Dec)
  else if (st && acct.opening_balance != null && acct.opening_on === st.period_end && acct.opening_set_at && st.created_at
    && Date.parse(acct.opening_set_at) > Date.parse(st.created_at)) st = null;
  if (st) {
    // a statement read from a file may miss card payments from its last days: those still count until the next one
    const after = st.entered === "read" ? shiftDay(st.period_end, -3) : st.period_end;
    // a balance typed under "the bank says" for the day it was typed means "as of now", not the end of that day: what
    // was logged that day before it is inside the number, what is logged after it counts on top (Zain's decision 28,
    // 7 Dec). Earlier days (and statements read from a file) keep "the end of that day".
    const at = st.entered !== "read" && st.made_on && st.made_on === st.period_end && st.created_at ? st.created_at : null;
    return { amount: n(st.closing_balance), on: st.period_end, after, at, statement: st };
  }
  if (acct.opening_balance != null && acct.opening_on) {
    // the starting balance follows the same rule: given for the day it was set, it is "as of that moment" — what is
    // logged that day after it counts on top, what was logged before is inside it (Vault, 7 Dec: set 5:09 am, Bills
    // logged 6:16 pm, left out). opening_set_at comes with its migration (20261214); until then, the card's creation
    const setAt = acct.opening_set_at !== undefined ? acct.opening_set_at : acct.created_at;
    const at = setAt && dayKey(setAt, tz) === acct.opening_on ? setAt : null;
    return { amount: n(acct.opening_balance), on: acct.opening_on, after: acct.opening_on, at, statement: null };
  }
  return null;
}

/** Everything logged on one account, as signed amounts: [{ kind, amount, day, row }]
 *  kind: general · office · income · move-in · move-out. `upTo` (inclusive) limits it to days on or before.
 *  `at` (a timestamp): the bank's number is as of that moment of its day — a row dated that day counts too when it
 *  was saved after it (decision 28); a row without created_at counts as saved before. */
const ms = (t) => { const v = Date.parse(t); return Number.isNaN(v) ? null : v; };
export function rowsOn(acct, rows, { after = null, upTo = null, bankOn = after, at = null } = {}) {
  const atMs = at ? ms(at) : null;
  const savedLater = (day, on, r) => atMs != null && day === on && r.created_at != null && ms(r.created_at) > atMs;
  const ok = (day, r) => (!after || day > after || savedLater(day, after, r)) && (!upTo || day <= upTo) && !r.statement_id;
  // a move is inside the bank's number only on the side whose statement linked it: a transfer from card A
  // matched on A's statement still has to be added to card B (B's bank hasn't said anything about it yet).
  // On B it counts only after the day B's own number is for (`bankOn`), not in a read statement's last-3-days
  // grace: B's statement shows the transfer too, and reading it saves its own copy ("came in" / "from A").
  const stmtAcct = new Map((rows.statements || []).map((s) => [s.id, s.account_id]));
  // …unless this card's own statement showed it too: it was "already in Duo" when that statement was read, which
  // noted it as "move:<id>" (lib/statements/review.js payloadOf) — then it is inside this card's number as well
  const seenHere = new Set((rows.statements || []).filter((s) => s.account_id === acct.id)
    .flatMap((s) => (Array.isArray(s.ignored) ? s.ignored : []).filter((x) => typeof x === "string" && x.startsWith("move:")).map((x) => x.slice(5))));
  // (seenHere also holds for a row no longer linked: a hand-logged move the other card's statement matched, then that
  // statement was taken out — this card's own statement still shows it, so it isn't taken off again — Reviewer 5)
  const okMove = (r) => (!upTo || r.moved_on <= upTo) && !seenHere.has(r.id) && (!r.statement_id
    ? (!after || r.moved_on > after || savedLater(r.moved_on, after, r))
    : stmtAcct.has(r.statement_id) && stmtAcct.get(r.statement_id) !== acct.id && (!bankOn || r.moved_on > bankOn || savedLater(r.moved_on, bankOn, r)));
  const out = [];
  for (const e of rows.entries || []) if (e.account_id === acct.id && e.kind === "expense" && ok(e.day, e)) out.push({ kind: "general", amount: -n(e.amount), day: e.day, row: e });
  for (const o of rows.office || []) if (o.account_id === acct.id && ok(o.spent_on, o)) out.push({ kind: "office", amount: -n(o.amount), day: o.spent_on, row: o });
  for (const i of rows.income || []) if (i.account_id === acct.id && ok(i.received_on, i)) out.push({ kind: "income", amount: n(i.amount), day: i.received_on, row: i });
  for (const m of rows.moves || []) {
    if (!okMove(m)) continue;
    if (m.from_account === acct.id) out.push({ kind: "move-out", amount: -n(m.amount), day: m.moved_on, row: m });
    if (m.to_account === acct.id) out.push({ kind: "move-in", amount: n(m.amount), day: m.moved_on, row: m });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** An account's balance: { amount, start: {amount, on, at, statement}, since, items } — or null when Duo has nothing to start from.
 *  `asOf` (a day) gives the balance Duo expected at the end of that day (for today: now): used to compare with what the bank says. */
export function balanceOf(acct, rows, { asOf = null } = {}) {
  const start = startOf(acct, rows.statements, rows.tz);
  if (!start) return null;
  const items = rowsOn(acct, rows, { after: start.after, bankOn: start.on, upTo: asOf, at: start.at });
  const since = r2(items.reduce((s, x) => s + x.amount, 0));
  return { amount: r2(start.amount + since), start, since, items };
}

/** The day Duo asks for the bank's number again: 35 days after the latest one — a monthly statement's last day →
 *  a few days after the next one is out (14 asked in mid-month; 30 could ask before December's statement ending
 *  31 Dec existed — Zain, 6 Dec, decisions 8 and 18). The copy still says "about once a month". */
export const CHECK_DAYS = 35;
export const nextCheckOf = (start) => (start ? shiftDay(start.on, CHECK_DAYS) : null);
export const checkDue = (start, today) => !!start && today >= nextCheckOf(start);

/** What the bank says vs what Duo expected on that day. diff < 0: the bank has less (spent but not logged). */
export function compareBank(expected, said) {
  const diff = r2(n(said) - n(expected));
  return { diff, same: Math.abs(diff) < 1 };
}

/** The month's flow through the given accounts (the ones with a balance), so it lines up with the bank:
 *  in = income into them, plus money moved into them from one of your own cards (or your cash) that Duo keeps no
 *  balance for (it came into the wallet — Zain's decision 24, 7 Dec; `movedIn`, inside `came`);
 *  out = General and Office paid with them, cash taken out, money sent away, and money moved to one of your own cards
 *  that Duo keeps no balance for (it left the wallet — Zain's decision 14, 6 Dec).
 *  Moves between two cards in the wallet, and spending paid in cash, are not in it (the cash already left as "cash out").
 *  A transfer two statements both saved counts once (onceEach). `inc` is income only; `came` = inc + movedIn + refund. */
export function flowOf(month, accts, rows) {
  const ids = new Set(accts.map((a) => a.id));
  const inMonth = (d) => d && d.startsWith(month);
  const f = { inc: 0, movedIn: 0, refund: 0, general: 0, office: 0, cashOut: 0, sent: 0, moved: 0 };
  for (const i of rows.income || []) if (ids.has(i.account_id) && inMonth(i.received_on)) f.inc += n(i.amount);
  for (const e of rows.entries || []) if (ids.has(e.account_id) && e.kind === "expense" && inMonth(e.day)) f.general += n(e.amount);
  for (const o of rows.office || []) if (ids.has(o.account_id) && inMonth(o.spent_on)) f.office += n(o.amount);
  // twins first, then the month: a pair across the month's edge counts once, in the month of its first copy
  const moves = onceEach(rows.moves || [], undefined, rows.statements ? statementCards(rows.statements) : null).filter((m) => inMonth(m.moved_on));
  for (const m of moves) {
    const transfer = m.kind === "transfer" && m.from_account && m.to_account;
    // in: from one of your own accounts outside the wallet into one in it
    if (transfer && !ids.has(m.from_account) && ids.has(m.to_account)) f.movedIn += n(m.amount);
    // a refund the bank paid back onto one of them: it raised the balance, so it came in too (the audit, 8 Dec)
    if (m.kind === "refund" && ids.has(m.to_account)) f.refund += n(m.amount);
    if (!ids.has(m.from_account)) continue;
    if (m.kind === "cash_out") f.cashOut += n(m.amount);
    if (m.kind === "sent") f.sent += n(m.amount);
    if (transfer && !ids.has(m.to_account)) f.moved += n(m.amount);
  }
  for (const k of Object.keys(f)) f[k] = r2(f[k]);
  f.came = r2(f.inc + f.movedIn + f.refund);
  f.out = r2(f.general + f.office + f.cashOut + f.sent + f.moved);
  f.left = r2(f.came - f.out);
  return f;
}

/** Two rows of one transfer between two of your cards, one saved from each card's statement (before 6 Dec every
 *  second statement saved its own copy; since then `alreadySaved` stops that, but older twins stay in the data, and a
 *  copy dated more than 3 days or Rs 1 away from the first is still saved): a transfer between the same two cards,
 *  amount within Rs 1, days within 3, two different statements — never two statements of the same card, when
 *  `stAcct(statementId)` (→ the statement's account) knows them. Not an ATM withdrawal (cash_out) or money sent: two of those the same size
 *  around a statement's end are two payments (Reviewer 5). */
export function isTwin(a, b, stAcct = null) {
  const transfer = (m) => !m.kind || m.kind === "transfer";
  return transfer(a) && transfer(b) && !!a.from_account && !!a.to_account && a.from_account === b.from_account && a.to_account === b.to_account
    && !!a.statement_id && !!b.statement_id && a.statement_id !== b.statement_id
    && !(stAcct && stAcct(a.statement_id) && stAcct(a.statement_id) === stAcct(b.statement_id))
    && Math.abs(n(a.amount) - n(b.amount)) <= 1 && Math.abs((fromKey(a.moved_on) - fromKey(b.moved_on)) / 864e5) <= 3;
}
/** statements → (statementId) → its account, for isTwin */
export const statementCards = (statements) => { const m = new Map((statements || []).map((s) => [s.id, s.account_id])); return (id) => m.get(id) || null; };

/** Moves with every such twin kept once (oldest day first). `prefer(m)`: the copy to keep of a pair when it says so
 *  (the Wallet keeps the one from the shown card's own statement). Balances never use this — see rowsOn's `bankOn`. */
export function onceEach(moves, prefer = () => false, stAcct = null) {
  const kept = [];
  for (const m of [...moves].sort((a, b) => String(a.moved_on).localeCompare(String(b.moved_on)))) {
    const i = kept.findIndex((k) => !k.twinned && isTwin(k, m, stAcct));
    if (i < 0) { kept.push({ ...m }); continue; }
    kept[i] = prefer(m) && !prefer(kept[i]) ? { ...m, twinned: true } : { ...kept[i], twinned: true };
  }
  return kept;
}

/** The kind of a move, from where the money goes: nowhere of yours → sent; your cash → cash_out; else transfer. */
export function moveKind(to) {
  if (!to) return "sent";
  return to.kind === "cash" ? "cash_out" : "transfer";
}

/** "4 Dec" */
export const shortDay = (k) => format(fromKey(k), "d MMM");

/** Your partner's entries a statement of yours said are "the same one" as one of its lines (lib/statements/review.js
 *  payloadOf notes them as "theirs:<id>"): paid from your card, so they never need one of theirs. → Set of entry ids */
export function paidFromPartnerCard(statements = []) {
  const ids = new Set();
  for (const s of statements || []) for (const f of Array.isArray(s.ignored) ? s.ignored : []) if (typeof f === "string" && f.startsWith("theirs:")) ids.add(f.slice(7));
  return ids;
}
