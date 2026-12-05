"use client";
import { useState } from "react";
import { format } from "date-fns";
import Sheet from "@/components/Sheet";
import { useDuo } from "@/components/DuoProvider";
import { acctEmoji } from "@/components/AccountForm";
import { fmt, fromKey } from "@/lib/format";

/** "What paid for these?" — your own expenses with no card, one tap each to say what paid. Only the person who
 *  logged an expense can tag it. Used on Budget and on Spending. rows: entries with a day key `k`. */
export default function TagSheet({ open, onClose, rows, onDone }) {
  const { supabase, me, myAccounts, categories, toast } = useDuo();
  const [busy, setBusy] = useState(null);
  async function tag(e, a) {
    setBusy(e.id);
    const { error } = await supabase.from("entries").update({ account_id: a.id }).eq("id", e.id).eq("user_id", me.id);
    setBusy(null);
    if (error) { toast("couldn't tag that — " + error.message); return; }
    onDone();
    if (rows.length <= 1) { toast("all tagged 💛"); onClose(); }
  }
  return (
    <Sheet open={open} onClose={onClose} className="bud-sheet">
      <div className="c-title">What paid for these?<small>one tap each — then they count in that card's plan</small></div>
      <div className="bud-tags">
        {rows.map((e) => { const c = categories.find((x) => x.id === e.category_id); return (
          <div className="bud-tag" key={e.id}>
            <div className="bud-tag-h"><span>{c?.emoji || "🌀"} {c?.name || "Other"}{e.note ? ` · ${e.note}` : ""}<small>{format(fromKey(e.k), "EEE d MMM")}</small></span><b>{fmt(e.amount)}</b></div>
            <div className="bud-tag-c">{myAccounts.map((a) => (
              <button key={a.id} type="button" className="pick" disabled={busy === e.id} onClick={() => tag(e, a)}>{acctEmoji(a)} {a.name}</button>))}</div>
          </div>); })}
      </div>
    </Sheet>
  );
}
