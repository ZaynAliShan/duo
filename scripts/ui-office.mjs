#!/usr/bin/env node
/** Money plan, step 3: the Office ledger. Signs in as the seeded couple, switches office on from settings, adds an item
 *  from the ＋ sheet (with paisa), brings in a made-up sheet (a day for the undated rows, a card for all of them),
 *  checks the graph ↔ day link, Misc. folding, editing, removing, moving to General and back, taking the import out,
 *  the CSV download, that household numbers never move, Hamna's read-only view and the laptop quick-add.
 *  The couple's own office rows (Zain's real ones since 6 Dec) are kept aside and put back exactly; every made-up row
 *  is removed and both switches are put back as they were.
 *  Usage: node scripts/ui-office.mjs [baseUrl]   (needs the compose stack + `node scripts/seed-demo.mjs`) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { navFor } from "./lib/nav-expect.mjs";
import { mkdirSync, writeFileSync, readFileSync, existsSync, unlinkSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/office", import.meta.url).pathname;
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
const gotIt = async (page) => { if (await page.locator(".moved-note").count()) { await page.locator(".moved-note").click(); await page.waitForTimeout(200); } };
const noSideScroll = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const fmt = (n) => "Rs " + Math.round(n).toLocaleString("en-PK");
const say = (page) => page.locator(".sp-say").first().innerText().then((t) => t.replace(/\s+/g, " ").trim());
const dayLbl = (k) => new Date(k + "T12:00:00Z").toLocaleDateString("en-GB", { weekday: "short", day: "numeric", month: "short", timeZone: "UTC" }).replace(",", "");
const closeSheet = async (p) => { if (await p.locator(".sheet.show").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(400); } };
async function openDay(p, k) { await closeSheet(p); await p.locator(`#days .of-bar[aria-label^="${dayLbl(k)}:"]`).click(); await p.waitForSelector(".sheet.show .of-panel"); await p.waitForTimeout(350); }
async function openLine(p, text) { await closeSheet(p); await p.locator(".slip-ln", { hasText: text }).first().click(); await p.waitForSelector(".sheet.show.ofx-sheet"); await p.waitForTimeout(350); }

// ---------- the seeded couple ----------
const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const { data: hProf } = await admin.from("profiles").select("*").eq("id", hId).single();
const { data: couple } = await admin.from("couples").select("*").eq("id", zProf.couple_id).single();
const tz = couple.timezone || "Asia/Karachi";
const { data: accts } = await admin.from("accounts").select("*").eq("couple_id", couple.id);
const zCash = accts.find((a) => a.owner_id === zId && a.kind === "cash" && !a.archived);
const dk = (ts) => new Intl.DateTimeFormat("en-CA", { timeZone: tz, year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date(ts));
const addDays = (k, n) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const today = dk(Date.now()), month = today.slice(0, 7);
const usDate = (k) => `${Number(k.slice(5, 7))}/${Number(k.slice(8))}/${k.slice(0, 4)}`;
const D1 = addDays(today, -3), D2 = addDays(today, -1), FUT = addDays(today, 15);

// The test couple holds Zain's real office rows since 6 Dec (moved there at his request). This suite needs an empty
// office, so it keeps the couple's rows aside — with a copy on disk in case a run dies hard — runs, and puts them back
// exactly (same ids, imports, ↻ marks and both office switches) at the end, also after a crash. (Before 6 Dec evening
// it deleted them for good.)
const KEEP = `${OUT}/kept-office-rows.json`;
const all = async (t) => { const out = []; for (let i = 0; ; i += 1000) { const { data, error } = await admin.from(t).select("*").eq("couple_id", couple.id).range(i, i + 999); if (error) throw error; out.push(...data); if (data.length < 1000) return out; } };
async function putBack(k) {
  if (!k) return;
  for (const [id, on] of Object.entries(k.officeOn || {})) await admin.from("profiles").update({ office_on: on }).eq("id", id);
  if (k.imports.length) { const { error } = await admin.from("office_imports").upsert(k.imports); if (error) throw error; }
  for (let i = 0; i < k.expenses.length; i += 500) { const { error } = await admin.from("office_expenses").upsert(k.expenses.slice(i, i + 500)); if (error) throw error; }
  if (k.regulars.length) { const { error } = await admin.from("office_regulars").upsert(k.regulars, { onConflict: "couple_id,name_key" }); if (error) throw error; }
}
if (existsSync(KEEP)) { // an earlier run died before putting them back
  console.log("  (putting back the office rows an earlier run kept aside)");
  await putBack(JSON.parse(readFileSync(KEEP, "utf8"))); unlinkSync(KEEP);
}
const kept = { imports: await all("office_imports"), expenses: await all("office_expenses"), regulars: await all("office_regulars"),
  officeOn: { [zId]: !!zProf.office_on, [hId]: !!hProf.office_on } };
writeFileSync(KEEP, JSON.stringify(kept));
let putBackDone = false;
async function restoreKept() {
  if (putBackDone) return; putBackDone = true;
  await cleanup(); // whatever this run made
  await putBack(kept); unlinkSync(KEEP);
  console.log(`  (the couple's ${kept.expenses.length} office rows, ${kept.imports.length} imports and ${kept.regulars.length} ↻ marks are back as they were)`);
}

async function cleanup() {
  await admin.from("office_regulars").delete().eq("couple_id", couple.id);
  await admin.from("office_imports").delete().eq("couple_id", couple.id);
  await admin.from("office_expenses").delete().eq("couple_id", couple.id);
  await admin.from("entries").delete().eq("couple_id", couple.id).like("note", "uioffice%");
  { const { data: fcs } = await admin.from("accounts").select("id").eq("couple_id", couple.id).eq("name", "uioffice Card"); // decision 26's made-up card
    if (fcs?.length) { await admin.from("statements").delete().in("account_id", fcs.map((a) => a.id)); await admin.from("accounts").delete().in("id", fcs.map((a) => a.id)); } }
  await admin.from("profiles").update({ office_on: false }).in("id", [zId, hId]);
}
await cleanup();
// a made-up sheet in the shape Google Sheets exports: a label column, the item, PKR, USD, the date; one row undated, one dated ahead; a total row
const FIX = `${OUT}/made-up-office-sheet.csv`;
writeFileSync(FIX, [
  "Kind,Breakdown,Total (PKR),Total USD,Date",
  `Office,uioffice Desk lamp,1250,4.49,${usDate(D1)}`,
  `Office,Misc.,1.25,0.01,${usDate(D1)}`,
  `Office,Misc.,2.50,0.01,${usDate(D1)}`,
  `Office,"uioffice Paper, pens",880.50,3.16,${usDate(D2)}`,
  "Office,uioffice Door lock,3550,12.7,",
  `Office,uioffice Chair,9000,32,${usDate(FUT)}`,
  "Grand total,,14684.25,0,",
].join("\n") + "\n");
// a day-first CSV whose dates read both ways (4/12/2025: 4 Dec or 12 Apr?)
const AMB = `${OUT}/made-up-day-first.csv`;
writeFileSync(AMB, "Date,Item,Amount\n4/12/2025,uioffice Rent,100\n3/11/2025,uioffice Tea,5\n");
const entriesSum = async () => { const { data } = await admin.from("entries").select("amount").eq("couple_id", couple.id).eq("kind", "expense"); return data.reduce((s, x) => s + Number(x.amount), 0); };
const householdBefore = await entriesSum();

const browser = await chromium.launch();
async function finish() { await restoreKept(); await browser.close(); }
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n").slice(0, 6).join("\n")); await finish(); process.exit(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 8).join("\n")); await finish(); process.exit(1); });
const errors = [];
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error") errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`)); };

// ================= Zain on a phone =================
const z = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2, acceptDownloads: true });
const zp = await z.newPage(); watch(zp, "zain");
await login(zp, "a@duo.test"); await calm(zp);

console.log("Zain · 390×844 · switching office on");
// the bar before and after the switch, from the app's own rules and today's data (with a wallet in the bar,
// Office joins More instead of taking a tab)
const navBefore = await navFor(admin, zId), navAfter = await navFor(admin, zId, { me: { office_on: true } });
const movedOut = navBefore.bar.filter((t) => t !== "More" && !navAfter.bar.includes(t)).map((t) => navBefore.pages.find((p) => p.tab === t).label);
check((await zp.locator(".tabbar .tab .tl").allTextContents()).join("|") === navBefore.bar.join("|") && await zp.locator(".navitem[data-pane='office']").count() === 0,
  `before: ${navBefore.bar.join(" · ")}, no Office anywhere`);
await zp.goto(BASE + "/us#settings"); await zp.waitForSelector("#office-switch"); await calm(zp);
await zp.locator("#office-switch .us-tg").click();
await zp.waitForSelector(".navitem[data-pane='office']", { state: "attached" }); await zp.waitForTimeout(400);
check((await zp.locator(".tabbar .tab .tl").allTextContents()).join("|") === navAfter.bar.join("|"), `after the switch: ${navAfter.bar.join(" · ")}`);
if (movedOut.length) {
  await zp.waitForSelector(".moved-note");
  const note = await zp.locator(".moved-note").innerText(); check(note.includes(`${movedOut.join(" and ")} now ${movedOut.length === 1 ? "lives" : "live"} under More`), `a one-time note says ${movedOut.join(" and ")} moved under More: ` + note.replace(/\s+/g, " "));
} else { await zp.waitForTimeout(600); check(await zp.locator(".moved-note").count() === 0, "nothing left the bar, so there is no “moved under More” note"); }
await gotIt(zp);
if (navAfter.bar.includes("Office")) await zp.locator(".tabbar .tab[data-pane='office']").click();
else { await zp.locator("#moreTab").click(); await zp.waitForSelector(".more-sheet.show"); await zp.locator(".more-sheet .tile", { hasText: "Office" }).click(); }
await zp.waitForURL("**/office"); await zp.waitForSelector(".of-page"); await calm(zp);
check((await say(zp)).startsWith("This month the office has cost nothing yet."), "an empty month says so in the sentence");
check(await zp.locator(".slip-none").count() === 1 && await zp.locator("#days").count() === 0 && await zp.locator(".ofx-first .link-btn", { hasText: "add the first one" }).count() === 1, "an empty month: the slip says nothing yet, no Day by day, and “add the first one”");

console.log("the ＋ sheet's Office tab");
await zp.click("#fab"); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(500);
check((await zp.locator(".sheet.show .tabs-quiet button").allTextContents()).join("|") === "General|Office|Moment", "tabs read General · Office · Moment");
check((await zp.locator(".sheet.show .tabs-quiet button.active").innerText()) === "Office", "on the Office page the ＋ opens on Office");
check(await zp.locator(".sheet.show .keys button", { hasText: /^\.$/ }).count() === 1, "its keys have a decimal point");
for (const k of ["4", "5", "0", ".", "5"]) await zp.locator(".sheet.show .keys button", { hasText: k === "." ? /^\.$/ : new RegExp(`^${k}$`) }).click();
check((await zp.locator(".sheet.show .say").innerText()).includes("Rs 450.5"), "the amount keeps its paisa: Rs 450.5");
check((await zp.locator(".sheet.show .save-btn").innerText()).includes("what was it?"), "the button asks what it was");
await zp.locator(".sheet.show .save-btn").click(); await zp.waitForSelector(".sheet.show .find-field input");
check((await zp.locator(".sheet.show .find-empty").innerText()).includes("next time it'll be a tap away"), "with nothing logged yet, the item box says next time it'll be a tap away");
await zp.locator(".sheet.show .find-field input").fill("uioffice Printer paper");
check((await zp.locator(".sheet.show .find-i.new").innerText()).replace(/\s+/g, " ").includes("new item: uioffice Printer paper"), "typing offers it as a new item");
await zp.keyboard.press("Enter"); await zp.waitForTimeout(200);
check((await zp.locator(".sheet.show .say").innerText()).replace(/\s+/g, " ").includes("for uioffice Printer paper,"), "the item takes its place in the sentence");
await zp.screenshot({ path: `${OUT}/01_sheet_office_390.png` });
await zp.locator(".sheet.show .save-btn").click(); await zp.waitForTimeout(900);
check(zp.url().endsWith("/office") && await zp.locator(".sheet.show").count() === 0, "saved, and you stay on Office");
const { data: r1 } = await admin.from("office_expenses").select("*").eq("couple_id", couple.id);
check(r1.length === 1 && Number(r1[0].amount) === 450.5 && r1[0].spent_on === today && r1[0].user_id === zId, "it is stored as Rs 450.50 for today, in Zain's name");
check((await say(zp)).startsWith(`This month the office cost ${fmt(450.5)} — 1 item.`), "the sentence adds it up");
check(await zp.locator("#days .of-bar").count() === 1 && (await zp.locator(".slip-ln").first().innerText()).includes("uioffice Printer paper"), "one day in Day by day, and the item is on the slip");

console.log("bringing in a sheet");
await zp.locator(".of-links a", { hasText: "bring in a sheet" }).click(); await zp.waitForURL("**/office/import"); await calm(zp);
// dates that read both ways: it asks, and nothing comes in until you say
await zp.setInputFiles("input[type=file]", AMB); await zp.waitForSelector(".of-checks");
const ask = (await zp.locator(".of-order").innerText()).replace(/\s+/g, " ");
check(ask.includes("dates like 4/12/2025") && ask.includes("4 Dec — day first") && ask.includes("12 Apr — month first"), "a CSV whose dates read both ways asks: 4/12/2025 — 4 Dec or 12 Apr?");
check(await zp.locator(".of-bring .save-btn").isDisabled() && (await zp.locator(".of-bring .save-btn").innerText()).includes("say which way your dates go"), "…and the button waits for the answer");
await zp.locator(".of-order .pick", { hasText: "day first" }).click(); await zp.waitForTimeout(200);
const pv = (await zp.locator(".of-preview").innerText()).replace(/\s+/g, " ");
check(pv.includes("4 Dec") && pv.includes("3 Nov") && !pv.includes("Apr") && !(await zp.locator(".of-bring .save-btn").isDisabled()), "day first: 4 Dec and 3 Nov, and the button is ready");
await zp.screenshot({ path: `${OUT}/02a_date_question_390.png`, fullPage: true });
await zp.setInputFiles("input[type=file]", FIX); await zp.waitForSelector(".of-checks"); await zp.waitForTimeout(200);
if (await zp.locator(".of-order.ask").count()) await zp.locator(".of-order .pick", { hasText: "month first" }).click(); // this made-up sheet is month-first
let s = await say(zp);
check(s.startsWith("4 items from made-up-office-sheet.csv"), `before a day is picked it counts only the dated rows: "${s.split(",")[0]}"`);
check(s.includes("1 has no date and 1 is dated") && s.includes("which day?"), "it names the row with no date and the one dated ahead, and asks which day");
const checks = (await zp.locator(".of-checks").innerText()).replace(/\s+/g, " ");
check(checks.includes("Read 6 items") && checks.includes("“Breakdown”") && checks.includes("“Total (PKR)”") && checks.includes("“Date”"), "it says which columns it read");
check(checks.includes("“Kind” and “Total USD” columns") && checks.includes("the total row"), "…and what it left out (the label and USD columns, the total row)");
check(checks.includes("Matches the sheet's own total"), "…and that the sheet's own total agrees");
check(checks.includes("None of these are in Duo already"), "…and that nothing is a repeat");
check(await zp.locator("#fab").count() === 0, "no round ＋ while bringing in a sheet — its button is the only coloured one");
check(await zp.locator(".of-bring .save-btn").isDisabled() && (await zp.locator(".of-bring .save-btn").innerText()).includes("2 items still need a day"), "the one button waits: 2 items still need a day");
await zp.screenshot({ path: `${OUT}/02_import_390.png`, fullPage: true });
await zp.locator(".sp-say .say-w", { hasText: "which day?" }).click();
await zp.locator(".sp-area .pick", { hasText: "today" }).click(); await zp.waitForTimeout(200);
await zp.locator(".sp-say .say-w").nth(1).click(); await zp.locator(".sp-area .pick", { hasText: "Cash" }).click(); await zp.waitForTimeout(200);
s = await say(zp);
check(s.startsWith("6 items from made-up-office-sheet.csv, Rs 14,684 in all.") && s.includes("Paid with 💵 Cash"), `with a day and a card: "${s.slice(0, 70)}…"`);
await zp.locator(".of-bring .save-btn").click(); await zp.waitForURL(/\/office/); await zp.waitForSelector(".sheet.show .of-panel"); await zp.waitForTimeout(600);
check(true, "after bringing it in, the day it landed on opens");
const { data: imp } = await admin.from("office_imports").select("*").eq("couple_id", couple.id);
const { data: r2 } = await admin.from("office_expenses").select("*").eq("couple_id", couple.id).not("import_id", "is", null);
check(imp.length === 1 && imp[0].row_count === 6 && r2.length === 6, "one import of 6 rows, all in one go");
check(r2.every((x) => x.account_id === zCash.id), "every row is paid with Cash");
check(r2.filter((x) => x.spent_on === today).map((x) => x.item).sort().join("|") === "uioffice Chair|uioffice Door lock", "the undated and the dated-ahead rows landed on the day picked");
check(r2.some((x) => Number(x.amount) === 880.5 && x.item === "uioffice Paper, pens"), "paisa and commas inside an item survive");

console.log("type to find, in the ＋ sheet");
await closeSheet(zp);
await zp.click("#fab"); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(400);
await zp.locator(".sheet.show .keys button", { hasText: /^9$/ }).click(); await zp.locator(".sheet.show .save-btn").click(); await zp.waitForSelector(".sheet.show .find-box");
check((await zp.locator(".sheet.show .find-lbl").innerText()).toLowerCase() === "recent" && await zp.locator(".sheet.show .find-i").count() === 3, "before typing: the 3 most recent items, under “recent”");
await zp.locator(".sheet.show .find-field input").fill("desk");
const found = await zp.locator(".sheet.show .find-i").allInnerTexts();
check(found.length === 2 && found[0].includes("uioffice Desk lamp") && found[1].includes("new item: desk") && await zp.locator(".sheet.show .find-i mark").first().innerText() === "Desk", "typing “desk” finds “uioffice Desk lamp” (letters marked) and offers “desk” as new");
await zp.locator(".sheet.show .find-i").first().click(); await zp.waitForTimeout(200);
check((await zp.locator(".sheet.show .say").innerText()).replace(/\s+/g, " ").includes("for uioffice Desk lamp,"), "tapping it puts it in the sentence");
await zp.screenshot({ path: `${OUT}/02b_type_to_find_390.png` });
await zp.keyboard.press("Escape"); await zp.waitForTimeout(400);

console.log("the page: the slip, the cards, Misc.");
await closeSheet(zp);
const daysInMonth = [...new Set([today, D1, D2].filter((k) => k.startsWith(month)))];
check(await zp.locator("#days .of-bar").count() === daysInMonth.length, `Day by day has a bar for each day with items this month (${daysInMonth.length}), and none for empty days`);
const slipText = (await zp.locator(".slip").innerText()).replace(/\s+/g, " ");
const { data: mRows } = await admin.from("office_expenses").select("amount").eq("couple_id", couple.id).gte("spent_on", month + "-01");
check(slipText.includes("TOTAL") && slipText.includes(fmt(mRows.reduce((t, x) => t + Number(x.amount), 0))), "the slip's TOTAL is the month's total");
check(slipText.includes("PAID WITH") && await zp.locator(".slip .stamp").count() >= 1, "…and it stamps what paid");
const lines = await zp.locator(".slip-ln .am").allTextContents(), nums = lines.map((t) => Number(t.replace(/[^\d.]/g, "")));
check(nums.every((v, i) => i === 0 || v <= nums[i - 1]), "one line per item, biggest first");
check(await zp.locator("#regular").count() === 1 && await zp.locator("#months .spx-tb button").count() === 6 && await zp.locator("#biggest .ofx-br").count() >= 1, "the cards: Regular bills, Last 6 months, Day by day, Biggest five");
check(await zp.locator("#fab").count() === 1, "the ＋ is there on Office");
if (D1.startsWith(month)) {
  check((await zp.locator(".slip-ln", { hasText: "Misc." }).innerText()).includes("Misc. × 2"), "the two Misc. rows are one line: “Misc. × 2”");
  await openDay(zp, D1);
  const panel = (await zp.locator(".sheet.show .of-panel").innerText()).replace(/\s+/g, " ");
  check((await zp.locator(".sheet.show .spx-sh-big").innerText()).includes(fmt(1253.75)) && (await zp.locator(".sheet.show .spx-sh-big").innerText()).includes("3 items"), "tapping a day's bar opens that day: its total and count");
  check(panel.includes("uioffice Desk lamp 1,250") && (panel.match(/Misc/g) || []).length === 2, "…a name and a number per item, each Misc. on its own line");
  await zp.screenshot({ path: `${OUT}/03_office_day_390.png` });
  await closeSheet(zp);
}
await zp.screenshot({ path: `${OUT}/03b_office_390.png`, fullPage: true });

console.log("↻ regular bills: Duo's guess, your correction");
await openLine(zp, "uioffice Door lock");
check((await zp.locator(".sheet.show .ofx-note").innerText()).includes("A one-off"), "a new item is a one-off — Duo hasn't seen it in 2 of the last 3 months");
await zp.locator(".sheet.show .ofx-marks .ghost-btn", { hasText: "comes every month" }).click(); await zp.waitForTimeout(1200);
const { data: reg1 } = await admin.from("office_regulars").select("*").eq("couple_id", couple.id);
check(reg1.length === 1 && reg1[0].name_key === "uioffice door lock" && reg1[0].regular === true && reg1[0].set_by === zId, "“↻ this comes every month” is kept, by its name");
check((await zp.locator(".sheet.show .ofx-note").innerText()).includes("you marked it as coming every month"), "…and the sheet says you marked it");
await closeSheet(zp);
check((await zp.locator(".slip-ln", { hasText: "uioffice Door lock" }).innerText()).includes("↻") && (await zp.locator("#regular .td-big").innerText()).startsWith("1 of 1"), "the slip marks it ↻, and Regular bills reads 1 of 1 paid");
await openLine(zp, "uioffice Door lock");
await zp.locator(".sheet.show .ofx-marks .link-btn", { hasText: "back to Duo's guess" }).click(); await zp.waitForTimeout(1200);
const { data: reg2 } = await admin.from("office_regulars").select("*").eq("couple_id", couple.id);
check(!reg2.length && (await zp.locator(".sheet.show .ofx-note").innerText()).includes("A one-off"), "“back to Duo's guess” forgets the correction");
await closeSheet(zp);
// Duo's own guess: the same bill, its month in its name, in 2 of the 3 months before
const m1 = addDays(month + "-01", -1).slice(0, 7), m2 = addDays(m1 + "-01", -1).slice(0, 7), mn = (m) => new Date(m + "-01T12:00:00Z").toLocaleString("en-GB", { month: "long", timeZone: "UTC" });
await admin.from("office_expenses").insert([m2, m1].map((m) => ({ couple_id: couple.id, user_id: zId, item: `uioffice Rent ${mn(m)}`, amount: 30000, spent_on: m + "-03" })));
await zp.reload(); await zp.waitForSelector("#regular"); await calm(zp); await zp.waitForTimeout(800);
const regTxt = (await zp.locator("#regular").innerText()).replace(/\s+/g, " ");
check(regTxt.includes("uioffice Rent") && regTxt.includes("usually ~3rd") && regTxt.includes("30,000"), "an item in 2 of the last 3 months — spelled with its month — is a regular bill still to come: “usually ~3rd · ~30,000”");
await zp.locator("#regular .ofx-chk.no", { hasText: "uioffice Rent" }).scrollIntoViewIfNeeded(); await zp.waitForTimeout(400);
await zp.locator("#regular .ofx-chk.no", { hasText: "uioffice Rent" }).click({ force: true }); await zp.waitForSelector(".sheet.show.ofx-sheet"); await zp.waitForTimeout(300);
check((await zp.locator(".sheet.show .ofx-note").innerText()).includes("Duo's guess: it came in 2 of the last 3 months") && (await zp.locator(".sheet.show .spx-sh-big").innerText()).includes("not yet"), "its sheet says it's Duo's guess, and not yet this month");
await zp.locator(".sheet.show .ofx-marks .ghost-btn", { hasText: "not a regular bill" }).click(); await zp.waitForTimeout(1200);
check((await zp.locator("#regular").innerText()).includes("uioffice Rent") === false, "“not a regular bill” takes it off the list");
await closeSheet(zp);
await admin.from("office_regulars").delete().eq("couple_id", couple.id);
await admin.from("office_expenses").delete().eq("couple_id", couple.id).like("item", "uioffice Rent %");

console.log("editing, removing, moving");
await zp.reload(); await zp.waitForSelector(".slip-ln"); await calm(zp);
await openDay(zp, today);
await zp.locator(".sheet.show .of-panel .of-it", { hasText: "Door lock" }).click(); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(400);
check((await zp.locator(".sheet.show .c-title").innerText()).includes("Edit this office item"), "tapping your item opens it in the same sentence");
await zp.locator(".sheet.show .say-w").first().click();
for (let i = 0; i < 4; i++) await zp.locator(".sheet.show .keys button[aria-label='delete the last digit']").click();
for (const k of ["3", "6", "0", "0"]) await zp.locator(".sheet.show .keys button", { hasText: new RegExp(`^${k}$`) }).click();
await zp.locator(".sheet.show .save-btn").click(); await zp.waitForTimeout(800);
check((await zp.locator(".slip-ln", { hasText: "Door lock" }).innerText()).includes("3,600"), "the change shows at once, on the slip");
await openDay(zp, today);
await zp.locator(".sheet.show .of-panel .of-it", { hasText: "Printer paper" }).click(); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(300);
await zp.locator(".sheet.show .g-del", { hasText: "remove" }).click();
check((await zp.locator(".sheet.show .g-del").first().innerText()).includes("tap again"), "removing takes two taps");
await zp.locator(".sheet.show .g-del").first().click();
const gone = await zp.waitForFunction(() => !document.querySelector(".slip").innerText.includes("Printer paper"), null, { timeout: 5000 }).then(() => true, () => false);
const { data: pp } = await admin.from("office_expenses").select("id").eq("couple_id", couple.id).eq("item", "uioffice Printer paper");
check(gone && !pp.length, "…and then it's gone, from the page and the database");
// decision 26 (7 Dec): an office item a bank statement added has no edit here either, as on the Wallet — made up on a
// made-up card of its own (no balance kept, never one of Zain's real cards), removed straight after
{
  const { data: fc, error: e1 } = await admin.from("accounts").insert({ couple_id: couple.id, owner_id: zId, name: "uioffice Card", kind: "card", tracked: false, label: "made up", sort: 99 }).select("id").single();
  if (e1) throw e1;
  const { data: st, error: e2 } = await admin.from("statements").insert({ couple_id: couple.id, account_id: fc.id, user_id: zId, period_end: today, closing_balance: 0 }).select("id").single();
  if (e2) throw e2;
  const { error: e3 } = await admin.from("office_expenses").insert({ couple_id: couple.id, user_id: zId, item: "uioffice BANK FEE 1234", amount: 150, account_id: fc.id, spent_on: today, source: "statement", statement_id: st.id });
  if (e3) throw e3;
  await zp.reload(); await zp.waitForSelector(".slip-ln"); await calm(zp);
  await openDay(zp, today);
  const fee = zp.locator(".sheet.show .of-panel .of-it", { hasText: "BANK FEE" });
  check(await fee.count() === 1 && await zp.locator(".sheet.show .of-panel button.of-it", { hasText: "BANK FEE" }).count() === 0 && (await fee.innerText()).includes("🧾"),
    "an item a bank statement added is shown (🧾) but has no edit — as on the Wallet");
  await zp.screenshot({ path: `${OUT}/statement-item-no-edit.png` });
  await closeSheet(zp);
  await admin.from("office_expenses").delete().eq("statement_id", st.id);
  await admin.from("statements").delete().eq("id", st.id);
  await admin.from("accounts").delete().eq("id", fc.id);
  await zp.reload(); await zp.waitForSelector(".slip-ln"); await calm(zp);
}
// Paper, pens → General → back to Office
const paperDay = D2.startsWith(month) ? D2 : null;
if (paperDay) {
  await openDay(zp, paperDay);
  await zp.locator(".sheet.show .of-panel .of-it", { hasText: "Paper, pens" }).click(); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(300);
  await zp.locator(".sheet.show .g-del", { hasText: "move to General" }).click(); await zp.waitForSelector(".sheet.show .tiles .tile");
  check((await zp.locator(".sheet.show .c-title").innerText()).includes("Move to General"), "move to General: the same sentence asks for a category");
  await zp.locator(".sheet.show .tiles .tile").first().click(); await zp.waitForTimeout(200);
  await zp.locator(".sheet.show .save-btn").click(); await zp.waitForTimeout(1000);
  const { data: moved } = await admin.from("entries").select("*").eq("couple_id", couple.id).eq("note", "uioffice Paper, pens");
  const { data: stillOffice } = await admin.from("office_expenses").select("id").eq("couple_id", couple.id).eq("item", "uioffice Paper, pens");
  check(moved.length === 1 && Number(moved[0].amount) === 881 && dk(moved[0].happened_at) === paperDay && !stillOffice.length, "it is now a household expense of Rs 881 on the same day, and out of Office");
  await zp.goto(BASE + "/feed"); await zp.waitForSelector(".igpost"); await calm(zp);
  const post = zp.locator(".igpost", { hasText: "uioffice Paper, pens" });
  check(await post.count() === 1, "…and it shows in the feed");
  await post.locator(".ig-menu button").click(); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(300);
  await zp.locator(".sheet.show .g-del", { hasText: "move to Office" }).click(); await zp.waitForTimeout(300);
  check((await zp.locator(".sheet.show .say").innerText()).includes("uioffice Paper, pens"), "move to Office: the note becomes the item");
  await zp.locator(".sheet.show .save-btn").click(); await zp.waitForTimeout(1000);
  const { data: back } = await admin.from("office_expenses").select("*").eq("couple_id", couple.id).eq("item", "uioffice Paper, pens");
  const { data: gone } = await admin.from("entries").select("id").eq("couple_id", couple.id).eq("note", "uioffice Paper, pens");
  check(back.length === 1 && back[0].spent_on === paperDay && !gone.length, "…and it's back in Office on its day, out of the feed");
}
check(Math.abs(await entriesSum() - householdBefore) < 0.01, "household spending is exactly what it was: office never counts there");

console.log("Today, Spending, export");
await zp.goto(BASE + "/today"); await zp.waitForSelector(".office-tile"); await zp.waitForTimeout(1600);
const { data: monthRows } = await admin.from("office_expenses").select("amount,spent_on").eq("couple_id", couple.id).gte("spent_on", month + "-01");
const mTot = monthRows.reduce((t, x) => t + Number(x.amount), 0), tRows = monthRows.filter((x) => x.spent_on === today);
const tile = await zp.locator(".office-tile").getAttribute("aria-label") + " " + (await zp.locator(".office-tile").innerText()).replace(/\s+/g, " ");
check(tile.includes(fmt(mTot)) && tile.includes(`${tRows.length} item`), `Today's Office tile: ${fmt(mTot)} this month, ${tRows.length} items today`);
await zp.screenshot({ path: `${OUT}/04_today_390.png` });
await zp.goto(BASE + "/office"); await zp.waitForSelector(".slip-ln"); await calm(zp);
const [dl] = await Promise.all([zp.waitForEvent("download"), zp.locator(".of-links button", { hasText: "download" }).click()]);
const csv = readFileSync(await dl.path(), "utf8");
check(dl.suggestedFilename() === `office-${month}.csv` && csv.startsWith("Date,Item,Amount (PKR),Paid with,Note") && csv.includes("uioffice Desk lamp,1250,Cash"), "download as CSV gives this month, with the card's name");

console.log("taking the import back out");
await zp.locator(".of-import .link-btn").click();
check((await zp.locator(".of-import .link-btn").innerText()).includes("tap again to take all 6 out"), "it asks once more, saying how many");
await zp.locator(".of-import .link-btn").click(); await zp.waitForTimeout(900);
const { data: left } = await admin.from("office_expenses").select("item").eq("couple_id", couple.id);
const { data: impLeft } = await admin.from("office_imports").select("id").eq("couple_id", couple.id);
check(!impLeft.length && left.map((x) => x.item).join("|") === (paperDay ? "uioffice Paper, pens" : ""), "the import and every row it brought are gone; the row moved back by hand stays, as your own");

// ---------- phone sizes, dark ----------
// a busy month (last month, 18 days with items) to check the graph slides sideways and stays pinned
const prevM = addDays(month + "-01", -1).slice(0, 7), busyDay = (i) => `${prevM}-${String(i + 1).padStart(2, "0")}`;
await admin.from("office_expenses").insert(Array.from({ length: 54 }, (_, i) => ({ couple_id: couple.id, user_id: zId, item: "uioffice item " + i, amount: 100 + i * 37.5, spent_on: busyDay(i % 18) })));
console.log("phone sizes");
for (const [w, h] of [[320, 568], [360, 740], [430, 932]]) {
  await zp.setViewportSize({ width: w, height: h });
  await zp.goto(BASE + "/office?d=" + busyDay(17)); await zp.waitForSelector(".sheet.show .of-panel"); await calm(zp); await closeSheet(zp);
  const bars = await zp.evaluate(() => { const c = document.querySelector("#days").getBoundingClientRect(); return [...document.querySelectorAll("#days .of-bar")].every((b) => { const r = b.getBoundingClientRect(); return r.left >= c.left - 1 && r.right <= c.right + 1; }); });
  check(await noSideScroll(zp) && bars, `${w}×${h}: Office fits; a busy month's 18 days fit inside the Day by day card`);
  if (w === 360) {
    check(await zp.locator(".slip-ln").count() === 8 && (await zp.locator(".slip-more").innerText()).includes("＋ 46 more"), `${w}×${h}: a busy month prints its 8 biggest lines and “＋ 46 more”`);
    await zp.locator(".slip-more").click(); await zp.waitForTimeout(200);
    check(await zp.locator(".slip-ln").count() === 54 && await zp.locator(".slip-more").count() === 0, "…which unrolls the rest");
  }
  if (w === 320) await zp.screenshot({ path: `${OUT}/05_office_busy_320.png`, fullPage: true });
  await zp.goto(BASE + "/office/import"); await zp.waitForSelector(".of-choose"); await zp.setInputFiles("input[type=file]", FIX); await zp.waitForSelector(".of-checks");
  check(await noSideScroll(zp), `${w}×${h}: bringing in a sheet fits`);
}
await zp.setViewportSize({ width: 390, height: 844 });
await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await zp.goto(BASE + "/office"); await zp.waitForSelector(".slip-ln"); await calm(zp); await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await zp.waitForTimeout(300);
await zp.screenshot({ path: `${OUT}/06_office_dark_390.png`, fullPage: true });
await zp.evaluate(() => { document.documentElement.dataset.theme = "light"; });
await z.close();

// ================= Hamna on a laptop: reads, never writes =================
console.log("Hamna · 1280×800");
const hc = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const hp = await hc.newPage(); watch(hp, "hamna");
await login(hp, "b@duo.test"); await calm(hp);
{ const side = (await navFor(admin, hId)).side, money = side.slice(0, side.indexOf("Office") + 1);
  check(side.includes("Office") && (await hp.locator(".side .navitem").allTextContents()).map((t) => t.replace(/^\P{L}+/u, "")).slice(0, money.length).join("|") === money.join("|"), `her sidebar: Money holds ${money.slice(1).join(", ")}`); }
check(await hp.locator(".office-tile").count() === 1, "her Today has the Office tile too");
await hp.locator(".side .navitem", { hasText: "Office" }).click(); await hp.waitForSelector(".slip-ln"); await calm(hp);
check((await hp.locator(".of-whose").innerText()).includes(`${zProf.display_name}'s office money`), "one line says whose page it is");
await hp.locator("#days .of-bar").first().click(); await hp.waitForSelector(".sheet.show .of-panel"); await hp.waitForTimeout(300);
check(await hp.locator(".sheet.show .of-panel .of-it.ro").count() > 0 && await hp.locator(".sheet.show .of-panel button.of-it").count() === 0, "his items are read-only for her");
await hp.keyboard.press("Escape"); await hp.waitForTimeout(300);
await hp.locator(".slip-ln").first().click(); await hp.waitForSelector(".sheet.show.ofx-sheet"); await hp.waitForTimeout(300);
check(await hp.locator(".sheet.show .ofx-marks").count() === 0, "she sees whether it's a regular bill, but no buttons to change it");
await hp.keyboard.press("Escape"); await hp.waitForTimeout(300);
check(await hp.locator(".of-quick").count() === 0 && await hp.locator(".of-links a", { hasText: "bring in" }).count() === 0, "no quick-add and no “bring in a sheet” for her");
await hp.locator("#addSide").click(); await hp.waitForSelector(".sheet.show .tabs-quiet");
check((await hp.locator(".sheet.show .tabs-quiet button").allTextContents()).join("|") === "General|Moment", "her ＋ has no Office tab");
await hp.keyboard.press("Escape");
const { error: hIns } = await (await (async () => { const c = createClient(env.API_URL, env.ANON_KEY || env.PUBLISHABLE_KEY, { auth: { persistSession: false } }); const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email: "b@duo.test" }); await c.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" }); return c; })()).from("office_expenses").insert({ couple_id: couple.id, user_id: hId, item: "uioffice forged", amount: 1, spent_on: today });
check(!!hIns, "the server refuses her office row while her switch is off");
const hClient = createClient(env.API_URL, env.ANON_KEY || env.PUBLISHABLE_KEY, { auth: { persistSession: false } }); { const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email: "b@duo.test" }); await hClient.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" }); }
const { error: hReg } = await hClient.from("office_regulars").insert({ couple_id: couple.id, name_key: "uioffice forged", regular: true, set_by: hId });
check(!!hReg, "…and her “regular bill” mark too");
await hp.screenshot({ path: `${OUT}/07_office_hamna_1280.png`, fullPage: true });
await hc.close();

// ================= Zain on a laptop: type a row, press Enter =================
console.log("Zain · 1280×800 · quick add");
const zc = await browser.newContext({ viewport: { width: 1280, height: 800 } });
const zl = await zc.newPage(); watch(zl, "zain-laptop");
await login(zl, "a@duo.test"); await calm(zl);
await zl.goto(BASE + "/office"); await zl.waitForSelector(".of-quick"); await calm(zl);
// the quick-add box finds items too: arrow down, Enter, and the amount box is next
await zl.locator(".of-quick .qi").click(); await zl.keyboard.type("uioffice ite"); await zl.waitForTimeout(200);
const pop = await zl.locator(".qi-pop .find-i").allInnerTexts();
check(pop.length === 4 && pop.slice(0, 3).every((t) => t.startsWith("uioffice item")) && pop[3].includes("new item"), "typing in the quick-add drops down 3 matches and the new-item line");
await zl.keyboard.press("ArrowDown"); await zl.keyboard.press("Enter"); await zl.waitForTimeout(150);
const picked = await zl.locator(".of-quick .qi").inputValue();
check(/^uioffice item \d+$/.test(picked) && await zl.evaluate(() => document.activeElement?.classList.contains("qa")) && await zl.locator(".qi-pop").count() === 0, `arrow down + Enter picks “${picked}” and moves to the amount`);
await zl.keyboard.type("75"); await zl.keyboard.press("Enter"); await zl.waitForTimeout(900);
const { data: viaPop } = await admin.from("office_expenses").select("id").eq("couple_id", couple.id).eq("item", picked).eq("amount", 75).eq("spent_on", today);
check(viaPop.length === 1, "…and Enter again saves it");
await zl.locator(".of-quick .qi").fill("uioffice Toner"); await zl.locator(".of-quick .qa").fill("2,450.75"); await zl.keyboard.press("Enter"); await zl.waitForTimeout(900);
const { data: toner } = await admin.from("office_expenses").select("*").eq("couple_id", couple.id).eq("item", "uioffice Toner");
check(toner.length === 1 && Number(toner[0].amount) === 2450.75 && toner[0].spent_on === today, "typed with paisa and Enter: Rs 2,450.75 today");
check(await zl.evaluate(() => document.activeElement?.classList.contains("qi")) && (await zl.locator(".of-quick .qi").inputValue()) === "", "the item box is empty and ready for the next one");
// the slip shows whole rupees, lines too (decision 3, 6 Dec); the row keeps its paisa (checked just above)
check((await zl.locator(".slip").innerText()).includes("2,451") && !(await zl.locator(".slip").innerText()).includes("2,450.75"), "…and it is on the slip at once, in whole rupees (Rs 2,451)");
const qh = await zl.evaluate(() => [...document.querySelectorAll(".of-quick .qi, .of-quick .qa, .of-quick select, .of-quick .qd, .of-quick .qadd")].map((e) => Math.round(e.getBoundingClientRect().height)));
check(qh.length === 5 && qh.every((h) => h === qh[0]), `every control in the quick-add row is the same height (${qh.join(", ")}px)`);
const lay = await zl.evaluate(() => { const box = (s) => document.querySelector(s).getBoundingClientRect(), say = box(".spx-say"), q = box(".of-quick"), slip = box(".slip"), reg = box("#regular"), mo = box("#months"), d = box("#days");
  return { order: say.bottom <= q.top + 1 && q.bottom <= slip.top + 1, beside: reg.left > slip.right && Math.abs(reg.top - mo.top) < 2 && d.top > reg.bottom, oneLine: q.height < 60 }; });
check(lay.order && lay.beside, "on a laptop: the sentence, the quick-add row, then the slip with the cards two by two beside it");
check(lay.oneLine, "the quick-add row is one line across the page");
await zl.screenshot({ path: `${OUT}/08_office_1280.png`, fullPage: true });
// editing on a laptop opens with nothing expanded; the item word opens a list that says what it is
await openDay(zl, today); await zl.locator(".sheet.show .of-panel .of-it", { hasText: "Toner" }).click(); await zl.waitForSelector(".sheet.show .say"); await zl.waitForTimeout(400);
check(await zl.locator(".sheet.show .find-box, .sheet.show .keys, .sheet.show .tiles").count() === 0 && (await zl.locator(".sheet.show .say-hint").innerText()).includes("tap an underlined word"), "editing on a laptop opens with nothing expanded");
await zl.locator(".sheet.show .say-item .say-w").click(); await zl.waitForTimeout(200);
check((await zl.locator(".sheet.show .find-field input").inputValue()) === "uioffice Toner" && await zl.evaluate(() => { const i = document.activeElement; return i?.closest(".find-field") != null && i.selectionStart === 0 && i.selectionEnd === i.value.length; }), "the item word opens its box holding the item, all selected, so typing replaces it");
const opened = await zl.locator(".sheet.show .find-i").allInnerTexts();
check((await zl.locator(".sheet.show .find-lbl").innerText()).toLowerCase() === "recent" && opened.length > 0 && !opened.some((t) => t.includes("uioffice Toner")), "it shows your recent items — not a search that finds the item itself");
await zl.keyboard.type("uioffice ite"); await zl.waitForTimeout(150);
check((await zl.locator(".sheet.show .find-i").allInnerTexts()).slice(0, 3).every((t) => t.startsWith("uioffice item")), "typing replaces it and narrows to what matches");
await zl.locator(".sheet.show .find-clear").click(); await zl.waitForTimeout(150);
check((await zl.locator(".sheet.show .find-lbl").innerText()).toLowerCase() === "recent", "clearing it shows your recent items");
await zl.keyboard.press("Escape"); await zl.waitForTimeout(300);
// a long item wraps in the sentence: its underline sits under each line of text, and the comma stays beside the last word
await zl.locator(".of-quick .qi").fill("uioffice Al Fateh, Wood, Blinds, Mansoor Panda, Small Items + Miscellaneous"); await zl.locator(".of-quick .qa").fill("96521"); await zl.keyboard.press("Enter"); await zl.waitForTimeout(900);
await openDay(zl, today); await zl.locator(".sheet.show .of-panel .of-it", { hasText: "Al Fateh" }).click(); await zl.waitForSelector(".sheet.show .say-u"); await zl.waitForTimeout(400);
const ul = await zl.evaluate(() => { const u = document.querySelector(".sheet.show .say-u"), w = u.closest(".say-w"), rects = [...u.getClientRects()], box = w.getBoundingClientRect();
  const r = document.createRange(); r.setStart(w.lastChild, 0); r.setEnd(w.lastChild, 1); const comma = r.getBoundingClientRect(), last = rects[rects.length - 1];
  return { lines: rects.length, widest: Math.max(...rects.map((x) => x.width)), box: box.width, commaGap: Math.round(comma.left - last.right), sameLine: Math.abs(comma.bottom - last.bottom) < 6 }; });
check(ul.lines >= 2 && ul.commaGap >= -2 && ul.commaGap < 8 && ul.sameLine, `a long item wraps onto ${ul.lines} lines, underlined line by line, with its comma right after the last word (${ul.commaGap}px)`);
await zl.screenshot({ path: `${OUT}/10_edit_long_item_1280.png` });
await zl.keyboard.press("Escape"); await zl.waitForTimeout(300);
await zl.setViewportSize({ width: 1440, height: 900 }); await zl.waitForTimeout(300);
await zl.screenshot({ path: `${OUT}/09_office_1440.png` });
check(await noSideScroll(zl), "1440 wide: nothing scrolls sideways");
await zc.close();

await finish();
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400|403)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + real.slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
