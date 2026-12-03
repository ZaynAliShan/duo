"use client";
import { useCallback, useEffect, useRef, useState } from "react";
import Sheet from "./Sheet";
import { useDuo } from "./DuoProvider";
import ExpenseSentence, { homePart } from "./ExpenseSentence";
import { MOMENT_TAGS } from "@/lib/palette";
import { todayKey, coupleNoonISO } from "@/lib/format";
import { uploadPhoto } from "@/lib/photos";
import { enqueue, isNetworkError } from "@/lib/offline-queue";

export { default as MiniCal } from "./MiniCal"; // MonthFilter (and anything older) imports it from here

// what you paid with last, remembered for this session so the sentence is right even before the server answers
let lastPaidWith;
const BLANK = { amt: "", cat: null, acct: null, day: "", note: "" };

export default function AddSheet({ open, onClose, onSaved }) {
  const { supabase, me, couple, myAccounts, accountsReady, tz, toast } = useDuo();
  const [v, setV] = useState(BLANK);               // the expense, as the sentence reads it
  const [part, setPart] = useState("amt");         // which word is being changed
  const [home, setHome] = useState("amt");         // where the sheet rests: keys on a phone, categories on a laptop
  const [moment, setMoment] = useState(false);
  const [tag, setTag] = useState(null);
  const [mNote, setMNote] = useState("");
  const [file, setFile] = useState(null);
  const [busy, setBusy] = useState(false);
  const touched = useRef(false);                   // once you pick a card, a late answer from the server must not override you
  const fileRef = useRef();
  const today = todayKey(tz);
  const set = useCallback((patch) => { if ("acct" in patch) touched.current = true; setV((x) => ({ ...x, ...patch })); }, []);
  // only a live method of your own can be pre-selected (an archived one quietly drops out)
  const mine = (id) => (id && myAccounts.some((a) => a.id === id) ? id : null);

  function reset() {
    const h = homePart();
    setHome(h); setPart(h);
    setV({ ...BLANK, day: today, acct: mine(lastPaidWith) });
    setMoment(false); setTag(null); setMNote(""); setFile(null); touched.current = false;
    if (fileRef.current) fileRef.current.value = "";
  }

  useEffect(() => {
    if (!open) return;
    reset(); // a fresh sheet every time — a stale draft with a silently-reset day writes wrong entries
    // "paid with" starts on whatever your latest expense used — the same on every device you own
    if (!accountsReady || !me?.id) return;
    let alive = true;
    supabase.from("entries").select("account_id").eq("user_id", me.id).eq("kind", "expense").order("created_at", { ascending: false }).limit(1)
      .then(({ data, error }) => {
        if (!alive || error || touched.current || !data?.length) return;
        lastPaidWith = data[0].account_id || null;
        setV((x) => ({ ...x, acct: mine(lastPaidWith) }));
      });
    return () => { alive = false; };
  }, [open]);

  const n = parseInt(v.amt || "0", 10);
  const needCat = !moment && n > 0 && !v.cat;      // the amount is in, the category isn't: the button leads there
  const valid = moment ? !!(tag || file || mNote.trim()) : n > 0 && !!v.cat;

  async function save() {
    if (!valid || busy) return;
    setBusy(true);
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
    setBusy(false); reset(); onSaved?.();
  }
  // the one coloured button: it saves — or, when only the category is missing, takes you to it
  const primary = () => (needCat ? setPart("cat") : save());

  return (
    <Sheet open={open} onClose={onClose} className={"add-sheet" + (moment ? " moment-mode" : "")}>
      <div className="tabs-quiet" role="tablist" aria-label="what are you adding?">
        <button type="button" role="tab" aria-selected={!moment} className={!moment ? "active" : ""} onClick={() => setMoment(false)}>General</button>
        <button type="button" role="tab" aria-selected={moment} className={moment ? "active" : ""} onClick={() => setMoment(true)}>Moment</button>
      </div>

      {!moment && (
        <ExpenseSentence v={v} set={set} part={part} setPart={setPart} home={home} today={today}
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
        <button className="save-btn" disabled={busy || (needCat ? part === "cat" : !valid)} onClick={primary}>
          {busy ? "saving…" : needCat ? (part === "cat" ? "pick what it was ↑" : "what was it? →") : "Save it 💛"}
        </button>
      </div>
    </Sheet>
  );
}
