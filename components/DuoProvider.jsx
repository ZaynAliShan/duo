"use client";
import { createContext, useCallback, useContext, useEffect, useId, useMemo, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { swatchFor } from "@/lib/palette";
import { initials } from "@/lib/format";
import { cacheKey, peek, remember, forget, warm, whenWarm } from "@/lib/page-cache";

const Ctx = createContext(null);
export const useDuo = () => useContext(Ctx);
// which pages are showing a remembered copy right now (its own context: the chip changing doesn't re-render the app)
const SyncCtx = createContext({});
export const useSync = () => useContext(SyncCtx);

const LIVE_TABLES = ["profiles", "couples", "entries", "hearts", "pings", "checkins", "answers", "goals", "goal_contributions",
  "bucket_items", "notes", "list_items", "facts", "calendar_marks", "cycles", "cycle_logs", "categories", "accounts", "office_expenses", "office_imports", "statements", "income", "account_moves", "budget_months", "budget_lines", "office_regulars", "cycle_care"];
const OFFICE_TABLES = ["office_expenses", "office_imports"];
const MONEY_TABLES = ["statements", "income", "account_moves"];
const BUDGET_TABLES = ["budget_months", "budget_lines"];
const REGULAR_TABLES = ["office_regulars"];
const CARE_TABLES = ["cycle_care"];

/** Unwrap a supabase response or throw — pages must not render "Rs 0" on a failed fetch. */
export function must(res) {
  if (res?.error) throw res.error;
  return res?.data ?? [];
}

export function DuoProvider({ userId, children }) {
  const supabase = createClient();
  const router = useRouter();
  const pathname = usePathname();
  const [me, setMe] = useState(null);
  const [partner, setPartner] = useState(null);
  const [couple, setCouple] = useState(null);
  const [categories, setCategories] = useState([]);
  const [accounts, setAccounts] = useState([]);       // every payment method in the couple (names for the feed)
  const [accountsReady, setAccountsReady] = useState(false); // false until the table answers — the "paid with" row hides itself
  const [budgetReady, setBudgetReady] = useState(false);     // the Budget tables answer (code can reach a server before its migration)
  const [regularsReady, setRegularsReady] = useState(false); // office_regulars answers ("↻ regular bills" corrections)
  const [careReady, setCareReady] = useState(false); // cycle_care answers (the care ticks on Her cycle)
  const [cycleMine, setCycleMine] = useState(false); // I've logged a period: this page is "My cycle" on my phone
  const [cycleTheirs, setCycleTheirs] = useState(false); // I can see my partner's (she shares): "Her cycle"; neither → "Cycle"
  const cycleMineRef = useRef(false), cycleTheirsRef = useRef(false);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(null);
  const [theme, setTheme] = useState("light");
  const [toasts, setToasts] = useState([]);
  const listeners = useRef(new Set());
  const hadPartner = useRef(null);
  const confettiRef = useRef(null);
  const partnerName = useRef("your person");
  const loadSeq = useRef(0);
  const themeFromProfile = useRef(false);
  const bootKey = cacheKey(userId, "boot");
  const bootPending = useRef(true); // no answer from the server yet: a remembered start may paint

  const load = useCallback(async () => {
    const seq = ++loadSeq.current;
    const { data: mine, error } = await supabase.from("profiles").select("*").eq("id", userId).maybeSingle();
    if (seq !== loadSeq.current) return; // a newer load superseded this one
    bootPending.current = false;
    // offline with a remembered start: the app keeps showing it (and the pages say "offline · last saved …")
    if (error) { setLoadError(error.message); setLoading(false); return; }
    setLoadError(null);
    setMe(mine || null);
    if (mine?.couple_id) {
      const [{ data: c, error: cErr }, { data: members, error: memErr }, { data: cats, error: catErr }, { data: accs, error: accErr }, { error: budgetErr }, { error: regErr }, { error: careErr }, { data: myCycle, error: cycErr }, { data: theirCycle, error: cyc2Err }] = await Promise.all([
        supabase.from("couples").select("*").eq("id", mine.couple_id).maybeSingle(),
        supabase.from("profiles").select("*").eq("couple_id", mine.couple_id),
        supabase.from("categories").select("*").eq("couple_id", mine.couple_id).order("sort"),
        supabase.from("accounts").select("*").eq("couple_id", mine.couple_id).order("created_at"),
        supabase.from("budget_months").select("month").eq("couple_id", mine.couple_id).limit(1),
        supabase.from("office_regulars").select("name_key").eq("couple_id", mine.couple_id).limit(1),
        supabase.from("cycle_care").select("id").eq("couple_id", mine.couple_id).limit(1),
        supabase.from("cycles").select("id").eq("user_id", userId).limit(1), // do I log a cycle? (the nav says "My cycle")
        supabase.from("cycles").select("id").eq("couple_id", mine.couple_id).neq("user_id", userId).limit(1), // can I see hers? ("Her cycle")
      ]);
      if (seq !== loadSeq.current) return;
      // a request that failed (a phone waking up on a flaky network) keeps what was there: it must not look like the
      // couple, its categories or the partner vanished — and the next good load mustn't cheer "You're linked!" again
      if (!cErr) setCouple(c || null);
      if (!memErr) {
        const p = (members || []).find((m) => m.id !== userId) || null;
        partnerName.current = p?.display_name || "your person";
        setPartner(p);
        if (hadPartner.current === false && p) {
          toast("You're linked! 🎉");
          confettiRef.current?.();
        }
        hadPartner.current = !!p;
      }
      if (!catErr) setCategories(cats || []);
      // the same for the cards and the "is this table there?" probes: a failed request on a reload keeps what the last
      // good load said (an empty wallet or a vanished Budget tab after a flaky wake-up). The first load starts at
      // [] / false, so a server without the table still answers "not there".
      if (!accErr) { setAccounts(accs || []); setAccountsReady(true); }
      if (!budgetErr) setBudgetReady(true);
      if (!regErr) setRegularsReady(true);
      if (!careErr) setCareReady(true);
      if (!cycErr) { cycleMineRef.current = !!myCycle?.length; setCycleMine(cycleMineRef.current); }
      if (!cyc2Err) { cycleTheirsRef.current = !!theirCycle?.length; setCycleTheirs(cycleTheirsRef.current); }
      // a complete answer is remembered, so the next start skips "opening Duo…"
      if (c && !cErr && !memErr && !catErr && !accErr && !cycErr && !cyc2Err) {
        remember(bootKey, { me: mine, partner: (members || []).find((m) => m.id !== userId) || null, couple: c, categories: cats || [], accounts: accs || [],
          ready: { budget: !budgetErr, regulars: !regErr, care: !careErr }, cycleMine: !!myCycle?.length, cycleTheirs: !!theirCycle?.length });
      }
    } else {
      forget(bootKey); // no couple now: a remembered start would paint the old one
      setCouple(null); setPartner(null); setCategories([]); setAccounts([]); setAccountsReady(false); setBudgetReady(false); setRegularsReady(false); setCareReady(false); setCycleMine(false); setCycleTheirs(false); cycleMineRef.current = cycleTheirsRef.current = false;
    }
    setLoading(false);
  }, [userId]);

  useEffect(() => { load(); }, [load]);
  // a remembered start: paint it while the server is still answering (the server's answer replaces it)
  useEffect(() => {
    let alive = true;
    warm(userId).then(() => {
      const hit = peek(bootKey);
      if (!alive || !bootPending.current || !hit) return;
      const b = hit.data;
      setMe(b.me); setPartner(b.partner); setCouple(b.couple); setCategories(b.categories); setAccounts(b.accounts); setAccountsReady(true);
      setBudgetReady(b.ready.budget); setRegularsReady(b.ready.regulars); setCareReady(b.ready.care);
      cycleMineRef.current = b.cycleMine; setCycleMine(b.cycleMine); cycleTheirsRef.current = b.cycleTheirs; setCycleTheirs(b.cycleTheirs);
      partnerName.current = b.partner?.display_name || "your person";
      setLoading(false);
    });
    return () => { alive = false; };
  }, [userId]);

  // theme: light is home base, dark is a choice. The device remembers it; the profile carries it to the next device.
  useEffect(() => {
    let t = "light";
    try { t = localStorage.getItem("duo-theme") === "dark" ? "dark" : "light"; } catch {}
    setTheme(t);
  }, []);
  useEffect(() => {
    if (!me?.theme || themeFromProfile.current) return;
    themeFromProfile.current = true;
    let local = null;
    try { local = localStorage.getItem("duo-theme"); } catch {}
    if (local) return; // this device has an explicit choice — keep it
    const t = me.theme === "dark" ? "dark" : "light";
    setTheme(t); document.documentElement.dataset.theme = t;
  }, [me?.theme]);
  const flipTheme = () => {
    const next = theme === "dark" ? "light" : "dark";
    setTheme(next);
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem("duo-theme", next); } catch {}
    if (me) supabase.from("profiles").update({ theme: next }).eq("id", me.id).then(() => {});
  };
  // avatar colours → the prototype's --you / --him tokens
  useEffect(() => {
    const root = document.documentElement.style;
    const dark = theme === "dark";
    const y = swatchFor(me?.avatar_color || "#E8846B");
    const h = swatchFor(partner?.avatar_color || (y.key === "sage" ? "#E8846B" : "#7FA477"));
    root.setProperty("--you", y.main); root.setProperty("--you-soft", dark ? y.darkSoft : y.soft); root.setProperty("--you-text", dark ? y.darkText : y.text);
    root.setProperty("--him", h.main); root.setProperty("--him-soft", dark ? h.darkSoft : h.soft); root.setProperty("--him-text", dark ? h.darkText : h.text);
    const meta = document.querySelector('meta[name="theme-color"]');
    if (meta) meta.content = dark ? "#2B2119" : "#FFF7EA";
  }, [me?.avatar_color, partner?.avatar_color, theme]);

  // the office tables exist once the profile row carries the switch (code can reach a server before its migration)
  const officeReady = !!me && "office_on" in me;
  // balances, income and moves exist once an account row carries the "keep a balance" switch (Cash always exists)
  const moneyReady = accountsReady && accounts.length > 0 && "tracked" in accounts[0];

  // one realtime channel per couple; every page subscribes through `subscribe`
  useEffect(() => {
    if (!couple?.id) return;
    // unique topic per effect run: supabase.channel() reuses a same-named channel, and StrictMode's
    // double-invoke would otherwise hand us the one being torn down
    const ch = supabase.channel(`couple:${couple.id}:${Math.random().toString(36).slice(2)}`);
    const fanOut = (table) => (payload) => {
      const ev = { table, type: payload.eventType, new: payload.new, old: payload.old };
      listeners.current.forEach((fn) => { try { fn(ev); } catch (e) { console.error(e); } });
      if (table === "profiles" || table === "couples" || table === "categories" || table === "accounts") load();
      // the first period logged by me (or one of hers I can see), or the last one removed, renames the nav between
      // "Cycle", "My cycle" and "Her cycle". A delete carries only the id, so any delete is checked — but only while
      // there are periods logged. (Her sharing switched on or off reloads through "profiles".)
      if (table === "cycles" && ((payload.eventType === "INSERT" && (payload.new?.user_id === userId ? !cycleMineRef.current : !cycleTheirsRef.current)) || (payload.eventType === "DELETE" && (cycleMineRef.current || cycleTheirsRef.current)))) load();
      if (table === "pings" && payload.eventType === "INSERT" && payload.new?.from_user !== userId) {
        toast(`💛 ${partnerName.current} is thinking of you`);
      }
    };
    LIVE_TABLES.forEach((table) => {
      // a table Realtime doesn't know yet (code deployed before its migration) would take the whole channel down
      if (table === "accounts" && !accountsReady) return;
      if (OFFICE_TABLES.includes(table) && !officeReady) return;
      if (MONEY_TABLES.includes(table) && !moneyReady) return;
      if (BUDGET_TABLES.includes(table) && !budgetReady) return;
      if (REGULAR_TABLES.includes(table) && !regularsReady) return;
      if (CARE_TABLES.includes(table) && !careReady) return;
      const filter = table === "couples" ? `id=eq.${couple.id}` : `couple_id=eq.${couple.id}`;
      ch.on("postgres_changes", { event: "INSERT", schema: "public", table, filter }, fanOut(table));
      ch.on("postgres_changes", { event: "UPDATE", schema: "public", table, filter }, fanOut(table));
      // DELETE payloads only carry the old row — a couple_id filter can't match them, so listen unfiltered
      // (RLS still scopes what this socket may see; tables have REPLICA IDENTITY FULL for that)
      ch.on("postgres_changes", { event: "DELETE", schema: "public", table }, fanOut(table));
    });
    let wasSubscribed = false;
    ch.subscribe((status, err) => {
      if (status === "SUBSCRIBED") {
        // (re)joined — anything could have happened while we were away: refetch everything
        if (wasSubscribed) { load(); listeners.current.forEach((fn) => { try { fn({ table: "*", type: "RESYNC" }); } catch {} }); }
        wasSubscribed = true;
      }
      if (status === "CHANNEL_ERROR" || status === "TIMED_OUT") console.warn("realtime:", status, err?.message || "");
    });
    ch.on("system", {}, (m) => { if (m?.status === "error") console.warn("realtime system:", m.message); });
    // waking the tab after sleep also refetches (the socket may have dropped without telling us)
    const onWake = () => { if (document.visibilityState === "visible") { load(); listeners.current.forEach((fn) => { try { fn({ table: "*", type: "RESYNC" }); } catch {} }); } };
    document.addEventListener("visibilitychange", onWake);
    addEventListener("online", onWake); // the signal is back: "offline · last saved …" turns into the live numbers
    return () => { document.removeEventListener("visibilitychange", onWake); removeEventListener("online", onWake); supabase.removeChannel(ch); };
  }, [couple?.id, userId, load, accountsReady, officeReady, moneyReady, budgetReady, regularsReady, careReady]);

  // solo mode (or a profile row that hasn't landed yet): nothing to subscribe to — poll, but only while
  // the tab is actually on screen, and back off once it's clearly a long wait
  useEffect(() => {
    const waitingForSomething = (!loading && !me?.couple_id) || (me?.couple_id && !partner);
    if (!waitingForSomething) return;
    const tick = () => { if (document.visibilityState === "visible") load(); };
    let id = setInterval(tick, 4000);
    const slow = setTimeout(() => { clearInterval(id); id = setInterval(tick, 20000); }, 5 * 60 * 1000); // after 5 min: every 20 s
    return () => { clearInterval(id); clearTimeout(slow); };
  }, [loading, me?.couple_id, partner, load]);

  const subscribe = useCallback((fn) => { listeners.current.add(fn); return () => listeners.current.delete(fn); }, []);
  // every useLive showing a remembered copy (or one that couldn't refresh) says so here; the chip reads it
  const [sync, setSync] = useState({});
  const syncReport = useCallback((id, st) => setSync((cur) => {
    if (!st) { if (!(id in cur)) return cur; const n = { ...cur }; delete n[id]; return n; }
    const was = cur[id];
    if (was && was.stale === st.stale && was.error === st.error && was.at === st.at) return cur;
    return { ...cur, [id]: st };
  }), []);

  function toast(msg) {
    const id = Math.random();
    setToasts((t) => [...t, { id, msg }]);
    setTimeout(() => setToasts((t) => t.map((x) => (x.id === id ? { ...x, bye: true } : x))), 2600);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3100);
  }

  // guards: name first, then a couple (waiting screen), then the app
  useEffect(() => {
    if (loading || !me) return;
    const onb = pathname.startsWith("/onboarding"), wait = pathname.startsWith("/waiting");
    if (!me.display_name && !onb) router.replace("/onboarding");
    else if (me.display_name && !me.couple_id && !onb) router.replace("/onboarding"); // /waiting too: with no Duo there's no code to wait on
    else if (me.couple_id && partner && (wait || (onb && me.display_name))) router.replace("/today");
  }, [loading, me, partner, pathname]);

  // my own live payment methods, cards first and cash last — the order of the "paid with" chips
  const myAccounts = useMemo(() => accounts.filter((a) => a.owner_id === userId && !a.archived)
    .sort((a, b) => (a.kind === "cash") - (b.kind === "cash") || a.sort - b.sort || String(a.created_at).localeCompare(String(b.created_at))), [accounts, userId]);

  const value = useMemo(() => ({
    supabase, me, partner, couple, categories, accounts, myAccounts, accountsReady, officeReady, moneyReady, budgetReady, regularsReady, cycleMine, cycleTheirs, loading, loadError, reload: load, subscribe, syncReport, toast, theme, flipTheme,
    accountOf: (id) => (id ? accounts.find((a) => a.id === id) || null : null),
    tz: couple?.timezone || "Asia/Karachi",
    who: (uid) => (uid === userId ? "you" : "him"),
    nameOf: (uid) => (uid === userId ? me?.display_name || "you" : partner?.display_name || "your person"),
    letterOf: (uid) => initials(uid === userId ? me?.display_name : partner?.display_name),
    setConfetti: (fn) => { confettiRef.current = fn; },
    confetti: () => confettiRef.current?.(),
  }), [me, partner, couple, categories, accounts, myAccounts, accountsReady, officeReady, moneyReady, budgetReady, regularsReady, cycleMine, cycleTheirs, loading, loadError, theme, userId]);

  return (
    <Ctx.Provider value={value}><SyncCtx.Provider value={sync}>
      {children}
      {/* one live region that is always there: a region that arrives already filled is often not read out */}
      <div role="status" aria-live="polite">{toasts.map((t) => <div key={t.id} className={"toast" + (t.bye ? " bye" : "")}>{t.msg}</div>)}</div>
    </SyncCtx.Provider></Ctx.Provider>
  );
}

/** Re-run `fetcher` on mount and whenever any of `tables` changes (Realtime).
 *  Returns [data, refresh, error, { live, at }]. A failed fetch keeps the last good data and surfaces `error`
 *  instead of silently rendering zeros.
 *  `cacheName` (one per call site) turns on "last time, then fresh" (lib/page-cache.js): with nothing on screen yet,
 *  the copy this device remembered for the same name + deps paints at once, and the live answer replaces it. `live` is
 *  false while a remembered copy is showing — anything that writes or reacts to news must wait for it. */
export function useLive(tables, fetcher, deps = [], cacheName = null) {
  const { subscribe, couple, me, syncReport } = useDuo();
  const key = cacheName && me?.id && couple?.id ? cacheKey(me.id, cacheName, [couple.id, ...deps]) : null;
  const [s, setS] = useState(() => { const hit = peek(key); return { data: hit ? hit.data : null, live: false, at: hit ? hit.at : null }; });
  const [error, setError] = useState(null);
  const [tick, setTick] = useState(0);
  const timer = useRef(null);
  const id = useId();
  // nothing on screen yet and this is remembered (at a cold start the device's copy may land a moment after us): paint it
  useEffect(() => {
    if (!key) return;
    let alive = true;
    const paint = () => { const hit = peek(key); if (alive && hit) setS((cur) => (cur.data == null ? { data: hit.data, live: false, at: hit.at } : cur)); };
    paint(); whenWarm().then(paint);
    return () => { alive = false; };
  }, [key]);
  useEffect(() => {
    let alive = true;
    const k = key;
    Promise.resolve().then(fetcher).then((d) => { if (alive) { setS({ data: d, live: true, at: Date.now() }); setError(null); remember(k, d); } })
      .catch((e) => { console.error(e); if (alive) setError(e?.message || String(e)); });
    return () => { alive = false; };
  }, [tick, couple?.id, ...deps]);
  useEffect(() => subscribe((ev) => {
    if (ev.table !== "*" && !tables.includes(ev.table)) return;
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setTick((t) => t + 1), 120);
  }), [subscribe, tables.join(",")]);
  // tell the chip: a remembered copy on screen ("catching up"), or numbers that couldn't be refreshed ("offline")
  const has = s.data != null, stale = has && !s.live, failed = has && !!error;
  useEffect(() => { if (cacheName) syncReport(id, stale || failed ? { stale, error: failed, at: s.at } : null); }, [stale, failed, s.at]);
  useEffect(() => () => syncReport(id, null), []);
  const refresh = useCallback(() => setTick((t) => t + 1), []);
  return [s.data, refresh, error, s];
}

/** The quiet "couldn't load" card every page shows instead of pretending the data is empty. */
export function LoadError({ error, onRetry, what = "this" }) {
  if (!error) return null;
  return (
    <div className="scrap-empty" role="alert">
      couldn't load {what} just now 🌧 <small style={{ display: "block", opacity: .7 }}>{error}</small>
      {onRetry && <button className="link-btn" onClick={onRetry}>try again →</button>}
    </div>
  );
}
