"use client";
import { useEffect, useState } from "react";
import Photo from "./Photo";
import { SKIES, streakStars } from "@/lib/sky";

/* where things sit in the sky, in % of the picture (fixed, so the picture never rearranges itself) */
const STARS = [[8, 30], [22, 12], [34, 26], [47, 9], [58, 30], [69, 14], [90, 40], [14, 46], [42, 40]];
const STREAK = [[54, 15], [63, 21], [72, 12], [46, 23], [81, 25], [38, 13], [89, 13]];
const CLOUDS = [[18, 70, -10], [30, 96, -52], [12, 120, -80]];   // top %, seconds to cross, head start
const BIRDS = [[24, 26, -4], [32, 34, -17], [20, 41, -29]];
const FLIES = [[20, 60, 0], [70, 52, -2], [48, 66, -4], [86, 58, -1], [34, 72, -3]];

/** Today's picture (Zain's pick: "Our sky", option 1 of duo-today-sky.html).
 *  A sky that follows the time of day, drawn and moved with CSS only: clouds drift, the sun or moon glows, a tree sways,
 *  birds cross by day, stars and fireflies come out at night. The two of you are your profile pictures leaning into each
 *  other, with a heart between (tap it to send a ping); the bubble over each is today's check-in. A mailbox holds the
 *  note your partner left, a signpost shows the next date, and one bright star appears per streak day.
 *  Only position and opacity move; it stops when the page is hidden and is still under "reduce motion".
 *
 *  people: [{ id, name, color, avatar, bubble: { id, cls, text?, photo?, label, onClick }, onPhoto }]  (one or two)
 *  heart:  { label, onClick } | null     caption: your partner's line for today, once you can see it
 *  note:   { from, text, onOpen } | null     sign: { top, bottom, label, onClick } | null     pingKey: bumps → a bird flies */
export default function TodaySky({ tod, greet, dateLine, pingLine, people, heart, caption, streak = 0, note, mailbox, sign, pingKey = 0 }) {
  const k = SKIES[tod] || SKIES.day;
  const [paused, setPaused] = useState(false);
  const [noteOpen, setNoteOpen] = useState(false);
  useEffect(() => {
    const f = () => setPaused(document.hidden);
    document.addEventListener("visibilitychange", f); return () => document.removeEventListener("visibilitychange", f);
  }, []);
  const stars = streakStars(streak, tod);
  return (
    <div className={"sky" + (paused ? " paused" : "")} data-tod={tod}
      style={{ "--a": k.a, "--b": k.b, "--c": k.c, "--sunc": k.sun, "--sx": k.sx, "--sy": k.sy, "--sk": k.ink }}>
      <div className="sky-deco" aria-hidden="true">
        {k.night && STARS.map(([l, t], i) => <i key={i} className="sky-st" style={{ left: l + "%", top: t + "%", animationDelay: -i * 0.5 + "s" }} />)}
        {STREAK.slice(0, stars).map(([l, t], i) => <i key={"s" + i} className="sky-st big" style={{ left: l + "%", top: t + "%", animationDelay: -i + "s" }} />)}
        <i className={"sky-sun" + (k.night ? " moon" : "")} />
        {!k.night && CLOUDS.map(([t, d, dl], i) => <i key={i} className="sky-cl" style={{ top: t + "%", animationDuration: d + "s", animationDelay: dl + "s" }} />)}
        {!k.night && BIRDS.map(([t, d, dl], i) => (
          <span key={i} className="sky-bird" style={{ top: t + "%", animationDuration: d + "s", animationDelay: dl + "s" }}><svg width="22" height="12" viewBox="0 0 22 12"><path d="M1 3 Q6 1 11 8 Q16 1 21 3" /></svg></span>
        ))}
        {k.night && <i className="sky-shoot" />}
        {k.night && FLIES.map(([l, t, d], i) => <i key={i} className="sky-ff" style={{ left: l + "%", top: t + "%", animationDelay: d + "s" }} />)}
        {/* a ping from your partner: a bird carries the heart across, once */}
        {pingKey > 0 && <span key={pingKey} className="sky-pbird go"><b>💛</b><svg width="26" height="14" viewBox="0 0 26 14"><path d="M1 4 Q7 1 13 9 Q19 1 25 4" /></svg></span>}
        <svg className="sky-hills" viewBox="0 0 360 200" preserveAspectRatio="none">
          <path d="M0 70 C 80 30,150 46,216 60 S 324 34,360 52 V200 H0Z" fill={k.hills[0]} />
          <path d="M0 104 C 90 70,180 98,260 82 S 342 92,360 86 V200 H0Z" fill={k.hills[1]} />
          <path d="M0 140 C 108 100,224 104,360 132 V200 H0Z" fill={k.hills[2]} />
        </svg>
        <svg className="sky-tree" viewBox="0 0 34 60"><rect x="15" y="34" width="4" height="26" rx="2" fill="#7A5638" /><ellipse cx="17" cy="22" rx="15" ry="20" fill={k.tree} /><ellipse cx="12" cy="16" rx="6" ry="8" fill="#fff" opacity=".12" /></svg>
      </div>

      {mailbox && (
        <button type="button" className={"sky-ob sky-mail" + (note && !noteOpen ? " up" : "")} onClick={() => (note ? setNoteOpen(!noteOpen) : mailbox.onEmpty?.())}
          aria-label={note ? `a note from ${note.from} — ${noteOpen ? "close it" : "read it"}` : mailbox.emptyLabel} aria-expanded={note ? noteOpen : undefined}>
          <svg viewBox="0 0 46 60" aria-hidden="true"><rect x="20" y="26" width="5" height="34" rx="2" fill="#8E6238" /><rect x="5" y="10" width="34" height="22" rx="11" fill="#E8846B" /><rect x="5" y="20" width="34" height="12" fill="#D96C52" /><rect x="5" y="19" width="34" height="2" fill="#fff" opacity=".35" /><g className="sky-flag"><rect x="30" y="16" width="14" height="4" rx="2" fill="#FFD97A" /><rect x="40" y="12" width="6" height="9" rx="1.5" fill="#FFD97A" /></g></svg>
          {note && !noteOpen && <i className="sky-dot" aria-hidden="true">1</i>}
        </button>
      )}
      {note && (
        <div className={"sky-note" + (noteOpen ? " show" : "")} inert={noteOpen ? undefined : true}>
          <small>from {note.from}</small>{note.text}
          <button type="button" onClick={note.onOpen}>see the corkboard →</button>
        </div>
      )}
      {sign && (
        <button type="button" className="sky-ob sky-sign" onClick={sign.onClick} aria-label={sign.label}>
          <span className="sky-board">{sign.top}<b>{sign.bottom}</b></span><span className="sky-post" aria-hidden="true" />
        </button>
      )}

      <div className={"sky-duo" + (people.length === 1 ? " solo" : "")}>
        {people.map((p) => (
          <div className="sky-fg" key={p.id}>
            <button type="button" id={p.bubble.id} className={"sky-bb " + (p.bubble.cls || "")} onClick={p.bubble.onClick} aria-label={p.bubble.label}>
              {p.bubble.photo ? <Photo bucket="checkins" path={p.bubble.photo} /> : <span>{p.bubble.text}</span>}
            </button>
            <button type="button" className="sky-hd" style={{ "--fc": p.color }} onClick={p.onPhoto} aria-label={`${p.name} — open today's check-ins`}>
              {(p.name || "?").trim().charAt(0).toUpperCase()}
              {p.avatar && <Photo bucket="avatars" path={p.avatar} alt="" />}
            </button>
          </div>
        ))}
        {heart && <button type="button" className="sky-hrt ci-ping" onClick={heart.onClick} aria-label={heart.label}><span aria-hidden="true">💛</span></button>}
      </div>
      {caption && <div className="sky-cap">“{caption}”</div>}

      <div className="sky-tx">
        <div className="greeting">{greet}</div>
        <div className="date-line">{dateLine}{pingLine ? <><br />{pingLine}</> : null}</div>
      </div>
    </div>
  );
}
