#!/usr/bin/env node
/** Us (C · warm & clear) walk-through, as both of you: the hero (faces, days together, the bar, the next monthly mark),
 *  keepsakes, last month's letter (opens, comes out of the envelope, tucks back), every settings row's sheet,
 *  the dark-mode switch (flipped back), /us#accounts and /us#dates opening their sheets, light and dark (the app's own switch), on the
 *  smallest phone, a normal phone and a laptop. It saves nothing. Screenshots: shots/us.
 *  Usage: node scripts/ui-us.mjs [baseUrl]   (needs the compose stack) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/us", import.meta.url).pathname;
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
const open = async (p, hash = "") => { await p.goto(BASE + "/us" + hash); await p.waitForSelector(".us-hero"); await calm(p); await p.waitForTimeout(1600); };
const sheetUp = async (p) => { await p.waitForSelector(".sheet.us-sheet.show"); await p.waitForTimeout(450); };
const sheetDown = async (p) => { await p.locator(".sheet.us-sheet.show .us-done").click(); await p.waitForTimeout(450); };

for (const [email, who, other, sizes] of [["a@duo.test", "zain", "Hamna", [[390, 844, true], [1280, 860, false]]], ["b@duo.test", "hamna", "Zain", [[320, 568, true], [1280, 860, false]]]]) {
  for (const [w, h, mobile] of sizes) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    const p = await ctx.newPage(); watch(p, who);
    await login(p, email); await open(p);
    console.log(`${who} · ${w}×${h}`);

    // hero
    const hero = (await p.locator(".us-hero").innerText()).replace(/\s+/g, " ");
    check(hero.includes(other) && /\d+ days together/.test(hero), "hero: both names and days together — " + hero.slice(0, 90));
    check(await p.locator(".us-hero .us-face").count() === 2 && await p.locator(".us-heart").count() === 1, "two faces joined by a heart");
    check(/· \w{3} \d+ \w{3}|today!/.test(await p.locator(".us-rib").innerText()), "the ribbon names the next monthly mark: " + await p.locator(".us-rib").innerText());
    check(await p.locator(".us-bar i:visible").count() === 1, "the bar to the next hundred days shows once");
    await p.screenshot({ path: `${OUT}/${who}_${w}_top.png` });

    // keepsakes
    check(/Rs [\d,]+/.test(await p.locator(".us-kp-jar .v").innerText()), "saved together: " + await p.locator(".us-kp-jar .v").innerText());
    check(await p.locator(".us-week > span").count() === 7, "the streak tile shows the last seven days");
    check(await p.locator(".us-kp-goal .v").count() === 1, "the goals tile: " + (await p.locator(".us-kp-goal").innerText()).replace(/\s+/g, " "));

    // the letter
    const env = p.locator(".us-env");
    await env.scrollIntoViewIfNeeded();
    const h0 = (await env.boundingBox()).height;
    const rise = async () => (await p.locator(".us-env-back").boundingBox()).y - (await p.locator(".us-letter").boundingBox()).y;
    const top0 = await rise();
    await env.click(); await p.waitForTimeout(1500);
    const h1 = (await env.boundingBox()).height, top1 = await rise();
    check(h1 > h0 + 60 && top1 > top0 + 100, `the letter comes out of the envelope (envelope ${Math.round(h0)}→${Math.round(h1)}px, letter up ${Math.round(top1 - top0)}px)`);
    check(await env.getAttribute("aria-expanded") === "true" && (await p.locator(".us-env-hint").innerText()).includes("tuck"), "says how to tuck it back in");
    await env.screenshot({ path: `${OUT}/${who}_${w}_letter.png` });
    await env.click(); await p.waitForTimeout(1300);
    check(Math.abs((await env.boundingBox()).height - h0) < 3, "and tucks back in");

    // every settings row opens its sheet
    for (const [row, title] of [[/name, colour, photo/, "You"], [/Together since/, "Our dates"], [/What "today" means/, "What \"today\" means"], [/shared by you both/, "Categories"], [/My cards/, "My cards"], [/Sign out, leave/, "The door"]]) {
      await p.locator("button.us-li", { hasText: row }).click(); await sheetUp(p);
      check((await p.locator(".sheet.us-sheet.show .us-sh-t").innerText()).startsWith(title), `row → ${title} sheet`);
      if (title === "Our dates") check(await p.locator(".sheet.show .us-soon").count() >= 2, "dates sheet lists what's coming");
      if (title === "The door") {
        await p.locator(".sheet.show .link-btn", { hasText: "leave this Duo" }).click();
        check(await p.locator(".sheet.show .link-btn", { hasText: "yes, leave" }).count() === 1, "leaving asks twice (not pressed)");
      }
      if (w === 390 && title === "You") await p.screenshot({ path: `${OUT}/${who}_${w}_you.png` });
      await sheetDown(p);
    }
    check(await p.locator(".sheet.show .link-btn", { hasText: "yes, leave" }).count() === 0, "closing the door sheet disarms it");

    // the cycle row: only for whoever's cycle it is
    const cyc = await p.locator(".us-li", { hasText: "Cycle sharing" }).count();
    check(who === "hamna" ? cyc === 1 : cyc === 0, `cycle sharing row ${cyc ? "shown" : "hidden"} for ${who}`);

    // dark mode switch, then back
    const before = await p.evaluate(() => document.documentElement.dataset.theme || "");
    await p.locator("[aria-label='dark mode']").click(); await p.waitForTimeout(700);
    await p.screenshot({ path: `${OUT}/${who}_${w}_flip.png`, fullPage: true });
    await p.locator("[aria-label='dark mode']").click(); await p.waitForTimeout(400);
    check(await p.evaluate(() => document.documentElement.dataset.theme || "") === before, "dark mode switch flips and flips back");

    check(await noSideScroll(p), "no sideways scroll");
    await p.evaluate(() => scrollTo(0, 0)); await p.waitForTimeout(300);
    await p.screenshot({ path: `${OUT}/${who}_${w}_full.png`, fullPage: true });

    // hashes open their sheets
    await open(p, "#accounts"); await sheetUp(p);
    check(await p.locator(".sheet.us-sheet.show #accounts").count() === 1, "/us#accounts opens My cards & cash");
    await open(p, "#dates"); await sheetUp(p);
    check((await p.locator(".sheet.us-sheet.show .us-sh-t").innerText()).startsWith("Our dates"), "/us#dates opens Our dates");
    await ctx.close();
  }
}
check(!errors.length, "no console errors" + (errors.length ? ":\n    " + errors.slice(0, 6).join("\n    ") : ""));
await browser.close();
console.log(fails ? `\n${fails} failed` : "\nall good"); process.exit(fails ? 1 : 0);
