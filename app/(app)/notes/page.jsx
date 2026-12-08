"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Sheet from "@/components/Sheet";
import DateField from "@/components/DateField";
import Editable from "@/components/Editable";
import { NOTE_COLORS } from "@/lib/palette";
import { ago, fromKey } from "@/lib/format";
import { MENU, countdown, isAllergy, fitsOnLine, quizQuestion, quizLine, specials } from "@/lib/fmn";

export default function NotesPage() {
  const { supabase, couple, me, partner, toast } = useDuo();
  const [d, refresh, error] = useLive(["notes", "list_items", "facts", "goals"], async () => {
    if (!couple) return null;
    const [n, li, f, g] = await Promise.all([
      supabase.from("notes").select("*").eq("couple_id", couple.id).order("created_at"),
      supabase.from("list_items").select("*").eq("couple_id", couple.id).order("sort").order("created_at"),
      supabase.from("facts").select("*").eq("couple_id", couple.id).order("sort").order("created_at"),
      supabase.from("goals").select("id,name,emoji").eq("couple_id", couple.id),
    ]);
    return { notes: must(n), items: must(li), facts: must(f), goals: must(g) };
  }, [], "notes");
  const [view, setView] = useState("board");
  const [filter, setFilter] = useState("all");
  const [pinBox, setPinBox] = useState(null); // 'note' | 'list'
  const [editingId, setEditingId] = useState(null);
  const [pinNote, setPinNote] = useState(null);
  const [gone, setGone] = useState({});
  const [armedPeel, setArmedPeel] = useState(null);
  const boardRef = useRef();
  useEffect(() => { window.scrollTo({ top: 0 }); }, [view]);
  useEffect(() => { if (!armedPeel) return; const t = setTimeout(() => setArmedPeel(null), 3500); return () => clearTimeout(t); }, [armedPeel]);
  const facts = d?.facts || [];

  async function addNote(kind, color) {
    const who = filter === "all" ? me.id : filter;
    if (who !== me.id) { toast("notes are signed by whoever writes them — switch to your board 💛"); return; }
    const row = { couple_id: couple.id, user_id: me.id, kind, color, title: kind === "list" ? "new list 🧺" : "", body: kind === "list" ? "" : "",
      tilt: Math.random() * 7 - 3.5, pos_x: 0.03 + Math.random() * 0.5, pos_y: 0.05 + Math.random() * (kind === "list" ? 0.35 : 0.6) };
    const { data, error } = await supabase.from("notes").insert(row).select().single();
    setPinBox(null);
    if (error) { toast("couldn't stick that — " + error.message); return; }
    if (kind === "list") await supabase.from("list_items").insert({ note_id: data.id, couple_id: couple.id, text: "first thing 🧺", added_by: me.id, sort: 0 });
    else setEditingId(data.id);
  }
  // peel = two taps: the first arms the ✕ (it turns into "sure?"), the second actually removes
  async function peel(n) {
    if (armedPeel !== n.id) { setArmedPeel(n.id); toast(n.kind === "list" ? "tap ✕ again to peel the list off — its items go with it" : "tap ✕ again to peel it off"); return; }
    setArmedPeel(null);
    setGone((g) => ({ ...g, [n.id]: true }));
    setTimeout(async () => { const { error } = await supabase.from("notes").delete().eq("id", n.id); if (error) { toast(error.message); setGone((g) => ({ ...g, [n.id]: false })); } }, 400);
  }

  if (!d) return <><h2 className="pane-title">The corkboard 📌</h2><LoadError error={error} onRetry={refresh} what="the corkboard" />{!error && <PageWait what="the corkboard" />}</>;
  const notes = d.notes.filter((n) => filter === "all" || n.user_id === filter).sort((a, b) => (b.pinned_top ? 1 : 0) - (a.pinned_top ? 1 : 0));

  if (view === "fmn") return <Fmn facts={facts} back={() => setView("board")} />;

  return (
    <div id="notesBoard">
      <h2 className="pane-title">The corkboard 📌</h2>
      <p className="pane-sub">Drag them around. ✏️ to edit, 📌 to pin, ✕ twice to peel one off.</p>
      <LoadError error={error} onRetry={refresh} what="the latest" />

      <FmnSign facts={facts} partner={partner} onOpen={() => setView("fmn")} />

      <div className="f-group board-filter">
        <button className={"fchip" + (filter === "all" ? " active" : "")} onClick={() => setFilter("all")}>Both 💛</button>
        <button className={"fchip" + (filter === me.id ? " active" : "")} onClick={() => setFilter(me.id)}>{me.display_name}</button>
        {partner && <button className={"fchip" + (filter === partner.id ? " active" : "")} onClick={() => setFilter(partner.id)}>{partner.display_name}</button>}
      </div>
      <div className="board" ref={boardRef}>
        {notes.map((n) => (
          <StickyNote key={n.id} n={n} items={d.items.filter((i) => i.note_id === n.id)} board={boardRef} goals={d.goals}
            editing={editingId === n.id} setEditing={(v) => setEditingId(v ? n.id : null)} onPeel={() => peel(n)} peelArmed={armedPeel === n.id} onPin={() => setPinNote(n)} gone={gone[n.id]} />
        ))}
        {!notes.length && <div className="scrap-empty" style={{ position: "absolute", left: 16, top: 16, color: "#6B4423" }}>an empty corkboard — stick the first note 📌</div>}
      </div>
      {pinBox && (
        <div className="pin-box">
          <span className="pb-label">which colour for the {pinBox}? 🎨</span>
          {NOTE_COLORS.map((c) => <button key={c.c} className="pb-swatch" style={{ background: c.css }} aria-label={c.label} onClick={() => addNote(pinBox, c.c)} />)}
        </div>
      )}
      <button className="add-note-btn" onClick={() => setPinBox(pinBox === "note" ? null : "note")}>＋ stick a new note</button>
      <button className="add-note-btn" onClick={() => setPinBox(pinBox === "list" ? null : "list")}>🧺 start a list</button>

      <PinSheet n={pinNote} goals={d.goals} onClose={() => setPinNote(null)} />
    </div>
  );
}

function StickyNote({ n, items, board, editing, setEditing, onPeel, peelArmed, onPin, gone, goals }) {
  const { supabase, me, who, letterOf, couple, toast } = useDuo();
  const mine = n.user_id === me.id;
  const el = useRef();
  const [pos, setPos] = useState(null);
  const [fresh] = useState(() => Date.now() - new Date(n.created_at).getTime() < 3000);
  const [editItem, setEditItem] = useState(null);
  const drag = useRef(null);
  useEffect(() => { setPos(null); }, [n.pos_x, n.pos_y]);

  function down(e) {
    if (e.target.closest(".peel,.npen,.npin,.nlist") || e.target.isContentEditable) return;
    drag.current = { sx: e.clientX, sy: e.clientY, ox: el.current.offsetLeft, oy: el.current.offsetTop, moved: false };
    el.current.classList.add("dragging"); el.current.setPointerCapture(e.pointerId);
  }
  function move(e) {
    const d = drag.current; if (!d) return;
    const b = board.current, bw = b.clientWidth - el.current.offsetWidth, bh = b.clientHeight - el.current.offsetHeight;
    d.moved = true;
    setPos({ x: Math.max(2, Math.min(bw - 2, d.ox + e.clientX - d.sx)), y: Math.max(2, Math.min(bh - 2, d.oy + e.clientY - d.sy)) });
  }
  async function up() {
    const d = drag.current; drag.current = null; el.current?.classList.remove("dragging");
    if (!d?.moved || !el.current) return;
    const b = board.current;
    const { error } = await supabase.from("notes").update({ pos_x: (el.current.offsetLeft / b.clientWidth).toFixed(4), pos_y: (el.current.offsetTop / b.clientHeight).toFixed(4) }).eq("id", n.id);
    if (error) toast("couldn't move that — " + error.message);
  }
  const style = pos ? { left: pos.x + "px", top: pos.y + "px" } : { left: `clamp(2px, ${n.pos_x * 100}%, calc(100% - 216px))`, top: `clamp(2px, ${n.pos_y * 100}%, calc(100% - 175px))` };
  const isList = n.kind === "list";
  const pinLbl = [n.pinned_top && "📌", n.pinned_day && "📅 " + format(fromKey(n.pinned_day), "MMM d"), n.goal_id && (goals.find((g) => g.id === n.goal_id)?.emoji || "🎯")].filter(Boolean).join(" ");
  const write = async (q, what) => { const { error } = await q; if (error) toast(`couldn't ${what} — ${error.message}`); };

  return (
    <div ref={el} className={`note ${n.color}${isList ? " is-list" : ""}${fresh ? " fresh" : ""}${gone ? " gone" : ""}${n.pinned_top ? " is-pinned" : ""}`}
      style={{ ...style, transform: `rotate(${n.tilt}deg)`, zIndex: n.pinned_top ? 5 : undefined }}
      onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
      <span className={"who-tag " + (who(n.user_id) === "you" ? "wt-you" : "wt-him")}>{letterOf(n.user_id)}</span>
      {mine && <button className="peel" aria-label={peelArmed ? "Tap again to remove this note" : "Remove note"} title={peelArmed ? "sure? tap again" : "peel off"} style={peelArmed ? { background: "var(--rose)", color: "#fff" } : undefined} onClick={(e) => { e.stopPropagation(); onPeel(); }}>{peelArmed ? "sure?" : "✕"}</button>}
      {mine && !isList && <button className="npen" aria-label="Edit note" onClick={(e) => { e.stopPropagation(); setEditing(true); }}>✏️</button>}
      <button className="npen npin" style={{ right: mine ? (isList ? 38 : 67) : 9 }} aria-label="Pin note" onClick={(e) => { e.stopPropagation(); onPin(); }}>📌</button>
      {isList ? (
        <>
          <Editable as="span" className="note-title" value={n.title} placeholder="a list" editing={editItem === "title"} disabled={!mine}
            onStart={() => setEditItem("title")} onCommit={async (t) => { setEditItem(null); if (t !== n.title) await write(supabase.from("notes").update({ title: t || "a list" }).eq("id", n.id), "rename"); }} />
          <ul className="nlist">
            {items.map((it) => (
              <li key={it.id} className={it.done ? "done" : ""}>
                <span className="cb" onClick={async (e) => { e.stopPropagation(); await write(supabase.from("list_items").update({ done: !it.done }).eq("id", it.id), "tick that"); }}>{it.done ? "✓" : ""}</span>
                <Editable className="li-txt" value={it.text} editing={editItem === it.id} onStart={() => setEditItem(it.id)}
                  onCommit={async (t) => { setEditItem(null); if (!t) await write(supabase.from("list_items").delete().eq("id", it.id), "remove that"); else if (t !== it.text) await write(supabase.from("list_items").update({ text: t }).eq("id", it.id), "save that"); }} />
              </li>
            ))}
            <li className="n-add" onClick={async (e) => { e.stopPropagation(); const { data, error } = await supabase.from("list_items").insert({ note_id: n.id, couple_id: couple.id, text: "…", added_by: me.id, sort: items.length }).select().single(); if (error) toast("couldn't add — " + error.message); if (data) setEditItem(data.id); }}>
              <span className="cb">＋</span><span className="li-txt">add</span>
            </li>
          </ul>
        </>
      ) : (
        <Editable className="note-text" value={n.body} placeholder="…" editing={editing} disabled={!mine} onStart={() => mine && setEditing(true)}
          onCommit={async (t) => { setEditing(false); if (t !== n.body) await write(supabase.from("notes").update({ body: t || "…" }).eq("id", n.id), "save"); }} />
      )}
      <span className="note-age">{ago(n.updated_at || n.created_at)}</span>
      {pinLbl && <span className="pin-top">{pinLbl}</span>}
    </div>
  );
}

function PinSheet({ n, goals, onClose }) {
  const { supabase, toast } = useDuo();
  const [day, setDay] = useState(""); const [goal, setGoal] = useState(""); const [top, setTop] = useState(false);
  useEffect(() => { if (n) { setDay(n.pinned_day || ""); setGoal(n.goal_id || ""); setTop(!!n.pinned_top); } }, [n?.id]);
  async function save() {
    const { error } = await supabase.from("notes").update({ pinned_top: top, pinned_day: day || null, goal_id: goal || null }).eq("id", n.id);
    if (error) toast("couldn't pin — " + error.message); else onClose();
  }
  return (
    <Sheet open={!!n} onClose={onClose}>
      <h3 className="c-title">Pin this note 📌<small>either of you can pin — the words stay the author's</small></h3>
      <button className={"cyc-share" + (top ? " on" : "")} style={{ width: "100%", justifyContent: "center", marginBottom: 12 }} onClick={() => setTop(!top)}>pin to the top of the board <span className="sw" /></button>
      <div className="sheet-label">pin to a calendar day</div>
      <DateField value={day} clearable placeholder="no day" ariaLabel="pin to a calendar day" onChange={setDay} />
      <div className="sheet-label">attach to a jar</div>
      <select aria-label="which jar it is about" className="note-input" value={goal} onChange={(e) => setGoal(e.target.value)}>
        <option value="">— none —</option>
        {goals.map((g) => <option key={g.id} value={g.id}>{g.emoji} {g.name}</option>)}
      </select>
      <button className="save-btn" onClick={save}>Save pins 💛</button>
    </Sheet>
  );
}

/* ───── Forget-me-nots: "the house menu" ───── */

const ChalkCup = () => (
  <svg className="mn-cup" viewBox="0 0 52 56" aria-hidden="true">
    <g className="mn-steam" stroke="#F4F1E8" strokeWidth="2" fill="none" strokeLinecap="round">
      <path d="M18 18 q-4 -5 0 -9 q4 -4 0 -8" /><path d="M26 18 q-4 -5 0 -9 q4 -4 0 -8" /><path d="M34 18 q-4 -5 0 -9 q4 -4 0 -8" />
    </g>
    <path d="M8 24 h34 v14 q0 14 -17 14 q-17 0 -17 -14z" fill="none" stroke="#F4F1E8" strokeWidth="2.4" strokeLinejoin="round" />
    <path d="M42 28 q9 0 8 7 q-1 6 -9 6" fill="none" stroke="#F4F1E8" strokeWidth="2.4" />
    <path d="M20 34 q5 5 10 0" stroke="#F6CBD5" strokeWidth="2" fill="none" />
  </svg>
);

/** The corkboard's way in: a little café chalkboard with today's special — one thing you remembered. */
function FmnSign({ facts, partner, onOpen }) {
  const lines = useMemo(() => specials(facts, partner), [facts, partner]);
  const filled = facts.filter((f) => f.value).length;
  const shown = lines.length ? lines : ["nothing chalked up yet — tap to start ✦"];
  return (
    <button className="mn-sign chalk" onClick={onOpen}>
      <span className="ms-in">
        <ChalkCup />
        <span className="ms-txt">
          <span className="ms-tt">✦ today&apos;s special ✦</span>
          <span className={"ms-rot n" + shown.length}>{shown.map((l, i) => <span key={i}>{l}</span>)}</span>
        </span>
      </span>
      <span className="ms-ft"><b>Forget-me-nots</b><span>{filled ? `${filled} on the menu` : `${facts.length} to fill in`} →</span></span>
    </button>
  );
}

const BULBS = ["#FFD97A", "#FFB59E", "#F6CBD5", "#ABD3DE", "#C9E3B8"];
function FairyLights() {
  const n = 12;
  let d = "M0 4";
  for (let i = 0; i < n; i++) d += ` Q${(i + .5) * 100 / n} 20 ${(i + 1) * 100 / n} 4`;
  return (
    <div className="mn-lights" aria-hidden="true">
      <svg viewBox="0 0 100 24" preserveAspectRatio="none"><path d={d} stroke="#6B4628" strokeWidth="1.2" fill="none" vectorEffect="non-scaling-stroke" /></svg>
      {Array.from({ length: n }, (_, i) => <i key={i} style={{ left: `${(i + .5) * 100 / n}%`, "--b": BULBS[i % 5], animationDelay: `${(i % 3) * 1.1}s` }} />)}
    </div>
  );
}

function Fmn({ facts, back }) {
  const { supabase, couple, me, partner, toast } = useDuo();
  const [tab, setTab] = useState(partner ? partner.id : me.id);
  const [editing, setEditing] = useState(null); // `${id}:t` | `${id}:v`
  const [armed, setArmed] = useState(null);
  const [quiz, setQuiz] = useState(false);
  const [seen, setSeen] = useState({});
  const [chalked, setChalked] = useState(null); // the one just written in — the chalk writes it on
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 3500); return () => clearTimeout(t); }, [armed]);
  useEffect(() => { setQuiz(false); setSeen({}); setEditing(null); }, [tab]);
  useEffect(() => { if (!chalked) return; const t = setTimeout(() => setChalked(null), 1600); return () => clearTimeout(t); }, [chalked]);
  const about = tab === "us" ? null : tab;
  const list = facts.filter((f) => (about ? f.about_profile_id === about : f.about_profile_id === null));
  const filled = list.filter((f) => f.value);
  const theirName = tab === "us" || tab === me.id ? null : partner?.display_name;
  const title = tab === "us" ? "Our usual" : tab === me.id ? "Your usual" : `${partner?.display_name}'s usual`;
  const sub = tab === "us" ? "the two of you, on one board"
    : tab === me.id ? `about you — so ${partner?.display_name || "your person"} never has to ask`
    : filled.length === list.length ? "all chalked in 💛" : `${filled.length} of ${list.length} chalked in · ask nicely for the rest`;
  const canQuiz = tab !== me.id && filled.length > 0;
  const checked = filled.filter((f) => seen[f.id]).length;

  async function add(section) {
    const { data, error } = await supabase.from("facts").insert({ couple_id: couple.id, about_profile_id: about, section, emoji: "💭", label: "", value: "", sort: list.length }).select().single();
    if (error) toast("couldn't add — " + error.message);
    if (data) setEditing(data.id + ":t");
  }
  async function save(f, field, t) {
    setEditing(null);
    if (t === f[field]) return;
    const { error } = await supabase.from("facts").update({ [field]: t }).eq("id", f.id);
    if (error) { toast(error.message); return; }
    if (field === "value" && t && !f.value) setChalked(f.id);
  }
  // these hold birthdays and allergies — two taps to remove, never one
  async function remove(f) {
    if (armed !== f.id) { setArmed(f.id); return; }
    setArmed(null);
    const { error } = await supabase.from("facts").delete().eq("id", f.id);
    if (error) toast("couldn't remove — " + error.message);
  }
  const tabs = [partner && { id: partner.id, label: `${partner.display_name}'s` }, { id: me.id, label: "Yours" }, { id: "us", label: "Ours" }].filter(Boolean);

  return (
    <div id="fmnPage">
      <button className="gh-back" onClick={back}>← back to the corkboard</button>
      <h2 className="pane-title">Forget-me-nots 🌸</h2>
      <p className="pane-sub">The house menu — everything they love, chalked up.</p>
      <div className="mn-wall">
        <FairyLights />
        <div className="mn-tags" role="tablist">
          {tabs.map((x) => <button key={x.id} role="tab" aria-selected={tab === x.id} className={"mn-tag chalk" + (tab === x.id ? " on" : "")} onClick={() => setTab(x.id)}>{x.label}</button>)}
        </div>
        <div className={"mn-board chalk" + (quiz ? " quizzing" : "")}>
          {canQuiz && <button className={"mn-quiz" + (quiz ? " on" : "")} onClick={() => { setQuiz(!quiz); setSeen({}); setEditing(null); }}>{quiz ? "✓ done" : "🙈 quiz me"}</button>}
          <div className="mn-title">{title}</div>
          <svg className="mn-under" viewBox="0 0 150 10" aria-hidden="true"><path d="M4 6 Q40 1 75 5 T146 4" stroke="#F6CBD5" strokeWidth="2.2" fill="none" strokeLinecap="round" /></svg>
          <div className="mn-sub">{quiz ? quizLine(checked, filled.length, theirName) : sub}</div>
          <div className="mn-cols">
            {MENU.map((sec) => {
              const rows = list.filter((f) => f.section === sec.key && (!quiz || f.value))
                .sort((a, b) => (isAllergy(a) && a.value ? 1 : 0) - (isAllergy(b) && b.value ? 1 : 0));
              if (quiz && !rows.length) return null;
              return (
                <div className={"mn-sec s-" + sec.key} key={sec.key}>
                  <h5>{sec.title}</h5>
                  {rows.map((f) => quiz
                    ? <QuizLine key={f.id} f={f} name={theirName} seen={!!seen[f.id]} onPeek={() => setSeen((s) => ({ ...s, [f.id]: !s[f.id] }))} />
                    : <MenuLine key={f.id} f={f} editing={editing} setEditing={setEditing} save={save} armed={armed === f.id} onRemove={() => remove(f)} chalked={chalked === f.id} />)}
                  {!quiz && <button className="mn-add" onClick={() => add(sec.key)}>＋ chalk one up</button>}
                </div>
              );
            })}
          </div>
        </div>
        <div className="mn-ledge" aria-hidden="true"><i /><i /></div>
      </div>
    </div>
  );
}

const ChalkRing = () => <svg className="mn-ring" viewBox="0 0 64 40" preserveAspectRatio="none" aria-hidden="true"><path d="M8 22 C6 8 54 4 58 18 C62 32 14 38 9 24 C7 18 20 10 34 9" stroke="#FFE39A" strokeWidth="2" fill="none" strokeLinecap="round" /></svg>;

function MenuLine({ f, editing, setEditing, save, armed, onRemove, chalked }) {
  const eT = editing === f.id + ":t", eV = editing === f.id + ":v";
  const onLine = !eV && (!f.value || fitsOnLine(f.value));
  const cd = countdown(f);
  const value = (cls) => (
    <Editable as="span" className={cls} value={f.value} placeholder="ask?" editing={eV} onStart={() => setEditing(f.id + ":v")} onCommit={(t) => save(f, "value", t)} />
  );
  const x = (
    <button className={"mn-x" + (armed ? " armed" : "")} aria-label={armed ? "Tap again to remove" : "Remove"} onClick={(e) => { e.stopPropagation(); onRemove(); }}>{armed ? "sure?" : "✕"}</button>
  );
  const label = <Editable as="span" className="mn-t" value={f.label} placeholder="name me" editing={eT} onStart={() => setEditing(f.id + ":t")} onCommit={(t) => save(f, "label", t)} />;
  if (isAllergy(f) && f.value && !eV) {
    return <div className={"mn-notice" + (chalked ? " write" : "")}>{x}<b>⚠ allergy notice:</b> {value("mn-v")}</div>;
  }
  return (
    <div className={"mn-item" + (chalked ? " write" : "") + (f.value ? "" : " blank")}>
      <div className="mn-line">
        <span className="mn-emo">{f.emoji}</span>{label}<span className="mn-ld" />
        {onLine && <span className="mn-pr">{value("mn-v")}{cd?.soon && <ChalkRing />}</span>}
        {x}
      </div>
      {!onLine && <div className="mn-long">{value("mn-v")}</div>}
      {cd && <span className={"mn-cd" + (cd.soon ? " soon" : "")}>{cd.text}</span>}
    </div>
  );
}

function QuizLine({ f, name, seen, onPeek }) {
  const onLine = fitsOnLine(f.value);
  return (
    <button className={"mn-item mn-q" + (seen ? " seen write" : "")} onClick={onPeek} aria-label={seen ? f.value : quizQuestion(f, name) + " — tap to check"}>
      <span className="mn-line">
        <span className="mn-emo">{f.emoji}</span><span className="mn-t">{f.label}</span><span className="mn-ld" />
        {seen ? (onLine && <span className="mn-pr"><span className="mn-v">{f.value}</span></span>) : <span className="mn-hide">? tap</span>}
      </span>
      {seen && !onLine && <span className="mn-long"><span className="mn-v">{f.value}</span></span>}
    </button>
  );
}
