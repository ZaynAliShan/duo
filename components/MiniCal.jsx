"use client";
import { addMonths, endOfMonth, format, getDay, getDaysInMonth, isAfter } from "date-fns";
import { fromKey, keyOf } from "@/lib/format";

/** the in-sheet day picker — same calendar language as the month page */
export default function MiniCal({ month, setMonth, today, selected, onPick, allowFuture = false }) {
  const lead = (getDay(month) + 6) % 7;
  const days = getDaysInMonth(month);
  const t = fromKey(today);
  const nextDisabled = !allowFuture && !isAfter(t, endOfMonth(month));
  return (
    <div className="pick-cal">
      <div className="cal-head">
        <button type="button" onClick={() => setMonth(addMonths(month, -1))} aria-label="Previous month">‹</button>
        <div className="month">{format(month, "MMMM yyyy")}</div>
        <button type="button" onClick={() => setMonth(addMonths(month, 1))} disabled={nextDisabled} aria-label="Next month">›</button>
      </div>
      <div className="dow"><span>M</span><span>T</span><span>W</span><span>T</span><span>F</span><span>S</span><span>S</span></div>
      <div className="grid">
        {Array.from({ length: lead }).map((_, i) => <button key={"b" + i} type="button" className="day other" />)}
        {Array.from({ length: days }).map((_, i) => {
          const d = new Date(month.getFullYear(), month.getMonth(), i + 1);
          const k = keyOf(d);
          const future = !allowFuture && isAfter(d, t);
          return (
            <button key={k} type="button" className={"day" + (k === today ? " today-day" : "") + (k === selected ? " sel" : "") + (future ? " future" : "")}
              onClick={() => !future && onPick(k)}>
              <span className="dnum">{i + 1}</span>
            </button>
          );
        })}
      </div>
    </div>
  );
}
