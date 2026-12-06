"use client";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { format } from "date-fns";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import FeedPost, { StatementPost, Face } from "@/components/FeedPost";
import StoryViewer from "@/components/StoryViewer";
import EntryEditSheet from "@/components/EntryEditSheet";
import Photo from "@/components/Photo";
import { fetchFeed } from "@/lib/queries/feed";
import { copy } from "@/lib/copy";
import { fromKey, todayKey } from "@/lib/format";
import { hourIn, skyOf, GREETINGS } from "@/lib/sky";
import { toPosts, byDay, storiesOf, storyQueue, todayCounts, keepSeen } from "@/lib/feed";

const PAGE = 100;
const SEEN_KEY = "duo-feed-seen-v1"; // the story moments this phone has watched — only for the rings, never synced
const ICON = { morning: "🌤", day: "☀️", evening: "🌇", night: "🌙" };
// the last feed this tab showed: coming back to Our feed paints it at once (no placeholder, no fade-in), and the live
// copy replaces it a moment later. Only ever this couple's, only in memory.
let LAST = null;

/** Our feed — A1 · classic golden hour, with a little sky (duo-feed-golden-sky.html).
 *  A faint sky behind the top that follows the time of day (the same four parts as Today), story circles for today's
 *  moments, then the posts by day. The sky is painted on the page behind everything (CSS: body:has(.fd)). */
export default function FeedPage() {
  const { supabase, couple, me, partner, tz } = useDuo();
  const [limit, setLimit] = useState(PAGE);
  const [live, refresh, error] = useLive(["entries", "hearts"], () => (couple ? fetchFeed(supabase, couple.id, { limit }) : { entries: [], heartsBy: {}, hasMore: false }), [limit]);
  const data = live || (couple && LAST?.coupleId === couple.id ? LAST.data : null);
  useEffect(() => { if (live && couple) LAST = { coupleId: couple.id, data: live }; }, [live, couple?.id]);
  // the very first load: the placeholder only shows if it takes a moment — a quick load just appears
  const [slow, setSlow] = useState(false);
  useEffect(() => { const t = setTimeout(() => setSlow(true), 250); return () => clearTimeout(t); }, []);
  const [editing, setEditing] = useState(null);

  // which part of the day it is, in the couple's timezone; "?sky=night" overrides it (as on Today)
  const [tod, setTod] = useState(null);
  useEffect(() => {
    const forced = new URLSearchParams(window.location.search).get("sky");
    const set = () => setTod(GREETINGS[forced] ? forced : skyOf(hourIn(tz)));
    set(); const t = setInterval(set, 5 * 60 * 1000); return () => clearInterval(t);
  }, [tz]);

  // the first time the posts arrive they rise in, one after another; after that nothing replays. The class is on from
  // the very render the posts first appear in (not set in an effect a frame later, which made them show, vanish, rise)
  const [entered, setEntered] = useState(() => !!data); // coming back to a feed we already have: no fade-in
  const enter = !!data && !entered;
  useEffect(() => {
    if (!data || entered) return;
    const t = setTimeout(() => setEntered(true), 1400); return () => clearTimeout(t);
  }, [!!data, entered]);

  // a new post: yours (you just added it) scrolls into view; theirs does too when you're near the top —
  // further down you get a small "↑ Hamna just posted" instead of the page moving under you
  const seenIds = useRef(new Set()); const [fresh, setFresh] = useState(null); const [pill, setPill] = useState(null);
  const grew = useRef(false);
  useEffect(() => {
    if (!live) return; // only the live copy counts — the remembered one is just for painting
    const data = live;
    const ids = data.entries.map((e) => e.id);
    // a "load more" adds many unseen ids at once — that's paging, not a fresh post; don't scroll
    if (seenIds.current.size && !grew.current) {
      const n = data.entries.find((e) => !seenIds.current.has(e.id));
      if (n) {
        setFresh(n.id);
        if (n.user_id !== me.id && window.scrollY > 400) setPill(n);
        else setTimeout(() => document.getElementById("e-" + n.id)?.scrollIntoView({ block: "center", behavior: "smooth" }), 50);
      }
    }
    grew.current = false;
    ids.forEach((id) => seenIds.current.add(id));
  }, [live]);
  useEffect(() => {
    if (!pill) return;
    const onScroll = () => { if (window.scrollY < 200) setPill(null); };
    addEventListener("scroll", onScroll, { passive: true }); return () => removeEventListener("scroll", onScroll);
  }, [pill]);

  // stories: today's moments, per person; which ones this phone has watched
  const [seen, setSeen] = useState(() => new Set());
  useEffect(() => { try { setSeen(new Set(JSON.parse(localStorage.getItem(SEEN_KEY) || "[]"))); } catch {} }, []);
  const markSeen = useCallback((id) => setSeen((s) => {
    if (s.has(id)) return s;
    const n = new Set(s); n.add(id);
    try { localStorage.setItem(SEEN_KEY, JSON.stringify(keepSeen([...n]))); } catch {}
    return n;
  }), []);
  const [viewer, setViewer] = useState(null);

  const today = todayKey(tz);
  const posts = useMemo(() => (data ? toPosts(data.entries) : []), [data]);
  const days = useMemo(() => byDay(posts, tz), [posts, tz, today]);
  const stories = useMemo(() => (data ? storiesOf(data.entries, tz) : {}), [data, tz, today]);
  const counts = useMemo(() => (data ? todayCounts(data.entries, tz) : null), [data, tz, today]);
  const people = [me, partner].filter(Boolean);
  const openStory = (uid) => {
    const other = people.find((p) => p.id !== uid)?.id;
    const q = storyQueue(stories, uid, other, seen);
    if (q.list.length) setViewer(q);
  };

  return (
    <div className={"fd" + (enter ? " fd-enter" : "")} data-sky={tod || "day"}>
      <h2 className="pane-title fd-title">our feed</h2>
      <LoadError error={error} onRetry={refresh} what="the feed" />
      {!data ? (slow ? <Skeleton /> : null) : (
        <>
          <div className="fd-top">
            {people.map((p) => {
              const list = stories[p.id] || [], unseen = list.filter((m) => !seen.has(m.id)).length, last = list[list.length - 1];
              return (
                <button key={p.id} className={"fd-story" + (unseen ? "" : " seen")} disabled={!list.length} onClick={() => openStory(p.id)}
                  aria-label={list.length ? `${p.id === me.id ? "your" : p.display_name + "'s"} moments today` : `${p.id === me.id ? "you have" : p.display_name + " has"} no moments today`}>
                  <Face uid={p.id} size={64} ring={!list.length ? "none" : unseen ? "story" : "seen"}>
                    {last && (last.photo_path ? <Photo bucket="moments" path={last.photo_path} alt="" /> : <span className="fd-story-e">{last.moment_emoji || "✨"}</span>)}
                  </Face>
                  {unseen > 1 && <span className="fd-cn">{unseen}</span>}
                  <span className="lbl">{p.id === me.id ? "you" : p.display_name}</span>
                </button>
              );
            })}
            <div className="fd-today">
              <span className="d">{format(fromKey(today), "EEEE")}</span>
              {counts.posts ? <>
                <span className="t">{counts.posts} {counts.posts === 1 ? "post" : "posts"} today</span>
                <span className="s">{[counts.moments && `${counts.moments} ${counts.moments === 1 ? "moment" : "moments"}`, counts.spends && `${counts.spends} ${counts.spends === 1 ? "spend" : "spends"}`].filter(Boolean).join(", ")} {ICON[tod || "day"]}</span>
              </> : <>
                <span className="t">a quiet day so far</span>
                <span className="s">the ＋ is how it starts {ICON[tod || "day"]}</span>
              </>}
            </div>
          </div>

          {!data.entries.length ? <div className="scrap-empty">{copy.feedEmpty}</div> : days.map((d) => (
            <section key={d.key} className="fd-day">
              <h3 className="fd-dh"><b>{d.label}</b><small>{d.date}</small></h3>
              {d.posts.map((p) => p.group ? <StatementPost key={p.id} group={p} />
                : <FeedPost key={p.e.id} entry={p.e} hearts={data.heartsBy[p.e.id] || []} fresh={p.e.id === fresh} onEdit={setEditing} />)}
            </section>
          ))}

          {!!data.entries.length && (
            <div className="fd-caught">
              <div className="sun" aria-hidden="true">{tod === "night" ? "🌙" : "☀️"}</div>
              {data.hasMore ? <>
                <b>You're all caught up</b><small>that's the latest {data.entries.length}</small>
                <button className="fd-older" onClick={() => { grew.current = true; setLimit((l) => l + PAGE); }}>see older posts ↓</button>
              </> : <>
                <b>That's everything 💛</b><small>since {format(new Date(data.entries[data.entries.length - 1].happened_at), "d MMMM yyyy")}</small>
              </>}
            </div>
          )}
        </>
      )}
      {pill && <button className="fd-pill" onClick={() => { const id = pill.id; setPill(null); document.getElementById("e-" + id)?.scrollIntoView({ block: "center", behavior: "smooth" }); }}>
        ↑ {pill.user_id === partner?.id ? partner.display_name : "a new post"} just posted
      </button>}
      {viewer && <StoryViewer list={viewer.list} start={viewer.start} heartsBy={data?.heartsBy || {}} onSeen={markSeen} onClose={() => setViewer(null)} />}
      <EntryEditSheet entry={editing} onClose={() => setEditing(null)} />
    </div>
  );
}

/** While the posts load: the same shapes, shimmering, so nothing jumps when they arrive. */
function Skeleton() {
  const post = (k) => (
    <div className="fd-sk-post" key={k}>
      <div className="fd-sk-h"><span className="sk round" /><span className="lines"><span className="sk" style={{ width: "46%" }} /><span className="sk" style={{ width: "30%" }} /></span></div>
      <div className="sk fd-sk-media" />
      <div className="lines" style={{ padding: "12px 0" }}><span className="sk" style={{ width: "70%" }} /><span className="sk" style={{ width: "40%" }} /></div>
    </div>
  );
  return (
    <div aria-busy="true" aria-label="loading the feed">
      <div className="fd-top"><span className="sk round" style={{ width: 70, height: 70 }} /><span className="sk round" style={{ width: 70, height: 70 }} /><span className="sk fd-today" /></div>
      {[0, 1].map(post)}
    </div>
  );
}
