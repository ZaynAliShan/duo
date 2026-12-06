import { rowsOf, cell, textOf, flatOf, amountOf, isAmount, headerX, checkRun, round2, isoOf, MONTHS } from "./layout.js";

/** One reader per bank, written from that bank's own statement layout (no AI, nothing guessed).
 *  read(pages) → { bank, holder, accountTail, periodStart, periodEnd, opening, closing,
 *                  lines: [{ date, txnDate, amount, dir: 'in'|'out', desc, payee, kind, chargeOf, balance }] }
 *  kind: card · transfer · atm · charge · bill · online · other. A bank charge points at the payment it belongs to.
 *  `pages` = [[{ x, y, w, s }]] — positioned text, as the PDF gives it (lib/statements/pdf.js). */

const CODES = "faysal bank|bank alfalah|allied bank|hmbl|bafl|mcb|ubl|hbl|abl|nbp|bahl|tmfb|mmfb|mbl|fwbl|meezan|askari|sadapay|nayapay|jazzcash|easypaisa|telenor|scb";
const BANKCODE_TAIL = new RegExp(`\\s+(${CODES})\\b.*$`, "i"), BANKCODE_ONLY = new RegExp(`^(${CODES})$`, "i");
const CITY = /\s+(lahore|karachi|islamabad|rawalpindi|okara|faisalabad|multan|peshawar|quetta|sialkot|gujranwala)\b.*$/i;
/** "AL SHAMIA CNG AND FILL LAHORE PK" → "Al Shamia Cng And Fill" — a shop or person as people say it */
export function cleanName(s) {
  let t = String(s || "")
    .replace(/\|.*$/, "")
    .replace(/\s*-\s*[^-]*\bbank\b.*$/i, "")
    .replace(/\b(a\/c|ref|via|mid)\b.*$/i, "")
    .replace(/[*#].*$/, "")
    .replace(/\s*-?\d{4,}.*$/, "")
    .replace(BANKCODE_TAIL, "")
    .replace(/\s+pk\b.*$/i, "")
    .replace(CITY, "")
    .replace(/\s+pakista\w*.*$/i, "")
    .replace(/[,\s-]+$/, "")
    .replace(/\s+/g, " ").trim();
  if (!/[a-z]{2}/i.test(t) || BANKCODE_ONLY.test(t)) return null;
  // shouty bank text → Title Case; already mixed case is kept
  if (t === t.toUpperCase()) t = t.toLowerCase().replace(/\b([a-z])/g, (c) => c.toUpperCase()).replace(/\b(Co|Ltd|Pvt)\b/g, (w) => w);
  return t.slice(0, 60);
}

/** A bank charge joins its payment: the one just before it (SCB, Faysal) or just after it (Alfalah), same day. */
function attachCharges(lines, after) {
  lines.forEach((l, i) => {
    if (l.kind !== "charge") return;
    const order = after ? [...lines.slice(0, i)].reverse() : lines.slice(i + 1);
    const p = order.find((x) => x.kind !== "charge" && x.dir === "out" && x.date === l.date);
    l.chargeOf = p ? lines.indexOf(p) : null;
  });
  return lines;
}
function finish(r) {
  const run = checkRun(r.opening, r.lines);
  const closing = r.closing ?? run.end;
  const out = r.lines.reduce((s, l) => s + (l.dir === "out" ? l.amount : 0), 0), inn = r.lines.reduce((s, l) => s + (l.dir === "in" ? l.amount : 0), 0);
  return { ...r, closing, check: { addsUp: r.opening != null && Math.abs(round2(r.opening - out + inn) - closing) < 0.005, badLines: run.bad, lines: r.lines.length } };
}
const pageText = (pages, n = 1) => pages.slice(0, n).flat().map((i) => i.s).join(" ");
const flatText = (pages, n = 1) => pages.slice(0, n).map((p) => rowsOf(p).map(flatOf).join("|")).join("|");
const tailOf = (s) => (s ? s.replace(/\D/g, "").slice(-4) || null : null);

/* ---------------------------------------------------------------------------
 * Bank Alfalah — "Statement Of Account": Date · Description · Cheq/Inst# · Debit · Credit · Balance
 * ------------------------------------------------------------------------- */
export const alfalah = {
  id: "alfalah", name: "Bank Alfalah",
  detect: (pages) => /cheq\/inst/i.test(pageText(pages)) && /statement\s*of\s*account/i.test(pageText(pages)),
  read(pages) {
    let opening = null, closing = null, periodStart = null, periodEnd = null, holder = null, accountTail = null;
    const lines = [];
    const flat = flatText(pages, 1);
    // "From Date: 2026-11-01  To Date: 2026-11-30" — the labels and the dates can sit on rows a pixel apart
    const top = rowsOf(pages[0] || []), fr = top.findIndex((r) => /fromdate/i.test(flatOf(r)));
    if (fr >= 0) { const ds = [...top.slice(Math.max(0, fr - 1), fr + 2).map(flatOf).join("").matchAll(/(\d{4})-(\d\d)-(\d\d)/g)]; if (ds.length >= 2) { periodStart = ds[0][0]; periodEnd = ds[1][0]; } }
    const am = flat.match(/Account(?:No\.?|#|Number):?(\d[\d-]{5,})/i); if (am) accountTail = tailOf(am[1]);
    for (const page of pages) {
      const rows = rowsOf(page);
      const h = rows.find((r) => headerX(r, "debit") != null && headerX(r, "balance") != null);
      if (!h) continue;
      const X = { desc: headerX(h, "description"), inst: headerX(h, "cheq"), debit: headerX(h, "debit"), credit: headerX(h, "credit"), bal: headerX(h, "balance") };
      const B = { date: X.desc - 5, desc: X.inst - 5, inst: X.debit - 12, debit: X.credit - 12, credit: X.bal - 12 };
      let cur = null;
      for (const r of rows.filter((r) => r.y < h.y)) {
        const t = textOf(r);
        if (/opening balance/i.test(t)) { opening ??= amountOf(cell(r, B.credit, 1e9, { tight: true }) || cell(r, B.inst, 1e9, { tight: true }).split(/\s/).pop()); cur = null; continue; }
        if (/closing balance/i.test(t)) { closing = amountOf(cell(r, B.credit, 1e9, { tight: true }) || cell(r, B.inst, 1e9, { tight: true }).split(/\s/).pop()); cur = null; continue; }
        const d = cell(r, -1e9, B.date, { tight: true });
        const dm = d.match(/^(\d\d)-(\d\d)-(\d{4})$/);
        if (dm) {
          const debit = amountOf(cell(r, B.inst, B.debit, { tight: true })), credit = amountOf(cell(r, B.debit, B.credit, { tight: true }));
          cur = { date: isoOf(dm[3], dm[2], dm[1]), desc: cell(r, B.date, B.desc), inst: cell(r, B.desc, B.inst), amount: debit || credit, dir: debit ? "out" : "in", balance: amountOf(cell(r, B.credit, 1e9, { tight: true })) };
          lines.push(cur); continue;
        }
        // a description that runs onto the next rows
        if (cur && r.items.every((i) => i.x >= B.date && i.x < B.inst)) { cur.desc += " " + cell(r, B.date, B.desc); const ins = cell(r, B.desc, B.inst); if (ins) cur.inst += " " + ins; }
      }
    }
    for (const l of lines) {
      const d = l.desc.replace(/\s+/g, " ").trim(), all = (d + " " + l.inst).trim();
      l.desc = all; l.txnDate = l.date; l.payee = null;
      if (/charges|withholding tax/i.test(d)) l.kind = "charge";
      else if (/^pos\s*tran/i.test(d)) { l.kind = "card"; const m = d.match(/merchant\s*\|\s*([^|]+)/i); l.payee = m ? cleanName(m[1]) : null; }
      else if (/^ibft/i.test(d)) {
        l.kind = "transfer";
        const f = d.match(/from\s+(.+?)\s+-/i); if (f && !holder) holder = cleanName(f[1]);
        if (!accountTail) { const a = d.match(/limited\s*-\s*([\d#*]{6,})/i); if (a && /\d{4}$/.test(a[1])) accountTail = tailOf(a[1]); }
        const t = d.match(/\bto\s+(.+?)\s+-/i); l.payee = t ? cleanName(t[1]) : null;
      } else if (/e-?comm/i.test(d)) l.kind = "online";
      else if (/funds?\s*transfer|ac transfer|raast|inter bank/i.test(all)) l.kind = "transfer";
      else l.kind = "other";
    }
    return finish({ bank: "alfalah", holder, accountTail, periodStart, periodEnd, opening, closing, lines: attachCharges(lines, false) });
  },
};

/* ---------------------------------------------------------------------------
 * Standard Chartered — "Deposits Statement": Date · Description · Withdrawal · Deposit · Balance
 * A transaction's description sits around its amount row; each page opens with BALANCE B/F.
 * ------------------------------------------------------------------------- */
const SCB_DATE = /^(\d\d)([A-Za-z]{3})(\d\d)$/;
export const scb = {
  id: "scb", name: "Standard Chartered",
  detect: (pages) => /depositsstatement/i.test(flatText(pages)) && /withdrawal/i.test(pageText(pages)),
  read(pages) {
    let opening = null, closing = null, periodStart = null, periodEnd = null, holder = null, accountTail = null;
    const lines = [];
    const flat = flatText(pages, 1);
    const f = flat.match(/FromDate:(\d\d)\/(\d\d)\/(\d{4})/i), t = flat.match(/ToDate:(\d\d)\/(\d\d)\/(\d{4})/i);
    if (f) periodStart = isoOf(f[3], f[2], f[1]);
    if (t) periodEnd = isoOf(t[3], t[2], t[1]);
    const am = flat.match(/Account(?:No\.?|Number):?(\d[\d-]{5,})/i); if (am) accountTail = tailOf(am[1]);
    pages.forEach((page, pi) => {
      const rows = rowsOf(page, 1.5);
      const h = rows.find((r) => headerX(r, "withdrawal") != null && headerX(r, "deposit") != null);
      if (!h) return;
      if (pi === 0) { const nameRow = rows.find((r) => r.y > h.y && r.items[0].x < 200 && /^[A-Z][A-Z .'-]{4,}$/.test(cell(r, 0, 300))); if (nameRow) holder = cleanName(cell(r0(nameRow), 0, 300)); }
      const X = { desc: headerX(h, "description"), wd: headerX(h, "withdrawal"), dep: headerX(h, "deposit"), bal: headerX(h, "balance") };
      const B = { date: X.desc - 2, desc: X.wd - 2, wd: X.dep - 10, dep: X.bal - 12 };
      const body = rows.filter((r) => r.y < h.y);
      const anchors = body.filter((r) => isAmount(cell(r, B.dep, 1e9, { tight: true })));
      if (!anchors.length) return;
      const lowest = anchors[anchors.length - 1].y;
      const here = [];
      for (const a of anchors) {
        const desc = cell(a, B.date, B.desc), bal = amountOf(cell(a, B.dep, 1e9, { tight: true }));
        if (/balance\s*b\s*\/\s*f/i.test(desc)) { if (opening === null) opening = bal; continue; }
        if (/balance\s*c\s*\/\s*f|closing/i.test(desc)) { closing = bal; continue; }
        const dm = cell(a, -1e9, B.date, { tight: true }).match(SCB_DATE);
        const wd = amountOf(cell(a, B.desc, B.wd, { tight: true })), dep = amountOf(cell(a, B.wd, B.dep, { tight: true }));
        const l = { date: dm ? isoOf(2000 + +dm[3], MONTHS[dm[2].toLowerCase()], dm[1]) : null, parts: desc ? [{ y: a.y, s: desc }] : [], amount: wd || dep, dir: wd ? "out" : "in", balance: bal, y: a.y };
        here.push(l); lines.push(l);
      }
      // description rows belong to the nearest amount row on the page
      for (const r of body) {
        if (anchors.includes(r) || r.y < lowest - 14) continue;
        const s = cell(r, B.date, B.desc); if (!s || cell(r, B.desc, 1e9)) continue;
        let best = null; for (const l of here) if (!best || Math.abs(l.y - r.y) < Math.abs(best.y - r.y)) best = l;
        if (best && Math.abs(best.y - r.y) <= 14) best.parts.push({ y: r.y, s });
      }
    });
    const year = (periodEnd || "").slice(0, 4);
    for (const l of lines) {
      const parts = l.parts.sort((a, b) => b.y - a.y).map((p) => p.s);
      l.desc = parts.join(" "); delete l.parts; delete l.y;
      l.txnDate = l.date; l.payee = null;
      const d = l.desc;
      const on = d.match(/\bON\s+(\d\d)\/([A-Za-z]{3})/i);
      if (on && year && MONTHS[on[2].toLowerCase()]) {
        l.txnDate = isoOf(year, MONTHS[on[2].toLowerCase()], on[1]);
        // "ON 31/DEC" on a January statement is last year's December, never a day after the line itself
        if (l.date && l.txnDate > l.date) l.txnDate = isoOf(+year - 1, MONTHS[on[2].toLowerCase()], on[1]);
      }
      if (/atm\s*charges/i.test(d)) l.kind = "charge";
      else if (/atm\s*wdr/i.test(d)) l.kind = "atm";
      else if (/dc\s*txn/i.test(d)) { l.kind = "card"; const after = parts.find((p, i) => i > 0 && !/^pk-|^\*|^\d/i.test(p.trim()) && !/dc\s*txn/i.test(p)); l.payee = cleanName(after); }
      else if (/ubps|payment\s+of/i.test(d)) { l.kind = "bill"; l.payee = cleanName(parts[parts.length - 1]); }
      else if (/ibanking|ibft|trf|pk-\d/i.test(d)) l.kind = "transfer";
      else l.kind = "other";
    }
    return finish({ bank: "scb", holder, accountTail, periodStart, periodEnd, opening, closing, lines: attachCharges(lines, true) });
  },
};
const r0 = (r) => r;

/* ---------------------------------------------------------------------------
 * Faysal Bank — "Account Statement": Date · Description · Withdrawals · Deposits · Balance
 * ------------------------------------------------------------------------- */
const FAY_DATE = /^([A-Za-z]{3})\s*(\d\d),?\s*(\d{4})$/;
export const faysal = {
  id: "faysal", name: "Faysal Bank",
  detect: (pages) => /faysal/i.test(pageText(pages, pages.length)) && /withdrawals/i.test(pageText(pages)) && /deposits/i.test(pageText(pages)),
  read(pages) {
    let opening = null, closing = null, periodStart = null, periodEnd = null, holder = null, accountTail = null;
    const lines = [];
    const top = rowsOf(pages[0] || []).map(textOf).join(" | ");
    const pm = top.match(/Duration From:\s*([A-Za-z]{3})\s*(\d\d),\s*(\d{4}).*?To:\s*([A-Za-z]{3})\s*(\d\d),\s*(\d{4})/i);
    if (pm) { periodStart = isoOf(pm[3], MONTHS[pm[1].toLowerCase()], pm[2]); periodEnd = isoOf(pm[6], MONTHS[pm[4].toLowerCase()], pm[5]); }
    const hm = top.match(/Title:\s*([^|]+)/i); if (hm) holder = cleanName(hm[1]);
    const am = top.match(/Account\s*(?:No\.?|Number|#):?\s*(\d[\d-]{5,})/i); if (am) accountTail = tailOf(am[1]);
    for (const page of pages) {
      const rows = rowsOf(page);
      const h = rows.find((r) => headerX(r, "withdrawals") != null && headerX(r, "deposits") != null);
      if (!h) continue;
      const X = { wd: headerX(h, "withdrawals"), dep: headerX(h, "deposits"), bal: headerX(h, "balance") };
      const B = { date: 100, desc: X.wd - 2, wd: X.dep - 10, dep: X.bal - 12 };
      const body = rows.filter((r) => r.y < h.y);
      const anchors = body.filter((r) => FAY_DATE.test(cell(r, -1e9, B.date)) && isAmount(cell(r, B.dep, 1e9, { tight: true })));
      const here = [];
      for (const a of anchors) {
        const desc = cell(a, B.date, B.desc), bal = amountOf(cell(a, B.dep, 1e9, { tight: true }));
        if (/opening balance/i.test(desc)) { opening ??= bal; continue; }
        if (/closing balance/i.test(desc)) { closing = bal; continue; }
        const dm = cell(a, -1e9, B.date).match(FAY_DATE);
        const wd = amountOf(cell(a, B.desc, B.wd, { tight: true })), dep = amountOf(cell(a, B.wd, B.dep, { tight: true }));
        const l = { date: isoOf(dm[3], MONTHS[dm[1].toLowerCase()], dm[2]), parts: desc ? [{ y: a.y, s: desc }] : [], amount: wd || dep, dir: wd ? "out" : "in", balance: bal, y: a.y };
        here.push(l); lines.push(l);
      }
      for (const r of body) {
        if (anchors.includes(r) || cell(r, -1e9, B.date) || cell(r, B.desc, 1e9)) continue;
        const s = cell(r, B.date, B.desc); if (!s) continue;
        let best = null; for (const l of here) if (!best || Math.abs(l.y - r.y) < Math.abs(best.y - r.y)) best = l;
        if (best && Math.abs(best.y - r.y) <= 12) best.parts.push({ y: r.y, s });
      }
    }
    for (const l of lines) {
      l.desc = l.parts.sort((a, b) => b.y - a.y).map((p) => p.s).join(" "); delete l.parts; delete l.y;
      l.txnDate = l.date; l.payee = null;
      const d = l.desc;
      let m;
      if (/transaction fee|service charges|^wht\b|^fed\b|sales tax|excise/i.test(d)) l.kind = "charge";
      else if (/atm\s*cash/i.test(d)) l.kind = "atm";
      else if ((m = d.match(/debit card purchase at\s+(.+?)(?:,|ref\b|$)/i))) { l.kind = "card"; l.payee = cleanName(m[1]); }
      else if ((m = d.match(/(?:transferred to|received from)\s+(.+)/i))) { l.kind = "transfer"; l.payee = cleanName(m[1]); }
      else if (/funds\s*transfer|raast/i.test(d)) l.kind = "transfer";
      else l.kind = "other";
    }
    return finish({ bank: "faysal", holder, accountTail, periodStart, periodEnd, opening, closing, lines: attachCharges(lines, true) });
  },
};

export const BANKS = [alfalah, scb, faysal];
/** Which bank wrote this? (null = none of the readers know it) */
export const detectBank = (pages) => BANKS.find((b) => { try { return b.detect(pages); } catch { return false; } }) || null;
