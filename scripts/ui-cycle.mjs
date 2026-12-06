#!/usr/bin/env node
/** Her cycle ("Our window, four seasons") walk-through, as both of you.
 *  Hamna's local cycles are old (predictions paused), so for each test day it sets her real cycle rows aside,
 *  puts in four 29-day cycles that land today on day 2 / 9 / 16 / 24 / 32 (late), and puts the real rows back
 *  at the end — always, even on a crash (a copy is also written to shots/cycle/backup.json first).
 *  Checks: the season and phase words, the ribbon, no sideways scroll, Zain's fridge note → tick → Hamna sees
 *  "💛 Zain made you chai" → untick, and the paused state on the real data. Light + dark, phone + laptop.
 *  Usage: node scripts/ui-cycle.mjs [baseUrl]   (needs the compose stack; migration 20261212000000 applied) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync, writeFileSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/cycle", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const errors = [];
const watch = (page, who) => { page.on("console", (m) => { if (m.type() === "error" && !/Failed to load resource/.test(m.text())) errors.push(`${who}: ${m.text()}`); }); page.on("pageerror", (e) => errors.push(`${who}: PAGEERROR ${e.message}`)); };

async function userId(email) {
  const { data, error } = await admin.auth.admin.listUsers({ perPage: 200 });
  if (error) throw error;
  return data.users.find((u) => u.email === email).id;
}
const ZAIN = await userId("a@duo.test"), HAMNA = await userId("b@duo.test");
const { data: hp } = await admin.from("profiles").select("couple_id, cycle_shared").eq("id", HAMNA).single();
const COUPLE = hp.couple_id;
const { data: tzRow } = await admin.from("couples").select("timezone").eq("id", COUPLE).single();
const todayKey = new Intl.DateTimeFormat("en-CA", { timeZone: tzRow?.timezone || "Asia/Karachi" }).format(new Date());
const keyAdd = (k, n) => { const [y, m, d] = k.split("-").map(Number); const t = new Date(Date.UTC(y, m - 1, d + n)); return t.toISOString().slice(0, 10); };

// ── keep her real rows safe ──
const { data: realCycles } = await admin.from("cycles").select("*").eq("user_id", HAMNA);
writeFileSync(`${OUT}/backup.json`, JSON.stringify({ cycles: realCycles, cycle_shared: hp.cycle_shared }, null, 2));
const careIds = [];
async function setDay(n) {
  await admin.from("cycles").delete().eq("user_id", HAMNA);
  if (n == null) { if (realCycles.length) await admin.from("cycles").insert(realCycles); return; }
  const start0 = keyAdd(todayKey, -(n - 1));
  const rows = [0, 1, 2, 3].map((k) => { const s = keyAdd(start0, -29 * k); return { couple_id: COUPLE, user_id: HAMNA, period_start: s, period_end: k === 0 && n <= 5 ? null : keyAdd(s, 4) }; });
  const { error } = await admin.from("cycles").insert(rows); if (error) throw error;
}
async function restore() {
  await admin.from("cycles").delete().eq("user_id", HAMNA);
  if (realCycles.length) await admin.from("cycles").insert(realCycles);
  await admin.from("profiles").update({ cycle_shared: hp.cycle_shared }).eq("id", HAMNA);
  if (careIds.length) await admin.from("cycle_care").delete().in("id", careIds);
  await admin.from("cycle_care").delete().eq("from_user", ZAIN).eq("day", todayKey).like("care", "%"); // ticks left by a crashed run
}

const browser = await chromium.launch();
const bail = async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await restore().catch(() => {}); await browser.close(); process.exit(1); };
process.on("uncaughtException", bail); process.on("unhandledRejection", bail);

async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  if (await page.locator(".nux-layer").count()) { await page.click(".nux-layer"); await page.waitForTimeout(300); }
}
const calm = async (page) => { await page.waitForTimeout(700); for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); } };
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const open = async (p) => { await p.goto(BASE + "/cycle"); await p.waitForSelector(".hcw-wall"); await calm(p); await p.waitForTimeout(1100); };

await admin.from("profiles").update({ cycle_shared: true }).eq("id", HAMNA);
const pages = {};
for (const [email, who] of [["a@duo.test", "zain"], ["b@duo.test", "hamna"]]) {
  for (const [w, h, mobile] of [[390, 844, true], [1280, 860, false]]) {
    const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
    const p = await c.newPage(); watch(p, `${who} ${w}`); await login(p, email);
    pages[`${who}-${w}`] = p;
  }
}

const DAYS = [[2, "winter", "period"], [9, "spring", "follicular"], [16, "summer", "ovulation"], [24, "autumn", "luteal"], [32, "late", null]];
for (const [n, season, phase] of DAYS) {
  await setDay(n);
  console.log(`day ${n} (${season})`);
  for (const [key, p] of Object.entries(pages)) {
    await open(p);
    const big = await p.locator(".hcw-big").innerText(), over = await p.locator(".hcw-over").innerText();
    if (season === "late") {
      check(/late/.test(big), `${key}: late → "${big}"`);
      check(!/the winter after|fertile window/.test(await p.locator(".hcw").innerText()), `${key}: late → no "the winter after" or fertile window guessed (decisions 9, 17)`);
    }
    else check(big.toLowerCase().includes(season) && over.toLowerCase().includes(phase), `${key}: "${over}" / "${big}"`);
    check(await p.locator(".hcw-pin").count() === 1, `${key}: today pin on the ribbon`);
    check(await noSideScroll(p), `${key}: no sideways scroll`);
    check((await p.locator(".hcw-fridge").count() === 1) === key.startsWith("zain"), `${key}: fridge note only on Zain's side`);
    check((await p.locator(".hcw-log").count() === 1) === key.startsWith("hamna"), `${key}: Log today only on Hamna's side`);
    const full = n === 2 || n === 24 || key.endsWith("1280");
    await p.screenshot({ path: `${OUT}/${key}-day${n}.png`, fullPage: full });
  }
}

// ── the cycle calendar on a late day (Reviewer 3's lead, Reviewer 4): today ⏳, no predicted period or 🌼 guessed
// on the days still hanging on the late period, and "log it" only on her own phone ──
await setDay(32);
console.log("the cycle calendar while the period is 2 days late");
const tomorrow = keyAdd(todayKey, 1);
for (const [key, p] of Object.entries(pages)) {
  await p.goto(BASE + "/cal/cycle"); await p.waitForSelector(".cw-grid"); await calm(p); await p.waitForTimeout(900);
  check(/late/.test(await p.locator(".pane-sub").innerText()), `${key}: the calendar's header says late`);
  check((await p.locator(".cw-day.tdy i").innerText().catch(() => "")) === "⏳", `${key}: today shows ⏳`);
  const fut = await p.locator(".cw-day.fut").evaluateAll((els) => els.map((e) => e.querySelector("i")?.textContent || ""));
  check(!fut.some((t) => t === "🌼" || t === "✨"), `${key}: no fertile days guessed ahead`);
  if (tomorrow.slice(0, 7) === todayKey.slice(0, 7)) {
    const tm = p.locator(".cw-day").nth(Number(tomorrow.slice(8)) - 1);
    check(!(await tm.locator("i").count()) && !/cpred/.test(await tm.getAttribute("class")), `${key}: tomorrow isn't painted as a predicted period day`);
    await tm.click(); await p.waitForTimeout(400);
    const card = await p.locator(".day-panel").innerText();
    check(/waiting on the late period/.test(card), `${key}: tomorrow's card says it waits on the late period`);
    check(key.startsWith("zain") ? /Hamna logs it/.test(card) && !/you log it/.test(card) : /you log it/.test(card), `${key}: who logs it is right for this phone`);
  }
  await p.locator(".cw-day.tdy").click(); await p.waitForTimeout(300);
  const todayCard = await p.locator(".day-panel").innerText();
  check(key.startsWith("zain") ? /Hamna logs it/.test(todayCard) : /log it on the cycle page/.test(todayCard), `${key}: today's card tells the right person to log it`);
  check(await noSideScroll(p), `${key}: no sideways scroll`);
  await p.screenshot({ path: `${OUT}/${key}-calendar-late.png` });
  // decision 17: the period after next isn't pencilled in either — next month has no predicted period or 🌼 at all
  await p.getByRole("button", { name: "Next month" }).click(); await p.waitForTimeout(400);
  const ahead = await p.locator(".cw-day").evaluateAll((els) => els.map((e) => ({ c: e.className, t: e.querySelector("i")?.textContent || "" })));
  check(!ahead.some((x) => /cpred/.test(x.c) || ["🌸", "🌼", "✨"].includes(x.t)), `${key}: next month — no predicted period or fertile days while late`);
}

// ── care she can see: Zain ticks, Hamna sees, Zain unticks ──
await setDay(2);
const z = pages["zain-390"], hm = pages["hamna-390"];
await open(z); await open(hm); // her page is already open: the tick must reach it live (cycle_care is in the realtime tables)
const firstJob = z.locator("button.hcw-job").first();
const jobText = await firstJob.locator(".t").innerText();
await firstJob.click(); await z.waitForTimeout(900);
check(await firstJob.getAttribute("aria-pressed") === "true", `zain ticks "${jobText}"`);
check(await z.locator(".hcw-sent").count() === 1, "zain sees what she'll see");
const { data: rows } = await admin.from("cycle_care").select("id, care").eq("from_user", ZAIN).eq("day", todayKey);
rows?.forEach((r) => careIds.push(r.id));
check(rows?.length === 1 && rows[0].care === "made you chai", `one cycle_care row: "${rows?.[0]?.care}"`);
const live = await hm.locator(".hcw-fromhim", { hasText: "made you chai" }).first().waitFor({ timeout: 6000 }).then(() => true, () => false);
check(live, "her open page shows the tick live, without a reload");
await open(hm);
const fh = await hm.locator(".hcw-fromhim").first().innerText().catch(() => "");
check(/Zain/.test(fh) && /made you chai/.test(fh), `hamna sees "${fh.replace(/\n/g, " · ")}"`);
await hm.screenshot({ path: `${OUT}/hamna-390-care.png`, fullPage: true });
await z.locator("button.hcw-job").first().click(); await z.waitForTimeout(900);
const { data: after } = await admin.from("cycle_care").select("id").eq("from_user", ZAIN).eq("day", todayKey);
check(after?.length === 0, "untick takes it back");

// ── dark ──
for (const key of ["zain-390", "hamna-1280"]) {
  const p = pages[key]; await open(p);
  await p.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await p.waitForTimeout(300);
  await p.screenshot({ path: `${OUT}/${key}-dark.png`, fullPage: true });
  await p.evaluate(() => { document.documentElement.dataset.theme = "light"; });
}

// ── her real data: old cycles → paused ──
await setDay(null);
for (const key of ["hamna-390", "zain-390"]) {
  const p = pages[key]; await open(p);
  const big = await p.locator(".hcw-big").innerText();
  check(/paused/.test(big), `${key}: real data → "${big}"`);
  await p.screenshot({ path: `${OUT}/${key}-paused.png`, fullPage: true });
}

await restore();
const { data: back } = await admin.from("cycles").select("period_start").eq("user_id", HAMNA).order("period_start");
check(JSON.stringify(back.map((r) => r.period_start)) === JSON.stringify(realCycles.map((r) => r.period_start).sort()), "her real cycles are back");
await browser.close();
if (errors.length) { console.log("console errors:"); errors.forEach((e) => console.log("  " + e)); }
console.log(fails || errors.length ? `\n${fails} failed, ${errors.length} console errors` : "\nall good ✓");
process.exit(fails || errors.length ? 1 : 0);
