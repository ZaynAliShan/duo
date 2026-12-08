"use client";
import { DESIGNS, NETWORKS } from "./BudgetCard";
import { useEffect, useState } from "react";
import { format, startOfMonth, subDays } from "date-fns";
import Sheet from "./Sheet";
import MiniCal from "./MiniCal";
import DateField from "./DateField";
import { useDuo } from "./DuoProvider";
import { acctEmoji } from "./AccountForm";
import { homePart } from "./ExpenseSentence";
import { pressOfficeKey, typedOffice, parseOfficeAmount, officeFmt } from "@/lib/office";
import { fromKey, keyOf, coupleNoonISO } from "@/lib/format";
import { compareBank, moveKind } from "@/lib/balance";

/** The sheets of the accounts page, each one sentence like the ＋ sheet:
 *   ＋ income      "Rs 85,000 from 🧑‍💻 Freelance into 👛 Personal, today."
 *   move money    "Rs 20,000 from 👛 Personal to 💵 Cash, today."           (never spending or income)
 *   the bank says "🔐 Vault: the bank says Rs 190,252.82 today."           (compared with what Duo expected)
 *  Amounts keep paisa. On a phone the area below rests on the number keys; on a laptop you type. */

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];
export const SOURCES = [["🧑‍💻", "Freelance"], ["💼", "Salary"], ["🎁", "Other"]];
const srcEmoji = (s) => (SOURCES.find((x) => x[1] === s) || ["💰"])[0];
const SENT = { id: null, name: "someone else", kind: "sent" };
let lastIncome = null; // { src, to } — what this device used last, so the next one starts there

function useTyping(active, amt, setAmt, onEnter) {
  useEffect(() => {
    if (!active) return;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (/^\d$/.test(e.key) || e.key === ".") { e.preventDefault(); setAmt(pressOfficeKey(amt, e.key)); }
      else if (e.key === "Backspace") { e.preventDefault(); setAmt(pressOfficeKey(amt, "⌫")); }
      else if (e.key === "Enter" && t?.tagName !== "BUTTON") { e.preventDefault(); onEnter?.(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active, amt, onEnter]);
}

const dayWordOf = (day, today) => {
  const y = keyOf(subDays(fromKey(today), 1));
  return day === today ? "today" : day === y ? "yesterday" : "on " + format(fromKey(day), "MMM d");
};

/** today · yesterday · another day (Duo's own calendar), never a day still to come */
function DayPick({ day, today, onPick }) {
  const [cal, setCal] = useState(null);
  const y = keyOf(subDays(fromKey(today), 1));
  return (
    <>
      <div className="pick-row" role="group" aria-label="which day?">
        <button type="button" className={"pick" + (day === today ? " on" : "")} aria-pressed={day === today} onClick={() => onPick(today)}>today</button>
        <button type="button" className={"pick" + (day === y ? " on" : "")} aria-pressed={day === y} onClick={() => onPick(y)}>yesterday</button>
        <button type="button" className={"pick" + (day !== today && day !== y ? " on" : "")} aria-expanded={!!cal}
          onClick={() => setCal(cal ? null : startOfMonth(fromKey(day || today)))}>📅 {day !== today && day !== y ? format(fromKey(day), "MMM d") : "another day"}</button>
      </div>
      {cal && <MiniCal month={cal} setMonth={setCal} today={today} max={today} selected={day} onPick={(k) => { setCal(null); onPick(k); }} />}
    </>
  );
}

function Keys({ amt, setAmt }) {
  return (
    <div className="keys">
      {KEYS.map((k) => (
        <button key={k} type="button" className={k === "." || k === "⌫" ? "soft" : ""} aria-label={k === "⌫" ? "delete the last digit" : k === "." ? "decimal point" : k}
          onClick={() => setAmt(pressOfficeKey(amt, k))}>{k}</button>
      ))}
    </div>
  );
}

/** the sentence's words: a button each, the highlighted one is what the area below is showing */
function useWords(part, setPart) {
  return (p, empty, label, children) => (
    <button type="button" className={"say-w" + (part === p ? " on" : "") + (empty ? " empty" : "")} aria-pressed={part === p} aria-label={label}
      onClick={() => setPart(p)}>{children}</button>
  );
}
const amtWord = (amt) => <span className="num">Rs {typedOffice(amt)}</span>;
const toAmt = (n) => (n == null ? "" : String(Math.round(Number(n) * 100) / 100));

/** Remove, in two taps (the second within six seconds). */
function useArm() {
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 6000); return () => clearTimeout(t); }, [armed]);
  return [armed, setArmed];
}

/* ---------------------------------------------------------------------------
 * ＋ income
 * ------------------------------------------------------------------------- */
export function IncomeSheet({ open, onClose, row, today, intoChoices, startInto }) {
  const { supabase, couple, me, toast } = useDuo();
  const home = homePart() === "cat" ? "to" : "amt";
  // starts on the card you were looking at, else where your last income went; the source you used last, else the first
  const blank = () => ({ amt: "", src: lastIncome?.src || SOURCES[0][1], to: startInto || (intoChoices.some((a) => a.id === lastIncome?.to) ? lastIncome.to : null), day: today, note: "" });
  const [v, setV] = useState(blank);
  const [part, setPart] = useState("amt");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useArm();
  const set = (p) => setV((x) => ({ ...x, ...p }));
  useEffect(() => {
    if (!open) return;
    setV(row ? { amt: toAmt(row.amount), src: row.source_label, to: row.account_id, day: row.received_on, note: row.note || "" } : blank());
    setPart(row ? "" : "amt"); setArmed(false);
  }, [open, row?.id, startInto]);
  const n = parseOfficeAmount(v.amt), to = intoChoices.find((a) => a.id === v.to);
  const missing = !n ? "amt" : !v.src ? "src" : !to ? "to" : null;
  const choose = (p) => { set(p); if (home === "amt") setPart("amt"); };
  const word = useWords(part, setPart);
  async function save() {
    if (missing) { setPart(missing); return; }
    setBusy(true);
    const rec = { amount: n, source_label: v.src, account_id: toLocked ? row.account_id : v.to, received_on: v.day, note: v.note.trim().slice(0, 120) };
    const { error } = row ? await supabase.from("income").update(rec).eq("id", row.id)
      : await supabase.from("income").insert({ ...rec, couple_id: couple.id, user_id: me.id });
    setBusy(false);
    if (error) { toast("that didn't save — " + error.message); return; }
    if (!row) lastIncome = { src: v.src, to: v.to };
    toast(row ? "income updated 💛" : `${officeFmt(n)} into ${to.name} 💛`); onClose();
  }
  async function remove() {
    if (!armed) { setArmed(true); return; }
    const { error } = await supabase.from("income").delete().eq("id", row.id);
    if (error) toast("couldn't remove it — " + error.message); else { toast("income removed"); onClose(); }
  }
  useTyping(open && part !== "note", v.amt, (amt) => set({ amt }), save);
  // a row a statement matched keeps its account: moved, it would drop out of every balance (the audit, 8 Dec)
  const toLocked = !!row?.statement_id;
  const hint = { amt: "how much came in?", src: "what was it?", to: toLocked ? "the bank's statement matched this on its account, so it stays there 💛 (take the statement out to change it)" : "into which account?", day: "when did it come in?", note: "a little note (optional)" }[part] || "tap an underlined word to change it";
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet money-sheet">
      <div className="ms-title">{row ? "edit income" : "＋ income"}</div>
      <div className="say-wrap">
        <p className="say">
          {word("amt", !n, "amount — change", amtWord(v.amt))}{" from "}
          <span className="say-g">{word("src", !v.src, "what was it? — change", v.src ? `${srcEmoji(v.src)} ${v.src}` : "where?")}</span>{" into "}
          <span className="say-g">{word("to", !to, "into which account — change", to ? `${acctEmoji(to)} ${to.name}` : "which account?")},</span>{" "}
          <span className="say-g">{word("day", false, "which day — change", dayWordOf(v.day, today))}.</span>
        </p>
        <button type="button" className={"say-note" + (part === "note" ? " on" : "")} onClick={() => setPart("note")}>{v.note ? `“${v.note}”` : "＋ add a note"}</button>
        <div className="say-hint" aria-live="polite">{hint}</div>
        <div className="say-area">
          {part === "amt" && <Keys amt={v.amt} setAmt={(amt) => set({ amt })} />}
          {part === "src" && <div className="pick-row" role="group" aria-label="what was it?">{SOURCES.map(([e, s]) => <button key={s} type="button" className={"pick" + (v.src === s ? " on" : "")} aria-pressed={v.src === s} onClick={() => choose({ src: s })}>{e} {s}</button>)}</div>}
          {part === "to" && !toLocked && <div className="pick-row" role="group" aria-label="into which account?">{intoChoices.map((a) => <button key={a.id} type="button" className={"pick" + (v.to === a.id ? " on" : "")} aria-pressed={v.to === a.id} onClick={() => choose({ to: a.id })}>{acctEmoji(a)} {a.name}</button>)}</div>}
          {part === "day" && <DayPick day={v.day} today={today} onPick={(k) => choose({ day: k })} />}
          {part === "note" && <NoteBox value={v.note} onChange={(note) => set({ note })} onDone={() => setPart(home === "amt" ? "amt" : "")} />}
        </div>
      </div>
      <div className="sheet-foot">
        {row && <button className="ms-remove" onClick={remove}>{armed ? "really remove it? tap again 🥺" : "remove this income"}</button>}
        <button className="save-btn" disabled={busy || (missing && missing === part)} onClick={save}>
          {busy ? "saving…" : !n ? "how much? ↑" : missing === "src" ? "what was it? →" : missing === "to" ? "into which account? →" : row ? "Save it 💛" : "Save the income 💛"}
        </button>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------------------
 * move money
 * ------------------------------------------------------------------------- */
/** `bankAcct`: the card whose statement matched this move (when one did). That side keeps its card — moved, the move
 *  would leave that card's statement and every balance (the audit, 8 Dec); the other side can still be corrected. */
export function MoveSheet({ open, onClose, row, today, mine, startFrom, bankAcct = null }) {
  const { supabase, couple, me, toast } = useDuo();
  const home = homePart() === "cat" ? "to" : "amt";
  const blank = () => ({ amt: "", from: startFrom || mine.find((a) => a.kind !== "cash")?.id || null, to: undefined, day: today, note: "" });
  const [v, setV] = useState(blank);
  const [part, setPart] = useState("amt");
  const [busy, setBusy] = useState(false);
  const [armed, setArmed] = useArm();
  const set = (p) => setV((x) => ({ ...x, ...p }));
  useEffect(() => {
    if (!open) return;
    setV(row ? { amt: toAmt(row.amount), from: row.from_account, to: row.to_account, day: row.moved_on, note: row.note || "" } : blank());
    setPart(row ? "" : "amt"); setArmed(false);
  }, [open, row?.id, startFrom]);
  const n = parseOfficeAmount(v.amt);
  const from = mine.find((a) => a.id === v.from);
  const to = v.to === null ? SENT : mine.find((a) => a.id === v.to); // undefined = not chosen yet
  const toChoices = [...mine.filter((a) => a.id !== v.from), SENT];
  const missing = !n ? "amt" : !from ? "from" : !to ? "to" : null;
  const choose = (p) => { set(p); if (home === "amt") setPart("amt"); };
  const word = useWords(part, setPart);
  const label = (a) => (a.kind === "sent" ? "🤝 someone else" : `${acctEmoji(a)} ${a.name}`);
  async function save() {
    if (missing) { setPart(missing); return; }
    setBusy(true);
    const target = to.kind === "sent" ? null : to;
    const rec = { kind: moveKind(target), from_account: from.id, to_account: target?.id || null, amount: n, moved_on: v.day, note: v.note.trim().slice(0, 120) };
    const { error } = row ? await supabase.from("account_moves").update(rec).eq("id", row.id)
      : await supabase.from("account_moves").insert({ ...rec, couple_id: couple.id, user_id: me.id });
    setBusy(false);
    if (error) { toast("that didn't save — " + error.message); return; }
    toast(row ? "move updated 💛" : `moved ${officeFmt(n)} — not counted as spending 💛`); onClose();
  }
  async function remove() {
    if (!armed) { setArmed(true); return; }
    const { error } = await supabase.from("account_moves").delete().eq("id", row.id);
    if (error) toast("couldn't remove it — " + error.message); else { toast("move removed"); onClose(); }
  }
  useTyping(open && part !== "note", v.amt, (amt) => set({ amt }), save);
  const lockFrom = !!row?.statement_id && !!bankAcct && row.from_account === bankAcct;
  const lockTo = !!row?.statement_id && !!bankAcct && row.to_account === bankAcct;
  const LOCKED = "the bank's statement matched this on this card, so it stays there 💛 (take the statement out to change it)";
  const hint = { amt: "how much?", from: lockFrom ? LOCKED : "out of which account?", to: lockTo ? LOCKED : "where did it go?", day: "when?", note: v.to === null ? "who was it for? (optional)" : "a little note (optional)" }[part] || "tap an underlined word to change it";
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet money-sheet">
      <div className="ms-title">{row ? "edit this move" : "move money"} <small>not spending, not income</small></div>
      <div className="say-wrap">
        <p className="say">
          {word("amt", !n, "amount — change", amtWord(v.amt))}{" from "}
          <span className="say-g">{word("from", !from, "from which account — change", from ? label(from) : "which account?")}</span>{" to "}
          <span className="say-g">{word("to", !to, "to where — change", to ? label(to) : "where?")},</span>{" "}
          <span className="say-g">{word("day", false, "which day — change", dayWordOf(v.day, today))}.</span>
        </p>
        <button type="button" className={"say-note" + (part === "note" ? " on" : "")} onClick={() => setPart("note")}>{v.note ? `“${v.note}”` : v.to === null ? "＋ who was it for?" : "＋ add a note"}</button>
        <div className="say-hint" aria-live="polite">{hint}</div>
        <div className="say-area">
          {part === "amt" && <Keys amt={v.amt} setAmt={(amt) => set({ amt })} />}
          {part === "from" && !lockFrom && <div className="pick-row" role="group" aria-label="from which account?">{mine.map((a) => <button key={a.id} type="button" className={"pick" + (v.from === a.id ? " on" : "")} aria-pressed={v.from === a.id} onClick={() => choose({ from: a.id, to: v.to === a.id ? undefined : v.to })}>{label(a)}</button>)}</div>}
          {part === "to" && !lockTo && <div className="pick-row" role="group" aria-label="to where?">{toChoices.map((a) => <button key={a.id || "sent"} type="button" className={"pick" + ((a.kind === "sent" ? v.to === null : v.to === a.id) ? " on" : "")} onClick={() => choose({ to: a.kind === "sent" ? null : a.id })}>{label(a)}</button>)}</div>}
          {part === "day" && <DayPick day={v.day} today={today} onPick={(k) => choose({ day: k })} />}
          {part === "note" && <NoteBox value={v.note} onChange={(note) => set({ note })} onDone={() => setPart(home === "amt" ? "amt" : "")} />}
        </div>
      </div>
      <div className="sheet-foot">
        {row && <button className="ms-remove" onClick={remove}>{armed ? "really remove it? tap again 🥺" : "remove this move"}</button>}
        <button className="save-btn" disabled={busy || (missing && missing === part)} onClick={save}>
          {busy ? "saving…" : !n ? "how much? ↑" : missing === "from" ? "from which account? →" : missing === "to" ? "where did it go? →" : row ? "Save it 💛" : "Move it 💛"}
        </button>
      </div>
    </Sheet>
  );
}

/* ---------------------------------------------------------------------------
 * the bank says…  — a typed closing balance, compared with what Duo expected that day
 * ------------------------------------------------------------------------- */
export function BankSheet({ open, onClose, acct, today, mine, expectedOn, startOn = () => null }) {
  const { supabase, couple, me, toast, tz, categories, officeReady } = useDuo();
  const [v, setV] = useState({ amt: "", day: today, acct: acct?.id });
  const [part, setPart] = useState("amt");
  const [fix, setFix] = useState(null);   // what to do with a difference: office · general · income · null (leave it)
  const [cat, setCat] = useState(null);
  const [busy, setBusy] = useState(false);
  const set = (p) => setV((x) => ({ ...x, ...p }));
  useEffect(() => { if (open) { setV({ amt: "", day: today, acct: acct?.id }); setPart("amt"); setFix(null); setCat(null); } }, [open, acct?.id]);
  const a = mine.find((x) => x.id === v.acct) || acct;
  const n = parseOfficeAmount(v.amt) ?? (/^0+(\.0{0,2})?$/.test(String(v.amt).trim()) ? 0 : null); // an emptied account says 0
  const expected = a ? expectedOn(a, v.day) : null;
  const cmp = n != null && expected != null ? compareBank(expected, n) : null;
  const officeOn = officeReady && !!me?.office_on;
  const word = useWords(part, setPart);
  const cats = categories.filter((c) => !c.archived);
  useEffect(() => { setFix(null); setCat(null); }, [cmp?.same, cmp && cmp.diff < 0]);
  async function save() {
    if (n == null) { setPart("amt"); return; }
    if (fix === "general" && !cat) return;
    const was = startOn(a); // a number for a day before the one the balance follows now is kept, but doesn't take over
    setBusy(true);
    // the difference, logged on the bank's day: it shows in Spending / Office / income, and the balance (which
    // follows the bank from that day on) doesn't count it twice. It is saved BEFORE the bank's number: a number for
    // today is "as of now" (decision 28), so only what is saved after it counts on top — the difference is inside it.
    const d = cmp ? Math.abs(cmp.diff) : 0;
    let e2 = null, made = null;
    const keep = (r) => { e2 = r.error; if (!r.error && r.data) made = r.data; };
    if (fix === "office" && d) keep(await supabase.from("office_expenses").insert({ couple_id: couple.id, user_id: me.id, item: "Not logged (bank check)", amount: d, account_id: a.id, spent_on: v.day }).select("id").single().then((r) => ({ ...r, data: r.data && { t: "office_expenses", id: r.data.id } })));
    if (fix === "general" && d) keep(await supabase.from("entries").insert({ couple_id: couple.id, user_id: me.id, kind: "expense", amount: Math.max(1, Math.round(d)), category_id: cat, account_id: a.id, note: "not logged (bank check)", happened_at: coupleNoonISO(v.day, tz) }).select("id").single().then((r) => ({ ...r, data: r.data && { t: "entries", id: r.data.id } })));
    if (fix === "income" && d) keep(await supabase.from("income").insert({ couple_id: couple.id, user_id: me.id, account_id: a.id, amount: d, source_label: "Other", note: "from the bank check", received_on: v.day }).select("id").single().then((r) => ({ ...r, data: r.data && { t: "income", id: r.data.id } })));
    const { error } = await supabase.from("statements").insert({ couple_id: couple.id, account_id: a.id, user_id: me.id, entered: "typed", period_end: v.day, closing_balance: n });
    if (error) {
      if (made) await supabase.from(made.t).delete().eq("id", made.id); // nothing half-saved
      setBusy(false); toast("that didn't save — " + error.message); return;
    }
    setBusy(false);
    if (e2) toast("the balance is set, but the difference didn't save — " + e2.message);
    else toast(was && v.day < was ? `saved — ${a.name} still follows the newer number from ${format(fromKey(was), "d MMM")}` : `${a.name} now follows the bank: ${officeFmt(n)} 💛`);
    onClose();
  }
  useTyping(open && part === "amt", v.amt, (amt) => set({ amt }), save);
  if (!a) return null;
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet money-sheet">
      <div className="ms-title">the bank says…</div>
      <div className="say-wrap">
        <p className="say">
          <span className="say-g">{word("acct", false, "which account — change", `${acctEmoji(a)} ${a.name}`)}:</span>{" the bank says "}
          {word("amt", n == null, "the bank's balance — change", amtWord(v.amt))}{" "}
          <span className="say-g">{word("day", false, "which day — change", dayWordOf(v.day, today))}.</span>
        </p>
        {cmp && (cmp.same
          ? <div className="ms-verdict ok">matches Duo ✓</div>
          : <div className="ms-verdict">
              {cmp.diff < 0 ? <>{officeFmt(-cmp.diff)} less than Duo expected — spent but not logged?</> : <>{officeFmt(cmp.diff)} more than Duo expected</>}
              <div className="ms-opts" role="group" aria-label="what to do with the difference">
                {cmp.diff < 0 && officeOn && <button type="button" className={"pick" + (fix === "office" ? " on" : "")} aria-pressed={fix === "office"} onClick={() => setFix(fix === "office" ? null : "office")}>log it as 🏢 Office</button>}
                {cmp.diff < 0 && <button type="button" className={"pick" + (fix === "general" ? " on" : "")} aria-pressed={fix === "general"} onClick={() => setFix(fix === "general" ? null : "general")}>log it as General</button>}
                {cmp.diff > 0 && <button type="button" className={"pick" + (fix === "income" ? " on" : "")} aria-pressed={fix === "income"} onClick={() => setFix(fix === "income" ? null : "income")}>add it as income</button>}
                <button type="button" className={"pick" + (!fix ? " on" : "")} aria-pressed={!fix} onClick={() => setFix(null)}>leave it</button>
              </div>
              {fix === "general" && <div className="tiles ms-cats" role="group" aria-label="what was it?">{cats.map((c) => <button key={c.id} type="button" className={"tile" + (cat === c.id ? " on" : "")} aria-pressed={cat === c.id} onClick={() => setCat(c.id)}><span className="e" aria-hidden="true">{c.emoji}</span><span className="n">{c.name}</span></button>)}</div>}
            </div>)}
        {!cmp && <div className="say-hint" aria-live="polite">{part === "acct" ? "which account?" : part === "day" ? "the day of the bank's number" : "type the balance the bank shows"}</div>}
        <div className="say-area">
          {part === "amt" && <Keys amt={v.amt} setAmt={(amt) => set({ amt })} />}
          {part === "acct" && <div className="pick-row" role="group" aria-label="which account?">{mine.filter((x) => x.tracked).map((x) => <button key={x.id} type="button" className={"pick" + (v.acct === x.id ? " on" : "")} onClick={() => { set({ acct: x.id }); setPart("amt"); }}>{acctEmoji(x)} {x.name}</button>)}</div>}
          {part === "day" && <DayPick day={v.day} today={today} onPick={(k) => { set({ day: k }); setPart("amt"); }} />}
        </div>
      </div>
      <div className="sheet-foot">
        <button className="save-btn" disabled={busy || n == null || (fix === "general" && !cat)} onClick={save}>
          {busy ? "saving…" : n == null ? "what does the bank say? ↑" : fix === "general" && !cat ? "what was it? ↑" : "Set the balance 💛"}
        </button>
      </div>
    </Sheet>
  );
}

function NoteBox({ value, onChange, onDone }) {
  return (
    <div className="say-notebox">
      <input className="note-input" autoFocus maxLength={60} placeholder="add a little note…" aria-label="note" value={value}
        onChange={(e) => onChange(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); onDone(); } }} />
      <button type="button" className="pick on" onClick={onDone}>done ✓</button>
    </div>
  );
}

/* ---------------------------------------------------------------------------
 * a card in the wallet: keep a balance for it, how it looks, where it starts
 * ------------------------------------------------------------------------- */
export const WALLET_COLORS = ["#E8A95B", "#7FA477", "#8E9CC9", "#D98BA6", "#6FB3B8", "#C9A26B"];
const EMOJIS = ["💳", "🏦", "🗂️", "🔐", "👛", "💼", "🏠", "✈️"];
export function CardSheet({ open, onClose, acct, today, mine }) {
  const { supabase, couple, me, toast, reload, budgetReady, accounts } = useDuo();
  const cards = mine.filter((a) => a.kind !== "cash");
  const officeMoneyReady = accounts.length > 0 && "holds_office" in accounts[0]; // the column comes with its migration
  const untracked = cards.filter((a) => !a.tracked);
  const [pick, setPick] = useState(null); // which account (null = a new one)
  const [f, setF] = useState({});
  const [busy, setBusy] = useState(false);
  const set = (p) => setF((x) => ({ ...x, ...p }));
  const load = (a) => setF(a ? { name: a.name, label: a.label || "", emoji: a.emoji || "💳", color: a.color || WALLET_COLORS[cards.indexOf(a) % WALLET_COLORS.length], bal: a.opening_balance != null ? toAmt(a.opening_balance) : "", on: a.opening_on || today, tracked: true, design: a.design || "plain", network: a.network || null, office: !!a.holds_office }
    : { name: "", label: "", emoji: "🏦", color: WALLET_COLORS[cards.length % WALLET_COLORS.length], bal: "", on: today, tracked: true, design: "plain", network: null, office: false });
  useEffect(() => { if (!open) return; const a = acct || untracked[0] || null; setPick(a?.id || null); load(a); }, [open, acct?.id]);
  const a = cards.find((x) => x.id === pick) || null;
  const name = (f.name || "").trim().replace(/\s+/g, " ").slice(0, 24);
  const bal = f.bal === "" ? null : parseOfficeAmount(f.bal) ?? (/^0+(\.0{0,2})?$/.test(String(f.bal).trim()) ? 0 : undefined); // "0", "0.00": an empty card is fine
  const taken = !!name && mine.some((x) => x.id !== pick && x.name.trim().toLowerCase() === name.toLowerCase());
  const ok = name && !taken && bal !== undefined;
  async function save() {
    if (!ok) return;
    setBusy(true);
    const rec = { name, label: f.label.trim().slice(0, 40) || null, emoji: f.emoji, color: f.color, tracked: true, opening_balance: bal, opening_on: bal == null ? null : f.on };
    // how it looks on Budget (the columns come with the Budget migration)
    if (budgetReady) { rec.design = f.design === "plain" ? null : f.design; rec.network = f.network || null; }
    if (officeMoneyReady) rec.holds_office = !!f.office;
    const { error } = a ? await supabase.from("accounts").update(rec).eq("id", a.id)
      : await supabase.from("accounts").insert({ ...rec, couple_id: couple.id, owner_id: me.id, kind: "card", sort: mine.length });
    if (error) { setBusy(false); toast(error.code === "23505" ? `you already have one called ${name} 💛` : "that didn't save — " + error.message); return; }
    await reload(); setBusy(false); toast(`${name} is in your wallet 💛`); onClose();
  }
  async function stop() {
    setBusy(true);
    const { error } = await supabase.from("accounts").update({ tracked: false }).eq("id", a.id);
    if (!error) await reload();
    setBusy(false); if (error) toast("that didn't save — " + error.message); else { toast(`${a.name} left the wallet — it's still a "paid with" choice`); onClose(); }
  }
  return (
    <Sheet open={open} onClose={onClose} className="money-sheet card-sheet">
      <div className="ms-title">{acct ? "this card" : "keep a balance for a card"}</div>
      {!acct && (
        <div className="pick-row" role="group" aria-label="which card?">
          {untracked.map((x) => <button key={x.id} type="button" className={"pick" + (pick === x.id ? " on" : "")} onClick={() => { setPick(x.id); load(x); }}>{acctEmoji(x)} {x.name}</button>)}
          <button type="button" className={"pick" + (pick === null ? " on" : "")} onClick={() => { setPick(null); load(null); }}>＋ a new one</button>
        </div>
      )}
      <div className="cs-preview" style={{ "--c": f.color }}><span>{f.emoji} {name || "name it"}</span><small>{f.label}</small></div>
      <label className="cs-row"><span>name</span><input className="note-input" maxLength={24} value={f.name || ""} placeholder="Office Account" onChange={(e) => set({ name: e.target.value })} /></label>
      {taken && <div className="tiny">you already have one called {name}</div>}
      <label className="cs-row"><span>under the name <small>optional</small></span><input className="note-input" maxLength={40} value={f.label || ""} placeholder="the bank, or who it's for" onChange={(e) => set({ label: e.target.value })} /></label>
      <div className="cs-row"><span>look</span><div className="cs-looks">
        <div className="cs-emojis" role="group" aria-label="emoji">{EMOJIS.map((e) => <button key={e} type="button" className={f.emoji === e ? "on" : ""} aria-pressed={f.emoji === e} onClick={() => set({ emoji: e })}>{e}</button>)}</div>
        <div className="cs-colors" role="group" aria-label="colour">{WALLET_COLORS.map((c) => <button key={c} type="button" className={f.color === c ? "on" : ""} style={{ background: c }} aria-label={"colour " + c} aria-pressed={f.color === c} onClick={() => set({ color: c })} />)}</div>
      </div></div>
      {officeMoneyReady && <div className="cs-row"><span>whose money <small>office money is kept out of your total</small></span>
        <div className="pick-row" role="radiogroup" aria-label="whose money is in it">
          <button type="button" role="radio" aria-checked={!f.office} className={"pick" + (!f.office ? " on" : "")} onClick={() => set({ office: false })}>mine</button>
          <button type="button" role="radio" aria-checked={!!f.office} className={"pick" + (f.office ? " on" : "")} onClick={() => set({ office: true })}>🏢 office money</button>
        </div></div>}
      {budgetReady && <div className="cs-row"><span>on Budget <small>how this card looks there</small></span><div className="cs-looks">
        <div className="cs-designs" role="radiogroup" aria-label="card design">{DESIGNS.map((x) => (
          <button key={x.id} type="button" role="radio" aria-checked={(f.design || "plain") === x.id} className={"cs-design d-" + x.id + ((f.design || "plain") === x.id ? " on" : "")}
            style={x.id === "plain" ? { "--c": f.color } : undefined} onClick={() => set({ design: x.id })}><i aria-hidden="true" />{x.name}</button>))}</div>
        <div className="pick-row" role="radiogroup" aria-label="card network">{NETWORKS.map((x) => (
          <button key={x.name} type="button" role="radio" aria-checked={(f.network || null) === x.id} className={"pick" + ((f.network || null) === x.id ? " on" : "")} onClick={() => set({ network: x.id })}>{x.name}</button>))}</div>
      </div></div>}
      <div className="cs-row"><span>the bank's balance <small>what the bank shows, and the day</small></span>
        <div className="cs-bal"><input className="note-input" inputMode="decimal" value={f.bal || ""} placeholder="Rs 0.00" aria-label="starting balance" onChange={(e) => set({ bal: e.target.value.replace(/[^\d.,]/g, "") })} />
          <DateField className="df-small" value={f.on || today} max={today} ariaLabel="the day of that balance" onChange={(k) => k && set({ on: k })} /></div></div>
      {bal === undefined && <div className="tiny">that doesn't look like an amount</div>}
      <div className="tiny cs-note">Duo counts what you log on this card after that day. About once a month it asks for the bank's number again.</div>
      <div className="sheet-foot">
        {a?.tracked && <button className="ms-remove" disabled={busy} onClick={stop}>take it out of the wallet</button>}
        <button className="save-btn" disabled={busy || !ok} onClick={save}>{busy ? "saving…" : !name ? "name it ↑" : a?.tracked ? "Save it 💛" : "Put it in the wallet 💛"}</button>
      </div>
    </Sheet>
  );
}
