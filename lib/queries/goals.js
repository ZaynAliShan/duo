import { fetchAll } from "./all";

export async function fetchGoals(supabase, coupleId) {
  // errors throw (so the page shows "couldn't load", not "Rs 0 in the jars"); contributions are paged past 1,000
  const [g, contribs, b] = await Promise.all([
    supabase.from("goals").select("*").eq("couple_id", coupleId).order("sort").order("created_at"),
    fetchAll(() => supabase.from("goal_contributions").select("*").eq("couple_id", coupleId).order("created_at", { ascending: false }).order("id")),
    supabase.from("bucket_items").select("*").eq("couple_id", coupleId).order("sort").order("created_at"),
  ]);
  if (g.error) throw g.error;
  if (b.error) throw b.error;
  const goals = g.data, bucket = b.data;
  const savedBy = {};
  (contribs || []).forEach((c) => { savedBy[c.goal_id] = (savedBy[c.goal_id] || 0) + Number(c.amount); });
  // 100% only when it really is full: a rounded 99.6% would say "you two did it" and hide the last add
  const jars = (goals || []).map((g) => {
    const saved = savedBy[g.id] || 0, target = Number(g.target_amount);
    return { ...g, saved, target, pct: target > 0 ? (saved >= target ? 100 : Math.min(99, Math.round((saved / target) * 100))) : 0, hist: (contribs || []).filter((c) => c.goal_id === g.id) };
  });
  return { jars, contribs: contribs || [], bucket: bucket || [] };
}
