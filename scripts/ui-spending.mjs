#!/usr/bin/env node
/** Money plan, step 2: the Spending page (one sentence with three words to tap), the four-tab bar with More,
 *  and the "This week" card on Today. Signs in as the seeded couple, adds three marked expenses, and checks every
 *  number on screen against sums worked out here, separately, from the database. Cleans up after itself.
 *  Usage: node scripts/ui-spending.mjs [baseUrl]   (needs the compose stack + `node scripts/seed-demo.mjs`) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/spending", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  if (await page.locator(".nux-layer").count()) { await page.click(".nux-layer"); await page.waitForTimeout(300); }
  if (await page.locator(".sheet.show").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
}
const calm = async (page) => { await page.waitForTimeout(700); for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); } };
const noSideScroll = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const fmt = (n) => "Rs " + Math.round(n).toLocaleString("en-PK");
const MARK = "uispend";

// ---------- who is who, and three marked expenses ----------
const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const { data: hProf } = await admin.from("profiles").select("*").eq("id", hId).single();
const { data: couple } = await admin.from("couples").select("*").eq("id", zProf.couple_id).single();
const tz = couple.timezone || "Asia/Karachi";
const { data: cats } = await admin.from("categories").select("*").eq("couple_id", couple.id);
const { data: accts } = await admin.from("accounts").select("*").eq("couple_id", couple.id);
const catId = (n) => cats.find((c) => c.name === n)?.id;
const zCash = accts.find((a) => a.owner_id === zId && a.kind === "cash" && !a.archived);

const dk = (ts) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
const addDays = (k, n) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const today = dk(Date.now()), wk0 = addDays(today, -((new Date(today + "T00:00:00Z").getUTCDay() + 6) % 7)), wk1 = addDays(wk0, 6);
const lastFri = addDays(wk0, -3);
const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];
const dm = (k) => `${Number(k.slice(8))} ${MONTHS[Number(k.slice(5, 7)) - 1]}`;
const weekLabel = (a, b) => (a.slice(5, 7) === b.slice(5, 7) ? `${Number(a.slice(8))}` : dm(a)) + " – " + dm(b);

async function cleanupRows() { await admin.from("entries").delete().eq("couple_id", couple.id).like("note", MARK + "%"); }
await cleanupRows();
const ins = await admin.from("entries").insert([
  { couple_id: couple.id, user_id: zId, kind: "expense", amount: 1234, category_id: catId("Food"), account_id: zCash?.id || null, note: MARK + " chai", happened_at: new Date().toISOString() },
  { couple_id: couple.id, user_id: hId, kind: "expense", amount: 2345, category_id: catId("Groceries"), account_id: null, note: MARK + " veg", happened_at: new Date().toISOString() },
  { couple_id: couple.id, user_id: zId, kind: "expense", amount: 3456, category_id: catId("Food"), account_id: null, note: MARK + " dinner", happened_at: lastFri + "T12:00:00Z" },
]);
if (ins.error) throw ins.error;

// the same sums, worked out here from the raw rows
const all = [];
for (let from = 0; ; from += 1000) { const { data, error } = await admin.from("entries").select("*").eq("couple_id", couple.id).eq("kind", "expense").order("happened_at").range(from, from + 999); if (error) throw error; all.push(...data); if (data.length < 1000) break; }
const rows = all.map((e) => ({ ...e, k: dk(e.happened_at), amt: Number(e.amount) }));
const sum = (l) => l.reduce((s, x) => s + x.amt, 0);
const between = (a, b, who) => rows.filter((x) => x.k >= a && x.k <= b && (!who || x.user_id === who));
const thisWeek = between(wk0, wk1), lastWeek = between(addDays(wk0, -7), addDays(wk0, -1)), thisMonth = rows.filter((x) => x.k.startsWith(today.slice(0, 7)));
const byCat = {}; thisWeek.forEach((x) => { const id = x.category_id || "other"; byCat[id] = (byCat[id] || 0) + x.amt; });
const topId = Object.keys(byCat).sort((a, b) => byCat[b] - byCat[a])[0], topName = cats.find((c) => c.id === topId)?.name || "Other";
const todayTotal = sum(rows.filter((x) => x.k === today));

const browser = await chromium.launch();
async function cleanup() { await cleanupRows(); await browser.close(); }
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n")[0]); await cleanup(); process.exit(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 8).join("\n")); await cleanup(); process.exit(1); });
const errors = [];
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error") errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`)); };
const say = (page) => page.locator(".sp-say").innerText().then((t) => t.replace(/\s+/g, " ").trim());
const word = (page, i) => page.locator(".sp-say .say-w").nth(i);
const openSpending = async (page) => { await page.goto(BASE + "/spending"); await page.waitForSelector(".sp-say"); await calm(page); };

// ================= Zain on a phone =================
const z = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const zp = await z.newPage(); watch(zp, "zain");
await login(zp, "a@duo.test"); await calm(zp);

console.log("Zain · 390×844 · tab bar and Today");
check((await zp.locator(".tabbar .tab .tl").allTextContents()).join("|") === "Today|Spending|Budget|Feed|More", "the tab bar reads Today · Spending · Budget · Feed · More");
check(await zp.locator(".moved-note").count() === 0, "someone new to Duo is not told that pages moved");
await zp.waitForSelector(".week-tile"); await zp.waitForTimeout(1600); // the count-up settles
const tile = (await zp.locator(".week-tile").innerText()).replace(/\s+/g, " ");
check(tile.includes(fmt(sum(thisWeek))), `Today's "This week" card shows the week's total (${fmt(sum(thisWeek))})`);
check(tile.includes("today " + fmt(todayTotal)), `…and today's total (${fmt(todayTotal)})`);
check(tile.includes(topName), `…and the top category (${topName})`);
check(await zp.locator(".week-tile .wt-bars i").count() === 7 && await zp.locator(".week-tile .wt-bars i.on").count() === 1, "seven day bars, today's marked");
check(await zp.locator(".spent-card").count() === 0, 'the old "Spent together · today" card is gone');
await zp.screenshot({ path: `${OUT}/01_today_390.png` });
await zp.locator(".week-tile .go").click(); await zp.waitForURL("**/spending"); await zp.waitForSelector(".sp-say"); await calm(zp);
check(true, "tapping the card opens Spending");

console.log("Spending · the sentence");
check(await zp.locator(".sp-say .say-w").count() === 3, "the sentence has three words to tap: when, who, spent");
let s = await say(zp);
check(s.startsWith("This week we spent " + fmt(sum(thisWeek)) + "."), `it reads "This week we spent ${fmt(sum(thisWeek))}."`);
check(s.includes(`Most went to`) && s.includes(topName) && s.includes(fmt(byCat[topId])), `…"Most went to ${topName} — ${fmt(byCat[topId])}."`);
check(await zp.locator(".sp-area").count() === 0, "nothing is open until a word is tapped");
check(await zp.evaluate(() => [...document.querySelectorAll(".sp-say .say-g")].every((g) => new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size === 1)), "no amount is split from its full stop across lines");
await zp.screenshot({ path: `${OUT}/02_spending_390.png`, fullPage: true });

console.log("Spending · when");
await word(zp, 0).click(); await zp.waitForSelector(".sp-step");
check((await zp.locator(".sp-area .tabs-quiet button").allTextContents()).join("|") === "Week|Month", "tapping the first word offers Week · Month");
check((await zp.locator(".sp-step span").innerText()).trim() === weekLabel(wk0, wk1), `the arrows sit around "${weekLabel(wk0, wk1)}"`);
check(await zp.locator(".sp-step button").nth(1).isDisabled(), "there is no week after this one");
const tap = await zp.locator(".sp-step button").first().evaluate((b) => { const r = b.getBoundingClientRect(); return Math.min(r.width, r.height); });
check(tap >= 44, `the arrows are big enough to tap (${Math.round(tap)}px)`);
await zp.locator(".sp-step button").first().click(); await zp.waitForTimeout(300);
s = await say(zp);
check(s.startsWith("Last week we spent " + fmt(sum(lastWeek)) + "."), `‹ goes to last week: ${fmt(sum(lastWeek))}`);
check(await word(zp, 0).evaluate((b) => b.classList.contains("on")) && await zp.locator(".sp-step").count() === 1, "the arrows stay open while stepping");
check(await zp.locator(".sp-ents").filter({ hasText: MARK }).count() === 0, "nothing opens by itself");
await zp.locator(".sp-step button").nth(1).click(); await zp.waitForTimeout(300);
check((await say(zp)).startsWith("This week"), "› comes back to this week");
await zp.locator(".sp-area .tabs-quiet button", { hasText: "Month" }).click(); await zp.waitForTimeout(300);
s = await say(zp);
check(s.startsWith("This month we spent " + fmt(sum(thisMonth)) + "."), `Month: "This month we spent ${fmt(sum(thisMonth))}."`);
check(await zp.locator("#trend h4").innerText().then((t) => t.includes("Last 6 months")) && await zp.locator("#trend .sp-colb").count() === 6, "the trend switches to the last 6 months");
await zp.screenshot({ path: `${OUT}/03_month_390.png`, fullPage: true });
await zp.locator(".sp-quiet button", { hasText: "all time" }).click(); await zp.waitForTimeout(300);
s = await say(zp);
check(s.startsWith("Since day one we spent " + fmt(sum(rows)) + "."), `all time: "Since day one we spent ${fmt(sum(rows))}."`);
check(await zp.locator("#trend").count() === 0 && await zp.locator("#days").count() === 0, "all time hides the two bar charts");
await zp.locator(".sp-quiet button", { hasText: "custom dates" }).click(); await zp.waitForSelector(".sp-cal .pick-cal");
const first = zp.locator(".sp-cal .day:not(.other):not(.future)").first();
await first.click(); await zp.waitForTimeout(200); await zp.locator(".sp-cal .day.today-day").click(); await zp.waitForTimeout(300);
s = await say(zp);
check(/^(From 1 \w+ to \d+ \w+|On 1 \w+) we spent/.test(s) && s.includes(fmt(sum(thisMonth))), `custom dates: "${s.split(".")[0]}."`);
check(await noSideScroll(zp), "the calendar fits the phone");
await zp.locator(".sp-area .tabs-quiet button", { hasText: "Week" }).click(); await zp.waitForTimeout(300);
check((await say(zp)).startsWith("This week we spent"), "Week brings it back");

console.log("Spending · who and spent");
await word(zp, 1).click(); await zp.waitForSelector(".sp-area .pick");
check((await zp.locator(".sp-area .pick").allTextContents()).join("|") === `Both 💛|${zProf.display_name}|${hProf.display_name}`, "the second word offers Both · Zain · Hamna");
await zp.locator(".sp-area .pick", { hasText: zProf.display_name }).click(); await zp.waitForTimeout(300);
s = await say(zp);
check(s.startsWith(`This week ${zProf.display_name} spent ${fmt(sum(between(wk0, wk1, zId)))}.`), `just Zain: ${fmt(sum(between(wk0, wk1, zId)))}`);
check(await zp.locator(".sp-delta").count() === 0, "no comparison line for one person — only for the two of you");
check(await zp.locator("#between .split-legend").innerText().then((t) => t.includes(zProf.display_name) && !t.includes(hProf.display_name)), "the ring shows only him");
await zp.locator(".sp-area .pick", { hasText: "Both" }).click();
await word(zp, 2).click(); await zp.waitForSelector(".sp-area .pick");
await zp.locator(".sp-area .pick", { hasText: "Savings" }).click(); await zp.waitForTimeout(300);
s = await say(zp);
check(/^This week we saved Rs /.test(s), `Savings: "${s.split(".")[0]}."`);
check(await zp.locator("#where h4").innerText().then((t) => t.includes("Which jar")), "the cards become jars");
check(await zp.locator("#paid").count() === 0 && await zp.locator("#biggest").count() === 0, "paid-with and biggest-five are spending only");
await zp.locator(".sp-area .pick", { hasText: "Spending" }).click(); await word(zp, 2).click(); await zp.waitForTimeout(300);
check(await zp.locator(".sp-area").count() === 0, "tapping the open word again closes it");

console.log("Spending · categories and charts");
const food = zp.locator(".sp-cat", { hasText: "Food" });
check((await zp.locator(".sp-cat .cc-name").first().innerText()) === topName, `the biggest category comes first (${topName})`);
await food.click(); await zp.waitForSelector(".sp-ents");
const ents = (await zp.locator(".sp-ents").innerText()).replace(/\s+/g, " ");
check(ents.includes(MARK + " chai") && ents.includes(fmt(1234)), "tapping Food opens its entries, with the note and amount");
check(!ents.includes(MARK + " veg"), "…and only Food's");
if (zCash) check(ents.includes("· " + zCash.name), "an entry says what paid for it");
const geo = await zp.evaluate(() => { const c = document.querySelector(".sp-cat.open").getBoundingClientRect(), e = document.querySelector(".sp-ents").getBoundingClientRect(); const below = [...document.querySelectorAll(".sp-cat")].filter((x) => x.getBoundingClientRect().top > c.bottom).map((x) => x.getBoundingClientRect().top); return { gap: e.top - c.bottom, nextRow: below.length ? Math.min(...below) : null, eBottom: e.bottom }; });
check(geo.gap >= 0 && geo.gap < 30 && (geo.nextRow == null || geo.nextRow >= geo.eBottom - 1), "they open right under the tapped card's row, above the next row");
await zp.screenshot({ path: `${OUT}/04_category_open_390.png`, fullPage: true });
await food.click(); await zp.waitForTimeout(200);
check(await zp.locator(".sp-ents").count() === 0, "tapping it again closes them");

check(await zp.locator("#days .sp-colb").count() === 7, "day by day: seven bars for the week");
check(await zp.locator("#days .sp-readout").innerText().then((t) => t.includes("(today)") && t.includes(fmt(todayTotal))), `it starts on today (${fmt(todayTotal)})`);
await zp.locator("#days .sp-colb").first().click(); await zp.waitForTimeout(200);
check(await zp.locator("#days .sp-readout").innerText().then((t) => t.startsWith("Mon " + dm(wk0)) && t.includes(fmt(sum(between(wk0, wk0))))), "tapping Monday's bar reads Monday's total");
check(await zp.locator("#trend .sp-colb").count() === 8 && await zp.locator("#trend .sp-colb.on").count() === 1, "the trend has 8 weeks, one of them on show");
await zp.locator("#trend .sp-colb").nth(6).click(); await zp.waitForTimeout(300);
check((await say(zp)).startsWith("Last week we spent " + fmt(sum(lastWeek))), "tapping the bar before it goes to last week");
check(await zp.locator("#trend .sp-colb.on .v").innerText().then((t) => t.trim().length > 0), "the bar on show carries its number");
await zp.locator("#trend .sp-colb").nth(7).click(); await zp.waitForTimeout(300);
const pays = await zp.locator("#paid .sp-lrow .nm").allTextContents();
check(pays.some((t) => t.includes("Cash")) && pays.filter((t) => t.includes("Cash")).length === 1, "paid with: his cash and her cash are one Cash");
check(pays.at(-1).trim() === "not tagged", '"not tagged" comes last');
const pct = (await zp.locator("#paid .sp-lrow .pct").allTextContents()).map((t) => parseInt(t)), tot = pct.reduce((a, b) => a + b, 0);
check(tot >= 98 && tot <= 102, `the shares add up (${tot}%)`);
const big = (await zp.locator("#biggest .sp-amt").allTextContents()).map((t) => Number(t.replace(/[^\d]/g, "")));
check(big.length >= 1 && big.length <= 5 && big.every((v, i) => i === 0 || v <= big[i - 1]), "biggest five: at most five, largest first");
check(await zp.locator("#between svg").count() === 1 && await zp.locator("#caps").count() === 1, "the who-spent-what ring and soft caps are here now");
const order = await zp.evaluate(() => ["where", "days", "trend", "paid", "biggest", "between", "caps"].map((id) => Math.round(document.getElementById(id).getBoundingClientRect().top)));
check(order.every((v, i) => i === 0 || v > order[i - 1]), "top to bottom: where it went, day by day, trend, paid with, biggest five, the ring, soft caps");
check(await noSideScroll(zp), "no sideways scroll");

console.log("More");
await zp.locator("#moreTab").click(); await zp.waitForSelector(".more-sheet.show"); await zp.waitForTimeout(450);
check((await zp.locator(".more-sheet .tile .n").allTextContents()).join("|") === "Goals|Memories|Corkboard|Her cycle|Calendars|Us", "More holds Goals · Memories · Corkboard · Her cycle · Calendars · Us");
check(await zp.locator("#moreTab.active").count() === 1 && await zp.locator(".tabbar .tab.active").count() === 1, "More is the one lit tab while its sheet is open");
await zp.screenshot({ path: `${OUT}/05_more_390.png` });
await zp.locator(".more-sheet .tile", { hasText: "Us" }).click(); await zp.waitForURL("**/us"); await calm(zp);
check(await zp.locator(".more-sheet.show").count() === 0 && await zp.locator("#moreTab.active").count() === 1, "on Us the sheet is closed and More stays lit");
const usText = await zp.locator("main").innerText();
check(await zp.locator("main .cat-grid, main .cap-row, main .us-filters, main #caps").count() === 0 && !usText.includes("Soft caps 🌿") && usText.includes("Our story") && usText.includes("The recap card") && await zp.locator("#settings").count() === 1, "Us keeps the story, recap and settings; the money picture and caps have moved");
await zp.locator(".us-sec-hint a").click(); await zp.waitForURL("**/spending");
check(true, "Us points to Spending");
await zp.locator("#moreTab").click(); await zp.waitForSelector(".more-sheet.show"); await zp.keyboard.press("Escape"); await zp.waitForTimeout(400);
check(await zp.locator(".more-sheet.show").count() === 0, "Escape closes More");

await zp.locator(".mobilebar .wordmark").click(); await zp.waitForURL("**/today");
check(true, 'tapping "duo 💛" at the top goes to Today');
await openSpending(zp);

console.log("the one-time note");
await zp.evaluate(() => localStorage.removeItem("duo-tabs-v1")); // as if this phone last saw the old eight-tab bar
await zp.reload(); await zp.waitForSelector(".moved-note"); await zp.waitForSelector(".sp-cat"); await zp.waitForTimeout(600);
const note = (await zp.locator(".moved-note").innerText()).replace(/\s+/g, " ");
check(note.includes("Goals, Memories, Corkboard, Her cycle, Calendars and Us now live under More"), "someone who knew the old bar is told what moved: " + note);
const clear = await zp.evaluate(() => { const n = document.querySelector(".moved-note").getBoundingClientRect(), f = document.querySelector("#fab").getBoundingClientRect(), t = document.querySelector(".tabbar").getBoundingClientRect(); return n.right <= f.left && n.bottom <= t.top; });
check(clear, "the note sits above the bar, clear of the ＋");
await zp.screenshot({ path: `${OUT}/06_moved_note_390.png` });
await zp.locator(".moved-note").click(); await zp.waitForTimeout(200);
await zp.reload(); await zp.waitForSelector(".sp-say"); await zp.waitForTimeout(500);
check(await zp.locator(".moved-note").count() === 0, "once tapped it never comes back");

// ---------- dark, and four phone sizes ----------
await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await word(zp, 0).click(); await zp.waitForTimeout(400);
await zp.screenshot({ path: `${OUT}/07_dark_390.png`, fullPage: true });
await zp.evaluate(() => { document.documentElement.dataset.theme = "light"; });
console.log("phone sizes");
for (const [w, h] of [[320, 568], [360, 740], [430, 932]]) {
  await zp.setViewportSize({ width: w, height: h });
  await openSpending(zp); await word(zp, 0).click(); await zp.waitForSelector(".sp-step");
  const labels = await zp.evaluate(() => [...document.querySelectorAll(".tabbar .tab .tl")].every((t) => t.getBoundingClientRect().width > 0 && t.scrollWidth <= t.parentElement.getBoundingClientRect().width + 1));
  check(await noSideScroll(zp) && labels, `${w}×${h}: Spending fits, and all five tabs keep their names`);
  check(await zp.evaluate(() => [...document.querySelectorAll(".sp-say .say-g")].every((g) => new Set([...g.getClientRects()].map((r) => Math.round(r.top))).size === 1)), `${w}×${h}: no amount split across lines`);
  await zp.locator(".sp-area .tabs-quiet button", { hasText: "Month" }).click(); await zp.waitForTimeout(250);
  check(await noSideScroll(zp), `${w}×${h}: a month of day bars fits`);
  if (w === 320) await zp.screenshot({ path: `${OUT}/08_spending_320.png`, fullPage: true });
  await zp.goto(BASE + "/today"); await zp.waitForSelector(".week-tile"); await calm(zp);
  check(await noSideScroll(zp), `${w}×${h}: Today fits with the week card`);
}
await z.close();

// ================= Hamna on a laptop =================
console.log("Hamna · 1280×800");
const hc = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const hp = await hc.newPage(); watch(hp, "hamna");
await login(hp, "b@duo.test"); await calm(hp);
check((await hp.locator(".side .nav-group").allTextContents()).join("|") === "Money|Us", "the sidebar is grouped: Money, Us");
check((await hp.locator(".side .navitem").allTextContents()).map((t) => t.replace(/^\P{L}+/u, "")).join("|") === "Today|Spending|Budget|Our feed|Goals|Memories|Corkboard|Her cycle|Calendars|Us", "…Today, then Spending and Budget, then the rest");
check(!(await hp.locator(".tabbar").isVisible()), "no tab bar on a laptop");
const lines = await hp.evaluate(() => [...document.querySelectorAll(".side .navitem, .side .wordmark, .side-foot .anniv a, a.td-add")].map((a) => getComputedStyle(a).textDecorationLine));
check(lines.length >= 11 && lines.every((l) => l === "none"), "sidebar rows, the wordmark and the add-a-date pill carry no link underline");
await hp.goto(BASE + "/goals"); await hp.waitForSelector(".side .wordmark"); await calm(hp);
await hp.locator(".side .wordmark").click(); await hp.waitForURL("**/today");
check(await hp.locator(".side .navitem.active").innerText().then((t) => t.includes("Today")), 'clicking "duo 💛" in the sidebar goes to Today');
await hp.waitForSelector(".week-tile");
await hp.screenshot({ path: `${OUT}/09_today_1280.png` });
await openSpending(hp);
s = await say(hp);
check(s.startsWith("This week we spent " + fmt(sum(thisWeek)) + "."), "she sees the same sentence and total");
const cols = await hp.evaluate(() => { const a = document.querySelector(".sp-say-card").getBoundingClientRect(), b = document.querySelector("#days").getBoundingClientRect(); return b.left > a.right - 1 && Math.abs(a.top - b.top) < 4; });
check(cols, "two columns: the sentence on the left, the charts on the right");
await word(hp, 1).click(); await hp.waitForSelector(".sp-area .pick");
await hp.locator(".sp-area .pick", { hasText: hProf.display_name }).click(); await hp.waitForTimeout(300);
const hl = await hp.evaluate(() => ({ on: [...document.querySelectorAll(".sp-say .say-w")].map((b) => b.classList.contains("on")), focus: document.activeElement?.className || "" }));
check(hl.on.join() === "false,true,false" && hl.focus.includes("pick"), "after a choice the highlight stays on the word she changed, and focus stays where she clicked");
check((await say(hp)).startsWith(`This week ${hProf.display_name} spent ${fmt(sum(between(wk0, wk1, hId)))}.`), `just Hamna: ${fmt(sum(between(wk0, wk1, hId)))}`);
await hp.locator(".sp-area .pick", { hasText: "Both" }).click();
await hp.locator("#trend .sp-colb").nth(6).focus(); await hp.keyboard.press("Enter"); await hp.waitForTimeout(300);
check((await say(hp)).startsWith("Last week we spent"), "the bars work from the keyboard");
await hp.locator("#trend .sp-colb").nth(7).click(); await hp.waitForTimeout(200);
await hp.locator(".sp-cat", { hasText: "Food" }).click(); await hp.waitForSelector(".sp-ents");
await hp.screenshot({ path: `${OUT}/10_spending_1280.png`, fullPage: true });
await hp.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await hp.waitForTimeout(300);
await hp.screenshot({ path: `${OUT}/11_spending_dark_1280.png`, fullPage: true });
check(await noSideScroll(hp), "no sideways scroll on the laptop");
await hc.close();

await cleanup();
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + real.slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
