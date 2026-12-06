"use client";
import { useDuo } from "@/components/DuoProvider";
import { fetchAll } from "./all";

/** careSince ('YYYY-MM-DD'): also fetch cycle_care from that day on (the Her cycle page). If the table isn't
 *  there yet (code deployed before migration 20261212000000), care is [] and careReady false — the page
 *  still works, just without the ticks. */
export async function fetchCycle(supabase, coupleId, { careSince } = {}) {
  // daily logs pass 1,000 rows in under three years: paged, so the newest aren't the ones dropped
  const [{ data: cycles, error: e1 }, logs, care] = await Promise.all([
    supabase.from("cycles").select("*").eq("couple_id", coupleId).order("period_start"),
    fetchAll(() => supabase.from("cycle_logs").select("*").eq("couple_id", coupleId).order("day").order("id")),
    careSince ? supabase.from("cycle_care").select("*").eq("couple_id", coupleId).gte("day", careSince).order("created_at", { ascending: false }) : null,
  ]);
  if (e1) throw e1;
  return { cycles: cycles || [], logs: logs || [], care: care?.data || [], careReady: !!care && !care.error };
}

/** Whose cycle does the page show? Mine if I've logged any; else my partner's (visible only if she shares).
 *  `nobody` is true when there is nothing to show for either — so headings can stay neutral instead of
 *  calling an empty page "my cycle" on the partner's phone. */
export function useCycleOwner(d) {
  const { me, partner } = useDuo();
  if (!d) return null;
  const mineRows = d.cycles.filter((c) => c.user_id === me.id);
  if (mineRows.length) return { owner: me, rows: mineRows, logs: d.logs.filter((l) => l.user_id === me.id), isMe: true, nobody: false };
  const theirs = partner ? d.cycles.filter((c) => c.user_id === partner.id) : [];
  if (theirs.length) return { owner: partner, rows: theirs, logs: d.logs.filter((l) => l.user_id === partner.id), isMe: false, nobody: false };
  return { owner: me, rows: [], logs: [], isMe: true, nobody: true };
}
