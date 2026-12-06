"use client";
import { useState } from "react";
import { addMonths, format, getDay, getDaysInMonth } from "date-fns";
import { keyOf } from "@/lib/format";

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** the in-sheet day picker — same calendar language as the month page.
 *  min/max are day keys; with neither, days after today are off unless allowFuture.
 *  jump: the month name is tappable and swaps the days for a year of months. */
export default function MiniCal({ month, setMonth, today, selected, onPick, allowFuture = false, min, max, jump = false }) {
  const [years, setYears] = useState(false);
  const hi = max || (allowFuture ? null : today);
  const lead = (getDay(month) + 6) % 7;
  const days = getDaysInMonth(month);
  const mk = keyOf(month).slice(0, 7);
  const nextDisabled = !!hi && mk >= hi.slice(0, 7);
  const prevDisabled = !!min && mk <= min.slice(0, 7);
  const y = month.getFullYear();

  if (years) {
    const yk = (n) => String(n);
    return (
      <div className="pick-cal">
        <div className="cal-head">
          <button type="button" onClick={() => setMonth(new Date(y - 1, month.getMonth(), 1))} disabled={!!min && yk(y - 1) < min.slice(0, 4)} aria-label="Previous year">‹</button>
          <button type="button" className="month month-btn" onClick={() => setYears(false)} aria-label="Back to days">{y}</button>
          <button type="button" onClick={() => setMonth(new Date(y + 1, month.getMonth(), 1))} disabled={!!hi && yk(y + 1) > hi.slice(0, 4)} aria-label="Next year">›</button>
        </div>
        <div className="mgrid">
          {MONTHS.map((m, i) => {
            const k = `${y}-${String(i + 1).padStart(2, "0")}`;
            const off = (!!min && k < min.slice(0, 7)) || (!!hi && k > hi.slice(0, 7));
            return (
              <button key={m} type="button" disabled={off}
                className={"mbtn" + (k === today.slice(0, 7) ? " now" : "") + (selected && k === selected.slice(0, 7) ? " sel" : "")}
                onClick={() => { setMonth(new Date(y, i, 1)); setYears(false); }}>{m}</button>
            );
          })}
        </div>
      </div>
    );
  }

  return (
    <div className="pick-cal">
      <div className="cal-head">
        <button type="button" onClick={() => setMonth(addMonths(month, -1))} disabled={prevDisabled} aria-label="Previous month">‹</button>
        {jump
          ? <button type="button" className="month month-btn" onClick={() => setYears(true)} aria-label="Pick a month and year">{format(month, "MMMM yyyy")}</button>
          : <div className="month">{format(month, "MMMM yyyy")}</div>}
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} disabled={nextDisabled} aria-label="Next month">›</button>
      </div>
      <div className="dow"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
      <div className="grid">
        {Array.from({ length: lead }).map((_, i) => <span key={"b" + i} className="day other" aria-hidden="true" />)}
        {Array.from({ length: days }).map((_, i) => {
          const d = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const k = keyOf(d);
          const off = (!!hi && k > hi) || (!!min && k < min);
          return (
            <button key={k} type="button" className={"day" + (k === today ? " today-day" : "") + (k === selected ? " sel" : "") + (off ? " future" : "")}
              onClick={() => !off && onPick(k)} aria-label={format(d, "d MMMM yyyy")} aria-disabled={off || undefined}>
              <span className="dnum">{i + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
