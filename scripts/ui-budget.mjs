#!/usr/bin/env node
/** Budget 🫙 — one plan per card, cash included (../docs/plans/plan-budgeting.md §0). Signs in as the seeded couple and plans
 *  the way two people would: the first card you see, the money to plan for one card, a jar on it (counting only
 *  what that card paid), switching cards, the card remembered, the partner seeing it live, a finished month that
 *  can't change, tagging an expense that had no card, big amounts that never wrap, typing on a laptop, sizes from a
 *  320 px phone to a big screen, dark. Numbers are checked against sums worked out here from the database. The
 *  seeded couple's plans and any expense it tags are put back as they were at the end.
 *  Usage: node scripts/ui-budget.mjs [baseUrl] */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync, existsSync, readFileSync, writeFileSync, unlinkSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/budget", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const errors = [];
const watch = (p) => { p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && errors.push(m.text())); };
const calm = async (p) => { await p.waitForTimeout(500); for (let i = 0; i < 3 && await p.locator(".nux-layer.show").count(); i++) { await p.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await p.waitForTimeout(400); } };
async function login(page, email, next = "/budget") {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=${encodeURIComponent(next)}`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  await calm(page);
  if (await page.locator(".sheet.show").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(400); }
  if (await page.locator(".moved-note").isVisible().catch(() => false)) { await page.locator(".moved-note").click(); await page.waitForTimeout(200); }
}
const budget = async (p) => { await p.goto(BASE + "/budget"); await p.waitForSelector(".bud .bcard", { timeout: 20000 }); await calm(p); await p.waitForTimeout(1500); };
const noSideScroll = (p) => p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const rs = (n) => "Rs " + Math.round(n).toLocaleString("en-PK");
const text = (p, sel) => p.locator(sel).first().innerText().then((t) => t.replace(/\s+/g, " ").trim());
const typeKeys = async (p, digits) => { for (const k of digits) await p.locator(".sheet.show .keys button", { hasText: new RegExp(`^${k}$`) }).first().click(); };
const save = async (p) => { await p.locator(".sheet.show .save-btn").click(); await p.waitForSelector(".sheet.show", { state: "detached", timeout: 1500 }).catch(() => {}); await p.waitForTimeout(900); };
const jar = (p, name) => p.locator(".bj", { has: p.locator(".bj-n", { hasText: new RegExp(`^${name}$`) }) }).first();
/** every row of every jar label is one line: nothing wraps, nothing is cut */
const labelsOneLine = (p) => p.evaluate(() => [...document.querySelectorAll(".bj-lab > *")].every((el) => {
  // big screens zoom the whole page (globals.css), which scales boxes but not computed sizes
  const zoom = parseFloat(getComputedStyle(document.documentElement).zoom) || 1;
  const lh = (parseFloat(getComputedStyle(el).lineHeight) || parseFloat(getComputedStyle(el).fontSize) * 1.3) * zoom;
  return el.getBoundingClientRect().height <= lh * 1.25 && (el.classList.contains("bj-n") || el.scrollWidth <= el.clientWidth + 1);
}));

const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const { data: hProf } = await admin.from("profiles").select("*").eq("id", hId).single();
const cid = zProf.couple_id;
const { data: couple } = await admin.from("couples").select("timezone").eq("id", cid).single();
const tz = couple.timezone || "Asia/Karachi";
const dayOf = (iso) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(iso));
const today = dayOf(new Date().toISOString()), MONTH = today.slice(0, 7) + "-01", monthName = new Date(MONTH + "T12:00:00").toLocaleString("en-US", { month: "long" });
const PREV = (() => { const [y, m] = MONTH.split("-").map(Number); return new Date(Date.UTC(y, m - 2, 1)).toISOString().slice(0, 10); })();
const prevName = new Date(PREV + "T12:00:00").toLocaleString("en-US", { month: "long" });
const { data: cats } = await admin.from("categories").select("*").eq("couple_id", cid).eq("archived", false).order("sort");
const food = cats.find((c) => c.name === "Food") || cats[0], groc = cats.find((c) => c.name === "Groceries") || cats[1];
// his first card is a made-up one that keeps no balance: a real card's balance caps what it can plan (the test couple
// has cards with balances since seed-fresh.mjs), and these steps plan Rs 100,000 and more. It goes at the end.
const dropMadeUp = async () => {
  const { data: old } = await admin.from("accounts").select("id").eq("couple_id", cid).like("name", "uibud %");
  const ids = (old || []).map((a) => a.id); if (!ids.length) return;
  await admin.from("budget_lines").delete().in("account_id", ids); await admin.from("budget_months").delete().in("account_id", ids);
  await admin.from("entries").update({ account_id: null }).in("account_id", ids);
  await admin.from("accounts").delete().in("id", ids);
};
await dropMadeUp();
{ const { error } = await admin.from("accounts").insert({ couple_id: cid, owner_id: zId, name: "uibud Card", kind: "card", sort: -1, tracked: false, label: "made up" }); if (error) throw error; }
const { data: accts } = await admin.from("accounts").select("*").eq("couple_id", cid).eq("archived", false);
const zFirst = accts.filter((a) => a.owner_id === zId).sort((a, b) => (a.kind === "cash") - (b.kind === "cash") || a.sort - b.sort || String(a.created_at).localeCompare(String(b.created_at)))[0];
const hFirst = accts.filter((a) => a.owner_id === hId).sort((a, b) => (a.kind === "cash") - (b.kind === "cash") || a.sort - b.sort || String(a.created_at).localeCompare(String(b.created_at)))[0];
const nameOn = (a, owner) => (a.kind === "cash" ? `${owner}'s cash` : a.name);
const spentOn = async (catId, acctId) => {
  const { data } = await admin.from("entries").select("amount,happened_at").eq("couple_id", cid).eq("kind", "expense").eq("category_id", catId).eq("account_id", acctId).gte("happened_at", new Date(Date.now() - 40 * 864e5).toISOString());
  return (data || []).filter((e) => dayOf(e.happened_at).startsWith(MONTH.slice(0, 7))).reduce((s, e) => s + Number(e.amount), 0);
};
const frontName = (p) => p.locator(".bcard[aria-current]").getAttribute("aria-label").then((t) => t || "");

// keep the couple's plans (Zain's real budget lives in the test couple since 6 Dec), to put back at the end, and start
// from nothing. A copy goes on disk first, like ui-office's: if a run dies hard, the next run puts it back before
// anything else. Every step is checked — a plan that didn't go back is an error, never a silent loss.
const KEEP = `${OUT}/kept-budget.json`;
const must = async (q, what) => { const { data, error } = await q; if (error) throw new Error(`${what}: ${error.message}`); return data; };
async function putBack(k) {
  await must(admin.from("budget_months").delete().eq("couple_id", cid), "clear plans"); // lines go with their month
  if (k.months.length) await must(admin.from("budget_months").insert(k.months), "put back budget months");
  if (k.lines.length) await must(admin.from("budget_lines").insert(k.lines), "put back budget lines");
}
if (existsSync(KEEP)) { console.log("  (putting back the plans an earlier run kept aside)"); await putBack(JSON.parse(readFileSync(KEEP, "utf8"))); unlinkSync(KEEP); }
const keptMonths = await must(admin.from("budget_months").select("*").eq("couple_id", cid), "keep budget months");
const keptLines = await must(admin.from("budget_lines").select("*").eq("couple_id", cid), "keep budget lines");
writeFileSync(KEEP, JSON.stringify({ months: keptMonths, lines: keptLines }));
await must(admin.from("budget_months").delete().eq("couple_id", cid), "start from no plans");
const tagged = [];
const restore = async () => {
  await putBack({ months: keptMonths, lines: keptLines }); unlinkSync(KEEP);
  for (const id of tagged) await admin.from("entries").update({ account_id: null }).eq("id", id);
  await dropMadeUp();
  await admin.from("categories").update({ name: food.name }).eq("id", food.id);
  await admin.from("categories").delete().eq("couple_id", cid).eq("name", "Test jar");
};

const browser = await chromium.launch();
try {
  const zCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const z = await zCtx.newPage(); watch(z);
  await login(z, "a@duo.test");
  await budget(z);

  console.log("the tabs and the cards");
  const tabs = await z.locator("nav.tabbar a.tab").allInnerTexts();
  check(tabs.join(" ").includes("Budget"), "Budget has a phone tab");
  const nCards = await z.locator(".bud-cards .bcard").count();
  check(nCards === accts.length, `every card and cash of you both is in the stack (${nCards} of ${accts.length})`);
  check((await frontName(z)).startsWith(nameOn(zFirst, zProf.display_name)), `first visit: your first card is in front — ${await frontName(z)}`);
  check((await text(z, ".bud-sent")).includes(`In ${monthName},`), "the sentence starts with the month: " + await text(z, ".bud-sent"));
  await z.screenshot({ path: `${OUT}/phone-first.png`, fullPage: true });

  console.log("this card's money to plan");
  await z.locator(".bud-sent .say-w").nth(1).click(); await z.waitForSelector(".sheet.show .keys");
  await typeKeys(z, ["1", "00", "0", "00"]);
  await save(z);
  const { data: m1 } = await admin.from("budget_months").select("account_id,total").eq("couple_id", cid);
  check(m1?.length === 1 && m1[0].account_id === zFirst.id && Number(m1[0].total) === 100000, "saved: Rs 100,000 on this card only");
  check((await text(z, ".bud-sent")).includes("Rs 100,000"), "the sentence: " + await text(z, ".bud-sent"));
  check((await frontName(z)).includes("Rs 100,000 to plan"), "the card shows it too");

  console.log("a jar on this card");
  const foodSpent = await spentOn(food.id, zFirst.id);
  await jar(z, food.name).click(); await z.waitForSelector(".sheet.show .keys");
  await typeKeys(z, ["2", "0", "00", "0"]); await save(z);
  const { data: l1 } = await admin.from("budget_lines").select("account_id,amount").eq("couple_id", cid).eq("category_id", food.id);
  check(l1?.length === 1 && l1[0].account_id === zFirst.id && Number(l1[0].amount) === 20000, "saved: Rs 20,000 for Food on this card");
  const foodLab = await jar(z, food.name).locator(".bj-lab").innerText().then((t) => t.replace(/\s+/g, " "));
  const want = foodSpent > 20000 ? `${rs(foodSpent - 20000)} past its 20,000` : `${rs(20000 - foodSpent)} left of 20,000`;
  check(foodLab.includes(want), `the jar counts only what this card paid (Rs ${foodSpent}): "${foodLab}"`);
  check((await text(z, ".bud-stat")).includes("Rs 80,000 not planned yet"), "the headline follows: " + await text(z, ".bud-stat"));

  console.log("real jars, a new one, and a rename");
  check(await z.locator(".bj:not(.bj-new) rect[stroke-dasharray]").count() === 0, "an unplanned jar is a real, empty jar — only “New jar” is dashed");
  const heights = await z.locator(".bj .bj-glass svg").evaluateAll((els) => [...new Set(els.map((e) => e.getAttribute("height")))]);
  check(heights.length === 1, "every jar is the same height (" + heights.join(", ") + ")");
  const evNames = await z.locator(".bud-sec").first().locator(".bj-n").allTextContents();
  check(evNames.at(-1) === "New jar", "“New jar” sits at the end of Everyday, after " + evNames.at(-2));
  await z.locator(".bud-sec").first().locator(".bj-new").click(); await z.waitForSelector(".sheet.show input");
  await z.locator(".sheet.show input").fill("Test jar"); await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1200);
  const { data: tj } = await admin.from("categories").select("id").eq("couple_id", cid).eq("name", "Test jar");
  check(tj?.length === 1 && await z.locator(".sheet.show .keys").count() === 1, "a new everyday jar is a new category, and its plan sheet opens");
  await z.keyboard.press("Escape"); await z.waitForTimeout(400);
  check(await jar(z, "Test jar").count() === 1, "…and it's on the shelf");
  await jar(z, food.name).click(); await z.waitForSelector(".sheet.show .say-note");
  await z.locator(".sheet.show .say-note", { hasText: "rename" }).click(); await z.locator(".sheet.show .bud-rename input").fill(food.name + " out");
  await z.locator(".sheet.show .bud-rename .pick").click(); await z.waitForTimeout(1200);
  const { data: rn } = await admin.from("categories").select("name").eq("id", food.id).single();
  check(rn?.name === food.name + " out", "a jar can be renamed (it renames the category): " + rn?.name);
  await z.keyboard.press("Escape"); await z.waitForTimeout(300);
  await admin.from("categories").update({ name: food.name }).eq("id", food.id); await z.waitForTimeout(1200);

  console.log("switching cards");
  // another of his cards (found by its exact label, not "the first one that says cash": there are two cashes)
  const other = accts.find((a) => a.id !== zFirst.id && a.owner_id === zId && a.kind !== "cash") || accts.find((a) => a.id !== zFirst.id && a.owner_id === zId) || accts.find((a) => a.id !== zFirst.id);
  const otherTitle = nameOn(other, other.owner_id === zId ? zProf.display_name : hProf.display_name);
  await z.locator(`.bcard:not([aria-current])[aria-label^="${otherTitle}"]`).first().click({ force: true, position: { x: 40, y: 12 } });
  await z.waitForTimeout(1100);
  check((await frontName(z)).startsWith(nameOn(other, other.owner_id === zId ? zProf.display_name : hProf.display_name)), "the tapped card comes to the front: " + await frontName(z));
  check((await text(z, ".bud-sent")).includes("…"), "its own plan: nothing set yet — " + await text(z, ".bud-sent"));
  check(await jar(z, food.name).locator(".bj-add").count() === 1, "and its own jars: Food isn't planned on this one");
  await z.reload(); await z.waitForSelector(".bud .bcard"); await z.waitForTimeout(1500);
  check((await frontName(z)).startsWith(nameOn(other, other.owner_id === zId ? zProf.display_name : hProf.display_name)), "the device remembers the last card");
  await z.locator(`.bcard:not([aria-current])`).filter({ hasText: zFirst.kind === "cash" ? "cash" : zFirst.name }).first().click({ force: true, position: { x: 40, y: 12 } });
  await z.waitForTimeout(1100);

  console.log("Hamna sees the plans, and plans too");
  const hCtx = await browser.newContext({ viewport: { width: 390, height: 844 }, deviceScaleFactor: 2, hasTouch: true, isMobile: true });
  const h = await hCtx.newPage(); watch(h);
  await login(h, "b@duo.test"); await budget(h);
  check((await frontName(h)).startsWith(nameOn(hFirst, hProf.display_name)), "her first view is her own first card: " + await frontName(h));
  await jar(h, groc.name).click(); await h.waitForSelector(".sheet.show");
  check((await h.locator(".sheet.show .save-btn").innerText()).includes("money to plan first") && await h.locator(".sheet.show .save-btn").isDisabled(), "a card with no money to plan can't take a jar yet — the sheet says set it first");
  await h.locator(".sheet.show .say-hint .link-btn").click(); await h.waitForSelector(".sheet.show .keys"); await h.waitForTimeout(300);
  await typeKeys(h, ["2", "0", "00", "0"]); await save(h);
  await jar(h, groc.name).click(); await h.waitForSelector(".sheet.show .keys");
  await typeKeys(h, ["5", "0", "00", "0"]);
  check(await h.locator(".sheet.show .save-btn").isDisabled() && (await text(h, ".sheet.show .bud-warn")).includes("Rs 20,000"), "more than the card has left to plan can't be saved: " + await text(h, ".sheet.show .bud-warn"));
  for (let i = 0; i < 5; i++) await h.locator(".sheet.show .keys button[aria-label='delete the last digit']").click();
  await typeKeys(h, ["5", "0", "00"]); await save(h);
  const { data: hl } = await admin.from("budget_lines").select("account_id").eq("couple_id", cid).eq("category_id", groc.id);
  check(hl?.length === 1 && hl[0].account_id === hFirst.id, "her Groceries plan lands on her card");
  await h.locator(`.bcard:not([aria-current])`).filter({ hasText: zFirst.kind === "cash" ? "cash" : zFirst.name }).first().click({ force: true, position: { x: 40, y: 12 } });
  await h.waitForTimeout(1100);
  check((await text(h, ".bud-sent")).includes("Rs 100,000"), "she sees his card's plan: " + await text(h, ".bud-sent"));

  console.log("a finished month");
  await admin.from("budget_months").insert({ couple_id: cid, account_id: zFirst.id, month: PREV, total: 90000 });
  await admin.from("budget_lines").insert({ couple_id: cid, account_id: zFirst.id, month: PREV, kind: "category", category_id: food.id, goal_id: null, name: food.name, emoji: food.emoji, amount: 15000, moved: 0 });
  await z.waitForTimeout(1500);
  await z.locator(".bud-sent .say-w").first().click(); await z.waitForSelector(".sheet.show .bud-card");
  const monthsListed = await z.locator(".sheet.show .bud-card").allInnerTexts();
  check(monthsListed.some((t) => t.includes(prevName)), "the month list has last month: " + monthsListed.map((t) => t.split("\n")[0]).join(" · "));
  await z.locator(".sheet.show .bud-card", { hasText: prevName }).click(); await z.waitForTimeout(800);
  check(await z.locator(".bud-past").isVisible() && (await text(z, ".bud-sent")).includes(`In ${prevName},`) && (await text(z, ".bud-sent")).includes("had Rs 90,000"), "last month reads as finished: " + await text(z, ".bud-sent"));
  check(await z.locator(".bj-add").count() === 0, "nothing to plan in a finished month");
  await jar(z, food.name).click(); await z.waitForTimeout(300);
  check(await z.locator(".sheet.show .keys").count() === 0, "tapping a jar there opens no sheet");
  await z.screenshot({ path: `${OUT}/phone-past.png`, fullPage: true });
  await z.locator(".bud-past .link-btn").click(); await z.waitForTimeout(600);
  check(!(await z.locator(".bud-past").count()), "back to this month");

  console.log("an expense with no card");
  const { data: noCard } = await admin.from("entries").select("id,happened_at,amount").eq("couple_id", cid).eq("user_id", zId).eq("kind", "expense").is("account_id", null).gte("happened_at", new Date(Date.now() - 40 * 864e5).toISOString());
  const mineNoCard = (noCard || []).filter((e) => dayOf(e.happened_at).startsWith(MONTH.slice(0, 7)));
  if (mineNoCard.length) {
    check(await z.locator("button.bud-untag").isVisible(), `a quiet line says ${mineNoCard.length} of yours ${mineNoCard.length === 1 ? "has" : "have"} no card`);
    await z.locator("button.bud-untag").click(); await z.waitForSelector(".sheet.show .bud-tag");
    const first = z.locator(".sheet.show .bud-tag").first();
    await first.locator(".pick").first().click(); await z.waitForTimeout(900);
    const { data: after } = await admin.from("entries").select("id").eq("couple_id", cid).eq("user_id", zId).not("account_id", "is", null).in("id", mineNoCard.map((e) => e.id));
    after?.forEach((e) => tagged.push(e.id));
    check(after?.length === 1, "one tap puts it on a card");
    await z.keyboard.press("Escape"); await z.waitForTimeout(400);
  } else console.log("  (no untagged expense of his this month — skipped)");

  console.log("big amounts never wrap");
  await z.locator(".bud-sent .say-w").nth(1).click(); await z.waitForSelector(".sheet.show .keys");
  for (let i = 0; i < 8; i++) await z.locator(".sheet.show .keys button[aria-label='delete the last digit']").click();
  await typeKeys(z, ["1", "0", "6", "00", "00", "0"]); await save(z);
  const freeLab = await jar(z, "Not planned").locator(".bj-lab").innerText().then((t) => t.replace(/\s+/g, " "));
  check(/Rs 10\.6M/.test(freeLab), `the jars switch to the short form together: "${freeLab}"`);
  for (const [w, hgt] of [[320, 640], [360, 740], [390, 844], [430, 932]]) {
    await z.setViewportSize({ width: w, height: hgt }); await z.waitForTimeout(500);
    check(await labelsOneLine(z), `${w} px: every jar label stays on one line`);
    check(await noSideScroll(z), `${w} px: no sideways scroll`);
  }
  await z.setViewportSize({ width: 390, height: 844 });
  await z.locator(".bud-sent .say-w").nth(1).click(); await z.waitForSelector(".sheet.show .keys");
  for (let i = 0; i < 9; i++) await z.locator(".sheet.show .keys button[aria-label='delete the last digit']").click();
  await typeKeys(z, ["1", "00", "0", "00"]); await save(z);
  await z.screenshot({ path: `${OUT}/phone.png`, fullPage: true });
  await z.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
  await z.waitForTimeout(300); await z.screenshot({ path: `${OUT}/phone-dark.png`, fullPage: true });
  await z.evaluate(() => { document.documentElement.dataset.theme = "light"; });

  console.log("Spending shows a category's plans added up, read-only, when you tap its line on the slip");
  const { data: mk } = await admin.from("entries").insert({ couple_id: cid, user_id: zId, kind: "expense", amount: 111, category_id: food.id, account_id: zFirst.id, note: "uibudget plan", happened_at: new Date().toISOString() }).select("id").single();
  try {
    await z.goto(BASE + "/spending"); await z.waitForSelector(".slip-ln", { timeout: 20000 }); await calm(z);
    await z.locator(".sp-say .say-w").first().click(); await z.locator(".sp-area .tabs-quiet button", { hasText: "Month" }).click(); await z.locator(".sp-say .say-w").first().click(); await z.waitForTimeout(1600);
    await z.locator(".slip-ln", { hasText: food.name }).first().click(); await z.waitForSelector(".sheet.show .spx-plan", { timeout: 8000 });
    const plan = await text(z, ".sheet.show .spx-plan");
    check(plan.includes(monthName) && plan.includes("of Rs 20,000 planned"), "Spending adds every card's plan for Food: " + plan.slice(0, 120));
    // …and "spent" is the whole month's Food, every card and every day (not only the 1st)
    const { data: fm } = await admin.from("entries").select("amount,happened_at").eq("couple_id", cid).eq("kind", "expense").eq("category_id", food.id).gte("happened_at", new Date(Date.now() - 40 * 864e5).toISOString());
    const foodMonth = (fm || []).filter((e) => dayOf(e.happened_at).startsWith(MONTH.slice(0, 7))).reduce((s2, e) => s2 + Number(e.amount), 0);
    check(plan.includes(`${rs(foodMonth)} of Rs 20,000 planned`), `…and what was spent on Food this month, ${rs(foodMonth)}`);
    check(await z.locator(".sheet.show .spx-plan input").count() === 0 && await z.locator(".sheet.show .spx-plan a[href='/budget']").count() === 1, "nothing to type there — a link to Budget instead");
    await z.keyboard.press("Escape"); await z.waitForTimeout(300);
  } finally { if (mk?.id) await admin.from("entries").delete().eq("id", mk.id); }

  console.log("a laptop: a column of cards");
  const lap = await browser.newContext({ viewport: { width: 1280, height: 860 } });
  const l = await lap.newPage(); watch(l);
  await login(l, "a@duo.test"); await budget(l);
  check(await l.locator(".bud-cards.bud-col").count() === 1, "the cards stand in a column");
  const tops = await l.locator(".bud-col .bcard").evaluateAll((els) => els.map((e) => e.getBoundingClientRect().top));
  check(tops.every((t, i) => i === 0 || t > tops[i - 1] + 40), "one under another, not stacked");
  check(await l.locator(".bud-shelf").first().evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(" ").length) > 3, "a laptop shelf holds more than three jars");
  await jar(l, groc.name).click(); await l.waitForSelector(".sheet.show");
  const fine = await l.evaluate(() => matchMedia("(min-width:900px) and (hover:hover) and (pointer:fine)").matches);
  check((await l.locator(".sheet.show .keys").count() === 0) === fine, "number keys only where there's no mouse and keyboard");
  await l.keyboard.type("6500"); await l.keyboard.press("Enter"); await l.waitForTimeout(1000);
  const { data: l3 } = await admin.from("budget_lines").select("amount").eq("couple_id", cid).eq("account_id", zFirst.id).eq("category_id", groc.id).maybeSingle();
  check(Number(l3?.amount) === 6500, "typed and Enter: Rs 6,500 for Groceries on his card");
  await l.screenshot({ path: `${OUT}/laptop.png`, fullPage: true });
  for (const [w, hgt] of [[1024, 768], [1920, 1080], [2560, 1440]]) {
    await l.setViewportSize({ width: w, height: hgt }); await l.waitForTimeout(500);
    check(await noSideScroll(l), `${w} px: no sideways scroll`);
    check(await labelsOneLine(l), `${w} px: labels on one line`);
  }

  const real = errors.filter((e) => !/favicon|Failed to load resource.*(404|401)|ResizeObserver loop/i.test(e));
  check(!real.length, "no errors in the browser" + (real.length ? ": " + real.slice(0, 3).join(" | ") : ""));
} catch (e) {
  console.error(e); fails++;
} finally {
  await browser.close();
  await restore();
}
console.log(fails ? `\n${fails} FAILED` : "\nall good 🫙");
process.exit(fails ? 1 : 0);
