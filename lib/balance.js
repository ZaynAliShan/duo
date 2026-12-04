import { addDays, format } from "date-fns";
import { fromKey, keyOf } from "./format";

/** Balances and the month's flow, worked out from rows — no bank is named anywhere.
 *  rows = {
 *    statements: [{ id, account_id, period_end, closing_balance, entered, created_at }],
 *    income:     [{ id, account_id, amount, received_on, source_label, statement_id? }],
 *    moves:      [{ id, kind, from_account, to_account, amount, moved_on, statement_id? }],
 *    office:     [{ id, account_id, amount, spent_on, statement_id? }],
 *    entries:    [{ id, account_id, amount, kind, day, statement_id? }]   ← day = the entry's day in the couple's timezone
 *  } */

const n = (x) => Number(x) || 0;
const r2 = (x) => Math.round(x * 100) / 100;
export const shiftDay = (k, d) => keyOf(addDays(fromKey(k), d));

/** The number a balance starts from: the bank's latest word, else the starting balance, else nothing. */
export function startOf(acct, statements = []) {
  let st = statements.filter((s) => s.account_id === acct.id)
    .sort((a, b) => b.period_end.localeCompare(a.period_end) || String(b.created_at).localeCompare(String(a.created_at)))[0];
  // the newer of the two wins: a statement that ends before your starting balance's day doesn't replace it
  if (st && acct.opening_balance != null && acct.opening_on && acct.opening_on > st.period_end) st = null;
  if (st) {
    // a statement read from a file may miss card payments from its last days: those still count until the next one
    const after = st.entered === "read" ? shiftDay(st.period_end, -3) : st.period_end;
    return { amount: n(st.closing_balance), on: st.period_end, after, statement: st };
  }
  if (acct.opening_balance != null && acct.opening_on) return { amount: n(acct.opening_balance), on: acct.opening_on, after: acct.opening_on, statement: null };
  return null;
}

/** Everything logged on one account, as signed amounts: [{ kind, amount, day, row }]
 *  kind: general · office · income · move-in · move-out. `upTo` (inclusive) limits it to days on or before. */
export function rowsOn(acct, rows, { after = null, upTo = null } = {}) {
  const ok = (day, r) => (!after || day > after) && (!upTo || day <= upTo) && !r.statement_id;
  const out = [];
  for (const e of rows.entries || []) if (e.account_id === acct.id && e.kind === "expense" && ok(e.day, e)) out.push({ kind: "general", amount: -n(e.amount), day: e.day, row: e });
  for (const o of rows.office || []) if (o.account_id === acct.id && ok(o.spent_on, o)) out.push({ kind: "office", amount: -n(o.amount), day: o.spent_on, row: o });
  for (const i of rows.income || []) if (i.account_id === acct.id && ok(i.received_on, i)) out.push({ kind: "income", amount: n(i.amount), day: i.received_on, row: i });
  for (const m of rows.moves || []) {
    if (!ok(m.moved_on, m)) continue;
    if (m.from_account === acct.id) out.push({ kind: "move-out", amount: -n(m.amount), day: m.moved_on, row: m });
    if (m.to_account === acct.id) out.push({ kind: "move-in", amount: n(m.amount), day: m.moved_on, row: m });
  }
  return out.sort((a, b) => a.day.localeCompare(b.day));
}

/** An account's balance: { amount, start: {amount, on, statement}, since, items } — or null when Duo has nothing to start from.
 *  `asOf` (a day) gives the balance Duo expected at the end of that day: used to compare with what the bank says. */
export function balanceOf(acct, rows, { asOf = null } = {}) {
  const start = startOf(acct, rows.statements);
  if (!start) return null;
  const items = rowsOn(acct, rows, { after: start.after, upTo: asOf });
  const since = r2(items.reduce((s, x) => s + x.amount, 0));
  return { amount: r2(start.amount + since), start, since, items };
}

/** The day Duo asks for the bank's number again: 14 days after the latest one. */
export const nextCheckOf = (start) => (start ? shiftDay(start.on, 14) : null);
export const checkDue = (start, today) => !!start && today >= nextCheckOf(start);

/** What the bank says vs what Duo expected on that day. diff < 0: the bank has less (spent but not logged). */
export function compareBank(expected, said) {
  const diff = r2(n(said) - n(expected));
  return { diff, same: Math.abs(diff) < 1 };
}

/** The month's flow through the given accounts (the ones with a balance), so it lines up with the bank:
 *  in = income into them; out = General and Office paid with them, cash taken out, money sent away.
 *  Moves between your own accounts, and spending paid in cash, are not in it (the cash already left as "cash out"). */
export function flowOf(month, accts, rows) {
  const ids = new Set(accts.map((a) => a.id));
  const inMonth = (d) => d && d.startsWith(month);
  const f = { inc: 0, general: 0, office: 0, cashOut: 0, sent: 0 };
  for (const i of rows.income || []) if (ids.has(i.account_id) && inMonth(i.received_on)) f.inc += n(i.amount);
  for (const e of rows.entries || []) if (ids.has(e.account_id) && e.kind === "expense" && inMonth(e.day)) f.general += n(e.amount);
  for (const o of rows.office || []) if (ids.has(o.account_id) && inMonth(o.spent_on)) f.office += n(o.amount);
  for (const m of rows.moves || []) {
    if (!ids.has(m.from_account) || !inMonth(m.moved_on)) continue;
    if (m.kind === "cash_out") f.cashOut += n(m.amount);
    if (m.kind === "sent") f.sent += n(m.amount);
  }
  for (const k of Object.keys(f)) f[k] = r2(f[k]);
  f.out = r2(f.general + f.office + f.cashOut + f.sent);
  f.left = r2(f.inc - f.out);
  return f;
}

/** The kind of a move, from where the money goes: nowhere of yours → sent; your cash → cash_out; else transfer. */
export function moveKind(to) {
  if (!to) return "sent";
  return to.kind === "cash" ? "cash_out" : "transfer";
}

/** "4 Dec" */
export const shortDay = (k) => format(fromKey(k), "d MMM");
