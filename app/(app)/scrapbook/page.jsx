"use client";
import { useEffect, useMemo, useRef, useState } from "react";
import { differenceInCalendarDays, format } from "date-fns";
import { useDuo, useLive, LoadError } from "@/components/DuoProvider";
import PageWait from "@/components/PageWait";
import Book from "@/components/Book";
import Photo from "@/components/Photo";
import { fetchScrapbook } from "@/lib/queries/scrapbook";
import { keepsakes, bookPages, latestPage, pageOfMonth, monthsIn, totals, monthName } from "@/lib/scrapbook";
import { dayKey, fromKey, todayKey } from "@/lib/format";

/* Our scrapbook (was Memories) — Zain's pick from ../mockups/scrapbook/duo-scrapbook-book.html: a book you turn. Every kept moment
   becomes the keepsake it was (ticket stub, recipe card, rosette, love note, map, polaroid), check-ins become
   photo-booth strips, a repeat gets an "again!" stamp. It opens on the latest page; the paper tabs jump to a month. */

const ROT = [-2.5, 2, -1.2, 2.8, -3, 1.5, -1.8, 2.4];
const TILES = ["linear-gradient(150deg,#A9C6A0,#ABD3DE)", "linear-gradient(150deg,#FFB59E,#FFD97A)", "linear-gradient(150deg,#ABD3DE,#FFD97A)", "linear-gradient(150deg,#FBE3DB,#E9C2D8)"];
const TAB_COLORS = ["var(--peach)", "var(--butter)", "var(--sage)", "var(--sky)"];
const ord = (n) => n + (n % 100 >= 11 && n % 100 <= 13 ? "th" : ["th", "st", "nd", "rd"][n % 10] || "th");
const dd = (k) => format(fromKey(k), "d MMM");
/** a ticket stub's number: four digits that stay the same for the same moment */
const stubNo = (id) => String([...String(id)].reduce((h, ch) => (h * 31 + ch.charCodeAt(0)) % 10000, 7)).padStart(4, "0");

export default function ScrapbookPage() {
  const { supabase, couple, me, tz } = useDuo();
  const [d, refresh, error] = useLive(["entries", "checkins", "hearts"], () => (couple ? fetchScrapbook(supabase, couple.id) : null), [], "scrapbook");
  const wide = useWide();
  const today = todayKey(tz);
  const items = useMemo(() => {
    if (!d) return null;
    const moments = d.moments.map((m) => ({ ...m, k: dayKey(m.happened_at, tz) }));
    return keepsakes({ moments, checkins: d.checkins, heartsBy: d.heartsBy, meId: me.id, today });
  }, [d, tz, me.id, today]);
  const pages = useMemo(() => (items ? bookPages(items, { spread: wide }) : null), [items, wide]);
  // page (phone) or spread (laptop) — opens on the latest page; kept in step when the screen size flips
  const [pg, setPg] = useState(null);
  useEffect(() => { if (pages && pg == null) setPg(latestPage(pages)); }, [pages]);
  const at = pg == null || !pages ? 0 : wide ? Math.min(Math.floor(pg / 2), pages.length / 2 - 1) : Math.min(pg, pages.length - 1);
  const onAt = (v) => setPg(wide ? 2 * v : v);
  const [lb, setLb] = useState(null);
  const moved = useRef(false), jump = useRef(null);
  const open = (x) => { if (!moved.current) setLb(x); };

  if (!pages) return <><h2 className="pane-title">Our scrapbook 📖</h2><LoadError error={error} onRetry={refresh} what="the scrapbook" />{!error && <PageWait what="the scrapbook" cards={2} />}</>;

  const months = monthsIn(pages);
  const onPage = (m) => { const i = wide ? [2 * at, 2 * at + 1] : [at]; return i.some((k) => pages[k] && (m === "start" ? pages[k].kind === "plate" : pages[k].kind === "month" && pages[k].m === m)); };
  const tabs = (
    <nav className="sb-tabs" aria-label="jump to a month">
      {[["start", "🔖", "bookplate", "var(--sky)"], ...months.map((m, i) => [m, monthName(m).slice(0, 3), `${monthName(m)} ${m.slice(0, 4)}`, TAB_COLORS[i % TAB_COLORS.length]])].map(([m, l, aria, c]) => (
        <button key={m} type="button" className={onPage(m) ? "on" : ""} style={{ "--c": c }} aria-label={aria} aria-current={onPage(m) || undefined}
          onClick={() => { const i = pageOfMonth(pages, m); jump.current?.(wide ? Math.floor(i / 2) : i); }}>{l}</button>
      ))}
    </nav>
  );
  return (
    <div className="sb">
      <h2 className="pane-title">Our scrapbook 📖</h2>
      <p className="pane-sub">every little thing you two kept{wide ? " — turn the pages." : "."}</p>
      <LoadError error={error} onRetry={refresh} what="the latest" />
      {!wide && tabs}
      <Book count={pages.length} wide={wide} at={at} onAt={onAt} movedRef={moved} jumpRef={jump} label="Our scrapbook" tabs={wide ? tabs : null}
        page={(i, side, ear) => <Page p={pages[i]} i={i} side={side} ear={ear} items={items} pages={pages} open={open} />} />
      <p className="sb-hint">{wide ? "drag a page or tap its corner — ← → work too" : "swipe or tap the corner to turn"}</p>
      <BigView x={lb} onClose={() => setLb(null)} />
    </div>
  );
}

/** a laptop's spread from 900px (where the sidebar appears) */
function useWide() {
  const [w, setW] = useState(false);
  useEffect(() => {
    const q = matchMedia("(min-width: 900px)"), on = () => setW(q.matches);
    on(); q.addEventListener("change", on);
    return () => q.removeEventListener("change", on);
  }, []);
  return w;
}

/* ───────── a page ───────── */

function Page({ p, i, side, ear, items, pages, open }) {
  const { me, partner, couple, tz } = useDuo();
  if (!p) return <div className={"sb-paper " + side} />;
  const no = <span className="sb-pno">{i + 1}</span>;
  if (p.kind === "plate") {
    const since = couple?.together_since || couple?.anniversary;
    const t = totals(items);
    return (
      <div className={"sb-paper " + side}>
        <div className="sb-plate">
          <div className="bp"><small>THIS SCRAPBOOK BELONGS TO</small>
            <div className="nm">{me.display_name}{partner ? <> &amp; {partner.display_name}</> : ""}</div>
            {since && (() => { const n = differenceInCalendarDays(fromKey(todayKey(tz)), fromKey(since)); return <div className="since">started {format(fromKey(since), "d MMM yyyy")}{n > 0 ? ` · ${n} ${n === 1 ? "day" : "days"} together` : ""}</div>; })()}
            <div className="seal" aria-hidden="true">♥</div></div>
          <div className="tot">{t.moments || t.days ? `${t.moments} ${t.moments === 1 ? "moment" : "moments"} and ${t.days} check-in ${t.days === 1 ? "day" : "days"} kept so far 💛` : "nothing kept yet — the first page is waiting 💛"}</div>
        </div>{ear}
      </div>
    );
  }
  if (p.kind === "end") return (
    <div className={"sb-paper " + side}>
      <div className="sb-endp"><div className="slots" aria-hidden="true"><span style={{ "--r": "-3deg" }}>＋</span><span style={{ "--r": "2deg" }}>＋</span></div>
        <p>the next page is waiting 💛</p><small>keep a moment from ＋ and it lands here</small></div>{no}{ear}
    </div>
  );
  if (p.kind === "back") return <div className={"sb-paper " + side}><div className="sb-endpaper" /></div>;
  const off = pages.slice(0, i).reduce((s, q) => s + (q.items?.length || 0), 0);
  const c = p.count;
  return (
    <div className={"sb-paper " + side}>
      <div className="sb-mh">{p.first
        ? <><span className="sb-washi">{monthName(p.m)} {p.m.slice(0, 4)}</span><div className="cnt">{c.moments} {c.moments === 1 ? "moment" : "moments"}{c.days ? ` · ${c.days} check-in ${c.days === 1 ? "day" : "days"}` : ""}</div></>
        : <span className="sb-washi cont">{monthName(p.m)}, continued</span>}</div>
      <div className="sb-cells">{p.items.map((x, j) => <div className="sb-cell" key={x.key}><Keepsake x={x} n={off + j} open={open} /></div>)}</div>
      {p.quiet ? <span className="sb-quiet">{p.quiet}</span> : no}
      {ear}
    </div>
  );
}

/* ───────── keepsakes ───────── */

function useWho() {
  const { me, nameOf } = useDuo();
  return { name: (uid) => (uid === me.id ? "you" : nameOf(uid)), ink: (uid) => (uid === me.id ? "you" : "them") };
}
function Keepsake({ x, n, open }) {
  const { name, ink } = useWho();
  const r = { "--r": ROT[n % ROT.length] + "deg" };
  const act = { role: "button", tabIndex: 0, onClick: () => open(x), onKeyDown: (e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); open(x); } } };
  const hearts = x.hearts?.length ? <span className="sbk-hearts" aria-label={`${x.hearts.length} ${x.hearts.length === 1 ? "heart" : "hearts"}`}>♥{x.hearts.length > 1 ? " " + x.hearts.length : ""}</span> : null;
  if (x.kind === "booth") {
    const any = x.who.find((w) => w.note && !w.hidden);
    const cap = any ? <span className={"ink-" + ink(any.user_id)}>{any.note}</span> : x.who.length === 2 ? "both of you checked in" : `${name(x.who[0].user_id)} checked in`;
    return (
      <div className="sbk" style={{ "--r": ROT[(n + 3) % ROT.length] / 2 + "deg" }} {...act} aria-label={`check-ins, ${dd(x.k)}`}>
        <div className="sbk-booth">{x.who.map((w) => <Selfie key={w.user_id} w={w} />)}
          <div className="d">{dd(x.k).toUpperCase()}<br />{x.who.length === 2 ? "US TWO" : name(x.who[0].user_id) === "you" ? "YOU" : name(x.who[0].user_id).toUpperCase()}</div></div>
        <div className="sbk-booth-cap">{cap}</div>{hearts}
      </div>
    );
  }
  const by = <span className={"sbk-who ink-" + ink(x.by)}>— {name(x.by)}, {dd(x.k)}</span>;
  const again = x.again ? <span className="sbk-again" aria-label={`again — the ${ord(x.again.n)} time, ${x.again.days ? `${x.again.days} ${x.again.days === 1 ? "day" : "days"} later` : "the same day"}`}><span><b>again!</b>{ord(x.again.n)} time<br />{x.again.days ? `${x.again.days} ${x.again.days === 1 ? "day" : "days"}` : "same day"}</span></span> : null;
  const text = x.note || x.tag || "a moment";
  const lab = { "aria-label": `${text}, ${name(x.by)}, ${dd(x.k)}` };
  switch (x.kind) {
    case "tix": return <div className="sbk" style={r} {...act} {...lab}>{again}<div className="sbk-tix"><div className="adm"><span>ADMIT TWO</span><span>№ {stubNo(x.id)}</span></div><b>{text}</b><small>{x.tag} · {dd(x.k)}</small><span className="icn" aria-hidden="true">{x.emoji}</span></div>{by}{hearts}</div>;
    case "rec": {
      const [t, ...rest] = text.split(/\.\s+/);
      return <div className="sbk" style={r} {...act} {...lab}>{again}<div className="sbk-rec"><div className="h">RECIPE FOR TWO</div><b className="clamp2">{t}</b><p>serves 2 · made together{rest.length ? <><br /><span className="clamp1">{rest.join(". ")}</span></> : null}</p></div>{by}{hearts}</div>;
    }
    case "win": return <div className="sbk sbk-win" style={r} {...act} {...lab}>{again}<div className="ros" aria-hidden="true">{x.emoji}</div><div className="t clamp2">{text}</div>{by}{hearts}</div>;
    case "note": return <div className="sbk" style={r} {...act} {...lab}>{again}<div className="sbk-note"><span className="seal" aria-hidden="true">♥</span><div className="t clamp3">{text}</div></div>{by}{hearts}</div>;
    case "walk": return <div className="sbk" style={r} {...act} {...lab}>{again}<div className="sbk-walk"><Route /><div className="t clamp2">{text}</div></div>{by}{hearts}</div>;
    default: return (
      <div className={"sbk sbk-pol tape" + ["", " t2", " t3"][n % 3]} style={r} {...act} {...lab}>{again}
        <div className="ph" style={x.photo ? undefined : { background: TILES[n % TILES.length] }}>{x.photo ? <Photo bucket="moments" path={x.photo} alt="" /> : <span aria-hidden="true">{x.emoji}</span>}</div>
        <div className="cap clamp2">{text}</div>{by}{hearts}
      </div>
    );
  }
}
const Route = () => (
  <svg viewBox="0 0 120 56" preserveAspectRatio="none" aria-hidden="true"><path d="M8 48 C 30 40, 20 14, 50 20 S 80 46, 100 24 S 112 8, 114 6" fill="none" stroke="#7FA477" strokeWidth="2.4" strokeDasharray="5 5" strokeLinecap="round" /><circle cx="8" cy="48" r="4" fill="#E8846B" /><text x="103" y="14" fontSize="12">📍</text></svg>
);
/** one check-in on a strip: the photo, else the mood on that person's colour; their check-in for today stays a 🙈 until you post yours */
function Selfie({ w, big }) {
  const { me, letterOf } = useDuo();
  const mine = w.user_id === me.id;
  return (
    <i className={"sbk-self " + (mine ? "you" : "them") + (big ? " big" : "")}>
      {w.hidden ? <b>🙈</b> : w.photo ? <Photo bucket="checkins" path={w.photo} alt="" /> : <b>{w.mood}</b>}
      <em>{letterOf(w.user_id)}</em>
    </i>
  );
}

/* ───────── the big view ───────── */

function BigView({ x, onClose }) {
  const { name } = useWho();
  const { me } = useDuo();
  useEffect(() => {
    if (!x) return;
    const prev = document.activeElement;
    const onKey = (e) => { if (e.key === "Escape") onClose(); };
    addEventListener("keydown", onKey);
    document.getElementById("sb-lb-close")?.focus();
    return () => { removeEventListener("keydown", onKey); prev?.focus?.(); };
  }, [x]);
  const booth = x?.kind === "booth";
  const cap = !x ? "" : booth ? (x.who.find((w) => w.note && !w.hidden)?.note || (x.who.length === 2 ? "both of you checked in" : `${name(x.who[0].user_id)} checked in`)) : x.note || x.tag || "a moment";
  return (
    <div className={"sb-lb" + (x ? " show" : "")} role="dialog" aria-modal={x ? "true" : undefined} aria-label="keepsake, close up" inert={x ? undefined : true} onClick={onClose}>
      {x && <div className="big" onClick={(e) => e.stopPropagation()}>
        {booth ? <div className={"ph duo" + (x.who.length === 1 ? " one" : "")}>{x.who.map((w) => <Selfie key={w.user_id} w={w} big />)}</div>
          : <div className="ph" style={x.photo ? undefined : { background: TILES[1] }}>{x.photo ? <Photo bucket="moments" path={x.photo} alt={cap} /> : <span aria-hidden="true">{x.emoji}</span>}</div>}
        <div className="t">{cap}</div>
        <div className="m"><span>{booth ? (x.who.length === 2 ? "you both checked in" : `${name(x.who[0].user_id)} checked in`) : `kept by ${name(x.by)}`} · {format(fromKey(x.k), "EEE d MMM yyyy")}</span>
          {x.hearts?.length > 0 && <span className="h">♥ {x.hearts.map((u) => (u === me.id ? "you" : name(u))).join(" & ")}</span>}</div>
        {x.again && <div className="m ag">again! the {ord(x.again.n)} time · {x.again.days ? `${x.again.days} ${x.again.days === 1 ? "day" : "days"} since the last one` : "the same day"}</div>}
      </div>}
      <button id="sb-lb-close" className="sb-lb-close" onClick={onClose}>tap anywhere (or Esc) to close</button>
    </div>
  );
}
