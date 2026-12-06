"use client";
import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import Sheet from "./Sheet";
import { scaleFor, clampOffset, clampZoom, cropRect, MAX_ZOOM } from "@/lib/crop";

const FRAME = 260; // the on-screen square, in CSS pixels
const OUT = 640;   // the saved photo, square

/** See the photo before it's saved, and frame it (Zain, 7 Dec): the photo sits under a circle — drag to move it,
 *  pinch, scroll or slide to zoom — and "use this photo" hands back a square JPEG of just what's in the circle.
 *  `file` opens it; onDone(file), onClose(), or onAnother() to pick a different photo. */
export default function PhotoCrop({ file, onDone, onClose, onAnother, busy }) {
  const [img, setImg] = useState(null);   // { el, w, h, url }
  const [bad, setBad] = useState(false);
  const [zoom, setZoom] = useState(1);
  const [off, setOff] = useState({ x: 0, y: 0 });
  const pts = useRef(new Map()), start = useRef(null), frameRef = useRef(null), live = useRef({});

  useEffect(() => {
    setImg(null); setBad(false); setZoom(1); setOff({ x: 0, y: 0 });
    if (!file) return;
    const url = URL.createObjectURL(file);
    const el = new Image();
    el.onload = () => setImg({ el, w: el.naturalWidth, h: el.naturalHeight, url });
    el.onerror = () => setBad(true); // e.g. a HEIC photo in a browser that can't show it
    el.src = url;
    return () => URL.revokeObjectURL(url);
  }, [file]);

  const apply = (z, x, y) => {
    if (!img) return;
    const zz = clampZoom(z);
    setZoom(zz); setOff(clampOffset(x, y, img.w, img.h, FRAME, zz));
  };

  // one finger (or the mouse) moves the photo; two fingers pinch to zoom
  const down = (e) => {
    e.currentTarget.setPointerCapture?.(e.pointerId);
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    start.current = { zoom, off, pts: new Map(pts.current) };
  };
  const move = (e) => {
    if (!pts.current.has(e.pointerId) || !start.current) return;
    pts.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const s = start.current, now = [...pts.current.values()], was = [...s.pts.values()];
    if (now.length >= 2 && was.length >= 2) {
      const d = (a, b) => Math.hypot(a.x - b.x, a.y - b.y) || 1;
      apply(s.zoom * (d(now[0], now[1]) / d(was[0], was[1])), s.off.x, s.off.y);
    } else if (now.length === 1 && was.length === 1) {
      apply(s.zoom, s.off.x + now[0].x - was[0].x, s.off.y + now[0].y - was[0].y);
    }
  };
  const up = (e) => { pts.current.delete(e.pointerId); start.current = { zoom, off, pts: new Map(pts.current) }; };
  live.current = { zoom, off, apply };
  // scroll to zoom on a laptop — a native listener, so the page itself doesn't scroll while you do it
  useEffect(() => {
    const el = frameRef.current; if (!el) return;
    const wheel = (e) => { e.preventDefault(); const { zoom: z, off: o, apply: a } = live.current; a(z * (e.deltaY < 0 ? 1.08 : 1 / 1.08), o.x, o.y); };
    el.addEventListener("wheel", wheel, { passive: false });
    return () => el.removeEventListener("wheel", wheel);
  }, [img]);

  async function use() {
    if (!img) return;
    const { sx, sy, size } = cropRect(img.w, img.h, FRAME, zoom, off.x, off.y);
    const c = document.createElement("canvas"); c.width = OUT; c.height = OUT;
    const g = c.getContext("2d"); g.imageSmoothingQuality = "high";
    g.drawImage(img.el, sx, sy, size, size, 0, 0, OUT, OUT);
    const blob = await new Promise((r) => c.toBlob(r, "image/jpeg", 0.9));
    if (blob) onDone(new File([blob], "avatar.jpg", { type: "image/jpeg" }));
  }

  const s = img ? scaleFor(img.w, img.h, FRAME, zoom) : 1;
  // on the page itself, not inside whatever opened it (the "You" sheet on Us moves, which would carry this along)
  if (typeof document === "undefined") return null;
  return createPortal(
    <Sheet open={!!file} onClose={onClose} className="crop-sheet" label="frame your photo">
      <div className="ms-title">frame your photo</div>
      {bad ? <p className="tiny crop-bad">that photo can't be shown here — try a JPEG or PNG 💛</p> : (
        <>
          <div className="crop-frame" style={{ width: FRAME, height: FRAME }} onPointerDown={down} onPointerMove={move} onPointerUp={up}
            onPointerCancel={up} ref={frameRef} aria-label="drag to move the photo">
            {img && <img src={img.url} alt="" draggable={false}
              style={{ width: img.w * s, height: img.h * s, transform: `translate(-50%, -50%) translate(${off.x}px, ${off.y}px)` }} />}
            <i className="crop-ring" aria-hidden="true" />
          </div>
          <p className="tiny crop-hint">drag to move · pinch or slide to zoom</p>
          <label className="crop-zoom"><span aria-hidden="true">−</span>
            <input type="range" min="1" max={MAX_ZOOM} step="0.01" value={zoom} aria-label="zoom" onChange={(e) => apply(Number(e.target.value), off.x, off.y)} />
            <span aria-hidden="true">＋</span></label>
        </>
      )}
      <div className="crop-btns">
        <button type="button" className="ghost-btn" onClick={onAnother || onClose}>choose another</button>
        <button type="button" className="save-btn" onClick={use} disabled={!img || busy}>{busy ? "saving…" : "use this photo 💛"}</button>
      </div>
    </Sheet>,
    document.body
  );
}
