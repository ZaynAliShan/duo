#!/usr/bin/env node
/** Forget-me-nots ("the house menu") walk-through, as both of you: the chalkboard sign on the Corkboard with today's
 *  special, the board (tags for your person / yours / ours, menu lines, a countdown, the allergy notice), filling a
 *  blank one in, quiz me (face down → tap to check → score), on a small phone, a normal phone, a tablet and a laptop,
 *  light and dark. It fills a few sample answers first and puts every forget-me-not back exactly as it was at the end.
 *  Screenshots: shots/fmn.   Usage: node scripts/ui-fmn.mjs [baseUrl]   (needs the compose stack + the test couple) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { daysUntil } from "../lib/fmn.js";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/fmn", import.meta.url).pathname;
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

// ── sample answers (about half), put back at the end ──
const { data: users } = await admin.auth.admin.listUsers();
const uid = (e) => users.users.find((u) => u.email === e)?.id;
const A = uid("a@duo.test"), B = uid("b@duo.test");
const { data: prof } = await admin.from("profiles").select("id,couple_id,display_name").in("id", [A, B]);
const couple = prof.find((p) => p.id === A).couple_id;
const { data: before } = await admin.from("facts").select("id,about_profile_id,label,value").eq("couple_id", couple);
const soon = new Date(Date.now() + 12 * 864e5).toLocaleDateString("en-GB", { day: "numeric", month: "short" });
const SAMPLE = {
  [B]: { "Birthday": "14 Mar", "Coffee/tea order": "doodh patti, less sugar", "Color": "dusty pink", "Comfort food": "daal chawal + achaar", "Allergies": "none, but no coriander, ever", "Shoe size": "38" },
  [A]: { "Birthday": soon, "Coffee/tea order": "iced latte", "Comfort food": "nihari, extra ginger", "Clothing sizes": "M · 32 waist" },
  null: { "Anniversary": "22 Feb", "Our movie": "Before Sunrise" },
};
const restore = async () => { for (const f of before) await admin.from("facts").update({ value: f.value, label: f.label }).eq("id", f.id); await admin.from("facts").delete().eq("couple_id", couple).not("id", "in", `(${before.map((f) => f.id).join(",")})`); };
for (const f of before) { const v = SAMPLE[f.about_profile_id]?.[f.label]; if (v != null) await admin.from("facts").update({ value: v }).eq("id", f.id); }

const browser = await chromium.launch();
const bail = async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await restore(); await browser.close(); process.exit(1); };
process.on("uncaughtException", bail); process.on("unhandledRejection", bail);
const board = async (p) => { await p.goto(BASE + "/notes"); await p.waitForSelector(".mn-sign"); await calm(p); };

for (const [email, who, partner, sizes] of [["a@duo.test", "zain", "Hamna", [[390, 844, true], [1280, 860, false]]], ["b@duo.test", "hamna", "Zain", [[320, 568, true], [700, 1000, true], [1280, 860, false]]]]) {
  for (const [w, h, mobile] of sizes) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    const p = await c.newPage(); watch(p, `${who} ${w}`);
    await login(p, email); await calm(p);
    console.log(`${who} · ${w}×${h}`);
    await board(p);
    const sign = await p.locator(".ms-rot > span").allTextContents();
    check(sign.length >= 1 && sign.every((t) => !/^nothing/.test(t)), `today's special has ${sign.length} line(s): ${sign[0]}`);
    check(!sign.join(" ").includes(who === "zain" ? "iced latte" : "doodh patti"), "…never about yourself");
    await p.waitForTimeout(600);
    await p.locator(".mn-sign").screenshot({ path: `${OUT}/${who}_${w}_sign.png` });
    await p.screenshot({ path: `${OUT}/${who}_${w}_corkboard.png` });
    check(await noSideScroll(p), "nothing scrolls sideways on the corkboard");

    await p.click(".mn-sign"); await p.waitForSelector(".mn-board");
    check((await p.locator(".mn-title").textContent()).trim() === `${partner}'s usual`, `opens on ${partner}'s usual`);
    check(await p.locator(".mn-tag").count() === 3, "three tags: theirs, yours, ours");
    if (who === "zain") {
      check(await p.locator(".mn-notice", { hasText: "coriander" }).count() === 1, "allergies become the allergy notice");
      const toBday = daysUntil("14 Mar"); // date-proof (it said 98, true only on 6 Dec — Reviewer 5)
      check(await p.locator(".mn-cd", { hasText: `${toBday} days to go` }).count() === 1, `her birthday counts down (${toBday} days)`);
    } else check(await p.locator(".mn-cd.soon").count() === 1 && await p.locator(".mn-ring").count() === 1, "his birthday is soon → chalk circle");
    await p.screenshot({ path: `${OUT}/${who}_${w}_board.png`, fullPage: true });
    check(await noSideScroll(p), "nothing scrolls sideways on the board");

    if (w === 390 || w === 1280 && who === "hamna") {
      // fill a blank one in, then clear it again
      const blank = p.locator(".mn-item.blank").first();
      const label = (await blank.locator(".mn-t").textContent()).trim();
      await blank.locator(".mn-v").click(); await p.keyboard.type("Peanut Pik"); await p.keyboard.press("Enter");
      await p.waitForSelector(".mn-item.write"); await p.waitForTimeout(1200);
      check(await p.locator(".mn-item", { hasText: "Peanut Pik" }).count() === 1, `filling "${label}" chalks it on`);
      await p.screenshot({ path: `${OUT}/${who}_${w}_filled.png`, fullPage: true });
      const row = p.locator(".mn-item", { hasText: "Peanut Pik" });
      await row.locator(".mn-v").click(); await p.keyboard.press(process.platform === "darwin" ? "Meta+A" : "Control+A"); await p.keyboard.press("Backspace"); await p.keyboard.press("Enter");
      await p.waitForTimeout(800);
      check(await p.locator(".mn-item", { hasText: "Peanut Pik" }).count() === 0, "…and emptying it makes it a blank again");
    }

    // quiz me
    await p.click(".mn-quiz"); await p.waitForTimeout(300);
    const qs = p.locator(".mn-q"); const n = await qs.count();
    check(n >= 3 && await p.locator(".mn-hide").count() === n, `quiz me hides all ${n} answers`);
    check(await p.locator(".mn-add, .mn-item.blank").count() === 0, "…blanks and ＋ step aside while quizzing");
    await qs.nth(0).click(); await qs.nth(1).click(); await p.waitForTimeout(1200);
    check((await p.locator(".mn-sub").textContent()).includes(`2 of ${n} checked`), "tapping two shows them and counts 2");
    await p.screenshot({ path: `${OUT}/${who}_${w}_quiz.png`, fullPage: true });
    for (let i = 2; i < n; i++) await qs.nth(i).click();
    await p.waitForTimeout(300);
    check((await p.locator(".mn-sub").textContent()).includes(`know ${partner}`), "all checked → you know them so well");
    await p.click(".mn-quiz"); await p.waitForTimeout(200);
    check(await p.locator(".mn-q").count() === 0, "done ends the quiz");
    await p.getByRole("tab", { name: "Yours", exact: true }).click(); await p.waitForTimeout(300);
    check(await p.locator(".mn-quiz").count() === 0 && (await p.locator(".mn-title").textContent()).trim() === "Your usual", "no quiz on your own board");
    await p.getByRole("tab", { name: "Ours", exact: true }).click(); await p.waitForTimeout(300);
    check((await p.locator(".mn-title").textContent()).trim() === "Our usual", "Ours → Our usual");

    if (w === 390 || (w === 1280 && who === "hamna")) {
      await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
      await p.locator(".mn-tag").first().click(); await p.waitForTimeout(300);
      await p.screenshot({ path: `${OUT}/${who}_${w}_board_dark.png`, fullPage: true });
      await p.click(".gh-back"); await p.waitForSelector(".mn-sign"); await p.waitForTimeout(600);
      await p.screenshot({ path: `${OUT}/${who}_${w}_corkboard_dark.png` });
    }
    await c.close();
  }
}
await restore();
const { data: after } = await admin.from("facts").select("id,label,value").eq("couple_id", couple);
check(after.length === before.length && before.every((f) => after.find((x) => x.id === f.id)?.value === f.value), "every forget-me-not is back as it was");
console.log(errors.length ? "\nconsole errors:\n  " + errors.join("\n  ") : "\nno console errors");
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : "\nall good 💛");
process.exit(fails || errors.length ? 1 : 0);
