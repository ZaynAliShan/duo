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
  // made_on: the day each was saved, in the couple's timezone — a number typed for that day is "as of now" (lib/balance startOf)
  const statements = (await fetchAll(() => supabase.from("statements").select("*").eq("couple_id", couple.id).order("period_end").order("id")))
    .map((s) => ({ ...s, made_on: s.created_at ? dayKey(s.created_at, tz) : null }));
  const ids = tracked.map((a) => a.id);
  const starts = tracked.map((a) => startOf(a, statements, tz)).filter(Boolean).map((s) => s.after);
  const since = [month + "-01", ...starts].sort()[0];
  const none = Promise.resolve([]);
  const [income, moves, office, entries] = await Promise.all([
    fetchAll(() => supabase.from("income").select("*").eq("couple_id", couple.id).gte("received_on", since).order("received_on").order("id")),
    fetchAll(() => supabase.from("account_moves").select("*").eq("couple_id", couple.id).gte("moved_on", since).order("moved_on").order("id")),
    officeReady && ids.length ? fetchAll(() => supabase.from("office_expenses").select("id,account_id,amount,spent_on,item,user_id,statement_id,created_at").eq("couple_id", couple.id).in("account_id", ids).gte("spent_on", since).order("spent_on").order("id")) : none,
    // a day's entries are stamped in the couple's timezone: start a day early, then keep only the right days
    ids.length ? fetchAll(() => supabase.from("entries").select("id,account_id,amount,kind,happened_at,category_id,user_id,statement_id,created_at").eq("couple_id", couple.id).eq("kind", "expense").in("account_id", ids).gte("happened_at", coupleNoonISO(shiftDay(since, -1), tz)).order("happened_at").order("id")) : none,
  ]);
  return { tz, statements, income, moves, office, entries: entries.map((e) => ({ ...e, day: dayKey(e.happened_at, tz) })).filter((e) => e.day >= since) };
}

/** The newest rows on each card that keeps a balance — enough for its latest 3 (lib/latest.js → linesOn).
 *  A few per kind per card: the newest 3 of all kinds together are always among the newest few of each kind.
 *  select * so a column a later migration adds (bank_name) simply comes along when it's there. → { [accountId]: rows } */
export async function fetchLatest(supabase, couple, tracked, { tz, officeReady = true, per = 6 } = {}) {
  const none = Promise.resolve({ data: [] });
  const out = {};
  await Promise.all(tracked.map(async (a) => {
    const [e, e2, o, i, m] = await Promise.all([
      supabase.from("entries").select("*").eq("couple_id", couple.id).eq("kind", "expense").eq("account_id", a.id).order("happened_at", { ascending: false }).order("created_at", { ascending: false }).limit(per),
      // …and the newest SAVED: a row a statement added is stamped at noon but saved last, so on a busy day six later
      // ones pushed it out of the list above although it belongs on top (lib/latest.js: by day, then saved) (the audit, 8 Dec)
      supabase.from("entries").select("*").eq("couple_id", couple.id).eq("kind", "expense").eq("account_id", a.id).order("created_at", { ascending: false }).limit(per),
      officeReady ? supabase.from("office_expenses").select("*").eq("couple_id", couple.id).eq("account_id", a.id).order("spent_on", { ascending: false }).order("created_at", { ascending: false }).limit(per) : none,
      supabase.from("income").select("*").eq("couple_id", couple.id).eq("account_id", a.id).order("received_on", { ascending: false }).order("created_at", { ascending: false }).limit(per),
      supabase.from("account_moves").select("*").eq("couple_id", couple.id).or(`from_account.eq.${a.id},to_account.eq.${a.id}`).order("moved_on", { ascending: false }).order("created_at", { ascending: false }).limit(per),
    ]);
    const err = [e, e2, o, i, m].find((r) => r.error)?.error;
    if (err) throw err;
    const seen = new Set(), both = [...(e.data || []), ...(e2.data || [])].filter((x) => !seen.has(x.id) && seen.add(x.id));
    out[a.id] = { entries: both.map((x) => ({ ...x, day: dayKey(x.happened_at, tz) })), office: o.data || [], income: i.data || [], moves: m.data || [] };
  }));
  return out;
}

/** Every row on one card, for "See all". */
export async function fetchCardRows(supabase, couple, acct, { tz, officeReady = true } = {}) {
  const none = Promise.resolve([]);
  const [entries, office, income, moves] = await Promise.all([
    fetchAll(() => supabase.from("entries").select("*").eq("couple_id", couple.id).eq("kind", "expense").eq("account_id", acct.id).order("happened_at").order("id")),
    officeReady ? fetchAll(() => supabase.from("office_expenses").select("*").eq("couple_id", couple.id).eq("account_id", acct.id).order("spent_on").order("id")) : none,
    fetchAll(() => supabase.from("income").select("*").eq("couple_id", couple.id).eq("account_id", acct.id).order("received_on").order("id")),
    fetchAll(() => supabase.from("account_moves").select("*").eq("couple_id", couple.id).or(`from_account.eq.${acct.id},to_account.eq.${acct.id}`).order("moved_on").order("id")),
  ]);
  return { entries: entries.map((x) => ({ ...x, day: dayKey(x.happened_at, tz) })), office, income, moves };
}
