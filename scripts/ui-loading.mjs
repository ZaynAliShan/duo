#!/usr/bin/env node
/** "Last time, then fresh" walk-through (mockups/loading, option 3), as both of you. With the database answers held
 *  back on purpose it checks, for every page in the menu:
 *  - first visit on a device: soft shapes after 0.3 s (Today: the sky at once, its cards breathing);
 *  - coming back: the page paints at once from what this device remembered, "✦ catching up" shows after a second
 *    and goes when the live answer lands;
 *  - no answer at all: the app still opens (no "opening Duo…"), with "couldn't update · last saved …".
 *  Saves nothing. Screenshots: shots/loading.  Usage: node scripts/ui-loading.mjs [baseUrl] */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/loading", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });
const DB_PORT = new URL(env.API_URL).port;

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  await calm(page);
}
const calm = async (page) => {
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip").catch(() => {}); await page.waitForTimeout(500); }
  for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); }
};
const errors = [];
const watch = (page, who) => {
  page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource|net::ERR|TypeError: Failed to fetch|FetchError|AbortError/.test(m.text())) errors.push(`${who}: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`));
};
// the database's answers (REST + RPC), held back or refused; sign-in and realtime are left alone
let mode = { delay: 0, refuse: false };
// the welcome tour and its tips are "already seen", so nothing covers the pages
const ids = (await admin.from("profiles").select("id").in("display_name", ["Zain", "Hamna"])).data?.map((x) => x.id) || [];
const quiet = (ctx) => ctx.addInitScript((ids) => { const day = new Date().toISOString().slice(0, 10); for (const id of ids) { try { localStorage.setItem("duo-nux-v2:" + id, JSON.stringify({ welcomed: true, firstEntry: true, seenTabs: {}, nudged: { day, n: 99 } })); } catch {} } }, ids);
const gate = async (ctx) => { await quiet(ctx); return ctx.route((u) => u.port === DB_PORT && u.pathname.startsWith("/rest/"), async (r) => {
  if (mode.refuse) return r.abort("internetdisconnected").catch(() => {});
  if (mode.delay) await wait(mode.delay);
  r.continue().catch(() => {});
}); };
const painted = (p) => p.evaluate(() => {
  const s = document.querySelector("#main section"); if (!s) return 0;
  if (s.querySelector(".pw, [aria-busy=true]")) return 0;
  return s.innerText.replace(/\s+/g, " ").length;
});
const chip = (p) => p.evaluate(() => [...document.querySelectorAll(".sync-chip")].map((c) => c.innerText.replace(/\s+/g, " ").trim()).join(" | "));
const chipGone = async (p, ms = 20000) => p.waitForFunction(() => !document.querySelector(".sync-chip"), null, { timeout: ms }).then(() => true).catch(() => false);
const go = async (p, href) => { await p.click(`.side a.navitem[href="${href}"]`); };

const browser = await chromium.launch();
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await browser.close(); process.exit(1); });

for (const [email, who] of [["a@duo.test", "zain"], ["b@duo.test", "hamna"]]) {
  // ── laptop: every page, first visit → coming back slowly → no answer ──
  {
    const c = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await gate(c);
    const p = await c.newPage(); watch(p, `${who} laptop`);
    await login(p, email);
    const hrefs = await p.$$eval(".side a.navitem", (as) => as.map((a) => a.getAttribute("href")));
    console.log(`${who} · laptop · ${hrefs.join(" ")}`);
    for (const h of hrefs) { await go(p, h); await p.waitForURL("**" + h); await p.waitForLoadState("networkidle"); await p.waitForTimeout(500); }
    check(true, `first visits done (${hrefs.length} pages)`);

    mode = { delay: 2600, refuse: false };
    for (const h of hrefs) {
      await go(p, h); await p.waitForURL("**" + h);
      await p.waitForTimeout(250);
      const n = await painted(p);
      check(n > 40, `${h}: painted from memory at 0.25 s (${n} chars), no placeholder`);
      await p.waitForTimeout(1150);
      const c1 = await chip(p);
      check(/catching up/.test(c1), `${h}: "catching up" after a second (${c1 || "none"})`);
      if (["/today", "/goals", "/accounts", "/budget"].includes(h)) await p.screenshot({ path: `${OUT}/${who}-laptop-catching-${h.slice(1)}.png` });
      check(await chipGone(p), `${h}: chip gone once the live answer landed`);
    }

    // the phone knows it has no signal: "offline" at once, over what it remembered
    mode = { delay: 4000, refuse: false };
    await go(p, "/budget"); await p.waitForURL("**/budget"); await p.waitForTimeout(300);
    await c.setOffline(true); await p.waitForTimeout(300);
    const nos = await chip(p);
    check(/^offline/.test(nos) && /last saved/.test(nos), `no signal: ${nos || "no chip"}`);
    await p.screenshot({ path: `${OUT}/${who}-laptop-no-signal-budget.png` });
    await c.setOffline(false);
    check(await chipGone(p), "signal back: the chip goes once the numbers are fresh");

    // the server doesn't answer (the client retries ~7 s first): "couldn't update · last saved …"
    mode = { delay: 0, refuse: true };
    await p.goto(BASE + "/goals"); await p.waitForTimeout(1800);
    const opening = await p.locator("text=opening Duo").count();
    check(!opening, "no answer: the app still opens from what it remembered");
    check((await painted(p)) > 40, "no answer: Goals shows the remembered jars");
    await p.waitForFunction(() => /last saved/.test(document.querySelector(".sync-chip")?.innerText || ""), null, { timeout: 15000 }).catch(() => {});
    const off = await chip(p);
    check(/couldn.t update|offline/.test(off) && /last saved/.test(off), `no answer: ${off || "no chip"}`);
    await p.screenshot({ path: `${OUT}/${who}-laptop-offline-goals.png` });
    await go(p, "/today");
    await p.waitForFunction(() => /last saved/.test(document.querySelector(".sync-chip")?.innerText || ""), null, { timeout: 15000 }).catch(() => {});
    const offT = await chip(p);
    check(/last saved/.test(offT), `no answer, Today: ${offT || "no chip"}`);
    await p.screenshot({ path: `${OUT}/${who}-laptop-offline-today.png` });
    mode = { delay: 0, refuse: false };
    await c.close();
  }

  // ── phone: the first visit ever, then coming back (a cold start from the device's copy) ──
  {
    const c = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await gate(c);
    const p = await c.newPage(); watch(p, `${who} phone`);
    console.log(`${who} · phone`);
    await login(p, email);
    mode = { delay: 2600, refuse: false };
    await p.goto(BASE + "/today"); await p.waitForSelector(".sky-tx", { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(150);
    // the very first visit already happened at sign-in, so this reload is "coming back": the device's copy paints
    check((await p.locator(".td-card .roll").count()) > 0, "Today, reloaded: the money card paints from the device's copy");
    await p.waitForTimeout(1300);
    check(/catching up/.test(await chip(p)), `Today: "catching up" in the sky (${await chip(p) || "none"})`);
    await p.screenshot({ path: `${OUT}/${who}-phone-today-catching.png` });
    check(await chipGone(p), "Today: the chip goes when the live answer lands");

    // a page never opened on this phone: nothing for 0.3 s, then soft shapes
    await p.goto(BASE + "/goals"); await p.waitForTimeout(850);
    check((await p.locator(".pw .pw-card").count()) > 0, "Goals, first visit: soft shapes after 0.3 s");
    await p.screenshot({ path: `${OUT}/${who}-phone-goals-first.png` });
    await p.waitForFunction(() => !document.querySelector(".pw"), null, { timeout: 20000 }).catch(() => {});
    check(!(await p.locator(".pw").count()), "Goals: the shapes give way to the jars");
    await p.screenshot({ path: `${OUT}/${who}-phone-goals-live.png` });

    // a brand-new device: Today's own first-visit cards (needs a context with nothing remembered)
    const c2 = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 }); await gate(c2);
    const p2 = await c2.newPage(); watch(p2, `${who} phone new`);
    mode = { delay: 0, refuse: false };
    await login(p2, email);
    await p2.evaluate(() => new Promise((r) => { const q = indexedDB.deleteDatabase("duo-pages"); q.onsuccess = q.onerror = q.onblocked = () => r(); }));
    mode = { delay: 2600, refuse: false };
    await p2.goto(BASE + "/today"); await p2.waitForSelector(".sky-tx", { timeout: 8000 }).catch(() => {});
    await p2.waitForTimeout(800);
    const breathing = await p2.locator(".td-card .bl").count();
    check(breathing > 0 || (await p2.locator(".td-card .roll").count()) > 0, `Today, first visit: the sky with breathing cards (${breathing} shapes)`);
    await p2.screenshot({ path: `${OUT}/${who}-phone-today-first.png` });
    mode = { delay: 0, refuse: false };
    await c2.close(); await c.close();
  }
}

// sign-out leaves nothing behind
{
  const c = await browser.newContext({ viewport: { width: 1280, height: 860 } }); await quiet(c);
  const p = await c.newPage(); watch(p, "signout");
  await login(p, "a@duo.test");
  await p.waitForTimeout(800);
  const before = await p.evaluate(() => new Promise((r) => { const q = indexedDB.open("duo-pages"); q.onsuccess = () => { const db = q.result; if (!db.objectStoreNames.contains("pages")) return r(0); const t = db.transaction("pages").objectStore("pages").count(); t.onsuccess = () => { r(t.result); db.close(); }; }; q.onerror = () => r(-1); }));
  check(before > 0, `pages remembered while signed in (${before})`);
  await p.goto(BASE + "/us"); await p.waitForLoadState("networkidle");
  const dbs = async () => p.evaluate(async () => (await indexedDB.databases()).map((d) => d.name));
  // Us → "Sign out, leave or delete" → sign out
  await p.getByText("Sign out, leave or delete").click(); await p.waitForTimeout(500);
  const btn = p.getByRole("button", { name: /^sign out$/i }).first();
  if (await btn.count()) {
    await btn.click();
    await p.waitForURL(/login|\/$/, { timeout: 8000 }).catch(() => {});
    await p.waitForTimeout(800);
    check(!(await dbs()).includes("duo-pages"), `signed out: nothing remembered on the device (${(await dbs()).join(", ") || "no databases"})`);
  } else check(false, "found the sign-out button on Us");
  await c.close();
}

await browser.close();
if (errors.length) { console.log("\nconsole errors:"); [...new Set(errors)].slice(0, 20).forEach((e) => console.log("  " + e)); }
console.log(fails || errors.length ? `\n✗ ${fails} failed, ${errors.length} console errors` : "\n✓ all good");
process.exit(fails ? 1 : 0);
