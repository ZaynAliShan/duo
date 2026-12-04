#!/usr/bin/env node
/** Money plan, step 5: a statement through the real upload. Signs in as the seeded couple, puts a made-up card in the
 *  wallet, logs one expense by hand, then uploads a made-up Faysal-style PDF (scripts/lib/fake-pdf.mjs — invented names
 *  and numbers): the review's three boxes, "What was this?", the button, what got saved, the balance, the Feed card,
 *  a second upload of the same file, removing it, a file Duo can't read, Hamna's view and a laptop.
 *  Everything it adds is removed at the end.  Usage: node scripts/ui-statements.mjs [baseUrl] */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright")
  .catch(() => { console.error("playwright not found — `npm i -D playwright && npx playwright install chromium`, or set PLAYWRIGHT_DIR"); process.exit(2); });
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";
import { fakeFaysal, fakeOther } from "./lib/fake-pdf.mjs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/statements", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };
const errors = [];
const watch = (p) => { p.on("pageerror", (e) => errors.push(e.message)); p.on("console", (m) => m.type() === "error" && errors.push(m.text())); };
async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  if (await page.locator(".nux-layer").count()) { await page.click(".nux-layer"); await page.waitForTimeout(300); }
  if (await page.locator(".sheet.show").count()) { await page.keyboard.press("Escape"); await page.waitForTimeout(300); }
  if (await page.locator(".moved-note").isVisible()) { await page.locator(".moved-note").click(); await page.waitForTimeout(200); }
}
const noSideScroll = (page) => page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1);
// first visits show a tip over the page (at most two a day): tap it away like a person would
const calm = async (p) => { await p.waitForTimeout(500); for (let i = 0; i < 3 && await p.locator(".nux-layer.show").count(); i++) { await p.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await p.waitForTimeout(400); } };
const wallet = async (p) => { await p.goto(BASE + "/accounts"); await p.waitForLoadState("networkidle"); await p.waitForSelector(".wcard", { timeout: 15000 }); await calm(p); };
const upload = async (p, buf, name = "made-up statement.pdf") => { await p.locator('input[type=file][aria-label^="a statement for"]').setInputFiles({ name, mimeType: "application/pdf", buffer: buf }); };
const secText = (p, n) => p.locator(".st-sec-h .tx").nth(n).innerText().then((t) => t.replace(/\s+/g, " "));

const { data: users } = await admin.auth.admin.listUsers({ perPage: 1000 });
const zId = users.users.find((u) => u.email === "a@duo.test")?.id, hId = users.users.find((u) => u.email === "b@duo.test")?.id;
if (!zId || !hId) { console.error("seeded users not found — run `node scripts/seed-demo.mjs`"); process.exit(2); }
const { data: zProf } = await admin.from("profiles").select("*").eq("id", zId).single();
const cid = zProf.couple_id;
const { data: card } = await admin.from("accounts").insert({ couple_id: cid, owner_id: zId, name: "uistmt Card", kind: "card", sort: 95, tracked: true, label: "made up", opening_balance: 100, opening_on: "2025-12-31" }).select().single();
const { data: cats } = await admin.from("categories").select("id,name").eq("couple_id", cid).order("sort");
// logged by hand: the cafe and its fee as one amount, a day after the bank's date, with no card
const { data: hand } = await admin.from("entries").insert({ couple_id: cid, user_id: zId, kind: "expense", amount: 1220, category_id: cats[0].id, note: "uistmt cafe", happened_at: "2026-01-04T07:00:00Z" }).select().single();
async function finish() {
  const { data: sts } = await admin.from("statements").select("id").eq("account_id", card.id);
  const ids = (sts || []).map((s) => s.id);
  if (ids.length) for (const t of ["entries", "office_expenses", "income", "account_moves"]) await admin.from(t).delete().in("statement_id", ids).neq("id", hand.id);
  await admin.from("statements").delete().eq("account_id", card.id);
  await admin.from("account_moves").delete().or(`from_account.eq.${card.id},to_account.eq.${card.id}`);
  await admin.from("entries").delete().eq("id", hand.id);
  await admin.from("merchant_rules").delete().eq("user_id", zId).in("pattern", ["bluedoorbooks", "greenleafcafe", "patlee"]);
  await admin.from("accounts").delete().eq("id", card.id);
}

try {
  const browser = await chromium.launch();
  const zc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const z = await zc.newPage(); watch(z);
  await login(z, "a@duo.test");
  console.log("upload");
  await wallet(z);
  check(await z.locator(".wu-links").getByText("＋ add a statement").count() === 1, "the card has “＋ add a statement”");
  await upload(z, fakeFaysal({ holder: (zProf.display_name || "Zain").toUpperCase() + " RIVERS" }));
  await z.waitForURL(/\/accounts\/statement/, { timeout: 20000 });
  await z.waitForSelector(".st-sec", { timeout: 15000 }); await calm(z);
  check((await z.locator(".pane-title").innerText()).includes("January statement"), "the review is named for the statement's month");
  check((await z.locator(".st-sub").innerText()).includes("Faysal Bank") && (await z.locator(".st-sub").innerText()).includes("add up"), "it says which bank, the dates, and that the numbers add up");
  check((await secText(z, 0)).startsWith("1 you already logged"), "1 you already logged (the cafe + its fee, a day off): " + await secText(z, 0));
  check((await secText(z, 1)).startsWith("3 payments you didn't log"), "3 payments you didn't log: " + await secText(z, 1));
  check((await secText(z, 2)).startsWith("1 came in"), "1 came in");
  check((await z.locator(".st-it", { hasText: "Cash from an ATM" }).innerText()).includes("Cash"), "the ATM line starts as moved to Cash");
  await z.screenshot({ path: `${OUT}/review.png`, fullPage: true });
  console.log("What was this?");
  await z.locator("button.st-it", { hasText: "Blue Door Books" }).click(); await z.waitForTimeout(400);
  check((await z.locator(".sheet.show .ms-title").innerText()).includes("What was this?"), "tapping a payment asks what it was");
  check(await z.locator(".sheet.show .st-big button").count() >= 3, "with big plain answers");
  await z.locator(".sheet.show .st-big button", { hasText: "General" }).click(); await z.waitForTimeout(200);
  await z.locator(".sheet.show .st-cats .tile").first().click(); await z.waitForTimeout(400);
  check((await z.locator("button.st-it", { hasText: "Blue Door Books" }).innerText()).includes(cats[0].name), "General → a category, and the label changes in place");
  check((await secText(z, 1)).includes("except the 1 you changed"), "the box says what you changed");
  const bar = await z.locator(".st-bar").innerText();
  check(bar.includes("Rs 1,600") && /Add 4 payments/.test(bar), "the button adds 4 payments and says the card will show Rs 1,600: " + bar.replace(/\s+/g, " "));
  check(await z.evaluate(() => { const b = document.querySelector(".st-bar").getBoundingClientRect(); return b.bottom <= innerHeight; }), "the button stays on screen");
  // leaving midway keeps the review
  await wallet(z); await z.goto(BASE + `/accounts/statement?a=${card.id}`); await z.waitForSelector(".st-sec"); await calm(z);
  check((await z.locator("button.st-it", { hasText: "Blue Door Books" }).innerText()).includes(cats[0].name), "leaving and coming back keeps your answers");
  await z.locator(".st-bar .save-btn").click();
  await z.waitForURL(/\/accounts$/, { timeout: 20000 }); await z.waitForTimeout(1200);

  console.log("what got saved");
  const { data: st } = await admin.from("statements").select("*").eq("account_id", card.id).single();
  check(st?.entered === "read" && Number(st.closing_balance) === 1600 && st.period_start === "2026-01-01" && st.period_end === "2026-01-31", "the statement's numbers are kept (not the file)");
  const [{ data: h1 }, { data: ents }, { data: inc }, { data: mv }, { data: acc2 }] = await Promise.all([
    admin.from("entries").select("statement_id,account_id").eq("id", hand.id).single(), admin.from("entries").select("amount,category_id,source,note").eq("statement_id", st.id).eq("source", "statement"),
    admin.from("income").select("amount").eq("statement_id", st.id), admin.from("account_moves").select("kind,amount").eq("statement_id", st.id), admin.from("accounts").select("statement_format").eq("id", card.id).single()]);
  check(h1?.statement_id === st.id && h1?.account_id === card.id, "your hand-logged cafe is linked and now on the card");
  check(ents?.length === 1 && Number(ents[0].amount) === 480 && ents[0].category_id === cats[0].id, "Blue Door Books was added as General, in your category");
  check(inc?.length === 1 && Number(inc[0].amount) === 5000, "the money in was added as income");
  check(mv?.length === 2 && mv.some((m) => m.kind === "cash_out" && Number(m.amount) === 1000), "the ATM withdrawal became cash, and the transfer to your name a move");
  check(acc2?.statement_format === "faysal", "the card now knows it takes Faysal statements");
  check((await z.locator(".wcard.front .wc-big").innerText()).includes("1,600"), "the wallet follows the bank: about Rs 1,600");
  check((await z.locator(".wu-sts").innerText()).includes("statement"), "the statement is listed under the card");
  await z.screenshot({ path: `${OUT}/after.png` });

  console.log("Feed");
  await z.goto(BASE + "/feed"); await z.waitForLoadState("networkidle"); await calm(z);
  const post = z.locator(".st-post").first();
  check(await post.count() === 1 && (await post.innerText()).includes("1 expense from"), "the Feed shows one card for the statement");

  console.log("the same file again");
  await wallet(z); await upload(z, fakeFaysal({ holder: (zProf.display_name || "Zain").toUpperCase() + " RIVERS" }));
  await z.waitForURL(/\/accounts\/statement/, { timeout: 20000 }); await z.waitForSelector(".st-sec"); await calm(z);
  check((await z.locator(".st-warn.stop").innerText()).includes("already added"), "it says you've already added it");
  check(await z.locator(".st-bar .save-btn").isDisabled(), "and the button won't add it twice");

  console.log("removing it");
  await wallet(z);
  await z.locator(".wu-st .link-btn", { hasText: "remove" }).first().click(); await z.locator(".wu-st .link-btn", { hasText: "really" }).click(); await z.waitForTimeout(1500);
  const [{ data: h2 }, { data: left }, { data: stGone }] = await Promise.all([admin.from("entries").select("statement_id,account_id").eq("id", hand.id).single(), admin.from("entries").select("id").eq("note", "Blue Door Books").eq("user_id", zId), admin.from("statements").select("id").eq("account_id", card.id)]);
  check(!stGone?.length && !left?.length && h2?.statement_id === null && h2?.account_id === null, "removing it takes out what it added and puts your cafe back as it was");
  check((await z.locator(".wcard.front .wc-big").innerText()).includes("100"), "the balance goes back to the starting one");

  console.log("a file Duo can't read");
  await upload(z, fakeOther(), "something else.pdf"); await z.waitForTimeout(2500);
  check((await z.locator(".sheet.show .st-problem").innerText()).includes("can't read this one"), "it says so plainly and names the banks it reads");
  await z.keyboard.press("Escape");
  check(await noSideScroll(z), "no sideways scroll");

  console.log("Hamna");
  const hc = await browser.newContext({ viewport: { width: 390, height: 844 } }); const hp = await hc.newPage(); watch(hp);
  await login(hp, "b@duo.test"); await wallet(hp);
  check(await hp.locator(".wu-links").count() === 0 && (await hp.getByText("＋ add a statement").count()) === 0, "the partner can't add statements");
  await hc.close();

  console.log("laptop");
  const lc = await browser.newContext({ viewport: { width: 1366, height: 860 } }); const l = await lc.newPage(); watch(l);
  await login(l, "a@duo.test"); await wallet(l); await upload(l, fakeFaysal({ holder: "SAM RIVERS" }));
  await l.waitForURL(/\/accounts\/statement/, { timeout: 20000 }); await l.waitForSelector(".st-sec"); await calm(l);
  check(await noSideScroll(l), "the review fits a laptop");
  await l.screenshot({ path: `${OUT}/laptop.png` });
  await l.evaluate((id) => localStorage.removeItem("duo-statement-" + id), card.id);
  await lc.close();
  await zc.close(); await browser.close();
} finally {
  await finish();
}
const real = errors.filter((e) => !/favicon|sw\.js|Failed to load resource.*(404|400|403)/.test(e));
check(real.length === 0, "no console errors" + (real.length ? ":\n     " + [...new Set(real)].slice(0, 5).join("\n     ") : ""));
console.log(fails ? `\n${fails} FAILED` : "\nall good 💛");
process.exit(fails ? 1 : 0);
