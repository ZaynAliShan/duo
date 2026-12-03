"use client";
import { useCallback, useEffect, useState } from "react";
import Sheet from "./Sheet";
import { useDuo } from "./DuoProvider";
import ExpenseSentence, { homePart } from "./ExpenseSentence";
import { MOMENT_TAGS } from "@/lib/palette";
import { dayKey, todayKey, coupleNoonISO, parseAmount } from "@/lib/format";
import { removeQuietly } from "@/lib/photos";

/** Edit / delete your own entry (own-only is also enforced by RLS).
 *  An expense is the same sentence as in the ＋ sheet; a moment keeps its little form. */
export default function EntryEditSheet({ entry, onClose }) {
  const { supabase, myAccounts, accounts, accountsReady, toast, tz } = useDuo();
  const [v, setV] = useState({ amt: "", cat: null, acct: null, day: "", note: "" });
  const [part, setPart] = useState("amt"); const [home, setHome] = useState("amt");
  const [tag, setTag] = useState(null);
  const [armed, setArmed] = useState(false); const [busy, setBusy] = useState(false);
  const today = todayKey(tz);
  const set = useCallback((patch) => setV((x) => ({ ...x, ...patch })), []);
  useEffect(() => {
    if (!entry) return;
    setV({ amt: entry.amount != null ? String(Math.round(entry.amount)) : "", cat: entry.category_id || null, acct: entry.account_id || null,
      day: dayKey(entry.happened_at, tz), note: entry.note || "" });
    setTag(MOMENT_TAGS.find((t) => t[1] === entry.moment_tag) || null); setArmed(false);
    const h = homePart(); setHome(h); setPart(h);
  }, [entry?.id]);
  if (!entry) return <Sheet open={false} onClose={onClose} />;
  const isMoment = entry.kind === "moment";
  // your live methods, plus the one this entry already carries even if you archived it since
  const kept = entry.account_id && !myAccounts.some((a) => a.id === entry.account_id) ? accounts.find((a) => a.id === entry.account_id) : null;
  const payChoices = kept ? [...myAccounts, kept] : myAccounts;
  const n = parseAmount(v.amt);
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(v.day) && v.day <= today;
  const valid = dayOk && (isMoment ? true : n != null && !!v.cat);
  async function save() {
    if (!valid || busy) return; setBusy(true);
    const patch = isMoment ? { note: v.note.trim(), moment_tag: tag?.[1] || null, moment_emoji: tag?.[0] || "✨" }
      : { amount: n, category_id: v.cat, note: v.note.trim() };
    // a moved day lands at noon in the couple's timezone (same rule as a backdated add); an unchanged day keeps its exact time
    if (v.day !== dayKey(entry.happened_at, tz)) patch.happened_at = v.day === today ? new Date().toISOString() : coupleNoonISO(v.day, tz);
    if (!isMoment && accountsReady && (v.acct || null) !== (entry.account_id || null)) patch.account_id = v.acct || null;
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
      <h3 className="c-title">{isMoment ? "Edit this moment ✨" : "Edit this entry ✏️"}</h3>
      {!isMoment && (
        <ExpenseSentence v={v} set={set} part={part} setPart={setPart} home={home} today={today}
          payChoices={payChoices} showPay={accountsReady && payChoices.length > 0} active={!!entry} onEnter={save} />
      )}
      {isMoment && <>
        <div className="tiles wide" role="group" aria-label="what kind of moment?">{MOMENT_TAGS.map((t) => (
          <button key={t[1]} type="button" className={"tile" + (tag?.[1] === t[1] ? " on" : "")} aria-pressed={tag?.[1] === t[1]}
            onClick={() => setTag(tag?.[1] === t[1] ? null : t)}><span className="e" aria-hidden="true">{t[0]}</span><span className="n">{t[1]}</span></button>))}</div>
        <input className="note-input" maxLength={60} value={v.note} onChange={(e) => set({ note: e.target.value })} placeholder="a little note…" aria-label="note" />
        <div className="row2"><span className="sheet-label" style={{ alignSelf: "center", margin: 0, flex: "0 0 auto" }}>which day?</span><input className="note-input" type="date" max={today} value={v.day} onChange={(e) => set({ day: e.target.value })} aria-label="which day?" /></div>
      </>}
      <div className="sheet-foot">
        <button className="save-btn" disabled={!valid || busy} onClick={save}>Save changes 💛</button>
        <button className="g-del" onClick={del}>{armed ? "really remove it? tap again 🥺" : "🗑 remove this entry"}</button>
      </div>
    </Sheet>
  );
}
