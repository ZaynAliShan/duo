"use client";
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { format } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Sheet from "@/components/Sheet";
import { acctEmoji } from "@/components/AccountForm";
import TagSheet from "@/components/TagSheet";
import CardFace, { CardDefs, cardTitle } from "@/components/BudgetCard";
import { fetchAll } from "@/lib/queries/all";
import { fmt, fmtShort, dayKey, todayKey, fromKey, coupleNoonISO } from "@/lib/format";
import { CAT_COLORS } from "@/lib/palette";
import { trackedOf, fetchMoney } from "@/lib/queries/money";
import { balanceOf, paidFromPartnerCard } from "@/lib/balance";
import { monthOf, shiftMonth, planFor, cameIn, spentBy, savedBy, picture, paceOf, perDay, suggestionsFor, labelFit, budgetCards, monthsFor, untagged, ceilingFor, roomFor, paidOut } from "@/lib/budget";

const KEYS = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "00", "0", "⌫"];
/** one key on an amount: whole rupees, at most 10 digits, never a leading zero */
const press = (amt, k) => (k === "⌫" ? amt.slice(0, -1) : (amt + k).slice(0, 10)).replace(/^0+/, "");
const laptop = () => typeof window !== "undefined" && matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)").matches;
const wide = () => typeof window !== "undefined" && matchMedia("(min-width:900px)").matches;
const calm = () => typeof window !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
const monthName = (m) => format(fromKey(m), "MMMM");
const JAR_COLORS = ["#D96C52", "#7FA477", "#A48BCF", "#6FA7C7", "#F2BE4A", "#E38BA8", "#8C7A64"];
const catColor = (c, i) => CAT_COLORS[c?.name] || JAR_COLORS[i % JAR_COLORS.length];
const CARD_KEY = "duo-budget-card-v1"; // the last card looked at, on this device
const shiftDay = (k, by) => { const x = fromKey(k); x.setDate(x.getDate() + by); return format(x, "yyyy-MM-dd"); };

/** Budget 🫙 — one plan per card, cash included (../docs/plans/plan-budgeting.md §0). Your cards on top (a stack on a phone, a
 *  column on a laptop); tap one and its plan appears: "In December, Personal Account · Faysal has Rs 120,000 to
 *  plan.", then two shelves of jars that count only what was paid with that card. Tap the month to look back; a
 *  finished month is read-only. Either of you can change any card's plan; only this month can change. */
export default function BudgetPage() {
  const { supabase, couple, accounts, moneyReady, officeReady, budgetReady, tz } = useDuo();
  const today = todayKey(tz), now = monthOf(today);
  const tracked = useMemo(() => trackedOf(accounts), [accounts]);
  const trackedKey = tracked.map((a) => `${a.id}:${a.opening_on}:${a.opening_balance}`).join(",");
  const [view, setView] = useState(now);
  const since = [view, shiftMonth(now, -3)].sort()[0], moneySince = [shiftMonth(view, -1), shiftMonth(now, -1)].sort()[0]; // the month before the one on show, for "came in"
  const [d, refresh, error] = useLive(["budget_months", "budget_lines", "entries", "goal_contributions", "goals", "categories", "accounts", "income", "account_moves", "statements", "office_expenses"], async () => {
    if (!couple || !budgetReady) return null;
    const none = Promise.resolve([]);
    const [months, lines, entries, contribs, goals, income, moves, money, sts] = await Promise.all([
      fetchAll(() => supabase.from("budget_months").select("*").eq("couple_id", couple.id).order("month").order("account_id")),
      fetchAll(() => supabase.from("budget_lines").select("*").eq("couple_id", couple.id).order("month").order("id")),
      // a day is the couple's day: start a day early, then keep only the right ones
      fetchAll(() => supabase.from("entries").select("id,user_id,kind,amount,category_id,account_id,note,happened_at").eq("couple_id", couple.id).eq("kind", "expense")
        .gte("happened_at", coupleNoonISO(shiftDay(since, -1), tz)).order("happened_at").order("id")),
      fetchAll(() => supabase.from("goal_contributions").select("id,goal_id,amount,account_id,created_at").eq("couple_id", couple.id).order("created_at").order("id")),
      supabase.from("goals").select("*").eq("couple_id", couple.id).order("sort").order("created_at"),
      moneyReady ? fetchAll(() => supabase.from("income").select("id,account_id,amount,received_on").eq("couple_id", couple.id).gte("received_on", moneySince).order("received_on").order("id")) : none,
      moneyReady ? fetchAll(() => supabase.from("account_moves").select("id,kind,from_account,to_account,amount,moved_on,statement_id").eq("couple_id", couple.id).gte("moved_on", moneySince).order("moved_on").order("id")) : none,
      // what's in each card that keeps a balance (the ceiling for its money to plan)
      moneyReady && tracked.length ? fetchMoney(supabase, couple, tracked, { tz, month: now.slice(0, 7), officeReady }) : Promise.resolve(null),
      // entries a statement called "the same one" as a partner's card payment (never asked to tag — lib/balance.js)
      moneyReady ? fetchAll(() => supabase.from("statements").select("id,ignored").eq("couple_id", couple.id).order("id")).catch(() => []) : none,
    ]);
    const balances = {}, outNow = {}; // outNow: Office and moves out of each card this month (added back to its ceiling)
    if (money) for (const a of tracked) { balances[a.id] = balanceOf(a, money)?.amount ?? null; outNow[a.id] = paidOut(now, money, a.id).total; }
    return {
      months, lines, goals: must(goals), income, moves, balances, outNow, statements: money?.statements || null,
      paidByPartner: [...paidFromPartnerCard(sts || [])],
      entries: entries.map((e) => ({ ...e, k: dayKey(e.happened_at, tz) })).filter((e) => e.k >= since),
      contribs: contribs.map((c) => ({ ...c, k: dayKey(c.created_at, tz) })),
    };
  }, [tz, since, moneySince, moneyReady, budgetReady, officeReady, trackedKey], "budget");

  if (!budgetReady || !d) {
    return (<><h2 className="pane-title">Budget 🫙</h2>
      {error ? <LoadError error={error} onRetry={refresh} what="the plans" /> : budgetReady ? <PageWait what="the plans" /> : <div className="scrap-empty" aria-live="polite">the budget is on its way 💛</div>}</>);
  }
  return (<><h2 className="pane-title">Budget 🫙</h2>
    <LoadError error={error} onRetry={refresh} what="the latest" />
    <Plans d={d} today={today} view={view} setView={setView} refresh={refresh} /></>);
}

function Plans({ d, today, view, setView, refresh }) {
  const { supabase, me, accounts, categories, nameOf, toast, tz } = useDuo();
  const now = monthOf(today), past = view < now;
  const cards = useMemo(() => budgetCards(accounts, me?.id), [accounts, me?.id]);
  const [cardId, setCardId] = useState(null);
  const [sheet, setSheet] = useState(null); // { t: 'total' | 'months' | 'tag' } | { t: 'line', kind, id, key }
  // first visit: the first card in your wallet; after that, the last one you looked at on this device
  useEffect(() => {
    if (!cards.length) return;
    if (cardId && cards.some((c) => c.id === cardId)) return;
    let kept = null; try { kept = localStorage.getItem(CARD_KEY); } catch {}
    setCardId(cards.some((c) => c.id === kept) ? kept : cards[0].id);
  }, [cards, cardId]);
  const pickCard = (id) => { setCardId(id); try { localStorage.setItem(CARD_KEY, id); } catch {} };
  const card = cards.find((c) => c.id === cardId) || null;

  const data = useMemo(() => ({ months: d.months, lines: d.lines, categories, goals: d.goals }), [d, categories]);
  const totals = useMemo(() => Object.fromEntries(cards.map((c) => [c.id, planFor(c.id, view, data, today, tz).total])), [cards, view, data, today, tz]);
  const all = useMemo(() => {
    if (!card) return null;
    const plan = planFor(card.id, view, data, today, tz), last = planFor(card.id, shiftMonth(view, -1), data, today, tz);
    const pic = picture(plan, spentBy(view, d.entries, card.id), savedBy(view, d.contribs, card.id), categories);
    const pace = paceOf(today, view), rows = { income: d.income, moves: d.moves, statements: d.statements };
    return { plan, last, pic, pace, per: perDay(pic, pace), came: cameIn(view, rows, card.id), cameLast: cameIn(shiftMonth(view, -1), rows, card.id) };
  }, [card, view, data, d, categories, today, tz]);

  const run = useCallback(async (fn, args, ok) => {
    const { error } = await supabase.rpc(fn, { p_account: card.id, p_month: now, ...args });
    if (error) { toast("couldn't save that — " + error.message); return false; }
    if (ok) toast(ok);
    refresh();
    return true;
  }, [supabase, card?.id, now, refresh, toast]);

  if (!cards.length) return <div className="scrap-empty">no cards yet — add your cash or a card in Us → Settings 💛</div>;
  if (!card || !all) return <div className="scrap-empty" aria-live="polite">getting the cards out… 💛</div>;
  const { plan, last, pic, pace, per, came, cameLast } = all;
  const owner = nameOf(card.owner_id);
  const balance = d.balances?.[card.id] ?? null;
  const ceiling = ceilingFor(card, balance, spentBy(now, d.entries, card.id).total + (d.outNow?.[card.id] || 0));
  const unknownBalance = card.kind !== "cash" && balance == null;
  const finished = () => toast(`${monthName(view)} is finished — it can't change now 💛`);

  // the shelves: this month shows every live category and every jar that isn't full (planned or not); a finished
  // month shows what was planned and what was spent
  const spentNow = spentBy(view, d.entries, card.id).byCategory, savedNow = savedBy(view, d.contribs, card.id).byGoal;
  const cats = categories.filter((c) => !c.archived);
  const every = (past
    ? [...pic.everyday, ...cats.filter((c) => !pic.everyday.some((l) => l.id === c.id) && spentNow[c.id]).map((c) => ({ key: "category:" + c.id, kind: "category", id: c.id, name: c.name, emoji: c.emoji, plan: 0, done: Number(spentNow[c.id]) }))]
    : [...cats.map((c) => pic.everyday.find((l) => l.id === c.id) || { key: "category:" + c.id, kind: "category", id: c.id, name: c.name, emoji: c.emoji, plan: 0, done: Number(spentNow[c.id] || 0) }),
      ...pic.everyday.filter((l) => !cats.some((c) => c.id === l.id))]
  ).map((l) => ({ ...l, color: catColor(categories.find((c) => c.id === l.id), Math.max(0, cats.findIndex((c) => c.id === l.id))) }));
  const open = d.goals.filter((g) => !g.completed_at);
  const saves = (past ? pic.savings : [...open.map((g) => pic.savings.find((l) => l.id === g.id) || { key: "goal:" + g.id, kind: "goal", id: g.id, name: g.name, emoji: g.emoji, plan: 0, done: Number(savedNow[g.id] || 0) }), ...pic.savings.filter((l) => !open.some((g) => g.id === l.id))])
    .map((l) => ({ ...l, color: "var(--bud-save)" }));
  const scale = Math.max(pic.total || 0, pic.planned, 1);
  const words = [...every, ...saves].map(jarWords);
  const fit = labelFit([...words.map((w) => w.amt), Math.max(0, pic.unplanned || 0)].filter((x) => x != null), words.map((w) => w.of).filter(Boolean));
  const tapJar = (l) => (past ? finished() : setSheet({ t: "line", kind: l.kind, id: l.id, key: l.key }));

  // your partner's statement said "the same one" for some of these: paid from their card, so not asked about (8 Dec)
  const ut = past ? { total: 0, rows: [] } : untagged(view, (d.entries || []).filter((e) => !(d.paidByPartner || []).includes(e.id)));
  const mineUt = ut.rows.filter((e) => e.user_id === me.id), theirsUt = ut.rows.filter((e) => e.user_id !== me.id);
  const tracked = trackedOf(accounts).length > 0;

  return (
    <div className="bud">
      <CardDefs />
      <div className="bud-lay">
        <Deck cards={cards} front={card.id} onPick={pickCard} totals={totals} nameOf={nameOf} />
        <div className="bud-main">
          <p className="bud-sent">In{" "}
            <button className="say-w" onClick={() => setSheet({ t: "months" })} aria-label={`${monthName(view)} — pick another month`}>{monthName(view)}</button>,{" "}
            {cardTitle(card, owner)} {past ? "had" : "has"}{" "}
            {past ? <b className="bud-num">{plan.total == null ? "nothing set" : fmt(plan.total)}</b>
              : <button className={"say-w" + (plan.total == null ? " empty" : "")} onClick={() => setSheet({ t: "total" })} aria-label={plan.total == null ? "set the money to plan" : `${fmt(plan.total)} to plan — change`}>
                  {plan.total == null ? "…" : <span className="num">{fmt(plan.total)}</span>}</button>}{" "}
            to plan.</p>
          {past ? (
            <>
              <p className="bud-stat"><b>{fmt(pic.spent)}</b> spent · <b>{fmt(pic.saved)}</b> put in jars{pic.left != null && <> · <b>{fmt(Math.max(0, pic.left))}</b> unspent at the end</>}</p>
              <div className="bud-past" role="status">📒 {monthName(view)} is finished — this is how it went. Nothing here can change.
                <button className="link-btn" onClick={() => setView(now)}>back to {monthName(now)} →</button></div>
            </>
          ) : (
            <p className="bud-stat" aria-live="polite">
              {pic.unplanned == null ? <><b>{fmt(pic.planned)}</b> planned so far · set what this card has to plan</>
                : pic.unplanned > 0 ? <><b>{fmt(pic.unplanned)}</b> not planned yet</>
                : pic.unplanned < 0 ? <span className="bud-ov">{fmt(-pic.unplanned)} more than this card has to plan</span>
                : <b>every rupee has a job ✓</b>}
              {pic.left != null && (pic.left >= 0 ? <> · <b>{fmt(pic.left)}</b> left</> : <> · <b>{fmt(-pic.left)}</b> past the money to plan</>)}
              {ceiling != null && plan.total != null && plan.total > ceiling && <> · <span className="bud-ov">more than {card.name} has now (about {fmt(ceiling)})</span></>}
              {pace.toGo > 0 && <> · {pace.toGo === 1 ? "last day" : `${pace.toGo} days to go`}</>}
              {per != null && <> · about {fmt(per)} a day for everyday things</>}
            </p>
          )}
          {/* what came into this card the month before (Zain, 5 Dec): income on it + money moved in from your other cards */}
          {card.kind !== "cash" && cameLast?.total > 0 && <p className="bud-came">⬇ <b>{fmt(cameLast.total)}</b> came into this card in {monthName(shiftMonth(view, -1))}{tracked && <> · <Link href="/accounts" className="link-btn">Wallet ›</Link></>}</p>}
          {mineUt.length > 0 && <button className="bud-untag" onClick={() => setSheet({ t: "tag" })}>🏷 <b>{fmt(mineUt.reduce((s, e) => s + Number(e.amount), 0))}</b> you spent this month has no card — tap to tag {mineUt.length === 1 ? "it" : "them"}</button>}
          {!mineUt.length && theirsUt.length > 0 && <p className="bud-untag quiet">🏷 {fmt(theirsUt.reduce((s, e) => s + Number(e.amount), 0))} of {nameOf(theirsUt[0].user_id)}'s spending this month has no card yet — only they can tag it</p>}

          <Shelf title="Everyday" sum={pic.everydayPlanned} note={`${card.kind === "cash" ? "paid in this cash" : "paid with this card"} — a jar empties as you spend`}
            items={[
              ...every.map((l) => ({ el: <Jar key={l.key} l={l} scale={scale} fit={fit} past={past} onTap={() => tapJar(l)} /> })),
              ...(!past ? [{ el: <button key="new" type="button" className="bj bj-new" onClick={() => setSheet({ t: "newjar" })} aria-label="add a new everyday jar"><span className="bj-glass"><JarSvg dash emoji="＋" h={100} /></span><span className="bj-lab"><span className="bj-n">New jar</span></span></button> }] : []),
            ]} />
          <Shelf title="Savings" sum={pic.savings.reduce((s, l) => s + l.plan, 0)} note={`fills with money put in from ${card.kind === "cash" ? "this cash" : "this card"}`}
            items={[
              ...saves.map((l) => ({ el: <Jar key={l.key} l={l} scale={scale} fit={fit} save past={past} onTap={() => tapJar(l)} /> })),
              ...(!past && pic.unplanned > 0 ? [{ el: <Jar key="un" l={{ key: "un", name: "Not planned", emoji: "💰", plan: pic.unplanned, done: 0 }} free scale={scale} fit={fit} onTap={() => setSheet({ t: "total" })} /> }] : []),
              ...(!past ? [{ el: <Link key="new" href="/goals" className="bj bj-new" aria-label="start a new savings jar on Goals"><span className="bj-glass"><JarSvg dash emoji="＋" h={100} /></span><span className="bj-lab"><span className="bj-n">New jar</span></span></Link> }] : []),
            ]} />

          {came && came.total > 0 && pic.total ? (
            <div className="settings-card bud-inc">
              <span className="bud-inc-e" aria-hidden="true">💼</span>
              <span className="bud-inc-t"><b>{fmt(came.total)}</b> of {fmt(pic.total)} has come in{past ? "" : " so far"}
                <span className="cap-bar"><span style={{ width: Math.min(100, (came.total / pic.total) * 100) + "%" }} /></span></span>
              {tracked && <Link href="/accounts" className="link-btn">Wallet ›</Link>}
            </div>
          ) : null}
        </div>
      </div>

      <TotalSheet open={sheet?.t === "total"} onClose={() => setSheet(null)} month={now} title={cardTitle(card, owner)} plan={plan} last={last} came={came} cameLast={cameLast}
        card={card} ceiling={ceiling} balance={balance} unknown={unknownBalance} planned={pic.planned}
        onSave={(v) => run("budget_set_total", { p_total: v }).then((ok) => ok && setSheet(null))} />
      <LineSheet open={sheet?.t === "line"} onClose={() => setSheet(null)} target={sheet?.t === "line" ? sheet : null} month={now} card={card} pic={pic} last={last} d={d}
        onNeedTotal={() => setSheet({ t: "total" })}
        onSave={(s, v) => run("budget_set_line", { p_kind: s.kind, p_id: s.id, p_amount: v }).then((ok) => ok && setSheet(null))} onRenamed={refresh} />
      <MonthSheet open={sheet?.t === "months"} onClose={() => setSheet(null)} months={monthsFor(card.id, d.months, today)} view={view} now={now} title={cardTitle(card, owner)}
        onPick={(m) => { setView(m); setSheet(null); }} />
      <TagSheet open={sheet?.t === "tag"} onClose={() => setSheet(null)} rows={mineUt} onDone={refresh} />
      <NewJarSheet open={sheet?.t === "newjar"} onClose={() => setSheet(null)} onMade={(c) => setSheet({ t: "line", kind: "category", id: c.id, key: "category:" + c.id })} />
    </div>
  );
}

/* ---------------------------------------------------------------------------
   The cards. A phone stacks them like the Wallet (the one you're on in front, the rest showing a strip); tapping
   one behind flicks the front card off to the side and in at the back while the tapped one drops into the front.
   A laptop stands them in a column and slides the chosen one out a little. On arriving they're dealt out of one
   pile. Only transform moves; "reduce motion" skips all of it.
   --------------------------------------------------------------------------- */
function Deck({ cards, front, onPick, totals, nameOf }) {
  const box = useRef(null), els = useRef({}), prev = useRef(null), dealt = useRef(false);
  const [w, setW] = useState(0);
  const [desk, setDesk] = useState(false);
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => { setW(Math.round(e.contentRect.width)); setDesk(wide()); });
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const h = w / 1.586, strip = Math.round(w * 0.14), gap = 14;
  // where each card sits: a phone's stack is back → front (the one after the front sits closest behind it)
  const order = desk ? cards : [...cards.filter((c) => c.id !== front).reverse(), cards.find((c) => c.id === front)].filter(Boolean);
  const pos = {};
  order.forEach((c, i) => { pos[c.id] = { top: desk ? i * (h + gap) : i * strip, z: desk ? order.length - i : i + 1 }; });
  const height = order.length ? (desk ? (order.length - 1) * (h + gap) + h : (order.length - 1) * strip + h) : 0;
  const restOf = (id) => (desk && id === front ? "translateX(12px)" : "none");

  useLayoutEffect(() => {
    if (!w) return;
    const was = prev.current;
    prev.current = { pos, front, desk };
    if (calm()) { dealt.current = true; return; }
    // arriving: dealt out of one pile (where the front card sits on a phone, the top of the column on a laptop)
    if (!dealt.current) {
      dealt.current = true;
      const pile = desk ? 0 : pos[front]?.top ?? 0;
      order.forEach((c, i) => {
        const el = els.current[c.id]; if (!el) return;
        const dy = pile - pos[c.id].top, step = desk ? i : order.length - 1 - i;
        el.animate([{ transform: `translateY(${dy}px) scale(.97)` }, { transform: `translateY(${dy}px) scale(.97)`, offset: 0.12 }, { transform: restOf(c.id) }],
          { duration: 620, delay: step * 90, easing: "cubic-bezier(.34,1.35,.5,1)", fill: "backwards" });
      });
      return;
    }
    if (!was || was.front === front || was.desk !== desk) return;
    if (desk) {
      els.current[front]?.animate([{ transform: "none" }, { transform: "translateX(18px) scale(1.03)", offset: 0.6 }, { transform: "translateX(12px)" }], { duration: 420, easing: "cubic-bezier(.3,.7,.2,1)" });
      els.current[was.front]?.animate([{ transform: "translateX(12px)" }, { transform: "none" }], { duration: 300, easing: "ease-out" });
      return;
    }
    // the flick
    order.forEach((c) => {
      const el = els.current[c.id]; if (!el || !was.pos[c.id]) return;
      const dy = was.pos[c.id].top - pos[c.id].top, T = (s = "") => `translateY(${dy}px) ${s}`;
      const kf = c.id === was.front ? [{ transform: T() }, { transform: `translate(115%, ${dy}px) rotate(14deg)`, offset: 0.38 }, { transform: "translate(115%, 0) rotate(14deg)", offset: 0.55 }, { transform: "none" }]
        : c.id === front ? [{ transform: T() }, { transform: T("scale(1.03)"), offset: 0.3 }, { transform: "none" }]
        : [{ transform: T() }, { transform: T(), offset: 0.25 }, { transform: "none" }];
      el.animate(kf, { duration: 760, easing: "cubic-bezier(.4,0,.2,1)" });
    });
  }, [front, w, desk]);

  const nudge = (id) => { if (calm()) return; const r = restOf(id); els.current[id]?.animate([{ transform: r }, { transform: `${r === "none" ? "" : r} translateY(-6px)` }, { transform: r }], { duration: 300 }); };
  return (
    <div className={"bud-cards" + (desk ? " bud-col" : "")} ref={box} style={{ height }} role="group" aria-label="the cards — tap one to see its plan">
      {w > 0 && order.map((c) => (
        <button key={c.id} type="button" ref={(el) => { els.current[c.id] = el; }}
          className={"bcard" + (c.id === front ? (desk ? " sel" : " front") : "")} aria-current={c.id === front || undefined}
          style={{ top: pos[c.id].top, zIndex: pos[c.id].z, transform: restOf(c.id) }}
          aria-label={`${cardTitle(c, nameOf(c.owner_id))}: ${totals[c.id] == null ? "no plan yet" : fmt(totals[c.id]) + " to plan"}${c.id === front ? "" : " — show its plan"}`}
          onClick={() => (c.id === front ? nudge(c.id) : onPick(c.id))}>
          <CardFace a={c} total={totals[c.id]} ownerName={nameOf(c.owner_id)} index={cards.filter((x) => (x.kind === "cash") === (c.kind === "cash")).indexOf(c)} />
        </button>
      ))}
    </div>
  );
}

/** a jar's three one-line rows: the name, the big amount, and a small line */
function jarWords(l) {
  if (!l.plan) return { amt: l.done || null, of: l.done ? ["spent", l.done] : null };
  if (l.kind === "goal") return { amt: l.done, of: ["saved of", l.plan] };
  if (l.done > l.plan) return { amt: l.done - l.plan, of: ["past its", l.plan] };
  return { amt: l.plan - l.done, of: ["left of", l.plan] };
}
const amtText = (x, fit) => (fit.amt === "short" ? "Rs " + fmtShort(x) : fmt(x));
const ofText = ([w, x], fit) => `${w} ${fit.of === "short" ? fmtShort(x) : Math.round(x).toLocaleString("en-PK")}`;

/** A shelf: jars in rows, as many to a row as fit at 96 px or more (three on a phone), each row on its own plank. */
function Shelf({ title, sum, items, note }) {
  const ref = useRef(null);
  const [per, setPer] = useState(3);
  useLayoutEffect(() => {
    const el = ref.current; if (!el) return;
    const ro = new ResizeObserver(([e]) => setPer(Math.max(3, Math.min(8, Math.floor(e.contentRect.width / 104)))));
    ro.observe(el); return () => ro.disconnect();
  }, []);
  const rows = [];
  for (let i = 0; i < items.length; i += per) rows.push(items.slice(i, i + per));
  return (
    <section className="bud-sec" aria-label={title}>
      <div className="bud-sh"><span>{title}</span><b>{fmt(sum)} planned</b></div>
      <div className="settings-card bud-box" ref={ref}>
        {rows.length ? rows.map((r, i) => <div className="bud-shelf" key={i} style={{ gridTemplateColumns: `repeat(${per}, minmax(0,1fr))` }}>{r.map((x) => x.el)}</div>)
          : <div className="scrap-empty">nothing here that month</div>}
        <p className="bud-key">{note}</p>
      </div>
    </section>
  );
}

function Jar({ l, scale, fit, save = false, free = false, past = false, onTap }) {
  const h = 100; // every jar the same size: how full it is tells the story
  const w = jarWords(l), over = !save && !free && l.plan > 0 && l.done > l.plan;
  const level = free ? 1 : !l.plan ? 0 : save ? l.done / l.plan : Math.max(0, l.plan - l.done) / l.plan;
  const said = free ? `${fmt(l.plan)} not planned yet — set the money to plan`
    : !l.plan ? `${l.name}: no plan${l.done ? `, ${fmt(l.done)} spent` : ""}${past ? "" : " — plan it"}`
    : save ? `${l.name}: ${fmt(l.done)} saved of ${fmt(l.plan)}${past ? "" : " — change the plan"}`
    : over ? `${l.name}: ${fmt(l.done - l.plan)} past its plan of ${fmt(l.plan)}${past ? "" : " — change the plan"}`
    : `${l.name}: ${fmt(l.plan - l.done)} ${past ? "unspent" : "left"} of ${fmt(l.plan)}${past ? "" : " — change the plan"}`;
  return (
    <button className="bj" onClick={onTap} aria-label={said}>
      <span className="bj-glass"><JarSvg h={h} level={level} hatch={free} emoji={l.emoji} color={l.color} lid={save ? "var(--butter-deep)" : null} /></span>
      <span className="bj-lab">
        <span className="bj-n">{l.name}</span>
        {free ? <><b className={fit.amt === "tight" ? "tight" : ""}>{amtText(l.plan, fit)}</b><small>free</small></>
          : !l.plan ? <>{l.done ? <small>{ofText(["spent", l.done], fit)}</small> : null}{!past && <span className="bj-add">＋ plan</span>}</>
          : <><b className={(fit.amt === "tight" ? "tight " : "") + (over ? "bud-ov" : "")}>{amtText(w.amt, fit)}</b><small>{ofText(past && w.of[0] === "left of" ? ["unspent of", w.of[1]] : w.of, fit)}</small></>}
      </span>
    </button>
  );
}

let jarSeq = 0;
function JarSvg({ h, level = 0, dash = false, hatch = false, emoji, color, lid }) {
  const [id] = useState(() => "bj" + ++jarSeq);
  const W = 78, top = 13, bh = h - top - 2, y = top + bh * (1 - Math.max(0, Math.min(1, level)));
  return (
    <svg width={W} height={h} viewBox={`0 0 ${W} ${h}`} aria-hidden="true">
      <defs>
        <clipPath id={id}><rect x="7" y={top} width={W - 14} height={bh} rx="15" /></clipPath>
        <pattern id={id + "h"} width="8" height="8" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><rect width="8" height="8" fill="var(--chip)" /><rect width="2" height="8" fill="var(--bud-hatch)" /></pattern>
      </defs>
      <rect x="7" y={top} width={W - 14} height={bh} rx="15" fill={dash ? "none" : "var(--card)"} stroke="var(--ink-soft)" strokeOpacity=".45" strokeWidth="2" strokeDasharray={dash ? "5 5" : undefined} />
      {!dash && <>
        <g clipPath={`url(#${id})`}>
          <rect className="bj-fill" x="7" y={y} width={W - 14} height={h} fill={hatch ? `url(#${id}h)` : color} opacity={hatch ? 1 : 0.85} />
          <rect className="bj-fill" x="7" y={y} width={W - 14} height="3" fill="#fff" opacity=".35" />
        </g>
        <rect x="15" y={top + 10} width="4" height={Math.max(8, bh - 34)} rx="2" fill="#fff" opacity=".45" />
        <rect x="20" y="2" width={W - 40} height="11" rx="4" fill={lid || "color-mix(in srgb, var(--ink-soft) 45%, var(--card))"} />
      </>}
      <text x={W / 2} y={top + bh / 2 + 8} textAnchor="middle" fontSize="22">{emoji}</text>
    </svg>
  );
}

/** The amount, typed: number keys on a phone, the keyboard on a laptop (Enter saves). */
function useAmount(open, initial, onEnter) {
  const [amt, setAmt] = useState("");
  const [desk, setDesk] = useState(false);
  useEffect(() => { setDesk(laptop()); }, []); // known before any sheet opens, so a laptop never flashes the keys
  useEffect(() => { if (open) setAmt(initial ? String(Math.round(initial)) : ""); }, [open]);
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      const t = e.target; if (t && (t.tagName === "INPUT" || t.tagName === "TEXTAREA" || t.isContentEditable)) return;
      if (/^\d$/.test(e.key)) { e.preventDefault(); setAmt((a) => press(a, e.key)); }
      else if (e.key === "Backspace") { e.preventDefault(); setAmt((a) => press(a, "⌫")); }
      else if (e.key === "Enter" && t?.tagName !== "BUTTON") { e.preventDefault(); onEnter?.(); }
    };
    addEventListener("keydown", onKey); return () => removeEventListener("keydown", onKey);
  }, [open, onEnter]);
  const keys = desk ? <p className="bud-typ">type the amount · Enter saves</p> : (
    <div className="keys">{KEYS.map((k) => <button key={k} type="button" className={k === "00" || k === "⌫" ? "soft" : ""} aria-label={k === "⌫" ? "delete the last digit" : k} onClick={() => setAmt((a) => press(a, k))}>{k}</button>)}</div>
  );
  return [amt, setAmt, keys];
}

function Picks({ picks, setAmt }) {
  if (!picks.length) return null;
  return <div className="bud-picks">{picks.map((p) => (
    <button key={p.label} type="button" className="bud-pk" onClick={() => setAmt(String(Math.round(p.amount)))}><span>{p.label}</span><b>{fmt(p.amount)}</b></button>))}</div>;
}

function TotalSheet({ open, onClose, month, title, plan, last, came, cameLast, card, ceiling, balance, unknown, planned, onSave }) {
  const { me, nameOf } = useDuo();
  // only the card's owner can keep a balance for it: the partner is told who can
  const keeper = card?.owner_id && card.owner_id !== me?.id ? `${nameOf(card.owner_id)} can keep` : "keep";
  const [busy, setBusy] = useState(false);
  const saveRef = useRef(null);
  const [amt, setAmt, keys] = useAmount(open, plan.total, () => saveRef.current?.());
  const prevName = monthName(shiftMonth(month, -1));
  const picks = [];
  if (cameLast?.total > 0) picks.push({ label: `came in during ${prevName}`, amount: Math.floor(cameLast.total) });
  if (came?.total > 0) picks.push({ label: "came in so far this month", amount: Math.floor(came.total) });
  if (last.total && last.total !== plan.total) picks.push({ label: `same as ${prevName}'s plan`, amount: last.total });
  if (ceiling != null) picks.unshift({ label: `all of it — what ${card.name} has`, amount: ceiling });
  const fits = picks.filter((p) => (ceiling == null || p.amount <= ceiling) && p.amount >= planned);
  const n = Number(amt || 0);
  const tooMuch = ceiling != null && n > ceiling, tooLittle = !!amt && n < planned;
  const ok = !!amt && !tooMuch && !tooLittle;
  saveRef.current = async () => { if (busy || !ok) return; setBusy(true); await onSave(n); setBusy(false); };
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet bud-sheet">
      <p className="say">In {monthName(month)}, {title} has <span className={"say-w on" + (amt ? "" : " empty")}><span className="num">{amt ? fmt(n) : "Rs …"}</span></span> to plan.</p>
      <p className={"say-hint" + (tooMuch || tooLittle ? " bud-warn" : "")} aria-live="polite">
        {tooMuch ? `that's more than ${card.name} has — about ${fmt(ceiling)} (what's in it now, plus what it already paid or moved out this month)`
          : tooLittle ? `this card's jars already hold ${fmt(planned)} — lower a jar first`
          : ceiling != null ? `${card.name} ${balance < 0 ? `is about ${fmt(-balance)} below zero now` : `has about ${fmt(balance)} in it now`}${ceiling > 0 && ceiling > Math.floor(balance) ? `, and has paid or moved out ${fmt(ceiling - Math.floor(balance))} this month` : ""}`
          : unknown ? `Duo doesn't know what's in ${card.name} — ${keeper} a balance for it on the Wallet to keep this in step`
          : fits.length ? "to start from" : ""}</p>
      <Picks picks={fits} setAmt={setAmt} />
      {keys}
      <div className="sheet-foot">
        <button className="save-btn" disabled={busy || !ok} onClick={() => saveRef.current()}>{busy ? "saving…" : tooMuch ? "more than it has ↑" : tooLittle ? "less than the jars hold ↑" : "Save 💛"}</button>
      </div>
    </Sheet>
  );
}

function LineSheet({ open, onClose, target, month, card, pic, last, d, onSave, onRenamed, onNeedTotal }) {
  const { categories, couple, tz } = useDuo();
  const [busy, setBusy] = useState(false);
  const saveRef = useRef(null);
  const line = target ? [...pic.everyday, ...pic.savings].find((l) => l.key === target.key) : null;
  const goal = target?.kind === "goal" ? d.goals.find((g) => g.id === target.id) : null;
  const cat = target?.kind === "category" ? categories.find((c) => c.id === target.id) : null;
  const name = line?.name || cat?.name || goal?.name || "this", emoji = line?.emoji || cat?.emoji || goal?.emoji || "";
  const [amt, setAmt, keys] = useAmount(open, line?.amount, () => saveRef.current?.());
  const prevName = monthName(shiftMonth(month, -1));

  const picks = useMemo(() => {
    if (!target) return [];
    const started = monthOf(dayKey(couple.created_at, tz));
    const months = [1, 2, 3].map((i) => shiftMonth(month, -i)).filter((m) => m >= started);
    const past = months.map((m) => (target.kind === "goal" ? savedBy(m, d.contribs, card.id).byGoal[target.id] : spentBy(m, d.entries, card.id).byCategory[target.id]) || 0);
    const lastLine = last.lines.find((l) => l.key === target.key);
    const savedSoFar = goal ? d.contribs.filter((c) => c.goal_id === goal.id && c.k < month).reduce((s, c) => s + Number(c.amount), 0) : 0;
    const label = { "last-plan": `${prevName}'s plan`, "last-month": target.kind === "goal" ? `put in during ${prevName}` : `spent in ${prevName}`, usual: `your usual (${past.length} months)`,
      need: goal?.target_date ? `to reach it by ${format(fromKey(goal.target_date), "MMMM")}` : "" };
    return suggestionsFor(month, { lastPlan: lastLine?.amount, past, goal, savedSoFar }).map((s) => ({ label: label[s.key], amount: s.amount }));
  }, [target?.key, card.id, d, last, month]);

  const room = target ? roomFor(pic, target.key) : null;
  const n = Number(amt || 0);
  const noTotal = pic.total == null, tooMuch = room != null && n > room;
  const ok = !!amt && !noTotal && !tooMuch;
  saveRef.current = async () => { if (busy || !ok || !target) return; setBusy(true); await onSave(target, n); setBusy(false); };
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet bud-sheet">
      <p className="say"><span className={"say-w on" + (amt ? "" : " empty")}><span className="num">{amt ? fmt(n) : "Rs …"}</span></span> for {emoji} {name} in {monthName(month)}.</p>
      <p className="say-hint">from {card.kind === "cash" ? "this cash" : `${acctEmoji(card)} ${card.name}`}</p>
      {target && <Rename kind={target.kind} id={target.id} name={name} onDone={onRenamed} />}
      {line && line.moved !== 0 && <p className="say-hint">this month it also {line.moved > 0 ? "got" : "gave"} {fmt(Math.abs(line.moved))} from a cover</p>}
      {noTotal ? <p className="say-hint bud-warn">first, how much does this card have to plan? <button type="button" className="link-btn" onClick={onNeedTotal}>set it →</button></p>
        : <p className={"say-hint" + (tooMuch ? " bud-warn" : "")} aria-live="polite">{tooMuch ? `that's more than this card has left to plan — ${fmt(room)}` : `${fmt(room)} left to plan on this card`}</p>}
      <Picks picks={noTotal ? [] : picks.filter((p) => room == null || p.amount <= room)} setAmt={setAmt} />
      {keys}
      <div className="sheet-foot">
        <button className="save-btn" disabled={busy || !ok} onClick={() => saveRef.current()}>{busy ? "saving…" : noTotal ? "set the money to plan first" : tooMuch ? "more than is left ↑" : "Save 💛"}</button>
        {line && <button type="button" className="link-btn bud-small" onClick={() => { setBusy(true); onSave(target, 0).finally(() => setBusy(false)); }}>take it out of the plan</button>}
      </div>
    </Sheet>
  );
}

function MonthSheet({ open, onClose, months, view, now, title, onPick }) {
  return (
    <Sheet open={open} onClose={onClose} className="bud-sheet">
      <div className="c-title">Which month?<small>{title}</small></div>
      <div className="bud-cards-list" role="radiogroup" aria-label="the month to show">
        {months.map((m) => (
          <button key={m} type="button" role="radio" aria-checked={m === view} className={"bud-card" + (m === view ? " on" : "")} onClick={() => onPick(m)}>
            <span className="bud-card-n">{format(fromKey(m), m.slice(0, 4) === now.slice(0, 4) ? "MMMM" : "MMMM yyyy")}<small>{m === now ? "this month · you can change it" : "finished · how it went"}</small></span>
            {m === view && <span aria-hidden="true">✓</span>}
          </button>))}
        {months.length === 1 && <p className="say-hint">earlier months show up here once this card has had a plan</p>}
      </div>
    </Sheet>
  );
}

/** Your expenses this month that don't say what paid: one tap each puts them on a card (only your own cards). */
/** Renaming a jar renames what it stands for — a category (everyday) or a savings jar — everywhere in Duo,
 *  on every card. Either of you can, as on Us → Settings. */
function Rename({ kind, id, name, onDone }) {
  const { supabase, reload, toast } = useDuo();
  const [on, setOn] = useState(false);
  const [v, setV] = useState(name);
  useEffect(() => { setOn(false); setV(name); }, [id, name]);
  const max = kind === "goal" ? 30 : 20;
  async function save() {
    const t = v.trim().replace(/\s+/g, " ").slice(0, max);
    if (!t || t === name) { setOn(false); return; }
    const { error } = await supabase.from(kind === "goal" ? "goals" : "categories").update({ name: t }).eq("id", id);
    if (error) { toast("couldn't rename it — " + error.message); return; }
    setOn(false); toast(`renamed to ${t} 💛`); await reload(); onDone?.();
  }
  if (!on) return <button type="button" className="say-note" onClick={() => setOn(true)}>✎ rename this jar</button>;
  return (
    <div className="bud-rename">
      <input className="note-input" autoFocus maxLength={max} value={v} aria-label="the jar's new name" onChange={(e) => setV(e.target.value)}
        onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") save(); if (e.key === "Escape") setOn(false); }} />
      <button type="button" className="pick on" onClick={save}>save name</button>
      <small>{kind === "goal" ? "renames the savings jar everywhere" : "renames it everywhere in Duo — every card, Spending, the feed"}</small>
    </div>
  );
}

const NEW_EMOJIS = ["☕", "🏠", "💊", "👗", "📚", "⛽", "📱", "🐱", "🎓", "🧴", "🍰", "🌀"];
/** A new everyday jar is a new category: it appears on every card's shelf (and on Spending), then you plan it. */
function NewJarSheet({ open, onClose, onMade }) {
  const { supabase, couple, categories, reload, toast } = useDuo();
  const [name, setName] = useState(""); const [emoji, setEmoji] = useState("☕"); const [busy, setBusy] = useState(false);
  useEffect(() => { if (open) { setName(""); setEmoji("☕"); } }, [open]);
  const t = name.trim().replace(/\s+/g, " ").slice(0, 20);
  const taken = !!t && categories.some((c) => !c.archived && c.name.trim().toLowerCase() === t.toLowerCase());
  async function make() {
    if (!t || taken || busy) return; setBusy(true);
    const { data, error } = await supabase.from("categories").insert({ couple_id: couple.id, name: t, emoji, color: "#EDE7DE", sort: categories.length }).select().single();
    setBusy(false);
    if (error) { toast("couldn't add that jar — " + error.message); return; }
    await reload(); toast(`${emoji} ${t} is on every card's shelf now 💛`); onMade?.(data);
  }
  return (
    <Sheet open={open} onClose={onClose} className="bud-sheet">
      <div className="c-title">A new everyday jar<small>a new kind of spending — it shows on every card, and on Spending</small></div>
      <input className="note-input" maxLength={20} value={name} placeholder="what's it for? (Tea, Pharmacy…)" aria-label="the jar's name"
        onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { e.stopPropagation(); if (e.key === "Enter") make(); }} />
      {taken && <div className="tiny">you already have a jar called {t}</div>}
      <div className="cs-emojis bud-emojis" role="radiogroup" aria-label="its emoji">{NEW_EMOJIS.map((e) => (
        <button key={e} type="button" role="radio" aria-checked={emoji === e} className={emoji === e ? "on" : ""} onClick={() => setEmoji(e)}>{e}</button>))}</div>
      <div className="sheet-foot"><button className="save-btn" disabled={!t || taken || busy} onClick={make}>{busy ? "adding…" : !t ? "name it ↑" : `Add ${emoji} ${t} 💛`}</button></div>
    </Sheet>
  );
}
