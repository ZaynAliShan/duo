"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { addMonths, format } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import OfficeEditSheet from "@/components/OfficeEditSheet";
import DateField from "@/components/DateField";
import { Marked } from "@/components/ExpenseSentence";
import { fetchAll } from "@/lib/queries/all";
import { fmt, fmtShort, todayKey, fromKey } from "@/lib/format";
import { officeDays, officeNum, officeCsv, parseOfficeAmount, dayName, itemIndex, suggestItems } from "@/lib/office";

const monthName = (m, today) => format(fromKey(m + "-01"), m.slice(0, 4) === today.slice(0, 4) ? "MMMM" : "MMMM yyyy");
const plural = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const sumOf = (l) => l.reduce((s, x) => s + Number(x.amount || 0), 0);

/** Office 🏢 — office money, day by day. A graph of the days that have items (tap a bar and that day opens below),
 *  then the days themselves, folded. Kept apart from household money: nothing here counts in Spending,
 *  soft caps, the recap, the feed or the streak. Only someone who has switched office on adds to it. */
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
  });

  const loggers = [me, partner].filter((p) => p?.office_on);
  if (!officeReady) return <><h2 className="pane-title">Office 🏢</h2><div className="scrap-empty">Office isn't ready on this server yet 💛</div></>;
  if (!d) return (<><h2 className="pane-title">Office 🏢</h2>
    {error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <div className="scrap-empty" aria-live="polite">gathering the numbers… 💛</div>}</>);
  if (!loggers.length && !d.rows.length) return (
    <><h2 className="pane-title">Office 🏢</h2>
      <div className="sp-card of-off"><p className="say">Office is switched off <span aria-hidden="true">🏢</span></p>
        <p className="of-off-p">Switch on <b>“I log office expenses”</b> in <Link href="/us#settings">Us → Settings</Link> and this page keeps your office money, day by day — apart from your household spending.</p></div></>);
  return <Ledger d={d} today={today} loggers={loggers} error={error} refresh={refresh} />;
}

function Ledger({ d, today, loggers, error, refresh }) {
  const { supabase, me, nameOf, accountOf, toast } = useDuo();
  const [month, setMonth] = useState(today.slice(0, 7));
  const [word, setWord] = useState(false);
  const [sel, setSel] = useState(undefined);        // the open day; undefined = the latest one, null = none
  const [miscOpen, setMiscOpen] = useState(() => new Set());
  const [editing, setEditing] = useState(null);
  const [armed, setArmed] = useState(null);         // an import about to be taken out
  const pinRef = useRef(), barsRef = useRef();
  const iLog = !!me.office_on, both = loggers.length === 2;

  // arriving from an import (or a link) with ?d=YYYY-MM-DD: open that day
  useEffect(() => {
    const k = new URLSearchParams(window.location.search).get("d");
    if (k && /^\d{4}-\d{2}-\d{2}$/.test(k)) { setMonth(k.slice(0, 7)); setSel(k); }
  }, []);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 6000); return () => clearTimeout(t); }, [armed]);

  const view = useMemo(() => {
    const rows = d.rows.filter((x) => x.spent_on.startsWith(month));
    const days = officeDays(rows);
    const big = [...rows].sort((a, b) => Number(b.amount) - Number(a.amount))[0];
    return { rows, days, total: sumOf(rows), big, todayTotal: sumOf(d.rows.filter((x) => x.spent_on === today)) };
  }, [d, month, today]);
  const fallback = view.days.find((g) => g.d <= today)?.d ?? view.days[0]?.d ?? null;
  const open = sel === undefined ? fallback : view.days.some((g) => g.d === sel) ? sel : sel === null ? null : fallback;
  const openDay = view.days.find((g) => g.d === open) || null;
  const nowM = today.slice(0, 7), isNow = month === nowM;

  // the chosen bar stays in sight when the graph scrolls sideways (a month with many days)
  useEffect(() => {
    const box = barsRef.current; if (!box) return;
    const on = box.querySelector(".of-bar.on");
    if (on) { const l = on.offsetLeft - box.clientWidth / 2 + on.clientWidth / 2; box.scrollTo({ left: Math.max(0, l) }); }
    else box.scrollTo({ left: box.scrollWidth });
  }, [open, month]);

  function step(n) { setMonth(format(addMonths(fromKey(month + "-01"), n), "yyyy-MM")); setSel(undefined); setMiscOpen(new Set()); }
  function pick(k, fromBar) {
    const next = !fromBar && open === k ? null : k;
    setSel(next);
    if (!fromBar || !next) return;
    // a bar opens its day below: bring the day into view only if it isn't already, just under the pinned graph
    requestAnimationFrame(() => {
      const row = document.querySelector(`[data-day="${k}"]`); if (!row) return;
      const pinH = (pinRef.current?.getBoundingClientRect().height || 0) + 12, r = row.getBoundingClientRect();
      const bottomBar = matchMedia("(max-width:899.98px)").matches ? 90 : 0;
      if (r.top < pinH || r.top > innerHeight - bottomBar - 120) window.scrollTo({ top: scrollY + r.top - pinH, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    });
  }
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

  const maxDay = Math.max(1, ...view.days.map((g) => g.amt));
  const chrono = [...view.days].reverse();
  const whose = !iLog && loggers.length === 1 ? loggers[0] : null;
  const imports = d.imports.filter((i) => d.rows.some((x) => x.import_id === i.id && x.spent_on.startsWith(month)) || i.user_id === me.id);

  return (
    <div className="of-page">
      <h2 className="pane-title">Office 🏢</h2>
      <LoadError error={error} onRetry={refresh} what="the latest" />
      {whose && <div className="of-whose">{nameOf(whose.id)}'s office money — you can see it all; only {nameOf(whose.id)} adds to it 💛</div>}

      <div className="of-grid"><div className="of-left">
      <section className="sp-card sp-say-card">
        <p className="say sp-say">
          <button type="button" className={"say-w" + (word ? " on" : "")} aria-expanded={word} aria-label={`${isNow ? "this month" : monthName(month, today)} — change the month`} onClick={() => setWord(!word)}>
            {isNow ? "This month" : "In " + monthName(month, today)}</button>{" "}
          the office {view.rows.length
            ? <>cost <span className="say-g"><b className="num">{fmt(view.total)}</b></span> <span className="say-g">— {plural(view.rows.length)}.</span></>
            : isNow ? "has cost nothing yet." : "cost nothing."}
          {view.rows.length > 0 && <small className="of-second">{isNow ? <>Today: <span className="say-g">{fmt(view.todayTotal)}.</span></> : <>Biggest: {view.big.item.trim()} — <span className="say-g">{fmt(view.big.amount)}.</span></>}</small>}
        </p>
        {word ? (
          <div className="sp-area">
            <div className="say-hint">which month?</div>
            <div className="sp-step">
              <button type="button" aria-label="the month before" onClick={() => step(-1)}>‹</button>
              <span aria-live="polite">{format(fromKey(month + "-01"), "MMMM yyyy")}</span>
              <button type="button" aria-label="the month after" disabled={month >= nowM} onClick={() => step(1)}>›</button>
            </div>
          </div>
        ) : <div className="say-hint">tap the underlined word to change the month</div>}
      </section>

      {iLog && <QuickAdd rows={d.rows} today={today} onAdded={(k) => { setMonth(k.slice(0, 7)); setSel(k); }} />}
      {view.days.length > 0 && (
        <div className="of-pin" ref={pinRef}>
          <section className="sp-card of-graph" aria-label="office money per day">
            <div className="of-g-head"><h4>Day by day</h4>
              <div className="sp-readout" aria-live="polite">{openDay ? <>{dayName(openDay.d)}{openDay.d === today ? " (today)" : ""} · <b>{fmt(openDay.amt)}</b> · {plural(openDay.rows.length)}</> : "tap a bar or a day to open it"}</div></div>
            <div className={"of-bars" + (openDay ? " sel" : "")} ref={barsRef} role="group" aria-label="days with office items">
              {chrono.map((g) => { const dt = fromKey(g.d), on = g.d === open; return (
                <button type="button" key={g.d} className={"of-bar" + (on ? " on" : "") + (g.d === today ? " now" : "")} aria-pressed={on}
                  aria-label={`${dayName(g.d)}: ${fmt(g.amt)}, ${plural(g.rows.length)}`} onClick={() => pick(g.d, true)}>
                  <span className="v">{fmtShort(g.amt)}</span>
                  <span className="track"><i style={{ height: Math.max(4, Math.round((g.amt / maxDay) * 100)) + "%" }} /></span>
                  <span className="dl">{format(dt, "EEE")}<br />{dt.getDate()}</span>
                </button>); })}
            </div>
          </section>
        </div>
      )}
      </div>

      <div className="of-right">
      <section className="sp-card of-days" aria-label="days">
        {!view.days.length ? (
          <div className="dp-empty"><span className="leaf">🌿</span>nothing logged for the office {isNow ? "this month yet" : "in " + monthName(month, today)}
            {iLog && <div className="of-links" style={{ marginTop: 6 }}>
              <button type="button" className="link-btn" onClick={() => window.dispatchEvent(new CustomEvent("duo-open-add", { detail: "office" }))}>add the first one</button>
              <span aria-hidden="true">·</span><Link className="link-btn" href="/office/import">bring in a sheet</Link></div>}
          </div>
        ) : view.days.map((g) => { const on = g.d === open; return [
          <button type="button" key={g.d} data-day={g.d} className={"of-day" + (on ? " open" : "")} aria-expanded={on} onClick={() => pick(g.d, false)}>
            <span className="t"><span className="dn">{dayName(g.d)}{g.d === today && <i>today</i>}</span><b>{fmt(g.amt)}</b></span>
            <span className="p">{plural(g.rows.length)} · {g.top.join(", ")}</span>
          </button>,
          on && (
            <div className="of-panel" key={g.d + "-items"} role="region" aria-label={`${dayName(g.d)} items`}>
              {g.real.map((x) => <Item key={x.id} x={x} mine={x.user_id === me.id} both={both} onEdit={setEditing} />)}
              {g.misc.length === 1 && <Item x={g.misc[0]} mine={g.misc[0].user_id === me.id} both={both} onEdit={setEditing} />}
              {g.misc.length > 1 && <>
                <button type="button" className="of-it misc" aria-expanded={miscOpen.has(g.d)} onClick={() => setMiscOpen((s) => { const n = new Set(s); n.has(g.d) ? n.delete(g.d) : n.add(g.d); return n; })}>
                  <span className="n">Misc. × {g.misc.length}<span className="x" aria-hidden="true">{miscOpen.has(g.d) ? "▾" : "▸"}</span></span><span className="a">{officeNum(sumOf(g.misc))}</span>
                </button>
                {miscOpen.has(g.d) && <div className="of-miscs">{g.misc.map((x) => <Item key={x.id} x={x} mine={x.user_id === me.id} both={both} onEdit={setEditing} />)}</div>}
              </>}
            </div>
          ),
        ]; })}
      </section>

      <div className="of-foot">
        {imports.map((i) => (
          <div className="of-import" key={i.id}>
            {plural(i.row_count)} from <b>{i.file_name}</b>{i.user_id !== me.id ? ` · added by ${nameOf(i.user_id)}` : ""} · {format(new Date(i.created_at), "d MMM")}
            {i.user_id === me.id && <> · <button type="button" className="link-btn" onClick={() => removeImport(i)}>{armed === i.id ? `tap again to take all ${i.row_count} out` : "remove this import"}</button></>}
          </div>
        ))}
        <div className="of-links">
          {iLog && <><Link className="link-btn" href="/office/import">bring in a sheet</Link><span aria-hidden="true">·</span></>}
          <button type="button" className="link-btn" disabled={!view.rows.length} onClick={exportCsv}>download {isNow ? "this month" : monthName(month, today)} as CSV</button>
        </div>
      </div>
      </div></div>

      <OfficeEditSheet row={editing} rows={d.rows.filter((x) => x.user_id === me.id)} onClose={() => setEditing(null)} />
    </div>
  );
}

/** one item: a name and a number. Yours open the edit sheet; your partner's are read-only. */
function Item({ x, mine, both, onEdit }) {
  const { letterOf, who } = useDuo();
  const body = <>
    <span className="n">{both && <span className={"sp-who " + who(x.user_id)} aria-hidden="true">{letterOf(x.user_id)}</span>}{x.item.trim()}{x.note ? <small> · {x.note}</small> : null}</span>
    <span className="a">{officeNum(x.amount)}</span>
  </>;
  return mine ? <button type="button" className="of-it" onClick={() => onEdit(x)} aria-label={`${x.item.trim()}, ${officeNum(x.amount)} — change`}>{body}</button>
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
