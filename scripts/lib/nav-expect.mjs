/** What the tab bar, the More sheet and the sidebar should say for one person, worked out from the database with the
 *  app's own rules (lib/nav.js). The browser suites use it so they don't assume one owner, no wallet or no Office:
 *  the test couple's data changes (seed-fresh.mjs gave both of them cards), the rules don't.
 *  navFor(admin, userId, { me: { office_on: true } }) → { bar: ["Today", …, "More"], more: [labels], side: [labels], pages }
 *  (the optional overrides say what a profile will be after a switch the suite is about to flip) */
import { pagesFor, tabSlots } from "../../lib/nav.js";

export async function navFor(admin, userId, over = {}) {
  const { data: me0, error } = await admin.from("profiles").select("*").eq("id", userId).single();
  if (error) throw error;
  const me = { ...me0, ...(over.me || {}) };
  const { data: members } = await admin.from("profiles").select("*").eq("couple_id", me.couple_id);
  const partner0 = (members || []).find((m) => m.id !== userId) || null;
  const partner = partner0 && { ...partner0, ...(over.partner || {}) };
  const { data: accounts } = await admin.from("accounts").select("*").eq("couple_id", me.couple_id);
  const budgetReady = !(await admin.from("budget_months").select("month").limit(1)).error;
  const { data: myCycle } = await admin.from("cycles").select("id").eq("user_id", userId).eq("couple_id", me.couple_id).limit(1); // as the app sees it (RLS: this couple only)
  const cycleMine = over.cycleMine ?? !!myCycle?.length; // she logs a period: her nav says "My cycle"
  // his nav says "Her cycle" once he can see one of hers (RLS: only while she shares), else "Cycle" (decision 21)
  const { data: theirCycle } = partner ? await admin.from("cycles").select("id").eq("user_id", partner.id).eq("couple_id", me.couple_id).limit(1) : { data: [] };
  const cycleTheirs = over.cycleTheirs ?? (!!theirCycle?.length && !!partner?.cycle_shared);
  const pages = pagesFor({ me, partner, accounts: accounts || [], budgetReady, cycleMine, cycleTheirs });
  const { bar, more } = tabSlots(pages);
  return { bar: [...bar.map((p) => p.tab), "More"], more: more.map((p) => p.label), side: pages.map((p) => p.label), pages };
}
