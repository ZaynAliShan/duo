"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addMonths, format } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import OfficeEditSheet from "@/components/OfficeEditSheet";
import DateField from "@/components/DateField";
import { Marked } from "@/components/ExpenseSentence";
import { fetchAll } from "@/lib/queries/all";
import { statementAdded } from "@/lib/latest";
import { fmt, fmtShort, todayKey, fromKey, dayKey } from "@/lib/format";
import { officeDays, officeWhole, officeCsv, parseOfficeAmount, dayName, itemIndex, suggestItems, isMisc, itemKey, itemsFor, regularsFor } from "@/lib/office";
import Sheet from "@/components/Sheet";
import Roll from "@/components/Roll";
import { PAY_COLORS, PAY_CASH, PAY_NONE } from "@/lib/palette";

const monthName = (m, today) => format(fromKey(m + "-01"), m.slice(0, 4) === today.slice(0, 4) ? "MMMM" : "MMMM yyyy");
const plural = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const sumOf = (l) => l.reduce((s, x) => s + Number(x.amount || 0), 0);

/** Office 🏢 — office money, day by day. A graph of the days that have items (tap a bar and that day opens below),
 *  then the days themselves, folded. Kept apart from household money: nothing here counts in Spending,
 *  soft caps, the recap, the feed or the streak. Only someone who has switched office on adds to it. */
const NO_OVERRIDES = new Map(); // one empty map, so the sums below aren't redone on every render

export default function OfficePage() {
  const { supabase, couple, me, partner, tz, officeReady } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error] = useLive(["office_expenses", "office_imports"], async () => {
    if (!couple) return null;
    const [rows, imports] = await Promise.all([
      fetchAll(() => supabase.from("office_expenses").select("*").eq("couple_id", couple.id).order("spent_on").order("id")),
      supabase.from("office_imports").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }),
    ]);
    return { rows, imports: must(imports) };
  }, [], "office");

  const loggers = [me, partner].filter((p) => p?.office_on);
  if (!officeReady) return <><h2 className="pane-title">Office 🏢</h2><div className="scrap-empty">Office isn't ready on this server yet 💛</div></>;
  if (!d) return (<><h2 className="pane-title">Office 🏢</h2>
    {error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <PageWait what="Office" />}</>);
  if (!loggers.length && !d.rows.length) return (
    <><h2 className="pane-title">Office 🏢</h2>
      <div className="sp-card of-off"><p className="say">Office is switched off <span aria-hidden="true">🏢</span></p>
        <p className="of-off-p">Switch on <b>“I log office expenses”</b> in <Link href="/us#settings">Us → Settings</Link> and this page keeps your office money, day by day — apart from your household spending.</p></div></>);
  return <Ledger d={d} today={today} loggers={loggers} error={error} refresh={refresh} />;
}

function Ledger({ d, today, loggers, error, refresh }) {
  const { supabase, couple, me, nameOf, accountOf, accounts, toast, regularsReady, tz } = useDuo();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [word, setWord] = useState(false);
  const [sheet, setSheet] = useState(null);        // { t: "item", key } | { t: "day", k }
  const [editing, setEditing] = useState(null);
  const [armed, setArmed] = useState(null);         // an import about to be taken out
  const iLog = !!me.office_on, both = loggers.length === 2;

  // your corrections to "↻ regular bills" (none until the table exists on this server)
  const [ov] = useLive(["office_regulars"], async () => {
    if (!couple || !regularsReady) return null;
    const { data, error: e } = await supabase.from("office_regulars").select("name_key,regular,set_by").eq("couple_id", couple.id);
    if (e) throw e;
    return { reg: new Map(data.map((r) => [r.name_key, r.regular])), by: new Map(data.map((r) => [r.name_key, r.set_by])) };
  }, [regularsReady], "office-regulars");
  const overrides = ov?.reg || NO_OVERRIDES;

  // arriving from an import (or a link) with ?d=YYYY-MM-DD: that month, with that day open
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("d");
    if (k && /^\d{4}-\d{2}-\d{2}$/.test(k)) { setMonth(k.slice(0, 7)); setSheet({ t: "day", k }); history.replaceState(null, "", window.location.pathname); } // once: a reload doesn't open it again
  }, []);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 6000); return () => clearTimeout(t); }, [armed]);

  const nowM = today.slice(0, 7), isNow = month === nowM, prevM = format(addMonths(fromKey(month + "-01"), -1), "yyyy-MM");
  const view = useMemo(() => {
    const rows = d.rows.filter((x) => x.spent_on.startsWith(month));
    const all = itemsFor(d.rows, month, overrides), regs = regularsFor(d.rows, month, overrides), regKeys = new Set(regs.map((r) => r.key));
    // one line per item on the slip (the same bill spelled with its month is one line); every Misc. is one line
    const g = new Map();
    rows.forEach((x) => {
      const k = isMisc(x.item) ? "misc" : itemKey(x.item);
      if (!g.has(k)) g.set(k, { key: k, name: isMisc(x.item) ? "Misc." : x.item.trim(), misc: isMisc(x.item), rows: [], amt: 0 });
      const it = g.get(k); it.rows.push(x); it.amt += Number(x.amount);
    });
    const lines = [...g.values()].map((l) => ({ ...l, reg: regKeys.has(l.key) })).sort((a, b) => b.amt - a.amt);
    const total = sumOf(rows), upto = isNow ? prevM + "-" + today.slice(8) : prevM + "-31";
    const prev = sumOf(d.rows.filter((x) => x.spent_on.startsWith(prevM) && x.spent_on <= upto));
    const paidBy = new Map(); rows.forEach((x) => { const k = x.account_id || "none"; paidBy.set(k, (paidBy.get(k) || 0) + Number(x.amount)); });
    return { rows, lines, all, regs, total, prev, change: total - prev, paidBy: [...paidBy].sort((a, b) => b[1] - a[1]),
      days: officeDays(rows), regTotal: sumOf(rows.filter((x) => !isMisc(x.item) && regKeys.has(itemKey(x.item)))),
      todayTotal: sumOf(d.rows.filter((x) => x.spent_on === today)), big: [...rows].sort((a, b) => Number(b.amount) - Number(a.amount)) };
  }, [d, month, today, overrides]);

  function step(n) { setMonth(format(addMonths(fromKey(month + "-01"), n), "yyyy-MM")); setSheet(null); }
  function exportCsv() {
    const csv = officeCsv(view.rows, (id) => accountOf(id)?.name || "");
    const a = document.createElement("a");
    a.href = URL.createObjectURL(new Blob([csv], { type: "text/csv;charset=utf-8" }));
    a.download = `office-${month}.csv`; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }
  async function removeImport(imp) {
    if (armed !== imp.id) { setArmed(imp.id); return; }
    setArmed(null);
    const { error: e } = await supabase.from("office_imports").delete().eq("id", imp.id);
    if (e) toast("couldn't take it out — " + e.message); else toast(`taken back out — ${plural(imp.row_count)} gone, your own entries stay 💛`);
  }
  // "↻ this comes every month" / "not a regular bill" / back to Duo's guess
  async function mark(key, regular) {
    const q = regular === null ? supabase.from("office_regulars").delete().eq("couple_id", couple.id).eq("name_key", key)
      : supabase.from("office_regulars").upsert({ couple_id: couple.id, name_key: key, regular, set_by: me.id }, { onConflict: "couple_id,name_key" });
    const { error: e } = await q;
    if (e) toast("couldn't change that — " + e.message);
    else toast(regular === null ? "back to Duo's guess 💛" : regular ? "↻ marked as a regular bill" : "marked as a one-off");
  }

  const whose = !iLog && loggers.length === 1 ? loggers[0] : null;
  const imports = d.imports.filter((i) => d.rows.some((x) => x.import_id === i.id && x.spent_on.startsWith(month)) || i.user_id === me.id);
  const when = isNow ? "This month" : "In " + monthName(month, today);
  const delta = !view.rows.length && !view.prev ? null : view.change === 0 ? `the same as ${monthName(prevM, today)}${isNow ? " at this point" : ""}`
    : `${fmt(Math.abs(view.change))} ${view.change < 0 ? "less" : "more"} than ${monthName(prevM, today)}${isNow ? " at this point" : ""}`;
  const cards = [];
  cards.push(<RegularCard key="reg" regs={view.regs} isNow={isNow} today={today} canMark={iLog && regularsReady} onOpen={(key) => setSheet({ t: "item", key })} />);
  cards.push(<MonthsCard key="months" rows={d.rows} month={month} today={today} change={view.change} prevName={monthName(prevM, today)} isNow={isNow} onPick={(m) => { setMonth(m); setSheet(null); }} />);
  if (view.days.length) cards.push(<DaysCard key="days" days={view.days} today={today} onOpen={(k) => setSheet({ t: "day", k })} />);
  if (view.big.length) cards.push(<TopCard key="top" rows={view.big.slice(0, 5)} onOpen={(x) => setSheet({ t: "item", key: isMisc(x.item) ? "misc" : itemKey(x.item) })} />);
  const openItem = sheet?.t === "item" ? (view.lines.find((l) => l.key === sheet.key) || null) : null;
  const openInfo = sheet?.t === "item" ? view.all.find((x) => x.key === sheet.key) || null : null;
  const edit = (x) => { setSheet(null); setEditing(x); };

  return (
    <div className="spx ofx of-page">
      <h2 className="spx-title">Office 🏢</h2>
      <LoadError error={error} onRetry={refresh} what="the latest" />
      <section className="spx-say" aria-label="this month in a sentence">
        <p className="say sp-say">
          <button type="button" className={"say-w" + (word ? " on" : "")} aria-expanded={word} aria-label={`${isNow ? "this month" : monthName(month, today)} — change the month`} onClick={() => setWord(!word)}>{when}</button>{" "}
          the office {view.rows.length
            ? <>cost <span className="say-g"><b className="num">{fmt(view.total)}</b></span> <span className="say-g">— {plural(view.rows.length)}.</span></>
            : isNow ? "has cost nothing yet." : "cost nothing."}
          {view.rows.length > 0 && <><br /><span className="spx-s2">{isNow ? <>Today: <span className="say-g">{fmt(view.todayTotal)}.</span></> : <>Biggest: {view.big[0].item.trim()} — <span className="say-g">{fmt(view.big[0].amount)}.</span></>}</span></>}
        </p>
        {delta && <div className="sp-delta">{delta}</div>}
        {word && (
          <div className="sp-area spx-pop">
            <div className="say-hint">which month?</div>
            <div className="sp-step">
              <button type="button" aria-label="the month before" onClick={() => step(-1)}>‹</button>
              <span aria-live="polite">{format(fromKey(month + "-01"), "MMMM yyyy")}</span>
              <button type="button" aria-label="the month after" disabled={month >= nowM} onClick={() => step(1)}>›</button>
            </div>
          </div>
        )}
        {whose && <div className="of-whose">🏢 {nameOf(whose.id)}'s office money — you can see it all; only {nameOf(whose.id)} adds to it 💛</div>}
      </section>

      {iLog && <QuickAdd rows={d.rows} today={today} onAdded={(k) => { setMonth(k.slice(0, 7)); }} />}

      <div className="spx-grid">
        <OfficeSlip key={month} view={view} month={month} today={today} loggers={loggers} isNow={isNow} prevName={monthName(prevM, today)}
          onOpen={(key) => setSheet({ t: "item", key })} open={sheet?.t === "item" ? sheet.key : null} accountOf={accountOf} accounts={accounts} />
        <Cards cards={cards} />
      </div>
      {!view.rows.length && iLog && (
        <div className="of-links ofx-first">
          <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent("duo-open-add", { detail: "office" }))}>add the first one</button>
          <span aria-hidden="true">·</span><Link className="link-btn" href="/office/import">bring in a sheet</Link></div>
      )}

      <div className="of-foot">
        <div className="of-links">
          <button type="button" className="link-btn" disabled={!view.rows.length} onClick={exportCsv}>⬇ download {isNow ? "this month" : monthName(month, today)} as CSV</button>
          {iLog && <><span aria-hidden="true">·</span><Link className="link-btn" href="/office/import">bring in a sheet</Link></>}
        </div>
        {imports.map((i) => (
          <div className="of-import" key={i.id}>
            {plural(i.row_count)} from <b>{i.file_name}</b>{i.user_id !== me.id ? ` · added by ${nameOf(i.user_id)}` : ""} · {format(fromKey(dayKey(i.created_at, tz)), "d MMM")}
            {i.user_id === me.id && <> · <button type="button" className="link-btn" onClick={() => removeImport(i)}>{armed === i.id ? `tap again to take all ${i.row_count} out` : "remove this import"}</button></>}
          </div>
        ))}
      </div>

      <ItemSheet open={sheet?.t === "item"} onClose={() => setSheet(null)} line={openItem} info={openInfo} markedBy={openInfo ? ov?.by.get(openInfo.key) : null} month={month} today={today} me={me} both={both}
        canMark={iLog && regularsReady} onMark={mark} onEdit={edit} />
      <DaySheet open={sheet?.t === "day"} onClose={() => setSheet(null)} k={sheet?.t === "day" ? sheet.k : null} rows={d.rows} today={today} me={me} both={both} onEdit={edit} />
      <OfficeEditSheet row={editing} rows={d.rows.filter((x) => x.user_id === me.id)} onClose={() => setEditing(null)} />
    </div>
  );
}

/** The office's till receipt for the month: one line per item (biggest first, ↻ on a regular bill, Misc. as one
 *  line), the TOTAL, "vs last month", what the regular bills came to, and a stamp per card that paid. */
function OfficeSlip({ view, month, today, loggers, isNow, prevName, onOpen, open, accountOf, accounts }) {
  const mx = Math.max(1, ...view.lines.map((l) => l.amt));
  // a busy month prints its 8 biggest lines; the rest unroll from one line
  const [all, setAll] = useState(false), SHOW = 8, rest = view.lines.slice(SHOW);
  const shown = all || view.lines.length <= SHOW + 1 ? view.lines : view.lines.slice(0, SHOW);
  const cardsOnly = accounts.filter((a) => a.kind !== "cash");
  const colorOf = (id) => { if (id === "none") return PAY_NONE; const a = accountOf(id); if (!a) return PAY_NONE; if (a.kind === "cash") return PAY_CASH; return PAY_COLORS[Math.min(PAY_COLORS.length - 1, Math.max(0, cardsOnly.findIndex((c) => c.id === id)))]; };
  const names = loggers.map((u) => String(u.display_name || "").trim().split(/\s+/)[0]).join(" & ");
  return (
    <div className="slip-col">
      <div className="slip-prn" aria-hidden="true" />
      <div className="slip-wrap">
        <div className="slip">
          <div className="slip-hdr"><b>Office 🏢</b>{names ? names + " · " : ""}{format(fromKey(month + "-01"), "MMMM yyyy")}</div>
          <div className="slip-dsh" />
          {view.lines.length ? shown.map((l) => (
            <button type="button" key={l.key} className={"slip-ln" + (open === l.key ? " on" : "")} onClick={() => onOpen(l.key)}
              aria-label={`${l.misc ? `Misc. × ${l.rows.length}` : l.name}${l.reg ? ", a regular bill" : ""}: ${fmt(l.amt)} — see it`}>
              <span className="t"><span className="nm">{l.misc ? `Misc. × ${l.rows.length}` : l.name}{l.reg && <span className="ofx-rg" aria-hidden="true"> ↻</span>}</span><span className="slip-ld" /><span className="am">{officeWhole(l.amt)}</span></span>
              <span className="mb" style={{ marginLeft: 0 }}><i style={{ width: (l.amt / mx) * 100 + "%", background: l.reg ? "var(--ofx-reg)" : "var(--coral)" }} /></span>
            </button>
          )) : <div className="slip-none">nothing yet 🌿</div>}
          {shown.length < view.lines.length && (
            <button type="button" className="slip-more" onClick={() => setAll(true)} aria-label={`show ${rest.length} more items`}>
              <span>＋ {rest.length} more</span><span className="slip-ld" /><span className="am">{officeWhole(rest.reduce((t, l) => t + l.amt, 0))}</span>
            </button>
          )}
          <div className="slip-dsh" />
          <div className="slip-tt"><span>TOTAL</span><span>{fmt(view.total)}</span></div>
          {(view.rows.length > 0 || view.prev > 0) && <div className="slip-vs"><span>vs {prevName}{isNow ? " so far" : ""}</span><span>{view.change === 0 ? "same" : `${view.change > 0 ? "+" : "−"}${Math.round(Math.abs(view.change)).toLocaleString("en-PK")}`} {view.change <= 0 ? "🎉" : "💛"}</span></div>}
          {view.regTotal > 0 && <div className="slip-vs"><span>↻ regular bills</span><span>{officeWhole(view.regTotal)}</span></div>}
          {view.total > 0 && <>
            <div className="slip-dsh" />
            <div className="slip-sec">PAID WITH</div>
            <div className="slip-who">
              {view.paidBy.map(([id, a], i) => (
                <span key={id} className="stamp" style={{ "--fc": colorOf(id), "--r": i % 2 ? "7deg" : "-8deg" }}>
                  <b>{Math.round((a / view.total) * 100)}%</b><small>{id === "none" ? "not tagged" : accountOf(id)?.name || "a card"}</small>
                </span>
              ))}
            </div>
          </>}
          <div className="slip-thx">for the office 🏢</div>
          <div className="slip-small">{plural(view.rows.length)} · printed {format(fromKey(today), "d MMM")}</div>
        </div>
      </div>
    </div>
  );
}

/** Today's cards: a strip you swipe on a phone, two by two beside the slip on a laptop. */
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

const nth = (n) => n + (n % 10 === 1 && n !== 11 ? "st" : n % 10 === 2 && n !== 12 ? "nd" : n % 10 === 3 && n !== 13 ? "rd" : "th");

/** ↻ Regular bills: what's paid this month (✓) and what usually comes later (☐, with its usual day and last amount). */
function RegularCard({ regs, isNow, today, canMark, onOpen }) {
  const paid = regs.filter((r) => r.paid.length).length, left = regs.length - paid;
  return (
    <div className="td-card sk spx-card" id="regular">
      <div className="td-lb"><span>↻ Regular bills</span></div>
      {regs.length ? <>
        <div className="td-big">{paid} of {regs.length} <span className="ofx-paid">paid</span></div>
        <div className="td-sm">{!isNow ? "that month" : left ? `${left} still to come this month` : "all of them this month 🎉"}</div>
        <div className="ofx-chks">
          {regs.slice(0, 5).map((r) => r.paid.length ? (
            <button type="button" key={r.key} className="ofx-chk" onClick={() => onOpen(r.key)} aria-label={`${r.name}: paid, ${fmt(r.amt)}`}>
              <span className="bx y" aria-hidden="true">✓</span><span className="tx">{r.name} <small>· {format(fromKey(r.paid.map((x) => x.spent_on).sort()[0]), "d MMM")}</small></span><span className="am">{officeWhole(r.amt)}</span>
            </button>
          ) : (
            <button type="button" key={r.key} className="ofx-chk no" onClick={() => onOpen(r.key)} aria-label={`${r.name}: not yet${r.usual ? `, usually around the ${nth(r.usual)}` : ""}`}>
              <span className="bx" aria-hidden="true" /><span className="tx">{r.name} <small>· {isNow ? `usually ~${r.usual ? nth(r.usual) : "?"}` : "not that month"}</small></span><span className="am">~{officeWhole(r.last)}</span>
            </button>
          ))}
          {regs.length > 5 && <div className="td-sm">＋ {regs.length - 5} more</div>}
        </div>
      </> : <>
        <div className="td-big ofx-none">none yet</div>
        <div className="ofx-explain">Duo spots a regular bill once the same item comes in 2 of 3 months.{canMark && <> Or tap an item on the slip and mark it <b>↻ every month</b>.</>}</div>
      </>}
    </div>
  );
}

/** The last 6 months: the big number is the change against last month (up to the same day while it's running);
 *  tap a bar to go to that month. */
function MonthsCard({ rows, month, today, change, prevName, isNow, onPick }) {
  const ms = Array.from({ length: 6 }, (_, i) => format(addMonths(fromKey(month + "-01"), i - 5), "yyyy-MM")).map((m) => ({ m, amt: sumOf(rows.filter((x) => x.spent_on.startsWith(m))) }));
  const max = Math.max(1, ...ms.map((x) => x.amt)), nowM = today.slice(0, 7);
  return (
    <div className="td-card q spx-card" id="months">
      <div className="td-lb"><span>📈 Last 6 months</span></div>
      <div className="td-big">{change === 0 ? "the same" : <Roll text={`${change > 0 ? "+" : "−"} ${fmt(Math.abs(change))}`} />}</div>
      <div className="td-sm">vs {prevName}{isNow ? ", so far" : ""} {change <= 0 ? "🎉" : "💛"}</div>
      <div className="spx-tb" role="group" aria-label="the office per month — tap one to go there">
        {ms.map((x) => (
          <button key={x.m} type="button" className={x.m === month ? "on" : ""} aria-pressed={x.m === month} disabled={x.m > nowM}
            aria-label={`${format(fromKey(x.m + "-01"), "MMMM")}: ${fmt(x.amt)}`} onClick={() => onPick(x.m)}>
            <u>{x.amt ? fmtShort(x.amt) : ""}</u><i style={{ height: Math.max(4, Math.round((x.amt / max) * 54)) + "px" }} /><span>{format(fromKey(x.m + "-01"), "MMM")}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** Day by day — only the days that have items. Tap a bar for that day's items. */
function DaysCard({ days, today, onOpen }) {
  const chrono = [...days].reverse(), max = Math.max(1, ...days.map((g) => g.amt)), last = days[0];
  return (
    <div className="td-card m spx-card" id="days">
      <div className="td-lb"><span>📅 Day by day</span><button type="button" className="go" onClick={() => onOpen(last.d)}>{format(fromKey(last.d), "d MMM")} →</button></div>
      <div className="td-big">{days.length} {days.length === 1 ? "day" : "days"}</div>
      <div className="td-sm">latest {dayName(last.d)}{last.d === today ? " (today)" : ""} · <b>{fmt(last.amt)}</b> · {plural(last.rows.length)}</div>
      <div className="spx-tb ofx-days" role="group" aria-label="days with office items — tap one to see it">
        {chrono.map((g) => (
          <button key={g.d} type="button" className={"of-bar" + (g.d === last.d ? " on" : "")} aria-label={`${dayName(g.d)}: ${fmt(g.amt)}, ${plural(g.rows.length)}`} onClick={() => onOpen(g.d)}>
            <u>{fmtShort(g.amt)}</u><i style={{ height: Math.max(4, Math.round((g.amt / max) * 54)) + "px" }} /><span>{fromKey(g.d).getDate()}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** The five biggest single items of the month. */
function TopCard({ rows, onOpen }) {
  return (
    <div className="td-card sg spx-card" id="biggest">
      <div className="td-lb"><span>⭐ Biggest five</span></div>
      <div className="spx-top">
        {rows.map((x) => (
          <button type="button" className="spx-br ofx-br" key={x.id} onClick={() => onOpen(x)}>
            <span className="tx"><b>{x.item.trim()}</b> <small>· {format(fromKey(x.spent_on), "EEE d MMM")}</small></span><span className="am">{fmt(x.amount)}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** One item (all its rows this month), with whether it's a regular bill — Duo's guess or your correction — and,
 *  for whoever logs office, the buttons to correct it. Your own rows open the edit sheet. */
function ItemSheet({ open, onClose, line, info, markedBy, month, today, me, both, canMark, onMark, onEdit }) {
  const { nameOf } = useDuo();
  const marker = !markedBy || markedBy === me.id ? "you" : nameOf(markedBy);
  const name = line ? (line.misc ? `Misc. × ${line.rows.length}` : line.name) : info?.name || "";
  const rows = line ? [...line.rows].sort((a, b) => b.spent_on.localeCompare(a.spent_on) || Number(b.amount) - Number(a.amount)) : [];
  const mName = format(fromKey(month + "-01"), "MMMM"), misc = line?.misc;
  let note = null;
  if (info && !misc) {
    const usual = info.usual ? `, usually around the ${nth(info.usual)}` : "";
    note = info.set === true ? <><b>↻ A regular bill</b> — {marker} marked it as coming every month{usual}.</>
      : info.set === false ? <>{marker === "you" ? "You" : marker} marked it as <b>not a regular bill</b>.</>
      : info.auto ? <><b>↻ A regular bill</b> — Duo's guess: it came in {info.seen} of the last 3 months{usual}.</>
      : <>A one-off — Duo hasn't seen it in 2 of the last 3 months.</>;
  }
  return (
    <Sheet open={open} onClose={onClose} className="spx-sheet ofx-sheet">
      {(line || info) && <>
        <div className="c-title">{name}<small>{mName}</small></div>
        <div className="spx-sh-big">{rows.length ? fmt(line.amt) : "not yet"}<small>{rows.length ? plural(rows.length) : info?.last ? `last time ${fmt(info.last)}` : ""}</small></div>
        {note && <div className="spx-plan ofx-note">{note}</div>}
        {canMark && info && !misc && (
          <div className="ofx-marks">
            {info.regular ? <button type="button" className="ghost-btn" onClick={() => onMark(info.key, false)}>not a regular bill</button>
              : <button type="button" className="ghost-btn" onClick={() => onMark(info.key, true)}>↻ this comes every month</button>}
            {info.set !== null && <button type="button" className="link-btn" onClick={() => onMark(info.key, null)}>back to Duo's guess</button>}
          </div>
        )}
        <div className="spx-rows">{rows.map((x) => <Item key={x.id} x={x} mine={x.user_id === me.id} both={both} onEdit={onEdit} day />)}</div>
        <button type="button" className="ghost-btn spx-done" onClick={onClose}>done</button>
      </>}
    </Sheet>
  );
}

/** One day's items, biggest first (Misc. last). */
function DaySheet({ open, onClose, k, rows, today, me, both, onEdit }) {
  const day = k ? officeDays(rows.filter((x) => x.spent_on === k))[0] : null;
  return (
    <Sheet open={open} onClose={onClose} className="spx-sheet ofx-sheet">
      {k && <>
        <div className="c-title">{format(fromKey(k), "EEEE d MMMM")}<small>{k === today ? "today" : ""}</small></div>
        <div className="spx-sh-big">{fmt(day?.amt || 0)}<small>{plural(day?.rows.length || 0)}</small></div>
        <div className="spx-rows of-panel">{day ? day.rows.map((x) => <Item key={x.id} x={x} mine={x.user_id === me.id} both={both} onEdit={onEdit} />) : <div className="scrap-empty">nothing on this day 🌿</div>}</div>
        <button type="button" className="ghost-btn spx-done" onClick={onClose}>done</button>
      </>}
    </Sheet>
  );
}

/** one item: a name and a number. Yours open the edit sheet; your partner's are read-only. */
function Item({ x, mine, both, onEdit, day }) {
  const { letterOf, who, accountOf } = useDuo();
  const body = <>
    <span className="n">{both && <span className={"sp-who " + who(x.user_id)} aria-hidden="true">{letterOf(x.user_id)}</span>}{day ? dayName(x.spent_on) : x.item.trim()}{x.note ? <small> · {x.note}</small> : null}{day && accountOf(x.account_id) ? <small> · {accountOf(x.account_id).name}</small> : null}{statementAdded(x) ? <small aria-hidden="true"> · 🧾</small> : null}</span>
    <span className="a">{officeWhole(x.amount)}</span>
  </>;
  // one a bank statement added has no edit, as on the Wallet (decision 26, 7 Dec): it goes when its statement is taken out
  if (mine && statementAdded(x)) return <div className="of-it ro" aria-label={`${x.item.trim()}, ${officeWhole(x.amount)} — added by the bank statement`}>{body}</div>;
  return mine ? <button type="button" className="of-it" onClick={() => onEdit(x)} aria-label={`${x.item.trim()}, ${officeWhole(x.amount)} — change`}>{body}</button>
    : <div className="of-it ro">{body}</div>;
}

/** laptop only: type the item and the amount, press Enter, keep typing */
function QuickAdd({ rows, today, onAdded }) {
  const { supabase, couple, me, myAccounts, accountsReady, toast } = useDuo();
  const [item, setItem] = useState(""); const [amt, setAmt] = useState(""); const [day, setDay] = useState(today);
  const latest = useMemo(() => [...rows].filter((x) => x.user_id === me.id).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)))[0], [rows, me.id]);
  const [acct, setAcct] = useState(undefined);
  const paid = acct !== undefined ? acct : myAccounts.some((a) => a.id === latest?.account_id) ? latest.account_id : "";
  const itemRef = useRef(), amtRef = useRef();
  const n = parseOfficeAmount(amt);
  // type to find, as a drop-down under the item box: your 3 latest before you type, then what matches
  const index = useMemo(() => itemIndex(rows.filter((x) => x.user_id === me.id)), [rows, me.id]);
  const [open, setOpen] = useState(false), [act, setAct] = useState(-1);
  const sug = suggestItems(index, item);
  const options = [...sug.list.map((x) => x.t), ...(sug.add ? [sug.add] : [])];
  function pickItem(t) { setItem(t); setOpen(false); setAct(-1); amtRef.current?.focus(); }
  function itemKeys(e) {
    if (e.key === "ArrowDown" && options.length) { e.preventDefault(); setOpen(true); setAct((a) => Math.min(options.length - 1, a + 1)); }
    else if (e.key === "ArrowUp" && options.length) { e.preventDefault(); setAct((a) => Math.max(-1, a - 1)); }
    else if (e.key === "Escape") { setOpen(false); setAct(-1); }
    else if (e.key === "Enter" && open && act >= 0) { e.preventDefault(); pickItem(options[act]); }
    else if (e.key === "Enter" && item.trim() && !n) { e.preventDefault(); const hit = index.find((x) => x.t.toLowerCase() === item.trim().toLowerCase()); pickItem(hit ? hit.t : item.trim()); }
  }
  async function add(e) {
    e.preventDefault();
    if (!item.trim()) { itemRef.current?.focus(); return; }
    if (!n) { e.currentTarget.querySelector(".qa")?.focus(); return; }
    const row = { couple_id: couple.id, user_id: me.id, item: item.trim().slice(0, 120), amount: n, spent_on: day > today ? today : day };
    if (paid) row.account_id = paid;
    const { error } = await supabase.from("office_expenses").insert(row);
    if (error) { toast("that didn't save — " + error.message); return; }
    toast(`added — ${row.item} 💛`); setItem(""); setAmt(""); setOpen(false); setAct(-1); onAdded(row.spent_on); itemRef.current?.focus();
  }
  return (
    <form className="of-quick" onSubmit={add} autoComplete="off" aria-label="add an office item">
      <div className="qi-wrap" onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) { setOpen(false); setAct(-1); } }}>
        <input ref={itemRef} className="qi" value={item} maxLength={120} placeholder="what was it?" aria-label="what was it?" role="combobox"
          aria-expanded={open && options.length > 0} aria-controls="qi-list" aria-activedescendant={act >= 0 ? `qi-opt-${act}` : undefined}
          onFocus={() => setOpen(true)} onChange={(e) => { setItem(e.target.value); setOpen(true); setAct(-1); }} onKeyDown={itemKeys} />
        {open && (options.length > 0 || sug.recent) && (
          <div className="qi-pop find-list" id="qi-list" role="listbox" aria-label="your items">
            {sug.recent && sug.list.length > 0 && <div className="find-lbl">recent</div>}
            {options.map((t, i) => { const isNew = sug.add && i === options.length - 1; const x = sug.list[i]; return (
              <button type="button" key={t + i} id={`qi-opt-${i}`} role="option" aria-selected={i === act} className={"find-i" + (isNew ? " new" : "") + (i === act ? " act" : "")}
                onMouseDown={(e) => e.preventDefault()} onClick={() => pickItem(t)}>
                {isNew ? <span className="t">＋ new item: <em>{t}</em></span> : <><span className="t"><Marked text={t} q={sug.recent ? "" : item.trim()} /></span><small>{!sug.recent && x.n > 1 ? `${x.n}×` : dayName(x.d).slice(4)}</small></>}
              </button>); })}
            {sug.recent && !sug.list.length && <div className="find-empty">type what it was — next time it'll be a tap away</div>}
          </div>
        )}
      </div>
      <input ref={amtRef} className="qa" value={amt} inputMode="decimal" placeholder="Rs" aria-label="amount (paisa allowed)" onChange={(e) => setAmt(e.target.value)} />
      {accountsReady && <select className="qw" value={paid || ""} aria-label="paid with" onChange={(e) => setAcct(e.target.value)}>
        <option value="">not tagged</option>{myAccounts.map((a) => <option key={a.id} value={a.id}>{a.kind === "cash" ? "💵" : "💳"} {a.name}</option>)}</select>}
      <DateField className="qw qd" value={day} max={today} ariaLabel="which day?" onChange={(k) => setDay(k || today)} />
      <button className="qadd" disabled={!item.trim() || !n}>add ↵</button>
    </form>
  );
}
