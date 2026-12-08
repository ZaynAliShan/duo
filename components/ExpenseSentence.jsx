"use client";
import { useEffect, useRef, useState } from "react";
import { format, startOfMonth, subDays } from "date-fns";
import { useDuo } from "./DuoProvider";
import AccountForm, { acctEmoji } from "./AccountForm";
import MiniCal from "./MiniCal";
import { fromKey, keyOf } from "@/lib/format";
import { pressOfficeKey, typedOffice, suggestItems } from "@/lib/office";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"];
// office money keeps paisa, so its keys have a point where household money has 00
const OFFICE_KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "⌫"];
/** one key on the amount: whole rupees, at most 7 digits, never a leading zero */
export const pressKey = (amt, k) => {
  const a = (k === "⌫" ? amt.slice(0, -1) : (amt + k).slice(0, 7)).replace(/^0+/, "");
  return a;
};
/** where the area below the sentence rests: the keys on a phone; on a laptop you type, so the categories show */
export const homePart = () => (typeof window !== "undefined" && matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)").matches ? "cat" : "amt");

const HINT = { amt: "type the amount", cat: "what was it?", pay: "what did you pay with?", day: "when was it?", note: "a little note (optional)" };
const OFFICE_HINT = { ...HINT, cat: "what was it? type it, or tap a recent one" };
const RESTING = "tap an underlined word to change it"; // an edit opens with nothing expanded

/** An expense, written as one sentence: "Rs 450 for 🍜 Food, paid with 💵 Cash, today."
 *  Every underlined word is a button; the area underneath swaps between the keys and that word's choices.
 *  v = { amt:'450', cat:<category id>|null, acct:<account id>|null, day:'YYYY-MM-DD', note:'', item:'' }
 *  office: the second word is the item ("Rs 450 for Printer paper, …"), typed with suggestions from `items`
 *  (itemIndex of your office rows); amounts keep paisa. */
/** `payLocked` (a sentence): the card can't change here — a bank statement matched this row on its card, so the
 *  "paid with" word only says why (the audit, 8 Dec: a matched row moved to another card left every balance). */
export default function ExpenseSentence({ v, set, part, setPart, home = "amt", today, payChoices, showPay, payLocked = null, active, onEnter, office = false, items = [] }) {
  const { categories } = useDuo();
  const [adding, setAdding] = useState(false);
  const [calMonth, setCalMonth] = useState(null);
  const yesterday = keyOf(subDays(fromKey(today), 1));
  const cats = categories.filter((c) => !c.archived || c.id === v.cat);
  const cat = categories.find((c) => c.id === v.cat) || null;
  const acc = payChoices.find((a) => a.id === v.acct) || null;
  const n = Number(v.amt || 0);
  const press = office ? pressOfficeKey : pressKey;
  const item = (v.item || "").trim();
  const dayWord = v.day === today ? "today" : v.day === yesterday ? "yesterday" : "on " + format(fromKey(v.day || today), "MMM d");

  useEffect(() => { if (part !== "pay") setAdding(false); if (part !== "day") setCalMonth(null); }, [part]);
  // a calendar or the add-a-card form makes the sheet taller than a small phone: bring it into view
  // (the sheet's scroll-padding keeps it clear of the pinned button)
  const moreRef = useRef();
  useEffect(() => {
    if (!adding && !calMonth) return;
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    const t = setTimeout(() => moreRef.current?.scrollIntoView({ block: "nearest", behavior: calm ? "auto" : "smooth" }), 60);
    return () => clearTimeout(t);
  }, [adding, !!calMonth]);

  // a keyboard types the amount from anywhere in the sheet (this is what replaces the pad on a laptop)
  useEffect(() => {
    if (!active) return;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target;
      if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.tagName === "SELECT" || t.isContentEditable)) return;
      if (/^\d$/.test(e.key) || (office && e.key === ".")) { e.preventDefault(); set({ amt: press(v.amt, e.key) }); }
      else if (e.key === "Backspace") { e.preventDefault(); set({ amt: press(v.amt, "⌫") }); }
      else if (e.key === "Enter" && t?.tagName !== "BUTTON") { e.preventDefault(); onEnter?.(); }
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [active, v.amt, onEnter, office]);

  const word = (p, empty, label, children) => (
    <button type="button" className={"say-w" + (part === p ? " on" : "") + (empty ? " empty" : "")} aria-pressed={part === p} aria-label={label}
      onClick={() => setPart(p)}>{children}</button>
  );
  // After a choice: a phone goes back to its number keys (they're how you type there). A laptop has no keys to
  // go back to, so the highlight stays on the word you just changed — it never jumps to another word by itself.
  const choose = (patch) => { set(patch); if (home === "amt") setPart("amt"); };
  // the note isn't a word in the sentence, so closing it returns to wherever you were before opening it
  const before = useRef(home);
  useEffect(() => { if (part !== "note") before.current = part; }, [part]);
  const closeNote = () => setPart(home === "amt" ? "amt" : before.current || home);

  return (
    <div className="say-wrap">
      {/* each word keeps its comma or full stop on the same line (.say-g never breaks inside) */}
      <p className="say">
        {word("amt", !n, `amount, Rs ${office ? typedOffice(v.amt) : n} — change`, <span className="num">Rs {office ? typedOffice(v.amt) : n ? n.toLocaleString("en-PK") : "0"}</span>)}{" for "}
        {office
          // the underline and highlight sit under each line of a long item (not under the whole box), and the comma stays with its last word
          ? <span className={"say-g say-item" + (item.length > 28 ? " long" : "")}>{word("cat", !item, item ? `item, ${item} — change` : "say what it was", <><span className="say-u">{item || "what?"}</span>,</>)}</span>
          : <span className="say-g">{word("cat", !cat, cat ? `category, ${cat.name} — change` : "pick what it was", cat ? `${cat.emoji} ${cat.name}` : "something")},</span>}{" "}
        {showPay ? <><span className="say-g">paid with</span>{" "}<span className="say-g">{word("pay", !acc, acc ? `paid with ${acc.name} — change` : "pick what you paid with", acc ? `${acctEmoji(acc)} ${acc.name}` : "cash or card?")}{acc ? "," : ""}</span>{" "}</> : null}
        <span className="say-g">{word("day", false, `${dayWord} — change the day`, dayWord)}.</span>
      </p>
      <button type="button" className={"say-note" + (part === "note" ? " on" : "")} onClick={() => setPart("note")}>
        {v.note ? `“${v.note}”` : "＋ add a note"}
      </button>
      <div className="say-hint" aria-live="polite">{(office ? OFFICE_HINT : HINT)[part] || RESTING}</div>

      <div className="say-area">
        {part === "amt" && (
          <div className="keys">
            {(office ? OFFICE_KEYS : KEYS).map((k) => (
              <button key={k} type="button" className={k === "00" || k === "⌫" || k === "." ? "soft" : ""} aria-label={k === "⌫" ? "delete the last digit" : k === "." ? "decimal point" : k}
                onClick={() => set({ amt: press(v.amt, k) })}>{k}</button>
            ))}
          </div>
        )}

        {part === "cat" && office && (
          <ItemFind value={v.item || ""} onType={(t) => set({ item: t })} items={items} today={today} onPick={(t) => choose({ item: t.trim() })} />
        )}

        {part === "cat" && !office && (
          <div className="tiles" role="group" aria-label="what was it?">
            {cats.map((c) => (
              <button key={c.id} type="button" className={"tile" + (v.cat === c.id ? " on" : "")} aria-pressed={v.cat === c.id}
                onClick={() => choose({ cat: c.id })}><span className="e" aria-hidden="true">{c.emoji}</span><span className="n">{c.name}</span></button>
            ))}
          </div>
        )}

        {part === "pay" && payLocked && <p className="say-hint">{payLocked}</p>}
        {part === "pay" && !payLocked && (
          <>
            {/* General needs "paid with": tapping the chosen one keeps it (Zain, 6 Dec). Office may be untagged: tapping it again clears it */}
            <div className="pick-row" role="group" aria-label="paid with">
              {payChoices.map((a) => (
                <button key={a.id} type="button" className={"pick" + (v.acct === a.id ? " on" : "")} aria-pressed={v.acct === a.id}
                  onClick={() => choose({ acct: office && v.acct === a.id ? null : a.id })}>{acctEmoji(a)} {a.name}</button>
              ))}
              <button type="button" className={"pick add" + (adding ? " on" : "")} aria-expanded={adding} aria-label="add a card or another payment method"
                onClick={() => setAdding((x) => !x)}>＋</button>
            </div>
            {adding && <div ref={moreRef}><AccountForm focus onCancel={() => setAdding(false)} onAdded={(a) => { setAdding(false); choose({ acct: a.id }); }} /></div>}
          </>
        )}

        {part === "day" && (
          <>
            <div className="pick-row" role="group" aria-label="when was it?">
              <button type="button" className={"pick" + (v.day === today ? " on" : "")} aria-pressed={v.day === today} onClick={() => choose({ day: today })}>today</button>
              <button type="button" className={"pick" + (v.day === yesterday ? " on" : "")} aria-pressed={v.day === yesterday} onClick={() => choose({ day: yesterday })}>yesterday</button>
              <button type="button" className={"pick" + (v.day !== today && v.day !== yesterday ? " on" : "")} aria-expanded={!!calMonth}
                onClick={() => setCalMonth(calMonth ? null : startOfMonth(fromKey(v.day || today)))}>📅 {v.day !== today && v.day !== yesterday ? format(fromKey(v.day), "MMM d") : "another day"}</button>
            </div>
            {calMonth && <div ref={moreRef}><MiniCal month={calMonth} setMonth={setCalMonth} today={today} selected={v.day} onPick={(k) => choose({ day: k })} /></div>}
          </>
        )}

        {part === "note" && (
          <div className="say-notebox">
            <input className="note-input" autoFocus maxLength={60} placeholder="add a little note…" aria-label="note" value={v.note}
              onChange={(e) => set({ note: e.target.value })} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); closeNote(); } }} />
            <button type="button" className="pick on" onClick={closeNote}>done ✓</button>
          </div>
        )}
      </div>
    </div>
  );
}

/** "Type to find": nothing typed shows your 3 latest items; typing narrows to the items that match (3–4 at most),
 *  with what you typed offered as a new item on the last line. Enter takes an exact match, or what you typed. */
const dayWord = (d, today) => {
  if (!d) return "";
  const n = Math.round((fromKey(today) - fromKey(d)) / 864e5);
  return n === 0 ? "today" : n === 1 ? "yesterday" : format(fromKey(d), "d MMM");
};
export function Marked({ text, q }) {
  const i = q ? text.toLowerCase().indexOf(q.toLowerCase()) : -1;
  if (i < 0) return text;
  return <>{text.slice(0, i)}<mark>{text.slice(i, i + q.length)}</mark>{text.slice(i + q.length)}</>;
}
export function ItemFind({ value, onType, items, today, onPick, autoFocus = true }) {
  const ref = useRef();
  // what the box opened with (an edit opens holding the item) or last picked: until you type something else,
  // that is not a search — you see your recent items, never the item you already have
  const [base, setBase] = useState(value);
  const typed = value !== base;
  const q = value.trim(), sug = suggestItems(items.filter((x) => x.t !== q), typed ? value : "");
  useEffect(() => { if (!autoFocus) return; ref.current?.focus({ preventScroll: true }); if (value) ref.current?.select(); }, []);
  const pick = (t) => { setBase(t); onPick(t); };
  const take = () => { if (!q) return; const hit = items.find((x) => x.t.toLowerCase() === q.toLowerCase()); pick(hit ? hit.t : q); };
  return (
    <div className="find-box">
      <div className="find-field">
        <input ref={ref} maxLength={120} placeholder="what was it?" aria-label="what was it?" value={value} autoComplete="off"
          onFocus={(e) => { if (!typed && value) e.target.select(); }}
          onChange={(e) => onType(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); take(); } }} />
        {value && <button type="button" className="find-clear" aria-label="clear what you typed" onClick={() => { onType(""); ref.current?.focus(); }}>✕</button>}
      </div>
      <div className="find-list">
        {sug.recent && sug.list.length > 0 && <div className="find-lbl">recent</div>}
        {sug.list.map((x) => (
          <button type="button" key={x.t} className="find-i" onClick={() => pick(x.t)}>
            <span className="t"><Marked text={x.t} q={sug.recent ? "" : q} /></span>
            <small>{!sug.recent && x.n > 1 ? `${x.n}×` : dayWord(x.d, today)}</small>
          </button>
        ))}
        {sug.add && <button type="button" className="find-i new" onClick={() => pick(sug.add)}><span className="t">＋ new item: <em>{sug.add}</em></span></button>}
        {sug.recent && !sug.list.length && <div className="find-empty">type what it was — next time it'll be a tap away</div>}
      </div>
    </div>
  );
}
