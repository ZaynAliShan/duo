#!/usr/bin/env node
/** Framing a profile photo (PhotoCrop, 7 Dec), as test Zain on a phone and a laptop: Us → You → change photo opens
 *  the crop step with the photo in it; drag, the zoom slider and the scroll wheel move it; "use this photo" saves a
 *  640×640 JPEG and the face changes. Puts test Zain's own photo back and removes what it uploaded.
 *  Usage: node scripts/ui-photo.mjs [baseUrl]   (needs the compose stack) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/photo", import.meta.url).pathname;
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

const PHOTO = new URL("../public/og.png", import.meta.url).pathname; // a wide picture, so there's room to move it
const zainId = (await admin.auth.admin.listUsers()).data.users.find((u) => u.email === "a@duo.test").id;
const { data: zain } = await admin.from("profiles").select("id, avatar_url").eq("id", zainId).single();
const made = [];
try {
  for (const [w, h, phone] of [[390, 844, true], [1280, 860, false]]) {
    const ctx = await browser.newContext({ viewport: { width: w, height: h }, hasTouch: phone, isMobile: phone });
    const p = await ctx.newPage(); watch(p, `${w}px`);
    await login(p, "a@duo.test");
    await p.goto(BASE + "/us"); await p.waitForSelector(".us-hero"); await calm(p); await p.waitForTimeout(1200);
    await p.locator("button", { hasText: /name, colour, photo/ }).first().click();
    await p.waitForSelector(".sheet.us-sheet.show"); await p.waitForTimeout(450);
    await p.locator(".us-photo input[type=file]").setInputFiles(PHOTO);
    await p.waitForSelector(".sheet.crop-sheet.show .crop-frame img"); await p.waitForTimeout(500);
    check(true, `${w}px: picking a photo opens "frame your photo" with the photo in it`);
    const before = await p.locator(".crop-frame img").evaluate((el) => el.style.transform);
    const box = await p.locator(".crop-frame").boundingBox();
    await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.down();
    await p.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2, { steps: 6 }); await p.mouse.up();
    const dragged = await p.locator(".crop-frame img").evaluate((el) => el.style.transform);
    check(dragged !== before, `${w}px: dragging moves the photo`);
    await p.locator(".crop-zoom input").fill("2");
    check(Number(await p.locator(".crop-zoom input").inputValue()) === 2, `${w}px: the slider zooms`);
    if (!phone) {
      const z0 = await p.locator(".crop-frame img").evaluate((el) => el.getBoundingClientRect().width);
      await p.mouse.move(box.x + box.width / 2, box.y + box.height / 2); await p.mouse.wheel(0, -300); await p.waitForTimeout(200);
      const z1 = await p.locator(".crop-frame img").evaluate((el) => el.getBoundingClientRect().width);
      check(z1 > z0, `${w}px: scrolling over it zooms in`);
    }
    check(await noSideScroll(p), `${w}px: nothing scrolls sideways`);
    await p.screenshot({ path: `${OUT}/crop-${w}.png` });
    await p.locator(".crop-sheet .save-btn").click();
    await p.waitForFunction(() => !document.querySelector(".sheet.crop-sheet.show"), null, { timeout: 15000 });
    await p.waitForTimeout(500);
    const { data: now } = await admin.from("profiles").select("avatar_url").eq("id", zain.id).single();
    check(now.avatar_url && now.avatar_url !== zain.avatar_url && !made.includes(now.avatar_url), `${w}px: "use this photo" saves it as the profile photo`);
    if (now.avatar_url && now.avatar_url !== zain.avatar_url) made.push(now.avatar_url);
    const { data: file } = await admin.storage.from("avatars").download(now.avatar_url);
    const b64 = Buffer.from(await file.arrayBuffer()).toString("base64");
    const dims = await p.evaluate(async (d) => { const i = new Image(); i.src = "data:image/jpeg;base64," + d; await i.decode(); return [i.naturalWidth, i.naturalHeight]; }, b64);
    check(dims[0] === 640 && dims[1] === 640, `${w}px: what's saved is the framed square, 640×640 (${dims.join("×")})`);
    await ctx.close();
  }
} finally {
  await admin.from("profiles").update({ avatar_url: zain.avatar_url }).eq("id", zain.id);
  if (made.length) await admin.storage.from("avatars").remove(made);
  console.log(`  (test Zain's own photo put back; ${made.length} test photo(s) removed)`);
}
check(!errors.length, "no console errors" + (errors.length ? ": " + errors.slice(0, 3).join(" | ") : ""));
await browser.close();
console.log(fails ? `\n${fails} check(s) failed` : "\nphoto framing clean 💛");
process.exit(fails ? 1 : 0);
