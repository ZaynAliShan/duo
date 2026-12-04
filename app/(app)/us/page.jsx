"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { addMonths, differenceInCalendarDays, format, subMonths } from "date-fns";
import { useDuo, useLive, must, LoadError } from "@/components/DuoProvider";
import Photo from "@/components/Photo";
import { fmt, dayKey, todayKey, fromKey } from "@/lib/format";
import { SWATCHES } from "@/lib/palette";
import { buildRecap } from "@/lib/recap";
import { uploadPhoto, freshPath, removeQuietly } from "@/lib/photos";
import { signOutClean } from "@/lib/session";
import { copy } from "@/lib/copy";
import AccountForm, { acctEmoji } from "@/components/AccountForm";
import DateField from "@/components/DateField";

export default function UsPage() {
  const { supabase, couple, me, partner, tz, categories } = useDuo();
  const today = todayKey(tz);
  const [d, refresh, error] = useLive(["entries", "goal_contributions", "goals", "categories", "couples", "profiles"], async () => {
    if (!couple) return null;
    const [e, c, g, r] = await Promise.all([
      supabase.from("entries").select("*").eq("couple_id", couple.id).order("happened_at"),
      supabase.from("goal_contributions").select("*").eq("couple_id", couple.id).order("created_at"),
      supabase.from("goals").select("*").eq("couple_id", couple.id),
      supabase.from("recaps").select("*").eq("couple_id", couple.id),
    ]);
    return { entries: must(e).map((x) => ({ ...x, k: dayKey(x.happened_at, tz) })), contribs: must(c).map((x) => ({ ...x, k: dayKey(x.created_at, tz) })), goals: must(g), recaps: must(r) };
  });
  if (!d) return <><h2 className="pane-title">Us 💛</h2><LoadError error={error} onRetry={refresh} what="this page" /></>;
  return (
    <>
      <LoadError error={error} onRetry={refresh} what="the latest" />
      <Story d={d} today={today} />
      <Recap d={d} today={today} />
      <Settings />
      <button className="nux-replay" onClick={() => window.dispatchEvent(new Event("duo-nux-replay"))}>take the tour again 💛</button>
    </>
  );
}

/* ① since day one */
function Story({ d, today }) {
  const { couple, categories, tz } = useDuo();
  const T = fromKey(today);
  const stats = useMemo(() => {
    // saved together = all contributions + Σ finished months of capped categories: max(0, cap − spent)
    let saved = d.contribs.reduce((s, c) => s + Number(c.amount), 0);
    const capped = categories.filter((c) => c.monthly_cap && !c.archived);
    if (capped.length && d.entries.length) {
      // every FINISHED calendar month since the first entry — a quiet month counts its full caps too
      const first = d.entries.reduce((min, e) => (e.k < min ? e.k : min), d.entries[0].k).slice(0, 7);
      for (let m = fromKey(first + "-01"); ; m = addMonths(m, 1)) {
        const mk = format(m, "yyyy-MM");
        if (mk >= today.slice(0, 7)) break;
        capped.forEach((c) => {
          const spent = d.entries.filter((e) => e.kind === "expense" && e.category_id === c.id && e.k.startsWith(mk)).reduce((s, e) => s + Number(e.amount), 0);
          saved += Math.max(0, Number(c.monthly_cap) - spent);
        });
      }
    }
    const days = [...new Set(d.entries.filter((e) => e.source !== "statement").map((e) => e.k))].sort();
    let longest = 0, run = 0, prev = null;
    days.forEach((k) => { run = prev && differenceInCalendarDays(fromKey(k), fromKey(prev)) === 1 ? run + 1 : 1; longest = Math.max(longest, run); prev = k; });
    const done = d.goals.filter((g) => g.completed_at).length;
    return { saved, longest, done };
  }, [d, categories, today]);
  const since = couple.together_since || couple.anniversary;
  return (
    <section className="us-sec">
      <div className="us-sec-head"><h3 className="us-sec-title">Our story 💛</h3><p className="us-sec-hint">All-time keepsakes. The money picture and soft caps now live in <Link href="/spending">Spending 💸</Link></p></div>
      <div className="forever">
        <div className="f-stat"><div className="v"><Count n={stats.saved} prefix="Rs " /></div><div className="k">saved together <small style={{ display: "block", fontWeight: 600, opacity: .75 }}>jars + what stayed under the soft caps</small></div></div>
        <div className="f-stat"><div className="v"><Count n={stats.longest} suffix=" days" /></div><div className="k">longest streak</div></div>
        <div className="f-stat"><div className="v"><Count n={stats.done} suffix=" 🎉" /></div><div className="k">goals completed</div></div>
        <div className="f-stat"><div className="v">{since ? format(fromKey(since), "MMM d, yyyy") : "—"}</div><div className="k">together since 💛</div></div>
      </div>
    </section>
  );
}
function Count({ n, prefix = "", suffix = "" }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    if (matchMedia("(prefers-reduced-motion: reduce)").matches) { setV(n); return; }
    const t0 = performance.now(); let raf;
    const tick = (t) => { const k = Math.min(1, (t - t0) / 1100), e = 1 - Math.pow(1 - k, 3); setV(Math.round(n * e)); if (k < 1) raf = requestAnimationFrame(tick); };
    raf = requestAnimationFrame(tick); return () => cancelAnimationFrame(raf);
  }, [n]);
  return prefix + v.toLocaleString("en-PK") + suffix;
}

/* ③ last month — the recap envelope, cached in `recaps`, regenerated if an entry in that month was edited later */
function Recap({ d, today }) {
  const { supabase, couple, categories } = useDuo();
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
    // cache so the envelope is stable; regenerate when an entry from that month was edited after the last generation.
    // `recaps` has no realtime feed, so remember our own write — otherwise every event re-upserts against stale data.
    const cached = d.recaps.find((r) => r.month === lastM + "-01");
    const latestEdit = d.entries.filter((e) => e.k.startsWith(lastM)).reduce((m, e) => Math.max(m, new Date(e.updated_at).getTime()), 0);
    const knownGen = Math.max(wrote.current, cached ? new Date(cached.generated_at).getTime() : 0);
    if ((!cached && !wrote.current) || knownGen < latestEdit) {
      wrote.current = Date.now();
      supabase.from("recaps").upsert({ couple_id: couple.id, month: lastM + "-01", payload: recap, generated_at: new Date(wrote.current).toISOString() }).then(() => {});
    }
  }, [recap]);
  const name = format(fromKey(lastM + "-01"), "MMMM");
  return (
    <section className="us-sec">
      <div className="us-sec-head"><div className="us-eyebrow">Last month</div><h3 className="us-sec-title">The recap card 💌</h3><p className="us-sec-hint">Written from last month's entries the first time either of you opens Us in a new month — open it together.</p></div>
      <details className="recap-fold">
        <summary><span className="rf-ico">💌</span><span className="rf-closed">Open {name}'s recap</span><span className="rf-open">Tuck it back in 💛</span></summary>
        <div className="recap">
          <div className="stamp">{name} recap</div>
          <h4>Last month, together:</h4>
          <ul>
            <li>Spent <b>{fmt(recap.total)}</b>{recap.topCat && <> · top category <b>{recap.topCat.name} {recap.topCat.emoji}</b></>}</li>
            {recap.biggest && <li>Biggest single: <b>{fmt(recap.biggest.amount)}</b>{recap.biggest.note ? ` — ${recap.biggest.note}` : ` — ${recap.biggest.category}`}</li>}
            {recap.goalLines.map((g) => <li key={g.name}>Added <b>{fmt(g.amount)}</b> to {g.name} {g.emoji}</li>)}
            {recap.moments > 0 && <li>{recap.moments} {recap.moments === 1 ? "moment" : "moments"} kept ✨</li>}
          </ul>
          <div className="cheer">{recap.cheer}</div>
        </div>
      </details>
    </section>
  );
}

/* profile + couple settings */
function Settings() {
  const { supabase, me, partner, couple, reload, toast, theme, flipTheme, categories, officeReady } = useDuo();
  const router = useRouter();
  const [name, setName] = useState(me.display_name); const [color, setColor] = useState(me.avatar_color);
  const [armed, setArmed] = useState(null); // 'leave' | 'delete'
  const [tzPending, setTzPending] = useState(null);
  const nameRef = useRef(); const fileRef = useRef();
  // a realtime `profiles` event must not wipe what's being typed right now
  useEffect(() => { if (document.activeElement !== nameRef.current) setName(me.display_name); setColor(me.avatar_color); }, [me]);
  useEffect(() => { if (!armed) return; const t = setTimeout(() => setArmed(null), 6000); return () => clearTimeout(t); }, [armed]);
  const saveProfile = async (patch) => { const { error } = await supabase.from("profiles").update(patch).eq("id", me.id); if (error) toast(error.message); else { reload(); } };
  const saveCouple = async (patch) => { const { error } = await supabase.from("couples").update(patch).eq("id", couple.id); if (error) toast(error.message); else reload(); };
  async function pickPhoto(e) {
    const f = e.target.files?.[0]; if (!f) return;
    try {
      // new object name each time (old URL caches can't show a stale face), then the previous file is tidied away
      const p = await uploadPhoto(supabase, "avatars", freshPath(me.id, "avatar"), f);
      await saveProfile({ avatar_url: p });
      if (me.avatar_url && me.avatar_url !== p) removeQuietly(supabase, "avatars", me.avatar_url);
    } catch (err) { toast(err?.message?.includes("format") ? err.message : "that photo didn't upload 💛"); }
  }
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
  // changing the timezone re-buckets every entry's "day" (streaks, day totals, calendars) — confirm before it lands
  function pickTz(v) { if (v === couple.timezone) return; if (tzPending !== v) { setTzPending(v); return; } setTzPending(null); saveCouple({ timezone: v }); }
  const tzs = ["Asia/Karachi", "Asia/Dubai", "Asia/Kolkata", "Europe/London", "Europe/Berlin", "America/New_York", "America/Los_Angeles", "Australia/Sydney"];
  return (
    <section className="us-sec" id="settings">
      <div className="us-sec-head"><div className="us-eyebrow">Settings</div><h3 className="us-sec-title">You & your Duo ⚙️</h3></div>
      <div className="settings-card">
        <h4>You</h4>
        <div className="settings-row"><span className="k">name</span><input ref={nameRef} className="note-input" style={{ width: 180, marginBottom: 0 }} value={name} maxLength={24} onChange={(e) => setName(e.target.value)} onBlur={() => name.trim() && name.trim() !== me.display_name && saveProfile({ display_name: name.trim() })} /></div>
        <div className="settings-row"><span className="k">colour</span><div className="swatch-row" style={{ margin: 0 }}>{SWATCHES.map((s) => <button key={s.key} className={"swatch" + (color === s.main ? " sel" : "")} style={{ background: s.main, width: 30, height: 30 }} onClick={() => { setColor(s.main); saveProfile({ avatar_color: s.main }); }} aria-label={s.key} />)}</div></div>
        <div className="settings-row"><span className="k">photo</span><span style={{ display: "flex", alignItems: "center", gap: 10 }}><div className="avatar you" style={{ width: 34, height: 34 }}>{me.avatar_url ? <Photo bucket="avatars" path={me.avatar_url} /> : name.charAt(0)}</div><button className="link-btn" onClick={() => fileRef.current?.click()}>change</button><input ref={fileRef} type="file" accept="image/*" hidden onChange={pickPhoto} /></span></div>
        <div className="settings-row"><span className="k">theme</span><button className="link-btn" onClick={flipTheme}>{theme === "dark" ? "☀️ switch to light" : "🌙 switch to dark"}</button></div>
        {officeReady && <div className="settings-row" id="office-switch"><span className="k">office expenses<small style={{ display: "block", fontWeight: 600, opacity: .7 }}>adds an Office page and an Office tab in ＋ — kept apart from household spending</small></span>
          <button className={"cyc-share" + (me.office_on ? " on" : "")} style={{ margin: 0 }} aria-pressed={!!me.office_on} onClick={() => saveProfile({ office_on: !me.office_on })}>{me.office_on ? "I log office expenses " : "off "}<span className="sw" /></button></div>}
        <div className="settings-row"><span className="k">cycle sharing</span><button className={"cyc-share" + (me.cycle_shared ? " on" : "")} style={{ margin: 0 }} onClick={() => saveProfile({ cycle_shared: !me.cycle_shared })}>{me.cycle_shared ? `sharing with ${partner?.display_name || "them"} ` : "just for me "}<span className="sw" /></button></div>
      </div>
      <div className="settings-card">
        <h4>Your Duo {partner ? `· ${me.display_name} & ${partner.display_name}` : ""}</h4>
        <div className="settings-row"><span className="k">together since</span><DateField className="df-small" value={couple.together_since || ""} clearable placeholder="add" ariaLabel="together since" onChange={(k) => saveCouple({ together_since: k || null })} /></div>
        <div className="settings-row"><span className="k">anniversary <small style={{ display: "block", fontWeight: 600, opacity: .7 }}>marked every month on the calendar; the yearly one gets its name</small></span><DateField className="df-small" value={couple.anniversary || ""} clearable placeholder="add" ariaLabel="anniversary" onChange={(k) => saveCouple({ anniversary: k || null })} /></div>
        <div className="settings-row" style={{ flexWrap: "wrap" }}><span className="k">timezone (what "today" means)</span><select className="note-input" style={{ width: 200, marginBottom: 0 }} value={tzPending || couple.timezone} onChange={(e) => pickTz(e.target.value)}>{[couple.timezone, ...tzs].filter((v, i, a) => a.indexOf(v) === i).map((t) => <option key={t}>{t}</option>)}</select>
          {tzPending && <div className="kind-msg" style={{ flexBasis: "100%" }}>this moves every entry's "day" for both of you — streaks and day totals shift. <button className="link-btn" onClick={() => pickTz(tzPending)}>yes, switch to {tzPending}</button> · <button className="link-btn" onClick={() => setTzPending(null)}>keep {couple.timezone}</button></div>}
        </div>
        {!partner && <div className="settings-row"><span className="k">your person</span><button className="link-btn" onClick={() => router.push("/waiting")}>invite them →</button></div>}
      </div>
      <Categories categories={categories} />
      <Accounts />
      <div className="settings-card">
        <h4>Account</h4>
        <div className="settings-row"><span className="k">this device</span><button className="link-btn" onClick={signOut}>sign out</button></div>
        <div className="settings-row" style={{ flexWrap: "wrap" }}><span className="k">this Duo</span><button className="link-btn" onClick={leave} style={{ color: "var(--ink-soft)" }}>{armed === "leave" ? "yes, leave 🥺" : "leave this Duo"}</button>
          {armed === "leave" && <div className="kind-msg" style={{ flexBasis: "100%" }}>{copy.leaveWarn}</div>}</div>
        <div className="settings-row" style={{ flexWrap: "wrap" }}><span className="k">my account</span><button className="link-btn" onClick={deleteAccount} style={{ color: "var(--ink-soft)" }}>{armed === "delete" ? "yes, delete my account" : "delete my account"}</button>
          {armed === "delete" && <div className="kind-msg" style={{ flexBasis: "100%" }}>{copy.deleteWarn}</div>}</div>
      </div>
    </section>
  );
}

/* cards & accounts — your own "paid with" choices. Add, rename, archive; archived ones keep their name on old entries. */
function Accounts() {
  const { supabase, me, partner, accounts, myAccounts, accountsReady, reload, toast } = useDuo();
  const [open, setOpen] = useState(false);
  if (!accountsReady) return null;
  const gone = accounts.filter((a) => a.owner_id === me.id && a.archived);
  const theirs = partner ? accounts.filter((a) => a.owner_id === partner.id && !a.archived) : [];
  const write = async (q, what) => {
    const { error } = await q;
    if (error) toast(error.code === "23505" ? "you already have one with that name 💛" : `couldn't ${what} — ${error.message}`);
    await reload();
  };
  return (
    <div className="settings-card" id="accounts">
      <h4>Cards & accounts 💳 <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => setOpen(!open)}>{open ? "done ✓" : "edit"}</button></h4>
      <p className="tiny" style={{ margin: "0 0 10px" }}>What you pay with. These are the "paid with" choices in your ＋ sheet — only you can pick or change yours.</p>
      {!open ? (
        <div className="chip-row">
          {myAccounts.map((a) => <span key={a.id} className="chip">{acctEmoji(a)} {a.name}</span>)}
          {!myAccounts.length && <span className="tiny" style={{ margin: 0 }}>none yet — tap edit to add one</span>}
        </div>
      ) : (
        <>
          {myAccounts.map((a) => (
            <div className="settings-row" key={a.id} style={{ gap: 6 }}>
              <span aria-hidden="true" style={{ width: 30, textAlign: "center" }}>{acctEmoji(a)}</span>
              <input className="note-input" style={{ flex: 1, marginBottom: 0 }} defaultValue={a.name} maxLength={24} aria-label={`name of ${a.name}`}
                onBlur={(e) => { const v = e.target.value.trim().replace(/\s+/g, " "); if (!v) { e.target.value = a.name; return; } if (v !== a.name) write(supabase.from("accounts").update({ name: v }).eq("id", a.id), "rename it"); }} />
              <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => write(supabase.from("accounts").update({ archived: true }).eq("id", a.id), "archive it")}>archive</button>
            </div>
          ))}
          <AccountForm />
          {gone.length > 0 && <div className="tiny">archived (old entries keep the name): {gone.map((a) => <button key={a.id} className="link-btn" onClick={() => write(supabase.from("accounts").update({ archived: false }).eq("id", a.id), "bring it back")}>{acctEmoji(a)} {a.name} ↺</button>)}</div>}
        </>
      )}
      {theirs.length > 0 && <div className="tiny">{partner.display_name}'s: {theirs.map((a) => `${acctEmoji(a)} ${a.name}`).join(" · ")}</div>}
    </div>
  );
}

/* categories — add, rename, re-emoji, archive (archived ones keep their history, just leave the chips) */
function Categories({ categories }) {
  const { supabase, couple, toast } = useDuo();
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(""); const [emoji, setEmoji] = useState("🌀");
  const write = async (q, what) => { const { error } = await q; if (error) toast(`couldn't ${what} — ${error.message}`); };
  const live = categories.filter((c) => !c.archived), gone = categories.filter((c) => c.archived);
  async function add() {
    const t = name.trim(); if (!t) return;
    await write(supabase.from("categories").insert({ couple_id: couple.id, name: t.slice(0, 20), emoji: (emoji || "🌀").slice(0, 4), color: "#EDE7DE", sort: categories.length }), "add that category");
    setName(""); setEmoji("🌀");
  }
  return (
    <div className="settings-card">
      <h4>Categories 🏷 <button className="link-btn" style={{ marginLeft: 8 }} onClick={() => setOpen(!open)}>{open ? "done ✓" : "edit"}</button></h4>
      {!open ? <div className="chip-row">{live.map((c) => <span key={c.id} className="chip">{c.emoji} {c.name}</span>)}</div> : (
        <>
          {live.map((c) => (
            <div className="settings-row" key={c.id} style={{ gap: 6 }}>
              <input className="note-input" style={{ width: 52, marginBottom: 0, textAlign: "center" }} defaultValue={c.emoji} maxLength={4} aria-label="emoji" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.emoji) write(supabase.from("categories").update({ emoji: v }).eq("id", c.id), "change the emoji"); }} />
              <input className="note-input" style={{ flex: 1, marginBottom: 0 }} defaultValue={c.name} maxLength={20} aria-label="name" onBlur={(e) => { const v = e.target.value.trim(); if (v && v !== c.name) write(supabase.from("categories").update({ name: v }).eq("id", c.id), "rename it"); }} />
              <button className="link-btn" style={{ color: "var(--ink-soft)" }} onClick={() => write(supabase.from("categories").update({ archived: true }).eq("id", c.id), "archive it")}>archive</button>
            </div>
          ))}
          <div className="settings-row" style={{ gap: 6 }}>
            <input className="note-input" style={{ width: 52, marginBottom: 0, textAlign: "center" }} value={emoji} maxLength={4} aria-label="emoji for the new category" onChange={(e) => setEmoji(e.target.value)} />
            <input className="note-input" style={{ flex: 1, marginBottom: 0 }} placeholder="new category…" value={name} maxLength={20} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && add()} />
            <button className="link-btn" onClick={add} disabled={!name.trim()}>add</button>
          </div>
          {gone.length > 0 && <div className="tiny">archived (history kept): {gone.map((c) => <button key={c.id} className="link-btn" onClick={() => write(supabase.from("categories").update({ archived: false }).eq("id", c.id), "bring it back")}>{c.emoji} {c.name} ↺</button>)}</div>}
        </>
      )}
    </div>
  );
}
