import { fetchAll } from "./all";
import { dayKey, coupleNoonISO } from "../format";
import { startOf, shiftDay } from "../balance";

/** The accounts that keep a balance, in wallet order. */
export const trackedOf = (accounts = []) => accounts.filter((a) => a.tracked && !a.archived)
  .sort((a, b) => a.sort - b.sort || String(a.created_at).localeCompare(String(b.created_at)));

/** Everything a balance or the month's flow needs, for the accounts that keep a balance:
 *  the bank's numbers, then every row on those accounts from the earliest day any balance starts
 *  (or the start of `month`, whichever is earlier). Entries get `day` in the couple's timezone. */
export async function fetchMoney(supabase, couple, tracked, { tz, month, officeReady = true } = {}) {
  const statements = await fetchAll(() => supabase.from("statements").select("*").eq("couple_id", couple.id).order("period_end").order("id"));
  const ids = tracked.map((a) => a.id);
  const starts = tracked.map((a) => startOf(a, statements)).filter(Boolean).map((s) => s.after);
  const since = [month + "-01", ...starts].sort()[0];
  const none = Promise.resolve([]);
  const [income, moves, office, entries] = await Promise.all([
    fetchAll(() => supabase.from("income").select("*").eq("couple_id", couple.id).gte("received_on", since).order("received_on").order("id")),
    fetchAll(() => supabase.from("account_moves").select("*").eq("couple_id", couple.id).gte("moved_on", since).order("moved_on").order("id")),
    officeReady && ids.length ? fetchAll(() => supabase.from("office_expenses").select("id,account_id,amount,spent_on,item,user_id,statement_id").eq("couple_id", couple.id).in("account_id", ids).gte("spent_on", since).order("spent_on").order("id")) : none,
    // a day's entries are stamped in the couple's timezone: start a day early, then keep only the right days
    ids.length ? fetchAll(() => supabase.from("entries").select("id,account_id,amount,kind,happened_at,category_id,user_id,statement_id").eq("couple_id", couple.id).eq("kind", "expense").in("account_id", ids).gte("happened_at", coupleNoonISO(shiftDay(since, -1), tz)).order("happened_at").order("id")) : none,
  ]);
  return { statements, income, moves, office, entries: entries.map((e) => ({ ...e, day: dayKey(e.happened_at, tz) })).filter((e) => e.day >= since) };
}
