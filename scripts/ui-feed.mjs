#!/usr/bin/env node
/** Our feed (A1 · classic golden hour, with a little sky) walk-through. Signs in as the seeded couple and checks: the
 *  four skies, the opening, story circles → viewer, the 💛 (button and double-tap), the statement carousel, ⋯ → edit,
 *  and that nothing scrolls sideways — on the smallest phone, a normal phone, a tablet and a laptop.
 *  Every heart it changes is put back. Screenshots go to shots/feed.
 *  Usage: node scripts/ui-feed.mjs [baseUrl]   (needs the compose stack and some entries) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/feed", import.meta.url).pathname;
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
const restore = []; // hearts to put back: [entry_id, user_id, wasLoved]
let fixtureStatement = null;
async function cleanup() {
  let cid = null; try { cid = zu.couple_id; } catch {} // only the test couple's rows (zu isn't set yet if it crashes early)
  if (cid) await admin.from("entries").delete().eq("couple_id", cid).like("note", "uifeed%");
  if (fixtureStatement) await admin.from("statements").delete().eq("id", fixtureStatement);
  if (cid) await admin.from("accounts").delete().eq("couple_id", cid).eq("name", "uifeed Card"); // its own made-up card
  for (const [entry_id, user_id, was, couple_id] of restore) {
    await admin.from("hearts").delete().eq("entry_id", entry_id).eq("user_id", user_id);
    if (was) await admin.from("hearts").insert({ entry_id, user_id, couple_id });
  }
  await browser.close();
}
process.on("uncaughtException", async (e) => { console.error(e.message.split("\n")[0]); await cleanup(); process.exit(1); });
process.on("unhandledRejection", async (e) => { console.error(String(e?.message || e).split("\n").slice(0, 6).join("\n")); await cleanup(); process.exit(1); });

const { data: zu } = await admin.from("profiles").select("id,couple_id,display_name").eq("id", (await admin.auth.admin.listUsers()).data.users.find((u) => u.email === "a@duo.test").id).single();

// a few labelled entries so the stories and a statement have something to show (removed again at the end)
{
  const { data: hu } = await admin.from("profiles").select("id").eq("couple_id", zu.couple_id).neq("id", zu.id).single();
  const { data: cats } = await admin.from("categories").select("id,name").eq("couple_id", zu.couple_id).limit(6);
  // the statement goes on a made-up card of its own (no balance kept), never on one of Zain's real cards: a statement
  // there would change that card's balance while the suite runs, and stay if a run died hard
  for (const t of ["entries", "statements"]) { const { data: old } = await admin.from("accounts").select("id").eq("couple_id", zu.couple_id).eq("name", "uifeed Card");
    if (old?.length) await admin.from(t).delete().in("account_id", old.map((a) => a.id)); }
  await admin.from("accounts").delete().eq("couple_id", zu.couple_id).eq("name", "uifeed Card");
  const { data: fc, error: fcErr } = await admin.from("accounts").insert({ couple_id: zu.couple_id, owner_id: zu.id, name: "uifeed Card", kind: "card", tracked: false, label: "made up", sort: 99 }).select("id").single();
  if (fcErr) throw fcErr;
  const acct = [fc];
  const now = Date.now(), ago = (h) => new Date(now - h * 3600e3).toISOString();
  const base = { couple_id: zu.couple_id };
  await admin.from("entries").insert([
    { ...base, user_id: hu.id, kind: "moment", moment_emoji: "☕", moment_tag: "chai time", note: "uifeed chai on the balcony — finally cold enough to sit outside with a blanket, my favourite week of the year", happened_at: ago(0.5) },
    { ...base, user_id: zu.id, kind: "moment", moment_emoji: "🪴", moment_tag: "new plant", note: "uifeed meet Basil, he lives on the window now", happened_at: ago(0.3) },
    // a check-in's feed marker (Today saves it as a plain "📸 checked in" moment): a post, not a moment (decision 23)
    { ...base, user_id: hu.id, kind: "moment", moment_emoji: "📸", moment_tag: "checked in", note: "uifeed", happened_at: ago(0.2) },
  ]);
  if (acct?.length && cats?.length) {
    const { data: st, error } = await admin.from("statements").insert({ couple_id: zu.couple_id, account_id: acct[0].id, user_id: zu.id, period_end: new Date(now - 86400e3).toISOString().slice(0, 10), closing_balance: 0 }).select("id").single();
    if (error) throw error;
    fixtureStatement = st.id;
    const names = ["Carrefour", "Gloria Jean's", "Careem", "Jazz top-up", "Howdy", "Dvago pharmacy", "Dry cleaning"];
    await admin.from("entries").insert(names.map((n, i) => ({ ...base, user_id: zu.id, kind: "expense", amount: 500 + i * 730, category_id: cats[i % cats.length].id, account_id: acct[0].id,
      note: "uifeed " + n, source: "statement", statement_id: st.id, happened_at: ago(26 + i) })));
  }
}

// ---------- Zain on a normal phone: the skies, the opening, stories, hearts ----------
const z = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
const zp = await z.newPage(); watch(zp, "zain");
await login(zp, "a@duo.test"); await calm(zp);
console.log("Zain · 390×844");
for (const sky of ["morning", "day", "evening", "night"]) {
  await zp.goto(`${BASE}/feed?sky=${sky}`); await zp.waitForSelector(".fd .fd-top .fd-story"); await calm(zp); await zp.waitForTimeout(1500);
  const wash = await zp.evaluate(() => getComputedStyle(document.body, "::after").backgroundImage);
  check((await zp.locator(`.fd[data-sky="${sky}"]`).count()) === 1 && /gradient/.test(wash), `the ${sky} sky is painted behind the top`);
  await zp.screenshot({ path: `${OUT}/zain_390_${sky}.png` });
}
check(await noSideScroll(zp), "nothing scrolls sideways");
const posts = await zp.locator(".igpost").count();
check(posts > 0, `the feed shows posts (${posts})`);
check(await zp.locator(".fd-dh").first().textContent().then((t) => /Today|Yesterday|day|\d/.test(t)), "posts are grouped under day headings");
// the "today" note: a check-in is a post but not a moment (decision 23) — worked out from the database like the app does
{
  const { data: cp } = await admin.from("couples").select("timezone").eq("id", zu.couple_id).single();
  const tz = cp?.timezone || "Asia/Karachi", dk = (t) => new Intl.DateTimeFormat("en-CA", { timeZone: tz }).format(new Date(t)), todayK = dk(Date.now());
  const { data: rows } = await admin.from("entries").select("kind,moment_tag,source,happened_at").eq("couple_id", zu.couple_id).gte("happened_at", new Date(Date.now() - 2 * 864e5).toISOString());
  const t = rows.filter((e) => e.source !== "statement" && dk(e.happened_at) === todayK);
  const ci = t.filter((e) => e.kind === "moment" && e.moment_tag === "checked in").length, mo = t.filter((e) => e.kind === "moment").length - ci, sp = t.length - mo - ci;
  const want = [[mo, "moment"], [ci, "check-in"], [sp, "spend"]].filter(([k]) => k).map(([k, w]) => `${k} ${w}${k === 1 ? "" : "s"}`).join(", ");
  const say = (await zp.locator(".fd-today").innerText()).replace(/\s+/g, " ");
  check(t.length ? say.includes(`${t.length} ${t.length === 1 ? "post" : "posts"} today`) && say.includes(want) : say.includes("a quiet day"),
    `the today note counts a check-in as a post, not a moment: "${say}" (want "${want}")`);
  if (ci) check(say.includes("check-in"), "…and says the check-in on its own");
}

// stories
const story = zp.locator(".fd-story:not([disabled])").first();
if (await story.count()) {
  await story.click(); await zp.waitForSelector(".sv"); await zp.waitForTimeout(700);
  check(await zp.locator(".sv-bars i").count() >= 1, `the story viewer opens with ${await zp.locator(".sv-bars i").count()} bar(s)`);
  await zp.screenshot({ path: `${OUT}/zain_390_story.png` });
  await zp.keyboard.press("Escape"); await zp.waitForTimeout(300);
  check(await zp.locator(".sv").count() === 0, "Escape closes it");
  // watch them all (→ steps on; past the last one it closes by itself), and the circles go quiet
  await story.click(); await zp.waitForSelector(".sv");
  const n = await zp.locator(".sv-bars i").count();
  for (let k = 0; k < n; k++) { await zp.keyboard.press("ArrowRight"); await zp.waitForTimeout(150); }
  check(await zp.locator(".sv").count() === 0, `stepping past the last of ${n} closes the viewer`);
  check(await zp.locator(".fd-story.seen").count() >= 1, "a watched circle goes quiet");
} else console.log("  · no moments today — story circles are quiet (nothing to open)");

// the 💛 button: tap → loved, tap → back
const post = zp.locator(".igpost:not(.st-post)").first();
const eid = (await post.getAttribute("id")).slice(2);
const { data: had } = await admin.from("hearts").select("user_id").eq("entry_id", eid).eq("user_id", zu.id);
restore.push([eid, zu.id, !!had?.length, zu.couple_id]);
const pressed = async () => (await post.locator(".heart").getAttribute("aria-pressed")) === "true";
const before = await pressed();
await post.locator(".heart").click(); await zp.waitForTimeout(1200);
check(await pressed() === !before, "tapping 💛 flips it");
await post.locator(".heart").click(); await zp.waitForTimeout(1200);
check(await pressed() === before, "…and tapping again flips it back");
// double-tap the picture: only ever turns it on
if (before) { await post.locator(".heart").click(); await zp.waitForTimeout(1200); }
const media = post.locator(".fp-media");
await media.scrollIntoViewIfNeeded();
const box = await media.boundingBox();
await zp.mouse.click(box.x + box.width / 2, box.y + box.height / 2); await zp.waitForTimeout(120);
await zp.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
await zp.waitForTimeout(250);
check(await post.locator(".fp-big").count() === 1, "double-tapping the picture shows the big heart");
await zp.waitForTimeout(1200);
check(await pressed(), "…and loves the post");
await zp.screenshot({ path: `${OUT}/zain_390_loved.png` });

// a statement: swipe through
const st = zp.locator(".st-post").first();
if (await st.count()) {
  await st.scrollIntoViewIfNeeded();
  const n0 = await st.locator(".fp-n").textContent();
  await st.locator(".fp-car").evaluate((c) => c.scrollTo({ left: c.clientWidth }));
  await zp.waitForTimeout(500);
  const n1 = await st.locator(".fp-n").textContent();
  check(n0.startsWith("1/") && n1.startsWith("2/"), `a statement swipes (${n0} → ${n1})`);
  check(await st.locator(".ig-menu, .fp-more").count() === 0, "a statement's rows have no ⋯ edit, as on the Wallet (decision 26)");
  await zp.screenshot({ path: `${OUT}/zain_390_statement.png` });
} else console.log("  · no statement in the feed — carousel not checked");

// ⋯ on your own post opens the edit sheet
const own = zp.locator(".igpost .ig-menu button").first();
if (await own.count()) {
  await own.click(); await zp.waitForSelector(".sheet.show"); check(true, "⋯ on your own post opens the edit sheet");
  await zp.keyboard.press("Escape"); await zp.waitForTimeout(400);
}
// the end of the page
await zp.evaluate(() => scrollTo(0, document.body.scrollHeight)); await zp.waitForTimeout(500);
check(await zp.locator(".fd-caught").count() === 1, "the feed ends with a caught-up note");
await zp.screenshot({ path: `${OUT}/zain_390_end.png` });

// dark
await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
for (const sky of ["evening", "night"]) {
  await zp.goto(`${BASE}/feed?sky=${sky}`); await zp.waitForSelector(".fd .fd-top .fd-story"); await zp.evaluate(() => { document.documentElement.dataset.theme = "dark"; }); await zp.waitForTimeout(1600);
  await zp.screenshot({ path: `${OUT}/zain_390_dark_${sky}.png` });
}

// ---------- Hamna on the smallest phone, a tablet and a laptop ----------
for (const [w, h, mobile] of [[320, 568, true], [700, 1000, true], [1280, 860, false]]) {
  const c = await browser.newContext({ viewport: { width: w, height: h }, isMobile: mobile, hasTouch: mobile, deviceScaleFactor: 2 });
  const p = await c.newPage(); watch(p, `hamna ${w}`);
  await login(p, "b@duo.test"); await calm(p);
  await p.goto(`${BASE}/feed?sky=evening`); await p.waitForSelector(".fd .igpost"); await calm(p); await p.waitForTimeout(1500);
  console.log(`Hamna · ${w}×${h}`);
  check(await noSideScroll(p), "nothing scrolls sideways");
  const tw = await p.locator(".fd-today").evaluate((el) => el.getBoundingClientRect().width);
  check(tw > 80, `the "today" note has room (${Math.round(tw)}px)`);
  await p.screenshot({ path: `${OUT}/hamna_${w}.png` });
  await c.close();
}

console.log(errors.length ? "\nconsole errors:\n  " + errors.join("\n  ") : "\nno console errors");
await cleanup();
console.log(fails ? `\n${fails} check(s) failed` : "\nall good 💛");
process.exit(fails || errors.length ? 1 : 0);
