"use client";
import { useEffect, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import { useDuo } from "./DuoProvider";

/* NUX — the first-time tour 💛: three paper cards, one guided first action (the ＋),
   then per-tab sticky-note coach marks. Max 2 nudges on day one; skippable everywhere. */
const KEY = "duo-nux-v2";
const CARDS = (p) => [
  { e: "💛", t: "Duo", b: "A little world for two — spending, plans, notes, and small celebrations, all on one cozy corkboard." },
  { e: "👀", t: "Everything here is shared", b: `What you log, ${p} sees. What ${p} logs, you see. That's not a setting — it's the whole point.` },
  { e: "🕊", t: "The no-fight rule", b: "Duo shows facts about us, never accusations about you. No red. No alarms. Ever." },
];
const TAB_COACH = (p) => ({
  feed: `Everything you two log lands here — yours and ${p}'s, woven together. Tap the 💛 on their entries; it's like texting back.`,
  goals: "Jars you fill together — 100% is confetti, non-negotiable. Dreams that aren't money live in the bucket list 🌈",
  scrapbook: "Every moment you keep becomes a keepsake in this book. Swipe or tap the folded corner to turn the page 📖",
  notes: "Leave a note, start a list, tick things off together. The forget-me-nots 🌸 remember what you should never have to ask twice.",
  cycle: "A rhythm, shared with care. Duo tells the phase and how to show up — no math, no judging, ever 🌸",
  cal: "Spending days, plans, the cycle — money-life and life-life on the same page. Tap any day for its story.",
  budget: "Every jar is a job for this month's money. Tap one to plan it — either of you can, and the plan carries into next month by itself 🫙",
  spending: "Where the money went, week by week — always about the two of you as a team, never a leaderboard. Tap an underlined word to change the view. No red in here, ever.",
  office: "Office money lives here, item by item — kept apart from your household spending. Tap a line on the slip to open it 🏢",
  accounts: "The cards in this wallet. Each one shows about what's in it: the bank's number plus what's logged. Tap a card behind to bring it forward 💼",
  statement: "Duo already found what you logged. Tap anything that wasn't what it says, then one button adds the rest 🧾",
  us: "Your story so far, last month's recap, and your settings 💛",
});
// at most two nudges a day (the ＋ hint on day one counts): a tip that doesn't fit waits for another day
const NUDGES_A_DAY = 2;
const todayStr = () => new Date().toISOString().slice(0, 10);
const nudgesLeft = (n) => NUDGES_A_DAY - (n?.nudged?.day === todayStr() ? n.nudged.n : 0);
const nudgedOnce = (n) => ({ day: todayStr(), n: (n?.nudged?.day === todayStr() ? n.nudged.n : 0) + 1 });
// kept per person (`duo-nux-v2:<user id>`) and NOT cleared at sign-out, so the tour doesn't come back after signing out
// and in again (Zain's decision 16, 6 Dec); another account on the same phone has its own. The old shared key (cleared
// at sign-out, so it can only be the signed-in person's) is taken over when it's there.
const keyOf = (uid) => `${KEY}:${uid}`;
const load = (uid) => {
  try {
    // the old key first: sign-out clears it, so if it's there it was written in this session (an older copy of the
    // app still open in a tab) — it's the newer word
    const old = localStorage.getItem(KEY);
    // (written to this person's key at once: an effect may run twice, and the second read must find it)
    if (old) { localStorage.setItem(keyOf(uid), old); localStorage.removeItem(KEY); return JSON.parse(old); }
    const mine = localStorage.getItem(keyOf(uid));
    if (mine) return JSON.parse(mine);
  } catch {}
  return { seenTabs: {} };
};
const save = (uid, n) => { try { localStorage.setItem(keyOf(uid), JSON.stringify(n)); } catch {} };

export default function NuxTour({ onAdd }) {
  const { partner, subscribe, me } = useDuo();
  const pathname = usePathname();
  const [nux, setNux] = useState(null);
  const [step, setStep] = useState(0);
  const [coach, setCoach] = useState(null); // {text, sel}
  const p = partner?.display_name || "your person";

  const uid = me?.id;
  useEffect(() => { setNux(uid ? load(uid) : null); }, [uid]);
  useEffect(() => { if (!nux || !uid) return; save(uid, nux); }, [nux]);
  const set = (patch) => setNux((n) => ({ ...n, ...patch }));

  // first entry → confetti toast
  useEffect(() => subscribe((ev) => {
    if (ev.table === "entries" && ev.type === "INSERT" && ev.new?.user_id === me?.id) {
      setNux((n) => (n && !n.firstEntry ? { ...n, firstEntry: true } : n));
      document.querySelectorAll(".nux-pulse").forEach((el) => el.classList.remove("nux-pulse"));
    }
  }), [subscribe, me?.id]);

  // per-tab coach marks, once each — marked seen when dismissed, not when scheduled
  useEffect(() => {
    if (!nux?.welcomed) return;
    const pane = pathname.startsWith("/accounts/statement") ? "statement" : pathname.startsWith("/office/import") ? null : pathname.slice(1).split("/")[0];
    const texts = TAB_COACH(p);
    if (texts[pane] && !nux.seenTabs?.[pane] && nudgesLeft(nux) > 0 && !coach) {
      const t = setTimeout(() => { setNux((n) => ({ ...n, nudged: nudgedOnce(n) })); setCoach({ text: texts[pane], pane }); }, 380);
      return () => clearTimeout(t);
    }
  }, [pathname, nux?.welcomed, nux?.seenTabs]);

  // replay hook for Us
  useEffect(() => {
    const h = () => { setNux({ seenTabs: {} }); setStep(0); setCoach(null); window.scrollTo({ top: 0 }); };
    addEventListener("duo-nux-replay", h); return () => removeEventListener("duo-nux-replay", h);
  }, []);
  useEffect(() => {
    if (!nux || !nux.welcomed || nux.firstEntry) return;
    const fab = document.getElementById("fab"), side = document.getElementById("addSide");
    [fab, side].forEach((b) => b && b.classList.add("nux-pulse"));
    return () => [fab, side].forEach((b) => b && b.classList.remove("nux-pulse"));
  }, [nux?.welcomed, nux?.firstEntry]);

  if (!nux) return null;
  if (!nux.welcomed) {
    const cards = CARDS(p), c = cards[step];
    const finish = () => { setNux((n) => ({ ...n, welcomed: true, nudged: nudgedOnce(n) })); setTimeout(() => setCoach({ text: "Log anything — money or a moment. Under 10 seconds, promise ⏱", add: true }), 600); };
    return (
      <div className="nux-welcome">
        <div className="nux-wcard" key={step}>
          <div className="we">{c.e}</div><h3>{c.t}</h3><p>{c.b}</p>
          <div className="nux-dots">{cards.map((_, i) => <i key={i} className={i === step ? "on" : ""} />)}</div>
          <button className="nux-next" onClick={() => (step < cards.length - 1 ? setStep(step + 1) : finish())}>{step < cards.length - 1 ? "next →" : "let's go 💛"}</button>
          <button className="nux-skip" style={{ visibility: step < cards.length - 1 ? "visible" : "hidden" }} onClick={finish}>I'll figure it out →</button>
        </div>
      </div>
    );
  }
  if (coach) {
    return (
      <div className="nux-layer full show" onClick={() => {
        const add = coach.add, pane = coach.pane;
        if (pane) set({ seenTabs: { ...(nux.seenTabs || {}), [pane]: 1 } });
        setCoach(null); if (add) onAdd?.();
      }}>
        <div className="nux-note" style={{ top: "50%", left: "50%", transform: "translate(-50%,-50%) rotate(-2deg)" }}>
          {coach.text}<span className="nx-tip">tap anywhere to keep going</span>
        </div>
      </div>
    );
  }
  return null;
}
