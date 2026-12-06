"use client";
import { useEffect, useRef, useState } from "react";
import { useDuo } from "./DuoProvider";
import Photo from "./Photo";
import { heartPop } from "./Confetti";
import { fmt } from "@/lib/format";
import { lovedOrder, clip, shortTime, longTime, statementPages } from "@/lib/feed";
import { statementAdded } from "@/lib/latest";

/* Our feed, A1 · classic golden hour (Zain's pick from duo-feed-golden-sky.html): an Instagram post, done warmly.
   The class names .igpost / .heart / .ig-tag / .ig-menu stay on as hooks for the UI scripts. */

const HP = "M12 21s-8-5.2-10-10.1C.6 7.3 2.7 3 6.7 3 9.1 3 10.9 4.4 12 6.2 13.1 4.4 14.9 3 17.3 3c4 0 6.1 4.3 4.7 7.9C20 15.8 12 21 12 21z";
export function HeartIcon({ on, className = "" }) {
  return <svg className={"hi " + className} viewBox="0 0 24 22" aria-hidden="true"><path d={HP} fill={on ? "var(--fd-heart)" : "none"} stroke={on ? "var(--fd-heart-edge)" : "currentColor"} strokeWidth="1.8" strokeLinejoin="round" /></svg>;
}

/** A 💛 on one entry: optimistic, rolls back if the save fails. `ids` is who loves it right now (with my tap counted). */
export function useHeart(x, hearts = []) {
  const { supabase, me, couple } = useDuo();
  const serverLoved = hearts.some((h) => h.user_id === me.id);
  const [optimistic, setOptimistic] = useState(null); // null → follow the server
  useEffect(() => { setOptimistic(null); }, [serverLoved, hearts.length]);
  const loved = optimistic ?? serverLoved;
  const busy = useRef(false);
  async function set(next, el) {
    if (busy.current || next === loved) return;
    busy.current = true;
    setOptimistic(next);
    if (next && el) heartPop(el);
    const { error } = next
      ? await supabase.from("hearts").upsert({ entry_id: x.id, couple_id: couple.id, user_id: me.id }, { onConflict: "entry_id,user_id", ignoreDuplicates: true })
      : await supabase.from("hearts").delete().eq("entry_id", x.id).eq("user_id", me.id);
    if (error) setOptimistic(null);
    busy.current = false;
  }
  const others = hearts.map((h) => h.user_id).filter((u) => u !== me.id);
  const ids = lovedOrder(loved ? [...others, me.id] : others, me.id);
  return { loved, ids, n: ids.length, toggle: (el) => set(!loved, el), love: () => set(true) };
}

/** A face in a ring of that person's colour — a photo when they have one, else their first letter. */
export function Face({ uid, size = 32, ring = "plain", children }) {
  const { me, partner, who } = useDuo();
  const p = uid === me.id ? me : partner, cls = who(uid);
  return (
    <span className={"fd-ring " + ring + " " + cls} style={{ "--sz": size + "px" }}>
      <i>{children || (p?.avatar_url ? <Photo bucket="avatars" path={p.avatar_url} alt="" /> : (p?.display_name || "?").charAt(0).toUpperCase())}</i>
    </span>
  );
}

function LovedBy({ ids, empty }) {
  const { me, nameOf, who, letterOf } = useDuo();
  if (!ids.length) return <div className="fp-lb mut">{empty}</div>;
  return (
    <div className="fp-lb">
      <span className="fp-minis">{ids.map((u) => <span key={u} className={"fp-mini " + who(u)}>{letterOf(u)}</span>)}</span>
      <span>Loved by {ids.map((u, i) => <span key={u}>{i ? " and " : ""}<b>{u === me.id ? "you" : nameOf(u)}</b></span>)}</span>
    </div>
  );
}

/** The big heart (and a little burst) that a double-tap leaves on the picture. */
function BigHeart({ k }) {
  if (!k) return null;
  return (
    <span key={k} aria-hidden="true">
      <span className="fp-big"><HeartIcon on /></span>
      <span className="fp-burst">{[-70, -40, -12, 15, 42, 72].map((a, i) => <i key={a} style={{ "--a": a + "deg" }} className={"b" + (i % 3)}><HeartIcon on /></i>)}</span>
    </span>
  );
}

/** One post — a moment or an expense — with the 💛. */
export default function FeedPost({ entry: x, hearts = [], fresh, onEdit }) {
  const { me, categories, nameOf, accountOf } = useDuo();
  const mine = x.user_id === me.id;
  const isMoment = x.kind === "moment";
  const cat = categories.find((c) => c.id === x.category_id) || { emoji: "🌀", color: "#B9A88F", name: "Other" };
  const acct = accountOf(x.account_id);
  const h = useHeart(x, hearts);
  const [big, setBig] = useState(0);
  const [more, setMore] = useState(false);
  const lastTap = useRef(0);
  useEffect(() => { if (!big) return; const t = setTimeout(() => setBig(0), 1000); return () => clearTimeout(t); }, [big]);
  // double-tap the picture to love it (it only ever turns the heart on, like Instagram)
  function tap() {
    const now = Date.now();
    if (now - lastTap.current < 320) { lastTap.current = 0; setBig(now); h.love(); }
    else lastTap.current = now;
  }
  const sub = isMoment ? `${x.moment_emoji || "✨"} ${x.moment_tag || "a moment"}` : `${cat.emoji} ${cat.name}${acct ? " · " + acct.name : ""}`;
  const name = mine ? "you" : nameOf(x.user_id);
  const cap = isMoment ? clip(x.note) : { short: "", cut: false };

  let media;
  if (x.photo_path) {
    media = (
      <div className="fp-media sq warm" onClick={tap}>
        <Photo bucket="moments" path={x.photo_path} alt={x.note || (isMoment ? "a moment" : cat.name)} />
        {!isMoment && <span className="fp-pricechip ig-tag">{fmt(x.amount)} · {cat.name}{acct ? ` · ${acct.name}` : ""}</span>}
        <BigHeart k={big} />
      </div>
    );
  } else if (isMoment) {
    media = (
      <div className="fp-media r43 warm fp-mo" onClick={tap}>
        <span className="e">{x.moment_emoji || "✨"}</span><span className="tg ig-tag">{x.moment_tag || "a moment"}</span>
        <BigHeart k={big} />
      </div>
    );
  } else {
    media = (
      <div className="fp-media r43 warm fp-xp" style={{ "--cc": cat.color }} onClick={tap}>
        <span className="chip ig-tag">{cat.name}{acct ? ` · ${acct.name}` : ""}</span>
        <span className="c">{cat.emoji}</span>
        <span className="a">{fmt(x.amount)}</span>
        {x.note && <span className="n">{x.note}</span>}
        <BigHeart k={big} />
      </div>
    );
  }

  return (
    <article className={"igpost fp" + (fresh ? " new" : "")} id={"e-" + x.id}>
      <header className="fp-head">
        <Face uid={x.user_id} />
        <div className="fp-who"><div className="l1"><b>{name}</b> <span className="t">· {shortTime(x.happened_at)}</span></div><small>{sub}</small></div>
        {/* a row a bank statement added has no edit, as on the Wallet (decision 26) — they show as one statement post anyway */}
        {mine && onEdit && !statementAdded(x) && <span className="ig-menu"><button className="fp-more" onClick={() => onEdit(x)} aria-label="Edit this post">⋯</button></span>}
      </header>
      {media}
      <div className="fp-act">
        <button className={"heart fp-heart" + (h.loved ? " loved" : "")} aria-pressed={h.loved} aria-label={h.loved ? "Take your 💛 back" : "Love this"} onClick={(ev) => h.toggle(ev.currentTarget)}>
          <HeartIcon on={h.loved} className={h.loved ? "pop" : ""} />
        </button>
        {h.n > 0 && <span className="fp-cnt">{h.n}</span>}
      </div>
      <LovedBy ids={h.ids} empty="double-tap to love it" />
      {isMoment && x.note && (
        <p className="fp-cap"><b>{name}</b>{more || !cap.cut ? x.note : cap.short}{cap.cut && !more && <>… <button className="fp-mbtn" onClick={() => setMore(true)}>more</button></>}</p>
      )}
      <div className="fp-when">{longTime(x.happened_at)}</div>
    </article>
  );
}

/** "🧾 23 expenses from Zain's HBL statement" — one post you swipe through: a receipt on the front, then the rows. */
export function StatementPost({ group }) {
  const { me, nameOf, accountOf, categories } = useDuo();
  const first = group.entries[0], acct = accountOf(first.account_id), mine = first.user_id === me.id;
  const total = group.entries.reduce((s, e) => s + Number(e.amount || 0), 0);
  const cat = (id) => categories.find((c) => c.id === id) || { emoji: "🧾", color: "#B9A88F", name: "expense" };
  const pages = statementPages(group.entries);
  const slides = pages.length + 1;
  const [i, setI] = useState(0);
  const car = useRef();
  // the category bar on the receipt: one stripe per category, as wide as its share
  const shares = {};
  group.entries.forEach((e) => { shares[e.category_id] = (shares[e.category_id] || 0) + Number(e.amount || 0); });
  const go = (k) => { const c = car.current; if (c) c.scrollTo({ left: Math.max(0, Math.min(slides - 1, k)) * c.clientWidth, behavior: "smooth" }); };
  const label = `${acct?.name || "bank"} statement`;
  return (
    <article className="igpost fp st-post">
      <header className="fp-head">
        <Face uid={first.user_id} />
        <div className="fp-who"><div className="l1"><b>{mine ? "you" : nameOf(first.user_id)}</b> <span className="t">· {shortTime(first.happened_at)}</span></div><small>🧾 added {group.entries.length} from {mine ? "your" : "the"} {label}</small></div>
      </header>
      <div className="fp-media r43 fp-car-wrap">
        <div className="fp-car" ref={car} onScroll={(ev) => { const c = ev.currentTarget; setI(Math.round(c.scrollLeft / c.clientWidth)); }}>
          <div className="fp-slide fp-cover warm">
            <div className="fp-slip">
              <div className="k">{mine ? "your" : nameOf(first.user_id) + "'s"} {label}</div>
              <div className="a">{fmt(total)}</div>
              <small>{group.entries.length} {group.entries.length === 1 ? "expense" : "expenses"}</small>
              <div className="bar">{Object.entries(shares).map(([id, v]) => <i key={id} style={{ flex: v, background: cat(id === "null" ? null : id).color }} />)}</div>
              <div className="sw">swipe to see them →</div>
            </div>
          </div>
          {pages.map((pg, k) => pg.length === 1 ? (
            <div key={k} className="fp-slide fp-one" style={{ "--cc": cat(pg[0].category_id).color }}>
              <span className="c">{cat(pg[0].category_id).emoji}</span>
              <span className="n">{pg[0].note || cat(pg[0].category_id).name}</span>
              <span className="a">{fmt(pg[0].amount)}</span>
            </div>
          ) : (
            <div key={k} className="fp-slide fp-page">
              {pg.map((e) => <div key={e.id} className="st-post-r"><span><i>{cat(e.category_id).emoji}</i>{e.note || cat(e.category_id).name}</span><b>{fmt(e.amount)}</b></div>)}
            </div>
          ))}
        </div>
        <span className="fp-n">{i + 1}/{slides}</span>
        {i > 0 && <button className="fp-arrow l" onClick={() => go(i - 1)} aria-label="Back">‹</button>}
        {i < slides - 1 && <button className="fp-arrow r" onClick={() => go(i + 1)} aria-label="Next">›</button>}
      </div>
      {slides <= 12 && <div className="fp-dots" aria-hidden="true">{Array.from({ length: slides }, (_, k) => <i key={k} className={k === i ? "on" : ""} />)}</div>}
      <div className="fp-when">{longTime(first.happened_at)}</div>
    </article>
  );
}
