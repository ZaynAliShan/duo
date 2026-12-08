"use client";
import { useCallback, useEffect, useState } from "react";
import Sheet from "./Sheet";
import { useDuo } from "./DuoProvider";
import ExpenseSentence, { homePart } from "./ExpenseSentence";
import { todayKey, coupleNoonISO } from "@/lib/format";
import { parseOfficeAmount, itemIndex } from "@/lib/office";

/** Change or remove one of your office items — the same sentence as the ＋ sheet's Office tab.
 *  "move to General" turns it into household spending (it then counts in Spending and the feed). */
export default function OfficeEditSheet({ row, rows = [], onClose }) {
  const { supabase, myAccounts, accounts, accountsReady, toast, tz } = useDuo();
  const [v, setV] = useState({ amt: "", item: "", cat: null, acct: null, day: "", note: "" });
  const [part, setPart] = useState("amt"); const [home, setHome] = useState("amt");
  const [toGeneral, setToGeneral] = useState(false);
  const [armed, setArmed] = useState(false); const [busy, setBusy] = useState(false);
  const today = todayKey(tz);
  const set = useCallback((patch) => setV((x) => ({ ...x, ...patch })), []);
  useEffect(() => {
    if (!row) return;
    setV({ amt: String(Number(row.amount)), item: row.item, cat: null, acct: row.account_id || null, day: row.spent_on, note: row.note || "" });
    setToGeneral(false); setArmed(false);
    const h = homePart() === "cat" ? "none" : "amt"; setHome(h); setPart(h);
  }, [row?.id]);
  if (!row) return <Sheet open={false} onClose={onClose} />;
  // your live methods, plus the one this item already carries even if you archived it since
  const kept = row.account_id && !myAccounts.some((a) => a.id === row.account_id) ? accounts.find((a) => a.id === row.account_id) : null;
  const payChoices = kept ? [...myAccounts, kept] : myAccounts;
  const dayOk = /^\d{4}-\d{2}-\d{2}$/.test(v.day) && v.day <= today;
  const n = toGeneral ? parseInt(v.amt || "0", 10) : parseOfficeAmount(v.amt);
  const valid = dayOk && n > 0 && (toGeneral ? !!v.cat : !!v.item.trim());

  function startMove() {
    // household money is whole rupees; the item becomes the note so nothing you wrote is lost
    setToGeneral(true); setArmed(false);
    setV((x) => ({ ...x, amt: String(Math.max(1, Math.round(Number(x.amt) || 0))), note: x.note.trim() || x.item.trim(), cat: null }));
    setPart("cat");
  }
  async function save() {
    if (!valid || busy) return; setBusy(true);
    let error;
    if (toGeneral) {
      ({ error } = await supabase.rpc("move_office_to_entry", { p_office: row.id, p_row: {
        amount: n, category_id: v.cat, account_id: v.acct || "", note: v.note.trim().slice(0, 120),
        happened_at: v.day === today ? new Date().toISOString() : coupleNoonISO(v.day, tz) } }));
    } else {
      const patch = { item: v.item.trim().slice(0, 120), amount: n, note: v.note.trim(), spent_on: v.day };
      // a row a statement matched keeps its card: moved, it would drop out of every balance
      if (accountsReady && !row.statement_id && (v.acct || null) !== (row.account_id || null)) patch.account_id = v.acct || null;
      ({ error } = await supabase.from("office_expenses").update(patch).eq("id", row.id));
    }
    setBusy(false);
    if (error) toast("couldn't save — " + error.message);
    else { if (toGeneral) toast("moved to General 💛 — it's in Spending and the feed now"); onClose(); }
  }
  async function del() {
    if (!armed) { setArmed(true); return; }
    if (busy) return; setBusy(true);
    const { error } = await supabase.from("office_expenses").delete().eq("id", row.id);
    setBusy(false);
    if (error) toast("couldn't remove — " + error.message); else onClose();
  }
  return (
    <Sheet open={!!row} onClose={onClose} className="add-sheet edit-sheet">
      <h3 className="c-title">{toGeneral ? "Move to General 💸" : "Edit this office item ✏️"}
        {toGeneral && <small>it leaves Office and counts as household spending</small>}</h3>
      <ExpenseSentence key={toGeneral ? "g" : "o"} v={v} set={set} part={part} setPart={setPart} home={home} today={today}
        office={!toGeneral} items={itemIndex(rows)} payChoices={payChoices} showPay={accountsReady && payChoices.length > 0} payLocked={row?.statement_id ? "the bank's statement matched this on its card, so it stays there 💛 (take the statement out to change it)" : null} active={!!row} onEnter={save} />
      <div className="sheet-foot">
        <button className="save-btn" disabled={!valid || busy} onClick={save}>{toGeneral ? (v.cat ? "Move to General 💛" : "pick what it was ↑") : "Save changes 💛"}</button>
        <div className="edit-quiet">
          {toGeneral
            ? <button className="g-del" onClick={() => { setToGeneral(false); setV((x) => ({ ...x, amt: String(Number(row.amount)), note: row.note || "" })); setPart(home); }}>← keep it in Office</button>
            : <>
              <button className="g-del" onClick={del}>{armed ? "really remove it? tap again 🥺" : "🗑 remove this item"}</button>
              {/* not on a line a statement saved or matched: the move makes a new, unlinked row, which the card's balance
                  would take off a second time (and taking the statement out could no longer find it) */}
              {!row?.statement_id && <button className="g-del" onClick={startMove}>move to General →</button>}
            </>}
        </div>
      </div>
    </Sheet>
  );
}
