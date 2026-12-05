#!/usr/bin/env node
/** Fresh mock data for the local test couple (a@duo.test = Zain, b@duo.test = Hamna), only where they have none:
 *  a card for Hamna with a starting balance and last month's statement (its rows show as one post in the feed),
 *  money in for both, a few moves between cards and cash, this month's budget for both, the last weeks' spending,
 *  today's moments (for the story circles) and some 💛s. Dates are relative to today, so it always looks current.
 *  Zain's real office rows and cards are left alone; nothing is added before a card's starting balance day.
 *  Runs once: it stops if Hamna's mock card is already there.
 *  Usage: node scripts/seed-fresh.mjs */
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";

const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const db = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });
const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };

const users = (await db.auth.admin.listUsers()).data.users;
const Z = users.find((u) => u.email === "a@duo.test")?.id, H = users.find((u) => u.email === "b@duo.test")?.id;
if (!Z || !H) throw new Error("a@duo.test / b@duo.test not found — run scripts/seed-demo.mjs first");
const { couple_id: C } = await must(db.from("profiles").select("couple_id").eq("id", Z).single(), "couple");
const cats = await must(db.from("categories").select("id,name").eq("couple_id", C), "categories");
const cat = (n) => cats.find((c) => c.name === n).id;
const accts = await must(db.from("accounts").select("id,name,kind,owner_id,opening_on").eq("couple_id", C), "accounts");
if (accts.some((a) => a.owner_id === H && a.name === "Meezan Card")) { console.log("already seeded — Hamna's Meezan Card is there. Nothing to do."); process.exit(0); }
const cashOf = (u) => accts.find((a) => a.owner_id === u && a.kind === "cash").id;
const zCard = accts.find((a) => a.owner_id === Z && a.name === "Personal Account") || accts.find((a) => a.owner_id === Z && a.kind === "card");
const zVault = accts.find((a) => a.owner_id === Z && a.name === "Vault Account");

// days, relative to today in Karachi; an entry's time is noon there (07:00 UTC) unless given
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const day = (back) => { const d = new Date(today + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() - back); return d.toISOString().slice(0, 10); };
// today's items land just before now when their hour hasn't come yet (in the same order), so there is always a "today"
const at = (back, hour = 12) => {
  const t = new Date(`${day(back)}T00:15:00Z`); t.setUTCHours(hour - 5);
  return (back === 0 && t > Date.now() ? new Date(Date.now() - (24 - hour) * 4 * 60000) : t).toISOString();
};
const monthStart = today.slice(0, 8) + "01";
const lastMonth = (() => { const d = new Date(monthStart + "T00:00:00Z"); d.setUTCMonth(d.getUTCMonth() - 1); return d.toISOString().slice(0, 10); })();
const lastMonthEnd = day(Number(today.slice(8, 10)));
const fromStart = (back, acct) => !acct.opening_on || day(back) >= acct.opening_on; // never before a card's starting day

// 1 · Hamna's card, starting the first of last month
const hCard = (await must(db.from("accounts").insert({ couple_id: C, owner_id: H, name: "Meezan Card", kind: "card", tracked: true, label: "Meezan", emoji: "🌙", design: "teal", network: "visa",
  opening_balance: 95000, opening_on: lastMonth, sort: 1 }).select("id,opening_on").single(), "Hamna's card"));
console.log("  ＋ Hamna's Meezan Card");

// 2 · money in
const income = [
  { user_id: H, account_id: hCard.id, amount: 120000, source_label: "Salary", received_on: lastMonth },
  { user_id: H, account_id: hCard.id, amount: 18000, source_label: "Freelance", note: "logo for Sana", received_on: day(18) },
  { user_id: H, account_id: hCard.id, amount: 120000, source_label: "Salary", received_on: monthStart },
  { user_id: Z, account_id: zCard.id, amount: 35000, source_label: "Freelance", note: "site fixes", received_on: day(1) },
].filter((r) => r.received_on <= today);
await must(db.from("income").insert(income.map((r) => ({ couple_id: C, note: "", ...r }))), "income");
console.log(`  ＋ ${income.length} money-in lines`);

// 3 · moves: cash out, saving into the vault
const moves = [
  { user_id: H, kind: "cash_out", from_account: hCard.id, to_account: cashOf(H), amount: 10000, moved_on: day(24), note: "ATM" },
  { user_id: H, kind: "cash_out", from_account: hCard.id, to_account: cashOf(H), amount: 5000, moved_on: day(3), note: "ATM" },
  ...(zVault && fromStart(1, zCard) ? [{ user_id: Z, kind: "transfer", from_account: zCard.id, to_account: zVault.id, amount: 20000, moved_on: day(1), note: "saving for us" }] : []),
].filter((m) => m.moved_on <= today);
await must(db.from("account_moves").insert(moves.map((m) => ({ couple_id: C, ...m }))), "moves");
console.log(`  ＋ ${moves.length} moves`);

// 4 · spending: the last weeks, both of you
const E = (who, back, amount, c, note, acct, hour) => ({ couple_id: C, user_id: who, kind: "expense", amount, category_id: cat(c), account_id: acct, note, happened_at: at(back, hour) });
const hc = hCard.id, hcash = cashOf(H), zcash = cashOf(Z), zc = zCard.id;
const spend = [
  E(H, 0, 850, "Food", "fruit chaat", hcash, 16), E(H, 1, 6780, "Groceries", "Imtiaz run", hc, 18), E(H, 2, 640, "Transport", "Careem to work", hc, 9),
  E(H, 3, 4200, "Gifts", "flowers for ammi", hcash, 17), E(H, 4, 2450, "Fun", "cinema — Dune", hc, 21), E(H, 6, 3150, "Bills", "phone bill", hc, 11),
  E(H, 8, 1900, "Food", "brunch with Sana", hc, 12), E(H, 11, 7400, "Other", "khaadi sale", hc, 15), E(H, 13, 520, "Transport", "rickshaw", hcash, 10),
  E(Z, 0, 2400, "Food", "pizza night", zcash, 20), E(Z, 2, 1800, "Transport", "fuel", zcash, 8), E(Z, 5, 950, "Food", "chai + samosa", zcash, 17),
  E(Z, 9, 12500, "Bills", "electricity", zcash, 13), E(Z, 12, 3600, "Fun", "padel with the boys", zcash, 19),
  ...(fromStart(1, zCard) ? [E(Z, 1, 5400, "Groceries", "Carrefour", zc, 19)] : []),
  ...(fromStart(0, zCard) ? [E(Z, 0, 1250, "Food", "coffee beans", zc, 11)] : []),
].filter((e) => e.happened_at <= new Date().toISOString());
await must(db.from("entries").insert(spend), "spending");
console.log(`  ＋ ${spend.length} expenses`);

// 5 · last month's statement for Hamna's card: rows that weren't logged by hand, and the balance it ended on
const stRows = [["Groceries", "Al-Fatah", 9800, 27], ["Food", "Foodpanda", 2350, 25], ["Transport", "Careem", 1720, 22], ["Fun", "Netflix", 1100, 20],
  ["Bills", "PTCL internet", 4999, 16], ["Food", "Gloria Jean's", 1450, 14], ["Other", "Daraz order", 3890, 11], ["Groceries", "Naheed", 5200, 9]]
  .map(([c, n, a, d]) => ({ c, n, a, on: lastMonth.slice(0, 8) + String(d).padStart(2, "0") }));
// the balance at the end of last month: start + money in − what left the card that month (by hand, the statement's rows, cash out)
const inMonth = (k) => k >= lastMonth && k <= lastMonthEnd;
const handSpent = spend.filter((e) => e.account_id === hc && inMonth(e.happened_at.slice(0, 10))).reduce((s, e) => s + e.amount, 0);
const closing = 95000 + income.filter((r) => r.account_id === hc && inMonth(r.received_on)).reduce((s, r) => s + r.amount, 0)
  - handSpent - stRows.reduce((s, r) => s + r.a, 0) - moves.filter((m) => m.from_account === hc && inMonth(m.moved_on)).reduce((s, m) => s + m.amount, 0);
const st = await must(db.from("statements").insert({ couple_id: C, account_id: hc, user_id: H, entered: "typed", period_start: lastMonth, period_end: lastMonthEnd, opening_balance: 95000, closing_balance: closing }).select("id").single(), "statement");
await must(db.from("entries").insert(stRows.map((r) => ({ couple_id: C, user_id: H, kind: "expense", amount: r.a, category_id: cat(r.c), account_id: hc, note: r.n, source: "statement", statement_id: st.id, happened_at: `${r.on}T07:00:00Z` }))), "statement rows");
console.log(`  ＋ last month's statement for the Meezan Card (${stRows.length} rows, ends on Rs ${closing.toLocaleString("en-PK")})`);

// 6 · this month's budget for both cards
const budget = async (acct, total, lines) => {
  await must(db.from("budget_months").upsert({ couple_id: C, account_id: acct, month: monthStart, total, updated_by: acct === hc ? H : Z }, { onConflict: "account_id,month" }), "budget month");
  const emo = Object.fromEntries((await must(db.from("categories").select("name,emoji").eq("couple_id", C), "emoji")).map((c) => [c.name, c.emoji]));
  await must(db.from("budget_lines").insert(lines.map(([n, a]) => ({ couple_id: C, account_id: acct, month: monthStart, kind: "category", category_id: cat(n), name: n, emoji: emo[n], amount: a }))), "budget lines");
};
await budget(hc, 60000, [["Groceries", 20000], ["Food", 10000], ["Transport", 6000], ["Bills", 9000], ["Fun", 5000]]);
const { data: zHas } = await db.from("budget_lines").select("id").eq("account_id", zc).eq("month", monthStart);
if (!zHas?.length) await budget(zc, null, [["Groceries", 6000], ["Food", 4000], ["Transport", 2500]]);
console.log("  ＋ this month's budget for both cards");

// 7 · moments: today's (the story circles), and a couple from this week
const M = (who, back, emoji, tag, note, hour) => ({ couple_id: C, user_id: who, kind: "moment", moment_emoji: emoji, moment_tag: tag, note, happened_at: at(back, hour) });
const moments = [
  M(H, 0, "💛", "just us", "chai on the balcony — finally cold enough to sit outside with a blanket. favourite week of the year", 8),
  M(Z, 0, "🍚", "cooked together", "biryani from scratch. not bad at all", 13),
  M(H, 0, "✨", "little win", "finished the logo!", 15),
  M(Z, 2, "🚶", "long walk", "F-9 park after work", 18),
  M(H, 4, "🎬", "movie night", "Dune part two, again", 22),
].filter((m) => m.happened_at <= new Date().toISOString());
const madeMoments = await must(db.from("entries").insert(moments).select("id,user_id"), "moments");
console.log(`  ＋ ${moments.length} moments`);

// 8 · some 💛s on each other's posts
const recent = await must(db.from("entries").select("id,user_id").eq("couple_id", C).neq("source", "statement").order("happened_at", { ascending: false }).limit(14), "recent");
const hearts = recent.filter((_, i) => i % 2 === 0).map((e) => ({ entry_id: e.id, couple_id: C, user_id: e.user_id === Z ? H : Z }));
hearts.push(...madeMoments.slice(0, 2).map((e) => ({ entry_id: e.id, couple_id: C, user_id: e.user_id })));
await must(db.from("hearts").upsert(hearts, { onConflict: "entry_id,user_id", ignoreDuplicates: true }), "hearts");
console.log(`  ＋ ${hearts.length} 💛`);
console.log("done 💛");
