#!/usr/bin/env node
/** Money plan walk-through (step 1: paid with, in the one-sentence ＋ sheet). Signs in as the seeded couple, adds a
 *  payment method from the sheet, logs an expense with it, checks the feed tag, the pre-selection, the edit sheet,
 *  settings, typing the amount on a laptop — and that the sentence, every key and the button fit on small phones.
 *  Cleans up after itself.
 *  Usage: node scripts/ui-money.mjs [baseUrl]   (needs the compose stack + `node scripts/seed-demo.mjs`) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/money", import.meta.url).pathname;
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
// first-visit coach notes sit over the page until tapped
const calm = async (page) => { await page.waitForTimeout(700); for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); } };
const inView = async (page, sel) => page.locator(sel).first().evaluate((el) => { const r = el.getBoundingClientRect(); return r.top >= 0 && r.bottom <= innerHeight && r.width > 0; });
const noSideScroll = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);

const CARD = "Test " + String(Date.now()).slice(-5);
// cleanup only ever touches the test couple
const testCouple = (await admin.from("profiles").select("couple_id").eq("id", (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === "a@duo.test")?.id).single()).data?.couple_id;
if (!testCouple) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const browser = await chromium.launch();
async function cleanup() {
  const { data: acc } = await admin.from("accounts").select("id").eq("couple_id", testCouple).like("name", "Test _____");
  await admin.from("entries").delete().eq("couple_id", testCouple).eq("amount", 456).gte("created_at", new Date(Date.now() - 30 * 60000).toISOString());
  if (acc?.length) await admin.from("accounts").delete().in("id", acc.map((a) => a.id));
  await browser.close();
}
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n")[0]); await cleanup(); process.exit(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await cleanup(); process.exit(1); });
const errors = [];
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error") errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`)); };

// the sentence's words, in order: amount · category · paid with · day
const word = (page, i) => page.locator(".sheet.show .say-w").nth(i);
const openSheet = async (page, sel = "#fab") => { await page.click(sel); await page.waitForSelector(".sheet.show .say"); await page.waitForTimeout(550); };

// ---------- Zain on the smallest phone ----------
const z = await browser.newContext({ viewport: { width: 320, height: 568 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const zp = await z.newPage(); watch(zp, "zain");
await login(zp, "a@duo.test"); await calm(zp);
console.log("Zain · 320×568 · the ＋ sheet");
await openSheet(zp);
// the Office tab is there only for someone who logs office (test Zain does since his office rows came back, 6 Dec)
{ const want = (await admin.from("profiles").select("office_on").eq("couple_id", testCouple).eq("display_name", "Zain").maybeSingle()).data?.office_on ? "General|Office|Moment" : "General|Moment";
  check((await zp.locator(".tabs-quiet button").allTextContents()).join("|") === want, `tabs read ${want.replace(/\|/g, " · ")}`); }
check(await zp.locator(".sheet.show .say-w").count() === 4, "the sentence has four words to tap: amount, category, paid with, day");
check(await zp.locator(".sheet.show .keys button").count() === 12 && await zp.locator(".sheet.show .tile").count() === 0, "a phone rests on the number keys");
check(await inView(zp, ".sheet.show .save-btn"), "the button is on screen with the sheet open");
await zp.screenshot({ path: `${OUT}/01_sheet_320.png` });
await word(zp, 2).click(); await zp.waitForSelector(".sheet.show .pick-row");
check(await zp.locator(".pick-row .pick", { hasText: "Cash" }).count() === 1, "Cash is already there");
await zp.click(".pick-row .pick.add"); await zp.waitForSelector(".acct-form");
await zp.fill(".acct-form input", CARD); await zp.click(".acct-form .acct-add");
await zp.waitForSelector(".sheet.show .keys", { timeout: 8000 }).catch(() => {});
check(((await word(zp, 2).textContent()) || "").includes(CARD), "a card added from the sheet goes straight into the sentence");
check(await zp.locator(".acct-form").count() === 0 && await zp.locator(".sheet.show .keys").count() === 1, "and the sheet is back on the keys");
for (const k of ["4", "5", "6"]) await zp.locator(".keys button", { hasText: new RegExp(`^${k}$`) }).click();
check(((await word(zp, 0).textContent()) || "").replace(/\s+/g, " ").trim() === "Rs 456", "the amount reads Rs 456");
check(((await zp.locator(".sheet.show .save-btn").textContent()) || "").includes("what was it?"), "with no category yet, the button asks what it was");
await zp.click(".sheet.show .save-btn"); await zp.waitForSelector(".sheet.show .tile");
check(await zp.locator(".sheet.show .save-btn").isDisabled() && ((await zp.locator(".sheet.show .save-btn").textContent()) || "").includes("pick what it was"), "while the choices show, the button waits for one");
await zp.screenshot({ path: `${OUT}/02_sheet_categories_320.png` });
await zp.locator(".sheet.show .tile").first().click(); await zp.waitForSelector(".sheet.show .keys");
check(((await zp.locator(".sheet.show .save-btn").textContent()) || "").includes("Save it"), "once it's picked, the button saves");
check(await inView(zp, ".sheet.show .save-btn") && await noSideScroll(zp), "the button is on screen and nothing scrolls sideways at 320px");
await zp.screenshot({ path: `${OUT}/03_sheet_filled_320.png` });
await zp.click(".sheet.show .save-btn"); await zp.waitForURL("**/feed"); await zp.waitForTimeout(1200); await calm(zp);
const tag = (await zp.locator(".igpost .ig-tag").first().textContent()) || "";
check(tag.includes("· " + CARD), `the feed post is tagged "${tag.trim()}"`);

console.log("Zain · the card is remembered, and can be changed");
await openSheet(zp); await zp.waitForTimeout(600);
check(((await word(zp, 2).textContent()) || "").includes(CARD), "next time the same card is already in the sentence");
await zp.keyboard.press("Escape"); await zp.waitForTimeout(300);
await zp.locator(".igpost .ig-menu button").first().click(); await zp.waitForSelector(".sheet.show .say"); await zp.waitForTimeout(500);
check(((await word(zp, 0).textContent()) || "").includes("456") && ((await word(zp, 2).textContent()) || "").includes(CARD), "the edit sheet reads the same sentence");
check(await inView(zp, ".sheet.show .save-btn"), "Save changes is on screen in the edit sheet");
await zp.screenshot({ path: `${OUT}/04_edit_320.png` });
await word(zp, 2).click(); await zp.locator(".pick-row .pick", { hasText: "Cash" }).click();
await zp.locator(".sheet.show .save-btn").click(); await zp.waitForTimeout(1200);
const tag2 = (await zp.locator(".igpost .ig-tag").first().textContent()) || "";
check(tag2.includes("· Cash"), `after editing, the post is tagged "${tag2.trim()}"`);

console.log("Zain · the other words");
await openSheet(zp);
await word(zp, 3).click(); await zp.locator(".pick-row .pick", { hasText: "yesterday" }).click();
check(((await word(zp, 3).textContent()) || "").trim() === "yesterday", "the day word changes to yesterday");
await zp.click(".sheet.show .say-note"); await zp.fill(".say-notebox input", "chai"); await zp.keyboard.press("Enter");
check(((await zp.locator(".sheet.show .say-note").textContent()) || "").includes("chai"), "a note shows under the sentence");
await zp.locator(".tabs-quiet button", { hasText: "Moment" }).click(); await zp.waitForSelector(".moment-box");
check(await zp.locator(".moment-box .tile").count() === 5 && await inView(zp, ".sheet.show .save-btn"), "Moment keeps its five kinds, note and photo");
await zp.screenshot({ path: `${OUT}/05_moment_320.png` });
await zp.keyboard.press("Escape"); await zp.waitForTimeout(300);

console.log("Zain · settings");
await zp.goto(BASE + "/us#accounts"); await zp.waitForSelector("#accounts"); await calm(zp);
await zp.waitForSelector(".sheet.show #accounts"); await zp.waitForTimeout(400);
check(await zp.locator(`#accounts input[aria-label="name of ${CARD}"]`).count() === 1, "My cards & cash (opened by /us#accounts) lists the new card");
await zp.locator("#accounts .us-sr", { has: zp.locator(`input[aria-label="name of ${CARD}"]`) }).locator(".link-btn").click(); await zp.waitForTimeout(900);
check(await zp.locator(`#accounts input[aria-label="name of ${CARD}"]`).count() === 0, "archiving takes it out of the list");
check(await noSideScroll(zp), "settings has no sideways scroll at 320px");
await zp.goto(BASE + "/feed"); await calm(zp);
await openSheet(zp); await word(zp, 2).click(); await zp.waitForSelector(".pick-row");
check(await zp.locator(".pick-row .pick", { hasText: CARD }).count() === 0, "an archived card is gone from the ＋ sheet");
await zp.keyboard.press("Escape");

// ---------- Hamna on a laptop ----------
console.log("Hamna · 1280×900");
const h = await browser.newContext({ viewport: { width: 1280, height: 900 } });
const hp = await h.newPage(); watch(hp, "hamna");
await login(hp, "b@duo.test"); await calm(hp);
await openSheet(hp, "#addSide");
check(await hp.locator(".sheet.show .keys").count() === 0 && await hp.locator(".sheet.show .tile").count() >= 7, "a laptop shows the categories — no number pad");
await hp.keyboard.type("789");
check(((await word(hp, 0).textContent()) || "").replace(/\s+/g, " ").trim() === "Rs 789", "typing on the keyboard fills the amount");
await hp.keyboard.press("Backspace");
check(((await word(hp, 0).textContent()) || "").replace(/\s+/g, " ").trim() === "Rs 78", "Backspace takes a digit back");
check(await hp.evaluate(() => { const s = document.querySelector(".sheet.show"); return getComputedStyle(s).outlineStyle === "none" || parseFloat(getComputedStyle(s).outlineWidth) === 0; }), "no focus ring around the whole sheet while typing");
check(await inView(hp, ".sheet.show .save-btn"), "the button is on screen on a laptop");
await hp.screenshot({ path: `${OUT}/06_sheet_desktop_hamna.png` });
await word(hp, 2).click(); await hp.waitForSelector(".pick-row");
const hers = await hp.locator(".pick-row .pick:not(.add)").allTextContents();
check(hers.length >= 1 && hers.every((t) => !t.includes(CARD)), `her choices are her own: ${hers.map((t) => t.trim()).join(", ")}`);
// on a laptop the highlight stays on the word you just changed — it must not jump back to the category
const lit = async () => ((await hp.locator(".sheet.show .say-w.on").allTextContents()).join("|")).trim();
// a card that isn't the one already chosen (the sheet starts on her last one)
const other = hp.locator(".pick-row .pick:not(.add):not(.on)").first(), otherName = ((await other.textContent()) || "").trim().replace(/^\P{L}+/u, "");
await other.click(); await hp.waitForTimeout(250);
check(otherName.length > 0 && (await lit()).includes(otherName.split(" ")[0]) && await hp.locator(".sheet.show .pick-row").count() === 1, `after picking a card the highlight stays on it ("${await lit()}")`);
// "paid with" is needed: tapping the chosen card again keeps it chosen (decision 4, 6 Dec)
await hp.locator(".pick-row .pick.on:not(.add)").first().click(); await hp.waitForTimeout(250);
check((((await hp.locator(".pick-row .pick.on:not(.add)").allTextContents()).join("|")) || "").includes(otherName), "tapping the chosen card again keeps it chosen");
await word(hp, 3).click(); await hp.locator(".pick-row .pick", { hasText: "yesterday" }).click(); await hp.waitForTimeout(250);
check((await lit()) === "yesterday", `after picking a day the highlight stays on it ("${await lit()}")`);
await hp.click(".sheet.show .say-note"); await hp.fill(".say-notebox input", "note"); await hp.keyboard.press("Enter"); await hp.waitForTimeout(250);
check((await lit()) === "yesterday", "closing the note returns to the word you were on");
await word(hp, 1).click(); await hp.locator(".sheet.show .tile").nth(1).click(); await hp.waitForTimeout(250);
check((await lit()).includes("Groceries") && await hp.locator(".sheet.show .tile.on").count() === 1, `picking a category keeps it highlighted, with its tile marked ("${await lit()}")`);
check(((await hp.locator(".sheet.show .save-btn").textContent()) || "").includes("Save it") && await hp.locator(".sheet.show .save-btn").isEnabled(), "and the button is ready to save");
await hp.keyboard.press("Escape");
await hp.goto(BASE + "/feed"); await hp.waitForTimeout(600); await calm(hp);
check(((await hp.locator(".igpost .ig-tag").first().textContent()) || "").includes("· Cash"), "she sees what Zain paid with on his post");
check(await hp.locator(".igpost").first().locator(".ig-menu").count() === 0, "she cannot edit his entry");

// ---------- the whole sheet fits: the sentence, every key and the button, nothing behind the pinned button ----------
console.log("the ＋ sheet fits without scrolling");
for (const [w, hgt] of [[320, 548], [320, 568], [375, 553], [375, 667], [390, 844], [430, 932]]) {
  const c = await browser.newContext({ viewport: { width: w, height: hgt }, isMobile: true, hasTouch: true });
  const p = await c.newPage(); await login(p, "a@duo.test"); await calm(p);
  await openSheet(p);
  const m = await p.evaluate(() => {
    const s = document.querySelector(".sheet.show"), r = (el) => el.getBoundingClientRect(), keys = [...s.querySelectorAll(".keys button")];
    return { scroll: s.scrollHeight - s.clientHeight, top: r(s).top, say: r(s.querySelector(".say")).top, key: r(keys.at(-1)).bottom, keyH: r(keys[0]).height, saveTop: r(s.querySelector(".save-btn")).top, saveBottom: r(s.querySelector(".save-btn")).bottom, vh: innerHeight };
  });
  const orphan = await p.evaluate(() => [...document.querySelectorAll(".sheet.show .say-g")].some((g) => g.getClientRects().length > 1));
  check(!orphan, `${w}×${hgt}: no comma or full stop stranded at the start of a line`);
  check(m.scroll <= 1 && m.key <= m.saveTop && m.saveBottom <= m.vh && m.say >= m.top, `${w}×${hgt}: sentence, keys and button all visible (keys ${Math.round(m.keyH)}px tall)`);
  if (w === 390 && hgt === 844) await p.screenshot({ path: `${OUT}/07_sheet_390.png` });
  await c.close();
}

// ---------- dark mode look ----------
await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
await openSheet(zp); await zp.locator(".keys button", { hasText: /^7$/ }).click(); await word(zp, 1).click(); await zp.waitForSelector(".sheet.show .tile"); await zp.waitForTimeout(400);
await zp.screenshot({ path: `${OUT}/08_sheet_dark_320.png` });
await word(zp, 2).click(); await zp.click(".pick-row .pick.add"); await zp.waitForSelector(".acct-form"); await zp.waitForTimeout(400);
await zp.screenshot({ path: `${OUT}/09_add_card_dark_320.png` });
await zp.evaluate(() => { document.documentElement.dataset.theme = "light"; });
await word(zp, 3).click(); await zp.locator(".pick-row .pick", { hasText: "another day" }).click(); await zp.waitForSelector(".sheet.show .pick-cal"); await zp.waitForTimeout(900);
check(await inView(zp, ".sheet.show .save-btn"), "with the calendar open the button is still on screen");
check(await zp.evaluate(() => { const c = document.querySelector(".sheet.show .pick-cal").getBoundingClientRect(), b = document.querySelector(".sheet.show .save-btn").getBoundingClientRect(); return c.bottom <= b.top + 2; }), "and the whole calendar has scrolled clear of it");
await zp.screenshot({ path: `${OUT}/10_calendar_320.png` });

// ---------- cleanup: the test expense and the test card ----------
await cleanup();
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + real.slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
