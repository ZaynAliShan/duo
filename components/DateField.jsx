"use client";
import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { format, subDays } from "date-fns";
import { useDuo } from "./DuoProvider";
import { fromKey, keyOf, todayKey } from "@/lib/format";
import MiniCal from "./MiniCal";

const monthOf = (k) => { const d = fromKey(k); return new Date(d.getFullYear(), d.getMonth(), 1); };

/** A date box that opens Duo's own calendar instead of the browser's.
 *  value/min/max are "yyyy-MM-dd" keys ("" = none). Future days are allowed unless max says otherwise.
 *  clearable adds a quiet "clear" under the calendar for optional dates. */
export default function DateField({ value, onChange, min, max, clearable = false, placeholder = "pick a day", className = "note-input", ariaLabel, style }) {
  const { tz } = useDuo();
  const today = todayKey(tz);
  const [cur, setCur] = useState(value || "");
  useEffect(() => setCur(value || ""), [value]);
  const [open, setOpen] = useState(false);
  const [month, setMonth] = useState(null);
  const [pos, setPos] = useState(null);
  const btn = useRef(null), pop = useRef(null);

  function place() {
    const b = btn.current; if (!b) return;
    const r = b.getBoundingClientRect();
    const W = Math.min(320, innerWidth - 16);
    const H = pop.current?.offsetHeight || 380;
    const left = Math.min(Math.max(8, r.left), innerWidth - W - 8);
    let top = r.bottom + 6;
    if (top + H > innerHeight - 8) top = r.top - 6 - H >= 8 ? r.top - 6 - H : Math.max(8, innerHeight - H - 8);
    setPos({ left, top, width: W });
  }

  function show() {
    const start = cur || (max && today > max ? max : min && today < min ? min : today);
    setMonth(monthOf(start));
    setOpen(true);
  }
  function pick(k) { setCur(k); setOpen(false); onChange(k); btn.current?.focus(); }

  useLayoutEffect(() => { if (open) place(); }, [open, month]);
  useEffect(() => {
    if (!open) return;
    const away = (e) => { if (!pop.current?.contains(e.target) && !btn.current?.contains(e.target)) setOpen(false); };
    // capture on window runs before the sheet's own Escape handler, so Escape closes only the calendar
    const key = (e) => { if (e.key === "Escape") { e.stopPropagation(); setOpen(false); btn.current?.focus(); } };
    const move = () => place();
    document.addEventListener("pointerdown", away, true);
    addEventListener("keydown", key, true);
    addEventListener("resize", move);
    addEventListener("scroll", move, true);
    return () => {
      document.removeEventListener("pointerdown", away, true);
      removeEventListener("keydown", key, true);
      removeEventListener("resize", move);
      removeEventListener("scroll", move, true);
    };
  }, [open]);

  const label = !cur ? placeholder
    : cur === today ? "today"
    : cur === keyOf(subDays(fromKey(today), 1)) ? "yesterday"
    : format(fromKey(cur), fromKey(cur).getFullYear() === fromKey(today).getFullYear() ? "EEE d MMM" : "d MMM yyyy");

  return (
    <>
      <button ref={btn} type="button" style={style} aria-label={ariaLabel ? `${ariaLabel}: ${cur ? format(fromKey(cur), "d MMMM yyyy") : "none"}` : undefined}
        aria-haspopup="dialog" aria-expanded={open}
        className={className + " date-field" + (open ? " open" : "") + (cur ? "" : " empty")}
        onClick={() => (open ? setOpen(false) : show())}>
        <span className="df-t">{label}</span><span className="df-ic" aria-hidden="true">📅</span>
      </button>
      {open && month && createPortal(
        <div ref={pop} className="df-pop" role="dialog" aria-label={ariaLabel || "pick a day"}
          style={pos ? { left: pos.left, top: pos.top, width: pos.width } : { visibility: "hidden" }}>
          <MiniCal month={month} setMonth={setMonth} today={today} selected={cur} onPick={pick} allowFuture min={min || undefined} max={max || undefined} jump />
          {clearable && cur && <button type="button" className="df-clear" onClick={() => pick("")}>clear the date</button>}
        </div>,
        document.body
      )}
    </>
  );
}
