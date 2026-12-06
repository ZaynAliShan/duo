#!/usr/bin/env node
/** The real first run, as two brand-new people (rewritten 6 Dec for today's sign-in — email + password, no emails):
 *  A: /login → "Yes, create my account" → onboarding (name, colour) → Start a Duo → waiting screen with a 10-letter
 *     code + QR → "start logging meanwhile" works without a partner.
 *  C (signed out) opens A's /join/CODE link and is invited (the inviter's name is never shown to a stranger).
 *  B: signs up without the link → "I have an invite" → pastes the WHOLE WhatsApp message (decision 11: Duo reads the
 *     code out of it) → linked; A sees B arrive live. The spent code is then refused kindly.
 *  A signs out and in again: the welcome tour doesn't come back (decision 16).
 *  D and E both press "Start a Duo"; E, on the waiting screen, uses "join theirs instead" with D's whole message →
 *  linked into D's Duo after a second tap (E had logged something while waiting), and E's one-person Duo is gone
 *  (decision 15).
 *  The throwaway users (nu-a-… / nu-e-…) and their Duo are deleted at the start and the end, also after a crash.
 *  Usage: node scripts/ui-onboarding.mjs [baseUrl]   (needs the compose stack) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/onboarding", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0; const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
const stamp = Date.now(), PW = "password123";
const EA = `nu-a-${stamp}@duo.test`, EB = `nu-b-${stamp}@duo.test`, ED = `nu-d-${stamp}@duo.test`, EE = `nu-e-${stamp}@duo.test`;

// only this suite's own throwaways (nu-a-<digits> … nu-e-<digits>), and a Duo only once nobody is left in it
async function dropThrowaways() {
  const { data } = await admin.auth.admin.listUsers({ perPage: 1000 });
  for (const u of (data?.users || []).filter((x) => /^nu-[a-e]-\d+@duo\.test$/.test(x.email || ""))) {
    const { data: prof } = await admin.from("profiles").select("couple_id").eq("id", u.id).maybeSingle();
    await admin.auth.admin.deleteUser(u.id);
    if (prof?.couple_id) { const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("couple_id", prof.couple_id); if (!count) await admin.from("couples").delete().eq("id", prof.couple_id); }
  }
}
const browser = await chromium.launch();
async function finish(code) { await browser.close().catch(() => {}); await dropThrowaways(); process.exit(code); }
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n")[0]); await finish(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await finish(1); });
await dropThrowaways();

/** a brand-new person: email + password → "no account with that" → "Yes, create my account" → off the login page */
async function signUp(page, email) {
  await page.goto(BASE + "/login"); await page.waitForLoadState("networkidle");
  await page.fill("input[type=email]", email); await page.fill("input[autocomplete=current-password]", PW);
  await page.click(".save-btn");
  await page.waitForSelector(".save-btn:has-text('Yes, create my account')", { timeout: 15000 });
  await page.click(".save-btn");
  await page.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 });
  await page.waitForURL("**/onboarding**", { timeout: 20000 }); await page.waitForLoadState("networkidle"); await page.waitForTimeout(800);
}
async function profile(page, name, swatch) {
  await page.fill("input[aria-label='your name']", name);
  await page.click(`.swatch >> nth=${swatch}`);
  ok(await page.locator(".swatch[aria-pressed='true']").count() === 1, `${name}: the chosen colour is marked`);
  await page.click(".paper .save-btn"); await page.waitForTimeout(1200);
}
const skipTour = async (page) => {
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip").catch(() => {}); await page.waitForTimeout(500); }
  if (await page.locator(".nux-layer.show").count()) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(300); }
};

const ctx = () => browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true });
const A = await (await ctx()).newPage(), B = await (await ctx()).newPage(), C = await (await ctx()).newPage();
[[A, "A"], [B, "B"], [C, "C"]].forEach(([p, w]) => p.on("pageerror", (e) => { console.log(`  ✗ ${w} PAGEERROR ${e.message}`); fails++; }));

console.log("A: create an account → onboarding → Start a Duo");
await signUp(A, EA);
ok(A.url().includes("/onboarding"), "a new account lands on onboarding (" + new URL(A.url()).pathname + ")");
await A.screenshot({ path: `${OUT}/1-profile.png` });
await profile(A, "Ayla", 4);
ok((await A.textContent("body")).includes("Start a Duo"), "profile saved → start or join");
await A.click("text=Start a Duo"); await A.waitForURL("**/waiting", { timeout: 15000 });
await A.waitForFunction(() => /^[A-Z2-9]{10}$/.test(document.querySelector(".big-code")?.textContent.trim() || ""), null, { timeout: 15000 }).catch(() => {});
const code = (await A.textContent(".big-code")).trim();
ok(/^[A-HJ-NP-Z2-9]{10}$/.test(code), "the waiting screen shows a 10-character code: " + code);
ok(await A.locator("img.qr").count() === 1, "and its QR code");
ok(await A.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing scrolls sideways on the waiting screen");
await A.screenshot({ path: `${OUT}/2-waiting.png` });
await A.click("text=start logging meanwhile"); await A.waitForURL("**/today", { timeout: 15000 }); await A.waitForTimeout(1200); await skipTour(A);
ok((await A.textContent("body")).includes("your person will see it when they join"), "Today works while waiting (\"your person will see it when they join\")");

console.log("C: a stranger opens the invite link");
await C.goto(`${BASE}/join/${code}`); await C.waitForLoadState("networkidle"); await C.waitForTimeout(800);
const cBody = await C.textContent("body");
ok(cBody.includes("invited you") && !cBody.includes("Ayla"), "the join page invites, without naming the inviter to a signed-out visitor");
await C.screenshot({ path: `${OUT}/3-join.png` });

console.log("B: no link — pastes the whole WhatsApp message into 'I have an invite'");
await signUp(B, EB);
await profile(B, "Bilal", 1);
await B.click("text=I have an invite"); await B.waitForSelector(".code-input");
const message = `Ayla invited you to Duo 💛 — a little world for two. ${BASE}/join/${code}`;
await B.fill(".code-input", message);
ok(await B.inputValue(".code-input") === code, `the box keeps just the code from the pasted message (${await B.inputValue(".code-input")})`);
await B.screenshot({ path: `${OUT}/4-paste.png` });
await B.click(".paper .save-btn:has-text('Link us')"); await B.waitForURL("**/today", { timeout: 20000 }); await B.waitForTimeout(1500); await skipTour(B);
ok((await B.textContent("body")).includes("Ayla"), "B is linked — sees Ayla on Today");
await A.waitForTimeout(3000);
ok((await A.textContent("body")).includes("Bilal"), "A sees Bilal arrive without reloading");
await A.screenshot({ path: `${OUT}/5-linked.png` });

console.log("C: the spent code");
await C.reload(); await C.waitForLoadState("networkidle"); await C.waitForTimeout(800);
ok(/used or expired/i.test(await C.textContent("body")), "a used code is refused kindly");

console.log("A: sign out and in again — the welcome tour stays seen (decision 16)");
ok(await A.evaluate(() => { const k = Object.keys(localStorage).find((x) => x.startsWith("duo-nux-v2:")); return !!(k && JSON.parse(localStorage.getItem(k))?.welcomed); }), "the tour's 'seen' is kept under A's own key");
await A.goto(BASE + "/us"); await A.waitForLoadState("networkidle"); await A.waitForTimeout(800); await skipTour(A);
if (await A.locator(".moved-note").count()) { console.log("  · (a 'moved under More' note was up — tapped away)"); await A.locator(".moved-note").click(); await A.waitForTimeout(300); }
await A.locator("button.us-li", { hasText: /Sign out, leave/ }).click(); await A.waitForTimeout(500);
await A.locator(".sheet.show .link-btn", { hasText: /^sign out$/ }).click(); await A.waitForURL("**/login**", { timeout: 15000 });
await A.fill("input[type=email]", EA); await A.fill("input[autocomplete=current-password]", PW); await A.click(".save-btn");
await A.waitForURL((u) => !u.pathname.startsWith("/login"), { timeout: 20000 }); await A.waitForLoadState("networkidle"); await A.waitForTimeout(2000);
ok(await A.locator(".nux-welcome").count() === 0, "signed in again: no welcome tour");
ok(await A.locator(".moved-note").count() === 0, "…and the 'moved under More' note, once tapped, doesn't come back either");

console.log("D and E both pressed Start a Duo — E joins D's instead (decision 15)");
const D = await (await ctx()).newPage(), E = await (await ctx()).newPage();
[[D, "D"], [E, "E"]].forEach(([p, w]) => p.on("pageerror", (e) => { console.log(`  ✗ ${w} PAGEERROR ${e.message}`); fails++; }));
const startDuo = async (page, email, name) => {
  await signUp(page, email); await profile(page, name, 2);
  await page.click("text=Start a Duo"); await page.waitForURL("**/waiting", { timeout: 15000 });
  await page.waitForFunction(() => /^[A-Z2-9]{10}$/.test(document.querySelector(".big-code")?.textContent.trim() || ""), null, { timeout: 15000 });
  return (await page.textContent(".big-code")).trim();
};
const dCode = await startDuo(D, ED, "Dua"); await startDuo(E, EE, "Emaan");
const eId = (await admin.auth.admin.listUsers({ perPage: 1000 })).data.users.find((u) => u.email === EE).id;
const eDuo = (await admin.from("profiles").select("couple_id").eq("id", eId).single()).data.couple_id;
{ const { data: c } = await admin.from("categories").select("id").eq("couple_id", eDuo).limit(1);
  await admin.from("entries").insert({ couple_id: eDuo, user_id: eId, kind: "expense", amount: 450, category_id: c[0].id, note: "chai while waiting" }); }
await E.click("text=join theirs instead"); await E.waitForSelector(".wait-join .code-input");
await E.fill(".wait-join .code-input", `Dua invited you to Duo 💛 — a little world for two. ${BASE}/join/${dCode}`);
ok(await E.inputValue(".wait-join .code-input") === dCode, "the box keeps just D's code from the pasted message");
ok(await E.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), "nothing scrolls sideways with the box open");
await E.click(".wait-join .ghost-btn"); await E.waitForSelector(".wait-join .kind-msg");
ok(/1 thing you logged here.*won't come along/.test(await E.textContent(".wait-join")), "it says first what stays behind: " + (await E.textContent(".wait-join .kind-msg")).trim());
await E.screenshot({ path: `${OUT}/6-join-instead.png` });
await E.click(".wait-join .ghost-btn:has-text('yes, join theirs')"); await E.waitForURL("**/today", { timeout: 20000 }); await E.waitForTimeout(1500); await skipTour(E);
ok((await E.textContent("body")).includes("Dua"), "E is linked — sees Dua on Today");
const eNow = (await admin.from("profiles").select("couple_id").eq("id", eId).single()).data.couple_id;
const { count: gone } = await admin.from("couples").select("id", { count: "exact", head: true }).eq("id", eDuo);
ok(eNow !== eDuo && gone === 0, "E's one-person Duo is gone, nothing left of it");
await D.waitForTimeout(3000);
ok((await D.textContent("body")).includes("Emaan"), "D sees Emaan arrive without reloading");

console.log(fails ? `\n${fails} FAILED` : "\nonboarding clean 💛");
await finish(fails ? 1 : 0);
