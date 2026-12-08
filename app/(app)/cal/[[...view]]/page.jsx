"use client";
import { useEffect, useMemo, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import { addMonths, format, getDay, getDaysInMonth, startOfMonth } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import { fmt, dayKey, todayKey, fromKey, keyOf, ordinal } from "@/lib/format";
import { copy } from "@/lib/copy";
import { buildModel, cycleInfo, seasonView, calendarDay, cyclePaused, PHASES } from "@/lib/cycle";
import { fetchCycle, useCycleOwner } from "@/lib/queries/cycle";
import { recursHits, weekKeys, monthiversary, dayBundle, dayPicture, monthSummary, phasePicture, tripNearPeriod } from "@/lib/calendar";
import { fetchAll } from "@/lib/queries/all";
import { monthsName } from "@/lib/us";
import "./cal.css";

/* Calendars — Zain's pick from duo-calendars-hubcards.html (6 Dec 2026):
   hub = B1 · wall calendars (binder rings + a coloured month band over A2's warm-glow card),
   month + cycle pages = A · "a picture a day" grids, day card = A2 · warm glow. Same data and logic as before. */

const MARK_KINDS = [["bill", "💡"], ["trip", "🏔"], ["birthday", "🎂"], ["anniv", "💞"], ["other", "📌"]];
const ANNIV_LINES = (nth) => ["another month of choosing each other 💛", "our day, big deal. happy monthiversary.", `the ${nth} never goes unnoticed around here 💞`];
const DOW = ["M", "T", "W", "T", "F", "S", "S"];

export default function CalendarsPage() {
  const { view } = useParams();
  const router = useRouter();
  const v = view?.[0] || "hub";
  const { supabase, couple, tz } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error] = useLive(["entries", "goal_contributions", "goals", "calendar_marks", "notes", "cycles", "cycle_logs", "profiles"], async () => {
    if (!couple) return null;
    const [e, c, g, m, n, cyc] = await Promise.all([
      // paged: one request stops at 1,000 rows
      fetchAll(() => supabase.from("entries").select("*").eq("couple_id", couple.id).order("happened_at", { ascending: false }).order("id")),
      fetchAll(() => supabase.from("goal_contributions").select("*").eq("couple_id", couple.id).order("created_at").order("id")),
      supabase.from("goals").select("*").eq("couple_id", couple.id),
      supabase.from("calendar_marks").select("*").eq("couple_id", couple.id),
      supabase.from("notes").select("*").eq("couple_id", couple.id).not("pinned_day", "is", null),
      fetchCycle(supabase, couple.id),
    ]);
    return { entries: e.map((x) => ({ ...x, k: dayKey(x.happened_at, tz) })), contribs: c.map((x) => ({ ...x, k: dayKey(x.created_at, tz) })),
      goals: must(g), marks: must(m), notes: must(n), ...cyc };
  }, [], "calendars");
  useEffect(() => { window.scrollTo({ top: 0 }); }, [v]);
  if (!d) return <><h2 className="pane-title">Our calendars 📅</h2><LoadError error={error} onRetry={refresh} what="the calendars" />{!error && <PageWait what="the calendars" />}</>;
  if (v === "fin") return <Financial d={d} today={today} back={() => router.push("/cal")} />;
  if (v === "cycle") return <CycleCal d={d} today={today} back={() => router.push("/cal")} />;
  return <Hub d={d} today={today} go={(x) => router.push("/cal/" + x)} />;
}

/* ---------- shared ---------- */

/** day bundles for every day that has something, keyed by day */
function useDays(d) {
  return useMemo(() => {
    const ent = {}, con = {};
    for (const e of d.entries) (ent[e.k] = ent[e.k] || []).push(e);
    for (const c of d.contribs) (con[c.k] = con[c.k] || []).push(c);
    const out = {};
    for (const k of new Set([...Object.keys(ent), ...Object.keys(con)])) out[k] = dayBundle(ent[k], con[k]);
    return out;
  }, [d]);
}
const EMPTY = dayBundle();

function usePicture(d, days, today) {
  const { couple, categories } = useDuo();
  const catEmoji = (id) => categories.find((c) => c.id === id)?.emoji;
  const marksFor = (k) => d.marks.filter((m) => recursHits(m.day, m.recurs, k));
  const isAnniv = (k) => !!couple.anniversary && monthiversary(couple.anniversary, k) > 0;
  const pic = (k) => dayPicture(days[k] || EMPTY, { anniv: isAnniv(k), marks: marksFor(k), future: k > today, catEmoji });
  return { pic, marksFor, isAnniv };
}

function useCycleModel(d) {
  const { tz } = useDuo();
  const own = useCycleOwner(d);
  const model = own?.rows.length ? buildModel(own.rows) : null;
  const lateOn = (k) => { const v = model ? seasonView(fromKey(k), model) : null; return v?.scene === "late" ? v : null; };
  const today = todayKey(tz), lateNow = lateOn(today);
  // while the period is late: the days since it was due are "late" days (`lateDay`), and every predicted day after
  // today hangs on it (`waiting`) — no predicted period, fertile window or ovulation however far ahead, as on the
  // cycle page (decisions 9 and 17)
  const paused = cyclePaused(fromKey(today), model); // long overdue: nothing guessed, past days included
  const infoOf = (k) => calendarDay(model ? cycleInfo(fromKey(k), model) : null, k, today, lateNow, paused);
  return { own, model, infoOf,
    // a period that was due and isn't logged yet — the cycle page says "late", so the calendars must too
    lateOn };
}
/** the little picture for a cycle day; a day of a late period shows ⏳ on today only */
const cyclePic = (inf, k, today) => (inf?.lateDay ? (k === today ? "⏳" : "") : inf?.waiting ? "" : phasePicture(inf));
/** "log it" is only for whoever's cycle it is: on the partner's phone, say who logs it */
const logWho = (own) => (own?.isMe ? "log it on the cycle page" : `${(own?.owner?.display_name || "she").trim().split(" ")[0]} logs it`);
const lateWords = (v) => (v.late ? `period running ${v.late} ${v.late === 1 ? "day" : "days"} late` : "period due today");

function useMonthGrid(today) {
  const [month, setMonthRaw] = useState(startOfMonth(fromKey(today)));
  const [sel, setSel] = useState(today);
  const lead = (getDay(month) + 6) % 7, days = getDaysInMonth(month);
  // navigating months moves the selection with you (same day-of-month, clamped) — a selection
  // from another month would show a wrong weekday and a false "quiet day"
  const setMonth = (m) => { setMonthRaw(m); setSel(keyOf(new Date(m.getFullYear(), m.getMonth(), Math.min(Number(sel.slice(8, 10)), getDaysInMonth(m))))); };
  return { month, setMonth, sel, setSel, lead, days, keyFor: (i) => keyOf(new Date(month.getFullYear(), month.getMonth(), i)) };
}

function MonthHead({ g }) {
  return (
    <div className="cw-mh">
      <button onClick={() => g.setMonth(addMonths(g.month, -1))} aria-label="Previous month">‹</button>
      <span>{format(g.month, "MMMM yyyy")}</span>
      <button onClick={() => g.setMonth(addMonths(g.month, 1))} aria-label="Next month">›</button>
    </div>
  );
}

function burst(el) {
  const r = el.getBoundingClientRect(); const em = ["💞", "💛", "💕", "✨", "💗", "💘", "🥰"];
  for (let i = 0; i < 7; i++) { const s = document.createElement("div"); s.className = "anniv-heart"; s.textContent = em[i];
    s.style.left = r.left + r.width / 2 - 10 + (Math.random() * 44 - 22) + "px"; s.style.top = r.top + r.height / 2 - 10 + "px";
    s.style.setProperty("--dx", Math.random() * 60 - 30 + "px"); s.style.setProperty("--rot", Math.random() * 40 - 20 + "deg"); s.style.animationDelay = i * 0.06 + "s"; s.style.fontSize = 15 + Math.random() * 9 + "px";
    document.body.appendChild(s); setTimeout(() => s.remove(), 1800); }
}

/* ---------- hub: two wall calendars ---------- */

function Hub({ d, today, go }) {
  const days = useDays(d);
  const { pic } = usePicture(d, days, today);
  const { own, model, infoOf, lateOn } = useCycleModel(d);
  const m = today.slice(0, 7);
  const sum = monthSummary(Object.fromEntries(Object.entries(days).filter(([k]) => k.startsWith(m))), today);
  const week = weekKeys(today);
  const info = infoOf(today), late = lateOn(today);
  const cycName = own?.nobody ? "Cycle" : own?.isMe ? "My cycle" : "Her cycle";
  return (
    <div className="cw">
      <h2 className="pane-title">Our calendars 📅</h2>
      <div className="cw-hub">
        <button className="cw-wall sun" id="hubFinCard" onClick={() => go("fin")}>
          <span className="cw-rings" aria-hidden><i /><i /></span>
          <div className="cw-band"><span className="bm">{format(fromKey(today), "MMMM")}</span><span className="by">{today.slice(0, 4)}</span><span className="cw-go">→</span></div>
          <div className="cw-page">
            <div className="cw-big">{fmt(sum.spent)}</div>
            <div className="cw-line">spent so far · {sum.moments} {sum.moments === 1 ? "moment" : "moments"} · {sum.jarDays} jar {sum.jarDays === 1 ? "day" : "days"}</div>
            <div className="cw-week">{week.map((k) => { const p = pic(k); return (
              <span key={k} className={"cw-wt" + (k > today ? " fut" : "") + (k === today ? " tdy" : "")}><b>{Number(k.slice(8))}</b>{p && <i>{p}</i>}</span>); })}</div>
          </div>
        </button>
        <button className="cw-wall dusk" id="hubCycCard" onClick={() => go("cycle")}>
          <span className="cw-rings" aria-hidden><i /><i /></span>
          <div className="cw-band"><span className="bm">{cycName}</span><span className="by">calendar</span><span className="cw-go">→</span></div>
          <div className="cw-page">
            {late ? <>
              <div className="cw-big">day {late.day} <span className="cw-big-e">⏳</span></div>
              <div className="cw-line">{lateWords(late)}{late.late > 0 ? ` · it was due ${format(model.nextStart, "d MMM")}` : ""}</div>
            </> : info ? <>
              <div className="cw-big">day {info.day} <span className="cw-big-e">{phasePicture(info)}</span></div>
              <div className="cw-line">{info.predicted ? "predicted · " : ""}{PHASES[info.phase].name.toLowerCase()} · period around {format(model.nextStart > fromKey(today) ? model.nextStart : model.next2, "d MMM")}</div>
            </> : <>
              <div className="cw-big cw-big-sm">{own?.nobody ? "nothing logged yet" : "no recent period logged"}</div>
              <div className="cw-line">{own?.nobody ? "the cycle page is where it starts 🌸" : own?.isMe ? "log the latest period on the cycle page 🌸" : `${(own?.owner?.display_name || "she").trim().split(" ")[0]} hasn't logged a recent period 🌸`}</div>
            </>}
            <div className="cw-week">{week.map((k) => { const p = cyclePic(infoOf(k), k, today); return (
              <span key={k} className={"cw-wt" + (k > today ? " fut" : "") + (k === today ? " tdy" : "")}><b>{Number(k.slice(8))}</b>{p && <i>{p}</i>}</span>); })}</div>
          </div>
        </button>
      </div>
    </div>
  );
}

/* ---------- Our month ---------- */

function Financial({ d, today, back }) {
  const { supabase, couple, me, partner, who, letterOf, nameOf, categories, toast } = useDuo();
  const days = useDays(d);
  const { pic, marksFor, isAnniv } = usePicture(d, days, today);
  const g = useMonthGrid(today);
  const mk = format(g.month, "yyyy-MM");
  const sum = monthSummary(Object.fromEntries(Object.entries(days).filter(([k]) => k.startsWith(mk))), today);
  const sel = g.sel, b = days[sel] || EMPTY, selMarks = marksFor(sel), selNotes = d.notes.filter((n) => n.pinned_day === sel);
  const nth = monthiversary(couple.anniversary, sel);
  const [adding, setAdding] = useState(false);
  const [mLabel, setMLabel] = useState(""); const [mKind, setMKind] = useState("other"); const [mRec, setMRec] = useState("none");
  const [armedMark, setArmedMark] = useState(null);
  useEffect(() => { if (!armedMark) return; const t = setTimeout(() => setArmedMark(null), 3500); return () => clearTimeout(t); }, [armedMark]);
  async function addMark() {
    if (!mLabel.trim()) return;
    const { error } = await supabase.from("calendar_marks").insert({ couple_id: couple.id, day: sel, label: mLabel.trim(), emoji: MARK_KINDS.find((k) => k[0] === mKind)[1], kind: mKind, recurs: mRec, created_by: me.id });
    if (error) return toast("couldn't mark that — " + error.message);
    setMLabel(""); setAdding(false);
  }
  // a recurring mark (a bill, a birthday) disappears from every month at once — ask twice
  async function removeMark(m) {
    if (armedMark !== m.id) { setArmedMark(m.id); return; }
    setArmedMark(null);
    const { error } = await supabase.from("calendar_marks").delete().eq("id", m.id);
    if (error) toast("couldn't remove that — " + error.message);
  }
  const catOf = (id) => categories.find((c) => c.id === id) || { emoji: "🌀", name: "Other" };
  const soft = (uid) => (who(uid) === "you" ? "var(--you-soft)" : "var(--him-soft)");
  const whoName = (uid) => (who(uid) === "you" ? "you" : nameOf(uid));
  const Face = ({ uid }) => <i className={"cw-face " + (who(uid) === "you" ? "you" : "him")}>{letterOf(uid)}</i>;
  const mine = b.by[me.id] || 0, theirs = partner ? b.by[partner.id] || 0 : 0;
  const empty = !b.expenses.length && !b.moments.length && !b.checkins.length && !b.jars.length && !selMarks.length && !selNotes.length && !nth;
  const pSel = pic(sel);
  return (
    <div className="cw">
      <button className="gh-back" onClick={back}>← back to calendars</button>
      <h2 className="pane-title">Our month</h2>
      <div className="cw-layout">
        <div>
          <MonthHead g={g} />
          <div className="cw-total"><b>{fmt(sum.spent)}</b> spent{mk === today.slice(0, 7) ? " so far" : ""}</div>
          <div className="cw-grid">
            {DOW.map((x, i) => <span key={"w" + i} className="cw-dw">{x}</span>)}
            {Array.from({ length: g.lead }).map((_, i) => <span key={"b" + i} />)}
            {Array.from({ length: g.days }).map((_, i) => {
              const k = g.keyFor(i + 1), p = pic(k);
              return (
                <button key={k} className={"cw-day" + (k > today ? " fut" : "") + (k === today ? " tdy" : "") + (k === sel ? " sel" : "") + (p ? "" : " plain")}
                  aria-label={format(fromKey(k), "EEEE d MMMM")} aria-pressed={k === sel} onClick={(e) => { if (isAnniv(k)) burst(e.currentTarget); g.setSel(k); }}>
                  <b>{i + 1}</b>{p && <i>{p}</i>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="cw-card day-panel" key={sel}>
          <div className={"cw-head" + (nth ? " pink" : "")}>
            <div><div className="k">{sel === today ? "today" : format(fromKey(sel), "EEEE")}</div><div className="v">{format(fromKey(sel), "d MMMM")}</div></div>
            {pSel && <span className="cw-head-pic" aria-hidden>{pSel}</span>}
            <div className="r"><div className="k">spent</div><div className="v">{b.spent ? fmt(b.spent) : "—"}</div></div>
          </div>
          <div className="cw-body">
            {b.spent > 0 && partner && <>
              <div className="cw-split"><i style={{ flex: mine || 0.001, background: "var(--you)" }} /><i style={{ flex: theirs || 0.001, background: "var(--him)" }} /></div>
              <div className="cw-split-l"><span style={{ color: "var(--you-text)" }}>you {fmt(mine)}</span><span style={{ color: "var(--him-text)" }}>{nameOf(partner.id)} {fmt(theirs)}</span></div>
            </>}
            {nth > 0 && <div className="cw-row anniv"><span className="e" style={{ background: "var(--rose-soft)" }}>💞</span><span className="t">the {ordinal(Number(sel.slice(8)))} — {monthsName(nth)} · {ANNIV_LINES(ordinal(Number(sel.slice(8))))[g.month.getMonth() % 3]}</span></div>}
            {empty && <div className="cw-none">{sel > today ? copy.futureDay : copy.quietDay} {sel > today ? "🌱" : "🌿"}</div>}
            {b.expenses.map((x) => { const c = catOf(x.category_id); return (
              <div className="cw-row" key={x.id}><span className="e" style={{ background: soft(x.user_id) }}>{c.emoji}<Face uid={x.user_id} /></span>
                <span className="t">{x.note || c.name}<small>{whoName(x.user_id)}</small></span><span className="a">{fmt(x.amount)}</span></div>); })}
            {b.moments.map((x) => (
              <div className="cw-row" key={x.id}><span className="e" style={{ background: soft(x.user_id) }}>{x.moment_emoji || "✨"}<Face uid={x.user_id} /></span>
                <span className="t">{x.note || x.moment_tag}<small>{whoName(x.user_id)} · moment</small></span></div>))}
            {b.checkins.length > 0 && (
              <div className="cw-row"><span className="e" style={{ background: "var(--chip)" }}>📸</span>
                <span className="t">{b.checkins.length > 1 ? "you both checked in" : `${whoName(b.checkins[0])} checked in`}</span></div>)}
            {b.jars.map((j) => { const goal = d.goals.find((x) => x.id === j.goal_id); return (
              <div className="cw-row" key={j.user_id + j.goal_id}><span className="e" style={{ background: soft(j.user_id) }}>🫙<Face uid={j.user_id} /></span>
                <span className="t">into {goal?.name || "a jar"} {goal?.emoji}<small>{whoName(j.user_id)}{j.notes.length ? " · " + j.notes.join(", ") : ""}</small></span><span className="a cw-jar-a">＋{fmt(j.amount)}</span></div>); })}
            {selMarks.map((m) => (
              <div className="cw-row" key={m.id}><span className="e" style={{ background: "var(--chip)" }}>{m.emoji}</span>
                <span className="t">{m.label}{m.recurs !== "none" && <small>every {m.recurs === "monthly" ? "month" : "year"}</small>}</span>
                <button className={"cw-x" + (armedMark === m.id ? " armed" : "")} aria-label={armedMark === m.id ? "Tap again to remove" : "Remove"} onClick={() => removeMark(m)}>{armedMark === m.id ? (m.recurs !== "none" ? "every time?" : "sure?") : "✕"}</button></div>))}
            {selNotes.map((n) => (
              <div className="cw-row" key={n.id}><span className="e" style={{ background: "var(--butter)" }}>📌</span>
                <span className="t">{n.kind === "list" ? n.title : n.body}<small>{whoName(n.user_id)}</small></span></div>))}
            {adding ? (
              <div className="mark-add">
                <input className="note-input" placeholder="what's happening this day?" aria-label="what is happening this day" maxLength={40} value={mLabel} onChange={(e) => setMLabel(e.target.value)} onKeyDown={(e) => e.key === "Enter" && addMark()} autoFocus />
                <select aria-label="what kind of day" value={mKind} onChange={(e) => setMKind(e.target.value)}>{MARK_KINDS.map(([k, e]) => <option key={k} value={k}>{e} {k}</option>)}</select>
                <select aria-label="how often" value={mRec} onChange={(e) => setMRec(e.target.value)}><option value="none">once</option><option value="monthly">monthly</option><option value="yearly">yearly</option></select>
                <button onClick={addMark}>add</button>
              </div>
            ) : <button className="cw-add" onClick={() => setAdding(true)}>＋ mark this day</button>}
          </div>
        </div>
      </div>
    </div>
  );
}

/* ---------- cycle calendar ---------- */

function CycleCal({ d, today, back }) {
  const { own, model, infoOf, lateOn } = useCycleModel(d);
  const g = useMonthGrid(today);
  const sel = g.sel, info = infoOf(sel), now = infoOf(today), late = lateOn(today);
  const log = own?.logs.find((l) => l.day === sel);
  const title = own?.nobody ? "Cycle calendar" : own?.isMe ? "My cycle calendar" : "Her cycle calendar";
  const next = model ? (model.nextStart > fromKey(today) ? model.nextStart : model.next2) : null;
  // a trip close to the next period — a mark of kind "trip" or a goal with a date
  const trips = [...d.marks.filter((m) => m.kind === "trip").map((m) => ({ day: m.day, label: m.label, emoji: m.emoji })),
    ...d.goals.filter((x) => x.target_date).map((x) => ({ day: x.target_date, label: x.name, emoji: x.emoji }))];
  // not while the period is late: `next` would be the period after next, a guess from the late one (decision 17)
  const trip = now && !late ? tripNearPeriod(next, trips, today) : null;
  // the day picked is one of the late period's days: it says how late it is NOW (today's count), and on an earlier day
  // when it was due — not "due today" on a past day
  const lateSel = info?.lateDay ? late : null;
  const waitSel = !!info?.waiting;
  const care = !info || lateSel || waitSel ? null : trip
    ? (own.isMe ? `your period may come around ${format(next, "d MMM")} and ${trip.label} ${trip.emoji || ""} is ${format(fromKey(trip.day), "d MMM")} — pack the comfy stuff 🫖`
      : `her period may come around ${format(next, "d MMM")} and ${trip.label} ${trip.emoji || ""} is ${format(fromKey(trip.day), "d MMM")} — a heat pack in your bag 🫖`)
    : own.isMe ? PHASES[info.phase].tips[0] : PHASES[info.phase].partner;
  const syms = (log?.symptoms || []).filter((s, _, a) => !(a.length > 1 && /all good/.test(s)));
  return (
    <div className="cw">
      <button className="gh-back" onClick={back}>← back to calendars</button>
      <h2 className="pane-title">{title}</h2>
      {late ? <p className="pane-sub">day {late.day} · {lateWords(late)} ⏳</p>
        : now && <p className="pane-sub">day {now.day} · {PHASES[now.phase].name.toLowerCase()} {phasePicture(now)}{next ? ` · period around ${format(next, "d MMM")}` : ""}</p>}
      <div className="cw-layout">
        <div>
          <MonthHead g={g} />
          <div className="cw-total">🌸 period · 🌼 fertile · 🍂 before the next</div>
          <div className="cw-grid">
            {DOW.map((x, i) => <span key={"w" + i} className="cw-dw">{x}</span>)}
            {Array.from({ length: g.lead }).map((_, i) => <span key={"b" + i} />)}
            {Array.from({ length: g.days }).map((_, i) => {
              const k = g.keyFor(i + 1), inf = infoOf(k), p = cyclePic(inf, k, today);
              const period = inf?.phase === "period" && !inf.lateDay && !inf.waiting;
              return (
                <button key={k} className={"cw-day" + (period ? (inf.predicted ? " cpred" : " cp") : "") + (k > today ? " fut" : "") + (k === today ? " tdy" : "") + (k === sel ? " sel" : "") + (p ? "" : " plain")}
                  aria-label={format(fromKey(k), "EEEE d MMMM") + (inf?.lateDay ? ", period late" : inf?.waiting ? ", waiting on the late period" : inf?.phase === "period" ? (inf.predicted ? ", predicted period" : ", period") : inf?.ovu ? ", ovulation" : inf?.fertile ? ", fertile window" : "")} aria-pressed={k === sel} onClick={() => g.setSel(k)}>
                  <b>{i + 1}</b>{p && <i>{p}</i>}
                </button>
              );
            })}
          </div>
        </div>

        <div className="cw-card day-panel" key={sel}>
          <div className="cw-head dusk">
            <div><div className="k">{sel === today ? "today" : format(fromKey(sel), info ? "EEE d MMM" : "EEEE")}</div><div className="v">{lateSel ? `day ${lateOn(sel)?.day ?? lateSel.day}` : info && !waitSel ? `day ${info.day}` : format(fromKey(sel), "d MMMM")}</div></div>
            {info && !waitSel && <span className="cw-head-pic" aria-hidden>{lateSel ? "⏳" : phasePicture(info)}</span>}
            {info && !waitSel && <div className="r"><div className="k">{lateSel ? "period" : info.predicted ? "predicted" : "phase"}</div><div className="v sm">{lateSel ? (lateSel.late ? "late" : "due") : PHASES[info.phase].name.toLowerCase()}</div></div>}
          </div>
          <div className="cw-body">
            {lateSel ? <>
              <div className="cw-none">{sel === today ? <>{lateWords(lateSel)}{lateSel.late > 0 ? ` · it was due ${format(model.nextStart, "d MMM")}` : ""}</> : <>{lateWords(lateSel)} today · it was due {format(model.nextStart, "d MMM")}</>}</div>
              {log ? <div className="cw-chips">{log.flow && <span>🩸 {log.flow} flow</span>}{syms.map((s) => <span key={s}>{s}</span>)}{!log.flow && !syms.length && <span>logged — feeling fine</span>}</div> : null}
              <div className="cw-care">🌸 when it starts, {logWho(own)} — the dates ahead follow from it</div>
            </> : waitSel ? <>
              <div className="cw-none">waiting on the late period ⏳</div>
              <div className="cw-care">🗓 the dates ahead follow once it starts and {own.isMe ? "you log it" : `${(own.owner?.display_name || "she").trim().split(" ")[0]} logs it`}</div>
            </> : info ? <>
              {(info.ovu || info.fertile) && <div className="cw-none">{info.ovu ? "ovulation day ✦" : "fertile window ✨"}</div>}
              {log ? <div className="cw-chips">{log.flow && <span>🩸 {log.flow} flow</span>}{syms.map((s) => <span key={s}>{s}</span>)}{!log.flow && !syms.length && <span>logged — feeling fine</span>}</div>
                : sel <= today && <div className="cw-none">{info.phase === "period" && !info.predicted ? "a period day — nothing extra logged 🌷" : "nothing logged this day"}</div>}
              {log?.note && <div className="cw-care">🌸 {log.note}</div>}
              {info.predicted && info.phase === "period" && <div className="cw-care">🗓 pencilled in from the last few cycles — bodies improvise, dates shift</div>}
              {care && <div className="cw-care">{care}</div>}
            </> : <div className="cw-none">{model ? (own?.isMe ? "outside the logged cycles — log the latest period on the cycle page 🌸" : "outside the logged cycles 🌸") : "nothing logged yet — the cycle page is where it starts 🌸"}</div>}
          </div>
        </div>
      </div>
    </div>
  );
}
