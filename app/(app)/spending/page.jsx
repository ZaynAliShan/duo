"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { format, startOfMonth } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import MiniCal from "@/components/MiniCal";
import { fetchAll } from "@/lib/queries/all";
import { fmt, fmtShort, dayKey, todayKey, fromKey, parseAmount } from "@/lib/format";
import { CAT_COLORS, PAY_COLORS, PAY_CASH, PAY_NONE } from "@/lib/palette";
import Link from "next/link";
import { monthOf, planFor, spentBy, budgetCards } from "@/lib/budget";
import { periodOf, shiftPeriod, inPeriod, periodLabel, periodName, byCategory, byDay, byAccount, topN, trend, versusBefore, sumOf } from "@/lib/spend";

const ALL = { mode: "all", start: "0000-01-01", end: "9999-12-31" };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayLine = (k) => format(fromKey(k), "EEE d MMM");

/** Spending 💸 — where the money went, by week or month. The page is one sentence with three words you can
 *  tap ("This week · we · spent"), then the categories, then the charts. Facts about the two of you: no red,
 *  no "over", no ranking of people. */
export default function SpendingPage() {
  const { supabase, couple, tz } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error] = useLive(["entries", "goal_contributions", "goals", "categories", "accounts", "profiles"], async () => {
    if (!couple) return null;
    const [entries, contribs, goals] = await Promise.all([
      fetchAll(() => supabase.from("entries").select("id,user_id,amount,category_id,account_id,note,happened_at").eq("couple_id", couple.id).eq("kind", "expense").order("happened_at").order("id")),
      fetchAll(() => supabase.from("goal_contributions").select("id,user_id,goal_id,amount,note,created_at").eq("couple_id", couple.id).order("created_at").order("id")),
      supabase.from("goals").select("id,name,emoji,color").eq("couple_id", couple.id),
    ]);
    return {
      entries: entries.map((x) => ({ ...x, k: dayKey(x.happened_at, tz) })),
      contribs: contribs.map((x) => ({ ...x, k: dayKey(x.created_at, tz), happened_at: x.created_at })),
      goals: must(goals),
    };
  }, [tz]);

  if (!d) {
    return (<><h2 className="pane-title">Spending 💸</h2>
      {error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <div className="scrap-empty" aria-live="polite">gathering the numbers… 💛</div>}</>);
  }
  return (<><h2 className="pane-title">Spending 💸</h2>
    <LoadError error={error} onRetry={refresh} what="the latest" />
    <Picture d={d} today={today} />
    <Budgets entries={d.entries} today={today} goals={d.goals} /></>);
}

function Picture({ d, today }) {
  const { me, partner, categories, accounts, letterOf, nameOf } = useDuo();
  const [mode, setMode] = useState("week");        // week | month | all | custom
  const [anchor, setAnchor] = useState(today);      // any day inside the week or month on show
  const [range, setRange] = useState({ from: today, to: today });
  const [picking, setPicking] = useState(false);    // custom dates: the start is in, waiting for the end
  const [cal, setCal] = useState(() => startOfMonth(fromKey(today)));
  const [who, setWho] = useState("all");            // all | a user id
  const [kind, setKind] = useState("spend");        // spend | save
  const [word, setWord] = useState(null);           // which word of the sentence is open: when | who | kind
  const [openCat, setOpenCat] = useState(null);
  const [showAll, setShowAll] = useState(false);
  const [dayPick, setDayPick] = useState(null);

  const spend = kind === "spend", stepped = mode === "week" || mode === "month";
  const p = stepped ? periodOf(mode, anchor)
    : mode === "all" ? ALL
    : { mode: "custom", start: range.from <= range.to ? range.from : range.to, end: range.from <= range.to ? range.to : range.from };
  const isNow = stepped && p.start === periodOf(mode, today).start;

  const view = useMemo(() => {
    const src = spend ? d.entries : d.contribs;
    const mine = who === "all" ? src : src.filter((x) => x.user_id === who);
    const list = inPeriod(mine, p), total = sumOf(list);
    const cats = byCategory(list, spend ? undefined : (x) => x.goal_id).map((c) => {
      if (spend) { const cat = categories.find((x) => x.id === c.id) || { name: "Other", emoji: "🌀" }; return { ...c, name: cat.name, e: cat.emoji, c: CAT_COLORS[cat.name] || CAT_COLORS.Other }; }
      const g = d.goals.find((x) => x.id === c.id) || { name: "a jar", emoji: "🫙", color: "var(--sky)" }; return { ...c, name: g.name, e: g.emoji, c: g.color };
    });
    // the kind line and the little trend tags compare the two of you with yourselves — never one person with the other
    let delta = null; const tags = {};
    if (stepped && who === "all" && list.length) {
      const v = versusBefore(src, p, today);
      const vs = periodName(v.before, today) + (v.partial ? " at this point" : "");
      const diff = spend ? v.prev - v.total : v.total - v.prev;
      if (v.prev > 0 || v.total > 0) delta = diff === 0 ? `the same as ${vs} 💛` : diff > 0 ? `${fmt(diff)} ${spend ? "less" : "more"} than ${vs} 🎉` : `${fmt(-diff)} ${spend ? "more" : "less"} than ${vs} — still a team 💛`;
      if (spend) cats.forEach((c) => {
        const cv = versusBefore(src.filter((x) => (x.category_id || "other") === c.id), p, today);
        if (!cv.prev) { tags[c.id] = "new"; return; }
        const pct = Math.round(((cv.total - cv.prev) / cv.prev) * 100);
        tags[c.id] = pct === 0 ? "— same" : (pct > 0 ? "↑ " : "↓ ") + Math.abs(pct) + "%";
      });
    }
    const zTot = sumOf(list.filter((x) => x.user_id === me.id));
    return {
      list, total, cats, delta, tags, zTot, hTot: total - zTot,
      days: stepped ? byDay(list, p, today) : null,
      bars: stepped ? trend(mine, p, today) : null,
      pays: spend ? byAccount(list, accounts) : [],
      top: spend ? topN(list, 5) : [],
    };
  }, [d, kind, who, mode, p.start, p.end, today, categories, accounts, me.id]);

  // a new stretch or a new filter: close what was open inside the old one
  useEffect(() => { setOpenCat(null); setShowAll(false); setDayPick(null); }, [mode, p.start, p.end, who, kind]);

  const whoWord = who === "all" ? "we" : nameOf(who);
  const whenWord = mode === "all" ? "Since day one"
    : mode === "custom" ? (p.start === p.end ? `On ${format(fromKey(p.start), "d MMM")}` : `From ${format(fromKey(p.start), "d MMM")} to ${format(fromKey(p.end), "d MMM")}`)
    : /^(this|last) /.test(periodName(p, today)) ? cap(periodName(p, today)) : "In " + periodLabel(p, today);
  const top = view.cats[0];
  const W = (id, label, text) => (
    <button type="button" className={"say-w" + (word === id ? " on" : "")} aria-expanded={word === id} aria-label={label}
      onClick={() => setWord(word === id ? null : id)}>{text}</button>
  );
  const pickMode = (m) => { setMode(m); setAnchor(today); setPicking(false); };
  const step = (n) => setAnchor(shiftPeriod(p, n).start);
  const open = view.cats.find((c) => c.id === openCat) || null;

  return (
    <div className="sp-grid">
      <div className="sp-col">
        <section className="sp-card sp-say-card">
          {/* each word keeps its full stop or comma on its own line (.say-g never breaks inside) */}
          <p className="say sp-say">
            {W("when", `${whenWord} — change the week or month`, whenWord)}{" "}
            {W("who", `${who === "all" ? "both of you" : whoWord} — change whose`, whoWord)}{" "}
            {W("kind", `${spend ? "spent" : "saved"} — switch between spending and savings`, spend ? "spent" : "saved")}{" "}
            <span className="say-g"><b className="num">{fmt(view.total)}</b>.</span>
            <br />
            {top ? <>Most went {spend ? "to" : "into"} <span className="say-g">{top.e} {top.name}</span> — <span className="say-g">{fmt(top.amt)}.</span></>
              : spend ? "A quiet stretch 🌿" : "The jars are patient 🫙"}
          </p>
          <div className="say-hint" aria-live="polite">
            {word === "when" ? "which week or month?" : word === "who" ? `whose ${spend ? "spending" : "saving"}?` : word === "kind" ? "spent or saved?" : "tap an underlined word to change it"}
          </div>

          {word === "when" && (
            <div className="sp-area">
              <div className="tabs-quiet" role="group" aria-label="week or month">
                <button type="button" className={mode === "week" ? "active" : ""} aria-pressed={mode === "week"} onClick={() => pickMode("week")}>Week</button>
                <button type="button" className={mode === "month" ? "active" : ""} aria-pressed={mode === "month"} onClick={() => pickMode("month")}>Month</button>
              </div>
              {stepped && (
                <div className="sp-step">
                  <button type="button" aria-label={`the ${mode} before`} onClick={() => step(-1)}>‹</button>
                  <span aria-live="polite">{periodLabel(p, today)}</span>
                  <button type="button" aria-label={`the ${mode} after`} disabled={isNow} onClick={() => step(1)}>›</button>
                </div>
              )}
              <div className="sp-quiet">
                <button type="button" className={mode === "all" ? "on" : ""} aria-pressed={mode === "all"} onClick={() => pickMode(mode === "all" ? "week" : "all")}>all time</button>
                <span aria-hidden="true">·</span>
                <button type="button" className={mode === "custom" ? "on" : ""} aria-pressed={mode === "custom"} onClick={() => pickMode(mode === "custom" ? "week" : "custom")}>custom dates</button>
              </div>
              {mode === "custom" && (
                <div className="sp-cal">
                  <div className="say-hint">{picking ? "now tap the end day 💛" : "tap a start day, then an end day"}</div>
                  <MiniCal month={cal} setMonth={setCal} today={today} selected={picking ? range.from : null}
                    onPick={(k) => { if (!picking) { setRange({ from: k, to: k }); setPicking(true); } else { setRange((r) => ({ ...r, to: k })); setPicking(false); } }} />
                </div>
              )}
            </div>
          )}
          {word === "who" && (
            <div className="sp-area"><div className="pick-row" role="group" aria-label="whose">
              <button type="button" className={"pick" + (who === "all" ? " on" : "")} aria-pressed={who === "all"} onClick={() => setWho("all")}>Both 💛</button>
              <button type="button" className={"pick" + (who === me.id ? " on" : "")} aria-pressed={who === me.id} onClick={() => setWho(me.id)}>{me.display_name}</button>
              {partner && <button type="button" className={"pick" + (who === partner.id ? " on" : "")} aria-pressed={who === partner.id} onClick={() => setWho(partner.id)}>{partner.display_name}</button>}
            </div></div>
          )}
          {word === "kind" && (
            <div className="sp-area"><div className="pick-row" role="group" aria-label="spending or savings">
              <button type="button" className={"pick" + (spend ? " on" : "")} aria-pressed={spend} onClick={() => setKind("spend")}>💸 Spending</button>
              <button type="button" className={"pick" + (!spend ? " on" : "")} aria-pressed={!spend} onClick={() => setKind("save")}>🫙 Savings</button>
            </div></div>
          )}
          {view.delta && <div className="sp-delta">{view.delta}</div>}
        </section>

        <section className="sp-card" id="where">
          <h4>{spend ? "Where it went" : "Which jar it filled 🫙"}{view.cats.length > 0 && <small>tap one to see its entries</small>}</h4>
          {!view.cats.length ? <div className="dp-empty"><span className="leaf">{spend ? "🌿" : "🫙"}</span>no {spend ? "spending" : "savings"} in this view</div> : (
            <div className="cat-grid sp-cats">
              {view.cats.map((c, i) => { const share = Math.round(c.share * 100), isOpen = openCat === c.id; return [
                <button type="button" key={c.id} className={"cat-card sp-cat" + (isOpen ? " open" : "")} aria-expanded={isOpen}
                  style={{ background: `color-mix(in srgb, ${c.c} 13%, var(--card))`, animationDelay: i * 60 + "ms" }}
                  onClick={() => { setOpenCat(isOpen ? null : c.id); setShowAll(false); }}>
                  {i === 0 && <span className="cc-crown" aria-hidden="true">👑</span>}{view.tags[c.id] && <span className="cc-trend">{view.tags[c.id]}</span>}
                  <span className="cc-ring" style={{ background: `conic-gradient(${c.c} ${share}%, var(--chip) 0)` }}><span className="cc-emoji">{c.e}</span></span>
                  <span className="cc-name">{c.name}</span><span className="cc-amt">{fmt(c.amt)}</span><span className="cc-share">{share}% of it all</span>
                </button>,
                // the entries open right under the row of the card you tapped (the grid back-fills around them)
                isOpen && open && (
                  <div className="sp-ents" key={c.id + "-ents"} role="region" aria-label={`${open.name} entries`}>
                    <h5>{open.e} {open.name} <span>{open.rows.length} {open.rows.length === 1 ? "entry" : "entries"}</span></h5>
                    {(showAll ? open.rows : open.rows.slice(0, 6)).map((x) => <Row key={x.id} x={x} label={x.note || (spend ? open.name : "into the jar")} />)}
                    {open.rows.length > 6 && !showAll && <button type="button" className="link-btn" onClick={() => setShowAll(true)}>show all {open.rows.length}</button>}
                  </div>
                ),
              ]; })}
            </div>
          )}
        </section>

        {view.total > 0 && (
          <section className="sp-card" id="between">
            <h4>Who paid 💛</h4>
            <div className="split-pie"><Donut parts={who === "all" ? [view.zTot > 0 && { share: view.zTot / view.total, pct: Math.round(view.zTot / view.total * 100), fill: "var(--you)", name: letterOf(me.id), tip: `${me.display_name} — ${fmt(view.zTot)}` }, view.hTot > 0 && { share: view.hTot / view.total, pct: 100 - Math.round(view.zTot / view.total * 100), fill: "url(#usHatch)", name: letterOf(partner?.id), tip: `${partner?.display_name} — ${fmt(view.hTot)}` }].filter(Boolean)
              : [{ share: 1, pct: 100, fill: who === me.id ? "var(--you)" : "url(#usHatch)", name: "", tip: fmt(view.total) }]} /></div>
            <div className="split-legend">{who === "all" ? <><span><b className="y">{me.display_name}</b> {fmt(view.zTot)}</span>{partner && <span><b className="h">{partner.display_name}</b> {fmt(view.hTot)}</span>}</>
              : <span><b className={who === me.id ? "y" : "h"}>{whoWord}</b> {fmt(view.total)} · {view.list.length} {view.list.length === 1 ? "entry" : "entries"}</span>}</div>
          </section>
        )}
      </div>

      <div className="sp-col">
        {stepped && <DayByDay days={view.days} mode={mode} today={today} pick={dayPick} setPick={setDayPick} />}
        {stepped && <Trend bars={view.bars} mode={mode} today={today} onPick={(k) => setAnchor(k)} />}
        {view.pays.length > 0 && <PaidWith pays={view.pays} />}
        {view.top.length > 0 && (
          <section className="sp-card" id="biggest">
            <h4>Biggest five</h4>
            {view.top.map((x) => { const cat = categories.find((c) => c.id === x.category_id) || { name: "Other", emoji: "🌀" }; return <Row key={x.id} x={x} label={`${cat.emoji} ${x.note || cat.name}`} />; })}
          </section>
        )}
      </div>
    </div>
  );
}

/** one entry: who · what · day · paid with · amount */
function Row({ x, label }) {
  const { who, letterOf, accountOf } = useDuo();
  const acc = accountOf(x.account_id);
  return (
    <div className="sp-ent">
      <span className={"sp-who " + who(x.user_id)} aria-hidden="true">{letterOf(x.user_id)}</span>
      <span className="sp-what"><b>{label}</b> · {dayLine(x.k)}{acc ? ` · ${acc.name}` : ""}</span>
      <span className="sp-amt">{fmt(x.amount)}</span>
    </div>
  );
}

/** one bar per day; tap or arrow to a day and the line above reads its total */
function DayByDay({ days, mode, today, pick, setPick }) {
  const max = Math.max(1, ...days.map((x) => x.amt)), wk = mode === "week", H = wk ? 78 : 66;
  const sel = days.find((x) => x.k === pick) || days.find((x) => x.k === today) || days.reduce((a, b) => (b.amt > a.amt ? b : a), days[0]);
  return (
    <section className="sp-card" id="days">
      <h4>Day by day</h4>
      <div className="sp-readout" aria-live="polite">{dayLine(sel.k)}{sel.k === today ? " (today)" : ""} · <b>{sel.future ? "still to come" : fmt(sel.amt)}</b></div>
      <div className={"sp-cols" + (wk ? "" : " tight")} style={{ height: H }} role="group" aria-label="spending per day">
        {days.map((x) => (
          <button type="button" key={x.k} className={"sp-colb" + (x.k === sel.k ? " on" : "")} aria-pressed={x.k === sel.k}
            aria-label={`${dayLine(x.k)}: ${x.future ? "still to come" : fmt(x.amt)}`} onClick={() => setPick(x.k)}>
            <i style={{ height: x.amt ? Math.max(3, Math.round((x.amt / max) * (H - 6))) : 0 }} />
          </button>
        ))}
      </div>
      <div className={"sp-xl" + (wk ? "" : " tight")} aria-hidden="true">
        {days.map((x) => { const dt = fromKey(x.k); return (
          <span key={x.k} className={(x.k === sel.k ? "on " : "") + (x.k === today ? "now" : "")}>
            {wk ? <>{format(dt, "EEEEE")}<br />{dt.getDate()}</> : dt.getDate() % 7 === 1 ? dt.getDate() : " "}
          </span>); })}
      </div>
    </section>
  );
}

/** the last 8 weeks or 6 months; the one on show is coloured and carries its number; tapping a bar goes there */
function Trend({ bars, mode, today, onPick }) {
  const max = Math.max(1, ...bars.map((x) => x.amt)), H = 104;
  return (
    <section className="sp-card" id="trend">
      <h4>{mode === "week" ? "Last 8 weeks" : "Last 6 months"}<small>tap a bar to go there</small></h4>
      <div className="sp-cols" style={{ height: H }} role="group" aria-label={mode === "week" ? "spending per week" : "spending per month"}>
        {bars.map((x) => (
          <button type="button" key={x.start} className={"sp-colb" + (x.selected ? " on" : "")} aria-pressed={x.selected}
            aria-label={`${periodLabel(x, today)}: ${fmt(x.amt)}`} onClick={() => onPick(x.start)}>
            <span className="v">{fmtShort(x.amt)}</span>
            <i style={{ height: x.amt ? Math.max(3, Math.round((x.amt / max) * (H - 22))) : 0 }} />
          </button>
        ))}
      </div>
      <div className="sp-xl" aria-hidden="true">
        {bars.map((x, i) => { const dt = fromKey(x.start); return (
          <span key={x.start} className={(x.selected ? "on " : "") + (x.current ? "now" : "")}>
            {mode === "week" ? <>{dt.getDate()}<br />{i === 0 || dt.getDate() <= 7 ? format(dt, "MMM") : " "}</> : format(dt, "MMM")}
          </span>); })}
      </div>
    </section>
  );
}

/** what paid for it: one thin strip, and under it each method with its amount (the names carry it, not the colours) */
function PaidWith({ pays }) {
  const { accounts, nameOf } = useDuo();
  const cards = accounts.filter((a) => a.kind !== "cash"); // already in the order they were added
  const colorOf = (r) => r.kind === "cash" ? PAY_CASH : r.kind === "none" ? PAY_NONE : PAY_COLORS[Math.min(PAY_COLORS.length - 1, Math.max(0, cards.findIndex((a) => a.id === r.key)))];
  // two cards with the same name (his SCB and hers) say whose they are
  const label = (r) => r.kind === "card" && pays.filter((x) => x.kind === "card" && x.name.toLowerCase() === r.name.toLowerCase()).length > 1 ? `${r.name} · ${nameOf(r.owner_id)}` : r.name;
  return (
    <section className="sp-card" id="paid">
      <h4>Paid with</h4>
      <div className="sp-seg" role="img" aria-label={pays.map((r) => `${label(r)} ${Math.round(r.share * 100)}%`).join(", ")}>
        {pays.map((r) => <i key={r.key} style={{ flex: `${r.amt} 1 0`, background: colorOf(r) }} />)}
      </div>
      {pays.map((r) => (
        <div className="sp-lrow" key={r.key}>
          <span className="sw" style={{ background: colorOf(r) }} aria-hidden="true" />
          <span className="nm">{r.kind === "cash" ? "💵 " : r.kind === "card" ? "💳 " : ""}{label(r)}</span>
          <span className="amt">{fmt(r.amt)}</span><span className="pct">{Math.round(r.share * 100)}%</span>
        </div>
      ))}
    </section>
  );
}

/** neutral person donut — two slices, direct labels, one hatched so colour is never the only cue */
function Donut({ parts }) {
  const ref = useRef();
  useEffect(() => {
    const box = ref.current; if (!box || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const TAU = 2 * Math.PI * 40, marks = [...box.querySelectorAll("path, circle")];
    marks.forEach((el) => { const len = el.tagName === "circle" ? TAU : el.getTotalLength(); el._len = len; el.style.strokeDasharray = `${len} ${len}`; el.style.strokeDashoffset = len; el.style.transition = "none"; });
    marks.forEach((el) => void getComputedStyle(el).strokeDashoffset);
    let delay = 0;
    marks.forEach((el) => { const dur = Math.max(0.3, (el._len / TAU) * 0.9); el.style.transition = `stroke-dashoffset ${dur.toFixed(2)}s cubic-bezier(.33,1,.5,1) ${delay.toFixed(2)}s`; el.style.strokeDashoffset = 0; delay += dur * 0.85; });
  }, [JSON.stringify(parts)]);
  if (!parts.length) return null;
  const CX = 100, CY = 62, R = 40, SW = 15, GAP = 5;
  const at = (deg, r) => ({ x: CX + r * Math.sin((deg * Math.PI) / 180), y: CY - r * Math.cos((deg * Math.PI) / 180) });
  let a = 0;
  return (
    <svg ref={ref} viewBox="0 0 200 128" role="img" aria-label="who spent what">
      <defs><pattern id="usHatch" patternUnits="userSpaceOnUse" width="6" height="6" patternTransform="rotate(45)"><rect width="6" height="6" fill="var(--him)" /><line x1="1" y1="0" x2="1" y2="6" stroke="rgba(255,253,246,.5)" strokeWidth="2" /></pattern></defs>
      {parts.length === 1 ? <circle cx={CX} cy={CY} r={R} fill="none" stroke={parts[0].fill} strokeWidth={SW} transform={`rotate(-90 ${CX} ${CY})`}><title>{parts[0].tip}</title></circle>
        : parts.map((p, i) => { const sweep = p.share * 360, a0 = a + GAP / 2, a1 = a + sweep - GAP / 2, mid = a + sweep / 2; const s = at(a0, R), e = at(a1, R), t = at(mid, R + SW / 2 + 7); a += sweep; return (
          <g key={i}><path d={`M ${s.x.toFixed(1)} ${s.y.toFixed(1)} A ${R} ${R} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${e.x.toFixed(1)} ${e.y.toFixed(1)}`} fill="none" stroke={p.fill} strokeWidth={SW}><title>{p.tip}</title></path>
            <text x={t.x.toFixed(1)} y={(t.y + 4).toFixed(1)} textAnchor={mid < 180 ? "start" : "end"} fontSize="12" fontWeight="800" fill="var(--ink-soft)">{p.name} {p.pct}%</text></g>); })}
      <text x={CX} y={CY + 7} textAnchor="middle" fontSize="19">💛</text>
    </svg>
  );
}

/* This month's plan — once the Budget exists, a category's limit is set on Budget (one plan per card); here every
   card's plan for a category is added up, read-only, against everything spent in it */
function Budgets({ entries, today, goals }) {
  const { budgetReady } = useDuo();
  return budgetReady ? <PlanBars entries={entries} today={today} goals={goals} /> : <SoftCaps entries={entries} today={today} />;
}

function PlanBars({ entries, today, goals }) {
  const { supabase, couple, categories, accounts, me, tz } = useDuo();
  const [b, refresh, error] = useLive(["budget_months", "budget_lines"], async () => {
    if (!couple) return null;
    const [months, lines] = await Promise.all([
      fetchAll(() => supabase.from("budget_months").select("*").eq("couple_id", couple.id).order("month")),
      fetchAll(() => supabase.from("budget_lines").select("*").eq("couple_id", couple.id).order("month").order("id")),
    ]);
    return { months, lines };
  }, []);
  const month = monthOf(today);
  const spent = spentBy(month, entries.map((e) => ({ ...e, kind: "expense" }))).byCategory;
  const rows = useMemo(() => {
    if (!b) return [];
    const sum = new Map();
    for (const c of budgetCards(accounts, me?.id)) {
      for (const l of planFor(c.id, month, { ...b, categories, goals }, today, tz).lines) {
        if (l.kind !== "category") continue;
        const r = sum.get(l.key) || { ...l, plan: 0 };
        r.plan += l.plan; sum.set(l.key, r);
      }
    }
    return [...sum.values()].sort((x, y) => y.plan - x.plan);
  }, [b, accounts, me?.id, month, categories, goals, today, tz]);
  return (
    <section className="us-sec" id="caps">
      <div className="us-sec-head"><div className="us-eyebrow">{format(fromKey(today), "MMMM")}</div><h3 className="us-sec-title">This month's plan 🫙</h3>
        <p className="us-sec-hint">What your cards' plans set aside for each kind of spending, added up. <Link href="/budget">Change them on Budget ›</Link></p></div>
      <div className="settings-card">
        <LoadError error={error} onRetry={refresh} what="the plan" />
        {!b && !error && <div className="scrap-empty">reading the plan… 💛</div>}
        {b && !rows.length && <div className="scrap-empty">nothing planned for {format(fromKey(today), "MMMM")} yet — <Link href="/budget">plan it on Budget</Link> 💛</div>}
        {rows.map((l) => { const done = Number(spent[l.id] || 0), pct = l.plan ? Math.min(100, Math.round((done / l.plan) * 100)) : 0, over = done > l.plan; return (
          <div className="cap-row" key={l.key} style={{ flexWrap: "wrap" }}>
            <span className="mcat" style={{ background: categories.find((c) => c.id === l.id)?.color || "var(--chip)" }}>{l.emoji}</span>
            <span className="name">{l.name}<div style={{ fontSize: 12, color: "var(--ink-soft)", fontWeight: 600 }}>{fmt(done)} of {fmt(l.plan)}{over ? ` · ${fmt(done - l.plan)} past its plan — it happens` : ` · ${fmt(l.plan - done)} left`}</div></span>
            <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{pct}%</span>
            <div className="cap-bar" style={{ flexBasis: "100%" }}><div style={{ width: pct + "%", background: over ? "var(--butter-deep)" : "var(--sage)" }} /></div>
          </div>); })}
      </div>
    </section>
  );
}

/* soft caps — quiet monthly ceilings per category: information, never alarms (only until the Budget exists) */
function SoftCaps({ entries, today }) {
  const { supabase, categories, toast } = useDuo();
  const [open, setOpen] = useState(false);
  const m = today.slice(0, 7);
  const spentOf = (id) => entries.filter((e) => e.category_id === id && e.k.startsWith(m)).reduce((s, e) => s + Number(e.amount), 0);
  const capped = categories.filter((c) => c.monthly_cap && !c.archived);
  return (
    <section className="us-sec" id="caps">
      <div className="us-sec-head"><div className="us-eyebrow">{format(fromKey(today), "MMMM")}</div><h3 className="us-sec-title">Soft caps 🌿</h3><p className="us-sec-hint">Gentle monthly ceilings per category — quiet bars, never alarms. Staying under counts as saved together.</p></div>
      <div className="settings-card">
        {!capped.length && !open && <div className="scrap-empty">no caps set — that's allowed 💛</div>}
        {(open ? categories.filter((c) => !c.archived) : capped).map((c) => { const spent = spentOf(c.id), cap = Number(c.monthly_cap || 0), pct = cap ? Math.min(100, Math.round((spent / cap) * 100)) : 0; return (
          <div className="cap-row" key={c.id} style={{ flexWrap: "wrap" }}>
            <span className="mcat" style={{ background: c.color }}>{c.emoji}</span>
            <span className="name">{c.name}<div style={{ fontSize: 12, color: "var(--ink-soft)", fontWeight: 600 }}>{cap ? `${fmt(spent)} of ${fmt(cap)}${spent <= cap ? " · room to breathe" : " · a little over — it happens"}` : fmt(spent) + " this month"}</div></span>
            {open ? <input type="number" inputMode="numeric" placeholder="cap (Rs)" aria-label={`monthly cap for ${c.name}`} defaultValue={c.monthly_cap ? Math.round(c.monthly_cap) : ""} min="0" onBlur={async (e) => { const v = parseAmount(e.target.value); const { error } = await supabase.from("categories").update({ monthly_cap: v ?? null }).eq("id", c.id); if (error) toast("couldn't save that cap — " + error.message); }} />
              : cap ? <span style={{ fontWeight: 800, fontVariantNumeric: "tabular-nums" }}>{pct}%</span> : null}
            {cap > 0 && <div className="cap-bar" style={{ flexBasis: "100%" }}><div style={{ width: pct + "%", background: spent <= cap ? "var(--sage)" : "var(--butter-deep)" }} /></div>}
          </div>); })}
        <button className="ghost-btn" onClick={() => setOpen(!open)}>{open ? "done ✓" : "✏️ set or change caps"}</button>
      </div>
    </section>
  );
}
