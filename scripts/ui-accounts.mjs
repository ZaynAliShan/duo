#!/usr/bin/env node
/** Money plan, step 4: the wallet ("Zain's money"). Signs in as the seeded couple, puts two made-up cards in the wallet,
 *  then checks the stack and the shuffle, ＋ income, move money and "the bank says…" through the real sheets, that the
 *  balances and the month's flow follow, editing and removing, the Today tile and its reminder, Hamna's read-only
 *  view, laptop typing and phone sizes. Every made-up row and card is removed at the end.
 *  Usage: node scripts/ui-accounts.mjs [baseUrl]   (needs the compose stack + `node scripts/seed-demo.mjs`) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/accounts", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const errors = [];
const watch = (p) => { p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && errors.push(m.text())); };
async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  if (await page.locator(".nux-layer").count()) { await page.click(".nux-layer"); await page.waitForTimeout(300); }
  if (await page.locator(".sheet.show").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  if (await page.locator(".moved-note").isVisible()) { await page.locator(".moved-note").click(); await page.waitForTimeout(200); }
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const sumText = (page) => page.locator(".acc-sum .v").innerText().then((t) => Number(t.replace(/[^\d]/g, "")));
const frontName = (page) => page.locator(".wcard.front .wc-nm").innerText().then((t) => t.replace(/^\S+\s/, "").trim());
const press = async (page, digits) => { for (const k of digits) await page.locator(`.sheet.show .keys button[aria-label="${k === "." ? "decimal point" : k}"]`).click(); };
// first visits show a tip over the page (at most two a day): tap it away like a person would
const calm = async (p) => { await p.waitForTimeout(500); for (let i = 0; i < 3 && await p.locator(".nux-layer.show").count(); i++) { await p.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await p.waitForTimeout(400); } };
const open = async (page) => { await page.goto(BASE + "/accounts"); await page.waitForLoadState("networkidle"); await page.waitForSelector(".wcard", { timeout: 15000 }); await calm(page); };

// ---------- the seeded couple, two made-up cards ----------
const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const cid = zProf.couple_id;
const today = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date());
const daysAgo = (n) => new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi" }).format(new Date(Date.now() - n * 864e5));
const zCash = (await admin.from("accounts").select("*").eq("owner_id", zId).eq("kind", "cash").eq("archived", false).single()).data;
const mk = async (name, sort, bal, on) => (await admin.from("accounts").insert({ couple_id: cid, owner_id: zId, name, kind: "card", sort, tracked: true, label: "uiacc made up", emoji: "🏦", opening_balance: bal, opening_on: on }).select().single()).data;
const A1 = await mk("uiacc One", 90, 100000.5, today), A2 = await mk("uiacc Two", 91, 5000, daysAgo(15)); // Two is due for a balance check
async function finish() {
  for (const t of ["statements", "income", "account_moves"]) await admin.from(t).delete().in(t === "account_moves" ? "from_account" : "account_id", [A1.id, A2.id]);
  await admin.from("account_moves").delete().in("to_account", [A1.id, A2.id]);
  await admin.from("entries").delete().in("account_id", [A1.id, A2.id]);
  await admin.from("accounts").delete().in("id", [A1.id, A2.id]);
}

try {
  const browser = await chromium.launch();
  console.log("the wallet (phone)");
  const zc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const z = await zc.newPage(); watch(z);
  await login(z, "a@duo.test");
  await open(z);
  check((await z.locator(".pane-title").innerText()).includes("'s money"), "the page carries its owner's name");
  check(await z.locator(".tabbar .tab, .tabbar a").filter({ hasText: zProf.display_name }).count() >= 1 || await z.locator(".tabbar").innerText().then((t) => t.includes(zProf.display_name.slice(0, 9))), "the phone bar has the owner's tab");
  check(await z.locator(".wcard").count() === 2, "both cards are in the wallet");
  check(await sumText(z) === 105001, "the total adds both balances, about Rs 105,001 (" + await sumText(z) + ")");
  check(await frontName(z) === "uiacc One", "the first card is in front");
  check((await z.locator(".acc-remind").innerText()).includes("uiacc Two"), "the card started 15 days ago asks for the bank's number");
  // the shuffle: tap the card behind
  await z.locator(".wcard:not(.front)").first().click({ position: { x: 60, y: 20 } });
  const moving = await z.evaluate(() => document.getAnimations().filter((a) => a.effect?.target?.classList?.contains("wcard")).length);
  check(moving >= 2, `switching animates the cards (${moving} moving)`);
  await z.waitForTimeout(900);
  check(await frontName(z) === "uiacc Two", "the tapped card comes to the front");
  check((await z.locator(".wu-foot").innerText()).includes("balance check time"), "the front card's panel says it's check time");
  await z.screenshot({ path: `${OUT}/wallet.png` });

  console.log("＋ income");
  await z.locator(".acc-btns .save-btn").click(); await z.waitForTimeout(400);
  check((await z.locator(".sheet.show .say").innerText()).includes("uiacc Two"), "income starts on the card in front");
  check((await z.locator(".sheet.show .say").innerText()).includes("Freelance"), "…from Freelance");
  await press(z, "2500.75");
  check((await z.locator(".sheet.show .say .num").innerText()).includes("2,500.75"), "the keys type paisa");
  const shape = await z.evaluate(() => { const b = document.querySelector(".sheet.show .save-btn").getBoundingClientRect(), k = document.querySelector(".sheet.show .keys").getBoundingClientRect(); return b.bottom <= innerHeight && k.top >= 0; });
  check(shape, "sentence, keys and button all fit on the phone");
  await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1200);
  check(Math.abs(await sumText(z) - 107502) <= 1, "the total grows by the income (" + await sumText(z) + ")");
  check((await z.locator(".wcard.front .wl").first().innerText()).includes("Freelance"), "the income is the newest line on the card");
  check(await z.locator(".wcard.front .wl-tag.you").count() >= 1, "…marked as logged by you");
  check((await z.locator(".acc-flow").innerText()).includes("came in"), "the month's flow now has money in");

  console.log("move money");
  await z.locator(".acc-quiet").click(); await z.waitForTimeout(400);
  await press(z, "500");
  await z.locator('.sheet.show .say-w[aria-label^="to where"]').click();
  await z.locator(".sheet.show .pick", { hasText: "Cash" }).first().click();
  await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1200);
  const { data: mvRow } = await admin.from("account_moves").select("*").eq("from_account", A2.id).single();
  check(mvRow?.kind === "cash_out" && mvRow?.to_account === zCash.id && Number(mvRow.amount) === 500, "a move to your Cash is saved as cash taken out");
  check(Math.abs(await sumText(z) - 107002) <= 1, "the card's balance drops by the move (" + await sumText(z) + ")");
  check((await z.locator(".acc-flow").innerText()).includes("Cash taken out"), "cash taken out shows in the flow");
  // the latest 3 on the card: the move is on top, newest first; open it, then edit it, then remove it
  check((await z.locator(".wcard.front .wl").first().innerText()).includes("Cash taken out"), "the move is now the newest line on the card");
  check(await z.locator(".wcard.front .wl").count() <= 3, "the card shows at most 3 lines");
  const glass = await z.evaluate(() => { const s = getComputedStyle(document.querySelector(".wcard.front .wl")); return (s.backdropFilter || s.webkitBackdropFilter || "").includes("blur(40px)"); });
  check(glass, "each line is smoky glass (frost 40px)");
  await z.locator(".wcard.front .wl", { hasText: "Cash" }).click(); await z.waitForTimeout(400);
  check((await z.locator(".sheet.show .lp-track").innerText()).includes("by you") && (await z.locator(".sheet.show .lp-track").innerText()).includes("not yet"), "tapping a line shows its track: logged by you, not on a statement yet");
  await z.locator(".sheet.show .save-btn", { hasText: "edit" }).click(); await z.waitForTimeout(500);
  check(await z.locator(".sheet.show .ms-remove").count() === 1, "tapping a move opens it to edit, with remove");
  await z.locator(".sheet.show .ms-remove").click(); await z.locator(".sheet.show .ms-remove").click(); await z.waitForTimeout(1200);
  check(Math.abs(await sumText(z) - 107502) <= 1, "removing the move puts the money back (" + await sumText(z) + ")");

  console.log("the bank says…");
  await z.locator(".w-under .chipbtn").click(); await z.waitForTimeout(400);
  await press(z, "7000");
  const verdict = await z.locator(".sheet.show .ms-verdict").innerText();
  check(verdict.includes("Rs 500.75 less than Duo expected"), "it compares with what Duo expected: " + verdict.split("\n")[0]);
  await z.locator(".sheet.show .ms-opts .pick", { hasText: "log it as General" }).click();
  check(await z.locator(".sheet.show .save-btn").isDisabled(), "logging the difference as General waits for a category");
  await z.locator(".sheet.show .ms-cats .tile").first().click();
  await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1400);
  check(Math.abs(await sumText(z) - 107000) <= 1, "the balance now follows the bank (" + await sumText(z) + ")");
  const { data: diffRow } = await admin.from("entries").select("amount,account_id").eq("account_id", A2.id).single();
  check(Number(diffRow?.amount) === 501, "the difference was logged once as a General expense, on that card");
  check(!(await z.locator(".acc-remind").count()), "the reminder clears once the bank's number is in");
  check((await z.locator(".wu-sts").innerText()).includes("you typed"), "the bank's number is listed under the card and can be taken back out");
  await z.locator(".wu-st .link-btn", { hasText: "remove" }).first().click(); await z.locator(".wu-st .link-btn", { hasText: "really" }).click(); await z.waitForTimeout(1200);
  check((await z.locator(".acc-remind").count()) === 1, "…and then the reminder is back");
  check(await noSideScroll(z), "no sideways scroll");

  console.log("Today");
  await z.goto(BASE + "/today"); await z.waitForLoadState("networkidle"); await z.waitForTimeout(1600);
  const tile = await z.locator(".acc-tile").getAttribute("aria-label");
  check(tile.includes("about Rs") && !(await z.locator(".acc-tile b").innerText()).includes("about") && tile.includes("balance check time") && await z.locator(".acc-tile .acc-tile-due").count() === 1, "Today's Money card has the wallet, with the balance-check mark: " + tile);

  console.log("Hamna's view");
  const hc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const h = await hc.newPage(); watch(h);
  await login(h, "b@duo.test"); await open(h);
  check(await h.locator(".wcard").count() === 2, "she sees the same wallet");
  check(await h.locator(".acc-btns").count() === 0 && await h.locator(".chipbtn").count() === 0, "no income, move or bank buttons for the partner");
  check((await h.locator(".of-whose").innerText()).includes("keeps these up to date"), "one line says whose it is");
  await h.locator(".wcard:not(.front)").first().click({ position: { x: 60, y: 20 } }); await h.waitForTimeout(900);
  check(await h.locator(".wcard.front .wl").count() >= 1, "she sees the card's latest lines");
  check((await h.locator(".wcard.front .wl").first().innerText()).includes("bank") || (await h.locator(".wcard.front .wl-tag.you").first().innerText()).includes("✎"), "…each marked bank or who logged it");
  await h.locator(".wcard.front .wl").first().click(); await h.waitForTimeout(500);
  check(await h.locator(".sheet.show .save-btn").count() === 0, "she can open a line but not edit it");
  await h.keyboard.press("Escape"); await h.waitForTimeout(400);
  await h.locator(".wcard.front .wl-all").click(); await h.waitForTimeout(1500);
  check(await h.locator(".sheet.show .wl-day").count() >= 1, "See all lists the card by day");
  await h.keyboard.press("Escape"); await h.waitForTimeout(400);
  await h.goto(BASE + "/today"); await h.waitForLoadState("networkidle"); await h.waitForTimeout(1500);
  check(await h.locator(".acc-tile").count() === 1 && await h.locator(".acc-tile-due").count() === 0, "her Today shows the tile, without the reminder");
  await hc.close();

  console.log("laptop");
  const lc = await browser.newContext({ viewport: { width: 1366, height: 860 } }); const l = await lc.newPage(); watch(l);
  await login(l, "a@duo.test"); await open(l);
  await l.locator(".acc-btns .save-btn").click(); await l.waitForTimeout(400);
  await l.keyboard.type("1234.5");
  check((await l.locator(".sheet.show .say .num").innerText()).includes("1,234.5"), "on a laptop the amount is typed");
  await l.keyboard.press("Escape"); await l.waitForTimeout(300);
  check(await noSideScroll(l), "no sideways scroll on a laptop");
  await l.screenshot({ path: `${OUT}/laptop.png` });
  await lc.close();

  console.log("phone sizes");
  for (const [w, hgt] of [[320, 568], [360, 740], [414, 896]]) {
    const pc = await browser.newContext({ viewport: { width: w, height: hgt } }); const p = await pc.newPage(); watch(p);
    await login(p, "a@duo.test"); await open(p);
    const ok = await noSideScroll(p);
    await p.locator(".acc-btns .save-btn").click(); await p.waitForTimeout(400);
    const fits = await p.evaluate(() => document.querySelector(".sheet.show .save-btn").getBoundingClientRect().bottom <= innerHeight);
    check(ok && fits, `${w}×${hgt}: no sideways scroll, the income button stays on screen`);
    await pc.close();
  }
  await zc.close();
  await browser.close();
} finally {
  await finish();
}
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400|403)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + [...new Set(real)].slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
