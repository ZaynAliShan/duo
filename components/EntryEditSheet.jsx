"use client";
import { useCallback, useEffect, useState } from "react";
import Sheet from "./Sheet";
import DateField from "./DateField";
import { useDuo } from "./DuoProvider";
import ExpenseSentence, { homePart } from "./ExpenseSentence";
import { MOMENT_TAGS } from "@/lib/palette";
import { dayKey, todayKey, coupleNoonISO, parseAmount } from "@/lib/format";
import { removeQuietly } from "@/lib/photos";
import { parseOfficeAmount } from "@/lib/office";

/** Edit / delete your own entry (own-only is also enforced by RLS).
 *  An expense is the same sentence as in the ＋ sheet; a moment keeps its little form. */
export default function EntryEditSheet({ entry, onClose }) {
  const { supabase, me, categories, myAccounts, accounts, accountsReady, toast, tz } = useDuo();
  const [v, setV] = useState({ amt: "", cat: null, acct: null, day: "", note: "", item: "" });
  const [toOffice, setToOffice] = useState(false);   // "move to Office": the same sentence, with an item instead of a category
  const [part, setPart] = useState("amt"); const [home, setHome] = useState("amt");
  const [tag, setTag] = useState(null);
  const [armed, setArmed] = useState(false); const [busy, setBusy] = useState(false);
  const today = todayKey(tz);
  const set = useCallback((patch) => setV((x) => ({ ...x, ...patch })), []);
  useEffect(() => {
    if (!entry) return;
    setV({ amt: entry.amount != null ? String(Math.round(entry.amount)) : "", cat: entry.category_id || null, acct: entry.account_id || null,
      day: dayKey(entry.happened_at, tz), note: entry.note || "", item: "" });
    setTag(MOMENT_TAGS.find((t) => t[1] === entry.moment_tag) || null); setArmed(false); setToOffice(false);
    const h = homePart(); setHome(h); setPart(h);
  }, [entry?.id]);
  if (!entry) return <Sheet open={false} onClose={onClose} />;
  const isMoment = entry.kind === "moment";
  // your live methods, plus the one this entry already carries even if you archived it since
  const kept = entry.account_id && !myAccounts.some((a) => a.id === entry.account_id) ? accounts.find((a) => a.id === entry.account_id) : null;
  const payChoices = kept ? [...myAccounts, kept] : myAccounts;
  const n = toOffice ? parseOfficeAmount(v.amt) : parseAmount(v.amt);
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(v.day) && v.day <= today;
  const valid = dayOk && (isMoment ? true : n != null && (toOffice ? !!v.item.trim() : !!v.cat));
  // the note (or, failing that, the category's name) becomes the office item, so nothing you wrote is lost
  function startMove() {
    const cat = categories.find((c) => c.id === v.cat);
    setToOffice(true); setArmed(false);
    setV((x) => ({ ...x, item: (x.note.trim() || cat?.name || "").slice(0, 120), note: "" })); setPart("cat");
  }
  async function moveToOffice() {
    setBusy(true);
    const { error } = await supabase.rpc("move_entry_to_office", { p_entry: entry.id, p_row: {
      item: v.item.trim().slice(0, 120), amount: n, account_id: v.acct || "", note: v.note.trim(), spent_on: v.day } });
    setBusy(false);
    if (error) toast("couldn't move it — " + error.message); else { toast("moved to Office 🏢 — it's out of Spending and the feed now"); onClose(); }
  }
  async function save() {
    if (!valid || busy) return;
    if (toOffice) return moveToOffice();
    setBusy(true);
    const patch = isMoment ? { note: v.note.trim(), moment_tag: tag?.[1] || null, moment_emoji: tag?.[0] || "✨" }
      : { amount: n, category_id: v.cat, note: v.note.trim() };
    // a moved day lands at noon in the couple's timezone (same rule as a backdated add); an unchanged day keeps its exact time
    if (v.day !== dayKey(entry.happened_at, tz)) patch.happened_at = v.day === today ? new Date().toISOString() : coupleNoonISO(v.day, tz);
    // a row a statement matched keeps its card: moved, it would drop out of every balance
    if (!isMoment && accountsReady && !entry.statement_id && (v.acct || null) !== (entry.account_id || null)) patch.account_id = v.acct || null;
    const { error } = await supabase.from("entries").update(patch).eq("id", entry.id);
    setBusy(false);
    if (error) toast("couldn't save — " + error.message); else onClose();
  }
  async function del() {
    if (!armed) { setArmed(true); return; }
    if (busy) return; setBusy(true);
    // the row goes first — if this fails, the photo must survive with it
    const { error } = await supabase.from("entries").delete().eq("id", entry.id);
    if (error) { toast("couldn't remove — " + error.message); setBusy(false); return; }
    if (entry.photo_path) await removeQuietly(supabase, "moments", entry.photo_path);
    setBusy(false); onClose();
  }
  return (
    <Sheet open={!!entry} onClose={onClose} className="add-sheet edit-sheet">
      <h3 className="c-title">{isMoment ? "Edit this moment ✨" : toOffice ? "Move to Office 🏢" : "Edit this entry ✏️"}
        {toOffice && <small>it leaves Spending and the feed, and any 💛 on it stay behind</small>}</h3>
      {!isMoment && (
        <ExpenseSentence key={toOffice ? "o" : "g"} v={v} set={set} part={part} setPart={setPart} home={home} today={today} office={toOffice}
          payChoices={payChoices} showPay={accountsReady && payChoices.length > 0} payLocked={entry?.statement_id ? "the bank's statement matched this on its card, so it stays there 💛 (take the statement out to change it)" : null} active={!!entry} onEnter={save} />
      )}
      {isMoment && <>
        <div className="tiles wide" role="group" aria-label="what kind of moment?">{MOMENT_TAGS.map((t) => (
          <button key={t[1]} type="button" className={"tile" + (tag?.[1] === t[1] ? " on" : "")} aria-pressed={tag?.[1] === t[1]}
            onClick={() => setTag(tag?.[1] === t[1] ? null : t)}><span className="e" aria-hidden="true">{t[0]}</span><span className="n">{t[1]}</span></button>))}</div>
        <input className="note-input" maxLength={60} value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="a little note…" aria-label="note" />
        <div className="row2"><span className="sheet-label" style={{ alignSelf: "center", margin: 0, flex: "0 0 auto" }}>which day?</span><DateField max={today} value={v.day} ariaLabel="which day?" onChange={(k) => k && set({ day: k })} /></div>
      </>}
      <div className="sheet-foot">
        <button className="save-btn" disabled={!valid || busy} onClick={save}>{toOffice ? (v.item.trim() ? "Move to Office 💛" : "say what it was ↑") : "Save changes 💛"}</button>
        <div className="edit-quiet">
          {toOffice
            ? <button className="g-del" onClick={() => { setToOffice(false); setV((x) => ({ ...x, amt: String(Math.round(entry.amount)), note: entry.note || "", item: "" })); setPart(home); }}>← keep it in General</button>
            : <>
              <button className="g-del" onClick={del}>{armed ? "really remove it? tap again 🥺" : "🗑 remove this entry"}</button>
              {/* not on a line a statement saved or matched (see OfficeEditSheet) */}
              {!isMoment && me?.office_on && !entry?.statement_id && <button className="g-del" onClick={startMove}>move to Office →</button>}
            </>}
        </div>
      </div>
    </Sheet>
  );
}
