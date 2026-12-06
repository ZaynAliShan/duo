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
import { navFor } from "./lib/nav-expect.mjs";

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
// the "about, across N accounts" total (an account that holds office money has its own line): read once the count-up settles
const sumOnce = (page) => page.locator(".acc-sum:not(.acc-office) .v").innerText().then((t) => Number(t.replace(/[^\d]/g, "")));
const sumText = async (page) => { let a = await sumOnce(page); for (let i = 0; i < 12; i++) { await page.waitForTimeout(250); const b = await sumOnce(page); if (b === a) return b; a = b; } return a; };
const frontName = (page) => page.locator(".wcard.front .wc-nm").innerText().then((t) => t.replace(/^\S+\s/, "").trim());
// the test couple has cards of its own (seed-fresh.mjs): the suite's cards are found by name, never "the front one"
const cardOf = (page, name) => page.locator(".wcard", { has: page.locator(`.wc-hit[aria-label^="${name}:"]`) });
const bringUp = async (page, name) => { if ((await frontName(page)) !== name) { await cardOf(page, name).click({ position: { x: 60, y: 20 } }); await page.waitForTimeout(900); } };
const dueMark = (page, name) => cardOf(page, name).locator(".wc-amt").innerText().then((t) => t.includes("🧾"));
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
// anything a crashed run left behind goes first
{ const { data: old } = await admin.from("accounts").select("id").eq("couple_id", cid).like("name", "uiacc %");
  const ids = (old || []).map((a) => a.id);
  if (ids.length) { for (const t of ["statements", "income", "entries"]) await admin.from(t).delete().in("account_id", ids);
    await admin.from("account_moves").delete().in("from_account", ids); await admin.from("account_moves").delete().in("to_account", ids); await admin.from("accounts").delete().in("id", ids); } }
let A1 = null, A2 = null;
async function finish() {
  if (!A1 || !A2) return;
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
  // the wallet as it is (the test couple may keep cards already), then with two made-up cards added
  const had = (await admin.from("accounts").select("id").eq("couple_id", cid).eq("tracked", true).eq("archived", false)).data.length;
  let S0 = 0;
  if (had) { await open(z); S0 = await sumText(z); }
  A1 = await mk("uiacc One", 90, 100000.5, today); A2 = await mk("uiacc Two", 91, 5000, daysAgo(36)); // Two is due for a balance check (35 days, lib/balance CHECK_DAYS)
  const nav = await navFor(admin, zId), wallet = nav.pages.find((p) => p.id === "money");
  const nTracked = (await admin.from("accounts").select("id").eq("couple_id", cid).eq("tracked", true).eq("archived", false)).data.length;
  await open(z);
  check((await z.locator(".pane-title").innerText()).includes(wallet.label), `the page carries its name (${wallet.label})`);
  check(nav.bar.includes(wallet.tab) && (await z.locator(".tabbar .tab .tl").allTextContents()).includes(wallet.tab), `the phone bar has its tab (${wallet.tab})`);
  check(await z.locator(".wcard").count() === nTracked, `every card that keeps a balance is in the wallet (${nTracked})`);
  const S1 = await sumText(z);
  check(Math.abs(S1 - S0 - 105001) <= 1, `the total adds both balances, about Rs 105,001 more (${S0} → ${S1})`);
  check(await cardOf(z, "uiacc One").count() === 1 && await cardOf(z, "uiacc Two").count() === 1 && (had || await frontName(z) === "uiacc One"), "the two made-up cards are in the stack" + (had ? "" : ", the first one in front"));
  check(await dueMark(z, "uiacc Two") && !(await dueMark(z, "uiacc One")) && (await z.locator(".acc-remind").innerText()).includes("Balance check time"), "the card started 36 days ago asks for the bank's number");
  // the shuffle: tap a card behind
  if ((await frontName(z)) === "uiacc Two") await bringUp(z, "uiacc One");
  await cardOf(z, "uiacc Two").click({ position: { x: 60, y: 20 } });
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
  check(Math.abs(await sumText(z) - S1 - 2501) <= 1, "the total grows by the income (" + await sumText(z) + ")");
  check((await z.locator(".wcard.front .wl").first().innerText()).includes("Freelance"), "the income is the newest line on the card");
  check(await z.locator(".wcard.front .wl-tag.you").count() >= 1, "…marked as logged by you");
  check((await z.locator(".acc-flow").innerText()).includes("came in"), "the month's flow now has money in");
  // decision 24 (7 Dec): money in from one of your own accounts Duo keeps no balance for (here his Cash, put into the
  // made-up card) counts as "came in", shown as "of it, from other cards"; removed again straight after
  {
    const flowIn = async () => { const t = await z.locator(".acc-flow").innerText(); const m = t.match(/came in\s+Rs\s*([\d,.]+)/); return { t, came: m ? Number(m[1].replace(/,/g, "")) : null }; };
    const before = await flowIn();
    const waitFlow = async (ok) => { for (let i = 0; i < 16; i++) { const f = await flowIn(); if (ok(f)) return f; await z.waitForTimeout(500); }
      await open(z); await bringUp(z, "uiacc Two"); return flowIn(); };
    const { data: dep, error: depErr } = await admin.from("account_moves").insert({ couple_id: cid, user_id: zId, kind: "transfer", from_account: zCash.id, to_account: A2.id, amount: 300, moved_on: today, note: "uiacc cash put in" }).select("id").single();
    if (depErr) throw depErr;
    const after = await waitFlow((f) => f.t.includes("from other cards"));
    check(after.t.includes("of it, from other cards") && Math.abs(after.came - before.came - 300) <= 1, `money in from an account Duo keeps no balance for counts as came in (${before.came} → ${after.came}), "of it, from other cards"`);
    await admin.from("account_moves").delete().eq("id", dep.id);
    const back = await waitFlow((f) => !f.t.includes("from other cards"));
    check(!back.t.includes("from other cards") && Math.abs(back.came - before.came) <= 1, "…and goes again when that move is removed");
    if ((await frontName(z)) !== "uiacc Two") await bringUp(z, "uiacc Two");
  }

  console.log("move money");
  await z.locator(".acc-quiet").click(); await z.waitForTimeout(400);
  await press(z, "500");
  await z.locator('.sheet.show .say-w[aria-label^="to where"]').click();
  await z.locator(".sheet.show .pick", { hasText: "Cash" }).first().click();
  await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1200);
  const { data: mvRow } = await admin.from("account_moves").select("*").eq("from_account", A2.id).single();
  check(mvRow?.kind === "cash_out" && mvRow?.to_account === zCash.id && Number(mvRow.amount) === 500, "a move to your Cash is saved as cash taken out");
  check(Math.abs(await sumText(z) - S1 - 2001) <= 1, "the card's balance drops by the move (" + await sumText(z) + ")");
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
  check(Math.abs(await sumText(z) - S1 - 2501) <= 1, "removing the move puts the money back (" + await sumText(z) + ")");

  console.log("the bank says…");
  await z.locator(".w-under .chipbtn").click(); await z.waitForTimeout(400);
  await press(z, "7000");
  const verdict = await z.locator(".sheet.show .ms-verdict").innerText();
  check(verdict.includes("Rs 500.75 less than Duo expected"), "it compares with what Duo expected: " + verdict.split("\n")[0]);
  await z.locator(".sheet.show .ms-opts .pick", { hasText: "log it as General" }).click();
  check(await z.locator(".sheet.show .save-btn").isDisabled(), "logging the difference as General waits for a category");
  await z.locator(".sheet.show .ms-cats .tile").first().click();
  await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1400);
  check(Math.abs(await sumText(z) - S1 - 2000) <= 1, "the balance now follows the bank (" + await sumText(z) + ")");
  const { data: diffRow } = await admin.from("entries").select("amount,account_id").eq("account_id", A2.id).single();
  check(Number(diffRow?.amount) === 501, "the difference was logged once as a General expense, on that card");
  // decision 28 (7 Dec): a number typed for today is "as of now" — the difference saved with it is inside it (above),
  // and something logged after it, dated today, comes off on top (made up, removed straight after)
  {
    const { data: cat1 } = await admin.from("categories").select("id").eq("couple_id", cid).limit(1).single();
    const before = await sumText(z);
    const { data: lunch, error: lErr } = await admin.from("entries").insert({ couple_id: cid, user_id: zId, kind: "expense", amount: 250, category_id: cat1.id, account_id: A2.id, note: "uiacc lunch after the bank check", happened_at: new Date().toISOString() }).select("id").single();
    if (lErr) throw lErr;
    let after = before; for (let i = 0; i < 16 && Math.abs(before - after - 250) > 1; i++) { await z.waitForTimeout(500); after = await sumText(z); }
    if (Math.abs(before - after - 250) > 1) { await open(z); await bringUp(z, "uiacc Two"); after = await sumText(z); }
    check(Math.abs(before - after - 250) <= 1, `a lunch logged today after the bank's number for today comes off the balance (${before} → ${after})`);
    await admin.from("entries").delete().eq("id", lunch.id);
    let back = after; for (let i = 0; i < 16 && Math.abs(back - before) > 1; i++) { await z.waitForTimeout(500); back = await sumText(z); }
    if (Math.abs(back - before) > 1) { await open(z); back = await sumText(z); }
    check(Math.abs(back - before) <= 1, "…and goes back when it is removed");
    if ((await frontName(z)) !== "uiacc Two") await bringUp(z, "uiacc Two");
  }
  check(!(await dueMark(z, "uiacc Two")) && !(await z.locator(".wu-foot.due").count()), "the reminder clears once the bank's number is in");
  check((await z.locator(".wu-sts").innerText()).includes("you typed"), "the bank's number is listed under the card and can be taken back out");
  await z.locator(".wu-st .link-btn", { hasText: "remove" }).first().click(); await z.locator(".wu-st .link-btn", { hasText: "really" }).click(); await z.waitForTimeout(1200);
  check(await dueMark(z, "uiacc Two") && (await z.locator(".acc-remind").count()) === 1, "…and then the reminder is back");
  check(await noSideScroll(z), "no sideways scroll");

  console.log("Today");
  await z.goto(BASE + "/today"); await z.waitForLoadState("networkidle"); await z.waitForTimeout(1600);
  const tile = await z.locator(".acc-tile").getAttribute("aria-label");
  check(tile.includes("about Rs") && !(await z.locator(".acc-tile b").innerText()).includes("about") && tile.includes("balance check time") && await z.locator(".acc-tile .acc-tile-due").count() === 1, "Today's Money card has the wallet, with the balance-check mark: " + tile);

  console.log("Hamna's view");
  const hc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const h = await hc.newPage(); watch(h);
  await login(h, "b@duo.test"); await open(h);
  const hNav = await navFor(admin, hId), owners = hNav.pages.find((p) => p.id === "money").label === "Accounts" ? 2 : 1;
  const herCards = (await admin.from("accounts").select("id").eq("owner_id", hId).eq("tracked", true).eq("archived", false)).data.length;
  check(await h.locator(".wcard").count() === nTracked, "she sees the same wallet");
  await bringUp(h, "uiacc Two");
  check(await h.locator(".chipbtn").count() === 0 && await h.locator(".wu-links").count() === 0, "his card in front: no bank, statement or card buttons for the partner");
  check(await h.locator(".acc-btns").count() === (herCards ? 1 : 0), herCards ? "＋ income and move money are there for her own cards" : "no income or move buttons for the partner");
  if (owners === 1) check((await h.locator(".of-whose").innerText()).includes("keeps these up to date"), "one line says whose it is");
  else check((await h.locator(".pane-title").innerText()).includes("Accounts"), "two of you keep cards: the page is “Accounts”");
  check(await h.locator(".wcard.front .wl").count() >= 1, "she sees the card's latest lines");
  check((await h.locator(".wcard.front .wl").first().innerText()).includes("bank") || (await h.locator(".wcard.front .wl-tag.you").first().innerText()).includes("✎"), "…each marked bank or who logged it");
  await h.locator(".wcard.front .wl").first().click(); await h.waitForTimeout(500);
  check(await h.locator(".sheet.show .save-btn").count() === 0, "she can open a line but not edit it");
  await h.keyboard.press("Escape"); await h.waitForTimeout(400);
  await h.locator(".wcard.front .wl-all").click(); await h.waitForTimeout(1500);
  check(await h.locator(".sheet.show .wl-day").count() >= 1, "See all lists the card by day");
  await h.keyboard.press("Escape"); await h.waitForTimeout(400);
  await h.goto(BASE + "/today"); await h.waitForLoadState("networkidle"); await h.waitForTimeout(1500);
  // her own cards decide her reminder: the bank's latest word (or the starting balance) 35 or more days ago (lib/balance CHECK_DAYS)
  const { data: hAcc } = await admin.from("accounts").select("id,opening_on").eq("owner_id", hId).eq("tracked", true).eq("archived", false);
  const { data: hSt } = await admin.from("statements").select("account_id,period_end").in("account_id", (hAcc || []).map((a) => a.id).concat(["00000000-0000-0000-0000-000000000000"]));
  const herDue = (hAcc || []).some((a) => { const on = [a.opening_on, ...hSt.filter((s) => s.account_id === a.id).map((s) => s.period_end)].filter(Boolean).sort().at(-1); return on && on <= daysAgo(35); });
  check(await h.locator(".acc-tile").count() === 1 && await h.locator(".acc-tile-due").count() === (herDue ? 1 : 0), `her Today shows the tile, ${herDue ? "with her own reminder" : "without the reminder"} (his card's isn't hers)`);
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
