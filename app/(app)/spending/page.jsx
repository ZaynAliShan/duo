"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { format, startOfMonth } from "date-fns";
import Link from "next/link";
import { paidFromPartnerCard } from "@/lib/balance";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import MiniCal from "@/components/MiniCal";
import Sheet from "@/components/Sheet";
import Roll from "@/components/Roll";
import TagSheet from "@/components/TagSheet";
import { fetchAll } from "@/lib/queries/all";
import { fmt, fmtShort, dayKey, todayKey, fromKey, parseAmount } from "@/lib/format";
import { CAT_COLORS, PAY_COLORS, PAY_CASH, PAY_NONE } from "@/lib/palette";
import { monthOf, inMonth, planOfCategory } from "@/lib/budget";
import { periodOf, shiftPeriod, inPeriod, periodLabel, periodName, byCategory, byDay, byAccount, topN, trend, versusBefore, sumOf } from "@/lib/spend";

const ALL = { mode: "all", start: "0000-01-01", end: "9999-12-31" };
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const dayLine = (k) => format(fromKey(k), "EEE d MMM");
const n0 = (a) => Math.round(Number(a) || 0).toLocaleString("en-PK");
const first = (name) => String(name || "").trim().split(/\s+/)[0] || "";

/** Spending 💸 — the slip and the cards (Zain's pick, 6 Dec: "Slip and cards to swipe").
 *  The sentence on top ("This week · we · spent", the words you tap), then a till receipt for the stretch on show —
 *  one line per category, the total and "vs last week", a stamp for each of you — and under it Today's cards:
 *  Day by day, Last 8 weeks / 6 months, Paid with, Biggest five. Tap a line or a day for its entries.
 *  Facts about the two of you: no red, no "over", no ranking of people. */
export default function SpendingPage() {
  const { supabase, couple, tz } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error] = useLive(["entries", "goal_contributions", "goals", "categories", "accounts", "profiles", "statements"], async () => {
    if (!couple) return null;
    const [entries, contribs, goals, statements] = await Promise.all([
      fetchAll(() => supabase.from("entries").select("id,user_id,amount,category_id,account_id,note,happened_at").eq("couple_id", couple.id).eq("kind", "expense").order("happened_at").order("id")),
      fetchAll(() => supabase.from("goal_contributions").select("id,user_id,goal_id,amount,note,created_at").eq("couple_id", couple.id).order("created_at").order("id")),
      supabase.from("goals").select("id,name,emoji,color").eq("couple_id", couple.id),
      // your expenses a statement of your partner's called "the same one": paid from their card, never asked to tag
      fetchAll(() => supabase.from("statements").select("id,ignored").eq("couple_id", couple.id).order("id")).catch(() => []),
    ]);
    return {
      paidByPartner: [...paidFromPartnerCard(statements)],
      entries: entries.map((x) => ({ ...x, k: dayKey(x.happened_at, tz) })),
      contribs: contribs.map((x) => ({ ...x, k: dayKey(x.created_at, tz), happened_at: x.created_at })),
      goals: must(goals),
    };
  }, [tz], "spending");

  return (
    <div className="spx">
      <h2 className="spx-title">Spending 💸</h2>
      {!d ? (error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <PageWait what="Spending" />)
        : <><LoadError error={error} onRetry={refresh} what="the latest" /><Picture d={d} today={today} refresh={refresh} /><SoftCaps entries={d.entries} today={today} /></>}
    </div>
  );
}

function Picture({ d, today, refresh }) {
  const { me, partner, categories, accounts } = useDuo();
  const [mode, setMode] = useState("week");        // week | month | all | custom
  const [anchor, setAnchor] = useState(today);      // any day inside the week or month on show
  const [range, setRange] = useState({ from: today, to: today });
  const [picking, setPicking] = useState(false);    // custom dates: the start is in, waiting for the end
  const [cal, setCal] = useState(() => startOfMonth(fromKey(today)));
  const [who, setWho] = useState("all");            // all | a user id
  const [kind, setKind] = useState("spend");        // spend | save
  const [word, setWord] = useState(null);           // which word of the sentence is open: when | who | kind
  const [dayPick, setDayPick] = useState(null);     // the day the Day by day card reads
  const [sheet, setSheet] = useState(null);         // { t: "cat", id } | { t: "day", k } | { t: "tag" }

  const spend = kind === "spend", stepped = mode === "week" || mode === "month";
  const p = stepped ? periodOf(mode, anchor)
    : mode === "all" ? ALL
    : { mode: "custom", start: range.from <= range.to ? range.from : range.to, end: range.from <= range.to ? range.to : range.from };
  const isNow = stepped && p.start === periodOf(mode, today).start;
  // the two of you in the same order on both phones, as on Today
  const pair = useMemo(() => [me, partner].filter(Boolean).sort((x, y) => (x.id < y.id ? -1 : 1)), [me, partner]);
  const colorOf = (u) => u?.avatar_color || (u?.id === me.id ? "#E8846B" : "#7FA477");

  const view = useMemo(() => {
    const src = spend ? d.entries : d.contribs;
    const mine = who === "all" ? src : src.filter((x) => x.user_id === who);
    const list = inPeriod(mine, p), total = sumOf(list);
    const cats = byCategory(list, spend ? undefined : (x) => x.goal_id).map((c) => {
      if (spend) { const cat = categories.find((x) => x.id === c.id) || { name: "Other", emoji: "🌀" }; return { ...c, name: cat.name, e: cat.emoji, c: CAT_COLORS[cat.name] || CAT_COLORS.Other }; }
      const g = d.goals.find((x) => x.id === c.id) || { name: "a jar", emoji: "🫙", color: "var(--sky)" }; return { ...c, name: g.name, e: g.emoji, c: g.color };
    });
    // the comparison is the two of you with yourselves — never one person with the other
    let vs = null;
    if (stepped && who === "all" && list.length) {
      const v = versusBefore(src, p, today);
      if (v.prev > 0 || v.total > 0) vs = { change: v.total - v.prev, name: periodName(v.before, today), partial: v.partial };
    }
    const byWho = Object.fromEntries(pair.map((u) => [u.id, sumOf(list.filter((x) => x.user_id === u.id))]));
    return {
      list, total, cats, vs, byWho,
      days: stepped ? byDay(list, p, today) : null,
      bars: stepped ? trend(mine, p, today) : null,
      pays: spend ? byAccount(list, accounts) : [],
      top: spend ? topN(list, 5) : [],
      untagged: spend && (who === "all" || who === me.id) ? list.filter((x) => x.user_id === me.id && !x.account_id && !(d.paidByPartner || []).includes(x.id)) : [],
    };
  }, [d, kind, who, mode, p.start, p.end, today, categories, accounts, me.id, pair]);

  // a new stretch or a new filter: the cards read the new one from its start
  useEffect(() => { setDayPick(null); }, [mode, p.start, p.end, who, kind]);

  // "less spent" and "more saved" are the good news; the rest is still a team
  const good = view.vs && (spend ? view.vs.change < 0 : view.vs.change > 0);
  const delta = !view.vs ? null : view.vs.change === 0 ? `the same as ${view.vs.name}${view.vs.partial ? " at this point" : ""} 💛`
    : `${fmt(Math.abs(view.vs.change))} ${view.vs.change < 0 ? "less" : "more"} than ${view.vs.name}${view.vs.partial ? " at this point" : ""}${good ? " 🎉" : " — still a team 💛"}`;

  const whoWord = who === "all" ? "we" : first([me, partner].find((u) => u?.id === who)?.display_name);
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
  const ut = view.untagged;

  const cards = [];
  if (stepped) cards.push(<DayCard key="days" days={view.days} mode={mode} today={today} pick={dayPick} setPick={setDayPick} list={view.list} cats={view.cats} spend={spend} onOpen={(k) => setSheet({ t: "day", k })} />);
  if (stepped) cards.push(<TrendCard key="trend" bars={view.bars} mode={mode} today={today} vs={view.vs} good={good} total={view.total} p={p} spend={spend} onPick={(k) => setAnchor(k)} />);
  if (view.pays.length) cards.push(<PaidCard key="paid" pays={view.pays} />);
  if (view.top.length) cards.push(<TopCard key="top" top={view.top} />);

  return (
    <>
      <section className="spx-say" aria-label="this stretch in a sentence">
        {/* each word keeps its full stop or comma on its own line (.say-g never breaks inside) */}
        <p className="say sp-say">
          {W("when", `${whenWord} — change the week or month`, whenWord)}{" "}
          {W("who", `${who === "all" ? "both of you" : whoWord} — change whose`, whoWord)}{" "}
          {W("kind", `${spend ? "spent" : "saved"} — switch between spending and savings`, spend ? "spent" : "saved")}{" "}
          <span className="say-g"><b className="num">{fmt(view.total)}</b>.</span>
          <br />
          <span className="spx-s2">{top ? <>Most went {spend ? "to" : "into"} <span className="say-g">{top.e} {top.name}</span> — <span className="say-g">{fmt(top.amt)}.</span></>
            : spend ? "A quiet stretch 🌿" : "The jars are patient 🫙"}</span>
        </p>
        {delta && <div className="sp-delta">{delta}</div>}
        {word && <div className="say-hint" aria-live="polite">{word === "when" ? "which week or month?" : word === "who" ? `whose ${spend ? "spending" : "saving"}?` : "spent or saved?"}</div>}

        {word === "when" && (
          <div className="sp-area spx-pop">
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
          <div className="sp-area spx-pop"><div className="pick-row" role="group" aria-label="whose">
            <button type="button" className={"pick" + (who === "all" ? " on" : "")} aria-pressed={who === "all"} onClick={() => setWho("all")}>Both 💛</button>
            <button type="button" className={"pick" + (who === me.id ? " on" : "")} aria-pressed={who === me.id} onClick={() => setWho(me.id)}>{me.display_name}</button>
            {partner && <button type="button" className={"pick" + (who === partner.id ? " on" : "")} aria-pressed={who === partner.id} onClick={() => setWho(partner.id)}>{partner.display_name}</button>}
          </div></div>
        )}
        {word === "kind" && (
          <div className="sp-area spx-pop"><div className="pick-row" role="group" aria-label="spending or savings">
            <button type="button" className={"pick" + (spend ? " on" : "")} aria-pressed={spend} onClick={() => setKind("spend")}>💸 Spending</button>
            <button type="button" className={"pick" + (!spend ? " on" : "")} aria-pressed={!spend} onClick={() => setKind("save")}>🫙 Savings</button>
          </div></div>
        )}
      </section>

      {ut.length > 0 && (
        <button type="button" className="spx-tag" onClick={() => setSheet({ t: "tag" })}>
          <span>🏷 {ut.length} of yours {ut.length === 1 ? "has" : "have"} no card<span className="spx-tag-amt"> · <b>{fmt(sumOf(ut))}</b></span></span><em>tag {ut.length === 1 ? "it" : "them"} →</em>
        </button>
      )}

      <div className="spx-grid">
        {/* a new stretch prints a new slip */}
        <Slip key={[p.start, p.end, who, kind].join("|")} view={view} p={p} today={today} spend={spend} who={who} pair={pair} colorOf={colorOf}
          open={sheet?.t === "cat" ? sheet.id : null} onOpen={(id) => setSheet({ t: "cat", id })} delta={view.vs} good={good} />
        {cards.length > 0 && <Cards cards={cards} />}
      </div>

      <CatSheet open={sheet?.t === "cat"} onClose={() => setSheet(null)} c={view.cats.find((c) => c.id === sheet?.id)} spend={spend} who={who}
        when={whenWord} p={p} today={today} entries={d.entries} goals={d.goals} />
      <DaySheet open={sheet?.t === "day"} onClose={() => setSheet(null)} k={sheet?.k} list={view.list} today={today} spend={spend} cats={view.cats} />
      <TagSheet open={sheet?.t === "tag"} onClose={() => setSheet(null)} rows={ut} onDone={refresh} />
    </>
  );
}

/** The till receipt: printed fresh for each stretch. One line per category (biggest first, a thin bar in its colour),
 *  the total and the comparison, a stamp for each of you. Tap a line for its entries. */
function Slip({ view, p, today, spend, who, pair, colorOf, open, onOpen, delta, good }) {
  const { me } = useDuo();
  const mx = Math.max(1, ...view.cats.map((c) => c.amt));
  const names = who === "all" ? pair.map((u) => first(u.display_name)).join(" & ") : first(pair.find((u) => u.id === who)?.display_name);
  const when = p.mode === "all" ? "since day one" : p.mode === "custom" ? (p.start === p.end ? format(fromKey(p.start), "d MMM") : `${format(fromKey(p.start), "d MMM")} – ${format(fromKey(p.end), "d MMM")}`) : periodLabel(p, today);
  const vsName = delta ? `vs ${delta.name}${delta.partial ? " so far" : ""}` : "";
  return (
    <div className="slip-col">
      <div className="slip-prn" aria-hidden="true" />
      <div className="slip-wrap">
        <div className="slip">
          <div className="slip-hdr"><b>Duo 💛</b>{names} · {when}</div>
          <div className="slip-dsh" />
          {view.cats.length ? view.cats.map((c) => (
            <button type="button" key={c.id} className={"slip-ln" + (open === c.id ? " on" : "")} onClick={() => onOpen(c.id)}
              aria-label={`${c.name}: ${fmt(c.amt)} — see its entries`}>
              <span className="t"><span className="nm">{c.e} {c.name}</span><span className="slip-ld" /><span className="am">{n0(c.amt)}</span></span>
              <span className="mb"><i style={{ width: (c.amt / mx) * 100 + "%", background: c.c }} /></span>
            </button>
          )) : <div className="slip-none">{spend ? "nothing spent 🌿" : "nothing saved yet 🫙"}</div>}
          <div className="slip-dsh" />
          <div className="slip-tt"><span>{spend ? "TOTAL" : "SAVED"}</span><span>{fmt(view.total)}</span></div>
          {delta && <div className="slip-vs"><span>{vsName}</span><span>{delta.change === 0 ? "same 💛" : `${delta.change > 0 ? "+" : "−"}${n0(Math.abs(delta.change))} ${good ? "🎉" : "💛"}`}</span></div>}
          {pair.length > 1 && view.total > 0 && <>
            <div className="slip-dsh" />
            <div className="slip-sec">{spend ? "PAID BY" : "PUT IN BY"}</div>
            <div className="slip-who">
              {pair.map((u, i) => (
                <span key={u.id} className={"stamp" + (who !== "all" && who !== u.id ? " off" : "")} style={{ "--fc": colorOf(u), "--r": i ? "7deg" : "-8deg" }}
                  aria-label={`${first(u.display_name)}: ${Math.round(((view.byWho[u.id] || 0) / view.total) * 100)}%`}>
                  <b>{Math.round(((view.byWho[u.id] || 0) / view.total) * 100)}%</b><small>{first(u.display_name)}</small>{u.id === me.id && <small>you</small>}
                </span>
              ))}
            </div>
          </>}
          <div className="slip-thx">thank you, team 💛</div>
          <div className="slip-small">{view.list.length} {view.list.length === 1 ? "entry" : "entries"} · printed {format(fromKey(today), "d MMM")}</div>
        </div>
      </div>
    </div>
  );
}

/** Today's cards, under the slip: a strip you swipe on a phone, two by two beside the slip on a laptop. */
function Cards({ cards }) {
  const ref = useRef();
  const [i, setI] = useState(0);
  useEffect(() => {
    const el = ref.current; if (!el) return;
    const f = () => { const w = el.firstElementChild?.getBoundingClientRect().width || 1; setI(Math.max(0, Math.min(cards.length - 1, Math.round(el.scrollLeft / (w + 12))))); };
    el.addEventListener("scroll", f, { passive: true }); return () => el.removeEventListener("scroll", f);
  }, [cards.length]);
  return (
    <div className="spx-cards-col">
      <div className="td-strip spx-cards" ref={ref}>{cards}</div>
      {cards.length > 1 && <div className="td-dots" aria-hidden="true">{cards.map((_, n) => <i key={n} className={n === i ? "on" : ""} />)}</div>}
    </div>
  );
}

/** Day by day: the big number reads the day you tap (today, to begin with); "entries →" opens that day. */
function DayCard({ days, mode, today, pick, setPick, list, cats, spend, onOpen }) {
  const wk = mode === "week", max = Math.max(1, ...days.map((x) => x.amt));
  const sel = days.find((x) => x.k === pick) || days.find((x) => x.k === today) || days.reduce((a, b) => (b.amt > a.amt ? b : a), days[0]);
  const dayRows = list.filter((x) => x.k === sel.k);
  const most = (() => { if (!dayRows.length) return null; const m = new Map(); dayRows.forEach((x) => { const id = spend ? x.category_id || "other" : x.goal_id; m.set(id, (m.get(id) || 0) + Number(x.amount)); }); const id = [...m.entries()].sort((a, b) => b[1] - a[1])[0][0]; return cats.find((c) => c.id === id); })();
  return (
    <div className="td-card m spx-card" id="days">
      <div className="td-lb"><span>📅 Day by day</span>{!sel.future && <button type="button" className="go" onClick={() => onOpen(sel.k)}>entries →</button>}</div>
      <div className="td-big">{sel.future ? "still to come" : <Roll text={fmt(sel.amt)} />}</div>
      <div className="td-sm" aria-live="polite">{dayLine(sel.k)}{sel.k === today ? " · today" : ""}{most ? ` · mostly ${most.e} ${most.name}` : sel.future ? "" : " · a quiet day 🌷"}</div>
      <div className={"td-wk spx-wk" + (wk ? "" : " tight")} role="group" aria-label={`${spend ? "spent" : "saved"} per day — tap a day to read it`}>
        {days.map((x) => (
          <button key={x.k} type="button" className={(x.k === sel.k ? "sel " : "") + (x.future ? "fut" : "")} aria-pressed={x.k === sel.k}
            aria-label={`${dayLine(x.k)}: ${x.future ? "still to come" : fmt(x.amt)}`} onClick={() => setPick(x.k)}>
            <i className={x.k === today ? "on" : ""} style={{ height: x.future ? "14%" : Math.max(5, Math.round((x.amt / max) * 100)) + "%" }} />
            {wk ? format(fromKey(x.k), "EEEEE") : fromKey(x.k).getDate() % 7 === 1 ? fromKey(x.k).getDate() : " "}
          </button>
        ))}
      </div>
    </div>
  );
}

/** The last 8 weeks or 6 months: the big number is the change against last time (the two of you only);
 *  tap a bar to go to that week or month. */
function TrendCard({ bars, mode, today, vs, good, total, p, spend, onPick }) {
  const max = Math.max(1, ...bars.map((x) => x.amt));
  return (
    <div className="td-card q spx-card" id="trend">
      <div className="td-lb"><span>📈 {mode === "week" ? "Last 8 weeks" : "Last 6 months"}</span></div>
      <div className="td-big">{vs ? (vs.change === 0 ? "the same" : <Roll text={`${vs.change > 0 ? "+" : "−"} ${fmt(Math.abs(vs.change))}`} />) : <Roll text={fmt(total)} />}</div>
      <div className="td-sm">{vs ? `vs ${vs.name}${vs.partial ? ", so far" : ""} ${good ? "🎉" : "💛"}` : periodLabel(p, today)}</div>
      <div className="spx-tb" role="group" aria-label={`${spend ? "spent" : "saved"} per ${mode === "week" ? "week" : "month"} — tap one to go there`}>
        {bars.map((x, i) => { const dt = fromKey(x.start); return (
          <button key={x.start} type="button" className={x.selected ? "on" : ""} aria-pressed={x.selected}
            aria-label={`${periodLabel(x, today)}: ${fmt(x.amt)}`} onClick={() => onPick(x.start)}>
            <u>{x.amt ? fmtShort(x.amt) : ""}</u>
            <i style={{ height: Math.max(4, Math.round((x.amt / max) * 54)) + "px" }} />
            <span>{mode === "week" ? (i === 0 || dt.getDate() <= 7 ? format(dt, "d MMM") : dt.getDate()) : format(dt, "MMM")}</span>
          </button>); })}
      </div>
    </div>
  );
}

/** What paid for it: the big number is the one used most; a thin strip, then each with its amount. */
function PaidCard({ pays }) {
  const { accounts, nameOf } = useDuo();
  const cards = accounts.filter((a) => a.kind !== "cash"); // already in the order they were added
  const colorOf = (r) => r.kind === "cash" ? PAY_CASH : r.kind === "none" ? PAY_NONE : PAY_COLORS[Math.min(PAY_COLORS.length - 1, Math.max(0, cards.findIndex((a) => a.id === r.key)))];
  // two cards with the same name (his SCB and hers) say whose they are
  const label = (r) => r.kind === "card" && pays.filter((x) => x.kind === "card" && x.name.toLowerCase() === r.name.toLowerCase()).length > 1 ? `${r.name} · ${nameOf(r.owner_id)}` : r.name;
  const icon = (r) => (r.kind === "cash" ? "💵 " : r.kind === "card" ? "💳 " : "🏷 ");
  const top = pays.find((r) => r.kind !== "none") || pays[0], shown = pays.slice(0, 4);
  return (
    <div className="td-card d spx-card" id="paid">
      <div className="td-lb"><span>💳 Paid with</span></div>
      <div className="td-big"><Roll text={fmt(top.amt)} /></div>
      <div className="td-sm">most on {icon(top)}{label(top)} · {Math.round(top.share * 100)}%</div>
      <div className="sp-seg spx-seg" role="img" aria-label={pays.map((r) => `${label(r)} ${Math.round(r.share * 100)}%`).join(", ")}>
        {pays.map((r) => <i key={r.key} style={{ flex: `${r.amt} 1 0`, background: colorOf(r) }} />)}
      </div>
      {shown.map((r) => (
        <div className="sp-lrow spx-lrow" key={r.key}>
          <span className="sw" style={{ background: colorOf(r) }} aria-hidden="true" />
          <span className="nm">{icon(r)}{label(r)}</span>
          <span className="amt">{fmt(r.amt)}</span><span className="pct">{Math.round(r.share * 100)}%</span>
        </div>
      ))}
      {pays.length > shown.length && <div className="td-sm">＋ {pays.length - shown.length} more</div>}
    </div>
  );
}

/** The five biggest single expenses, largest first. */
function TopCard({ top }) {
  const { categories, who, letterOf } = useDuo();
  return (
    <div className="td-card sg spx-card" id="biggest">
      <div className="td-lb"><span>⭐ Biggest five</span></div>
      <div className="spx-top">
        {top.map((x) => { const c = categories.find((y) => y.id === x.category_id) || { name: "Other", emoji: "🌀" }; return (
          <div className="spx-br" key={x.id}>
            <span className={"sp-who " + who(x.user_id)} aria-hidden="true">{letterOf(x.user_id)}</span>
            <span className="tx">{c.emoji} <b>{x.note || c.name}</b> <small>· {dayLine(x.k)}</small></span>
            <span className="am">{fmt(x.amount)}</span>
          </div>); })}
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

/** A category's (or jar's) entries, biggest first — and, once the Budget exists, how its month is going against
 *  every card's plan for it added up (read-only: plans are changed on Budget). */
function CatSheet({ open, onClose, c, spend, who, when, p, today, entries, goals }) {
  const [all, setAll] = useState(false);
  useEffect(() => { if (!open) setAll(false); }, [open]);
  const rows = c ? [...c.rows].sort((a, b) => Number(b.amount) - Number(a.amount)) : [];
  return (
    <Sheet open={open} onClose={onClose} className="spx-sheet">
      {c && <>
        <div className="c-title">{c.e} {c.name}<small>{when.charAt(0).toLowerCase() + when.slice(1)}</small></div>
        <div className="spx-sh-big">{fmt(c.amt)}<small>{rows.length} {rows.length === 1 ? "entry" : "entries"}</small></div>
        {spend && who === "all" && c.id !== "other" && <PlanLine catId={c.id} name={c.name} p={p} today={today} entries={entries} goals={goals} />}
        <div className="spx-rows">{(all ? rows : rows.slice(0, 8)).map((x) => <Row key={x.id} x={x} label={x.note || (spend ? c.name : "into the jar")} />)}</div>
        {rows.length > 8 && !all && <button type="button" className="link-btn" onClick={() => setAll(true)}>show all {rows.length}</button>}
        <button type="button" className="ghost-btn spx-done" onClick={onClose}>done</button>
      </>}
    </Sheet>
  );
}

/** "December: Rs 7,250 of Rs 30,000 planned · Rs 22,750 left" — every card's plan for this category, added up, a
 *  removed card's included (spent counts every card too — decision 6, 6 Dec; see planOfCategory). */
function PlanLine({ catId, name, p, today, entries, goals }) {
  const { supabase, couple, categories, accounts, tz, budgetReady } = useDuo();
  const [b, , error] = useLive(["budget_months", "budget_lines"], async () => {
    if (!couple || !budgetReady) return null;
    const [months, lines] = await Promise.all([
      fetchAll(() => supabase.from("budget_months").select("*").eq("couple_id", couple.id).order("month")),
      fetchAll(() => supabase.from("budget_lines").select("*").eq("couple_id", couple.id).order("month").order("id")),
    ]);
    return { months, lines };
  }, [budgetReady], "spending-budget");
  if (!budgetReady) return null;
  if (error && !b) return <div className="spx-plan">couldn't load the plans just now — <Link href="/budget">see Budget ›</Link></div>;
  if (!b) return null;
  const month = monthOf(p.mode === "all" || p.end > today ? today : p.end), mName = format(fromKey(month), "MMMM");
  const plan = planOfCategory(catId, month, accounts, { ...b, categories, goals }, today, tz);
  const spent = sumOf(entries.filter((x) => x.category_id === catId && inMonth(month, x.k)));
  if (!plan) return <div className="spx-plan">nothing planned for {name} in {mName} — <Link href="/budget">plan it on Budget ›</Link></div>;
  const past = spent > plan, pct = Math.min(100, Math.round((spent / plan) * 100));
  return (
    <div className="spx-plan">
      <b>{mName}:</b> {fmt(spent)} of {fmt(plan)} planned · {past ? `${fmt(spent - plan)} past its plan — it happens` : `${fmt(plan - spent)} left`}
      <div className="cap-bar"><div style={{ width: pct + "%", background: past ? "var(--butter-deep)" : "var(--sage)" }} /></div>
      <Link href="/budget">change it on Budget ›</Link>
    </div>
  );
}

/** One day's entries, biggest first. */
function DaySheet({ open, onClose, k, list, today, spend, cats }) {
  const rows = k ? list.filter((x) => x.k === k).sort((a, b) => Number(b.amount) - Number(a.amount)) : [];
  return (
    <Sheet open={open} onClose={onClose} className="spx-sheet">
      {k && <>
        <div className="c-title">{format(fromKey(k), "EEEE d MMMM")}<small>{k === today ? "today" : ""}</small></div>
        <div className="spx-sh-big">{fmt(sumOf(rows))}<small>{rows.length} {rows.length === 1 ? "entry" : "entries"}</small></div>
        <div className="spx-rows">{rows.length ? rows.map((x) => { const c = cats.find((y) => y.id === (spend ? x.category_id || "other" : x.goal_id)); return <Row key={x.id} x={x} label={`${c?.e || "🌀"} ${x.note || c?.name || "Other"}`} />; })
          : <div className="scrap-empty">a quiet day 🌷</div>}</div>
        <button type="button" className="ghost-btn spx-done" onClick={onClose}>done</button>
      </>}
    </Sheet>
  );
}

/* soft caps — quiet monthly ceilings per category: information, never alarms. Only until the Budget exists; after
   that a category's plan shows when you tap its line on the slip. */
function SoftCaps({ entries, today }) {
  const { supabase, categories, toast, budgetReady } = useDuo();
  const [open, setOpen] = useState(false);
  if (budgetReady) return null;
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
