#!/usr/bin/env node
/** Our scrapbook walk-through, as both of you, in Chromium and WebKit (Safari's engine): /mems lands on /scrapbook, the
 *  menu says "Our scrapbook", the book opens on the latest page, the folded corner / ← → / a drag turn it, a drag let
 *  go early falls back, the 🔖 tab jumps to the bookplate, a keepsake opens close up and Esc closes it, nothing scrolls
 *  sideways, and on a phone the book stops above the ＋ button. It saves nothing. Screenshots (incl. a page held
 *  mid-turn, to catch Safari showing the front of a page through its back): shots/scrapbook.
 *  Usage: node scripts/ui-scrapbook.mjs [baseUrl]   (needs the compose stack; `npx playwright install webkit` once) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const pw = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium webkit`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/scrapbook", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });
// the month of the test couple's newest keepsake (a moment or a check-in), in the couple's time — not a fixed
// "December", so the suite still passes next month
const LATEST_MONTH = await (async () => {
  const uid = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === "a@duo.test").id;
  const { data: p } = await admin.from("profiles").select("couple_id,couples(timezone)").eq("id", uid).single();
  const tz = p.couples?.timezone || "Asia/Karachi";
  const { data: m } = await admin.from("entries").select("happened_at").eq("couple_id", p.couple_id).eq("kind", "moment").order("happened_at", { ascending: false }).limit(1);
  const { data: c } = await admin.from("checkins").select("day").eq("couple_id", p.couple_id).order("day", { ascending: false }).limit(1);
  const k = [m?.[0] && new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(m[0].happened_at)), c?.[0]?.day].filter(Boolean).sort().at(-1);
  return new Date((k || new Date().toISOString().slice(0, 10)) + "T12:00:00").toLocaleString("en-US", { month: "long" });
})();

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const SEEN = { welcomed: true, firstEntry: true, seenTabs: { today: 1, feed: 1, goals: 1, scrapbook: 1, mems: 1, notes: 1, cycle: 1, cal: 1, us: 1, spending: 1, budget: 1, accounts: 1, office: 1 } };
async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  await page.evaluate((s) => localStorage.setItem("duo-nux-v2", JSON.stringify(s)), SEEN);
}
const errors = [];
const noted = new Set();
// WebKit reports a fetch cut off by leaving a page as "access control checks": noted, not counted (not this page's)
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|Content Security Policy/.test(m.text())) errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => { if (/due to access control checks/.test(e.message) && !/scrapbook/.test(e.message)) noted.add(e.message.split("?")[0]); else errors.push(`${who}: PAGEERROR ${e.message}`); }); };
const where = (p) => p.locator(".sb-book").getAttribute("aria-label");
const settle = (p) => p.waitForTimeout(1100);

const RUNS = [
  ["chromium", "a@duo.test", "zain", [[390, 844, true], [1280, 860, false]]],
  ["chromium", "b@duo.test", "hamna", [[320, 568, true], [700, 1000, true], [1280, 860, false]]],
  ["webkit", "a@duo.test", "zain", [[390, 844, true], [1280, 860, false]]],
];
for (const [engine, email, who, sizes] of RUNS) {
  const browser = await pw[engine].launch();
  for (const [w, h, mobile] of sizes) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: engine === "chromium" && mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    const p = await c.newPage(); const tag = `${engine} ${who} ${w}`; watch(p, tag);
    console.log(tag + "×" + h);
    await login(p, email);
    await p.goto(BASE + "/mems"); await p.waitForURL(/\/scrapbook/); await p.waitForSelector(".sb-book[style*='width']");
    check(p.url().endsWith("/scrapbook"), "/mems lands on /scrapbook");
    await p.waitForTimeout(900);
    const navText = await p.locator(w >= 900 ? ".side" : ".tabbar").innerText().catch(() => "");
    if (w >= 900) check(navText.includes("Our scrapbook"), "the menu says Our scrapbook");
    const start = await where(p); const n = +start.match(/of (\d+)/)[1];
    const latest = await p.evaluate(() => { const t = [...document.querySelectorAll(".sb-base .sb-washi")].map((e) => e.textContent); return t.join(" | "); });
    check(new RegExp(`${LATEST_MONTH}|continued`).test(latest), `opens on the latest page — ${LATEST_MONTH} (${start}: ${latest})`);
    await p.screenshot({ path: `${OUT}/${engine}-${who}-${w}-open.png` });
    check(await p.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing scrolls sideways");
    if (mobile) {
      const b = await p.locator(".sb-book").boundingBox(), fab = await p.locator(".fab").boundingBox().catch(() => null);
      if (fab && h >= 700) check(b.y + b.height <= fab.y + 2, `the book stops above the ＋ (${Math.round(b.y + b.height)} ≤ ${Math.round(fab.y)})`);
    }
    // the 🔖 tab → the bookplate, then the corner forward
    await p.locator(".sb-tabs button").first().click(); await settle(p);
    check(await p.locator(".sb-base .sb-plate").count() > 0, "🔖 opens the bookplate");
    await p.locator(".sb-base.r .sb-ear:not(.l)").click(); await settle(p);
    check((await where(p)) !== start && (await p.locator(".sb-base .sb-plate").count()) === (w >= 900 ? 0 : 0), `the folded corner turns the page (${await where(p)})`);
    // keys
    const before = await where(p);
    await p.keyboard.press("ArrowLeft"); await settle(p);
    check((await where(p)) !== before, "← turns back");
    await p.keyboard.press("ArrowRight"); await settle(p);
    check((await where(p)) === before, "→ turns forward again");
    // a drag: held half way (screenshot — Safari must show the back of the page, never the front mirrored), then let go
    const pb = await p.locator(".sb-pages").boundingBox(), y = pb.y + pb.height * 0.45, x0 = pb.x + pb.width * 0.9;
    await p.mouse.move(x0, y); await p.mouse.down();
    await p.mouse.move(x0 - 40, y, { steps: 4 }); await p.mouse.move(x0 - (w >= 900 ? pb.width * 0.32 : pb.width * 0.25), y, { steps: 6 });
    await p.screenshot({ path: `${OUT}/${engine}-${who}-${w}-midturn.png` });
    if (w >= 900) { // past 90°: the front face must be hidden, the back face showing
      const vis = await p.evaluate(() => [getComputedStyle(document.querySelector(".sb-face.front")).visibility, getComputedStyle(document.querySelector(".sb-face.back")).visibility]);
      check(vis[0] === "hidden" && vis[1] === "visible", `held past half way, the page shows its back, not its front through it (${vis})`);
    }
    await p.mouse.up(); await settle(p);
    check((await where(p)) !== before, "a long drag turns the page");
    await p.keyboard.press("ArrowLeft"); await settle(p);
    const b2 = await where(p);
    // slowly, like a hesitant finger (a quick flick would turn it, on purpose)
    await p.mouse.move(x0, y); await p.mouse.down();
    for (let k = 1; k <= 4; k++) { await p.mouse.move(x0 - k * 10, y); await p.waitForTimeout(60); }
    await p.waitForTimeout(220); await p.mouse.up(); await settle(p);
    check((await where(p)) === b2, "a short drag falls back");
    // close up
    await p.locator(".sb-tabs button").last().click(); await settle(p);
    await p.locator(".sb-base .sbk").first().click(); await p.waitForTimeout(500);
    check(await p.locator(".sb-lb.show").count() === 1, "a keepsake opens close up");
    await p.screenshot({ path: `${OUT}/${engine}-${who}-${w}-closeup.png` });
    await p.keyboard.press("Escape"); await p.waitForTimeout(300);
    check(await p.locator(".sb-lb.show").count() === 0, "Esc closes it");
    check(n >= 2, `the book has ${n} pages`);
    await c.close();
  }
  await browser.close();
}
if (noted.size) console.log("\nnoted (WebKit, a request cut off by navigating, not this page):\n" + [...noted].join("\n"));
console.log(errors.length ? "\nconsole errors:\n" + errors.join("\n") : "\nno console errors");
console.log(fails || errors.length ? `\n${fails} failed` : "\nall good 💛");
process.exit(fails || errors.length ? 1 : 0);
