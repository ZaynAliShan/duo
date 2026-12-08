"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "./Sheet";
import { useDuo } from "./DuoProvider";
import ExpenseSentence, { homePart } from "./ExpenseSentence";
import { MOMENT_TAGS } from "@/lib/palette";
import { todayKey, coupleNoonISO } from "@/lib/format";
import { parseOfficeAmount, itemIndex } from "@/lib/office";
import { uploadPhoto } from "@/lib/photos";
import { enqueue, isNetworkError } from "@/lib/offline-queue";

export { default as MiniCal } from "./MiniCal"; // MonthFilter (and anything older) imports it from here

// what you paid with last, remembered for this session so the sentence is right even before the server answers
let lastPaidWith, lastOfficePaidWith;
const BLANK = { amt: "", cat: null, acct: null, day: "", note: "", item: "" };

/** mode0: which tab the sheet opens on — "office" on the Office page (for someone who logs office), else "general". */
export default function AddSheet({ open, onClose, onSaved, mode0 = "general" }) {
  const { supabase, me, couple, myAccounts, accountsReady, tz, toast } = useDuo();
  const officeOn = !!me?.office_on;
  const [v, setV] = useState(BLANK);               // the expense, as the sentence reads it
  const [part, setPart] = useState("amt");         // which word is being changed
  const [home, setHome] = useState("amt");         // where the sheet rests: keys on a phone, categories on a laptop
  const [mode, setMode] = useState("general");     // general | office | moment
  const [items, setItems] = useState([]);          // every office item you have logged, newest first
  const [tag, setTag] = useState(null);
  const [mNote, setMNote] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const touched = useRef(false);                   // once you pick a card, a late answer from the server must not override you
  const fileRef = useRef();
  const today = todayKey(tz);
  const moment = mode === "moment", office = mode === "office";
  const modeRef = useRef(mode); modeRef.current = mode;  // a late server answer must fill the tab you are on now
  const set = useCallback((patch) => { if ("acct" in patch) touched.current = true; setV((x) => ({ ...x, ...patch })); }, []);
  // only a live method of your own can be pre-selected (an archived one quietly drops out)
  const mine = (id) => (id && myAccounts.some((a) => a.id === id) ? id : null);

  function reset(m = mode0 === "office" && officeOn ? "office" : "general") {
    const h = homePart();
    setHome(h); setPart(h); setMode(m);
    setV({ ...BLANK, day: today, acct: mine(m === "office" ? lastOfficePaidWith ?? lastPaidWith : lastPaidWith) });
    setTag(null); setMNote(""); setFile(null); touched.current = false;
    if (fileRef.current) fileRef.current.value = "";
  }

  useEffect(() => {
    if (!open) return;
    reset(); // a fresh sheet every time — a stale draft with a silently-reset day writes wrong entries
    // "paid with" starts on whatever your latest expense used — the same on every device you own. Only one you logged
    // yourself: rows a bank statement just added would turn the next cash tea into a card payment (the audit, 8 Dec)
    if (!accountsReady || !me?.id) return;
    let alive = true;
    supabase.from("entries").select("account_id").eq("user_id", me.id).eq("kind", "expense").eq("source", "manual").order("created_at", { ascending: false }).limit(1)
      .then(({ data, error }) => {
        if (!alive || error || !data?.length) return;
        lastPaidWith = data[0].account_id || null;
        if (!touched.current && modeRef.current === "general") setV((x) => ({ ...x, acct: mine(lastPaidWith) }));
      });
    // office: every item you have logged (for type to find), and the card your latest office item used
    if (officeOn) {
      supabase.from("office_expenses").select("item,spent_on,created_at,account_id,source").eq("user_id", me.id).order("created_at", { ascending: false }).limit(2000)
        .then(({ data, error }) => {
          if (!alive || error) return;
          setItems(itemIndex(data || []));
          const own = (data || []).find((r) => r.source !== "statement"); // as above: not a row a statement added
          if (own) {
            lastOfficePaidWith = own.account_id || null;
            if (!touched.current && modeRef.current === "office") setV((x) => ({ ...x, acct: mine(lastOfficePaidWith) }));
          }
        });
    }
    return () => { alive = false; };
  }, [open]);

  // switching tabs keeps the amount and day; the card follows what that kind of money was last paid with
  function pickMode(m) {
    if (m === mode) return;
    setMode(m);
    if (m !== "moment" && !touched.current) setV((x) => ({ ...x, acct: mine(m === "office" ? lastOfficePaidWith ?? lastPaidWith : lastPaidWith) }));
    // whole rupees for household money: a typed "12.5" can't carry over
    if (m === "general") setV((x) => ({ ...x, amt: x.amt.split(".")[0] }));
  }

  const n = office ? parseOfficeAmount(v.amt) || 0 : parseInt(v.amt || "0", 10);
  const item = v.item.trim();
  const missing = office ? !item : !v.cat;
  const needCat = !moment && n > 0 && missing;     // the amount is in, the category (or item) isn't: the button leads there
  // a household expense must say what paid (plan v3: a card's budget counts only what it paid for); it starts on
  // whatever you used last, so it's usually already there
  const noPay = !moment && !office && accountsReady && myAccounts.length > 0 && !mine(v.acct);
  const needPay = n > 0 && !missing && noPay;
  const valid = moment ? !!(tag || file || mNote.trim()) : n > 0 && !missing && !noPay;

  async function saveOffice() {
    const row = { id: crypto.randomUUID(), couple_id: couple.id, user_id: me.id, item: item.slice(0, 120), amount: n, note: v.note.trim(), spent_on: v.day || today };
    const paidWith = mine(v.acct);
    if (paidWith) row.account_id = paidWith;
    try {
      const { error } = await supabase.from("office_expenses").insert(row);
      if (error) throw error;
    } catch (e) {
      if (!navigator.onLine || isNetworkError(e)) {
        const ok = await enqueue({ table: "office_expenses", row });
        if (!ok) { toast("no signal and nowhere to keep it — try again when you're back online 💛"); return false; }
        toast("no signal — saved, it'll send itself 💛");
      } else { toast("that didn't save — " + (e.message || "try again")); return false; }
    }
    lastOfficePaidWith = paidWith;
    setItems((ix) => [{ t: item, n: (ix.find((x) => x.t.toLowerCase() === item.toLowerCase())?.n || 0) + 1, d: row.spent_on }, ...ix.filter((x) => x.t.toLowerCase() !== item.toLowerCase())]);
    return true;
  }

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
    if (office) {
      const ok = await saveOffice();
      setBusy(false);
      if (ok) { reset("office"); onSaved?.("office"); }
      return;
    }
    // backdated entries get noon in the couple's timezone — not the device's — so the day agrees on both phones
    const happened = moment || v.day === today ? new Date() : new Date(coupleNoonISO(v.day, tz));
    const row = {
      id: crypto.randomUUID(), // client id → offline replays are idempotent
      couple_id: couple.id, user_id: me.id,
      kind: moment ? "moment" : "expense",
      amount: moment ? null : n,
      category_id: moment ? null : v.cat,
      moment_tag: moment ? (tag?.[1] || null) : null,
      moment_emoji: moment ? (tag?.[0] || "✨") : null,
      note: (moment ? mNote : v.note).trim(),
      happened_at: happened.toISOString(),
    };
    // only sent when chosen, so an untagged expense is exactly the row it always was
    const paidWith = moment ? null : mine(v.acct);
    if (paidWith) row.account_id = paidWith;
    const photoPath = moment && file ? `${couple.id}/${me.id}/${crypto.randomUUID()}.jpg` : null;
    try {
      if (photoPath) {
        if (!navigator.onLine) throw Object.assign(new Error("offline"), { offline: true }); // queue row + photo together below
        row.photo_path = await uploadPhoto(supabase, "moments", photoPath, file);
      }
      const { error } = await supabase.from("entries").insert(row);
      if (error) throw error;
    } catch (e) {
      if (e?.offline || !navigator.onLine || isNetworkError(e)) {
        // the photo waits in IndexedDB with the row and goes up first on replay — nothing is silently dropped
        const ok = await enqueue({ table: "entries", row, photo: photoPath && !row.photo_path ? { bucket: "moments", path: photoPath, file } : null });
        if (!ok) { toast("no signal and nowhere to keep it — try again when you're back online 💛"); setBusy(false); return; }
        toast(photoPath && !row.photo_path ? "no signal — saved with the photo, it'll send itself 💛" : "no signal — saved, it'll send itself 💛");
      } else { toast("that didn't save — " + (e.message || "try again")); setBusy(false); return; }
    }
    if (!moment) lastPaidWith = paidWith;
    setBusy(false); reset(mode); onSaved?.(moment ? "moment" : "general");
  }
  // the one coloured button: it saves — or, when only the category (or item) is missing, takes you to it
  const primary = () => (needCat ? setPart("cat") : needPay ? setPart("pay") : save());
  const tabs = [["general", "General"], ...(officeOn ? [["office", "Office"]] : []), ["moment", "Moment"]];

  return (
    <Sheet open={open} onClose={onClose} className={"add-sheet" + (moment ? " moment-mode" : "") + (office ? " office-mode" : "")}>
      <div className="tabs-quiet" role="tablist" aria-label="what are you adding?">
        {tabs.map(([m, label]) => (
          <button key={m} type="button" role="tab" aria-selected={mode === m} className={mode === m ? "active" : ""} onClick={() => pickMode(m)}>{label}</button>
        ))}
      </div>

      {!moment && (
        <ExpenseSentence key={mode} v={v} set={set} part={part} setPart={setPart} home={home} today={today} office={office} items={items}
          payChoices={myAccounts} showPay={accountsReady} active={open && !moment} onEnter={primary} />
      )}

      {moment && (
        <div className="moment-box">
          <p className="say">a little moment <span aria-hidden="true">✨</span></p>
          <div className="tiles wide" role="group" aria-label="what kind of moment?">
            {MOMENT_TAGS.map((t) => (
              <button key={t[1]} type="button" className={"tile" + (tag?.[1] === t[1] ? " on" : "")} aria-pressed={tag?.[1] === t[1]}
                onClick={() => setTag(tag?.[1] === t[1] ? null : t)}><span className="e" aria-hidden="true">{t[0]}</span><span className="n">{t[1]}</span></button>
            ))}
          </div>
          <input className="note-input" placeholder="what happened? ✨" aria-label="what happened?" maxLength={60} value={mNote} onChange={(e) => setMNote(e.target.value)} />
          <button type="button" className={"say-note photo" + (file ? " on" : "")} onClick={() => fileRef.current?.click()}>
            {file ? "🖼 photo attached ✓ — tap to change" : "📎 attach a photo"}
          </button>
          <input ref={fileRef} type="file" accept="image/*" hidden onChange={(e) => setFile(e.target.files?.[0] || null)} />
        </div>
      )}

      {/* pinned: however tall the sheet gets on a small phone, the one coloured button never leaves the screen */}
      <div className="sheet-foot">
        {/* amount in, category missing: the button leads to the choices — and once they're showing, it waits for one */}
        <button className="save-btn" disabled={busy || (needCat ? part === "cat" : needPay ? part === "pay" : !valid)} onClick={primary}>
          {busy ? "saving…" : needCat ? (part === "cat" ? (office ? "say what it was ↑" : "pick what it was ↑") : "what was it? →")
            : needPay ? (part === "pay" ? "pick what paid ↑" : "what did you pay with? →") : office ? "Save to Office 💛" : "Save it 💛"}
        </button>
      </div>
    </Sheet>
  );
}
