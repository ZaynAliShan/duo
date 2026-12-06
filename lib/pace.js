import { differenceInCalendarDays, format } from "date-fns";
import { fmt } from "./format";
import { expectedPct } from "./goals";

/** The pace line under a jar — short and kind in every branch (on time, behind, no date, date passed, full).
 *  It never repeats what the card already says ("Rs … to go"); it says what to do next. */
export function paceLine({ saved, target, target_date, created_at }, now = new Date()) {
  saved = Number(saved) || 0; target = Number(target) || 0;
  if (target <= 0) return "every bit counts ✨";
  const left = target - saved;
  if (left <= 0) return "full — you two did it 🎉";
  const pct = saved / target;
  if (!target_date) {
    if (pct >= 0.85) return "so close now ✨";
    return saved > 0 ? "every bit counts ✨" : "the first drop is special 💛";
  }
  const due = typeof target_date === "string" ? new Date(target_date + "T12:00:00") : target_date;
  const days = differenceInCalendarDays(due, now);
  const when = format(due, "d MMM");
  if (days < 0) return "date's passed — no rush 💛";
  if (days === 0) return `${fmt(left)} to go today — or whenever, no rush 💛`;
  if (pct >= 0.85) return `so close — easy by ${when} ✨`;
  const perWeek = Math.ceil(left / Math.max(1, Math.ceil(days / 7)) / 100) * 100;
  const ex = expectedPct({ created_at, target_date }, now);
  if (ex != null && pct * 100 >= ex) return `${fmt(perWeek)}/week keeps you on time 💪`;
  return `${fmt(perWeek)}/week makes ${when} 💛`;
}
