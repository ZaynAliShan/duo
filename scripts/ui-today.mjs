#!/usr/bin/env node
/** Today — "our sky". Signs in as the seeded couple and walks the page the way two people would:
 *  the one thing to do next in each state (check in → the partner's hidden check-in → the question → caught up → ping),
 *  the rule that a partner's check-in stays hidden until you post yours, the four skies and what moves in each, the
 *  mailbox and the signpost, the week's bars, both check-ins large, sizes from a 320 px phone to a big laptop, dark,
 *  "reduce motion", and that nothing changes place while the page loads.
 *  It clears today's check-ins and answers for the seeded couple first and puts them back at the end.
 *  Usage: node scripts/ui-today.mjs [baseUrl] */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/today", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const errors = [];
const watch = (p) => { p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && errors.push(m.text())); };
async function login(page, email, next = "/today") {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=${encodeURIComponent(next)}`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  await calm(page);
  if (await page.locator(".moved-note").isVisible().catch(() => false)) { await page.locator(".moved-note").click(); await page.waitForTimeout(200); }
}
// first visits show a tip over the page (at most two a day): tap it away like a person would
const calm = async (p) => { await p.waitForTimeout(500); for (let i = 0; i < 3 && await p.locator(".nux-layer.show").count(); i++) { await p.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await p.waitForTimeout(400); } if (await p.locator(".sheet.show").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); } };
const today = async (p, q = "") => { await p.goto(BASE + "/today" + q); await p.waitForSelector(".td-card", { timeout: 20000 }); await calm(p); await p.waitForTimeout(700); };
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
const act = (p) => p.locator(".td-act").innerText().then((t) => t.replace(/\s+/g, " "));

const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const { data: hProf } = await admin.from("profiles").select("*").eq("id", hId).single();
const cid = zProf.couple_id, hName = hProf.display_name.trim().split(" ")[0];
const { data: couple } = await admin.from("couples").select("timezone").eq("id", cid).single();
const day = new Intl.DateTimeFormat("en-CA", { timeZone: couple.timezone || "Asia/Karachi" }).format(new Date());
const dayStart = new Date(Date.now() - 26 * 3600000).toISOString();

// start from a morning where nobody has checked in or answered: keep what's there, to put back at the end
const { data: keptCi } = await admin.from("checkins").select("*").eq("couple_id", cid).eq("day", day);
const { data: keptAns } = await admin.from("answers").select("*").eq("couple_id", cid).eq("day", day);
const { data: keptMoments } = await admin.from("entries").select("*").eq("couple_id", cid).eq("kind", "moment").eq("moment_tag", "checked in").gte("happened_at", dayStart);
const wipeDay = async () => {
  await admin.from("checkins").delete().eq("couple_id", cid).eq("day", day);
  await admin.from("answers").delete().eq("couple_id", cid).eq("day", day);
  await admin.from("entries").delete().eq("couple_id", cid).eq("kind", "moment").eq("moment_tag", "checked in").gte("happened_at", dayStart);
};
const made = { pings: new Date().toISOString() };
async function finish() {
  await wipeDay();
  if (keptCi?.length) await admin.from("checkins").insert(keptCi);
  if (keptAns?.length) await admin.from("answers").insert(keptAns);
  if (keptMoments?.length) await admin.from("entries").insert(keptMoments);
  await admin.from("pings").delete().eq("couple_id", cid).gte("created_at", made.pings);
}

try {
  await wipeDay();
  const browser = await chromium.launch();
  const zc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const z = await zc.newPage(); watch(z);
  await login(z, "a@duo.test");

  console.log("a morning where nobody has checked in");
  await today(z, "?sky=morning");
  check(await z.locator(".sky[data-tod=morning]").count() === 1 && (await z.locator(".sky .greeting").innerText()).includes("Good morning"), "the sky and the greeting say morning");
  check(await z.locator(".sky-hd").count() === 2 && await z.locator(".sky-hrt").count() === 1, "the two of you, and a heart between");
  check(await z.locator("#zFrame.wait.mine").count() === 1 && await z.locator("#hFrame.blurred.wait").count() === 1, "your bubble is waiting for you; your partner's is empty");
  check((await act(z)).includes("How's your today?") && (await act(z)).includes("add my today"), "the next thing: “How's your today?” → add my today");
  check(await z.locator(".save-btn:visible").count() === 1, "one coloured button on the page");
  await z.screenshot({ path: `${OUT}/01_morning_empty_390.png` });

  console.log("your partner checks in first");
  await admin.from("checkins").insert({ couple_id: cid, user_id: hId, day, mood: "🥰", note: "uitoday: made-up good news" });
  await admin.from("entries").insert({ couple_id: cid, user_id: hId, kind: "moment", moment_emoji: "📸", moment_tag: "checked in", note: "" });
  await today(z, "?sky=day");
  check((await act(z)).includes(`${hName} checked in today`) && (await act(z)).includes("add yours to see it"), `the next thing: “${hName} checked in today — add yours to see it”`);
  check(await z.locator("#hFrame.blurred.hid").count() === 1 && !(await z.textContent("body")).includes("made-up good news"), "their check-in is there but hidden, and its words are nowhere on the page");
  check(await z.locator(".sky-cap").count() === 0, "no caption yet");
  await z.screenshot({ path: `${OUT}/02_partner_first_390.png` });

  console.log("you check in from the coloured button");
  await z.locator(".td-go").click(); await z.waitForTimeout(500);
  check(await z.locator(".sheet.show .mood-btn").count() > 0, "it opens the check-in sheet");
  await z.locator(".sheet.show .mood-btn >> nth=0").click(); await z.locator(".sheet.show .save-btn").click(); await z.waitForTimeout(1800);
  check(await z.locator("#hFrame.blurred").count() === 0 && await z.locator("#zFrame.wait").count() === 0, "both bubbles show a check-in now");
  check((await z.locator(".sky-cap").innerText()).includes("made-up good news"), "your partner's line appears under the two of you");
  check((await act(z)).includes("question") && (await act(z)).includes("answer"), "the next thing moves on to today's question: " + await act(z));
  await z.locator(".sky-hd").first().click({ force: true }); await z.waitForTimeout(500); // the two of you rise and fall a little, so they are never "still"
  check((await z.locator(".sheet.show").innerText()).includes("Us, today") && (await z.locator(".sheet.show").innerText()).includes("made-up good news"), "tapping a picture shows both check-ins large");
  await z.screenshot({ path: `${OUT}/03_us_sheet_390.png` });
  await z.keyboard.press("Escape"); await z.waitForTimeout(400);

  console.log("the question, from the coloured button");
  await z.locator(".td-go").click(); await z.waitForTimeout(900);
  check(await z.evaluate(() => !!document.activeElement?.closest(".qotd")), "it brings the question into view and puts the cursor in it");
  await z.keyboard.type("uitoday answer"); await z.locator(".q-send").click(); await z.waitForTimeout(1200);
  check((await act(z)).includes("You're all caught up") && (await act(z)).includes("ping"), "then: “You're all caught up” → send a ping");

  console.log("a ping");
  await z.locator(".td-go").click(); await z.waitForTimeout(700);
  check(await z.locator(".sky-pbird.go").count() === 1, "a bird carries the heart across the sky");
  check((await admin.from("pings").select("id").eq("couple_id", cid).eq("from_user", zId).gte("created_at", made.pings)).data?.length === 1, "and the ping is sent");
  await z.locator(".sky-hrt").click({ force: true }); await z.waitForTimeout(600);
  check((await admin.from("pings").select("id").eq("couple_id", cid).eq("from_user", zId).gte("created_at", made.pings)).data?.length === 2, "the heart between you sends one too");

  console.log("things in the picture");
  const hasNote = await z.locator(".sky-note").count() === 1;
  if (hasNote) {
    check(await z.locator(".sky-mail.up .sky-dot").count() === 1, "a note is waiting: the mailbox flag is up");
    await z.locator(".sky-mail").click(); await z.waitForTimeout(500);
    check(await z.locator(".sky-note.show").count() === 1 && (await z.locator(".sky-note.show").innerText()).length > 12, "tapping the mailbox opens the note");
    check(await z.locator(".sky-mail.up").count() === 0, "and the flag goes down");
    await z.screenshot({ path: `${OUT}/04_note_390.png` });
    await z.locator(".sky-note.show button").click(); await z.waitForURL("**/notes", { timeout: 15000 });
    check(true, "“see the corkboard →” goes there");
    await today(z, "?sky=day");
  } else check(await z.locator(".sky-mail:not(.up)").count() === 1, "no note waiting: the flag is down");
  const board = (await z.locator(".sky-sign").innerText()).replace(/\s+/g, " ");
  check(/today|tomorrow|in \d+ days|add a date/.test(board), "the signpost says what's next: " + board);
  check(await z.evaluate(() => { const d = document.querySelector(".sky-duo").getBoundingClientRect(), s = document.querySelector(".sky-sign").getBoundingClientRect(), m = document.querySelector(".sky-mail").getBoundingClientRect(); return d.right <= s.left + 2 && d.left >= m.right - 2; }), "the mailbox and the signpost stand clear of the two of you");

  console.log("the week's bars");
  check(await z.locator(".week-tile .wt-bars button").count() === 7 && await z.locator(".week-tile .wt-bars i.on").count() === 1, "seven days, today marked");
  const before = await z.locator(".week-tile .td-sm").innerText();
  await z.locator(".week-tile .wt-bars button").first().click(); await z.waitForTimeout(250);
  // (on a Monday the first bar is today, and the line says "today" — date-proof, Reviewer 5)
  const monIsToday = await z.locator(".week-tile .wt-bars button").first().locator("i.on").count() > 0;
  check((await z.locator(".week-tile .td-sm").innerText()).startsWith(monIsToday ? "today" : "Monday"), "tap a day and the line reads that day: " + await z.locator(".week-tile .td-sm").innerText());
  await z.locator(".week-tile .wt-bars button").first().click(); await z.waitForTimeout(250);
  check(await z.locator(".week-tile .td-sm").innerText() === before, "tap it again and it's back");
  check(/^Rs [\d,]+$/.test(await z.locator(".week-tile .td-big .roll").getAttribute("aria-label")), "the week's total reads as one amount: " + await z.locator(".week-tile .td-big .roll").getAttribute("aria-label"));
  check(await z.evaluate(() => { const r = document.querySelector(".week-tile .td-big .roll"); return r.getClientRects().length === 1 && getComputedStyle(r).fontVariantNumeric.includes("tabular"); }), "…on one line, with equal-width digits");

  console.log("the four skies");
  for (const [tod, sel, n, what] of [["day", ".sky-bird", 3, "three birds and clouds"], ["evening", ".sky-cl", 3, "clouds at sunset"], ["night", ".sky-ff", 5, "fireflies"]]) {
    await today(z, "?sky=" + tod);
    check(await z.locator(`.sky[data-tod=${tod}] ${sel}`).count() === n, `${tod}: ${what}`);
    if (tod === "night") check(await z.locator(".sky-st:not(.big)").count() === 9 && await z.locator(".sky-sun.moon").count() === 1 && await z.locator(".sky-bird").count() === 0, "night: stars and a moon, no birds");
    if (tod !== "day") { const stars = await z.locator(".sky-st.big").count(), streak = Number((await z.locator(".td-tiny").innerText().catch(() => "0")).match(/(\d+)-day/)?.[1] || 0); check(stars === Math.min(7, streak), `${tod}: one bright star per streak day (${streak} → ${stars})`); }
    else check(await z.locator(".sky-st").count() === 0, "day: no stars");
    await z.screenshot({ path: `${OUT}/05_sky_${tod}_390.png` });
  }

  console.log("nothing moves while it loads");
  await z.goto(BASE + "/today?sky=evening");
  const seen = {};
  for (let i = 0; i < 45; i++) {
    // measured from the page's own top-left corner: every Duo page slides in a few pixels as a whole when it opens, and that isn't what this is about
    const r = await z.evaluate(() => { const o = document.querySelector(".td")?.getBoundingClientRect(); if (!o) return {}; return Object.fromEntries([".sky", ".td-act", ".td-card.m", ".td-card.q", ".td-card.d", ".week-tile .td-big", ".week-tile .td-wk"].map((s) => { const e = document.querySelector(s); if (!e) return [s, null]; const b = e.getBoundingClientRect(); return [s, [b.left - o.left, b.top - o.top, b.width, b.height].map(Math.round).join(",")]; })); }).catch(() => ({}));
    for (const [k, v] of Object.entries(r)) if (v) (seen[k] ||= new Set()).add(v);
    await z.waitForTimeout(60);
  }
  const moved = Object.entries(seen).filter(([, v]) => v.size > 1).map(([k, v]) => `${k} (${[...v].join(" → ")})`);
  check(Object.keys(seen).length === 7 && moved.length === 0, "the picture, the line and the three cards each keep one place and size from the moment they appear" + (moved.length ? ": " + moved.join("; ") : ""));

  console.log("sizes");
  for (const [w, h] of [[320, 568], [360, 740], [390, 844], [430, 932], [768, 1024]]) {
    await z.setViewportSize({ width: w, height: h }); await today(z, "?sky=evening");
    check(await noSideScroll(z), `${w}×${h}: no sideways scroll`);
    check(await z.evaluate(() => { const b = document.querySelector(".td-go").getBoundingClientRect(), bar = document.querySelector(".tabbar")?.getBoundingClientRect(); return b.top >= 0 && b.bottom <= (bar && bar.height ? bar.top : innerHeight) && b.height >= 44; }), `${w}×${h}: the coloured button is on the first screen and big enough to tap`);
    check(await z.evaluate(() => [".sky-bb", ".sky-hd", ".sky-mail", ".sky-sign"].every((s) => [...document.querySelectorAll(s)].every((e) => { const r = e.getBoundingClientRect(); return r.width + 12 >= 44 && r.height + 12 >= 44; }))), `${w}×${h}: things in the picture are big enough to tap`);
    check(await z.evaluate(() => { const d = document.querySelector(".sky-duo").getBoundingClientRect(), s = document.querySelector(".sky-sign").getBoundingClientRect(), m = document.querySelector(".sky-mail").getBoundingClientRect(), t = document.querySelector(".sky-tx").getBoundingClientRect(), bb = document.querySelector(".sky-bb").getBoundingClientRect(); return d.right <= s.left + 2 && d.left >= m.right - 2 && bb.top >= t.bottom - 2; }), `${w}×${h}: nothing in the picture overlaps`);
    if (w === 320) await z.screenshot({ path: `${OUT}/06_320.png` });
  }
  await z.setViewportSize({ width: 390, height: 844 });

  console.log("dark, and reduce motion");
  await today(z, "?sky=night"); await z.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await z.waitForTimeout(300);
  await z.screenshot({ path: `${OUT}/07_dark_night_390.png` });
  await z.evaluate(() => { document.documentElement.dataset.theme = "light"; });
  const rc = await browser.newContext({ viewport: { width: 390, height: 844 }, reducedMotion: "reduce" }); const r = await rc.newPage(); watch(r);
  await login(r, "a@duo.test"); await today(r, "?sky=day");
  check(await r.evaluate(() => [".sky-cl", ".sky-bird", ".sky-duo", ".sky-hrt", ".sky-tree", ".roll > span"].every((s) => { const e = document.querySelector(s); return !e || getComputedStyle(e).animationName === "none"; })), "with “reduce motion” the picture is still");
  check(await r.evaluate(() => { const d = document.querySelector(".sky-duo").getBoundingClientRect(), s = document.querySelector(".sky").getBoundingClientRect(); return Math.abs((d.left + d.right) / 2 - (s.left + s.right) / 2) < 3; }), "…and the two of you are still in the middle");
  await rc.close();

  console.log("your partner, on a laptop");
  const hc = await browser.newContext({ viewport: { width: 1366, height: 860 } }); const h = await hc.newPage(); watch(h);
  await login(h, "b@duo.test"); await today(h, "?sky=evening");
  check(await h.locator("#zFrame:not(.wait)").count() === 1 && await h.locator("#hFrame:not(.blurred)").count() === 1, "they see both check-ins too");
  check((await h.locator(".qotd").innerText()).includes("answer") && !(await h.textContent("body")).includes("uitoday answer"), "your answer stays hidden from them until they answer");
  check((await act(h)).includes("answered today's question") || (await act(h)).includes("Today's question is waiting"), "their next thing is the question: " + await act(h));
  check(await h.evaluate(() => { const t = [...document.querySelectorAll(".td-card")].map((c) => Math.round(c.getBoundingClientRect().top)); return t.length === 3 && new Set(t).size === 1; }) && !(await h.locator(".td-dots").isVisible()), "the three cards sit side by side, with no dots");
  check(await h.evaluate(() => { const a = [...document.querySelectorAll(".sky-hd")].map((e) => e.getAttribute("aria-label")); return a.length === 2; }) && await z.evaluate(() => [...document.querySelectorAll(".sky-hd")].map((e) => e.getAttribute("aria-label")).join("|")) === await h.evaluate(() => [...document.querySelectorAll(".sky-hd")].map((e) => e.getAttribute("aria-label")).join("|")), "the two of you stand in the same order on both screens");
  check(await noSideScroll(h), "no sideways scroll on a laptop");
  await h.screenshot({ path: `${OUT}/08_partner_laptop_1366.png` });
  await h.setViewportSize({ width: 1920, height: 1080 }); await h.waitForTimeout(400);
  check(await noSideScroll(h), "nor on a big screen");
  await h.screenshot({ path: `${OUT}/09_partner_1920.png` });
  await hc.close(); await zc.close(); await browser.close();
} finally {
  await finish();
}
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400|403)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + [...new Set(real)].slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
