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
import { buildReview, payloadOf, warningsFor, shiftDay } from "@/lib/statements/review";
import { officeFmt } from "@/lib/office";
import { dayKey, coupleNoonISO, fromKey, fmt } from "@/lib/format";

const dd = (k) => format(fromKey(k), "d MMM");
const sumOf = (l, f = (x) => x.amount) => l.reduce((s, x) => s + f(x), 0);

/** Checking a statement (money plan step 5, the simple version Zain chose):
 *  three boxes — what you already logged (folded), the payments you didn't log (each says what it will become;
 *  tap one and say what it was), and money that came in — then one button. Nothing is saved until that button,
 *  and then everything is saved at once. The review is kept on this phone if you leave midway. */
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
  const { supabase, couple, me, myAccounts, categories, tz, toast, officeReady } = useDuo();
  const st = draft.st;
  const [rows, setRows] = useState(null);
  const [err, setErr] = useState(null);
  const [open, setOpen] = useState({ done: false, fresh: true, inn: true, only: false });
  const [ask, setAsk] = useState(null);       // the item being answered
  const [step, setStep] = useState(null);     // null · cat · acct
  const [ok, setOk] = useState(false);        // "yes, it's the right card"
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let alive = true;
    const from = shiftDay(st.periodStart || st.lines[0]?.date, -4), to = shiftDay(st.periodEnd || st.lines.at(-1)?.date, 4);
    (async () => {
      const [entries, office, income, moves, statements, rules] = await Promise.all([
        fetchAll(() => supabase.from("entries").select("id,account_id,amount,kind,happened_at,category_id,note,statement_id").eq("user_id", me.id).eq("kind", "expense").gte("happened_at", coupleNoonISO(shiftDay(from, -1), tz)).lte("happened_at", coupleNoonISO(shiftDay(to, 1), tz)).order("happened_at").order("id")),
        officeReady ? fetchAll(() => supabase.from("office_expenses").select("id,account_id,amount,spent_on,item,statement_id").eq("user_id", me.id).gte("spent_on", from).lte("spent_on", to).order("spent_on").order("id")) : [],
        fetchAll(() => supabase.from("income").select("*").eq("user_id", me.id).gte("received_on", from).lte("received_on", to).order("received_on").order("id")),
        fetchAll(() => supabase.from("account_moves").select("*").eq("user_id", me.id).gte("moved_on", from).lte("moved_on", to).order("moved_on").order("id")),
        fetchAll(() => supabase.from("statements").select("id,account_id,entered,period_start,period_end").eq("couple_id", couple.id).order("id")),
        fetchAll(() => supabase.from("merchant_rules").select("*").eq("user_id", me.id).order("id")),
      ]);
      if (alive) setRows({ entries: entries.map((e) => ({ ...e, day: dayKey(e.happened_at, tz) })), office, income, moves, statements, rules });
    })().catch((e) => alive && setErr(e.message || String(e)));
    return () => { alive = false; };
  }, [acct.id]);

  const review = useMemo(() => rows && buildReview(st, { acct, rows, myAccounts, rules: rows.rules, officeOn: officeReady && !!me.office_on }), [rows, st, acct, myAccounts, me.office_on, officeReady]);
  const warnings = useMemo(() => (rows ? warningsFor(st, { acct, bankId: draft.bank, bankName: draft.bankName, existing: rows.statements }) : []), [rows]);
  const answers = draft.answers || {};
  const answerOf = (x) => answers[x.key] || x.start;
  const setAnswer = (x, a) => { setDraft({ ...draft, answers: { ...answers, [x.key]: a } }); setAsk(null); setStep(null); };
  const catOf = (id) => categories.find((c) => c.id === id);
  const acctName = (id) => myAccounts.find((a) => a.id === id);
  const month = format(fromKey(st.periodEnd || st.lines.at(-1).date), "MMMM");
  const span = st.periodStart && st.periodEnd ? `${dd(st.periodStart)} – ${dd(st.periodEnd)}` : "";

  if (err) return <LoadError error={err} what="your entries for this statement" />;
  if (!review) return <><h2 className="pane-title">{month} statement</h2><div className="scrap-empty" aria-live="polite">checking it against what you logged… 💛</div></>;

  const out = review.items.filter((x) => x.dir === "out"), inn = review.items.filter((x) => x.dir === "in");
  const lineCount = (l) => l.reduce((s, x) => s + x.lines.length, 0);
  const adding = review.items.filter((x) => answerOf(x).t !== "skip");
  const dupe = warnings.some((w) => w.kind === "dupe"), unsure = warnings.some((w) => w.kind !== "dupe");
  const changed = out.filter((x) => { const a = answers[x.key]; return a && (a.t !== x.start.t || (a.cat || null) !== (x.start.cat || null) || (a.to || null) !== (x.start.to || null)); }).length;
  const usualWord = review.usual === "office" ? "Office" : "General";

  const label = (x) => {
    const a = answerOf(x);
    if (a.t === "office") return ["office", "🏢 Office"];
    if (a.t === "general") { const c = catOf(a.cat); return ["general", c ? `${c.emoji} ${c.name}` : "General"]; }
    if (a.t === "mine") { const t = acctName(a.to); return ["mine", t ? `↔ ${t.name}` : "↔ my account"]; }
    if (a.t === "from") { const t = acctName(a.to); return ["mine", t ? `↔ from ${t.name}` : "↔ my account"]; }
    if (a.t === "sent") return ["skip", "🤝 sent"];
    if (a.t === "income") return ["income", "💰 income"];
    if (a.t === "refund") return ["income", "↩ refund"];
    return ["skip", "not added"];
  };
  const when = (x) => (x.lines.length > 1 ? `${x.lines.length} payments · ${dd(x.lines[0].date)}–${dd(x.lines.at(-1).date)}` : dd(x.date));
  const Row = (x) => { const [c, l] = label(x); return (
    <button key={x.key} type="button" className="st-it" onClick={() => { setAsk(x); setStep(null); }} aria-label={`${x.name}, ${officeFmt(x.amount)} — ${l}. Change what it was`}>
      <span className="nm">{x.name}<small>{when(x)}{x.start.remembered && !answers[x.key] ? " · as last time" : ""}</small></span>
      <span className="amt">{x.dir === "in" ? "+" : ""}{officeFmt(x.amount)}</span><span className={"st-lbl " + c}>{l}</span>
    </button>); };
  const doneLabel = (m) => m.table === "office_expenses" ? m.row.item : m.table === "income" ? m.row.source_label : m.table === "account_moves" ? "money moved" : (catOf(m.row.category_id) ? `${catOf(m.row.category_id).emoji} ${catOf(m.row.category_id).name}` : "an expense") + (m.row.note ? ` · ${m.row.note}` : "");
  const Sec = ({ id, ic, tone, title, small, sum, children }) => (
    <section className={"st-sec" + (open[id] ? " open" : "")}>
      <button type="button" className="st-sec-h" aria-expanded={!!open[id]} onClick={() => setOpen({ ...open, [id]: !open[id] })}>
        <span className={"ic " + tone} aria-hidden="true">{ic}</span><span className="tx">{title}<small>{small}</small></span><span className="sum">{sum}</span><span className="chev" aria-hidden="true">▶</span>
      </button>
      {open[id] && <div className="st-sec-b">{children}</div>}
    </section>
  );

  async function confirm() {
    if (busy || dupe || (unsure && !ok)) return;
    setBusy(true);
    const other = categories.find((c) => /^other$/i.test(c.name) && !c.archived)?.id || null;
    const p = payloadOf(st, review, answers, { acct, bank: draft.bank, noonOf: (d) => coupleNoonISO(d, tz), otherCat: other, accounts: myAccounts });
    const { error } = await supabase.rpc("apply_statement", { p });
    setBusy(false);
    if (error) { toast(/already added/.test(error.message) ? "you've already added this statement 💛" : "that didn't save — nothing was changed. " + error.message); return; }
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

      <Sec id="done" ic="✓" tone="green" title={`${review.matched.length} you already logged`} small="nothing to do" sum={fmt(sumOf(review.matched, (m) => m.line.total))}>
        {review.matched.length ? review.matched.map((m) => (
          <div key={m.table + m.id} className="st-it done"><span className="tick" aria-hidden="true">✓</span><span className="nm">{doneLabel(m)}<small>{dd(m.line.date)}{m.moves ? ` · moved onto ${acct.name}` : ""}</small></span><span className="amt">{officeFmt(m.line.total)}</span></div>
        )) : <div className="st-empty">none — everything on this statement is new to Duo</div>}
      </Sec>

      <Sec id="fresh" ic="＋" tone="amber" title={`${lineCount(out)} ${lineCount(out) === 1 ? "payment" : "payments"} you didn't log`} small={changed ? `added as ${usualWord}, except the ${changed} you changed` : `will be added as ${usualWord}`} sum={fmt(sumOf(out))}>
        {out.length ? out.map(Row) : <div className="st-empty">none — you logged everything 💛</div>}
      </Sec>
      {out.length > 0 && <p className="st-hint">Not {review.usual === "office" ? "for the office" : "household spending"}? Tap it and say what it was.</p>}

      {inn.length > 0 && <Sec id="inn" ic="⬇" tone="green" title={`${lineCount(inn)} came in`} small="will be added as income" sum={"+" + fmt(sumOf(inn))}>{inn.map(Row)}</Sec>}

      {review.onlyInDuo.length > 0 && (
        <Sec id="only" ic="?" tone="grey" title={`${review.onlyInDuo.length} you logged that the bank doesn't show`} small="left as they are — maybe paid another way" sum={fmt(sumOf(review.onlyInDuo))}>
          {review.onlyInDuo.map((o) => <div key={o.table + o.row.id} className="st-it done"><span className="nm">{o.table === "office_expenses" ? o.row.item : (catOf(o.row.category_id)?.name || "an expense")}<small>{dd(o.day)}</small></span><span className="amt">{officeFmt(o.amount)}</span></div>)}
        </Sec>
      )}

      <div className="st-bar">
        <p>{acct.name} will then show <b>{officeFmt(st.closing)}</b>, same as the bank</p>
        <button className="save-btn" disabled={busy || dupe || (unsure && !ok)} onClick={confirm}>
          {busy ? "adding…" : dupe ? "already added" : adding.length ? `Add ${lineCount(adding)} ${lineCount(adding) === 1 ? "payment" : "payments"} 💛` : "Set the balance 💛"}
        </button>
      </div>

      <Sheet open={!!ask} onClose={() => { setAsk(null); setStep(null); }} className="money-sheet st-ask">
        {ask && <Ask x={ask} a={answerOf(ask)} step={step} setStep={setStep} pick={(a) => setAnswer(ask, a)} acct={acct} mine={myAccounts} categories={categories} officeOn={officeReady && !!me.office_on} />}
      </Sheet>
    </div>
  );
}

/** "What was this?" — four big answers; General asks for a category, "my own account" asks which. */
function Ask({ x, a, step, setStep, pick, acct, mine, categories, officeOn }) {
  const head = <><div className="ms-title">What was this?</div><p className="st-what"><b>{x.name}</b> · {x.lines.length > 1 ? `${x.lines.length} payments` : format(fromKey(x.date), "d MMM")} · {officeFmt(x.amount)}</p></>;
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
