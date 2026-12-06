/** Every page, in the order the laptop sidebar lists them.
 *  `group` splits the sidebar into Money and Us. `bar` ranks who gets one of the four phone tab slots
 *  (lowest first); everything else lives under More. A page with `when` only exists once that is true —
 *  so the accounts page (rank 4) and Office (rank 5) can join later and take their slots by themselves,
 *  and a couple who uses neither is never shown an empty page. Budget is always there once its tables exist
 *  (rank 3): with a wallet the phone bar is Today · Spending · Budget · Wallet, and Office lives under More. */
export const NAV = [
  { id: "today", href: "/today", ico: "🏠", label: "Today", tab: "Today", bar: 1 },
  { id: "spending", href: "/spending", ico: "💸", label: "Spending", tab: "Spending", group: "money", bar: 2 },
  // the accounts page exists once someone keeps a balance for a card; it carries the owner's name ("Zain's money")
  { id: "budget", href: "/budget", ico: "🫙", label: "Budget", tab: "Budget", group: "money", bar: 3, when: (c) => !!c.budgetReady },
  { id: "money", href: "/accounts", ico: "💼", label: "Accounts", tab: "Accounts", group: "money", bar: 4, when: (c) => trackedOwners(c).length > 0,
    named: (c) => walletNames(c) },
  { id: "office", href: "/office", ico: "🏢", label: "Office", tab: "Office", group: "money", bar: 5, when: (c) => !!(c.me?.office_on || c.partner?.office_on) },
  { id: "feed", href: "/feed", ico: "📸", label: "Our feed", tab: "Feed", group: "us", bar: 6 },
  { id: "goals", href: "/goals", ico: "🎯", label: "Goals", tab: "Goals", group: "us", bar: 7 },
  { id: "scrapbook", href: "/scrapbook", ico: "📖", label: "Our scrapbook", tab: "Scrapbook", group: "us" },
  { id: "notes", href: "/notes", ico: "📌", label: "Corkboard", tab: "Corkboard", group: "us" },
  // "Cycle" until anyone has logged one; then "My cycle" on the phone of the one who logs it and "Her cycle" on the
  // partner's (decisions 2 and 21) — the same three names as the page's own title. The partner sees her cycles only
  // while she shares them (RLS), so until then his phone says "Cycle", like the page.
  { id: "cycle", href: "/cycle", ico: "🌸", label: "Cycle", tab: "Cycle", group: "us", named: (c) => cycleName(c) },
  { id: "cal", href: "/cal", ico: "📅", label: "Calendars", tab: "Calendars", group: "us" },
  { id: "us", href: "/us", ico: "💛", label: "Us", tab: "Us", group: "us" },
];
export const GROUPS = { money: "Money", us: "Us" };
export const SLOTS = 4;

/** The accounts page's name: what its one owner called it, else "<name>'s money"; the phone tab gets a short form.
 *  Two owners (or none known) → "Accounts". */
export function walletNames(c = {}) {
  const o = trackedOwners(c); if (o.length !== 1) return {};
  const p = [c.me, c.partner].find((x) => x?.id === o[0]);
  const nm = p?.display_name?.trim(), own = p?.wallet_name?.trim();
  const short = (t) => (t && t.length <= 9 ? t : null);
  if (own) return { label: own, tab: short(own) || short(own.split(/\s+/).find((w) => /income|money|wallet|account/i.test(w))) || short(nm) || "Accounts" };
  return nm ? { label: `${nm}'s money`, tab: short(nm) || "Accounts" } : {};
}

/** The cycle page's name: mine if I've logged a period, hers if I can see my partner's, else plain "Cycle". */
export const cycleName = (c = {}) => (c.cycleMine ? { label: "My cycle" } : c.cycleTheirs ? { label: "Her cycle" } : {});

/** Who keeps a balance for at least one card (live accounts only). */
export const trackedOwners = (c = {}) => [...new Set((c.accounts || []).filter((a) => a.tracked && !a.archived).map((a) => a.owner_id))];

/** The pages this couple has right now (a page with `named` takes its label from the couple). */
export const pagesFor = (ctx = {}, all = NAV) => all.filter((p) => !p.when || p.when(ctx)).map((p) => (p.named ? { ...p, ...p.named(ctx) } : p));

/** Split pages into the phone's tab bar (four slots, by rank) and the More sheet (the rest, in sidebar order). */
export function tabSlots(pages, slots = SLOTS) {
  const bar = pages.filter((p) => p.bar != null).sort((a, b) => a.bar - b.bar).slice(0, slots);
  const inBar = new Set(bar.map((p) => p.id));
  return { bar, more: pages.filter((p) => !inBar.has(p.id)) };
}

/** Pages that had a tab the last time this device looked (`beforeIds`) and are under More now. */
export function movedToMore(beforeIds, pages, slots = SLOTS) {
  const { more } = tabSlots(pages, slots);
  return more.filter((p) => beforeIds.includes(p.id));
}

/** "Feed" · "Feed and Goals" · "Feed, Goals and Us" */
export function listOf(names) {
  if (names.length < 2) return names[0] || "";
  return names.slice(0, -1).join(", ") + " and " + names[names.length - 1];
}
