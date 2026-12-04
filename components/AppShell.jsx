"use client";
import { useEffect, useMemo, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { differenceInCalendarDays, format } from "date-fns";
import { useDuo } from "./DuoProvider";
import AddSheet from "./AddSheet";
import Confetti from "./Confetti";
import Photo from "./Photo";
import NuxTour from "./NuxTour";
import Sheet from "./Sheet";
import { GROUPS, pagesFor, tabSlots, movedToMore, listOf } from "@/lib/nav";
import { flush, queued } from "@/lib/offline-queue";
import { fromKey } from "@/lib/format";
import { signOutClean } from "@/lib/session";
import { readInvite, clearInviteCookie } from "@/lib/invite-cookie";

const TABS_KEY = "duo-tabs-v1"; // the tab bar this device last showed, so a change can be pointed out once

export function Avatar({ profile, cls, size }) {
  const letter = (profile?.display_name || "?").trim().charAt(0).toUpperCase() || "?";
  return (
    <div className={"avatar " + cls} style={size ? { width: size, height: size } : undefined} title={profile?.display_name || ""}>
      {profile?.avatar_url ? <Photo bucket="avatars" path={profile.avatar_url} alt="" /> : letter}
    </div>
  );
}

export default function AppShell({ children }) {
  const { me, partner, couple, accounts, budgetReady, loading, loadError, reload, theme, flipTheme, supabase, toast } = useDuo();
  const pathname = usePathname();
  const router = useRouter();
  const [addOpen, setAddOpen] = useState(false);
  const [pending, setPending] = useState(0);
  const [stuck, setStuck] = useState(false);
  const [moreOpen, setMoreOpen] = useState(false);
  const [addMode, setAddMode] = useState(null);  // a page asked for a particular tab of the ＋ sheet
  const [moved, setMoved] = useState(null); // names of pages that just left the tab bar for More
  // the phone bar has four slots; which pages fill them is a rule (lib/nav.js), not a list
  const pages = useMemo(() => pagesFor({ me, partner, accounts, budgetReady }), [me, partner, accounts, budgetReady]);
  const { bar, more } = useMemo(() => tabSlots(pages), [pages]);
  const barKey = bar.map((n) => n.id).join(",");
  const bare = pathname.startsWith("/onboarding") || pathname.startsWith("/waiting");

  // offline queue: replay when we're back
  useEffect(() => {
    const refresh = () => queued().then((q) => setPending(q.length));
    const go = async () => {
      const { sent, dropped } = await flush(supabase);
      if (sent) toast(`synced ${sent} ${sent === 1 ? "entry" : "entries"} 💛`);
      if (dropped) toast(`${dropped} ${dropped === 1 ? "entry" : "entries"} couldn't be saved and ${dropped === 1 ? "was" : "were"} let go 🥺`);
      refresh();
    };
    refresh(); if (navigator.onLine) go();
    addEventListener("online", go); addEventListener("duo-queue-change", refresh);
    return () => { removeEventListener("online", go); removeEventListener("duo-queue-change", refresh); };
  }, []);

  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);

  // an invite link opened by someone who is already in a Duo: say so once, then forget the code
  useEffect(() => {
    if (!me?.couple_id) return;
    if (readInvite()) { clearInviteCookie(); toast("you're already in a Duo — that invite was ignored 💛"); }
  }, [me?.couple_id]);

  useEffect(() => { setMoreOpen(false); }, [pathname]);
  useEffect(() => {
    const h = (e) => { setAddMode(e.detail || null); setAddOpen(true); };
    addEventListener("duo-open-add", h); return () => removeEventListener("duo-open-add", h);
  }, []);
  // pages that had a tab the last time this device looked and are under More now: say so once
  useEffect(() => {
    // only once everything has loaded: a bar drawn before the couple's pages are known isn't the real one
    if (loading || !me?.couple_id) return;
    let before = null, knewOldBar = false;
    try { before = localStorage.getItem(TABS_KEY); knewOldBar = !!JSON.parse(localStorage.getItem("duo-nux-v2") || "null")?.welcomed; } catch {}
    if (before === barKey) return;
    // no record yet: someone who already used Duo knew the old bar (every page in a row); a newcomer has nothing to be told
    const gone = before != null ? movedToMore(before.split(","), pages) : knewOldBar ? more : [];
    if (gone.length) setMoved(gone.map((n) => n.label));
    else { try { localStorage.setItem(TABS_KEY, barKey); } catch {} }
  }, [barKey, me?.couple_id, loading]);
  const gotIt = () => { setMoved(null); try { localStorage.setItem(TABS_KEY, barKey); } catch {} };

  // "opening Duo…" must not be forever: after 8 s show what's wrong and a way out
  useEffect(() => {
    if (!loading && me) { setStuck(false); return; }
    const t = setTimeout(() => setStuck(true), 8000);
    return () => clearTimeout(t);
  }, [loading, me]);

  if (bare) return <>{children}<Confetti /></>;
  if (loading || !me) {
    return (
      <div className="center-page"><div className="paper skeleton"><div className="we">💛</div>
        <p>opening Duo…</p>
        {stuck && (
          <div className="kind-msg" role="alert">
            {loadError ? `couldn't reach Duo — ${loadError}` : "your profile hasn't shown up yet — this can happen right after sign-up."}
            <div style={{ marginTop: 8 }}>
              <button className="link-btn" onClick={() => { setStuck(false); reload(); }}>try again</button> ·{" "}
              <button className="link-btn" onClick={async () => { await signOutClean(supabase); router.replace("/login"); router.refresh(); }}>sign out</button>
            </div>
          </div>
        )}
      </div></div>
    );
  }

  const since = couple?.together_since || couple?.anniversary;
  const days = since ? differenceInCalendarDays(new Date(), fromKey(since)) : null;
  const active = (href) => pathname === href || pathname.startsWith(href + "/");
  const inMore = more.some((n) => active(n.href));

  return (
    <div className="app">
      <aside className="side">
        <div className="wordrow">
          <Link href="/today" className="wordmark" aria-label="Duo — go to Today">duo <span aria-hidden="true">💛</span></Link>
          <button className="theme-mini" onClick={flipTheme} aria-label="switch between light and dark">{theme === "dark" ? "☀️" : "🌙"}</button>
        </div>
        <button className="add-side" id="addSide" onClick={() => setAddOpen(true)}>＋ Add an entry</button>
        {pages.map((n, i) => [
          n.group && n.group !== pages[i - 1]?.group && <div className="nav-group" key={"g-" + n.group}>{GROUPS[n.group]}</div>,
          <Link key={n.href} href={n.href} className={"navitem" + (active(n.href) ? " active" : "")} data-pane={n.href.slice(1)}>
            <span className="ico">{n.ico}</span>{n.label}
          </Link>,
        ])}
        <div className="side-foot">
          <div className="foot-row">
            <div className="avatars"><Avatar profile={me} cls="you" />{partner && <Avatar profile={partner} cls="him" />}</div>
            <div className="names">{me.display_name}{partner ? ` & ${partner.display_name}` : ""}</div>
          </div>
          {days != null && <div className="together"><b>{days.toLocaleString("en-PK")}</b> days together 💛</div>}
          <div className="anniv">{since ? `since ${format(fromKey(since), "MMM d, yyyy")}` : <Link href="/us#settings">set your together-since date →</Link>}</div>
        </div>
      </aside>

      <div className="content">
        <header className="mobilebar">
          <Link href="/today" className="wordmark" aria-label="Duo — go to Today">duo <span aria-hidden="true">💛</span></Link>
          <div className="bar-right">
            <button className="theme-mini" onClick={flipTheme} aria-label="switch between light and dark">{theme === "dark" ? "☀️" : "🌙"}</button>
            <div className="avatars"><Avatar profile={me} cls="you" />{partner && <Avatar profile={partner} cls="him" />}</div>
          </div>
        </header>
        <main id="main">
          <section className="pane active">{children}</section>
        </main>
      </div>

      {/* one coloured button per screen: bringing in a sheet has its own */}
      {!pathname.startsWith("/office/import") && !pathname.startsWith("/accounts/statement") && <button className="fab" id="fab" aria-label="Add an entry" onClick={() => setAddOpen(true)}>＋</button>}
      {moved && (
        <button className="moved-note" onClick={gotIt}>
          {listOf(moved)} now live under <b>More</b> 💛<small>got it</small>
        </button>
      )}
      <nav className="tabbar" aria-label="pages">
        {bar.map((n) => (
          <Link key={n.href} href={n.href} className={"tab" + (active(n.href) && !moreOpen ? " active" : "")} data-pane={n.href.slice(1)}>
            <span className="ico">{n.ico}</span><span className="tl">{n.tab}</span>
          </Link>
        ))}
        {/* More stays lit while you are on one of its pages */}
        <button className={"tab" + (inMore || moreOpen ? " active" : "")} id="moreTab" aria-haspopup="dialog" aria-expanded={moreOpen}
          onClick={() => { setMoreOpen(true); if (moved) gotIt(); }}>
          <span className="ico more-dots" aria-hidden="true">•••</span><span className="tl">More</span>
        </button>
      </nav>
      <Sheet open={moreOpen} onClose={() => setMoreOpen(false)} className="more-sheet">
        <h3 className="c-title">everything else</h3>
        <div className="tiles wide">
          {more.map((n) => (
            <Link key={n.href} href={n.href} className={"tile" + (active(n.href) ? " on" : "")} aria-current={active(n.href) ? "page" : undefined} onClick={() => setMoreOpen(false)}>
              <span className="e" aria-hidden="true">{n.ico}</span><span className="n">{n.label}</span>
            </Link>
          ))}
        </div>
      </Sheet>

      <AddSheet open={addOpen} mode0={addMode || (pathname.startsWith("/office") ? "office" : "general")}
        onClose={() => { setAddOpen(false); setAddMode(null); }}
        onSaved={(kind) => { setAddOpen(false); setAddMode(null); const to = kind === "office" ? "/office" : "/feed"; if (pathname !== to) router.push(to); }} />
      {pending > 0 && <div className="sync-pill">syncing {pending} {pending === 1 ? "entry" : "entries"}…</div>}
      <Confetti />
      <NuxTour onAdd={() => setAddOpen(true)} />
    </div>
  );
}
