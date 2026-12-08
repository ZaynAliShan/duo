"use client";
/* Us — C · warm & clear (Zain's pick from duo-us-reskin.html): the two of you up top (faces, days together, the next
 * round number and monthly mark), keepsakes, last month's letter in an envelope, then one plain settings list whose
 * rows open small sheets. Logic is unchanged from the old page: recap caching, two-tap leave/delete, timezone confirm,
 * realtime-safe name field. */
import "./us.css";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { format, subMonths } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Photo from "@/components/Photo";
import Sheet from "@/components/Sheet";
import CountUp from "@/components/CountUp";
import { heartPop } from "@/components/Confetti";
import { fmt, dayKey, todayKey, fromKey, initials } from "@/lib/format";
import { SWATCHES } from "@/lib/palette";
import { buildRecap } from "@/lib/recap";
import { together, keepsakes, streakLine } from "@/lib/us";
import { fetchAll } from "@/lib/queries/all";
import PhotoCrop from "@/components/PhotoCrop";
import { uploadPhoto, freshPath, removeQuietly } from "@/lib/photos";
import { signOutClean } from "@/lib/session";
import { copy } from "@/lib/copy";
import AccountForm, { acctEmoji } from "@/components/AccountForm";
import DateField from "@/components/DateField";

const rs = (n) => fmt(n);

export default function UsPage() {
  const { supabase, couple, me, partner, tz, categories } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error, { live }] = useLive(["entries", "goal_contributions", "goals", "categories", "couples", "profiles"], async () => {
    if (!couple) return null;
    const [e, c, g, r, cy] = await Promise.all([
      // paged: one request stops at 1,000 rows, and these are read oldest first, so the newest would be lost
      fetchAll(() => supabase.from("entries").select("*").eq("couple_id", couple.id).order("happened_at").order("id")),
      fetchAll(() => supabase.from("goal_contributions").select("*").eq("couple_id", couple.id).order("created_at").order("id")),
      supabase.from("goals").select("*").eq("couple_id", couple.id),
      supabase.from("recaps").select("*").eq("couple_id", couple.id),
      supabase.from("cycles").select("user_id").eq("couple_id", couple.id).limit(200),
    ]);
    return { entries: e.map((x) => ({ ...x, k: dayKey(x.happened_at, tz) })), contribs: c.map((x) => ({ ...x, k: dayKey(x.created_at, tz) })),
      goals: must(g), recaps: must(r), cycleUsers: cy.error ? null : [...new Set((cy.data || []).map((x) => x.user_id))] }; // null: couldn't tell
  }, [], "us");
  // one sheet, its content kept while it slides away
  const [sheet, setSheet] = useState({ kind: null, open: false });
  const open = (kind) => setSheet({ kind, open: true });
  const close = () => setSheet((s) => ({ ...s, open: false }));
  // /us#accounts and /us#dates open their sheet, /us#settings scrolls there — on arrival and when only the hash changes
  const ready = !!d;
  useEffect(() => {
    if (!ready) return;
    const go = () => {
      const h = location.hash.slice(1);
      if (h === "accounts") open("cards"); else if (h === "dates") open("dates");
      else if (h === "settings") document.getElementById("settings")?.scrollIntoView({ block: "start" });
    };
    go(); addEventListener("hashchange", go);
    return () => removeEventListener("hashchange", go);
  }, [ready]);

  if (!d) return <><h2 className="pane-title">Us 💛</h2><LoadError error={error} onRetry={refresh} what="this page" />{!error && <PageWait what="Us" />}</>;
  // her cycle row: only for whoever's cycle it is (or when nobody has one yet)
  const showCycle = !!d.cycleUsers && (d.cycleUsers.includes(me.id) || !d.cycleUsers.length);
  return (
    <div className="us">
      <LoadError error={error} onRetry={refresh} what="the latest" />
      <h2 className="pane-title us-title">Us 💛</h2>
      <Hero today={today} onDates={() => open("dates")} />
      <div className="us-cols">
        <div className="us-col">
          <Keepsakes d={d} today={today} />
          <Recap d={d} today={today} live={live} />
        </div>
        <div className="us-col" id="settings">
          <h3 className="us-h">Settings</h3>
          <SettingsList open={open} showCycle={showCycle} />
          <button className="us-tour" onClick={() => window.dispatchEvent(new Event("duo-nux-replay"))}>take the tour again 💛</button>
        </div>
      </div>
      <Sheet open={sheet.open} onClose={close} className="us-sheet">
        {sheet.kind === "you" && <YouSheet />}
        {sheet.kind === "dates" && <DatesSheet today={today} />}
        {sheet.kind === "tz" && <TzSheet />}
        {sheet.kind === "cats" && <Categories />}
        {sheet.kind === "cards" && <Accounts />}
        {sheet.kind === "door" && <DoorSheet open={sheet.open} />}
        <button className="save-btn us-done" onClick={close}>done</button>
      </Sheet>
    </div>
  );
}

function Face({ p, cls }) {
  return <span className={"us-face " + cls}>{p?.avatar_url ? <Photo bucket="avatars" path={p.avatar_url} /> : initials(p?.display_name)}</span>;
}

/* ① the two of you */
function Hero({ today, onDates }) {
  const { couple, me, partner } = useDuo();
  const router = useRouter();
  const since = couple.together_since || couple.anniversary;
  const t = useMemo(() => together(since, today), [since, today]);
  const bar = t && !t.future && (
    <div className="us-ms">
      <div className="us-bar"><i style={{ "--w": `${Math.round(t.round.pct * 100)}%` }} /></div>
      <div className="us-ms-l"><span>{t.round.prev || "day one"}</span><span>{t.round.next} days · {t.round.on}</span></div>
    </div>
  );
  return (
    <section className="us-hero">
      <div className="us-faces">
        <Face p={me} cls="me" />
        {partner && <><span className="us-heart" aria-hidden="true">💛</span><Face p={partner} cls="them" /></>}
      </div>
      <div className="us-hero-mid">
        <div className="us-names">{me.display_name}{partner ? ` & ${partner.display_name}` : ""}</div>
        {!t ? (
          <button className="us-add-day" onClick={onDates}>when did it all start? add the day →</button>
        ) : t.future ? (
          <div className="us-sub">it all starts {t.startsIn} · {t.startsOn} 💛</div>
        ) : (
          <>
            {/* the first day says "day one", not "0 days" (as the sidebar and the scrapbook hide 0) */}
            <div className="us-days">{t.days > 0 ? <><b><CountUp n={t.days} f={(x) => Math.round(x).toLocaleString("en-PK")} ms={1300} delay={250} /></b>{t.days === 1 ? "day" : "days"} together</> : <><b>day one</b> together</>}</div>
            <div className="us-sub">{t.span} · since {format(fromKey(since), "d MMM yyyy")}</div>
            <div className="us-only-phone">{bar}</div>
            <button className="us-rib" onClick={onDates}>{t.mark.today ? `🎉 ${t.mark.name} today!` : `🗓 ${t.mark.name} · ${t.mark.on} · ${t.mark.in}`}</button>
          </>
        )}
        {!partner && <button className="us-add-day" onClick={() => router.push("/waiting")}>invite your person →</button>}
      </div>
      <div className="us-only-wide">{bar}</div>
    </section>
  );
}

/* a small flame for a day you two wrote something; the tile's streak row */
function Flame() {
  return (
    <svg viewBox="0 0 20 26" width="21" height="27" aria-hidden="true">
      <path d="M10 1c1 4.5 6.5 7.5 6.5 14.2A6.5 6.5 0 0 1 3.5 15.4c0-3.4 1.7-5.4 3.4-7 0 2.4.9 4 2.5 4.4C8.6 9 9.2 4.6 10 1z" fill="var(--us-flame-out)" />
      <path d="M10 12.5c1.9 1.8 3 3.2 3 5.1a3 3 0 0 1-6 0c0-1.6.9-2.9 3-5.1z" fill="var(--us-flame-in)" />
    </svg>
  );
}

/* ② keepsakes — all time */
function Keepsakes({ d, today }) {
  const { couple, categories } = useDuo();
  const k = useMemo(() => keepsakes({ entries: d.entries, contribs: d.contribs, goals: d.goals, categories, todayKey: today }), [d, categories, today]);
  const since = couple.together_since || couple.anniversary;
  const days = ["S", "M", "T", "W", "T", "F", "S"];
  const ring = k.nearest ? Math.round(k.nearest.pct * 100) : 0;
  return (
    <section className="us-keeps">
      <div className="us-h-row">
        <h3 className="us-h">Keepsakes</h3>
        {since && <span className="us-inked" aria-hidden="true"><b>DUO</b><span>since</span><span className="dt">{format(fromKey(since), "d.M.yy")}</span></span>}
      </div>
      <Link href="/goals" className="us-kp us-kp-jar" style={{ "--i": 0 }}>
        <span className="us-jar" aria-hidden="true"><span className="lid" /><span className="glass"><i style={{ "--f": `${Math.max(14, Math.min(92, Math.round(k.fill * 100)))}%` }} /></span></span>
        <span className="us-kp-t">
          <span className="v"><CountUp n={k.saved} f={(x) => rs(x)} delay={200} /></span>
          <span className="k">saved together</span>
          <span className="s">{k.jars ? `in ${k.jars} ${k.jars === 1 ? "jar" : "jars"}` : "jars + what stayed under the soft caps"}{k.thisMonth > 0 ? ` · +${rs(k.thisMonth)} this month` : ""}</span>
        </span>
      </Link>
      <div className="us-kp-two">
        <div className="us-kp us-kp-streak" style={{ "--i": 1 }}>
          <span className="v"><CountUp n={k.longest} delay={300} /> {k.longest === 1 ? "day" : "days"}</span>
          <span className="k">{streakLine(k)}</span>
          <span className="us-week" aria-label="the last seven days">
            {k.week.map((w, i) => (
              <span key={w.k} className={(w.on ? "on" : "") + (w.on && k.week[i - 1]?.on ? " join" : "") + (w.today ? " now" : "")} style={{ "--j": i }}>
                <i>{w.on ? <Flame /> : null}</i>{days[fromKey(w.k).getDay()]}
              </span>
            ))}
          </span>
        </div>
        <Link href="/goals" className="us-kp us-kp-goal" style={{ "--i": 2 }}>
          {k.done ? (
            <>
              <span className="us-trophy" aria-hidden="true">{k.lastDone.emoji}</span>
              <span className="v">{k.done} 🎉</span>
              <span className="k">{k.done === 1 ? "goal done" : "goals done"}</span>
              <span className="s">last: {k.lastDone.name}</span>
            </>
          ) : k.nearest ? (
            <>
              <span className="us-ring" style={{ "--us-pct": ring }} aria-hidden="true"><span>{k.nearest.emoji}</span></span>
              <span className="v">{ring}%</span>
              <span className="k">{k.nearest.name}</span>
              <span className="s">first 🎉 on its way</span>
            </>
          ) : (
            <>
              <span className="us-trophy" aria-hidden="true">🫙</span>
              <span className="v">first jar?</span>
              <span className="s">start one in Goals</span>
            </>
          )}
        </Link>
      </div>
    </section>
  );
}

/* ③ last month — the recap, cached in `recaps`, regenerated if an entry in that month was edited later */
function Recap({ d, today, live }) {
  const { supabase, couple, categories, me, partner } = useDuo();
  const lastM = format(subMonths(fromKey(today.slice(0, 7) + "-01"), 1), "yyyy-MM");
  const prevM = format(subMonths(fromKey(lastM + "-01"), 1), "yyyy-MM");
  const recap = useMemo(() => {
    const inM = (k) => k.startsWith(lastM), inP = (k) => k.startsWith(prevM);
    const byMonth = {}; d.contribs.filter((c) => c.k < lastM).forEach((c) => { byMonth[c.k.slice(0, 7)] = (byMonth[c.k.slice(0, 7)] || 0) + Number(c.amount); });
    return buildRecap({ monthKey: lastM, entries: d.entries.filter((e) => inM(e.k)), prevEntries: d.entries.filter((e) => inP(e.k)), contribs: d.contribs.filter((c) => inM(c.k)), prevContribs: d.contribs.filter((c) => inP(c.k)),
      categories, goals: d.goals, bestContribBefore: Math.max(0, ...Object.values(byMonth)) });
  }, [d, lastM, categories]);
  const wrote = useRef(0);
  useEffect(() => {
    // a copy this device remembered may be days old: only the server's answer decides whether the letter is rewritten
    if (!live) return;
    // cache so the letter is stable; regenerate when an entry from that month was edited after the last generation.
    // `recaps` has no realtime feed, so remember our own write — otherwise every event re-upserts against stale data.
    const cached = d.recaps.find((r) => r.month === lastM + "-01");
    const latestEdit = d.entries.filter((e) => e.k.startsWith(lastM)).reduce((m, e) => Math.max(m, new Date(e.updated_at).getTime()), 0);
    const knownGen = Math.max(wrote.current, cached ? new Date(cached.generated_at).getTime() : 0);
    if ((!cached && !wrote.current) || knownGen < latestEdit) {
      wrote.current = Date.now();
      supabase.from("recaps").upsert({ couple_id: couple.id, month: lastM + "-01", payload: recap, generated_at: new Date(wrote.current).toISOString() }).then(() => {});
    }
  }, [recap, live]);

  const [isOpen, setOpen] = useState(false);
  const letter = useRef(); const [h, setH] = useState(200);
  useLayoutEffect(() => { if (letter.current) setH(letter.current.offsetHeight); }, [recap, isOpen]);
  const popped = useRef(false);
  const name = format(fromKey(lastM + "-01"), "MMMM");
  const quiet = !recap.total && !recap.goalLines.length && !recap.moments;
  function toggle(e) {
    const next = !isOpen; setOpen(next);
    if (next && !popped.current) { popped.current = true; const el = e.currentTarget; setTimeout(() => heartPop(el.querySelector(".us-letter")), 900); }
  }
  return (
    <section className="us-recap">
      <h3 className="us-h">Last month</h3>
      <button className={"us-env" + (isOpen ? " open" : "")} style={{ "--lh": `${h}px` }} onClick={toggle} aria-expanded={isOpen}
        aria-label={isOpen ? `tuck ${name}'s letter back in` : `open ${name}'s letter`}>
        <span className="us-env-back" />
        <span className="us-slot">
          <span className="us-letter" ref={letter}>
            <span className="us-l-h">{name}, together 💌</span>
            {quiet ? <span className="us-l-li">a quiet month — nothing logged. That's allowed 💛</span> : <>
              <span className="us-l-li">spent <b>{fmt(recap.total)}</b>{recap.topCat && <> · mostly {recap.topCat.name} {recap.topCat.emoji}</>}</span>
              {recap.biggest && <span className="us-l-li">biggest: <b>{fmt(recap.biggest.amount)}</b> — {recap.biggest.note || recap.biggest.category}</span>}
              {recap.goalLines.map((g, i) => <span className="us-l-li" key={i}>added <b>{fmt(g.amount)}</b> to {g.name} {g.emoji}</span>)}
              {recap.moments > 0 && <span className="us-l-li">{recap.moments} {recap.moments === 1 ? "moment" : "moments"} kept ✨</span>}
            </>}
            {!quiet && recap.cheer && <span className="us-l-cheer">{recap.cheer}</span>}
            <span className="us-l-sign">— {me.display_name}{partner ? ` & ${partner.display_name}` : ""}</span>
          </span>
        </span>
        <span className="us-env-front"><span className="us-env-to">to {me.display_name}{partner ? ` & ${partner.display_name}` : ""}</span></span>
        <span className="us-env-stamp" aria-hidden="true"><i>💌</i></span>
        <span className="us-env-mark" aria-hidden="true">{format(fromKey(today.slice(0, 7) + "-01"), "d MMM")}</span>
        <span className="us-env-flap" />
        <span className="us-seal" aria-hidden="true">{initials(name)}</span>
      </button>
      <div className="us-env-hint">{isOpen ? "tap to tuck it back in" : `${name}'s letter — tap to open`}</div>
    </section>
  );
}

/* ④ settings — one plain list; rows show their value, switches flip in place, the rest open a sheet */
function Row({ ico, title, sub, value, onClick, children, id, quiet }) {
  const body = <><span className="ic" aria-hidden="true">{ico}</span><span className="t">{title}{sub && <small>{sub}</small>}</span>{value != null && <span className="v">{value}</span>}{children}{onClick && <span className="chev" aria-hidden="true">›</span>}</>;
  return onClick ? <button id={id} className={"us-li" + (quiet ? " quiet" : "")} onClick={onClick}>{body}</button> : <div id={id} className="us-li">{body}</div>;
}
function Switch({ on, onClick, label }) {
  return <button className={"us-tg" + (on ? " on" : "")} role="switch" aria-checked={!!on} aria-label={label} onClick={onClick} />;
}
function SettingsList({ open, showCycle }) {
  const { supabase, me, partner, couple, reload, toast, theme, flipTheme, categories, officeReady, accountsReady, myAccounts } = useDuo();
  const router = useRouter();
  const saveProfile = async (patch) => { const { error } = await supabase.from("profiles").update(patch).eq("id", me.id); if (error) toast(error.message); else reload(); };
  const live = categories.filter((c) => !c.archived);
  const since = couple.together_since || couple.anniversary;
  const city = (couple.timezone || "").split("/").pop().replace(/_/g, " ");
  return (
    <>
      <div className="us-gt">You</div>
      <div className="us-grp">
        <Row ico={<Face p={me} cls="mini" />} title={me.display_name} sub="name, colour, photo" value={<span className="us-dot" />} onClick={() => open("you")} />
        <Row ico={theme === "dark" ? "🌙" : "☀️"} title="Dark mode" sub={theme === "dark" ? "on — easy on the eyes" : "off"}><Switch on={theme === "dark"} onClick={flipTheme} label="dark mode" /></Row>
        {officeReady && <Row id="office-switch" ico="🏢" title="I log office expenses" sub={me.office_on ? "Office page + an Office tab in ＋" : "adds an Office page, kept apart from home"}>
          <Switch on={me.office_on} onClick={() => saveProfile({ office_on: !me.office_on })} label="office expenses" /></Row>}
        {showCycle && <Row ico="🌸" title="Cycle sharing" sub={me.cycle_shared ? `sharing with ${partner?.display_name || "them"}` : "just for me"}>
          <Switch on={me.cycle_shared} onClick={() => saveProfile({ cycle_shared: !me.cycle_shared })} label="cycle sharing" /></Row>}
      </div>
      <div className="us-gt">Our Duo</div>
      <div className="us-grp">
        <Row ico="💛" title="Together since & anniversary" sub="marked every month on the calendar" value={since ? format(fromKey(since), "d MMM yyyy") : "add"} onClick={() => open("dates")} />
        <Row ico="🕰" title={'What "today" means'} sub="the day every entry lands on" value={city} onClick={() => open("tz")} />
        {!partner && <Row ico="💌" title="Your person" sub="they haven't joined yet" value="invite" onClick={() => router.push("/waiting")} />}
      </div>
      <div className="us-gt">Money setup</div>
      <div className="us-grp">
        <Row ico="🏷" title="Categories" sub={`${live.length} shared by you both`} value={<span className="us-emo">{live.slice(0, 5).map((c) => c.emoji).join("")}</span>} onClick={() => open("cats")} />
        {accountsReady && <Row ico="💳" title="My cards & cash" sub="only you can change yours" value={myAccounts.length} onClick={() => open("cards")} />}
      </div>
      <div className="us-gt">Account</div>
      <div className="us-grp">
        <Row ico="🚪" title="Sign out, leave or delete" quiet onClick={() => open("door")} />
      </div>
    </>
  );
}

/* sheets */
function YouSheet() {
  const { supabase, me, reload, toast } = useDuo();
  const [name, setName] = useState(me.display_name); const [color, setColor] = useState(me.avatar_color);
  const nameRef = useRef(); const fileRef = useRef();
  // a realtime `profiles` event must not wipe what's being typed right now
  useEffect(() => { if (document.activeElement !== nameRef.current) setName(me.display_name); setColor(me.avatar_color); }, [me]);
  const saveProfile = async (patch) => { const { error } = await supabase.from("profiles").update(patch).eq("id", me.id); if (error) toast(error.message); else reload(); };
  // a picked photo opens the crop step first (see it, move it, zoom), then the framed square is uploaded
  const [cropFile, setCropFile] = useState(null), [saving, setSaving] = useState(false);
  function pickPhoto(e) {
    const f = e.target.files?.[0]; e.target.value = "";
    if (f) setCropFile(f);
  }
  async function saveCropped(f) {
    setSaving(true);
    try {
      // new object name each time (old URL caches can't show a stale face), then the previous file is tidied away
      const p = await uploadPhoto(supabase, "avatars", freshPath(me.id, "avatar"), f);
      await saveProfile({ avatar_url: p });
      if (me.avatar_url && me.avatar_url !== p) removeQuietly(supabase, "avatars", me.avatar_url);
    } catch (err) { toast(err?.message?.includes("format") ? err.message : "that photo didn't upload 💛"); }
    setSaving(false); setCropFile(null);
  }
  return (
    <>
      <h3 className="us-sh-t">You 💛</h3>
      <p className="us-sh-s">only you can change these</p>
      <div className="us-photo">
        <button onClick={() => fileRef.current?.click()} aria-label="change your photo"><Face p={{ ...me, display_name: name || me.display_name }} cls="big" /><span>change photo</span></button>
        <input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} />
      </div>
      <PhotoCrop file={cropFile} busy={saving} onDone={saveCropped} onClose={() => setCropFile(null)} onAnother={() => { setCropFile(null); fileRef.current?.click(); }} />
      <label className="us-sr"><span className="k">name</span>
        <input ref={nameRef} className="note-input" value={name} maxLength={24} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== me.display_name && saveProfile({ display_name: name.trim() })} /></label>
      <div className="us-sr"><span className="k">your colour</span>
        <div className="us-sws">{SWATCHES.map((s) => <button key={s.key} className={"swatch" + (color === s.main ? " sel" : "")} style={{ background: s.main }} onClick={() => { setColor(s.main); saveProfile({ avatar_color: s.main }); }} aria-label={s.key} />)}</div></div>
    </>
  );
}

function DatesSheet({ today }) {
  const { supabase, couple, reload, toast } = useDuo();
  const saveCouple = async (patch) => { const { error } = await supabase.from("couples").update(patch).eq("id", couple.id); if (error) toast(error.message); else reload(); };
  const t = together(couple.together_since || couple.anniversary, today);
  return (
    <>
      <h3 className="us-sh-t">Our dates 💛</h3>
      <p className="us-sh-s">either of you can change these</p>
      <div className="us-sr"><span className="k">together since</span><DateField className="df-small" value={couple.together_since || ""} clearable placeholder="add" ariaLabel="together since" onChange={(k) => saveCouple({ together_since: k || null })} /></div>
      <div className="us-sr"><span className="k">anniversary<small>marked every month on the calendar; the yearly one gets its name</small></span><DateField className="df-small" value={couple.anniversary || ""} clearable placeholder="add" ariaLabel="anniversary" onChange={(k) => saveCouple({ anniversary: k || null })} /></div>
      {t && !t.future && <>
        <div className="us-gt" style={{ marginTop: 16 }}>coming up</div>
        {t.soon.map((s) => <div className="us-soon" key={s.what}><span>{s.what}</span><span>{s.on} · {s.in}</span></div>)}
      </>}
    </>
  );
}

function TzSheet() {
  const { supabase, couple, reload, toast } = useDuo();
  const [pending, setPending] = useState(null);
  const saveCouple = async (patch) => { const { error } = await supabase.from("couples").update(patch).eq("id", couple.id); if (error) toast(error.message); else reload(); };
  // changing the timezone re-buckets every entry's "day" (streaks, day totals, calendars) — confirm before it lands
  function pick(v) { if (v === couple.timezone) { setPending(null); return; } if (pending !== v) { setPending(v); return; } setPending(null); saveCouple({ timezone: v }); }
  const tzs = ["Asia/Karachi", "Asia/Dubai", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];
  return (
    <>
      <h3 className="us-sh-t">What "today" means 🕰</h3>
      <p className="us-sh-s">the day every entry lands on, for both of you</p>
      <div className="us-sr"><span className="k">timezone</span><select className="note-input" value={pending || couple.timezone} onChange={(e) => pick(e.target.value)}>{[couple.timezone, ...tzs].filter((v, i, a) => a.indexOf(v) === i).map((t) => <option key={t}>{t}</option>)}</select></div>
      {pending && <div className="kind-msg">this moves every entry's "day" for both of you — streaks and day totals shift. <button className="link-btn" onClick={() => pick(pending)}>yes, switch to {pending}</button> · <button className="link-btn" onClick={() => setPending(null)}>keep {couple.timezone}</button></div>}
    </>
  );
}

function DoorSheet({ open }) {
  const { supabase, reload, toast } = useDuo();
  const router = useRouter();
  const [armed, setArmed] = useState(null); // 'leave' | 'delete'
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 6000); return () => clearTimeout(t); }, [armed]);
  useEffect(() => { if (!open) setArmed(null); }, [open]);
  async function leave() {
    if (armed !== "leave") { setArmed("leave"); return; }
    const { error } = await supabase.rpc("leave_couple");
    if (error) return toast("couldn't leave — " + error.message);
    await reload(); router.replace("/onboarding");
  }
  async function deleteAccount() {
    if (armed !== "delete") { setArmed("delete"); return; }
    const { error } = await supabase.rpc("delete_account");
    if (error) return toast("couldn't delete — " + error.message);
    await signOutClean(supabase); router.replace("/"); router.refresh();
  }
  async function signOut() { await signOutClean(supabase); router.replace("/login"); router.refresh(); }
  return (
    <>
      <h3 className="us-sh-t">The door 🚪</h3>
      <p className="us-sh-s">nothing here happens by accident — leaving and deleting ask twice</p>
      <div className="us-sr"><span className="k">this device</span><button className="link-btn" onClick={signOut}>sign out</button></div>
      <div className="us-sr"><span className="k">this Duo</span><button className="link-btn us-q" onClick={leave}>{armed === "leave" ? "yes, leave 🥺" : "leave this Duo"}</button></div>
      {armed === "leave" && <div className="kind-msg">{copy.leaveWarn}</div>}
      <div className="us-sr"><span className="k">my account</span><button className="link-btn us-q" onClick={deleteAccount}>{armed === "delete" ? "yes, delete my account" : "delete my account"}</button></div>
      {armed === "delete" && <div className="kind-msg">{copy.deleteWarn}</div>}
    </>
  );
}

/* cards & accounts — your own "paid with" choices. Add, rename, archive; archived ones keep their name on old entries. */
function Accounts() {
  const { supabase, me, partner, accounts, myAccounts, reload, toast } = useDuo();
  const gone = accounts.filter((a) => a.owner_id === me.id && a.archived);
  const theirs = partner ? accounts.filter((a) => a.owner_id === partner.id && !a.archived) : [];
  const write = async (q, what) => {
    const { error } = await q;
    if (error) toast(error.code === "23505" ? "you already have one with that name 💛" : `couldn't ${what} — ${error.message}`);
    await reload();
  };
  return (
    <div id="accounts">
      <h3 className="us-sh-t">My cards & cash 💳</h3>
      <p className="us-sh-s">the "paid with" choices in your ＋ sheet — only you can change yours</p>
      {myAccounts.map((a) => (
        <div className="us-sr us-edit" key={a.id}>
          <span aria-hidden="true" className="us-e">{acctEmoji(a)}</span>
          <input className="note-input" defaultValue={a.name} maxLength={24} aria-label={`name of ${a.name}`}
            onBlur={(e) => { const v = e.target.value.trim().replace(/\s+/g, " "); if (!v) { e.target.value = a.name; return; } if (v !== a.name) write(supabase.from("accounts").update({ name: v }).eq("id", a.id), "rename it"); }} />
          <button className="link-btn us-q" onClick={() => write(supabase.from("accounts").update({ archived: true }).eq("id", a.id), "archive it")}>archive</button>
        </div>
      ))}
      {!myAccounts.length && <p className="tiny">none yet — add the first one below</p>}
      <AccountForm />
      {gone.length > 0 && <div className="tiny">archived (old entries keep the name): {gone.map((a) => <button key={a.id} className="link-btn" onClick={() => write(supabase.from("accounts").update({ archived: false }).eq("id", a.id), "bring it back")}>{acctEmoji(a)} {a.name} ↺</button>)}</div>}
      {theirs.length > 0 && <div className="tiny">{partner.display_name}'s: {theirs.map((a) => `${acctEmoji(a)} ${a.name}`).join(" · ")}</div>}
    </div>
  );
}

/* categories — add, rename, re-emoji, archive (archived ones keep their history, just leave the chips) */
function Categories() {
  const { supabase, couple, categories, toast } = useDuo();
  const [name, setName] = useState(""); const [emoji, setEmoji] = useState("🌀");
  const write = async (q, what) => { const { error } = await q; if (error) toast(`couldn't ${what} — ${error.message}`); };
  const live = categories.filter((c) => !c.archived), gone = categories.filter((c) => c.archived);
  async function add() {
    const t = name.trim(); if (!t) return;
    await write(supabase.from("categories").insert({ couple_id: couple.id, name: t.slice(0, 20), emoji: (emoji || "🌀").slice(0, 4), color: "#EDE7DE", sort: categories.length }), "add that category");
    setName(""); setEmoji("🌀");
  }
  return (
    <div id="categories">
      <h3 className="us-sh-t">Categories 🏷</h3>
      <p className="us-sh-s">shared by you both · archived ones keep their history</p>
      {live.map((c) => (
        <div className="us-sr us-edit" key={c.id}>
          <input className="note-input us-emoji-in" defaultValue={c.emoji} maxLength={4} aria-label="emoji" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.emoji) write(supabase.from("categories").update({ emoji: v }).eq("id", c.id), "change the emoji"); }} />
          <input className="note-input" defaultValue={c.name} maxLength={20} aria-label="name" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) write(supabase.from("categories").update({ name: v }).eq("id", c.id), "rename it"); }} />
          <button className="link-btn us-q" onClick={() => write(supabase.from("categories").update({ archived: true }).eq("id", c.id), "archive it")}>archive</button>
        </div>
      ))}
      <div className="us-sr us-edit">
        <input className="note-input us-emoji-in" value={emoji} maxLength={4} aria-label="emoji for the new category" onChange={(e) => setEmoji(e.target.value)} />
        <input className="note-input" placeholder="new category…" aria-label="a new category" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
        <button className="link-btn" onClick={add} disabled={!name.trim()}>add</button>
      </div>
      {gone.length > 0 && <div className="tiny">archived (history kept): {gone.map((c) => <button key={c.id} className="link-btn" onClick={() => write(supabase.from("categories").update({ archived: false }).eq("id", c.id), "bring it back")}>{c.emoji} {c.name} ↺</button>)}</div>}
    </div>
  );
}
