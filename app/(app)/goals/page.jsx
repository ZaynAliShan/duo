"use client";
import { useEffect, useId, useState } from "react";
import { format } from "date-fns";
import { acctEmoji } from "@/components/AccountForm";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Sheet from "@/components/Sheet";
import CountUp from "@/components/CountUp";
import DateField from "@/components/DateField";
import { fetchGoals } from "@/lib/queries/goals";
import { fmt, parseAmount } from "@/lib/format";
import { paceLine } from "@/lib/pace";
import { jarStatus, fullBy, thisMonth, sharesBy, ringSegments, rsK, dreamLine, quickAdds } from "@/lib/goals";
import { GOAL_COLORS, GOAL_EMOJIS, BUCKET_EMOJIS } from "@/lib/palette";
import { copy } from "@/lib/copy";

/* Goals — D · rings & tiles (Zain's pick from duo-goals-cards.html), on the same pages as before:
   the hub (In the jars · Saving jars · Bucket list) → Saving jars / Bucket list / a jar's history.
   #hubJarsCard, #hubBucketCard and .contrib stay on as hooks for the UI scripts. */
export default function GoalsPage() {
  const { supabase, couple, me, confetti, toast } = useDuo();
  const [d, refresh, error] = useLive(["goals", "goal_contributions", "bucket_items"], () => (couple ? fetchGoals(supabase, couple.id) : null), [], "goals");
  const [view, setView] = useState("hub"); // hub | jars | bucket | history
  const [histId, setHistId] = useState(null);
  const [contrib, setContrib] = useState(null);   // { g, amount } — the add sheet, maybe with an amount already in
  const [editContrib, setEditContrib] = useState(null); // {contribution, goal}
  const [editGoal, setEditGoal] = useState(undefined); // undefined closed · null new · goal
  const [editDream, setEditDream] = useState(null);
  const [newDream, setNewDream] = useState("");
  useEffect(() => { window.scrollTo({ top: 0 }); }, [view]);
  if (!d) return <><h2 className="pane-title">Our goals 🎯</h2><LoadError error={error} onRetry={refresh} what="the goals" />{!error && <PageWait what="the goals" />}</>;
  const { jars, bucket } = d;

  async function tick(it) {
    const now = !it.done_at;
    const { error } = await supabase.from("bucket_items").update({ done_at: now ? new Date().toISOString() : null, done_by: now ? me.id : null }).eq("id", it.id);
    if (error) return toast("couldn't tick that — " + error.message);
    if (now) confetti();
  }
  async function addDream() {
    const t = newDream.trim(); if (!t) return;
    const { error } = await supabase.from("bucket_items").insert({ couple_id: couple.id, title: t, emoji: BUCKET_EMOJIS[bucket.length % BUCKET_EMOJIS.length], added_by: me.id, sort: bucket.length });
    if (error) return toast("couldn't add that — " + error.message);
    setNewDream("");
  }
  const addRow = (
    <div className="gl-addrow">
      <input className="note-input" placeholder="add a dream…" aria-label="a new dream" maxLength={40} value={newDream} onChange={(e) => setNewDream(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addDream()} />
      <button onClick={addDream}>add ✨</button>
    </div>
  );

  return (
    <div className="gl">
      <LoadError error={error} onRetry={refresh} what="the latest" />
      {view === "hub" && <Hub d={d} go={setView} />}
      {view === "jars" && (
        <div>
          <button className="gh-back" onClick={() => setView("hub")}>← back to goals</button>
          <h2 className="pane-title">Saving jars 🫙</h2>
          <p className="pane-sub">Fill them together. 100% is worth confetti.</p>
          {!jars.length && <div className="scrap-empty">{copy.jarsEmpty}</div>}
          <div className="gl-jars">
            {jars.map((g, i) => <JarCard key={g.id} i={i} g={g} onAdd={(amount) => setContrib({ g, amount })} onEdit={() => setEditGoal(g)} onHistory={() => { setHistId(g.id); setView("history"); }} />)}
          </div>
          <div className="gl-center"><button className="gl-new" onClick={() => setEditGoal(null)}>＋ start a new jar</button></div>
        </div>
      )}
      {view === "bucket" && <BucketPage bucket={bucket} back={() => setView("hub")} tick={tick} onEdit={setEditDream} addRow={addRow} />}
      {view === "history" && <History g={jars.find((x) => x.id === histId)} back={() => setView("jars")} onEdit={(h) => setEditContrib({ c: h, g: jars.find((x) => x.id === histId) })} />}

      <ContributeSheet item={contrib} onClose={() => setContrib(null)} />
      <ContribEditSheet item={editContrib} onClose={() => setEditContrib(null)} />
      <GoalSheet g={editGoal} onClose={() => setEditGoal(undefined)} count={jars.length} />
      <DreamSheet it={editDream} onClose={() => setEditDream(null)} />
    </div>
  );
}

/* ───────── little pictures ───────── */

/** A ring: one arc per segment ({frac, color}), over a soft track. */
function Ring({ segs, size = 112, stroke = 12, track, children, className = "" }) {
  const r = 50 - stroke / 2, C = 2 * Math.PI * r; let off = 0;
  return (
    <span className={"gl-ring " + className} style={{ width: size, height: size }}>
      <svg viewBox="0 0 100 100" aria-hidden="true">
        <circle cx="50" cy="50" r={r} fill="none" stroke={track} strokeWidth={stroke} />
        {segs.map((s, i) => { const len = Math.max(0, s.frac * C - (segs.length > 1 ? 2.5 : 0)); const el = <circle key={i} className="gl-arc" style={{ animationDelay: 150 + i * 160 + "ms" }} cx="50" cy="50" r={r} fill="none" stroke={deep(s.color)} strokeWidth={stroke} strokeLinecap="round" strokeDasharray={`${len} ${C}`} strokeDashoffset={-off} />; off += s.frac * C; return el; })}
      </svg>
      <span className="ctr">{children}</span>
    </span>
  );
}
/** the jar colours are pastels; arcs and bars use a slightly deeper version so they read on cream */
const deep = (c) => `color-mix(in srgb, ${c} 86%, #4A3527)`;

/** A glass jar with the jar's colour in it, up to how full it is; `wave` makes the top move gently. The liquid is drawn
 *  full and pushed down by how empty the jar is, so it rises in when the page opens and rises again when money goes in. */
function JarArt({ g, wave, delay = 0 }) {
  const id = useId().replace(/:/g, "");
  const empty = 110 * (1 - Math.min(100, Math.max(0, g.pct)) / 100), y = 42;
  const body = "M22 36 h76 q8 0 8 10 v96 q0 16 -16 16 h-60 q-16 0 -16 -16 v-96 q0 -10 8 -10z";
  return (
    <svg className="gl-jar" viewBox="0 0 120 165" aria-hidden="true">
      <defs><clipPath id={id}><path d={body} /></clipPath></defs>
      <path d={body} className="glass" />
      <g clipPath={`url(#${id})`}><g className="gl-fill" style={{ transform: `translateY(${empty}px)`, animationDelay: delay + "ms" }}><g className={wave ? "gl-wave" : ""}><path d={`M-20 ${y} q10 -5 20 0 t20 0 t20 0 t20 0 t20 0 t20 0 t20 0 v130 h-160z`} fill={g.color} /></g></g></g>
      <path d={body} fill="none" className="rim" strokeWidth="2" />
      <path d="M24 52 v80" stroke="rgba(255,255,255,.7)" strokeWidth="4" strokeLinecap="round" />
      <rect x="30" y="20" width="60" height="18" rx="5" fill="#C9A070" /><rect x="30" y="20" width="60" height="5" rx="2" fill="#E0BE8E" />
    </svg>
  );
}

/** A dream's tiny postcard: its emoji on a little picture with a stamp. */
const SKIES = ["linear-gradient(180deg,#2A3A6A,#3E8A7A)", "linear-gradient(180deg,#FBE3DB,#F2B8A2)", "linear-gradient(180deg,#FFE1A8,#E9A86B)", "linear-gradient(180deg,#CFE3F0,#9CC3D9)", "linear-gradient(180deg,#E4EEDF,#A9C6A0)", "linear-gradient(180deg,#EADFF5,#C9B6E4)"];
function Postcard({ it, i = 0, size = 64 }) {
  return <span className="gl-pc" style={{ "--w": size + "px", background: SKIES[i % SKIES.length] }} aria-hidden="true"><span className="e">{it.emoji}</span><span className="st" /></span>;
}

function Chip({ g }) {
  const s = jarStatus(g);
  return <span className={"gl-chip " + s.kind}>{s.label}</span>;
}

const money = (x) => fmt(Math.round(x));

/** you · 67,000 ▬▬▬▬▬▬ Hamna · 73,500 — always you first, in your colour. */
function Split({ by, big }) {
  const { me, partner } = useDuo();
  const mine = by[me.id] || 0, theirs = partner ? by[partner.id] || 0 : 0;
  return (
    <div className={"gl-split" + (big ? " big" : "")}>
      <div className="bar"><i className="you" style={{ flexGrow: mine || 0.0001 }} /><i className="him" style={{ flexGrow: theirs || 0.0001 }} /></div>
      <div className="k"><span>you · <b>{fmt(mine)}</b></span>{partner && <span>{partner.display_name} · <b>{fmt(theirs)}</b></span>}</div>
    </div>
  );
}

/* ───────── the hub ───────── */

function Hub({ d, go }) {
  const { tz } = useDuo();
  const { jars, bucket, contribs } = d;
  const saved = jars.reduce((s, g) => s + g.saved, 0), target = jars.reduce((s, g) => s + g.target, 0);
  // the ring counts each jar up to its own target (like ringSegments), so an overfull jar can't make 100% while another is empty
  const filled = jars.reduce((s, g) => s + Math.min(g.saved, g.target), 0);
  const pct = target ? (filled >= target ? 100 : Math.min(99, Math.round((filled / target) * 100))) : 0;
  const month = thisMonth(contribs, tz);
  const done = bucket.filter((b) => b.done_at).length;
  const line = dreamLine(bucket);
  return (
    <div>
      <h2 className="pane-title">Our goals 🎯</h2>
      <p className="pane-sub">Everything you two are dreaming toward — the money and the magic.</p>

      <section className="gl-hero gl-in" aria-label="In the jars">
        <div className="gl-hero-top">
          <Ring segs={ringSegments(jars)} track="rgba(255,255,255,.6)"><b><CountUp n={pct} delay={150} />%</b><small>of {rsK(target)}</small></Ring>
          <div className="gl-hero-num">
            <div className="lbl">In the jars</div>
            <div className="v"><CountUp n={saved} f={money} delay={150} /></div>
          </div>
          <ul className="gl-legend">{jars.map((g, i) => <li key={g.id} className="gl-in" style={{ "--i": i + 2 }}><i style={{ background: deep(g.color) }} /><span>{g.name}</span><b>{g.pct}%</b></li>)}</ul>
        </div>
        <div className="gl-hero-side">
          <Split by={sharesBy(contribs)} big />
          <div className="gl-month gl-in" style={{ "--i": 4 }}><span aria-hidden="true">✨</span>{month.count
            ? <span>this month you two added <b>{fmt(month.amount)}</b> · {month.count} {month.count === 1 ? "time" : "times"}</span>
            : <span>nothing in the jars yet this month — even a little counts 💛</span>}</div>
        </div>
      </section>

      <div className="gl-hub-grid">
        <section className="gl-card gl-in" style={{ "--i": 2 }} id="hubJarsCard" role="button" tabIndex={0} onClick={() => go("jars")} onKeyDown={(e) => e.key === "Enter" && go("jars")}>
          <header className="gl-card-h"><h3>Saving jars 🫙</h3><small>{jars.length} {jars.length === 1 ? "jar" : "jars"}</small><span className="gl-see">see all →</span></header>
          {!jars.length ? <div className="gl-empty">{copy.jarsEmpty}</div> : (
            <div className="gl-tiles">{jars.map((g, i) => (
              <div className="gl-tile gl-in" key={g.id} style={{ "--gc": g.color, "--i": i + 3 }}>
                <div className="gl-tile-top"><JarArt g={g} delay={300 + i * 120} /><span className="p"><CountUp n={g.pct} delay={300 + i * 120} />%</span></div>
                <div className="nm">{g.emoji} {g.name}</div>
                <Chip g={g} />
                <div className="amt">{rsK(g.saved)} <span>of {rsK(g.target)}</span></div>
                <div className="when">{g.pct >= 100 ? "you two did it 🎉" : fullBy(g) ? <>full {fullBy(g)} at this pace</> : "the first drop starts the clock 💛"}</div>
              </div>
            ))}</div>
          )}
        </section>

        <section className="gl-card gl-in" style={{ "--i": 3 }} id="hubBucketCard" role="button" tabIndex={0} onClick={() => go("bucket")} onKeyDown={(e) => e.key === "Enter" && go("bucket")}>
          <header className="gl-card-h"><h3>Bucket list 🌈</h3><small>{done} of {bucket.length} done</small><span className="gl-see">open →</span></header>
          {!bucket.length ? <div className="gl-empty">{copy.bucketEmpty}</div> : <>
            {line.next ? (
              <div className="gl-next gl-in" style={{ "--i": 4 }}><Postcard it={line.next} i={bucket.indexOf(line.next)} size={72} /><span><small>next dream</small><b>{line.next.title}</b><AddedBy uid={line.next.added_by} /></span></div>
            ) : <div className="gl-next all"><span aria-hidden="true">🌈</span><span><b>every dream ticked off</b><small>time to dream bigger</small></span></div>}
            <div className="gl-tl" aria-hidden="true">{line.dots.map((b, i) => (
              <span key={b.id} className="gl-tl-i" style={{ "--i": i }}>{i > 0 && <span className={"ln" + (b.done_at && line.dots[i - 1].done_at ? " done" : "")} />}<span className={"dot" + (b.done_at ? " done" : "")}>{b.done_at ? "✓" : b.emoji}</span></span>
            ))}{line.more > 0 && <span className="gl-tl-more">+{line.more}</span>}</div>
            <div className="gl-tl-k">{done ? `${done} done together` : "none ticked yet"} · {bucket.length - done} still waiting ✨</div>
          </>}
        </section>
      </div>
    </div>
  );
}
function AddedBy({ uid }) {
  const { me, nameOf } = useDuo();
  return <small>added by {uid === me.id ? "you" : nameOf(uid)}</small>;
}

/* ───────── Saving jars ───────── */

function JarCard({ g, i = 0, onAdd, onEdit, onHistory }) {
  const { me, nameOf } = useDuo();
  const left = Math.max(0, g.target - g.saved), full = g.pct >= 100, by = fullBy(g), quick = quickAdds(g.target, g.saved);
  const last = g.hist.slice(0, 3);
  return (
    <article className="gl-jarcard gl-in" style={{ "--gc": g.color, "--i": i }}>
      <div className="gl-jc-top">
        <JarArt g={g} wave delay={250 + i * 120} />
        <div className="gl-jc-name">
          <h3>{g.name} {g.emoji}</h3>
          <div className="by">{g.target_date ? "by " + format(new Date(g.target_date + "T12:00"), "d MMM yyyy") : "no date — whenever"}</div>
          <Chip g={g} />
        </div>
        <Ring segs={[{ frac: g.pct / 100, color: g.color }]} size={62} stroke={13} track="var(--chip)" className="sm"><b><CountUp n={g.pct} delay={250 + i * 120} />%</b></Ring>
      </div>
      <div className="gl-money">
        <div className="gl-amt"><b>{fmt(g.saved)}</b><span>of {fmt(g.target)}</span></div>
        {!full && (
          <div className="gl-facts">
            <span className="gl-fact"><i aria-hidden="true">🎯</i><b>{fmt(left)}</b> to go</span>
            {by && <span className={"gl-fact" + (jarStatus(g).kind === "slow" ? " slow" : "")}><i aria-hidden="true">⏳</i>full <b>{by}</b> at this pace</span>}
          </div>
        )}
      </div>
      <p className="gl-pace">{full ? copy.goalDone : paceLine({ saved: g.saved, target: g.target, target_date: g.target_date, created_at: g.created_at })}</p>
      <div className="gl-gave"><small>who put in what</small><Split by={sharesBy(g.hist)} /></div>
      {!full && (
        <div className="gl-add">
          <div className="gl-seg" role="group" aria-label="quick amounts">
            {/* capped at what's left: only steps below it, and "fill it" for the rest (decision 22) */}
            {quick.steps.map((a) => <button key={a} className="contrib" onClick={() => onAdd(a)}>+{rsK(a)}</button>)}
            {quick.fill && <button className="contrib fill" onClick={() => onAdd(quick.fill)}>fill it 🎉</button>}
          </div>
          <button className="contrib other" onClick={() => onAdd(null)}>＋ Add to the jar</button>
        </div>
      )}
      <div className="gl-hist">
        {!last.length && <div className="gl-h-empty">{copy.firstContribution}</div>}
        {last.map((h) => (
          <div key={h.id} className="gl-h"><span className={"gl-who " + (h.user_id === me.id ? "you" : "him")}>{(h.user_id === me.id ? me.display_name : nameOf(h.user_id)).charAt(0).toUpperCase()}</span>
            <span className="t">{h.user_id === me.id ? "you" : nameOf(h.user_id)} added {fmt(h.amount)}{h.note && <em> · {h.note}</em>}</span><small>{format(new Date(h.created_at), "d MMM")}</small></div>
        ))}
        <div className="gl-h-foot"><button onClick={onHistory}>🕐 {g.hist.length ? `all ${g.hist.length} · fix your own` : "history"}</button><button onClick={onEdit}>✏️ edit jar</button></div>
      </div>
    </article>
  );
}

/* ───────── Bucket list ───────── */

function BucketPage({ bucket, back, tick, onEdit, addRow }) {
  const todo = bucket.filter((b) => !b.done_at), done = bucket.filter((b) => b.done_at).sort((a, b) => String(b.done_at).localeCompare(String(a.done_at)));
  const idx = (b) => bucket.indexOf(b);
  return (
    <div>
      <button className="gh-back" onClick={back}>← back to goals</button>
      <h2 className="pane-title">Bucket list 🌈</h2>
      <p className="pane-sub">not money — just dreams. tick one off together.</p>
      {!bucket.length && <div className="scrap-empty">{copy.bucketEmpty}</div>}
      <div className="gl-bucket">
        <section>
          <h4 className="gl-sec">still to do · {todo.length}</h4>
          {todo.map((b, i) => (
            <div className="gl-dream gl-in" key={b.id} style={{ "--i": i }}>
              <button className="gl-dream-main" onClick={() => tick(b)} aria-label={`tick off: ${b.title}`}>
                <Postcard it={b} i={idx(b)} size={76} />
                <span className="t"><b>{b.title}</b><AddedBy uid={b.added_by} /></span>
                <span className="ck" aria-hidden="true" />
              </button>
              <button className="gl-edit" onClick={() => onEdit(b)} aria-label="Edit dream">✏️</button>
            </div>
          ))}
          {!todo.length && bucket.length > 0 && <div className="gl-empty">every dream ticked off — time to dream bigger 🌈</div>}
          {addRow}
        </section>
        <section>
          <h4 className="gl-sec">done together · {done.length}</h4>
          {!done.length ? <div className="gl-empty">the first one will be special 💛</div> : (
            <div className="gl-done">{done.map((b, i) => (
              <div className="gl-done-i gl-in" key={b.id} style={{ "--i": i + 1 }}>
                <button onClick={() => tick(b)} aria-label={`undo: ${b.title}`}><Postcard it={b} i={idx(b)} size={58} /><span><b>{b.title}</b><small>{format(new Date(b.done_at), "d MMM yyyy")} · tap to undo</small></span></button>
                <button className="gl-edit" onClick={() => onEdit(b)} aria-label="Edit dream">✏️</button>
              </div>
            ))}</div>
          )}
        </section>
      </div>
    </div>
  );
}

function History({ g, back, onEdit }) {
  const { me, partner, letterOf, who } = useDuo();
  if (!g) return null;
  const tot = { you: 0, him: 0 };
  g.hist.forEach((h) => { tot[who(h.user_id)] += Number(h.amount); });
  const all = tot.you + tot.him || 1;
  return (
    <div id="goalHistory">
      <button className="gh-back" onClick={back}>← back to the jars</button>
      <div className="gh-card">
        <div className="gh-head"><span className="gh-name">{g.name} {g.emoji}</span><span className="gh-sum"><b>{fmt(g.saved)}</b> of {fmt(g.target)} · {g.pct}%</span></div>
        <div className="gh-bar"><div className="gh-fill" style={{ width: g.pct + "%", background: g.color }} /></div>
        <div className="gh-summary">
          <div className="gh-stat you"><span className="gh-coin you">{letterOf(me.id)}</span><div><div className="v vy">{fmt(tot.you)}</div><div className="k">by {me.display_name} · {Math.round((tot.you / all) * 100)}% of the jar</div></div></div>
          {partner && <div className="gh-stat him"><span className="gh-coin him">{letterOf(partner.id)}</span><div><div className="v vh">{fmt(tot.him)}</div><div className="k">by {partner.display_name} · {Math.round((tot.him / all) * 100)}% of the jar</div></div></div>}
        </div>
        <p className="pane-sub" style={{ margin: "6px 0 0" }}>tap one of your own rows to fix or remove it ✏️</p>
        <div className="gh-scroll"><table className="gh-table">
          <thead><tr><th>Who</th><th>Contribution</th><th className="th-date">Date</th></tr></thead>
          <tbody>
            {!g.hist.length && <tr><td colSpan={3} style={{ textAlign: "center", padding: "20px 0", fontFamily: "var(--hand)", fontSize: 15.5, color: "var(--ink-soft)" }}>{copy.firstContribution}</td></tr>}
            {g.hist.map((h) => {
              const mine = h.user_id === me.id;
              return (
                <tr key={h.id} onClick={() => mine && onEdit(h)} style={mine ? { cursor: "pointer" } : undefined} title={mine ? "edit or remove" : undefined}>
                  <td><span className={"gh-coin " + who(h.user_id)}>{letterOf(h.user_id)}</span></td>
                  <td><span className="td-amt">{fmt(h.amount)}</span>{h.note && <span className="gh-note"> · {h.note}</span>}{mine && <span className="gh-note"> ✏️</span>}</td>
                  <td className="td-date">{format(new Date(h.created_at), "MMM d, yyyy")}</td>
                </tr>
              );
            })}
          </tbody>
        </table></div>
      </div>
    </div>
  );
}

/** Did this write finish the jar? Ask the DB (the trigger decides) instead of trusting a stale client sum. */
async function justCompleted(supabase, goalId, wasDone) {
  if (wasDone) return false;
  const { data } = await supabase.from("goals").select("completed_at").eq("id", goalId).maybeSingle();
  return !!data?.completed_at;
}

/** "from which card?" — a card's Budget plan fills its savings jars only with that card's money. It starts on the card
 *  you last looked at on Budget (if it's yours), else your first card. */
function ContributeSheet({ item, onClose }) {
  const { supabase, couple, me, myAccounts, accountsReady, budgetReady, confetti, toast } = useDuo();
  const g = item?.g;
  const [amt, setAmt] = useState(""); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const [from, setFrom] = useState(null);
  const ask = budgetReady && accountsReady && myAccounts.length > 0; // the column comes with the Budget migration
  useEffect(() => {
    setAmt(item?.amount ? String(Math.round(item.amount)) : ""); setNote(""); // a quick amount on the jar comes in already typed

    let last = null; try { last = localStorage.getItem("duo-budget-card-v1"); } catch {}
    setFrom(myAccounts.some((a) => a.id === last) ? last : myAccounts[0]?.id || null);
  }, [item]);
  const n = parseAmount(amt);
  async function save() {
    if (n == null || busy || (ask && !from)) return; setBusy(true);
    const row = { goal_id: g.id, couple_id: couple.id, user_id: me.id, amount: n, note: note.trim() };
    if (ask && from) row.account_id = from;
    const { error } = await supabase.from("goal_contributions").insert(row);
    if (error) { toast("couldn't add — " + error.message); setBusy(false); return; }
    if (await justCompleted(supabase, g.id, !!g.completed_at)) confetti();
    setBusy(false); onClose();
  }
  return (
    <Sheet open={!!g} onClose={onClose}>
      <h3 className="c-title">Add to {g?.name} {g?.emoji}</h3>
      <div className="chip-row">{[1000, 2500, 5000, 10000].map((a) => <button key={a} className={"chip" + (n === a ? " sel" : "")} onClick={() => setAmt(String(a))}>Rs {a.toLocaleString("en-PK")}</button>)}</div>
      <input className="note-input amt-input" type="text" inputMode="numeric" pattern="[0-9]*" placeholder="or type any amount (Rs)" aria-label="amount in rupees" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} />
      <input className="note-input" placeholder="a little note… (optional)" aria-label="a little note" maxLength={40} value={note} onChange={(e) => setNote(e.target.value)} />
      {ask && <><div className="sheet-label">from which card?</div>
        <div className="chip-row" role="radiogroup" aria-label="from which card">{myAccounts.map((a) => (
          <button key={a.id} type="button" role="radio" aria-checked={from === a.id} className={"chip" + (from === a.id ? " sel" : "")} onClick={() => setFrom(a.id)}>{acctEmoji(a)} {a.name}</button>))}</div></>}
      <button className="save-btn" disabled={n == null || busy || (ask && !from)} onClick={save}>Add to the jar 💛</button>
    </Sheet>
  );
}

/** Fix or remove one of your own contributions (RLS: own rows only). */
function ContribEditSheet({ item, onClose }) {
  const { supabase, toast } = useDuo();
  const c = item?.c, g = item?.g;
  const [amt, setAmt] = useState(""); const [note, setNote] = useState(""); const [armed, setArmed] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => { if (c) { setAmt(String(Math.round(c.amount))); setNote(c.note || ""); setArmed(false); } }, [c?.id]);
  const n = parseAmount(amt);
  async function save() {
    if (n == null || busy) return; setBusy(true);
    const { error } = await supabase.from("goal_contributions").update({ amount: n, note: note.trim() }).eq("id", c.id);
    setBusy(false);
    if (error) toast("couldn't change that — " + error.message); else onClose();
  }
  async function del() {
    if (!armed) { setArmed(true); return; }
    if (busy) return; setBusy(true);
    const { error } = await supabase.from("goal_contributions").delete().eq("id", c.id);
    setBusy(false);
    if (error) toast("couldn't remove that — " + error.message); else onClose();
  }
  return (
    <Sheet open={!!c} onClose={onClose}>
      <h3 className="c-title">Fix this contribution ✏️<small>{g ? ` · ${g.name} ${g.emoji}` : ""}</small></h3>
      <input className="note-input amt-input" type="text" inputMode="numeric" pattern="[0-9]*" placeholder="amount (Rs)" aria-label="amount in rupees" value={amt} onChange={(e) => setAmt(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} />
      <input className="note-input" placeholder="a little note… (optional)" aria-label="a little note" maxLength={40} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="save-btn" disabled={n == null || busy} onClick={save}>Save 💛</button>
      <button className="g-del" onClick={del}>{armed ? "really take it out of the jar? tap again 🥺" : "🗑 remove this contribution"}</button>
    </Sheet>
  );
}

function GoalSheet({ g, onClose, count }) {
  const { supabase, couple, confetti, toast } = useDuo();
  const open = g !== undefined;
  const [name, setName] = useState(""); const [emoji, setEmoji] = useState(GOAL_EMOJIS[0]); const [color, setColor] = useState(GOAL_COLORS[0]);
  const [target, setTarget] = useState(""); const [date, setDate] = useState(""); const [armed, setArmed] = useState(false); const [busy, setBusy] = useState(false);
  useEffect(() => {
    setArmed(false);
    if (g) { setName(g.name); setEmoji(g.emoji); setColor(g.color); setTarget(String(Math.round(g.target))); setDate(g.target_date || ""); }
    else { setName(""); setEmoji(GOAL_EMOJIS[0]); setColor(GOAL_COLORS[0]); setTarget(""); setDate(""); }
  }, [g, open]);
  const t = parseAmount(target);
  const valid = name.trim() && t != null;
  async function save() {
    if (!valid || busy) return; setBusy(true);
    const row = { name: name.trim(), emoji, color, target_amount: t, target_date: date || null };
    let error;
    if (g) {
      ({ error } = await supabase.from("goals").update(row).eq("id", g.id)); // completed_at: DB trigger
      if (!error && await justCompleted(supabase, g.id, !!g.completed_at)) confetti(); // lowering the target can finish a jar
    } else ({ error } = await supabase.from("goals").insert({ ...row, couple_id: couple.id, sort: count }));
    setBusy(false);
    if (error) toast("couldn't save — " + error.message); else onClose();
  }
  async function del() {
    if (!armed) { setArmed(true); return; }
    const { error } = await supabase.from("goals").delete().eq("id", g.id);
    if (error) toast("couldn't remove — " + error.message); else onClose();
  }
  const nContribs = g?.hist?.length || 0;
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="c-title">{g ? `Edit ${g.name} ${g.emoji}` : "Start a new jar 🫙"}</h3>
      <input className="note-input" placeholder="what are you two saving for?" aria-label="what the jar is for" maxLength={30} value={name} onChange={(e) => setName(e.target.value)} />
      <div className="chip-row">{GOAL_EMOJIS.map((e) => <button key={e} className={"chip" + (emoji === e ? " sel" : "")} style={{ fontSize: 17 }} onClick={() => setEmoji(e)}>{e}</button>)}</div>
      <input className="note-input amt-input" type="text" inputMode="numeric" pattern="[0-9]*" placeholder="target amount (Rs)" aria-label="target amount in rupees" value={target} onChange={(e) => setTarget(e.target.value.replace(/[^\d]/g, "").slice(0, 9))} />
      <div className="row2"><span className="sheet-label" style={{ alignSelf: "center", margin: 0, flex: "0 0 auto" }}>by when? (optional)</span><DateField value={date} clearable placeholder="no date" ariaLabel="by when?" onChange={setDate} /></div>
      <div className="color-row">{GOAL_COLORS.map((c) => <button key={c} className={"color-dot" + (color === c ? " sel" : "")} style={{ background: c }} aria-label="Jar color" onClick={() => setColor(c)} />)}</div>
      <button className="save-btn" disabled={!valid || busy} onClick={save}>Save the jar 💛</button>
      {g && <button className="g-del" onClick={del}>{armed ? (nContribs ? `this also removes its ${nContribs} contribution${nContribs === 1 ? "" : "s"} (${fmt(g.saved)}) from your totals — tap again 🥺` : "really remove it? tap again 🥺") : "🗑 remove this jar"}</button>}
    </Sheet>
  );
}

function DreamSheet({ it, onClose }) {
  const { supabase, toast } = useDuo();
  const [t, setT] = useState(""); const [e, setE] = useState("✨"); const [armed, setArmed] = useState(false);
  useEffect(() => { if (it) { setT(it.title); setE(it.emoji); setArmed(false); } }, [it?.id]);
  async function save() {
    if (!t.trim()) return;
    const { error } = await supabase.from("bucket_items").update({ title: t.trim(), emoji: e }).eq("id", it.id);
    if (error) toast(error.message); else onClose();
  }
  async function del() { if (!armed) { setArmed(true); return; } const { error } = await supabase.from("bucket_items").delete().eq("id", it.id); if (error) toast(error.message); else onClose(); }
  return (
    <Sheet open={!!it} onClose={onClose}>
      <h3 className="c-title">Edit this dream {it?.emoji}</h3>
      <input className="note-input" placeholder="what's the dream?" maxLength={40} value={t} onChange={(ev) => setT(ev.target.value)} />
      <div className="chip-row">{BUCKET_EMOJIS.map((x) => <button key={x} className={"chip" + (e === x ? " sel" : "")} style={{ fontSize: 17 }} onClick={() => setE(x)}>{x}</button>)}</div>
      <button className="save-btn" disabled={!t.trim()} onClick={save}>Save the dream 💛</button>
      <button className="g-del" onClick={del}>{armed ? "really let it go? tap again 🥺" : "🗑 let this dream go"}</button>
    </Sheet>
  );
}
