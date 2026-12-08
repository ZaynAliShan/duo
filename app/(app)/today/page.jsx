"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { addMonths, addYears, differenceInCalendarDays, format, subDays } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import Sheet from "@/components/Sheet";
import Photo from "@/components/Photo";
import { heartPop } from "@/components/Confetti";
import { fmt, dayKey, todayKey, fromKey, keyOf, dayNumber, ago } from "@/lib/format";
import { MOODS } from "@/lib/palette";
import { copy } from "@/lib/copy";
import { uploadPhoto, freshPath, removeQuietly } from "@/lib/photos";
import { buildModel, cycleInfo, seasonView, PHASES } from "@/lib/cycle";
import { periodOf, inPeriod, byDay, byCategory, sumOf } from "@/lib/spend";
import { fetchMoney, trackedOf } from "@/lib/queries/money";
import { fetchAll } from "@/lib/queries/all";
import { balanceOf, checkDue } from "@/lib/balance";
import { walletNames, trackedOwners } from "@/lib/nav";
import { hourIn, skyOf, GREETINGS, nextThing, inDays } from "@/lib/sky";
import TodaySky from "@/components/TodaySky";
import Roll from "@/components/Roll";
import SyncChip from "@/components/SyncChip";

const DAYS_BACK = 70;

// a period that was due and isn't logged yet: the cycle page and the calendars say "late", so Today does too
const lateOf = (T, m) => { const v = seasonView(T, m); return v?.scene === "late" ? { day: v.day, words: v.late ? `period running ${v.late} ${v.late === 1 ? "day" : "days"} late` : "period due today" } : null; };

export default function TodayPage() {
  const { supabase, me, partner, couple, tz, toast, categories, accounts, officeReady } = useDuo();
  const officeShown = officeReady && !!(me?.office_on || partner?.office_on);
  const router = useRouter();
  // which part of the day it is, in the couple's timezone — set after mount (the server doesn't know the hour) and
  // looked at again every few minutes; "?sky=night" overrides it, for looking at the four skies and for the tests
  const [tod, setTod] = useState("day");
  useEffect(() => {
    const forced = new URLSearchParams(window.location.search).get("sky");
    const set = () => setTod(GREETINGS[forced] ? forced : skyOf(hourIn(tz)));
    set(); const t = setInterval(set, 5 * 60 * 1000); return () => clearInterval(t);
  }, [tz]);
  const today = todayKey(tz);
  // one stable window per day — a fresh ISO string on every render would be a silent dependency
  const since = useMemo(() => subDays(fromKey(today), DAYS_BACK).toISOString(), [today]);

  const [d, refresh, error] = useLive(["entries", "checkins", "answers", "goals", "calendar_marks", "notes", "cycles", "profiles", "pings", "office_expenses"], async () => {
    if (!couple) return null;
    const [entries, streakDays, checkins, streaks, answers, questions, goals, marks, notes, cycles, pings, office] = await Promise.all([
      supabase.from("entries").select("*").eq("couple_id", couple.id).gte("happened_at", since).order("happened_at", { ascending: false }),
      // every day you logged, paged (one request stops at 1,000 rows, which would cut a long streak short)
      fetchAll(() => supabase.from("entries").select("happened_at").eq("couple_id", couple.id).neq("source", "statement").order("happened_at", { ascending: false }).order("id")),
      supabase.from("checkins").select("*").eq("couple_id", couple.id).eq("day", today),
      supabase.rpc("checkin_streaks"), // both streaks, computed where all rows are visible (RLS hides the partner's days from us)
      supabase.from("answers").select("*").eq("couple_id", couple.id).eq("day", today),
      supabase.from("questions").select("id,text").order("id"),
      supabase.from("goals").select("*").eq("couple_id", couple.id).order("sort").order("created_at"),
      supabase.from("calendar_marks").select("*").eq("couple_id", couple.id),
      supabase.from("notes").select("*").eq("couple_id", couple.id).order("created_at", { ascending: false }).limit(20),
      supabase.from("cycles").select("*").eq("couple_id", couple.id),
      supabase.from("pings").select("*").eq("couple_id", couple.id).gte("created_at", new Date(Date.now() - 36 * 3600000).toISOString()).order("created_at", { ascending: false }).limit(5),
      // this month's office items, for the Office tile (only once the server has the table and someone logs office)
      officeShown ? supabase.from("office_expenses").select("amount,spent_on").eq("couple_id", couple.id).gte("spent_on", today.slice(0, 7) + "-01").limit(5000) : Promise.resolve({ data: [] }),
    ]);
    return { entries: must(entries), streakDays, checkins: must(checkins), streaks: must(streaks), answers: must(answers), questions: must(questions),
      goals: must(goals), marks: must(marks), notes: must(notes), cycles: must(cycles), pings: must(pings), office: must(office) };
  }, [today, officeShown], "today");

  const [ciOpen, setCiOpen] = useState(false);
  const [usOpen, setUsOpen] = useState(false);     // both check-ins, large
  const [pingTxt, setPingTxt] = useState(null);    // what the ping button says for a moment after sending
  const [pingKey, setPingKey] = useState(0);       // bumps → a bird carries a heart across the sky
  const [selDay, setSelDay] = useState(null);      // the day tapped in the week's bars
  const stripRef = useRef(), qRef = useRef();
  const wallet = useWallet(today);

  const view = useMemo(() => {
    if (!d) return null;
    const T = fromKey(today);
    const isToday = (ts) => dayKey(ts, tz) === today;
    const todayExp = d.entries.filter((e) => e.kind === "expense" && isToday(e.happened_at));
    const spent = todayExp.reduce((s, e) => s + Number(e.amount), 0);
    const mine = todayExp.filter((e) => e.user_id === me.id).reduce((s, e) => s + Number(e.amount), 0);
    // this week (Monday to Sunday), for the money card
    const wk = periodOf("week", today), wkRows = inPeriod(d.entries.filter((e) => e.kind === "expense").map((e) => ({ ...e, k: dayKey(e.happened_at, tz) })), wk);
    const topId = byCategory(wkRows)[0]?.id, topCat = topId ? categories.find((c) => c.id === topId) || { name: "Other", emoji: "🌀" } : null;
    const week = { total: sumOf(wkRows), days: byDay(wkRows, wk, today), top: topCat };
    // logging streak — consecutive days (couple tz) with ≥1 entry by either partner (full history, not the feed window)
    const days = new Set(d.streakDays.map((e) => dayKey(e.happened_at, tz)));
    let streak = 0, cur = days.has(today) ? T : subDays(T, 1);
    while (days.has(keyOf(cur))) { streak++; cur = subDays(cur, 1); }
    const streakOf = (uid) => d.streaks.find((s) => s.user_id === uid)?.streak || 0;
    const myCi = d.checkins.find((c) => c.user_id === me.id) || null;
    const theirCi = partner ? d.checkins.find((c) => c.user_id === partner.id) || null : null;
    // their check-in stays hidden until you post yours, but its plain "checked in" moment is in the feed: enough to say "X checked in"
    const theirPosted = !!theirCi || (!!partner && d.entries.some((e) => e.user_id === partner.id && e.kind === "moment" && e.moment_tag === "checked in" && isToday(e.happened_at)));
    // question of the day: a rotation, not a hash — no repeats until the whole pool has been asked
    const q = d.questions.length ? d.questions[dayNumber(today) % d.questions.length] : null;
    const myA = d.answers.find((a) => a.user_id === me.id) || null;
    const theirA = partner ? d.answers.find((a) => a.user_id === partner.id) || null : null;
    // countdowns
    const cds = [];
    const push = (emoji, label, date) => { const n = differenceInCalendarDays(date, T); if (n >= 0 && n <= 400) cds.push({ emoji, label, n, date }); };
    d.marks.forEach((m) => {
      const base = fromKey(m.day);
      let dt = base;
      // add k periods to the ORIGINAL date each time — compounding addMonths turns Jan 31 into the 28th forever
      if (m.recurs === "monthly") { for (let k = 1; dt < T; k++) dt = addMonths(base, k); }
      else if (m.recurs === "yearly") { for (let k = 1; dt < T; k++) dt = addYears(base, k); }
      push(m.emoji, m.label, dt);
    });
    if (couple.anniversary) {
      // the calendar marks "our day" every month; the countdown agrees — and calls the yearly one by its name
      const base = fromKey(couple.anniversary);
      let next = base; for (let k = 1; next < T; k++) next = addMonths(base, k);
      const yearly = next.getMonth() === base.getMonth() && next > base;
      const yrs = next.getFullYear() - base.getFullYear();
      push("💞", yearly ? `${yrs} ${yrs === 1 ? "year" : "years"} of us` : next.getTime() === base.getTime() ? "our anniversary" : next.getMonth() === T.getMonth() && next.getFullYear() === T.getFullYear() ? "our day this month" : "our day", next);
    }
    d.goals.filter((g) => g.target_date && !g.completed_at).forEach((g) => push(g.emoji, g.name, fromKey(g.target_date)));
    cds.sort((a, b) => a.n - b.n);
    // an empty sticky (a note just put up, nothing written yet) isn't a note to deliver
    const teaser = partner ? d.notes.find((n) => n.user_id === partner.id && (n.kind === "list" || n.body?.trim())) : null;
    // your own cycle, if you track one: shown whether or not you share it (the cycle page is under More now)
    let myCyc = null;
    { const rows = d.cycles.filter((c) => c.user_id === me.id); if (rows.length) { const m = buildModel(rows); const info = cycleInfo(T, m); myCyc = info ? { info, meta: PHASES[info.phase], late: lateOf(T, m) } : { stale: true }; } }
    // partner's cycle, if she shares
    let cyc = null;
    if (partner) { const rows = d.cycles.filter((c) => c.user_id === partner.id); if (rows.length) { const m = buildModel(rows); const info = cycleInfo(T, m); if (info) cyc = { info, meta: PHASES[info.phase], late: lateOf(T, m) }; } }
    const lastPing = partner ? d.pings.find((p) => p.from_user === partner.id) || null : null;
    const offToday = d.office.filter((x) => x.spent_on === today);
    const office = { total: d.office.reduce((s, x) => s + Number(x.amount), 0), n: offToday.length, today: offToday.reduce((s, x) => s + Number(x.amount), 0) };
    return { week, office, spent, mine, streak, myCi, theirCi, theirPosted, myStreak: streakOf(me.id), theirStreak: partner ? streakOf(partner.id) : 0, q, myA, theirA, cds: cds.slice(0, 4), teaser, cyc, myCyc, lastPing };
  }, [d, today, me?.id, partner?.id, categories, couple?.anniversary]);

  async function ping(e) {
    if (e?.currentTarget) heartPop(e.currentTarget);
    const { error } = await supabase.from("pings").insert({ couple_id: couple.id, from_user: me.id });
    if (!error) setPingKey((k) => k + 1);
    const said = error ? "that didn't send — try again 💛" : copy.pingSent(partner?.display_name || "they");
    setPingTxt(said); toast(said);
    setTimeout(() => setPingTxt(null), 2400);
  }
  // a ping from your partner you haven't seen on this device yet: the bird flies once
  const lastPingId = view?.lastPing?.id;
  useEffect(() => {
    if (!lastPingId) return;
    try { if (localStorage.getItem("duo-ping-seen") === String(lastPingId)) return; localStorage.setItem("duo-ping-seen", String(lastPingId)); } catch {}
    const t = setTimeout(() => setPingKey((k) => k + 1), 700); return () => clearTimeout(t);
  }, [lastPingId]);

  const pName = partner?.display_name || "your person";
  const first = (n) => (n || "?").trim().split(" ")[0];
  const greet = GREETINGS[tod], dateLine = <>{format(fromKey(today), "EEEE, d MMMM")}<SyncChip where="sky" /></>;

  // the two of you, always in the same order on both phones; the bubble over each is today's check-in
  const bubbleOf = (p) => {
    const mine = p.id === me.id;
    if (mine) return view?.myCi
      ? { id: "zFrame", cls: view.myCi.photo_path ? "pic" : "", text: view.myCi.mood || "✓", photo: view.myCi.photo_path, label: "your check-in for today — tap to change it", onClick: () => setCiOpen(true) }
      : { id: "zFrame", cls: "wait mine", text: "＋", label: "add your check-in", onClick: () => setCiOpen(true) };
    if (view?.theirCi) return { id: "hFrame", cls: view.theirCi.photo_path ? "pic" : "", text: view.theirCi.mood || "✓", photo: view.theirCi.photo_path, label: `${pName}'s check-in for today`, onClick: () => setUsOpen(true) };
    // hidden until you post yours; "blurred" is kept as the name for "you can't see it"
    return view?.theirPosted && !view.myCi
      ? { id: "hFrame", cls: "blurred hid", text: "🙈", label: `${pName} checked in — add yours to see it`, onClick: () => setCiOpen(true) }
      : { id: "hFrame", cls: "blurred wait", text: "···", label: `${pName} hasn't checked in yet`, onClick: () => (view?.myCi ? setUsOpen(true) : setCiOpen(true)) };
  };
  const people = [me, partner].filter(Boolean).sort((x, y) => (x.id < y.id ? -1 : 1))
    .map((p) => ({ id: p.id, name: first(p.display_name), color: p.avatar_color || (p.id === me.id ? "#E8846B" : "#7FA477"), avatar: p.avatar_url, bubble: bubbleOf(p), onPhoto: () => setUsOpen(true) }));
  const nextDate = view?.cds[0];
  const sky = (
    <TodaySky tod={tod} greet={greet} dateLine={dateLine} people={people} streak={view?.streak || 0} pingKey={pingKey}
      pingLine={view?.lastPing ? copy.pingFrom(first(pName), ago(view.lastPing.created_at)) : null}
      heart={partner ? { label: `send ${first(pName)} a 💛 ping`, onClick: ping } : null}
      caption={view?.theirCi?.note || null}
      mailbox={partner ? { emptyLabel: `no note from ${first(pName)} right now — open the corkboard`, onEmpty: () => router.push("/notes") } : null}
      note={view?.teaser ? { from: first(pName), text: view.teaser.kind === "list" ? `${view.teaser.title || "a list"} 🧺` : view.teaser.body, onOpen: () => router.push("/notes") } : null}
      sign={nextDate ? { top: `${nextDate.emoji} ${nextDate.label}`, bottom: inDays(nextDate.n), label: `${nextDate.label}, ${inDays(nextDate.n)} — open the calendar`, onClick: () => router.push("/cal") }
        : { top: "what's next?", bottom: "＋ add a date", label: "add a date to look forward to", onClick: () => router.push("/cal/fin") }} />
  );
  if (!view) return <div className="td">{sky}<div className="td-body"><LoadError error={error} onRetry={refresh} what="today" />{!error && <TodayWait />}</div></div>;

  // the one thing to do next, and the one coloured button that does it
  const due = wallet?.due[0]?.a.name || null;
  const next = nextThing({ hasPartner: !!partner, partnerName: first(pName), myCheckin: view.myCi, theirCheckinPosted: view.theirPosted, question: view.q, myAnswer: view.myA, theirAnswer: !!view.theirA, dueCard: due });
  const still = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const toQuestion = () => { qRef.current?.scrollIntoView({ inline: "start", block: "nearest", behavior: still() ? "auto" : "smooth" }); setTimeout(() => qRef.current?.querySelector("input")?.focus({ preventScroll: true }), 380); };
  const doNext = { invite: () => router.push("/waiting"), checkin: () => setCiOpen(true), question: toQuestion, wallet: () => router.push("/accounts"), ping }[next.kind];

  // money: the week is the headline; tap a day's bar to read that day
  const days = view.week.days, max = Math.max(1, ...days.map((x) => x.amt)), sel = days.find((x) => x.k === selDay) || null;
  const dayLine = sel ? <>{sel.k === today ? "today" : format(fromKey(sel.k), "EEEE")} · <b>{sel.k > today ? "still to come" : sel.amt ? fmt(sel.amt) : "nothing spent"}</b></>
    : view.week.total ? <>today <b>{fmt(view.spent)}</b>{view.week.top ? <> · mostly {view.week.top.emoji} {view.week.top.name}</> : null}</> : copy.spentNothing;
  const month = format(fromKey(today), "MMMM");

  return (
    <div className="td">
      {sky}
      <div className="td-body">
        <LoadError error={error} onRetry={refresh} what="the latest" />
        <div className="td-act">
          <div className="t">{next.title}<small>{next.sub}</small></div>
          <button className="save-btn td-go" onClick={doNext}>{next.kind === "ping" && pingTxt ? "sent 💛" : next.button}</button>
        </div>

        <div className="td-strip" ref={stripRef}>
          {/* money */}
          <div className="td-card m week-tile">
            <div className="td-lb"><span>💸 This week</span><Link href="/spending" className="go">spending →</Link></div>
            <div className="td-big"><Roll text={fmt(view.week.total)} /></div>
            <div className="td-sm" aria-live="polite">{dayLine}</div>
            <div className="td-wk wt-bars" role="group" aria-label="this week, day by day — tap a day to read it">
              {days.map((x) => (
                <button key={x.k} type="button" className={(x.k === today ? "on " : "") + (selDay === x.k ? "sel" : "")} aria-pressed={selDay === x.k}
                  aria-label={`${format(fromKey(x.k), "EEEE")}: ${x.k > today ? "still to come" : x.amt ? fmt(x.amt) : "nothing spent"}`} onClick={() => setSelDay(selDay === x.k ? null : x.k)}>
                  <i className={x.k === today ? "on" : ""} style={{ height: Math.max(9, Math.round((x.amt / max) * 100)) + "%" }} />{format(fromKey(x.k), "EEEEE")}
                </button>
              ))}
            </div>
            {(wallet || officeShown) && (
              <div className="td-chips">
                {wallet && (
                  <button type="button" className="acc-tile" onClick={() => router.push("/accounts")} aria-label={`${wallet.label}: about ${fmt(wallet.total)}${wallet.due.length ? " — balance check time" : ""} — open it`}>
                    <span>💼 {wallet.label}{wallet.due.length > 0 && <i className="acc-tile-due" title="balance check time">🧾</i>}</span>
                    <b>{wallet.ready ? <Roll text={fmt(wallet.total)} /> : "…"}</b>
                  </button>
                )}
                {officeShown && (
                  <button type="button" className="office-tile" onClick={() => router.push("/office")} aria-label={`Office in ${month}: ${fmt(view.office.total)} — ${view.office.n} ${view.office.n === 1 ? "item" : "items"} today — open Office`}>
                    <span>🏢 Office · {month}</span>
                    <b><Roll text={fmt(view.office.total)} /></b>
                  </button>
                )}
              </div>
            )}
          </div>

          {/* the question */}
          <div className="td-card q" ref={qRef}>
            {view.q ? <Qotd q={view.q} myA={view.myA} theirA={view.theirA} today={today} /> : <><div className="td-lb"><span>❓ Question of the day</span></div><div className="td-sm">no question today — enjoy the quiet 💛</div></>}
          </div>

          {/* what's coming up */}
          <div className="td-card d">
            <div className="td-lb"><span>💞 Coming up</span><Link href="/cal" className="go">all dates →</Link></div>
            {nextDate ? (
              <button type="button" className="td-ring" onClick={() => router.push("/cal")} aria-label={`${nextDate.label}, ${inDays(nextDate.n)}`}>
                <Ring n={nextDate.n} />
                <span className="t">{nextDate.n === 0 ? "it's today" : nextDate.n === 1 ? "day to go" : "days to go"}<small>{nextDate.emoji} {nextDate.label} · {format(nextDate.date, "EEE, d MMM")}</small></span>
              </button>
            ) : <div className="td-sm" style={{ marginTop: 8 }}>nothing on the calendar yet 💛</div>}
            {view.cds[1] && <div className="td-sm then">then {view.cds[1].emoji} {view.cds[1].label}, {inDays(view.cds[1].n)}</div>}
            <div className="td-cycs">
              {view.myCyc?.stale && <button type="button" className="td-cyc cyc-mine" onClick={() => router.push("/cycle")}>🌸 <b>You</b> · it's been a while — log when your last period started</button>}
              {view.myCyc && !view.myCyc.stale && (
                <button type="button" className="td-cyc cyc-mine" onClick={() => router.push("/cycle")} aria-label={view.myCyc.late ? `Your cycle: day ${view.myCyc.late.day}, ${view.myCyc.late.words} — open your cycle page` : `Your cycle: ${view.myCyc.meta.name} phase, day ${view.myCyc.info.day} — open your cycle page`}>
                  {view.myCyc.late ? <>⏳ <b>You</b> · day {view.myCyc.late.day} — {view.myCyc.late.words}</> : <>{view.myCyc.meta.e} <b>You</b> · {view.myCyc.meta.name.toLowerCase()} phase, day {view.myCyc.info.day} — {view.myCyc.meta.feel}</>}{!me.cycle_shared && <span className="cp-private"> · 🔒 just for you</span>}
                </button>
              )}
              {view.cyc && (
                <button type="button" className="td-cyc cyc-partner" onClick={() => router.push("/cycle")} aria-label={`${pName}'s cycle — see the cycle page`}>
                  🌸 <b>{first(pName)}</b> · {view.cyc.late ? `day ${view.cyc.late.day} — ${view.cyc.late.words}` : <>{view.cyc.meta.name.toLowerCase()} phase, day {view.cyc.info.day} — {view.cyc.meta.partner}</>}
                </button>
              )}
            </div>
            <Link href="/cal/fin" className="td-add">＋ add a date</Link>
          </div>
        </div>
        <StripDots stripRef={stripRef} />
        {view.streak > 0 && <p className="td-tiny">🔥 {view.streak}-day logging streak</p>}
      </div>

      <UsSheet open={usOpen} onClose={() => setUsOpen(false)} view={view} pName={pName} first={first} onMine={() => { setUsOpen(false); setCiOpen(true); }} />
      <CheckInSheet open={ciOpen} onClose={() => setCiOpen(false)} today={today} existing={view.myCi} />
    </div>
  );
}

/** A countdown ring: fuller as the day gets nearer (over the last 30 days). */
function Ring({ n }) {
  const r = 26, C = 2 * Math.PI * r, part = Math.max(0.04, Math.min(1, 1 - n / 30));
  return (
    <svg width="68" height="68" viewBox="0 0 68 68" aria-hidden="true">
      <circle cx="34" cy="34" r={r} fill="none" stroke="var(--ring-track)" strokeWidth="8" />
      <circle cx="34" cy="34" r={r} fill="none" stroke="var(--rose)" strokeWidth="8" strokeLinecap="round" strokeDasharray={`${C * part} ${C}`} transform="rotate(-90 34 34)" />
      <text x="34" y={n === 0 ? 41 : 40} textAnchor="middle" fontSize={n > 99 ? 14 : 18} fontWeight="900" fill="currentColor">{n === 0 ? "🎉" : n}</text>
    </svg>
  );
}

/** Which card of the strip is showing (phones only; on a laptop the three sit side by side). */
function StripDots({ stripRef }) {
  const [i, setI] = useState(0);
  useEffect(() => {
    const el = stripRef.current; if (!el) return;
    const f = () => { const w = el.firstElementChild?.getBoundingClientRect().width || 1; setI(Math.max(0, Math.min(2, Math.round(el.scrollLeft / (w + 12))))); };
    el.addEventListener("scroll", f, { passive: true }); return () => el.removeEventListener("scroll", f);
  }, [stripRef]);
  return <div className="td-dots" aria-hidden="true">{[0, 1, 2].map((n) => <i key={n} className={n === i ? "on" : ""} />)}</div>;
}

/** Both check-ins, large: the photo or mood, the line, the streak. Yours opens the check-in sheet. */
function UsSheet({ open, onClose, view, pName, first, onMine }) {
  const { me, partner } = useDuo();
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="c-title">Us, today 📸</h3>
      <div className="ci-frames">
        {partner && (
          <div className="ci-col">
            <div className="ci-name" style={{ color: "var(--him-text)" }}>{first(pName)} today</div>
            <div className={"ci-ringwrap" + (view.theirStreak > 0 && view.theirCi ? " lit" : "")}>
              <div className={"ci-frame" + (view.theirCi ? "" : " blurred")}>
                <div className="ci-photo" style={{ background: "linear-gradient(150deg,var(--sage),var(--sky))" }}>
                  {view.theirCi ? (view.theirCi.photo_path ? <Photo bucket="checkins" path={view.theirCi.photo_path} /> : view.theirCi.mood) : "😶‍🌫️"}
                </div>
                {!view.theirCi && <div className="ci-lock"><span className="lk">🙈</span>{view.myCi ? "not posted yet" : copy.checkInLock}</div>}
                {view.theirCi?.mood && view.theirCi.photo_path && <span className="ci-mood">{view.theirCi.mood}</span>}
              </div>
            </div>
            <div className="ci-cap">{view.theirCi ? (view.theirCi.note ? `“${view.theirCi.note}”` : "checked in ✓") : "· · ·"}</div>
            <div className="ci-streak">{view.theirStreak ? `🔥 ${view.theirStreak}-day streak` : " "}</div>
          </div>
        )}
        <div className="ci-col">
          <div className="ci-name" style={{ color: "var(--you-text)" }}>{first(me.display_name)} today</div>
          <div className={"ci-ringwrap" + (view.myCi ? " lit" : "")}>
            <button className="ci-frame" aria-label={view.myCi ? "Your check-in for today — tap to change it" : "Add your check-in"} onClick={onMine}>
              {view.myCi ? (
                <div className="ci-photo" style={{ background: "linear-gradient(150deg,var(--peach),var(--butter))" }}>
                  {view.myCi.photo_path ? <Photo bucket="checkins" path={view.myCi.photo_path} /> : view.myCi.mood}
                </div>
              ) : <div className="ci-photo"><span className="ci-add-ico">＋</span><span className="ci-add-txt">add your today</span></div>}
              {view.myCi?.mood && view.myCi.photo_path && <span className="ci-mood">{view.myCi.mood}</span>}
            </button>
          </div>
          <div className="ci-cap">{view.myCi ? (view.myCi.note ? `“${view.myCi.note}”` : "checked in ✓") : " "}</div>
          <div className="ci-streak">{view.myStreak > 0 ? `🔥 ${view.myStreak}-day streak` : " "}</div>
        </div>
      </div>
    </Sheet>
  );
}

/** The first time Today opens on this device (nothing remembered yet): the sky is already there (it needs no data);
 *  after 0.3 s the cards show their colours and headings, with soft shapes breathing where the words will go
 *  (mockups/loading, option 2). A quicker load shows nothing in between. */
function TodayWait() {
  const [show, setShow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setShow(true), 300); return () => clearTimeout(t); }, []);
  if (!show) return null;
  const bl = (w, h, style) => <i className="bl" style={{ width: w, height: h, ...style }} />;
  return (
    <div aria-busy="true" aria-label="opening today">
      <div className="td-act"><div className="t">{bl("62%", 15)}{bl("44%", 11, { marginTop: 7 })}</div>{bl(122, 44, { borderRadius: 14, flex: "0 0 auto" })}</div>
      <div className="td-strip">
        <div className="td-card m"><div className="td-lb"><span>💸 This week</span></div>{bl("46%", 30, { marginTop: 8 })}{bl("62%", 11, { marginTop: 10 })}
          <div className="td-wk pw-bars">{[0, 1, 2, 3, 4, 5, 6].map((i) => <i key={i} className="bl" style={{ animationDelay: i * 0.12 + "s" }} />)}</div></div>
        <div className="td-card q"><div className="td-lb"><span>❓ Question of the day</span></div>{bl("92%", 16, { marginTop: 12 })}{bl("70%", 16, { marginTop: 8 })}{bl(150, 34, { marginTop: "auto", borderRadius: 999 })}</div>
        <div className="td-card d"><div className="td-lb"><span>💞 Coming up</span></div>{bl("80%", 14, { marginTop: 14 })}{bl("55%", 11, { marginTop: 8 })}{bl("90%", 11, { marginTop: "auto" })}</div>
      </div>
    </div>
  );
}

/** 💼 The wallet, for Today's Money card: its name, its total, and — on the owner's Today — which cards are due a
 *  balance check. null while nobody keeps a balance; `ready` is false until the numbers are in (the chip keeps its place). */
function useWallet(today) {
  const { supabase, couple, me, partner, accounts, tz, moneyReady, officeReady } = useDuo();
  const tracked = useMemo(() => trackedOf(accounts), [accounts]);
  const key = tracked.map((a) => `${a.id}:${a.opening_on}:${a.opening_balance}`).join(",");
  const [d] = useLive(["statements", "income", "account_moves", "office_expenses", "entries"], async () => {
    if (!couple || !moneyReady || !tracked.length) return null;
    return fetchMoney(supabase, couple, tracked, { tz, month: today.slice(0, 7), officeReady });
  }, [key, today, moneyReady, officeReady], "today-wallet");
  if (!tracked.length || !moneyReady) return null;
  // the page's own name ("Wallet", "Zain's money"); on the partner's Today it says whose it is
  const ctx = { me, partner, accounts }, owners = trackedOwners(ctx);
  let label = walletNames(ctx).label || "Accounts";
  const theirs = owners.length === 1 && owners[0] !== me.id ? (partner?.display_name || "").trim().split(" ")[0] : "";
  if (theirs && !label.toLowerCase().includes(theirs.toLowerCase())) label = `${theirs}'s ${label}`;
  if (!d) return { label, ready: false, total: 0, due: [] };
  const bals = tracked.map((a) => ({ a, b: balanceOf(a, d) }));
  // office money isn't all theirs: accounts that hold it stay out of this total (the Wallet shows them apart)
  return { label, ready: true, total: bals.filter((x) => !x.a.holds_office).reduce((s, x) => s + (x.b?.amount || 0), 0), due: bals.filter((x) => x.a.owner_id === me.id && checkDue(x.b?.start, today)) };
}

function Qotd({ q, myA, theirA, today }) {
  const { supabase, me, partner, couple, toast } = useDuo();
  const [txt, setTxt] = useState("");
  const [busy, setBusy] = useState(false);
  if (!q) return null;
  const pName = partner?.display_name || "your person";
  async function send() {
    if (!txt.trim() || busy) return; setBusy(true);
    const { error } = await supabase.from("answers").upsert({ question_id: q.id, couple_id: couple.id, user_id: me.id, day: today, text: txt.trim() }, { onConflict: "couple_id,user_id,day" });
    setBusy(false);
    if (error) { toast?.("that answer didn't save — " + error.message); return; }
    setTxt("");
  }
  return (
    <div className="qotd">
      <div className="q-label">❓ question of the day</div>
      <div className="q-text">{q.text}</div>
      {!myA ? (
        <>
          <input className="note-input" placeholder="your answer…" aria-label="your answer" maxLength={120} value={txt} onChange={(e) => setTxt(e.target.value)} onKeyDown={(e) => e.key === "Enter" && send()} />
          <button className="q-send" disabled={!txt.trim() || busy} onClick={send}>{partner ? `answer to reveal ${pName}'s 💛` : "answer 💛"}</button>
          <div className="q-hidden">{partner ? copy.qSolo : "your person will see it when they join 💛"}</div>
        </>
      ) : (
        <>
          <div className="q-bubble qb-you"><span className="qwho">{me.display_name}</span>{myA.text}</div>
          {theirA ? <div className="q-bubble qb-him" style={{ animationDelay: ".3s", animationFillMode: "backwards" }}><span className="qwho">{pName}</span>{theirA.text}</div>
            : partner ? <div className="q-hidden">{copy.qWaitPartner(pName)}</div> : null}
        </>
      )}
    </div>
  );
}

function CheckInSheet({ open, onClose, today, existing }) {
  const { supabase, me, couple, toast } = useDuo();
  const [mood, setMood] = useState(null); const [file, setFile] = useState(null); const [note, setNote] = useState(""); const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState(null);
  const cam = useRef(), gal = useRef();
  // editing today's check-in starts from what's already there
  useEffect(() => { if (open) { setMood(existing?.mood || null); setNote(existing?.note || ""); setFile(null); } }, [open, existing?.id]);
  useEffect(() => { if (!file) { setPreview(null); return; } const u = URL.createObjectURL(file); setPreview(u); return () => URL.revokeObjectURL(u); }, [file]);
  const canSave = !!(mood || file || existing?.photo_path);
  async function save() {
    if (!canSave || busy) return; setBusy(true);
    try {
      const row = { couple_id: couple.id, user_id: me.id, day: today, note: note.trim() };
      if (mood || !existing) row.mood = mood; // never null out an earlier mood by accident
      if (file) {
        // a fresh object name per upload — the same path re-uploaded would be served stale for up to an hour
        row.photo_path = await uploadPhoto(supabase, "checkins", freshPath(`${couple.id}/${me.id}`, today), file);
      }
      // no new photo → leave photo_path out so a mood-only edit can't wipe an earlier photo
      const { error } = await supabase.from("checkins").upsert(row, { onConflict: "couple_id,user_id,day" });
      if (error) throw error;
      if (file && existing?.photo_path) removeQuietly(supabase, "checkins", existing.photo_path);
      // the check-in lands in the feed as a plain "checked in" moment — only the FIRST time that day, and WITHOUT
      // the mood or the note: those stay behind the blur until the other person has checked in too (RLS on checkins)
      if (!existing) {
        const { error: e2 } = await supabase.from("entries").insert({ couple_id: couple.id, user_id: me.id, kind: "moment", moment_emoji: "📸", moment_tag: "checked in", note: "", photo_path: null });
        if (e2) console.warn(e2);
      }
      setMood(null); setFile(null); setNote(""); onClose();
    } catch (e) { toast("that didn't save — " + (e.message || "try again")); }
    setBusy(false);
  }
  return (
    <Sheet open={open} onClose={onClose}>
      <h3 className="c-title">{me?.display_name}, today 📸{existing ? <small> · changing today's check-in</small> : null}</h3>
      {preview && <img className="ci-preview" src={preview} alt="your photo for today" />}
      <div className="photo-row">
        <button className={"photo-btn" + (file && file._src === "cam" ? " has" : "")} onClick={() => cam.current?.click()}>📷 take a photo</button>
        <button className={"photo-btn" + (file && file._src === "gal" ? " has" : "")} onClick={() => gal.current?.click()}>🖼 from gallery</button>
      </div>
      <input ref={cam} type="file" accept="image/*" capture="user" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { f._src = "cam"; setFile(f); } }} />
      <input ref={gal} type="file" accept="image/*" hidden onChange={(e) => { const f = e.target.files?.[0]; if (f) { f._src = "gal"; setFile(f); } }} />
      <div className="mood-row">{MOODS.map((m) => <button key={m} className={"mood-btn" + (mood === m ? " sel" : "")} onClick={() => setMood(m)}>{m}</button>)}</div>
      <input className="note-input" placeholder="one line about today… (optional)" aria-label="one line about today" maxLength={60} value={note} onChange={(e) => setNote(e.target.value)} />
      <button className="save-btn" disabled={!canSave || busy} onClick={save}>{busy ? "posting…" : existing ? "Update my check-in 💛" : "Check in 💛"}</button>
    </Sheet>
  );
}
