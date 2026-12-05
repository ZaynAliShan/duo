"use client";
import { useEffect, useRef, useState } from "react";
import { useDuo } from "./DuoProvider";
import Photo from "./Photo";
import { Face, HeartIcon, useHeart } from "./FeedPost";
import { shortTime } from "@/lib/feed";

const STEP = 5000; // how long one moment stays up

/** Today's moments full screen, one after another — tap the right side for the next, the left to go back. */
export default function StoryViewer({ list, start = 0, heartsBy, onSeen, onClose }) {
  const [i, setI] = useState(start);
  const x = list[i];
  const ref = useRef();
  const next = () => (i + 1 < list.length ? setI(i + 1) : onClose());
  const back = () => setI(Math.max(0, i - 1));
  useEffect(() => { if (!x) return; onSeen(x.id); const t = setTimeout(next, STEP); return () => clearTimeout(t); }, [i, x?.id]);
  useEffect(() => {
    const onKey = (e) => { if (e.key === "Escape") onClose(); if (e.key === "ArrowRight") next(); if (e.key === "ArrowLeft") back(); };
    addEventListener("keydown", onKey); return () => removeEventListener("keydown", onKey);
  });
  // while it's open the page underneath doesn't scroll, and focus comes back where it was afterwards
  useEffect(() => {
    const prev = document.activeElement, was = document.body.style.overflow;
    document.body.style.overflow = "hidden"; ref.current?.focus();
    return () => { document.body.style.overflow = was; prev?.focus?.(); };
  }, []);
  if (!x) return null;
  return (
    <div className="sv-back" onClick={onClose}>
      <div className="sv" ref={ref} tabIndex={-1} role="dialog" aria-modal="true" aria-label="Today's moments" onClick={(e) => e.stopPropagation()}>
        <div className="sv-bars">{list.map((m, k) => <i key={m.id + ":" + (k === i ? i : "")} className={k < i ? "done" : k === i ? "now" : ""} style={{ "--step": STEP + "ms" }}><b /></i>)}</div>
        <Head x={x} onClose={onClose} />
        <div className="sv-img warm">
          {x.photo_path ? <Photo bucket="moments" path={x.photo_path} alt={x.note || "a moment"} /> : <span className="sv-e">{x.moment_emoji || "✨"}</span>}
          {(x.note || x.moment_tag) && <div className="sv-cap">{x.note || x.moment_tag}</div>}
          <button className="sv-tap l" onClick={back} aria-label="Back" />
          <button className="sv-tap r" onClick={next} aria-label="Next" />
        </div>
        <Foot key={x.id} x={x} hearts={heartsBy[x.id] || []} />
      </div>
    </div>
  );
}

function Head({ x, onClose }) {
  const { me, nameOf } = useDuo();
  return (
    <div className="sv-h">
      <Face uid={x.user_id} size={30} />
      <span className="who"><b>{x.user_id === me.id ? "you" : nameOf(x.user_id)}</b><small>{shortTime(x.happened_at)}</small></span>
      <button className="sv-x" onClick={onClose} aria-label="Close">×</button>
    </div>
  );
}

function Foot({ x, hearts }) {
  const { me, nameOf } = useDuo();
  const h = useHeart(x, hearts);
  return (
    <div className="sv-f">
      <button className={"fp-heart" + (h.loved ? " loved" : "")} aria-pressed={h.loved} aria-label={h.loved ? "Take your 💛 back" : "Love this"} onClick={(ev) => h.toggle(ev.currentTarget)}>
        <HeartIcon on={h.loved} className={h.loved ? "pop" : ""} />
      </button>
      <span>{h.n ? "Loved by " + h.ids.map((u) => (u === me.id ? "you" : nameOf(u))).join(" and ") : "send a 💛"}</span>
    </div>
  );
}
