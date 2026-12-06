"use client";
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";

/* A book you turn (Our scrapbook). A phone shows one page with the spine on the left; a laptop (`wide`) shows the open
   book as a spread. Turning: drag the page (it follows the finger; let go past a third and it turns, before that it
   falls back), tap a folded corner, or ← → keys. Under "reduce motion" the page just changes.

   How a turn is drawn: the "leaf" is one sheet with a front face (the page being lifted) and a back face (what's
   printed on its other side), hinged on the spine. The base pages underneath already show where the turn ends, so
   the moment it finishes nothing jumps. Safari ignores backface-visibility when a page holds its own layers (tilted
   keepsakes), so the two faces are swapped by hand at 90°. A phone has no left page — past 90° the leaf would be off
   the screen — so there it only swings 0–89°, and turning back starts at the spine at once.

   `at` is the page (phone) or the spread (wide). `page(i, side, ear)` draws page i on the left ("l") or right ("r"). */
export default function Book({ count, wide, at, onAt, page, label = "book", tabs = null, movedRef, jumpRef }) {
  const max = wide ? Math.ceil(count / 2) - 1 : count - 1;
  const [turn, setTurn] = useState(null); // { dir, to, auto }
  const prog = useRef(0), raf = useRef(0), drag = useRef(null);
  const leaf = useRef(), front = useRef(), back = useRef(), fShade = useRef(), bShade = useRef(), lShade = useRef(), rShade = useRef(), pagesEl = useRef(), box = useRef();
  const [size, setSize] = useState(null);

  // what each layer shows right now
  let L = null, R, F = null, B = null;
  if (!turn) { if (wide) { L = 2 * at; R = 2 * at + 1; } else R = at; }
  else if (wide) {
    if (turn.dir > 0) { L = 2 * at; R = 2 * turn.to + 1; F = 2 * at + 1; B = 2 * turn.to; }
    else { L = 2 * turn.to; R = 2 * at + 1; F = 2 * turn.to + 1; B = 2 * at; }
  } else if (turn.dir > 0) { R = turn.to; F = at; } else { R = at; F = turn.to; }

  const apply = useCallback((t) => {
    if (!turn || !leaf.current) return;
    const span = wide ? 180 : 89, a = turn.dir > 0 ? span * t : span * (1 - t);
    leaf.current.style.transform = `rotateY(${-a}deg)`;
    front.current.style.visibility = a <= 90 ? "visible" : "hidden";
    back.current.style.visibility = a > 90 ? "visible" : "hidden";
    fShade.current.style.opacity = Math.min(1, a / 90) * 0.9;
    bShade.current.style.opacity = Math.min(1, Math.max(0, (180 - a) / 90)) * 0.9;
    if (rShade.current) rShade.current.style.opacity = Math.max(0, 1 - a / 90) * 0.8;
    if (lShade.current) lShade.current.style.opacity = Math.max(0, (a - 90) / 90) * 0.8;
  }, [turn, wide]);

  const finish = useCallback((from, to, done, ms = 720) => {
    cancelAnimationFrame(raf.current);
    const t0 = performance.now(), dur = ms * Math.abs(to - from) + 80;
    const ease = (k) => (k < 0.5 ? 4 * k * k * k : 1 - Math.pow(-2 * k + 2, 3) / 2);
    const step = (now) => {
      const k = Math.min(1, (now - t0) / dur), t = from + (to - from) * ease(k);
      prog.current = t; apply(t);
      if (k < 1) raf.current = requestAnimationFrame(step); else done();
    };
    raf.current = requestAnimationFrame(step);
  }, [apply]);

  // a turn has just been laid out: show the leaf where it is, and run it if it was a tap
  useLayoutEffect(() => {
    if (!turn) return;
    apply(prog.current);
    if (turn.auto) finish(0, 1, () => { onAt(turn.to); setTurn(null); prog.current = 0; });
  }, [turn]);
  useEffect(() => () => cancelAnimationFrame(raf.current), []);

  const calm = () => typeof matchMedia !== "undefined" && matchMedia("(prefers-reduced-motion: reduce)").matches;
  const go = useCallback((dir, to) => {
    if (turn) return;
    to = to ?? at + dir;
    if (to < 0 || to > max || to === at) return;
    if (calm()) { onAt(to); return; }
    prog.current = 0; setTurn({ dir: to > at ? 1 : -1, to, auto: true });
  }, [turn, at, max, onAt]);
  // the paper tabs jump straight to a page/spread with one turn
  useEffect(() => { if (jumpRef) jumpRef.current = (to) => go(0, to); }, [go, jumpRef]);

  // keys: ← → (not while typing, and not while a sheet or the big view is open)
  useEffect(() => {
    const onKey = (e) => {
      if (e.key !== "ArrowLeft" && e.key !== "ArrowRight") return;
      if (e.target.closest?.("input,textarea,select,[contenteditable],[role=dialog]") || document.querySelector(".sb-lb.show, .backdrop.show")) return;
      go(e.key === "ArrowRight" ? 1 : -1);
    };
    addEventListener("keydown", onKey);
    return () => removeEventListener("keydown", onKey);
  }, [go]);

  // drag / swipe
  function onDown(e) {
    if (turn || e.button > 0) return;
    drag.current = { x: e.clientX, y: e.clientY, id: e.pointerId, on: false, vx: 0, lx: e.clientX, lt: performance.now() };
    if (movedRef) movedRef.current = false;
  }
  function onMove(e) {
    const d = drag.current; if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (!d.on) {
      if (Math.abs(dx) < 10) { if (Math.abs(dy) > 12) drag.current = null; return; } // a scroll, not a turn
      const dir = dx < 0 ? 1 : -1, to = at + dir;
      if (to < 0 || to > max || calm()) { drag.current = null; return; }
      d.on = true; d.dir = dir; d.to = to;
      d.w = pagesEl.current.getBoundingClientRect().width * (wide ? 0.5 : 1);
      if (movedRef) movedRef.current = true;
      try { pagesEl.current.setPointerCapture(d.id); } catch {}
      prog.current = 0; setTurn({ dir, to, auto: false });
    }
    // a phone's page only swings to the spine, so the same turn needs less of a drag there
    prog.current = Math.min(1, Math.max(0, (d.dir > 0 ? -dx : dx) / (d.w * (wide ? 1.1 : 0.8))));
    const now = performance.now(); if (now > d.lt) { d.vx = (e.clientX - d.lx) / (now - d.lt); d.lx = e.clientX; d.lt = now; }
    apply(prog.current);
  }
  function onUp() {
    const d = drag.current; drag.current = null;
    if (!d?.on) return;
    // past a third turns it; so does a quick flick the right way, even a short one
    const flick = (d.dir > 0 ? -d.vx : d.vx) > 0.6 && performance.now() - d.lt < 120;
    const done = prog.current > 0.3 || (flick && prog.current > 0.06);
    finish(prog.current, done ? 1 : 0, () => { if (done) onAt(d.to); setTurn(null); prog.current = 0; }, 600);
  }

  // size: a phone's book fills the screen down to just above the ＋ button; a laptop's spread fits the window
  useLayoutEffect(() => {
    const el = box.current; if (!el) return;
    const measure = () => {
      const r = el.getBoundingClientRect(), top = r.top + scrollY;
      if (wide) {
        const h0 = Math.max(480, Math.min(780, innerHeight - top - 28)), w0 = r.width - 52;
        const w = Math.min(w0, h0 * 1.46), h = Math.min(h0, w / 1.46 + 20);
        setSize({ w, h, z: clamp(Math.min(w / 2 / 400, h / 570), 0.72, 1.3) });
      } else {
        const w = r.width, h = Math.max(400, Math.min(w * 1.9, innerHeight - top - 166));
        setSize({ w, h, z: clamp(Math.min(w / 330, h / 520), 0.7, 1.25) });
      }
    };
    measure();
    const ro = new ResizeObserver(measure); ro.observe(el);
    addEventListener("resize", measure);
    return () => { ro.disconnect(); removeEventListener("resize", measure); };
  }, [wide]);

  const ear = (side, i) => {
    if (side === "r" && i < count - 1) return <button type="button" className="sb-ear" aria-label="turn to the next page" onClick={() => go(1)} />;
    if (side === "l" && i > 0) return <button type="button" className="sb-ear l" aria-label="turn back a page" onClick={() => go(-1)} />;
    return null;
  };
  const pageNo = wide ? `pages ${2 * at + 1}–${Math.min(count, 2 * at + 2)} of ${count}` : `page ${at + 1} of ${count}`;
  return (
    <div className={"sb-bookbox" + (wide ? " wide" : "")} ref={box}>
      <div className={"sb-book" + (wide ? " wide" : "")} style={size ? { width: size.w, height: size.h, "--z": size.z } : { visibility: "hidden" }}
        role="region" aria-roledescription="book" aria-label={`${label}, ${pageNo}`}>
        {tabs}
        <div className="sb-pages" ref={pagesEl} onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp} onPointerCancel={onUp}>
          {wide && <div className="sb-base l">{page(L, "l", ear("l", L))}<span className="sb-shade" ref={lShade} /></div>}
          <div className="sb-base r">{page(R, "r", wide ? ear("r", R) : <>{ear("r", R)}{R > 0 && <button type="button" className="sb-ear l in" aria-label="turn back a page" onClick={() => go(-1)} />}</>)}<span className="sb-shade" ref={rShade} /></div>
          <div className="sb-leaf" ref={leaf} style={{ display: turn ? "block" : "none" }} aria-hidden="true">
            <div className="sb-face front" ref={front}>{F != null && page(F, "r", null)}<span className="sb-shade" ref={fShade} /></div>
            <div className="sb-face back" ref={back}>{wide ? B != null && page(B, "l", null) : <div className="sb-paper l" />}<span className="sb-shade" ref={bShade} /></div>
          </div>
        </div>
      </div>
    </div>
  );
}
const clamp = (x, a, b) => Math.min(b, Math.max(a, x));
