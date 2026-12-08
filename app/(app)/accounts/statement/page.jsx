"use client";
import { Suspense, useEffect, useMemo, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { format } from "date-fns";
import Link from "next/link";
import Sheet from "@/components/Sheet";
import { useDuo, LoadError } from "@/components/DuoProvider";
import { acctEmoji } from "@/components/AccountForm";
import { readDraft, writeDraft } from "@/components/StatementUpload";
import { fetchAll } from "@/lib/queries/all";
import { buildReview, payloadOf, warningsFor, shiftDay, settle, answerFor, needsCard, bankAmount, NEAR } from "@/lib/statements/review";
import { officeFmt } from "@/lib/office";
import { dayKey, coupleNoonISO, fromKey, fmt } from "@/lib/format";

const dd = (k) => format(fromKey(k), "d MMM");
const sumOf = (l, f = (x) => x.amount) => l.reduce((s, x) => s + f(x), 0);

/** Checking a statement (money plan step 5, the simple version Zain chose):
 *  three boxes — what you already logged (folded), the payments you didn't log (each says what it will become;
 *  tap one and say what it was), and money that came in — then one button. Nothing is saved until that button,
 *  and then everything is saved at once. The review is kept on this phone if you leave midway.
 *  "Same one?" (Zain's pick, option 1 of duo-same-one-options.html): a line that nearly matches something already
 *  logged — yours, or your partner's with no card — gets its own box at the top, and the button waits for a yes or no. */
export default function StatementPage() {
  return <Suspense fallback={null}><StatementReview /></Suspense>;
}

function StatementReview() {
  const params = useSearchParams();
  const acctId = params.get("a");
  const { accounts } = useDuo();
  const acct = accounts.find((a) => a.id === acctId);
  const [draft, setDraft] = useState(undefined);
  useEffect(() => { setDraft(acctId ? readDraft(acctId) : null); }, [acctId]);
  if (draft === undefined) return null;
  if (!acct || !draft) return (<><h2 className="pane-title">A statement</h2>
    <div className="scrap-empty">No statement is open. Go to <Link href="/accounts">your wallet</Link>, tap a card and choose "＋ add a statement" 💛</div></>);
  return <Review acct={acct} draft={draft} setDraft={(d) => { writeDraft(acct.id, d); setDraft(d); }} />;
}

function Review({ acct, draft, setDraft }) {
  const router = useRouter();
  const { supabase, couple, me, partner, myAccounts, categories, tz, toast, officeReady, accountOf } = useDuo();
  const st = draft.st;
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({ near: true, done: false, fresh: true, inn: true, only: false });
  const [ask, setAsk] = useState(null);       // the item being answered
  const [step, setStep] = useState(null);     // null · cat · acct · same (the "same one?" question)
  const [ok, setOk] = useState(false);        // "yes, it's the right card"
  const [busy, setBusy] = useState(false);

  // bumped to read your rows again: something changed on another phone while this was open (the audit, 8 Dec)
  const [fresh, setFresh] = useState(0);
  useEffect(() => {
    let alive = true;
    // a near miss may be a week off, so look a little further than the statement's own dates
    const from = shiftDay(st.periodStart || st.lines[0]?.date, -(NEAR.days + 1)), to = shiftDay(st.periodEnd || st.lines.at(-1)?.date, NEAR.days + 1);
    (async () => {
      const [entries, office, income, moves, statements, rules, theirs] = await Promise.all([
        fetchAll(() => supabase.from("entries").select("id,account_id,amount,kind,happened_at,category_id,note,statement_id").eq("user_id", me.id).eq("kind", "expense").gte("happened_at", coupleNoonISO(shiftDay(from, -1), tz)).lte("happened_at", coupleNoonISO(shiftDay(to, 1), tz)).order("happened_at").order("id")),
        officeReady ? fetchAll(() => supabase.from("office_expenses").select("id,account_id,amount,spent_on,item,statement_id").eq("user_id", me.id).gte("spent_on", from).lte("spent_on", to).order("spent_on").order("id")) : [],
        fetchAll(() => supabase.from("income").select("*").eq("user_id", me.id).gte("received_on", from).lte("received_on", to).order("received_on").order("id")),
        fetchAll(() => supabase.from("account_moves").select("*").eq("user_id", me.id).gte("moved_on", from).lte("moved_on", to).order("moved_on").order("id")),
        fetchAll(() => supabase.from("statements").select("id,account_id,entered,period_start,period_end,ignored").eq("couple_id", couple.id).order("id")),
        fetchAll(() => supabase.from("merchant_rules").select("*").eq("user_id", me.id).order("id")),
        // your partner's expenses with no card: they can't pick your cards, so one of these may be a payment on this statement
        fetchAll(() => supabase.from("entries").select("id,amount,category_id,note,happened_at").eq("couple_id", couple.id).neq("user_id", me.id).eq("kind", "expense").is("account_id", null).is("statement_id", null).gte("happened_at", coupleNoonISO(shiftDay(from, -1), tz)).lte("happened_at", coupleNoonISO(shiftDay(to, 1), tz)).order("happened_at").order("id")),
      ]);
      const withDay = (l) => l.map((e) => ({ ...e, day: dayKey(e.happened_at, tz) }));
      if (alive) setRows({ entries: withDay(entries), office, income, moves, statements, rules, theirs: withDay(theirs) });
    })().catch((e) => alive && setErr(e.message || String(e)));
    return () => { alive = false; };
  }, [acct.id, fresh]);

  const review = useMemo(() => rows && buildReview(st, { acct, rows, myAccounts, rules: rows.rules, officeOn: officeReady && !!me.office_on }), [rows, st, acct, myAccounts, me.office_on, officeReady]);
  const warnings = useMemo(() => (rows ? warningsFor(st, { acct, bankId: draft.bank, bankName: draft.bankName, existing: rows.statements }) : []), [rows]);
  const answers = draft.answers || {};
  const answerOf = (x) => answerFor(x, answers);
  const sett = useMemo(() => review && settle(review, answers), [review, answers]);
  const setAnswer = (x, a) => { setDraft({ ...draft, answers: { ...answers, [x.key]: a } }); setAsk(null); setStep(null); };
  const catOf = (id) => categories.find((c) => c.id === id);
  const acctName = (id) => myAccounts.find((a) => a.id === id);
  const month = format(fromKey(st.periodEnd || st.lines.at(-1).date), "MMMM");
  const span = st.periodStart && st.periodEnd ? `${dd(st.periodStart)} – ${dd(st.periodEnd)}` : "";

  if (err) return <LoadError error={err} what="your entries for this statement" />;
  if (!review) return <><h2 className="pane-title">{month} statement</h2><div className="scrap-empty" aria-live="polite">checking it against what you logged… 💛</div></>;

  const out = sett.items.filter((x) => x.dir === "out"), inn = sett.items.filter((x) => x.dir === "in");
  const lineCount = (l) => l.reduce((s, x) => s + x.lines.length, 0);
  const adding = sett.items.filter((x) => answerOf(x).t !== "skip");
  // a "same one?" line, or money to/from your own name with no card picked yet (decision 20): saving waits for both
  const nears = review.items.filter((x) => x.near), unsaid = sett.open.length, waiting = unsaid + sett.pick.length;
  const partnerName = partner?.display_name?.trim() || "your partner";
  const dupe = warnings.some((w) => w.kind === "dupe"), unsure = warnings.some((w) => w.kind === "bank" || w.kind === "tail"); // an overlap is only a note
  // lines that won't be added as the usual kind — changed by you, or starting otherwise (ATM → cash, own name → a card,
  // a remembered answer): the header mustn't say "will be added as General" over them
  const changed = out.filter((x) => answerOf(x).t !== review.usual).length;
  const usualWord = review.usual === "office" ? "Office" : "General";

  const label = (x) => {
    const a = answerOf(x);
    if (a.t === "office") return ["office", "🏢 Office"];
    if (a.t === "general") { const c = catOf(a.cat); return ["general", c ? `${c.emoji} ${c.name}` : "General"]; }
    if (needsCard(x, answers)) return ["q", "which card?"];
    if (a.t === "mine") { const t = acctName(a.to); return ["mine", t ? `↔ ${t.name}` : "↔ my account"]; }
    if (a.t === "from") { const t = acctName(a.to); return ["mine", t ? `↔ from ${t.name}` : "↔ my account"]; }
    if (a.t === "sent") return ["skip", "🤝 sent"];
    if (a.t === "income") return ["income", "💰 income"];
    if (a.t === "refund") return ["income", "↩ refund"];
    return ["skip", "not added"];
  };
  const when = (x) => (x.lines.length > 1 ? `${x.lines.length} payments · ${dd(x.lines[0].date)}–${dd(x.lines.at(-1).date)}` : dd(x.date));
  const Row = (x) => { const [c, l] = label(x); return (
    <button key={x.key} type="button" className="st-it" onClick={() => { setAsk(x); setStep(c === "q" ? "acct" : null); }} aria-label={`${x.name}, ${officeFmt(x.amount)} — ${c === "q" ? "which of your cards? Pick one" : `${l}. Change what it was`}`}>
      <span className="nm">{x.name}<small>{when(x)}{x.start.remembered && !answers[x.key] ? " · as last time" : ""}</small></span>
      <span className="amt">{x.dir === "in" ? "+" : ""}{officeFmt(x.amount)}</span><span className={"st-lbl " + c}>{l}</span>
    </button>); };
  // "same one?": the line, and under it the row it looks like
  const nearState = (x) => { const a = answers[x.key]; return !a ? ["q", "same one?"] : a.t === "same" ? ["same", "✓ same one"] : ["skip", "different"]; };
  const NearRow = (x) => { const [c, l] = nearState(x), n = x.near; return (
    <button key={x.key} type="button" className="st-it near" onClick={() => { setAsk(x); setStep("same"); }} aria-label={`${x.name}, ${officeFmt(x.amount)} — is it the same as ${n.twin ? `the move ${accountOf(n.other)?.name || "another card"}'s statement saved` : `what ${n.theirs ? partnerName : "you"} logged`}? ${l}`}>
      <span className="nm">{x.name}<small>{dd(x.date)}</small></span><span className="amt">{x.dir === "in" ? "+" : ""}{officeFmt(x.amount)}</span><span className={"st-lbl " + c}>{l}</span>
      <span className="st-note">{n.twin ? `already saved from ${accountOf(n.other)?.name || "another card"}'s statement:` : n.theirs ? `${partnerName} logged` : "you logged"} {doneLabel(n)} · {officeFmt(n.amount)} · {dd(n.day)}</span>
    </button>); };
  const doneLabel = (m) => m.table === "office_expenses" ? m.row.item : m.table === "income" ? m.row.source_label : m.table === "account_moves" ? "money moved" : (catOf(m.row.category_id) ? `${catOf(m.row.category_id).emoji} ${catOf(m.row.category_id).name}` : "an expense") + (m.row.note ? ` · ${m.row.note}` : "");
  const Sec = ({ id, ic, tone, title, small, sum, cls = "", children }) => (
    <section className={"st-sec " + cls + (open[id] ? " open" : "")}>
      <button type="button" className="st-sec-h" aria-expanded={!!open[id]} onClick={() => setOpen({ ...open, [id]: !open[id] })}>
        <span className={"ic " + tone} aria-hidden="true">{ic}</span><span className="tx">{title}<small>{small}</small></span><span className="sum">{sum}</span><span className="chev" aria-hidden="true">▶</span>
      </button>
      {open[id] && <div className="st-sec-b">{children}</div>}
    </section>
  );

  async function confirm() {
    if (busy || dupe || (unsure && !ok)) return;
    if (unsaid) { // a near miss is never guessed: say yes or no first
      setOpen({ ...open, near: true }); toast(`say yes or no to the ${unsaid === 1 ? "one" : "ones"} at the top first 💛`);
      document.querySelector(".st-sec.near")?.scrollIntoView({ block: "center", behavior: window.matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
      return;
    }
    if (sett.pick.length) { // nor is the card money moved to or from: ask for the first one still waiting
      const x = sett.pick[0];
      setOpen({ ...open, [x.dir === "in" ? "inn" : "fresh"]: true }); toast("say which card first 💛");
      setAsk(x); setStep("acct");
      return;
    }
    setBusy(true);
    const other = categories.find((c) => /^other$/i.test(c.name) && !c.archived)?.id || null;
    const p = payloadOf(st, review, answers, { acct, bank: draft.bank, noonOf: (d) => coupleNoonISO(d, tz), otherCat: other, accounts: myAccounts });
    const { names, ...payload } = p;
    const { data: stId, error } = await supabase.rpc("apply_statement", { p: payload });
    if (error) {
      setBusy(false);
      // a row it matched was changed, removed or put on a statement from another phone: read everything again, so the
      // next try works — retrying the same list failed every time until you left the page
      if (/not yours|already belongs/.test(error.message)) { setFresh((n) => n + 1); toast("something changed on another phone — I've checked the list again, have a look and add it once more 💛"); return; }
      toast(/already added/.test(error.message) ? "you've already added this statement 💛" : "that didn't save — nothing was changed. " + error.message); return;
    }
    // the bank's names for what it matched (the Wallet's latest lines). Only names: if this fails, the statement is still in.
    if (stId && names?.length) await supabase.rpc("set_bank_names", { p_statement: stId, p_names: names });
    setBusy(false);
    setDraft(null);
    toast(`${month} statement added — ${acct.name} follows the bank 💛`);
    router.push("/accounts");
  }

  return (
    <div className="st-page">
      <Link href="/accounts" className="st-back">‹ {acct.name}</Link>
      <h2 className="pane-title">{month} statement</h2>
      <p className="st-sub">{draft.bankName}{span ? ` · ${span}` : ""} · <span className="ok">the numbers add up ✓</span></p>
      {warnings.map((w) => <div key={w.kind} className={"st-warn" + (w.kind === "dupe" ? " stop" : "")} role="alert">{w.text}{w.kind === "dupe" && <> <Link href="/accounts">Back to the wallet</Link></>}</div>)}
      {unsure && !dupe && <label className="st-sure"><input type="checkbox" checked={ok} onChange={(e) => setOk(e.target.checked)} /> it's the right card</label>}

      {nears.length > 0 && (
        <Sec id="near" ic="?" tone="butter" cls={"near" + (unsaid ? " ask-me" : "")} title={unsaid ? `${unsaid} might be ${unsaid === 1 ? "one" : "ones"} you logged` : `${nears.length} checked — thank you 💛`} small={unsaid ? (nears.length === 1 ? "tap it and say yes or no" : "tap each one and say yes or no") : "tap one to change your answer"} sum={fmt(sumOf(nears))}>
          {nears.map(NearRow)}
        </Sec>
      )}

      <Sec id="done" ic="✓" tone="green" title={`${review.matched.length + sett.same.length + review.already.length + review.skipped.length} ${review.already.length || review.skipped.length ? "already in Duo" : "you already logged"}`} small="nothing to do" sum={fmt(sumOf(review.matched, (m) => m.line.total) + sumOf(sett.same) + sumOf(review.already, (a) => a.line.total) + review.skipped.reduce((t, l) => t + l.amount, 0))}>
        {review.matched.map((m) => (
          <div key={m.table + m.id} className="st-it done"><span className="tick" aria-hidden="true">✓</span><span className="nm">{doneLabel(m)}<small>{dd(m.line.date)}{m.moves ? ` · moved onto ${acct.name}` : ""}</small></span><span className="amt">{officeFmt(m.line.total)}</span></div>
        ))}
        {sett.same.map((x) => { const n = x.near, becomes = n.theirs || n.twin ? null : bankAmount(x); return (
          <div key={x.key} className="st-it done"><span className="tick" aria-hidden="true">✓</span><span className="nm">{doneLabel(n)}<small>{dd(x.date)} · {n.twin ? `already saved from ${accountOf(n.other)?.name || "another card"}'s statement — nothing added` : n.theirs ? `${partnerName}'s entry — nothing added` : Math.abs(becomes - n.amount) > 0.004 ? `yours, now ${officeFmt(becomes)}` : "the one you logged"}</small></span><span className="amt">{officeFmt(x.amount)}</span></div>); })}
        {(review.skipped || []).map((l) => (
          <div key={"s" + l.i} className="st-it done"><span className="tick" aria-hidden="true">✓</span><span className="nm">{l.payee || "a line"}<small>{dd(l.date)} · left out, as you said on the last statement</small></span><span className="amt">{officeFmt(l.amount)}</span></div>
        ))}
        {review.already.map((a) => (
          <div key={"a" + a.table + a.id} className="st-it done"><span className="tick" aria-hidden="true">✓</span><span className="nm">{a.table === "account_moves" ? (a.line.dir === "in" ? `from ${accountOf(a.row.from_account)?.name || "another account"}` : `to ${accountOf(a.row.to_account)?.name || "another account"}`) : doneLabel(a)}<small>{dd(a.line.date)} · {a.other ? `already saved from ${accountOf(a.other)?.name || "the other card"}'s statement` : "already on an earlier statement"}</small></span><span className="amt">{officeFmt(a.line.total)}</span></div>
        ))}
        {!review.matched.length && !sett.same.length && !review.already.length && !review.skipped.length && <div className="st-empty">none — everything on this statement is new to Duo</div>}
      </Sec>

      <Sec id="fresh" ic="＋" tone="amber" title={`${lineCount(out)} ${lineCount(out) === 1 ? "payment" : "payments"} you didn't log`} small={changed === out.length ? "each as marked below" : changed ? `added as ${usualWord}, except the ${changed} marked otherwise` : `will be added as ${usualWord}`} sum={fmt(sumOf(out))}>
        {out.length ? out.map(Row) : <div className="st-empty">none — you logged everything 💛</div>}
      </Sec>
      {out.length > 0 && <p className="st-hint">Not {review.usual === "office" ? "for the office" : "household spending"}? Tap it and say what it was.</p>}

      {inn.length > 0 && <Sec id="inn" ic="⬇" tone="green" title={`${lineCount(inn)} came in`} small={inn.every((x) => answerOf(x).t === "income") ? "will be added as income" : inn.every((x) => answerOf(x).t === "from") ? "will be added as money from your own account" : "will be added as income, or as money from your own account"} sum={"+" + fmt(sumOf(inn))}>{inn.map(Row)}</Sec>}

      {sett.onlyInDuo.length > 0 && (
        <Sec id="only" ic="?" tone="grey" title={`${sett.onlyInDuo.length} you logged that the bank doesn't show`} small="left as they are — maybe paid another way" sum={fmt(sumOf(sett.onlyInDuo))}>
          {sett.onlyInDuo.map((o) => <div key={o.table + o.row.id} className="st-it done"><span className="nm">{o.table === "office_expenses" ? o.row.item : (catOf(o.row.category_id)?.name || "an expense")}<small>{dd(o.day)}</small></span><span className="amt">{officeFmt(o.amount)}</span></div>)}
        </Sec>
      )}

      <div className="st-bar">
        <p>{acct.name} will then show <b>{officeFmt(st.closing)}</b>, same as the bank</p>
        <button className={"save-btn" + (waiting && !dupe ? " wait" : "")} disabled={busy || dupe || (unsure && !ok)} onClick={confirm}>
          {busy ? "adding…" : dupe ? "already added" : waiting ? `${waiting} to check first ☝` : adding.length ? `Add ${lineCount(adding)} ${lineCount(adding) === 1 ? "payment" : "payments"} 💛` : "Set the balance 💛"}
        </button>
      </div>

      <Sheet open={!!ask} onClose={() => { setAsk(null); setStep(null); }} className="money-sheet st-ask">
        {ask && (step === "same"
          ? <Same x={ask} a={answers[ask.key]} who={partnerName} what={doneLabel(ask.near)} otherCard={ask.near.twin ? accountOf(ask.near.other)?.name || "another card" : null} pick={(same) => setAnswer(ask, same ? { t: "same" } : { t: ask.start.t, cat: ask.start.cat || null, to: ask.start.to || null })} />
          : <Ask x={ask} a={answerOf(ask)} step={step} setStep={setStep} pick={(a) => setAnswer(ask, a)} acct={acct} mine={myAccounts} categories={categories} officeOn={officeReady && !!me.office_on} />)}
      </Sheet>
    </div>
  );
}

/** "Same one?" — the bank's line beside the row it looks like, and two big answers. Yes: nothing is added (your own row
 *  takes the bank's amount; your partner's is left alone). No: it's an ordinary new line again. */
const BECOMES = { office: "Office", general: "General", mine: "moved to your own account", sent: "money you sent", income: "income", from: "moved from your own account", refund: "a refund", skip: "not added" };
function Same({ x, a, who, what, pick, otherCard = null }) {
  const n = x.near, keep = n.theirs || n.twin, becomes = keep ? null : bankAmount(x), changes = !keep && Math.abs(becomes - n.amount) > 0.004;
  return <>
    <div className="ms-title">Same one?</div>
    <div className="st-cmp">
      <div><span className="w">The bank</span><span className="n">{x.name}<small>{format(fromKey(x.date), "d MMM")}</small></span><span className="a">{officeFmt(x.amount)}</span></div>
      <div><span className="w">{n.twin ? `${otherCard}'s statement` : n.theirs ? `${who} logged` : "You logged"}</span><span className="n">{what}<small>{format(fromKey(n.day), "d MMM")}{n.theirs ? " · no card" : ""}</small></span><span className="a">{officeFmt(n.amount)}</span></div>
    </div>
    <div className="st-big">
      <button type="button" className={a?.t === "same" ? "on" : ""} onClick={() => pick(true)}><span className="e" aria-hidden="true">✓</span><span>Yes, the same one<small>{n.twin ? `nothing new is added · it's the move already saved from ${otherCard}` : n.theirs ? `nothing new is added · ${who}'s entry stays as it is` : changes ? `nothing new is added · your entry becomes ${officeFmt(becomes)}, like the bank` : "nothing new is added"}</small></span></button>
      <button type="button" className={a && a.t !== "same" ? "on" : ""} onClick={() => pick(false)}><span className="e" aria-hidden="true">＋</span><span>No, a different payment<small>{x.start.t === "skip" ? "it's left out, as last time" : `it's added as ${BECOMES[x.start.t] || "General"} — you can say what it was`}</small></span></button>
    </div>
  </>;
}

/** "What was this?" — four big answers; General asks for a category, "my own account" asks which. */
function Ask({ x, a, step, setStep, pick, acct, mine, categories, officeOn }) {
  const head = <><div className="ms-title">{step === "acct" ? (x.dir === "in" ? "From which card?" : "Which card?") : "What was this?"}</div><p className="st-what"><b>{x.name}</b> · {x.lines.length > 1 ? `${x.lines.length} payments` : format(fromKey(x.date), "d MMM")} · {officeFmt(x.amount)}</p></>;
  const others = mine.filter((m) => m.id !== acct.id && !m.archived);
  if (step === "cat") return <>{head}<div className="tiles st-cats" role="group" aria-label="which category?">{categories.filter((c) => !c.archived).map((c) => <button key={c.id} type="button" className={"tile" + (a.t === "general" && a.cat === c.id ? " on" : "")} onClick={() => pick({ t: "general", cat: c.id })}><span className="e" aria-hidden="true">{c.emoji}</span><span className="n">{c.name}</span></button>)}</div><button type="button" className="st-small" onClick={() => setStep(null)}>‹ back</button></>;
  if (step === "acct") return <>{head}<div className="st-big">{others.map((m) => <button key={m.id} type="button" className={a.to === m.id ? "on" : ""} onClick={() => pick({ t: x.dir === "in" ? "from" : "mine", to: m.id })}><span className="e" aria-hidden="true">{acctEmoji(m)}</span><span>{m.name}</span></button>)}</div><button type="button" className="st-small" onClick={() => setStep(null)}>‹ back</button></>;
  const B = (t, e, l, s, next) => <button type="button" className={a.t === t ? "on" : ""} onClick={() => (next ? setStep(next) : pick({ t }))}><span className="e" aria-hidden="true">{e}</span><span>{l}<small>{s}</small></span></button>;
  if (x.dir === "in") return <>{head}<div className="st-big">{B("income", "💰", "Income", "money you earned")}{B("from", "↔", "From my own account", "moved from another of your accounts", "acct")}{B("refund", "↩", "A refund", "money back — not income")}{B("skip", "✕", "Don't add it", "leave it out; the balance still follows the bank")}</div></>;
  return <>{head}<div className="st-big">
    {officeOn && B("office", "🏢", "Office", "an office expense")}
    {B("general", "🍜", "General", "household spending — pick a category next", "cat")}
    {B("mine", "↔", "Moved to my own account", "cash, or another of your accounts — not spending", "acct")}
    {B("skip", "✕", "Don't add it", "leave it out; the balance still follows the bank")}
  </div>{x.lines.length > 1 && <p className="st-what" style={{ marginTop: 10 }}>your answer counts for all {x.lines.length} — and next time</p>}
  <button type="button" className="st-small" onClick={() => pick({ t: "sent" })}>it was money I sent to someone</button></>;
}
