#!/usr/bin/env node
/** Goals (D · rings & tiles) walk-through, as both of you: the hub (ring, who put in what, this month, jar tiles,
 *  the next dream), Saving jars (quick amounts open the add sheet already filled in, history), the Bucket list
 *  (tick → done together → undo), light and dark, on the smallest phone, a normal phone, a tablet and a laptop.
 *  It saves nothing: the add sheet is closed unsaved and a ticked dream is unticked again. Screenshots: shots/goals.
 *  Usage: node scripts/ui-goals.mjs [baseUrl]   (needs the compose stack and some jars + dreams) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/goals", import.meta.url).pathname;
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
}
const calm = async (page) => { await page.waitForTimeout(700); for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); } };
const noSideScroll = async (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const errors = [];
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`)); };

const browser = await chromium.launch();
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n")[0]); await browser.close(); process.exit(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await browser.close(); process.exit(1); });
const hub = async (p) => { await p.goto(BASE + "/goals"); await p.waitForSelector(".gl-hero"); await calm(p); await p.waitForTimeout(500); };

for (const [email, who, sizes] of [["a@duo.test", "zain", [[390, 844, true], [1280, 860, false]]], ["b@duo.test", "hamna", [[320, 568, true], [700, 1000, true], [1280, 860, false]]]]) {
  for (const [w, h, mobile] of sizes) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    const p = await c.newPage(); watch(p, `${who} ${w}`);
    await login(p, email); await calm(p);
    console.log(`${who} · ${w}×${h}`);
    await hub(p);
    const v = await p.locator(".gl-hero .v").textContent();
    check(/^Rs [\d,]+$/.test(v.trim()), `the hub says what's in the jars (${v.trim()})`);
    check(await p.locator(".gl-legend li").count() === await p.locator(".gl-tile").count(), `one legend line and one tile per jar (${await p.locator(".gl-tile").count()})`);
    check((await p.locator(".gl-hero .gl-split .k").textContent()).startsWith("you ·"), "who put in what starts with you");
    check(await p.locator(".gl-tile .gl-chip").count() === await p.locator(".gl-tile").count(), "every tile has its chip");
    check(await noSideScroll(p), "nothing scrolls sideways");
    const over = await p.locator(".gl-hero, .gl-card").evaluateAll((els) => els.filter((e) => e.getBoundingClientRect().right > innerWidth + 1).length);
    check(over === 0, "the cards stay inside the screen");
    // nothing on a tile wraps onto a second line
    const wraps = await p.locator(".gl-tile .nm, .gl-tile .amt, .gl-chip").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 1 || e.scrollWidth > e.clientWidth + 1).length);
    check(wraps === 0, "tile names, amounts and chips each fit on one line");
    await p.screenshot({ path: `${OUT}/${who}_${w}_hub.png`, fullPage: true });

    await p.click("#hubJarsCard"); await p.waitForSelector(".gl-jarcard"); await p.waitForTimeout(400);
    check(await p.locator(".gl-jarcard").count() > 0, "Saving jars opens");
    const jarWraps = await p.locator(".gl-fact, .gl-seg .contrib, .gl-amt b").evaluateAll((els) => els.filter((e) => e.getClientRects().length > 1 || e.scrollWidth > e.clientWidth + 1 || e.getBoundingClientRect().height > 60).length);
    check(jarWraps === 0, "on a jar card the amount, the two facts and every quick button stay on one line");
    const segRows = await p.locator(".gl-jarcard").first().locator(".gl-seg .contrib").evaluateAll((els) => new Set(els.map((e) => Math.round(e.getBoundingClientRect().top))).size);
    check(segRows <= 1, "the quick amounts sit in one row");
    check(await noSideScroll(p), "…nothing scrolls sideways there either");
    await p.screenshot({ path: `${OUT}/${who}_${w}_jars.png`, fullPage: true });
    const first = p.locator(".gl-jarcard").first();
    // decision 22: the quick amounts say Rs and never add more than what's left (left = "Rs X to go")
    const capped = await p.locator(".gl-jarcard").evaluateAll((cards) => cards.every((c) => {
      const left = Number((c.querySelector(".gl-fact b")?.textContent || "").replace(/[^\d.]/g, ""));
      return [...c.querySelectorAll(".gl-seg .contrib:not(.fill)")].every((b) => {
        const m = b.textContent.replace(/\s/g, " ").match(/^\+Rs (\d+)k$/); return !!m && Number(m[1]) * 1000 < left; });
    }));
    check(capped, "every quick amount says “+Rs …k” and is less than what's left in its jar (fill it adds the rest)");
    if (await first.locator(".gl-seg .contrib:not(.fill)").count()) {
      await first.locator(".gl-seg .contrib:not(.fill)").first().click(); await p.waitForSelector(".sheet.show .amt-input");
      const typed = await p.waitForFunction(() => document.querySelector(".sheet.show .amt-input")?.value === "1000", null, { timeout: 2000 }).then(() => true, () => false);
      check(typed, "+Rs 1k opens the add sheet with 1000 already in");
      await p.keyboard.press("Escape"); await p.waitForTimeout(400);
      await first.locator(".contrib.other").click(); await p.waitForSelector(".sheet.show .amt-input");
      check(await p.locator(".sheet.show .amt-input").inputValue() === "", "other… opens it empty");
      await p.keyboard.press("Escape"); await p.waitForTimeout(400);
    }
    await first.locator(".gl-h-foot button").first().click(); await p.waitForSelector("#goalHistory");
    check(true, "the history opens from the jar");
    await p.click("#goalHistory .gh-back"); await p.waitForSelector(".gl-jarcard");

    await hub(p); await p.click("#hubBucketCard"); await p.waitForSelector(".gl-bucket");
    const todo = p.locator(".gl-dream-main").first();
    if (await todo.count()) {
      const title = (await todo.locator("b").textContent()).trim();
      await todo.click(); await p.waitForTimeout(1200);
      const nowDone = await p.locator(".gl-done-i", { hasText: title }).count();
      check(nowDone === 1, `ticking "${title}" moves it to done together`);
      await p.screenshot({ path: `${OUT}/${who}_${w}_bucket.png`, fullPage: true });
      await p.locator(".gl-done-i", { hasText: title }).locator("button").first().click(); await p.waitForTimeout(1200);
      check(await p.locator(".gl-dream", { hasText: title }).count() === 1, "…and tapping it there undoes it");
    } else await p.screenshot({ path: `${OUT}/${who}_${w}_bucket.png`, fullPage: true });
    check(await noSideScroll(p), "nothing scrolls sideways on the bucket list");

    if (w === 390 || (w === 1280 && who === "hamna")) {
      await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await hub(p); await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await p.waitForTimeout(300);
      await p.screenshot({ path: `${OUT}/${who}_${w}_hub_dark.png`, fullPage: true });
    }
    await c.close();
  }
}
console.log(errors.length ? "\nconsole errors:\n  " + errors.join("\n  ") : "\nno console errors");
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : "\nall good 💛");
process.exit(fails || errors.length ? 1 : 0);
