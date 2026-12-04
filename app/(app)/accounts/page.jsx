"use client";
import { Fragment, useLayoutEffect, useMemo, useRef, useState, useEffect } from "react";
import { format } from "date-fns";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import { acctEmoji } from "@/components/AccountForm";
import { IncomeSheet, MoveSheet, BankSheet, CardSheet, WALLET_COLORS } from "@/components/MoneySheets";
import StatementUpload from "@/components/StatementUpload";
import { fetchMoney, trackedOf } from "@/lib/queries/money";
import { balanceOf, flowOf, nextCheckOf, checkDue, shortDay } from "@/lib/balance";
import { officeFmt } from "@/lib/office";
import { fmt, todayKey, fromKey } from "@/lib/format";
import { walletNames } from "@/lib/nav";

const colorOf = (a, all) => a.color || WALLET_COLORS[Math.max(0, all.findIndex((x) => x.id === a.id)) % WALLET_COLORS.length];
const OUTS = [["office", "🏢 Office", "#E8A95B"], ["general", "🍜 General", "var(--coral)"], ["cashOut", "💵 Cash taken out", "#C9B49A"], ["sent", "🤝 Sent to someone", "#8E9CC9"]];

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
  }, [key, month, moneyReady, officeReady]);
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
          <p className="of-off-p">Tell Duo what the bank shows today. It keeps the balance going from what you log — and every two weeks it asks for the bank's number again. {partner ? `${partner.display_name} can see it; only you change it.` : ""}</p>
          <button className="save-btn" style={{ marginTop: 12 }} onClick={() => setSetup(true)}>{cards.length ? "Keep a balance for a card 💛" : "Add a bank account 💛"}</button>
        </div>
        <CardSheet open={setup} onClose={() => setSetup(false)} acct={null} today={today} mine={myAccounts} />
      </>
    );
  }
  if (!d) return (<><h2 className="pane-title">{title}</h2>
    {error ? <LoadError error={error} onRetry={refresh} what="this page" /> : <div className="scrap-empty" aria-live="polite">opening the wallet… 💛</div>}</>);
  return <Wallet d={d} tracked={tracked} today={today} month={month} title={title} owners={owners} error={error} refresh={refresh} />;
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

function Wallet({ d, tracked, today, month, title, owners, error, refresh }) {
  const { me, myAccounts, nameOf, accountOf } = useDuo();
  const [frontId, setFrontId] = useState(null);
  const [sheet, setSheet] = useState(null); // { kind: income | move | bank | card, row?, acct? }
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
      if (id === f.to) { fade(".wc-amt", 1, 0); fade(".wc-lbl", 0, 0.75); el.querySelector(".wc-big")?.animate([{ opacity: 0, transform: "translateY(6px)" }, { opacity: 1, transform: "none" }], { duration: 360, delay: 120, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" }); }
      if (id === f.from) { fade(".wc-amt", 0, 1); fade(".wc-lbl", 0.75, 0); }
    }
    underRef.current?.animate([{ opacity: 0, transform: "translateY(10px)" }, { opacity: 1, transform: "none" }], { duration: 320, delay: 160, easing: "cubic-bezier(.2,.8,.2,1)", fill: "backwards" });
  }, [front.id]);

  // what changed on the front card since the bank's number: office and General folded, income and moves one by one
  const since = useMemo(() => {
    if (!b) return [];
    const out = [], office = b.items.filter((x) => x.kind === "office"), gen = b.items.filter((x) => x.kind === "general");
    const sum = (l) => l.reduce((s, x) => s + x.amount, 0);
    if (office.length) out.push({ key: "office", label: `🏢 Office · ${office.length} ${office.length === 1 ? "item" : "items"}`, amount: sum(office) });
    if (gen.length) out.push({ key: "general", label: `🍜 General · ${gen.length} ${gen.length === 1 ? "expense" : "expenses"}`, amount: sum(gen) });
    for (const x of b.items) {
      if (x.kind === "income") out.push({ key: x.row.id, label: `${x.row.source_label} · ${shortDay(x.day)}`, amount: x.amount, edit: { kind: "income", row: x.row } });
      if (x.kind === "move-out" || x.kind === "move-in") {
        const other = accountOf(x.kind === "move-out" ? x.row.to_account : x.row.from_account);
        const where = other ? `${acctEmoji(other)} ${other.name}` : `🤝 ${x.row.note || "someone else"}`;
        out.push({ key: x.row.id + x.kind, label: `${x.kind === "move-out" ? "→" : "←"} ${where} · ${shortDay(x.day)}`, amount: x.amount, edit: { kind: "move", row: x.row } });
      }
    }
    return out;
  }, [b, accountOf]);
  const shown = since.slice(-6), hidden = since.length - shown.length;
  const W = Math.max(flow.inc, flow.out) || 1;
  const mName = format(fromKey(month + "-01"), "MMMM");
  const expectedOn = (a, day) => balanceOf(a, d, { asOf: day })?.amount ?? null;

  return (
    <div className="acc-page">
      <Title title={title} canRename={iOwn && owners.length === 1} />
      <LoadError error={error} onRetry={refresh} what="the latest" />
      {!iOwn && owners.length === 1 && <div className="of-whose">{nameOf(owners[0])} keeps these up to date — you can see everything 💛</div>}
      <div className="acc-sum"><span className="k">about, across {own.length} {own.length === 1 ? "account" : "accounts"}</span><span className="v"><i>Rs</i>{Math.round(total).toLocaleString("en-PK")}</span></div>
      {office.length > 0 && <div className="acc-sum acc-office"><span className="k" title={office.map((a) => a.name).join(", ")}>🏢 office money, kept apart</span><span className="v"><i>Rs</i>{Math.round(officeTotal).toLocaleString("en-PK")}</span></div>}
      {due.length > 0 && <div className="acc-remind" role="status">🧾 <span><b>Balance check time.</b> {due.length === 1 ? `${due[0].name}: add a statement` : "Tap an account 🧾 and add a statement"}, or type what the bank says.</span></div>}

      <div className="wallet" role="list" aria-label="your accounts — tap one to bring it to the front">
        {order.map((a) => {
          const ab = bals[a.id], isFront = a.id === front.id, isDue = a.owner_id === me.id && checkDue(ab?.start, today);
          return (
            <button key={a.id} type="button" role="listitem" ref={(el) => { cardRefs.current[a.id] = el; }}
              className={"wcard" + (isFront ? " front" : "") + (a.design && a.design !== "plain" ? " w-" + a.design : "")}
              style={{ "--c": colorOf(a, tracked) }} aria-current={isFront || undefined} onClick={() => bring(a.id)}
              aria-label={`${a.name}: about ${ab ? fmt(ab.amount) : "no balance yet"}${isFront ? "" : " — bring it to the front"}`}>
              {/* the card's own look (its design, chosen on "this card ✎", the same one Budget's card uses) */}
              {a.design === "silver" ? <span className="wc-deco" aria-hidden="true"><i /><i /></span> : a.design === "teal" || a.design === "blue" ? <span className="wc-deco" aria-hidden="true" /> : null}
              <div className="wc-h"><span className="wc-nm">{acctEmoji(a)} {a.name}</span>
                <span className="wc-rt"><span className="wc-amt">{isDue ? "🧾 " : ""}{ab ? fmt(ab.amount) : "—"}</span><span className="wc-lbl">{a.label || ""}</span></span></div>
              <div className="wc-big"><i>about</i>{ab ? fmt(ab.amount) : "—"}</div>
              <div className="wc-wk">{ab ? <>bank said {officeFmt(ab.start.amount)} on {shortDay(ab.start.on)}{ab.items.length ? ` · ${ab.since < 0 ? "−" : "+"}${officeFmt(Math.abs(ab.since))} since` : ""}</> : "no starting balance yet"}</div>
            </button>
          );
        })}
      </div>

      <div className="w-under" ref={underRef} aria-live="polite">
        {b ? <>
          {since.length === 0 && <div className="wu-ev"><span>nothing logged since {shortDay(b.start.on)}</span><span /></div>}
          {hidden > 0 && <div className="wu-ev quiet"><span>and {hidden} earlier</span><span /></div>}
          {shown.map((x) => {
            const inner = <><span>{x.label}</span><span className={x.amount > 0 ? "plus" : ""}>{x.amount > 0 ? "+" : "−"}{officeFmt(Math.abs(x.amount))}</span></>;
            return x.edit && isMine ? <button key={x.key} type="button" className="wu-ev tap" onClick={() => setSheet(x.edit)}>{inner}</button> : <div key={x.key} className="wu-ev">{inner}</div>;
          })}
          <div className={"wu-foot" + (isMine && checkDue(b.start, today) ? " due" : "")}>
            <span>{isMine && checkDue(b.start, today) ? "🧾 balance check time" : `next check around ${shortDay(nextCheckOf(b.start))}`}</span>
            {isMine && <button type="button" className="chipbtn" onClick={() => setSheet({ kind: "bank", acct: front })}>the bank says…</button>}
          </div>
        </> : <div className="wu-ev"><span>{isMine ? "give it a starting balance to see it here" : "no starting balance yet"}</span><span /></div>}
        {isMine && <div className="wu-links"><StatementUpload acct={front} /><button type="button" className="link-btn" onClick={() => setSheet({ kind: "card", acct: front })}>this card ✎</button></div>}
        {sts.length > 0 && <div className="wu-sts">{sts.map((s) => (
          <div key={s.id} className="wu-st"><span>{s.entered === "read" ? `🧾 statement · ${s.period_start ? shortDay(s.period_start) + " – " : ""}${shortDay(s.period_end)}` : `you typed ${officeFmt(Number(s.closing_balance))} · ${shortDay(s.period_end)}`}</span>{isMine && <RemoveCheck st={s} />}</div>
        ))}</div>}
      </div>

      <section className="sp-card acc-flow">
        <h4>{mName} so far</h4>
        {flow.inc ? <>
          <div className="af-bar" aria-hidden="true">{OUTS.filter(([k]) => flow[k]).map(([k, , c]) => <span key={k} style={{ width: `${(flow[k] / W) * 100}%`, background: c }} />)}{flow.left > 0 && <span className="left" style={{ width: `${(flow.left / W) * 100}%` }} />}</div>
          <div className="af-leg">
            <span className="k">⬇ came in</span><span className="v">{fmt(flow.inc)}</span>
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
      <MoveSheet open={sheet?.kind === "move"} onClose={() => setSheet(null)} row={sheet?.row} today={today} mine={myAccounts} startFrom={isMine ? front.id : null} />
      <BankSheet open={sheet?.kind === "bank"} onClose={() => setSheet(null)} acct={sheet?.acct} today={today} mine={myAccounts} expectedOn={expectedOn} />
      <CardSheet open={sheet?.kind === "card"} onClose={() => setSheet(null)} acct={sheet?.acct} today={today} mine={myAccounts} />
    </div>
  );
}

/** Take a bank number back out (two taps): the balance goes back to the one before it. A statement read from a file
 *  also takes out everything it added and puts matched entries back on the card they were on (remove_statement). */
function RemoveCheck({ st }) {
  const { supabase, toast } = useDuo();
  const [armed, setArmed] = useState(false);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(false), 6000); return () => clearTimeout(t); }, [armed]);
  async function go() {
    if (!armed) { setArmed(true); return; }
    const { error } = st.entered === "read" ? await supabase.rpc("remove_statement", { p_id: st.id }) : await supabase.from("statements").delete().eq("id", st.id);
    if (error) toast("couldn't remove it — " + error.message); else toast(st.entered === "read" ? "statement removed — everything it added is gone 💛" : `the ${shortDay(st.period_end)} number is gone 💛`);
  }
  return <button type="button" className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={go}>{armed ? "really? tap again 🥺" : "remove"}</button>;
}
