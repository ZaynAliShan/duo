"use client";
import { useEffect, useRef } from "react";

/** Bottom sheet on phones, centred card on desktop — the prototype's .sheet + .backdrop. */
export default function Sheet({ open, onClose, children, className = "", label }) {
  const ref = useRef();
  // the latest onClose, read when needed: callers pass a fresh arrow each render, and re-running the effect
  // on every render pulled focus back to the sheet after each keystroke (a password box lost its keyboard)
  const closeRef = useRef(onClose);
  closeRef.current = onClose;
  // whatever had the focus when the sheet was asked to open (read while rendering: by the time the effect runs, an
  // autoFocus field inside the sheet has already taken it) — it gets the focus back when the sheet closes
  const opener = useRef(null), wasOpen = useRef(false);
  if (open && !wasOpen.current && typeof document !== "undefined") opener.current = document.activeElement;
  wasOpen.current = open;
  useEffect(() => {
    if (!open) return;
    const onKey = (e) => { if (e.key === "Escape") closeRef.current?.(); };
    addEventListener("keydown", onKey);
    const prev = opener.current;
    // a dialog needs a name: `label`, else the sheet's own heading (so a screen reader says more than "dialog")
    if (!label && ref.current) {
      const h = ref.current.querySelector("h2, h3, h4, .ms-title, .c-title, .us-sh-t, .say");
      const t = h?.textContent.replace(/\s+/g, " ").trim().slice(0, 80);
      if (t) ref.current.setAttribute("aria-label", t); else ref.current.removeAttribute("aria-label");
    }
    if (!ref.current?.contains(document.activeElement)) ref.current?.focus(); // keep an autoFocus field's focus
    return () => { removeEventListener("keydown", onKey); if (prev && !ref.current?.contains(prev)) prev.focus?.(); };
  }, [open]);
  return (
    <>
      <div className={"backdrop" + (open ? " show" : "")} onClick={onClose} />
      {/* inert keeps the hidden sheet out of the tab order and the accessibility tree */}
      <div ref={ref} tabIndex={-1} inert={open ? undefined : true}
        className={"sheet " + className + (open ? " show" : "")} role="dialog" aria-modal={open || undefined} aria-label={label}>
        <div className="grabber" />
        {children}
      </div>
    </>
  );
}
