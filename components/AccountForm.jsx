"use client";
import { useState } from "react";
import { useDuo } from "./DuoProvider";

export const acctEmoji = (a) => a?.emoji || (a?.kind === "cash" ? "💵" : "💳");

/** Add one of your own payment methods — a name and a kind, nothing else. Used inside the ＋ sheet
 *  (right where "paid with" is chosen) and in Us → Settings → Cards & accounts. */
export default function AccountForm({ onAdded, onCancel, focus = false }) {
  const { supabase, me, couple, myAccounts, reload, toast } = useDuo();
  const [name, setName] = useState("");
  const [kind, setKind] = useState("card");
  const [busy, setBusy] = useState(false);
  const clean = name.trim().replace(/\s+/g, " ").slice(0, 24);
  const taken = !!clean && myAccounts.some((a) => a.name.trim().toLowerCase() === clean.toLowerCase());

  async function add() {
    if (!clean || taken || busy) return;
    setBusy(true);
    const { data, error } = await supabase.from("accounts")
      .insert({ couple_id: couple.id, owner_id: me.id, name: clean, kind, sort: myAccounts.length }).select().single();
    if (error) {
      setBusy(false);
      toast(error.code === "23505" ? `you already have one called ${clean} 💛` : "that didn't save — " + (error.message || "try again"));
      return;
    }
    await reload(); // the new chip must exist before the caller selects it
    setBusy(false); setName(""); setKind("card");
    onAdded?.(data);
  }

  return (
    <div className="acct-form">
      <input className="note-input" placeholder="name it — the bank or the card" maxLength={24} value={name} autoFocus={focus}
        aria-label="name of the payment method" onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
      <div className="acct-kinds" role="radiogroup" aria-label="what kind is it?">
        <button type="button" role="radio" aria-checked={kind === "card"} className={"date-chip" + (kind === "card" ? " sel" : "")} onClick={() => setKind("card")}>💳 card or bank account</button>
        <button type="button" role="radio" aria-checked={kind === "cash"} className={"date-chip" + (kind === "cash" ? " sel" : "")} onClick={() => setKind("cash")}>💵 cash</button>
      </div>
      {taken && <div className="tiny" style={{ margin: "0 0 8px" }}>you already have one called {clean}</div>}
      <div className="acct-actions">
        {onCancel && <button type="button" className="link-btn" onClick={onCancel}>never mind</button>}
        <button type="button" className="acct-add" disabled={!clean || taken || busy} onClick={add}>{busy ? "adding…" : "add it 💛"}</button>
      </div>
    </div>
  );
}
