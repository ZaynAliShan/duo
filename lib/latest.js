/** The Wallet's "latest 3" (and "See all") — every transaction on one card as a line, newest first.
 *
 *  The rule (Zain, 5 Dec): **newest on top, always.** Lines are ordered by the day they happened; on the same
 *  day, the one saved later goes above. So: you log groceries → on top. Next day the statement comes with the
 *  groceries (matched, so still one line — now with the bank's name) and a pizza you didn't log, bought after
 *  the groceries → the pizza was saved later, so it's on top. Then you log a cold drink → on top.
 *
 *  rows = { entries: [{ …, day }], office: [], income: [], moves: [] }  (select * rows; entries carry `day` in the couple's timezone)
 *  Nothing here names a bank or a person. */

import { onceEach } from "./balance.js";

const n = (x) => Number(x) || 0;

/** A row a bank statement added (not one you logged that a statement matched): it has no "edit" anywhere — the
 *  bank's number already holds it, and it goes when its statement is taken out (decisions 7 and 26). */
export const statementAdded = (r) => !!r && r.source === "statement" && !!r.statement_id;

export const SOURCE_EMOJI = { Freelance: "🧑‍💻", Salary: "💼", Other: "🎁", Income: "💰" };

/** A bank's line name, made readable: "IMTIAZ SUPER MARKET" → "Imtiaz Super Market". Mixed case is left alone. */
export function tidyName(s) {
  const t = String(s || "").replace(/\s+/g, " ").trim();
  if (!t || t !== t.toUpperCase() || !/[A-Z]/.test(t)) return t;
  return t.toLowerCase().replace(/(^|[\s\-/&(.])([a-z])/g, (_, a, b) => a + b.toUpperCase());
}

/** One card's lines: [{ key, table, row, dir: "in" | "out", amount, day, at, name, emoji, what, bank, hand, handName, by }]
 *  bank = the line is on a statement (read from one, or yours and matched by one); hand = someone logged it by hand
 *  (a statement may have matched it since); handName = what it was called when logged; by = who saved it.
 *  `catOf(id)` → { name, emoji }; `accountOf(id)` → an account; `emojiOf(account)` → its emoji;
 *  `statementAccount(statementId)` → the account that statement is for (to keep this card's own copy of a twin).
 *  A transfer between two of your cards that both cards' statements saved is one line (Zain's decision 13, 6 Dec). */
export function linesOn(acct, rows, { catOf = () => null, accountOf = () => null, emojiOf = (a) => a?.emoji || "💳", statementAccount = () => null } = {}) {
  const id = acct.id, out = [];
  const bankWord = (r) => (r.statement_id && r.bank_name ? tidyName(r.bank_name) : null);
  for (const e of rows.entries || []) {
    if (e.account_id !== id || e.kind !== "expense") continue;
    const c = catOf(e.category_id);
    const own = e.source === "statement" ? tidyName(e.note) : (e.note || "").trim();
    out.push({ key: "e" + e.id, table: "entries", row: e, dir: "out", amount: n(e.amount), day: e.day, at: e.created_at,
      name: bankWord(e) || own || c?.name || "Something", emoji: c?.emoji || "🧾", what: c ? `${c.emoji} ${c.name}` : "spending",
      bank: !!e.statement_id, hand: e.source !== "statement", handName: own || c?.name || "", by: e.user_id });
  }
  for (const o of rows.office || []) {
    if (o.account_id !== id) continue;
    // an office item keeps the name you gave it (it says more than the bank's); one the statement added is the bank's name
    out.push({ key: "o" + o.id, table: "office_expenses", row: o, dir: "out", amount: n(o.amount), day: o.spent_on, at: o.created_at,
      name: (o.source === "statement" ? tidyName(o.item) : o.item) || "Office", emoji: "🏢", what: "🏢 Office", bank: !!o.statement_id,
      hand: o.source !== "statement", handName: o.item || "", by: o.user_id });
  }
  for (const i of rows.income || []) {
    if (i.account_id !== id) continue;
    const own = i.statement_id && !i.bank_name ? tidyName(i.note) : (i.note || "").trim();
    const src = i.source_label || "Income";
    out.push({ key: "i" + i.id, table: "income", row: i, dir: "in", amount: n(i.amount), day: i.received_on, at: i.created_at,
      name: bankWord(i) || own || src, emoji: SOURCE_EMOJI[src] || "💰", what: `${SOURCE_EMOJI[src] || "💰"} ${src}`, bank: !!i.statement_id,
      hand: !i.statement_id || !!i.bank_name, handName: (i.note || "").trim() || src, by: i.user_id });
  }
  for (const m of onceEach(rows.moves || [], (x) => statementAccount(x.statement_id) === id, (sid) => statementAccount(sid))) {
    const isOut = m.from_account === id, isIn = m.to_account === id;
    if (!isOut && !isIn) continue;
    const other = accountOf(isOut ? m.to_account : m.from_account);
    const note = m.statement_id ? tidyName(m.note) : (m.note || "").trim();
    let name, emoji, what;
    if (m.kind === "cash_out") { name = isOut ? "Cash taken out" : "Cash put in"; emoji = "💵"; what = "to 💵 Cash"; }
    else if (m.kind === "sent") { name = note || "Sent to someone"; emoji = "🤝"; what = "sent to someone"; }
    else if (m.kind === "refund") { name = note ? `Refund · ${note}` : "Refund"; emoji = "↩️"; what = "a refund"; }
    else if (other) { name = `${isOut ? "to" : "from"} ${other.name}`; emoji = emojiOf(other); what = "moved between cards"; }
    else { name = note || (isOut ? "Moved out" : "Moved in"); emoji = isOut ? "↗️" : "↙️"; what = "moved"; }
    // a move both of whose sides are this card can't happen; a refund/transfer in is money in
    out.push({ key: "m" + m.id + (isOut ? "o" : "i"), table: "account_moves", row: m, dir: isOut ? "out" : "in", amount: n(m.amount), day: m.moved_on, at: m.created_at,
      name, emoji, what, bank: !!m.statement_id, hand: !m.statement_id || !!m.bank_name, handName: name, by: m.user_id });
  }
  return out.sort(newestFirst);
}

/** Newest day first; on the same day, the one saved later first; then a fixed order so nothing jumps. */
export function newestFirst(a, b) {
  return String(b.day).localeCompare(String(a.day)) || String(b.at || "").localeCompare(String(a.at || "")) || b.key.localeCompare(a.key);
}

/** Lines grouped by day for "See all": [{ day, lines }], newest day first. */
export function byDay(lines) {
  const out = [];
  for (const l of lines) { const last = out.at(-1); if (last && last.day === l.day) last.lines.push(l); else out.push({ day: l.day, lines: [l] }); }
  return out;
}
