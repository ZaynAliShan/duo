/** Our scrapbook: every kept moment, every check-in and the hearts on them. A couple keeps a handful of moments a
 *  week, so the whole book comes at once (the book needs every month to know its pages). */
import { fetchAll } from "./all";

export async function fetchScrapbook(supabase, coupleId) {
  // paged: the API returns at most 1,000 rows a request (a .limit() above that is ignored), oldest first
  const [moments, checkins] = await Promise.all([
    fetchAll(() => supabase.from("entries").select("id,user_id,moment_tag,moment_emoji,note,photo_path,happened_at").eq("couple_id", coupleId).eq("kind", "moment").order("happened_at").order("id")),
    fetchAll(() => supabase.from("checkins").select("id,user_id,day,mood,note,photo_path").eq("couple_id", coupleId).order("day").order("id")),
  ]);
  const ids = moments.map((e) => e.id);
  const heartsBy = {};
  // in chunks: a long IN() list is fine for Postgres but not for a URL
  for (let i = 0; i < ids.length; i += 150) {
    const { data, error } = await supabase.from("hearts").select("entry_id,user_id").in("entry_id", ids.slice(i, i + 150));
    if (error) throw error;
    (data || []).forEach((h) => { (heartsBy[h.entry_id] = heartsBy[h.entry_id] || []).push(h); });
  }
  return { moments, checkins, heartsBy };
}
