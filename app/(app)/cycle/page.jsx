"use client";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { format, subDays } from "date-fns";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Sheet from "@/components/Sheet";
import DateField from "@/components/DateField";
import CycleWindow from "@/components/CycleWindow";
import { buildModel, cycleInfo, comingOvulation, winterAfter, seasonView, PHASES, SEASONS, CYC_FACTS, SYMPTOMS, diffDays, addDays } from "@/lib/cycle";
import { fromKey, keyOf, todayKey, hashDay } from "@/lib/format";
import { fetchCycle, useCycleOwner } from "@/lib/queries/cycle";
import { copy } from "@/lib/copy";
import "./cycle.css";

const CFMT = (d) => format(d, "MMM d");
const ACC = { period: "var(--rose)", follicular: "var(--sage)", ovulation: "var(--butter-deep)", luteal: "var(--lilac)" };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const inDays = (n) => (n <= 0 ? "today" : n === 1 ? "tomorrow" : `in ${n} days`);

/** "Our window, four seasons": the window shows her phase as a season; the season is the headline and the
 *  real phase name sits right under it. His side gets a fridge note of care ideas he can tick (cycle_care);
 *  her side shows what he did. Maths, logging, sharing and the sheets are unchanged. */
export default function CyclePage() {
  const { supabase, couple, me, partner, tz, reload, toast } = useDuo();
  const router = useRouter();
  const today = todayKey(tz);
  const T = fromKey(today);
  const careSince = keyOf(subDays(T, 2));
  const [d, refresh, error] = useLive(["cycles", "cycle_logs", "profiles", "cycle_care"], () => (couple ? fetchCycle(supabase, couple.id, { careSince }) : null), [careSince], "cycle");
  const own = useCycleOwner(d);
  const [logOpen, setLogOpen] = useState(false);
  const [firstArmed, setFirstArmed] = useState(false);
  const [histOpen, setHistOpen] = useState(false);
  const [busyCare, setBusyCare] = useState(null);
  const m = useMemo(() => (own?.rows.length ? buildModel(own.rows) : null), [own]);
  const info = m ? cycleInfo(T, m) : null;
  const v = m ? seasonView(T, m) : null;

  if (!d || !own) return <><h2 className="pane-title">Cycle 🌸</h2><LoadError error={error} onRetry={refresh} what="the cycle" />{!error && <PageWait what="the cycle" />}</>;
  const owner = own.owner, first = (owner?.display_name || "her").split(" ")[0];
  const who = own.isMe ? "your" : `${first}'s`;
  const herWord = own.isMe ? "your" : "her";
  const title = own.nobody ? "Cycle 🌸" : own.isMe ? "My cycle 🌸" : "Her cycle 🌸";
  const todayLog = own.logs.find((l) => l.day === today);
  const phase = v?.phase;
  const meta = phase ? PHASES[phase] : null;
  const sea = phase ? SEASONS[phase] : null;
  const partnerName = partner?.display_name?.split(" ")[0] || "them";

  async function toggleShare() {
    const { error } = await supabase.from("profiles").update({ cycle_shared: !me.cycle_shared }).eq("id", me.id);
    if (error) toast(error.message); else reload();
  }
  // the very first log on this account is a commitment: this page becomes YOUR cycle — say so, ask twice
  function firstLog() {
    if (partner && !firstArmed) { setFirstArmed(true); return; }
    setFirstArmed(false); setLogOpen(true);
  }
  const myCareToday = (did) => d.care.find((c) => c.from_user === me.id && c.day === today && c.care === did);
  async function toggleCare(c) {
    if (busyCare) return; setBusyCare(c.did);
    const row = myCareToday(c.did);
    const { error } = row ? await supabase.from("cycle_care").delete().eq("id", row.id)
      : await supabase.from("cycle_care").insert({ couple_id: couple.id, from_user: me.id, day: today, emoji: c.e, care: c.did });
    if (error) toast("couldn't save that — " + error.message); else refresh();
    setBusyCare(null);
  }

  /* ── no logs yet: a quiet window and the first-log flow (unchanged) ── */
  if (!own.rows.length) {
    return (
      <>
        <h2 className="pane-title">{title}</h2>
        <p className="pane-sub">{own.nobody ? "A gentle tracker for whoever this rhythm belongs to — seasons, logs and what's coming." : "Your seasons, gently tracked."}</p>
        <LoadError error={error} onRetry={refresh} what="the latest" />
        <div className="hcw"><div className="hcw-col">
          <div className="hcw-card hcw-hero"><CycleWindow scene="quiet" />
            <div className="hcw-today hcw-first">
              <div className="hcw-big">a fresh start 🌱</div>
              <p>{partner ? "Nothing logged yet. Whoever this rhythm belongs to logs the first period on THEIR phone — predictions start from the second cycle." : "Nothing logged yet — log the first period and Duo starts learning the rhythm."}</p>
              {firstArmed && <p className="kind-msg">{copy.cycleFirstLog(me.display_name)}</p>}
              <button className="hcw-log" onClick={firstLog}>{firstArmed ? "Yes — it's my cycle, log it 🌸" : "Log my period 🌸"}</button>
              {firstArmed && <button className="ghost-btn" onClick={() => setFirstArmed(false)}>never mind</button>}
              {partner && <p style={{ fontSize: 12 }}>sharing is off by default — the switch appears once you've logged something.</p>}
            </div>
          </div>
        </div></div>
        <p className="cyc-foot">🌱 estimates based on logged cycles — not medical advice, and not contraception.</p>
        <CycleLogSheet open={logOpen} onClose={() => setLogOpen(false)} today={today} rows={own.rows} todayLog={todayLog} avgPeriod={5} />
      </>
    );
  }

  /* ── the window and today ── */
  let over, big, next;
  if (!v) {
    over = "no recent period logged"; big = "paused for now 🌙"; next = own.isMe ? "log the next period and the seasons start again 🌱" : `when ${first} logs the next period, the seasons start again 🌱`;
  } else if (v.scene === "late") {
    over = `day ${v.day} of ~${v.L}`;
    big = `${cap(who)} winter is ${v.late ? "late" : "due"} ⏳`;
    next = v.late ? `period running ${v.late} ${v.late === 1 ? "day" : "days"} late — bodies improvise 🌱` : "period due today 🌹";
  } else {
    over = `day ${v.day} of ~${v.L} · ${meta.name.toLowerCase()} phase`;
    big = `${cap(who)} ${sea.season} ${sea.e}`;
    const n = v.next, ns = SEASONS[n.phase];
    const what = n.phase === "luteal" ? <><b>{ns.season}</b> (luteal) starts tomorrow {ns.e}</> : <><b>{ns.season}</b> ({n.phase}) {inDays(n.in)} {ns.e}</>;
    next = phase === "period" && info && !info.predicted ? <>flow day {v.day} 🌹 · {what}</> : what;
  }
  const hero = (
    <div className="hcw-card hcw-hero">
      <CycleWindow scene={v ? v.scene : "quiet"} />
      <div className="hcw-today">
        <div className="hcw-over">{over}</div>
        <div className="hcw-big">{big}</div>
        <div className="hcw-next">{next}</div>
        {v && <Ribbon v={v} />}
      </div>
    </div>
  );

  /* ── her card (owner): log, what he did, sharing ── */
  const fromHim = partner ? d.care.filter((c) => c.from_user === partner.id).slice(0, 2) : [];
  const logCard = own.isMe && (
    <div className="hcw-card">
      <button className="hcw-log" onClick={() => setLogOpen(true)}>Log today 🌸</button>
      <div className="hcw-logged">
        {todayLog ? <>logged today 💛<div className="hcw-chips">
          {todayLog.flow && <span>🌹 {todayLog.flow} flow</span>}
          {todayLog.symptoms.map((s) => <span key={s}>{s}</span>)}
          {todayLog.note && <span>📝 {todayLog.note}</span>}</div></> : "nothing logged today yet"}
      </div>
      {fromHim.map((c) => (
        <div className="hcw-fromhim" key={c.id}><span className="e">{c.emoji}</span>
          <span><b>{partnerName}</b> {c.care}<small>{whenText(c, today)}</small></span></div>
      ))}
      {partner && (
        <button className="hcw-share" aria-pressed={!!me.cycle_shared} onClick={toggleShare}>
          <span className="t">{me.cycle_shared ? `sharing with ${partnerName}` : "just for me"}
            <small>{me.cycle_shared ? `${partnerName} sees your phases, dates, flow, symptoms and notes` : `turn on to let ${partnerName} see your phases, dates, flow, symptoms and notes`}</small></span>
          <span className="hcw-toggle" />
        </button>
      )}
    </div>
  );

  /* ── his fridge note (partner, while she shares) ── */
  const lastTick = meta && meta.care.map((c) => myCareToday(c.did) && c).filter(Boolean)[0];
  const fridge = !own.isMe && meta && (
    <div className="hcw-fridge">
      <h3>for {first}, {v.scene === "late" ? "this week" : `this ${sea.season}`} 🫶</h3>
      <div className="hint">{d.careReady ? "tick one when you've done it — she'll see it" : "little ways to look after her"}</div>
      {meta.care.map((c) => {
        const on = !!myCareToday(c.did);
        const inner = <><span className={"bx" + (c.did && d.careReady ? "" : " none")}>{c.did && d.careReady ? (on ? "✓" : "") : c.e}</span>
          <span><span className="t">{c.did && d.careReady ? `${c.e} ` : ""}{c.t}</span><span className="d" style={{ display: "block" }}>{c.d}</span></span></>;
        return c.did && d.careReady
          ? <button key={c.t} className="hcw-job" aria-pressed={on} disabled={busyCare === c.did} onClick={() => toggleCare(c)}>{inner}</button>
          : <div key={c.t} className="hcw-job">{inner}</div>;
      })}
      {lastTick && <div className="hcw-sent">💛 she sees: "{me.display_name?.split(" ")[0]} {lastTick.did}"</div>}
    </div>
  );

  /* ── this season ── */
  const seasonCard = meta ? (
    <div className="hcw-card hcw-season" style={{ "--acc": ACC[phase] }}>
      <div className="hcw-sec">{v.scene === "late" ? "still" : "right now"}</div>
      <div className="ttl">{cap(herWord)} {sea.season} {sea.e}<small>the {meta.name.toLowerCase()} phase</small></div>
      <div className="body">{meta.body}</div>
      <div className="feel">💭 {meta.feel}</div>
      <div className="tips">{meta.tips.map((t) => <div key={t}>{t}</div>)}</div>
    </div>
  ) : null;

  /* ── coming up ── */
  const daysToNext = diffDays(T, m.nextStart);
  const nOvu = v ? comingOvulation(T, m) : null; // none while the period is late: the window waits for it
  const after = v ? winterAfter(T, m) : null; // likewise "the winter after" (decision 17)
  const fStart = nOvu && addDays(nOvu, -5), fEnd = nOvu && addDays(nOvu, 1);
  const range = nOvu && (fStart.getMonth() === fEnd.getMonth() ? `${CFMT(fStart)} – ${format(fEnd, "d")}` : `${CFMT(fStart)} – ${CFMT(fEnd)}`);
  const Row = ({ ic, k, sub, val, vs }) => <div className="r"><span className="ic">{ic}</span><span className="k">{k}<small>{sub}</small></span><span className="v">{val}<small>{vs}</small></span></div>;
  const coming = (
    <div className="hcw-card">
      <div className="hcw-sec">coming up</div>
      {v ? <div className="hcw-cu">
        <Row ic="❄️" k="next winter" sub="period" val={daysToNext >= 0 ? CFMT(m.nextStart) : "any day"} vs={daysToNext >= 0 ? inDays(daysToNext) : `pencilled ${CFMT(m.nextStart)}`} />
        {nOvu && <Row ic="🌼" k="fertile window" sub="the likeliest days" val={range} vs={diffDays(T, fStart) <= 0 ? "open now" : inDays(diffDays(T, fStart))} />}
        {nOvu && <Row ic="☀️" k="midsummer" sub="ovulation" val={`~ ${CFMT(nOvu)}`} vs={inDays(diffDays(T, nOvu))} />}
        {after && <Row ic="🗓" k="the winter after" sub="period" val={CFMT(after)} vs={inDays(diffDays(T, after))} />}
      </div> : <p className="hcw-paused">the last logged cycle is a while back — predictions are paused until the next period is logged 🌱</p>}
      <button className="hcw-cal" onClick={() => router.push("/cal/cycle")}>🗓 see it all on {who} cycle calendar <span>→</span></button>
    </div>
  );

  /* ── lately ── */
  const past = m.starts.slice(1).map((s, i) => ({ start: m.starts[i], len: diffDays(m.starts[i], s), p: m.periodLens[i] })).slice(-5);
  const live = info && !info.predicted && v && v.scene !== "late" ? { start: m.starts[m.starts.length - 1], len: info.day, p: info.pLen } : v?.scene === "late" ? { start: m.starts[m.starts.length - 1], len: v.day, p: m.periodLens[m.periodLens.length - 1] } : null;
  const lately = (
    <div className="hcw-card">
      <div className="hcw-sec">{own.isMe ? "my" : "her"} cycles, lately</div>
      <div className="hcw-stats"><div><b>{m.avgLen}</b><span>days a cycle</span></div><div><b>{m.avgPeriod}</b><span>days a period</span></div><div><b>{m.count}</b><span>{m.count === 1 ? "cycle logged" : "cycles logged"}</span></div></div>
      {past.map((c, i) => <div className="hcw-hrow" key={i}><span>{CFMT(c.start)}</span><SeasonBar len={c.len} p={c.p} i={i} /><span className="v">{c.len} days</span></div>)}
      {live && <div className="hcw-hrow"><span>{CFMT(live.start)}</span><SeasonBar len={live.len} p={live.p} i={past.length} /><span className="v">day {live.len} 🌱</span></div>}
      {own.isMe && <button className="hcw-fix" onClick={() => setHistOpen(true)}>✏️ fix or remove a logged period</button>}
    </div>
  );
  const tea = <div className="hcw-tea"><div className="hcw-sec">🍵 a little tea-time fact</div><div className="t">{CYC_FACTS[hashDay(today) % CYC_FACTS.length]}</div></div>;

  return (
    <>
      <h2 className="pane-title">{title}</h2>
      <p className="pane-sub">{cap(who)} seasons, gently tracked.</p>
      <LoadError error={error} onRetry={refresh} what="the latest" />
      <div className="hcw">
        <div className="hcw-col">{hero}{logCard}{fridge}</div>
        <div className="hcw-col">{seasonCard}{coming}{lately}{tea}</div>
      </div>
      <p className="cyc-foot">🌱 estimates based on logged cycles — not medical advice, and not contraception.</p>
      <CycleLogSheet open={logOpen} onClose={() => setLogOpen(false)} today={today} rows={own.rows} todayLog={todayLog} avgPeriod={m?.avgPeriod || 5} />
      <CycleHistorySheet open={histOpen} onClose={() => setHistOpen(false)} rows={own.rows} logs={own.logs} today={today} />
    </>
  );
}

function whenText(c, today) {
  const t = format(new Date(c.created_at), "h:mm a").toLowerCase();
  const ago = diffDays(fromKey(c.day), fromKey(today));
  return `${ago === 0 ? "today" : ago === 1 ? "yesterday" : format(fromKey(c.day), "EEEE")}, ${t}`;
}

/** The month as a ribbon: winter · spring · summer · autumn, days still to come softer, a "today" pin. */
function Ribbon({ v }) {
  const L = v.parts.reduce((s, [, n]) => s + n, 0);
  const pct = v.pos * 100;
  let acc = 0;
  // keep the "today" tag inside the card at either end
  const edge = pct < 12 ? { "--tx": "-14px", "--ax": "14px" } : pct > 88 ? { "--tx": "calc(-100% + 14px)", "--ax": "calc(100% - 14px)" } : {};
  return (
    <div className="hcw-rib" aria-label={`day ${v.day} of about ${v.L}`}>
      <div className="hcw-bar">
        {v.parts.map(([p, n]) => <span key={p} className="hcw-seg" style={{ flex: n, background: ACC[p] }} />)}
        {pct < 100 && <div className="hcw-veil" style={{ left: `${pct}%` }} />}
        <div className="hcw-pin" style={{ left: `${pct}%`, "--acc": ACC[v.phase] }}><span className="hcw-tag" style={edge}>{v.scene === "late" ? (v.late ? "late" : "due") : "today"}</span><span className="hcw-dot">♥</span></div>
      </div>
      <div className="hcw-lbls">
        {v.parts.map(([p, n], i) => {
          const mid = ((acc + n / 2) / L) * 100; acc += n;
          const cls = (i === 0 ? "first" : i === v.parts.length - 1 ? "last" : "") + (p === v.phase && v.scene !== "late" ? " on" : "");
          return <span key={p} className={cls} style={i === 0 || i === v.parts.length - 1 ? undefined : { left: `${mid}%` }}>{SEASONS[p].season}<small>{p === "ovulation" ? "ovul." : p}</small></span>;
        })}
      </div>
    </div>
  );
}
/** a past cycle as a bar in its seasons (scaled to 34 days) */
function SeasonBar({ len, p, i }) {
  const w = (n) => `${(Math.max(0, n) / 34) * 100}%`;
  const ovu = len - 13, per = Math.min(len, p || 5);
  const segs = [["period", per], ["follicular", Math.min(len, ovu - 1) - per], ["ovulation", len >= ovu && ovu > per ? 1 : 0], ["luteal", len - Math.max(ovu, per)]];
  return <div className="hcw-hbar" style={{ "--i": i }}>{segs.filter(([, n]) => n > 0).map(([k, n]) => <i key={k} style={{ width: w(Math.min(n, 34)), background: ACC[k] }} />)}</div>;
}

export function CycleLogSheet({ open, onClose, today, rows, todayLog, avgPeriod }) {
  const { supabase, couple, me, toast } = useDuo();
  const [started, setStarted] = useState(false); const [ended, setEnded] = useState(false); const [startDay, setStartDay] = useState(today);
  const [flow, setFlow] = useState(null); const [syms, setSyms] = useState([]); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const T = fromKey(today);
  const openCycle = rows.filter((r) => !r.period_end).sort((a, b) => b.period_start.localeCompare(a.period_start))[0];
  useEffect(() => { if (open) { setStarted(false); setEnded(false); setStartDay(today); setFlow(todayLog?.flow || null); setSyms(todayLog?.symptoms || []); setNote(todayLog?.note || ""); } }, [open]);
  const minStart = keyOf(subDays(T, 120)); // seed up to four months of history, not just four days
  const startOk = /^\d{4}-\d{2}-\d{2}$/.test(startDay) && startDay <= today && startDay >= minStart;
  const valid = (started && startOk) || ended || flow || syms.length || note.trim();
  async function save() {
    if (!valid || busy) return; setBusy(true);
    try {
      if (started) {
        // an earlier open cycle is closed at its typical length, unless the new start is inside it (then it ends the day before)
        if (openCycle && openCycle.period_start < startDay) {
          const guess = keyOf(addDays(fromKey(openCycle.period_start), avgPeriod - 1));
          const dayBefore = keyOf(subDays(fromKey(startDay), 1));
          await supabase.from("cycles").update({ period_end: guess < dayBefore ? guess : dayBefore }).eq("id", openCycle.id);
        }
        const { error } = await supabase.from("cycles").upsert({ couple_id: couple.id, user_id: me.id, period_start: startDay }, { onConflict: "user_id,period_start" });
        if (error) throw error;
      } else if (ended && openCycle) {
        const { error } = await supabase.from("cycles").update({ period_end: today }).eq("id", openCycle.id);
        if (error) throw error;
      }
      if (flow || syms.length || note.trim() || todayLog) {
        const { error } = await supabase.from("cycle_logs").upsert({ couple_id: couple.id, user_id: me.id, day: today, flow, symptoms: syms, note: note.trim() }, { onConflict: "user_id,day" });
        if (error) throw error;
      }
      onClose();
    } catch (e) { toast("couldn't log — " + e.message); }
    setBusy(false);
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="c-title">{me?.display_name}, today 🌸</h3>
      <div className="chip-row">
        {openCycle && <button className={"cyc-period-btn" + (ended ? " sel" : "")} onClick={() => { setEnded(!ended); setStarted(false); }}>{ended ? "🌷 period ended today ✓" : "🌷 my period ended"}</button>}
        <button className={"cyc-period-btn" + (started ? " sel" : "")} onClick={() => { setStarted(!started); setEnded(false); }}>{started ? "🌹 period started ✓" : openCycle ? "🌹 a new period started" : "🌹 my period started"}</button>
      </div>
      {started && <>
        <div className="sheet-label">when did it start?</div>
        <div className="chip-row">{[0, 1, 2, 3].map((o) => { const k = keyOf(subDays(T, o)); return <button key={o} className={"chip" + (startDay === k ? " sel-rose" : "")} onClick={() => setStartDay(k)}>{o === 0 ? "today" : o === 1 ? "yesterday" : CFMT(subDays(T, o))}</button>; })}</div>
        <div className="row2"><span className="sheet-label" style={{ alignSelf: "center", margin: 0, flex: "0 0 auto" }}>or an earlier day</span><DateField min={minStart} max={today} value={startDay} ariaLabel="when did it start?" onChange={(k) => k && setStartDay(k)} /></div>
        {!startOk && <div className="kind-msg">pick a day in the last four months 💛</div>}
      </>}
      <div className="sheet-label">flow (if any)</div>
      <div className="chip-row">{["light", "medium", "heavy"].map((f) => <button key={f} className={"chip" + (flow === f ? " sel-rose" : "")} onClick={() => setFlow(flow === f ? null : f)}>🌹 {f}</button>)}</div>
      <div className="sheet-label">how's the body feeling?</div>
      <div className="chip-row">{SYMPTOMS.map((s) => <button key={s} className={"chip" + (syms.includes(s) ? " sel-rose" : "")} onClick={() => setSyms(syms.includes(s) ? syms.filter((x) => x !== s) : [...syms, s])}>{s}</button>)}</div>
      <input className="note-input" placeholder="a little note… (optional)" aria-label="a little note" maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="save-btn rose" disabled={!valid || busy} onClick={save}>Log it 🌸</button>
    </Sheet>
  );
}

/** Fix a wrong start/end or remove a period (and today's log) — owner only; RLS agrees. */
function CycleHistorySheet({ open, onClose, rows, logs, today }) {
  const { supabase, toast } = useDuo();
  const [armed, setArmed] = useState(null);
  useEffect(() => { if (open) setArmed(null); }, [open]);
  const sorted = [...rows].sort((a, b) => b.period_start.localeCompare(a.period_start));
  async function patch(id, p) { const { error } = await supabase.from("cycles").update(p).eq("id", id); if (error) toast("couldn't change that — " + error.message); }
  async function del(id) {
    if (armed !== id) { setArmed(id); return; }
    const { error } = await supabase.from("cycles").delete().eq("id", id);
    if (error) toast("couldn't remove that — " + error.message); setArmed(null);
  }
  async function delLog(id) {
    if (armed !== id) { setArmed(id); return; }
    const { error } = await supabase.from("cycle_logs").delete().eq("id", id);
    if (error) toast("couldn't remove that — " + error.message); setArmed(null);
  }
  const todayLog = logs.find((l) => l.day === today);
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="c-title">Logged periods ✏️<small> · fix a date or take one out</small></h3>
      {!sorted.length && <div className="scrap-empty">nothing logged yet</div>}
      {sorted.map((r) => (
        <div className="settings-row" key={r.id} style={{ flexWrap: "wrap", gap: 6 }}>
          <span className="k">🌹 start</span>
          <DateField className="df-small" max={r.period_end || today} value={r.period_start} ariaLabel="start" onChange={(k) => k && patch(r.id, { period_start: k })} />
          <span className="k">🌷 end</span>
          <DateField className="df-small" min={r.period_start} max={today} value={r.period_end || ""} clearable placeholder="not yet" ariaLabel="end" onChange={(k) => patch(r.id, { period_end: k || null })} />
          <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => del(r.id)}>{armed === r.id ? "really remove? tap again 🥺" : "remove"}</button>
        </div>
      ))}
      {todayLog && <div className="settings-row"><span className="k">📒 today's log</span><button className="link-btn" onClick={() => delLog(todayLog.id)}>{armed === todayLog.id ? "really remove? tap again 🥺" : "remove today's log"}</button></div>}
      <button className="ghost-btn" onClick={onClose}>done ✓</button>
    </Sheet>
  );
}
