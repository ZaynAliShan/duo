"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { format, startOfMonth } from "date-fns";
import { useDuo } from "@/components/DuoProvider";
import MiniCal from "@/components/MiniCal";
import { acctEmoji } from "@/components/AccountForm";
import { fmt, todayKey, fromKey } from "@/lib/format";
import { readSheetFile } from "@/lib/sheet";
import { fetchAll } from "@/lib/queries/all";
import { mapSheet, alreadyIn, officeDays, officeWhole, dayName } from "@/lib/office";

const plural = (n) => `${n} ${n === 1 ? "item" : "items"}`;
const sumOf = (l) => l.reduce((s, x) => s + Number(x.amount || 0), 0);

/** Bring in a sheet 📄 — an .xlsx or .csv is read on this device (nothing is uploaded), Duo shows what it found
 *  and what needs your eye, and nothing is saved until the one button. One import can later be taken back out whole. */
export default function OfficeImport() {
  const { supabase, me, myAccounts, accountsReady, tz, toast, officeReady } = useDuo();
  const today = todayKey(tz);
  const router = useRouter();
  const fileRef = useRef();
  const [name, setName] = useState(null);
  const [raw, setRaw] = useState(null);       // the sheet's rows as read
  const [order, setOrder] = useState(null);   // which way written dates go, once asked: "dmy" | "mdy"
  // what the sheet holds — read again if the person says which way its dates go
  const m = useMemo(() => (raw ? mapSheet(raw, today, { order: order || undefined }) : null), [raw, order, today]);
  const [err, setErr] = useState(null);
  const [reading, setReading] = useState(false);
  const [busy, setBusy] = useState(false);
  const [existing, setExisting] = useState(null); // your office rows already in Duo, to spot repeats (null = still checking)
  const [checkErr, setCheckErr] = useState(false); // that check couldn't be done — never claim "none are in Duo"
  const [lastPay, setLastPay] = useState(null);
  const [word, setWord] = useState(null);     // which word is open: day | pay
  const [day, setDay] = useState(null);       // where rows without a usable day go: a day key, or "out"
  const [cal, setCal] = useState(null);
  const [pay, setPay] = useState(undefined);  // account id, "" = not tagged, undefined = the card you used last
  const [repeatsIn, setRepeatsIn] = useState(false);
  const [showAll, setShowAll] = useState(false);
  const [showNeed, setShowNeed] = useState(false);

  useEffect(() => {
    if (!me?.office_on) return;
    fetchAll(() => supabase.from("office_expenses").select("spent_on,amount,account_id,created_at").eq("user_id", me.id).order("created_at", { ascending: false }).order("id"))
      .then((data) => { setExisting(data); setCheckErr(false); setLastPay(data[0]?.account_id || null); }, () => setCheckErr(true));
  }, [me?.office_on]);

  async function pickFile(f) {
    if (!f) return;
    setReading(true); setErr(null); setRaw(null); setOrder(null); setName(f.name); setDay(null); setWord(null); setRepeatsIn(false); setShowAll(false);
    try {
      const rows = await readSheetFile(f), out = mapSheet(rows, today);
      if (out.error === "no-amount") setErr("couldn't find a column of amounts — the first row of the sheet should name its columns (like “Amount” or “PKR”) 💛");
      else if (out.error || !out.items.length) setErr("couldn't find any items in this one 💛");
      else setRaw(rows);
    } catch { setErr("couldn't read this one — is it the sheet's .xlsx or .csv? 💛"); }
    setReading(false);
    if (fileRef.current) fileRef.current.value = "";
  }

  const v = useMemo(() => {
    if (!m) return null;
    const need = m.items.map((x, i) => i).filter((i) => !m.items[i].spent_on || m.items[i].future);
    const dated = m.items.map((x, i) => (need.includes(i) ? null : x));
    const repeats = alreadyIn(dated.map((x) => x || {}), existing || []);
    const rows = [];
    m.items.forEach((x, i) => {
      if (repeats.has(i) && !repeatsIn) return;
      if (need.includes(i)) { if (!day || day === "out") return; rows.push({ ...x, spent_on: day }); }
      else rows.push(x);
    });
    const futureDays = [...new Set(need.map((i) => m.items[i].spent_on).filter(Boolean))];
    return { need, repeats, rows, futureDays, all: sumOf(m.items), sum: sumOf(rows) };
  }, [m, existing, day, repeatsIn]);

  const paidWith = pay !== undefined ? pay : myAccounts.some((a) => a.id === lastPay) ? lastPay : "";
  const acc = myAccounts.find((a) => a.id === paidWith) || null;
  const askOrder = m?.dateOrder === "ask" && !order;   // dates that read both ways: nothing comes in until you say which
  const checking = existing === null && !checkErr; // never "none are in Duo" — or a button — before the check is back
  const blocked = v && ((v.need.length > 0 && !day) || askOrder || checking);
  const both = (ex) => { const p = String(ex).split(/[/.-]/).map(Number), y = p[2] < 100 ? 2000 + p[2] : p[2]; return { dmy: format(new Date(y, p[1] - 1, p[0]), "d MMM"), mdy: format(new Date(y, p[0] - 1, p[1]), "d MMM") }; };

  async function bring() {
    if (!v || blocked || !v.rows.length || busy) return;
    setBusy(true);
    const { error } = await supabase.rpc("import_office", { p_file: name, p_rows: v.rows.map((x) => ({ item: x.item, amount: x.amount, spent_on: x.spent_on, account_id: paidWith || "", note: "" })) });
    setBusy(false);
    if (error) { toast("that didn't come in — nothing was saved. " + error.message); return; }
    toast(`${plural(v.rows.length)} in 💛`);
    const land = v.rows.map((x) => x.spent_on).filter((k) => k <= today).sort().pop() || v.rows[0].spent_on;
    router.push("/office?d=" + land);
  }

  if (officeReady && !me?.office_on) return (<><h2 className="pane-title">Bring in a sheet 📄</h2>
    <div className="sp-card of-off"><p className="of-off-p">Bringing in a sheet adds office items in your name, so it needs <b>“I log office expenses”</b> switched on in <Link href="/us#settings">Us → Settings</Link> first 💛</p></div></>);

  const noDate = v ? v.need.filter((i) => !m.items[i].spent_on).length : 0, ahead = v ? v.need.length - noDate : 0;
  const needWords = v ? [
    noDate && `${noDate} ${noDate === 1 ? "has" : "have"} no date`,
    ahead && `${ahead} ${ahead === 1 ? "is" : "are"} dated ${v.futureDays.map((k) => format(fromKey(k), "d MMM")).join(", ")}, which ${v.futureDays.length === 1 ? "hasn't" : "haven't"} come yet`,
  ].filter(Boolean).join(" and ") : "";
  const preview = v ? officeDays(v.rows.map((x, i) => ({ ...x, id: i }))) : [];

  return (
    <div className="of-import-page">
      <h2 className="pane-title">Bring in a sheet 📄</h2>
      <input ref={fileRef} type="file" hidden accept=".xlsx,.csv,text/csv,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" onChange={(e) => pickFile(e.target.files?.[0])} />

      {!m && (
        <section className="sp-card sp-say-card">
          <p className="say sp-say">Pick the file you downloaded from your sheet.</p>
          <div className="say-hint">.xlsx or .csv · read on this device, nothing is uploaded or saved until you say so</div>
          {err && <div className="kind-msg" role="alert">{err}</div>}
          <button className="save-btn of-choose" disabled={reading} onClick={() => fileRef.current?.click()}>{reading ? "reading it…" : err ? "try another file" : "choose a file"}</button>
          <div className="of-links"><Link className="link-btn" href="/office">← not now</Link></div>
        </section>
      )}

      {m && v && <>
        <div className="of-grid"><div className="of-left">
        <section className="sp-card sp-say-card">
          <p className="say sp-say">
            <span className="say-g"><b className="num">{plural(v.rows.length)}</b></span> from <span className="of-file">{name}</span>, <span className="say-g"><b className="num">{fmt(v.sum)}</b> in all.</span>
            {v.need.length > 0 && <small className="of-second">{needWords}. They go on{" "}
              <button type="button" className={"say-w" + (word === "day" ? " on" : "") + (!day ? " empty" : "")} aria-expanded={word === "day"} onClick={() => setWord(word === "day" ? null : "day")}>
                {!day ? "which day?" : day === "out" ? "no day — left out" : dayName(day)}</button>.</small>}
            {accountsReady && <small className="of-second">Paid with{" "}
              <button type="button" className={"say-w" + (word === "pay" ? " on" : "")} aria-expanded={word === "pay"} onClick={() => setWord(word === "pay" ? null : "pay")}>
                {acc ? `${acctEmoji(acc)} ${acc.name}` : "not tagged"}</button>.</small>}
          </p>
          {word === "day" && (
            <div className="sp-area">
              <div className="say-hint">put {v.need.length === 1 ? "it" : `these ${v.need.length}`} on…</div>
              <div className="pick-row">
                <button type="button" className={"pick" + (day === today ? " on" : "")} onClick={() => { setDay(today); setCal(null); }}>today</button>
                <button type="button" className={"pick" + (day && day !== today && day !== "out" ? " on" : "")} aria-expanded={!!cal}
                  onClick={() => setCal(cal ? null : startOfMonth(fromKey(day && day !== "out" ? day : today)))}>📅 {day && day !== today && day !== "out" ? dayName(day) : "pick a day"}</button>
                <button type="button" className={"pick" + (day === "out" ? " on" : "")} onClick={() => { setDay("out"); setCal(null); }}>leave them out</button>
              </div>
              {cal && <div className="sp-cal"><MiniCal month={cal} setMonth={setCal} today={today} selected={day} onPick={(k) => { setDay(k); setCal(null); }} /></div>}
            </div>
          )}
          {word === "pay" && (
            <div className="sp-area"><div className="pick-row" role="group" aria-label="paid with">
              {myAccounts.map((a) => <button type="button" key={a.id} className={"pick" + (paidWith === a.id ? " on" : "")} aria-pressed={paidWith === a.id} onClick={() => { setPay(a.id); setWord(null); }}>{acctEmoji(a)} {a.name}</button>)}
              <button type="button" className={"pick" + (!paidWith ? " on" : "")} aria-pressed={!paidWith} onClick={() => { setPay(""); setWord(null); }}>not tagged</button>
            </div><div className="say-hint">one card for every item here — change any of them later</div></div>
          )}
        </section>

        <section className="sp-card of-checks">
          <h4>What Duo checked</h4>
          {m.dateOrder === "ask" && (() => { const b = both(m.dateExample); return (
            <div className={"of-check of-order" + (order ? "" : " ask")}><span className="i" aria-hidden="true">📅</span><span>
              <b>Your sheet writes dates like {m.dateExample}.</b> Is that {b.dmy} or {b.mdy}?
              <span className="pick-row of-order-picks" role="group" aria-label="which way do the dates go?">
                <button type="button" className={"pick" + (order === "dmy" ? " on" : "")} aria-pressed={order === "dmy"} onClick={() => setOrder("dmy")}>{b.dmy} — day first</button>
                <button type="button" className={"pick" + (order === "mdy" ? " on" : "")} aria-pressed={order === "mdy"} onClick={() => setOrder("mdy")}>{b.mdy} — month first</button>
              </span></span></div>); })()}
          <div className="of-check"><span className="i" aria-hidden="true">✓</span><span><b>Read {plural(m.items.length)}.</b> {m.columns.item ? <>The item from “{m.columns.item}”, </> : null}the amount from “{m.columns.amount}”{m.columns.date ? <>, the day from “{m.columns.date}”</> : null}.</span></div>
          {v.need.length > 0 && <div className="of-check"><span className="i" aria-hidden="true">📅</span><span><b>{needWords}</b> ({fmt(sumOf(v.need.map((i) => m.items[i])))}). <button type="button" className="link-btn" onClick={() => setShowNeed(!showNeed)}>{showNeed ? "hide them" : "see them"}</button>
            {showNeed && <span className="of-list">{v.need.map((i) => <span key={i}>{m.items[i].item} — {officeWhole(m.items[i].amount)}{m.items[i].spent_on ? ` (${format(fromKey(m.items[i].spent_on), "d MMM")})` : ""}</span>)}</span>}</span></div>}
          {m.total && (Math.abs(m.total.amount - v.all) > 1
            ? <div className="of-check"><span className="i" aria-hidden="true">Σ</span><span><b>The sheet's own total says {fmt(m.total.amount)}.</b> All {plural(m.items.length)} add up to {fmt(v.all)} — the sheet's sum probably stops a few rows early.</span></div>
            : <div className="of-check"><span className="i" aria-hidden="true">✓</span><span><b>Matches the sheet's own total,</b> {fmt(m.total.amount)}.</span></div>)}
          {(m.leftOut.length > 0 || m.total || m.skipped > 0) && <div className="of-check"><span className="i" aria-hidden="true">⊘</span><span><b>Left out:</b> {[m.leftOut.length && `the ${m.leftOut.map((h) => `“${h}”`).join(" and ")} column${m.leftOut.length > 1 ? "s" : ""}`, m.total && "the total row", m.skipped && `${m.skipped} row${m.skipped > 1 ? "s" : ""} with no amount`].filter(Boolean).join(", ")}.</span></div>}
          {checking
            ? <div className="of-check" aria-live="polite"><span className="i" aria-hidden="true">…</span><span>checking which of these are in Duo already…</span></div>
            : checkErr
            ? <div className="of-check"><span className="i" aria-hidden="true">⚠</span><span><b>Duo couldn't check for repeats just now</b> — reopen this page in a moment, or look before you bring it in.</span></div>
            : v.repeats.size === 0
            ? <div className="of-check"><span className="i" aria-hidden="true">✓</span><span><b>None of these are in Duo already.</b></span></div>
            : <div className="of-check"><span className="i" aria-hidden="true">↺</span><span><b>{v.repeats.size === m.items.length - v.need.length ? (v.need.length ? "Every dated item here is in Duo already." : "Everything here is in Duo already.") : `${plural(v.repeats.size)} look like ones already in Duo`}</b> (same day, same amount){repeatsIn ? " — bringing them in anyway." : " — left out so nothing is counted twice."} <button type="button" className="link-btn" onClick={() => setRepeatsIn(!repeatsIn)}>{repeatsIn ? "leave them out" : "bring them in anyway"}</button></span></div>}
        </section>

        </div><div className="of-right">
        {preview.length > 0 && (
          <section className="sp-card of-preview">
            <h4>How it will look <small>{preview.length} {preview.length === 1 ? "day" : "days"}</small></h4>
            {preview.slice(0, showAll ? preview.length : 2).map((g) => (
              <div key={g.d} className="of-pv-day">
                <div className="t"><span>{dayName(g.d)}</span><b>{fmt(g.amt)}</b></div>
                {g.rows.slice(0, showAll ? g.rows.length : 3).map((x) => <div className={"of-it ro" + (/^misc/i.test(x.item) ? " misc" : "")} key={x.id}><span className="n">{x.item}</span><span className="a">{officeWhole(x.amount)}</span></div>)}
                {!showAll && g.rows.length > 3 && <div className="say-hint of-more">＋ {g.rows.length - 3} more that day</div>}
              </div>
            ))}
            <button type="button" className="link-btn" onClick={() => setShowAll(!showAll)}>{showAll ? "show less" : "show every row"}</button>
          </section>
        )}
        </div></div>

        <div className="of-links"><button type="button" className="link-btn" onClick={() => fileRef.current?.click()}>choose another file</button><span aria-hidden="true">·</span><Link className="link-btn" href="/office">← not now</Link></div>
        <div className="of-bring">
          <button className="save-btn" disabled={busy || blocked || !v.rows.length} onClick={bring}>
            {busy ? "bringing it in…" : askOrder ? "say which way your dates go ↑" : checking ? "checking for repeats…" : blocked ? `${plural(v.need.length)} still ${v.need.length === 1 ? "needs" : "need"} a day ↑` : !v.rows.length ? "nothing new to bring in 💛" : `Bring in ${plural(v.rows.length)} 💛`}
          </button>
        </div>
      </>}
    </div>
  );
}
