"use client";
import { Fragment, useLayoutEffect, useMemo, useRef, useState, useEffect } from "react";
import { format } from "date-fns";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import { acctEmoji } from "@/components/AccountForm";
import { IncomeSheet, MoveSheet, BankSheet, CardSheet, WALLET_COLORS } from "@/components/MoneySheets";
import StatementUpload from "@/components/StatementUpload";
import Sheet from "@/components/Sheet";
import CountUp from "@/components/CountUp";
import EntryEditSheet from "@/components/EntryEditSheet";
import OfficeEditSheet from "@/components/OfficeEditSheet";
import { fetchMoney, fetchLatest, fetchCardRows, trackedOf } from "@/lib/queries/money";
import { linesOn, byDay } from "@/lib/latest";
import { balanceOf, flowOf, nextCheckOf, checkDue, shortDay, shiftDay } from "@/lib/balance";
import { officeFmt } from "@/lib/office";
import { fmt, todayKey, fromKey } from "@/lib/format";
import { walletNames } from "@/lib/nav";

const colorOf = (a, all) => a.color || WALLET_COLORS[Math.max(0, all.findIndex((x) => x.id === a.id)) % WALLET_COLORS.length];
const OUTS = [["office", "🏢 Office", "#E8A95B"], ["general", "🍜 General", "var(--coral)"], ["cashOut", "💵 Cash taken out", "#C9B49A"], ["sent", "🤝 Sent to someone", "#8E9CC9"], ["moved", "↗️ Moved to other cards", "#9FB8AD"]];

/** Accounts 💼 ("Zain's money") — a wallet of the cards that keep a balance. One card is in front; tap one behind it
 *  and it's pulled out to the right and dropped in front, while the old one tucks back in from the left (the "shuffle").
 *  A balance is the bank's latest number plus what was logged on that card after its day (lib/balance.js). */
export default function AccountsPage() {
  const { supabase, couple, me, partner, accounts, myAccounts, tz, moneyReady, officeReady, nameOf } = useDuo();
  const today = todayKey(tz), month = today.slice(0, 7);
  const tracked = useMemo(() => trackedOf(accounts), [accounts]);
  const key = tracked.map((a) => `${a.id}:${a.opening_on}:${a.opening_balance}`).join(",");
  const [d, refresh, error] = useLive(["statements", "income", "account_moves", "office_expenses", "entries"], async () => {
    if (!couple || !moneyReady || !tracked.length) return null;
    return fetchMoney(supabase, couple, tracked, { tz, month, officeReady });
  }, [key, month, moneyReady, officeReady], "accounts");
  // the newest few rows on each card, for the 3 lines on the card in front (lib/latest.js)
  const [lat, , latErr] = useLive(["statements", "income", "account_moves", "office_expenses", "entries"], async () => {
    if (!couple || !moneyReady || !tracked.length) return null;
    return fetchLatest(supabase, couple, tracked, { tz, officeReady });
  }, [key, moneyReady, officeReady], "accounts-latest");
  const [setup, setSetup] = useState(false);

  const owners = [...new Set(tracked.map((a) => a.owner_id))];
  const title = (walletNames({ me, partner, accounts }).label || "Accounts") + " 💼";
  if (!moneyReady) return <><h2 className="pane-title">Accounts 💼</h2><div className="scrap-empty">Balances aren't ready on this server yet 💛</div></>;
  if (!tracked.length) {
    const cards = myAccounts.filter((a) => a.kind !== "cash");
    return (
      <>
        <h2 className="pane-title">Accounts 💼</h2>
        <div className="sp-card of-off">
          <p className="say">a wallet for your bank accounts <span aria-hidden="true">💼</span></p>
          <p className="of-off-p">Tell Duo what the bank shows today. It keeps the balance going from what you log — and about once a month it asks for the bank's number again. {partner ? `${partner.display_name} can see it; only you change it.` : ""}</p>
          <button className="save-btn" style={{ marginTop: 12 }} onClick={() => setSetup(true)}>{cards.length ? "Keep a balance for a card 💛" : "Add a bank account 💛"}</button>
        </div>
        <CardSheet open={setup} onClose={() => setSetup(false)} acct={null} today={today} mine={myAccounts} />
      </>
    );
  }
  if (!d) return (<><h2 className="pane-title">{title}</h2>
    {error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <PageWait what="the wallet" />}</>);
  return <Wallet d={d} lat={lat} latErr={!!latErr} tracked={tracked} today={today} month={month} title={title} owners={owners} error={error} refresh={refresh} />;
}

/** The page's name. Its one owner can tap it and call it something else ("His Income Stream"); empty goes back to "<name>'s money". */
function Title({ title, canRename }) {
  const { supabase, me, reload, toast } = useDuo();
  const [edit, setEdit] = useState(null);
  if (!canRename) return <h2 className="pane-title">{title}</h2>;
  async function save() {
    const v = (edit || "").trim().replace(/\s+/g, " ").slice(0, 30) || null;
    setEdit(null);
    if (v === (me.wallet_name || null)) return;
    const { error } = await supabase.from("profiles").update({ wallet_name: v }).eq("id", me.id);
    if (error) toast("that didn't save — " + error.message); else { await reload(); toast(v ? `called “${v}” now 💛` : "back to its first name 💛"); }
  }
  if (edit !== null) return (
    <div className="acc-rename"><input className="note-input" autoFocus maxLength={30} value={edit} aria-label="name this page" placeholder={`${me.display_name}'s money`}
      onChange={(e) => setEdit(e.target.value)} onBlur={save} onKeyDown={(e) => { if (e.key === "Enter") e.currentTarget.blur(); if (e.key === "Escape") setEdit(null); }} /></div>
  );
  return <h2 className="pane-title"><button type="button" className="acc-title" aria-label={`${title} — rename this page`} onClick={() => setEdit(me.wallet_name || "")}>{title}</button></h2>;
}

function Wallet({ d, lat, latErr, tracked, today, month, title, owners, error, refresh }) {
  const { me, myAccounts, nameOf, accountOf, categories } = useDuo();
  const [frontId, setFrontId] = useState(null);
  const [sheet, setSheet] = useState(null); // { kind: income | move | bank | card | line | all | entry | office, row?, acct?, line? }
  // each card's transactions as lines, newest first (lib/latest.js): the card in front shows 3
  // statementAccount: a transfer both cards' statements saved is one line, this card's own copy (decision 13)
  const stAcct = useMemo(() => new Map(d.statements.map((s) => [s.id, s.account_id])), [d.statements]);
  const lineOpts = useMemo(() => ({ catOf: (id) => categories.find((c) => c.id === id) || null, accountOf, emojiOf: acctEmoji, statementAccount: (id) => stAcct.get(id) || null }), [categories, accountOf, stAcct]);
  const lines = useMemo(() => (lat ? Object.fromEntries(tracked.map((a) => [a.id, lat[a.id] ? linesOn(a, lat[a.id], lineOpts) : []])) : null), [lat, tracked, lineOpts]);
  const front = tracked.find((a) => a.id === frontId) || tracked[0];
  const bals = useMemo(() => Object.fromEntries(tracked.map((a) => [a.id, balanceOf(a, d)])), [d, tracked]);
  // office money isn't all yours: an account marked "holds office money" stays out of the total and gets its own line
  const own = tracked.filter((a) => !a.holds_office), office = tracked.filter((a) => a.holds_office);
  const total = own.reduce((s, a) => s + (bals[a.id]?.amount || 0), 0);
  const officeTotal = office.reduce((s, a) => s + (bals[a.id]?.amount || 0), 0);
  const flow = useMemo(() => flowOf(month, tracked, d), [d, tracked, month]);
  const iOwn = tracked.some((a) => a.owner_id === me.id);
  const mineTracked = tracked.filter((a) => a.owner_id === me.id);
  const due = mineTracked.filter((a) => checkDue(bals[a.id]?.start, today));
  // the stack, back to front: the card you put first sits in front, the next closest behind it, the last furthest back
  const order = [...tracked.filter((a) => a.id !== front.id).reverse(), front];
  const isMine = front.owner_id === me.id;
  const b = bals[front.id];
  // the front card's bank numbers, newest first (a few)
  const sts = d.statements.filter((s) => s.account_id === front.id).sort((x, y) => y.period_end.localeCompare(x.period_end) || String(y.created_at).localeCompare(String(x.created_at))).slice(0, 4);

  /* the shuffle: measure every card, let React reorder them, then animate each from where it was (FLIP) */
  const cardRefs = useRef({}), underRef = useRef(), flip = useRef(null);
  function bring(id) {
    const calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    if (id === front.id) { if (!calm) cardRefs.current[id]?.animate([{ transform: "none" }, { transform: "translateY(-6px)" }, { transform: "none" }], { duration: 300, easing: "cubic-bezier(.2,.8,.2,1)" }); return; }
    const first = {};
    for (const [k, el] of Object.entries(cardRefs.current)) if (el) first[k] = el.getBoundingClientRect().top;
    flip.current = { first, from: front.id, to: id };
    setFrontId(id);
  }
  useLayoutEffect(() => {
    const f = flip.current; flip.current = null;
    if (!f || matchMedia("(prefers-reduced-motion: reduce)").matches) return;
    const ease = "cubic-bezier(.45,0,.2,1)";
    for (const [id, el] of Object.entries(cardRefs.current)) {
      if (!el || f.first[id] == null) continue;
      const dy = f.first[id] - el.getBoundingClientRect().top;
      const kf = id === f.to
        ? [{ transform: `translateY(${dy}px)` }, { transform: `translate(28px, ${dy * 0.45}px) rotate(3deg) scale(1.04)`, offset: 0.45 }, { transform: "none" }]
        : id === f.from
          ? [{ transform: `translateY(${dy}px)` }, { transform: `translate(-30px, ${dy * 0.55}px) rotate(-4deg) scale(.95)`, offset: 0.4 }, { transform: "none" }]
          : [{ transform: `translateY(${dy}px)` }, { transform: "none" }];
      el.animate(kf, { duration: 720, easing: ease });
      const fade = (sel, a, z) => el.querySelector(sel)?.animate([{ opacity: a }, { opacity: z }], { duration: 260, easing: "ease-out" });
      if (id === f.to) { fade(".wc-amt", 1, 0); fade(".wc-lbl", 0, 0.75);
        el.querySelector(".wl-face")?.animate([{ opacity: 0, transform: "translateY(8px)" }, { opacity: 1, transform: "none" }], { duration: 380, delay: 220, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }); el.querySelector(".wc-big")?.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 360, delay: 120, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }); }
      if (id === f.from) { fade(".wc-amt", 0, 1); fade(".wc-lbl", 0.75, 0); }
    }
    underRef.current?.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 160, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
  }, [front.id]);

  /* arriving: for the first moments on the page the cards fan out of the front one like a deck, the numbers count up
     and the rest rises in (CSS .acc-arrive). Then the class goes, so tapping a card never replays any of it. */
  const [arriving, setArriving] = useState(true);
  useEffect(() => { const t = setTimeout(() => setArriving(false), 2200); return () => clearTimeout(t); }, []);

  const W = Math.max(flow.came, flow.out) || 1;
  const mName = format(fromKey(month + "-01"), "MMMM");
  // only from the day Duo's balance starts: before it, Duo has nothing to compare with (and a number for an
  // earlier day doesn't change the balance — the newer one keeps counting)
  const expectedOn = (a, day) => { const b = balanceOf(a, d, { asOf: day }); return b && day >= b.start.on ? b.amount : null; };
  const startOn = (a) => balanceOf(a, d)?.start.on ?? null;

  return (
    <div className={"acc-page" + (arriving ? " acc-arrive" : "")}>
      <Title title={title} canRename={iOwn && owners.length === 1} />
      <LoadError error={error} onRetry={refresh} what="the latest" />
      {!iOwn && owners.length === 1 && <div className="of-whose">{nameOf(owners[0])} keeps these up to date — you can see everything 💛</div>}
      <div className="acc-sum"><span className="k">about, across {own.length} {own.length === 1 ? "account" : "accounts"}</span><span className="v"><i>Rs</i><CountUp n={total} f={(x) => Math.round(x).toLocaleString("en-PK")} ms={1000} /></span></div>
      {office.length > 0 && <div className="acc-sum acc-office"><span className="k" title={office.map((a) => a.name).join(", ")}>🏢 office money, kept apart</span><span className="v"><i>Rs</i><CountUp n={officeTotal} f={(x) => Math.round(x).toLocaleString("en-PK")} ms={1000} /></span></div>}
      {due.length > 0 && <div className="acc-remind" role="status">🧾 <span><b>Balance check time.</b> {due.length === 1 ? `${due[0].name}: add a statement` : "Tap an account 🧾 and add a statement"}, or type what the bank says.</span></div>}

      <div className="wallet" role="list" aria-label="the accounts — tap one to bring it to the front">
        {order.map((a, idx) => {
          const ab = bals[a.id], isFront = a.id === front.id, isDue = a.owner_id === me.id && checkDue(ab?.start, today);
          return (
            <div key={a.id} role="listitem" ref={(el) => { cardRefs.current[a.id] = el; }}
              className={"wcard" + (isFront ? " front" : "") + (a.design && a.design !== "plain" ? " w-" + a.design : "")}
              style={{ "--c": colorOf(a, tracked), "--k": order.length - 1 - idx }} aria-current={isFront || undefined}>
              <button type="button" className="wc-hit" onClick={() => bring(a.id)}
                aria-label={`${a.name}: about ${ab ? fmt(ab.amount) : "no balance yet"}${isFront ? "" : " — bring it to the front"}`} />
              {/* the card's own look (its design, chosen on "this card ✎", the same one Budget's card uses) */}
              {a.design === "silver" ? <span className="wc-deco" aria-hidden="true"><i /><i /></span> : a.design === "teal" || a.design === "blue" ? <span className="wc-deco" aria-hidden="true" /> : null}
              <div className="wc-h"><span className="wc-nm">{acctEmoji(a)} {a.name}</span>
                <span className="wc-rt"><span className="wc-amt">{isDue ? "🧾 " : ""}{ab ? fmt(ab.amount) : "—"}</span><span className="wc-lbl">{a.label || ""}</span></span></div>
              <div className="wc-big"><i>about</i>{ab ? <CountUp n={ab.amount} f={(x) => fmt(Math.round(x))} delay={150} /> : "—"}</div>
              <div className="wc-wk">{ab ? <>bank said {officeFmt(ab.start.amount)} on {shortDay(ab.start.on)}{ab.items.length ? ` · ${ab.since < 0 ? "−" : "+"}${officeFmt(Math.abs(ab.since))} since` : ""}</> : "no starting balance yet"}</div>
              {isFront && !lines && latErr && <div className="wl-face"><p className="wl-none">couldn't load this card's latest lines just now</p></div>}
              {isFront && lines && <Latest lines={lines[a.id] || []} today={today} onLine={(l) => setSheet({ kind: "line", line: l })} onAll={() => setSheet({ kind: "all", acct: a })} />}
            </div>
          );
        })}
      </div>

      <div className="w-under" ref={underRef} aria-live="polite">
        {b ? <>
          <div className={"wu-foot" + (isMine && checkDue(b.start, today) ? " due" : "")}>
            <span>{isMine && checkDue(b.start, today) ? "🧾 balance check time" : checkDue(b.start, today) ? "a balance check is due" : `next check around ${shortDay(nextCheckOf(b.start))}`}</span>
            {isMine && <button type="button" className="chipbtn" onClick={() => setSheet({ kind: "bank", acct: front })}>the bank says…</button>}
          </div>
        </> : <div className="wu-ev"><span>{isMine ? "give it a starting balance to see it here" : "no starting balance yet"}</span><span /></div>}
        {isMine && <div className="wu-links"><StatementUpload acct={front} /><button type="button" className="link-btn" onClick={() => setSheet({ kind: "card", acct: front })}>this card ✎</button></div>}
        {sts.length > 0 && <div className="wu-sts">{sts.map((s) => (
          <div key={s.id} className="wu-st"><span>{s.entered === "read" ? `🧾 statement · ${s.period_start ? shortDay(s.period_start) + " – " : ""}${shortDay(s.period_end)}` : `${s.user_id === me.id ? "you" : nameOf(s.user_id)} typed ${officeFmt(Number(s.closing_balance))} · ${shortDay(s.period_end)}`}</span>{isMine && <RemoveCheck st={s} />}</div>
        ))}</div>}
      </div>

      <section className="sp-card acc-flow">
        <h4>{mName} so far</h4>
        {flow.came ? <>
          <div className="af-bar" aria-hidden="true">{OUTS.filter(([k]) => flow[k]).map(([k, , c]) => <span key={k} style={{ width: `${(flow[k] / W) * 100}%`, background: c }} />)}{flow.left > 0 && <span className="left" style={{ width: `${(flow.left / W) * 100}%` }} />}</div>
          <div className="af-leg">
            <span className="k">⬇ came in</span><span className="v">{fmt(flow.came)}</span>
            {/* money from one of your own cards Duo keeps no balance for came in too (decision 24, the other half of 14) */}
            {flow.movedIn > 0 && <><span className="k sub">↙️ of it, from other cards</span><span className="v sub">{fmt(flow.movedIn)}</span></>}
            {flow.refund > 0 && <><span className="k sub">↩️ of it, refunds</span><span className="v sub">{fmt(flow.refund)}</span></>}
            {OUTS.filter(([k]) => flow[k]).map(([k, l, c]) => <Fragment key={k}><span className="k"><i style={{ background: c }} />{l}</span><span className="v">−{fmt(flow[k])}</span></Fragment>)}
            <span className="k tot">{flow.left >= 0 ? "stayed in the accounts" : "more went out than came in"}</span><span className="v tot">{fmt(Math.abs(flow.left))}</span>
          </div>
          {flow.left < 0 && <p className="af-say">{fmt(-flow.left)} more went out than came in — from what was already there.</p>}
        </> : <>
          <p className="af-say">No income logged for {mName} yet.{flow.out ? " What went out:" : ""}</p>
          {flow.out > 0 && <div className="af-leg">{OUTS.filter(([k]) => flow[k]).map(([k, l, c]) => <Fragment key={k}><span className="k"><i style={{ background: c }} />{l}</span><span className="v">{fmt(flow[k])}</span></Fragment>)}</div>}
        </>}
      </section>

      {mineTracked.length > 0 && (
        <div className="acc-btns">
          <button type="button" className="save-btn" onClick={() => setSheet({ kind: "income" })}>＋ income</button>
          <button type="button" className="acc-quiet" onClick={() => setSheet({ kind: "move" })}>move money</button>
        </div>
      )}
      {myAccounts.some((a) => a.kind !== "cash") && <button type="button" className="link-btn acc-more" onClick={() => setSheet({ kind: "card", acct: null })}>＋ keep a balance for another card</button>}

      <IncomeSheet open={sheet?.kind === "income"} onClose={() => setSheet(null)} row={sheet?.row} today={today} intoChoices={myAccounts} startInto={isMine ? front.id : null} />
      <MoveSheet open={sheet?.kind === "move"} onClose={() => setSheet(null)} row={sheet?.row} today={today} mine={myAccounts} startFrom={isMine ? front.id : null}
        bankAcct={sheet?.row?.statement_id ? d?.statements?.find((s) => s.id === sheet.row.statement_id)?.account_id ?? null : null} />
      <BankSheet open={sheet?.kind === "bank"} onClose={() => setSheet(null)} acct={sheet?.acct} today={today} mine={myAccounts} expectedOn={expectedOn} startOn={startOn} />
      <CardSheet open={sheet?.kind === "card"} onClose={() => setSheet(null)} acct={sheet?.acct} today={today} mine={myAccounts} />
      <LineSheet line={sheet?.kind === "line" ? sheet.line : null} acct={sheet?.line ? tracked.find((a) => a.id === sheet.acctId) || front : front} today={today}
        onClose={() => setSheet(null)} onEdit={(l) => setSheet(l.table === "income" ? { kind: "income", row: l.row } : l.table === "account_moves" ? { kind: "move", row: l.row }
          : l.table === "entries" ? { kind: "entry", row: l.row } : { kind: "office", row: l.row })} />
      <AllSheet open={sheet?.kind === "all"} acct={sheet?.acct} today={today} lineOpts={lineOpts} onClose={() => setSheet(null)} onLine={(l, acct) => setSheet({ kind: "line", line: l, acctId: acct.id })} />
      <EntryEditSheet entry={sheet?.kind === "entry" ? sheet.row : null} onClose={() => setSheet(null)} />
      <OfficeEditSheet row={sheet?.kind === "office" ? sheet.row : null} onClose={() => setSheet(null)} />
    </div>
  );
}

/** Take a bank number back out (two taps): the balance goes back to the one before it. A statement read from a file
 *  also takes out everything it added and puts matched entries back on the card they were on (remove_statement). */
function RemoveCheck({ st }) {
  const { supabase, couple, accountOf, toast } = useDuo();
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 6000); return () => clearTimeout(t); }, [armed]);
  async function go() {
    if (!armed) { setArmed(true); return; }
    if (st.entered === "read") {
      // another card's statement that showed one of this statement's transfers counts on it ("move:<id>",
      // lib/statements/review.js): taking this one out first would leave that card off by the transfer — and
      // reading this one again would take it off a second time. That one goes first (Reviewer 5).
      const [{ data: mv, error: e1 }, { data: sts, error: e2 }] = await Promise.all([
        supabase.from("account_moves").select("id").eq("statement_id", st.id),
        supabase.from("statements").select("id,account_id,ignored").eq("couple_id", couple.id).neq("id", st.id),
      ]);
      if (e1 || e2) { setArmed(false); toast("couldn't check it just now — try again"); return; }
      const notes = new Set((mv || []).map((m) => "move:" + m.id));
      const leans = (sts || []).find((x) => Array.isArray(x.ignored) && x.ignored.some((i) => notes.has(i)));
      if (leans) { setArmed(false); toast(`${accountOf(leans.account_id)?.name || "Another card"}'s statement shows a transfer on this one too — take that statement out first 💛`); return; }
    }
    // a typed number's difference ("log it as General / Office / income" under "the bank says") was saved just before
    // it and was inside it; without the number it would count as real money — it goes with it (the audit, 8 Dec)
    let diff = [];
    if (st.entered !== "read" && st.created_at) {
      const lo = new Date(Date.parse(st.created_at) - 120000).toISOString(), hi = st.created_at;
      const near = (q) => q.eq("account_id", st.account_id).eq("user_id", st.user_id).is("statement_id", null).gte("created_at", lo).lte("created_at", hi);
      const found = await Promise.all([
        near(supabase.from("entries").select("id,amount").eq("note", "not logged (bank check)")).then((r) => ({ t: "entries", ...r })),
        near(supabase.from("office_expenses").select("id,amount").eq("item", "Not logged (bank check)")).then((r) => ({ t: "office_expenses", ...r })),
        near(supabase.from("income").select("id,amount").eq("note", "from the bank check")).then((r) => ({ t: "income", ...r })),
      ]);
      if (found.some((f) => f.error)) { setArmed(false); toast("couldn't check it just now — try again"); return; }
      diff = found.flatMap((f) => (f.data || []).map((r) => ({ t: f.t, id: r.id, amount: Number(r.amount) })));
      for (const d of diff) {
        const { error } = await supabase.from(d.t).delete().eq("id", d.id);
        if (error) { setArmed(false); toast("couldn't remove it — " + error.message); return; }
      }
    }
    const { error } = st.entered === "read" ? await supabase.rpc("remove_statement", { p_id: st.id }) : await supabase.from("statements").delete().eq("id", st.id);
    const gone = diff.length ? ` — and the ${officeFmt(diff.reduce((t, d) => t + d.amount, 0))} "not logged" it added` : "";
    if (error) toast("couldn't remove it — " + error.message); else toast(st.entered === "read" ? "statement removed — everything it added is gone 💛" : `the ${shortDay(st.period_end)} number is gone${gone} 💛`);
  }
  return <button type="button" className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={go}>{armed ? "really? tap again 🥺" : "remove"}</button>;
}

/* ── the latest 3 on a card (Zain, 5 Dec) ─────────────────────────────────────────────────────────────────────
   Newest on top, always (lib/latest.js). Each line is a piece of smoky glass on the card: his settings from
   ../mockups/wallet/duo-wallet-smoky.html — darkness 25%, frost 40px, shine 42%, glow 40% (CSS: .wl-face, .wl). */

const dayWord = (k, today) => (k === today ? "today" : k === shiftDay(today, -1) ? "yesterday" : shortDay(k));
const signed = (l) => (l.dir === "in" ? "+" : "−") + officeFmt(l.amount);

function useWho() {
  const { me, nameOf } = useDuo();
  return (l) => (l.by === me.id ? "you" : nameOf(l.by));
}

/** One line: icon · name · "bank" or "✎ you" · day · what it counts as · amount. */
function Line({ l, today, onClick }) {
  const who = useWho()(l);
  return (
    <button type="button" className="wl" onClick={onClick}
      aria-label={`${l.dir === "in" ? "came in" : "went out"}: ${l.name}, ${signed(l)}, ${dayWord(l.day, today)}, ${l.bank ? "from the bank's statement" : "logged by " + who}`}>
      <span className="wl-ic" aria-hidden="true">{l.emoji}</span>
      <span className="wl-t">
        <span className="wl-nm">{l.name}</span>
        <span className="wl-sb"><span className={"wl-tag " + (l.bank ? "bank" : "you")}>{l.bank ? "bank" : "✎ " + who}</span>{dayWord(l.day, today)}{l.table !== "account_moves" ? ` · ${l.what}` : ""}</span>
      </span>
      <span className={"wl-amt" + (l.dir === "in" ? " in" : "")}>{signed(l)}</span>
    </button>
  );
}

function Latest({ lines, today, onLine, onAll }) {
  const top = lines.slice(0, 3);
  return (
    <div className="wl-face">
      {top.length ? top.map((l) => <Line key={l.key} l={l} today={today} onClick={() => onLine(l)} />)
        : <p className="wl-none">nothing on this card yet — it shows here as soon as something is logged 💛</p>}
      {lines.length > 0 && <div className="wl-ff"><button type="button" className="wl-all" onClick={onAll}>See all ›</button></div>}
    </div>
  );
}

/** Tap a line: version A of ../mockups/wallet/duo-wallet-line-popup-options.html (Zain, 5 Dec) — icon, name and amount; one sentence
 *  (where it went, which day) with what it counts as; a two-step track "✎ logged → 🧾 on the statement";
 *  one coloured button (edit — only on your own lines, not on ones a statement added) and "done". */
function LineSheet({ line: l, acct, today, onClose, onEdit }) {
  const { me } = useDuo();
  const who = useWho();
  const open = !!l;
  const mine = l && l.by === me.id;
  const bankShort = (acct?.label || acct?.name || "").split(" ·")[0];
  const dw = l ? dayWord(l.day, today) : "";
  const when = l ? <span className="lp-when">{dw === shortDay(l.day) ? <>on <b>{dw}</b></> : <><b>{dw}</b> ({shortDay(l.day)})</>}.</span> : null;
  const card = acct ? <b>{acctEmoji(acct)} {acct.name}</b> : null;
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet money-sheet lp-sheet">
      {l && <>
        <div className="lp-head">
          <span className="lp-ic" aria-hidden="true">{l.emoji}</span>
          <div className="lp-nm">{l.name}</div>
          <div className={"lp-amt" + (l.dir === "in" ? " in" : "")}>{signed(l)}</div>
        </div>
        <p className="lp-say">{l.dir === "in" ? "Came into" : "Went out of"} {card} {when}</p>
        <p className="lp-pills"><span className="lp-pill">{l.table === "account_moves" ? l.what : <>counts as {l.what}</>}</span></p>
        <div className="lp-track" role="group" aria-label="where this line is">
          <div className="lp-step">
            <span className={"lp-dot" + (l.hand ? " done" : " skip")} aria-hidden="true">{l.hand ? "✓" : "–"}</span>
            <small>{l.hand ? <><b>✎ logged</b> by {who(l)}{l.bank && l.handName && l.handName !== l.name ? <><br />as “{l.handName}”</> : null}</> : <>not logged<br />by hand</>}</small>
          </div>
          <span className={"lp-rail" + (l.bank ? " done" : "")} aria-hidden="true" />
          <div className="lp-step">
            <span className={"lp-dot" + (l.bank ? " done" : "")} aria-hidden="true">{l.bank ? "✓" : "🧾"}</span>
            <small>{l.bank ? <><b>🧾 on the {bankShort}</b><br />statement{!l.hand && l.dir === "out" && l.table !== "account_moves" ? " — added it" : ""}</> : <>on the {bankShort}<br />statement — <b>not yet</b></>}</small>
          </div>
        </div>
        <div className="lp-btns">
          {/* a line a statement added (refunds and corrections included) has no edit: the bank's number already holds
              it, so an edit could never change the balance — it goes when its statement is taken out (decision 7, 6 Dec) */}
          {mine && !(l.bank && !l.hand) && !(l.table === "account_moves" && (l.row.kind === "refund" || l.row.kind === "adjust")) && <button type="button" className="save-btn" onClick={() => onEdit(l)}>✎ edit</button>}
          <button type="button" className="ghost-btn lp-done" onClick={onClose}>done</button>
        </div>
      </>}
    </Sheet>
  );
}

/** "See all": everything on one card, in and out, by day, newest first. Read when it opens. */
function AllSheet({ open, acct, today, lineOpts, onClose, onLine }) {
  const { supabase, couple, tz, officeReady } = useDuo();
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  useEffect(() => {
    if (!open || !acct) return;
    let live = true; setRows(null); setErr(null);
    fetchCardRows(supabase, couple, acct, { tz, officeReady }).then((r) => live && setRows(r), (e) => live && setErr(e));
    return () => { live = false; };
  }, [open, acct?.id]);
  const lines = useMemo(() => (rows && acct ? linesOn(acct, rows, lineOpts) : []), [rows, acct, lineOpts]);
  const inn = lines.filter((l) => l.dir === "in").reduce((s, l) => s + l.amount, 0), out = lines.filter((l) => l.dir === "out").reduce((s, l) => s + l.amount, 0);
  return (
    <Sheet open={open} onClose={onClose} className="add-sheet money-sheet wl-sheet wl-allsheet">
      {acct && <>
        <div className="ms-title">{acctEmoji(acct)} {acct.name} · everything</div>
        {err ? <p className="wl-why">couldn't load this card's list — try again in a moment 💛</p>
          : !rows ? <p className="wl-why" aria-live="polite">opening the list… 💛</p>
          : !lines.length ? <p className="wl-why">nothing on this card yet 💛</p>
          : <>
            <p className="wl-tot">{inn > 0 && <>in <b className="in">+{officeFmt(inn)}</b> · </>}{out > 0 && <>out <b>−{officeFmt(out)}</b> · </>}newest on top</p>
            <div className={"wl-list" + (acct.design && acct.design !== "plain" ? " w-" + acct.design : "")}>
              {byDay(lines).map((g) => (
                <section key={g.day} className="wl-day">
                  <h5>{dayWord(g.day, today) === shortDay(g.day) ? shortDay(g.day) : `${dayWord(g.day, today)} · ${shortDay(g.day)}`}</h5>
                  {g.lines.map((l) => <Line key={l.key} l={l} today={today} onClick={() => onLine(l, acct)} />)}
                </section>
              ))}
            </div>
          </>}
        <div className="lp-btns"><button type="button" className="ghost-btn lp-done" onClick={onClose}>done</button></div>
      </>}
    </Sheet>
  );
}

