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
// a crashed run's card goes first (with everything its statements added)
async function dropCard(id) {
  const { data: sts } = await admin.from("statements").select("id").eq("account_id", id);
  const ids = (sts || []).map((s) => s.id);
  if (ids.length) {
    await admin.from("entries").update({ statement_id: null, account_id: null }).in("statement_id", ids).neq("source", "statement");
    for (const t of ["entries", "office_expenses", "income", "account_moves"]) await admin.from(t).delete().in("statement_id", ids);
  }
  await admin.from("statements").delete().eq("account_id", id);
  await admin.from("account_moves").delete().or(`from_account.eq.${id},to_account.eq.${id}`);
  await admin.from("entries").update({ account_id: null }).eq("account_id", id);
  await admin.from("accounts").delete().eq("id", id);
}
{ const { data: old } = await admin.from("accounts").select("id").eq("couple_id", cid).in("name", ["uistmt Card", "uistmt Two"]); for (const a of old || []) await dropCard(a.id);
  await admin.from("entries").delete().eq("couple_id", cid).like("note", "uistmt %"); }
// sort −1: the made-up card is first in the wallet, so it is the one in front (the test couple keeps cards of its own)
const { data: card } = await admin.from("accounts").insert({ couple_id: cid, owner_id: zId, name: "uistmt Card", kind: "card", sort: -1, tracked: true, label: "made up", opening_balance: 100, opening_on: "2025-12-31" }).select().single();
// a second made-up card at the back: the transfer to your own name goes here, never onto one of the couple's own cards
// (with more than one other card Duo asks which — decision 20)
const { data: card2 } = await admin.from("accounts").insert({ couple_id: cid, owner_id: zId, name: "uistmt Two", kind: "card", sort: 99, tracked: true, label: "made up", opening_balance: 0, opening_on: "2025-12-31" }).select().single();
const { data: cats } = await admin.from("categories").select("id,name").eq("couple_id", cid).order("sort");
// logged by hand: the cafe and its fee as one amount, a day after the bank's date, with no card
const { data: hand } = await admin.from("entries").insert({ couple_id: cid, user_id: zId, kind: "expense", amount: 1220, category_id: cats[0].id, note: "uistmt cafe", happened_at: "2026-01-04T07:00:00Z" }).select().single();
let nearMine = null, nearHers = null; // made for the "same one?" part
async function finish() {
  for (const e of [nearMine, nearHers]) if (e) await admin.from("entries").delete().eq("id", e.id);
  const { data: sts } = await admin.from("statements").select("id").eq("account_id", card.id);
  const ids = (sts || []).map((s) => s.id);
  if (ids.length) for (const t of ["entries", "office_expenses", "income", "account_moves"]) await admin.from(t).delete().in("statement_id", ids).neq("id", hand.id);
  await admin.from("statements").delete().eq("account_id", card.id);
  await admin.from("account_moves").delete().or(`from_account.eq.${card.id},to_account.eq.${card.id}`);
  await admin.from("entries").delete().eq("id", hand.id);
  await admin.from("merchant_rules").delete().eq("user_id", zId).in("pattern", ["bluedoorbooks", "greenleafcafe", "patlee"]);
  await admin.from("accounts").delete().eq("id", card.id);
  if (card2) await dropCard(card2.id);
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
  // the box's header counts them (the ATM line, and the transfer to your own name, which starts as a move): it never says
  // "will be added as General" over a line that won't be (Reviewer 4)
  check((await secText(z, 1)).includes("except the 2 marked otherwise"), "the box says the ATM line and the transfer to your name aren't added as General: " + await secText(z, 1));
  await z.screenshot({ path: `${OUT}/review.png`, fullPage: true });
  console.log("which card? (decision 20)");
  const ownRow = z.locator("button.st-it", { hasText: "Rs 800" });
  check((await ownRow.innerText()).includes("which card?"), "the transfer to your own name asks which card (there is more than one other): " + (await ownRow.innerText()).replace(/\s+/g, " "));
  check(/1 to check first/.test(await z.locator(".st-bar .save-btn").innerText()), "the button waits for it: " + await z.locator(".st-bar .save-btn").innerText());
  await z.locator(".st-bar .save-btn").click(); await z.waitForTimeout(700);
  check(await z.locator(".sheet.show .st-big button", { hasText: "uistmt Two" }).count() === 1 && !(await admin.from("statements").select("id").eq("account_id", card.id)).data?.length, "pressing it early saves nothing and opens “which card?”");
  check((await z.locator(".sheet.show .ms-title").innerText()).includes("Which card?"), "the sheet asks “Which card?”");
  await z.waitForTimeout(3200); // let the note fade before the picture
  await z.screenshot({ path: `${OUT}/which-card.png` });
  await z.locator(".sheet.show .st-big button", { hasText: "uistmt Two" }).click(); await z.waitForTimeout(400);
  check((await ownRow.innerText()).includes("uistmt Two"), "the card picked shows on the line");
  console.log("What was this?");
  await z.locator("button.st-it", { hasText: "Blue Door Books" }).click(); await z.waitForTimeout(400);
  check((await z.locator(".sheet.show .ms-title").innerText()).includes("What was this?"), "tapping a payment asks what it was");
  check(await z.locator(".sheet.show .st-big button").count() >= 3, "with big plain answers");
  await z.locator(".sheet.show .st-big button", { hasText: "General" }).click(); await z.waitForTimeout(200);
  await z.locator(".sheet.show .st-cats .tile").first().click(); await z.waitForTimeout(400);
  check((await z.locator("button.st-it", { hasText: "Blue Door Books" }).innerText()).includes(cats[0].name), "General → a category, and the label changes in place");
  check((await secText(z, 1)).includes("except the 2 marked otherwise"), "a category is still General: the box still counts only those two");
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
    admin.from("entries").select("statement_id,account_id,amount").eq("id", hand.id).single(), admin.from("entries").select("amount,category_id,source,note").eq("statement_id", st.id).eq("source", "statement"),
    admin.from("income").select("amount").eq("statement_id", st.id), admin.from("account_moves").select("kind,amount").eq("statement_id", st.id), admin.from("accounts").select("statement_format").eq("id", card.id).single()]);
  check(h1?.statement_id === st.id && h1?.account_id === card.id && Number(h1?.amount) === 1220, "your hand-logged cafe is linked and now on the card, still Rs 1,220");
  check(ents?.length === 1 && Number(ents[0].amount) === 480 && ents[0].category_id === cats[0].id, "Blue Door Books was added as General, in your category");
  check(inc?.length === 1 && Number(inc[0].amount) === 5000, "the money in was added as income");
  check(mv?.length === 2 && mv.some((m) => m.kind === "cash_out" && Number(m.amount) === 1000), "the ATM withdrawal became cash, and the transfer to your name a move");
  const { data: toTwo } = await admin.from("account_moves").select("kind,amount").eq("statement_id", st.id).eq("to_account", card2.id);
  check(toTwo?.length === 1 && toTwo[0].kind === "transfer" && Number(toTwo[0].amount) === 800, "…to the card you picked");
  check(acc2?.statement_format === "faysal", "the card now knows it takes Faysal statements");
  // the front card's label says its balance at once (the big number counts up to it)
  const frontSays = () => z.locator(".wcard.front .wc-hit").getAttribute("aria-label").then((t) => t || "");
  check((await frontSays()).startsWith("uistmt Card: about Rs 1,600"), "the wallet follows the bank: " + await frontSays());
  check((await z.locator(".wu-sts").innerText()).includes("statement"), "the statement is listed under the card");
  // the latest 3 on the card: your cafe stays one line, now the bank's (set_bank_names), and every line says bank
  const { data: hn } = await admin.from("entries").select("bank_name").eq("id", hand.id).single();
  check(hn?.bank_name === "Green Leaf Cafe", "your matched cafe keeps the bank's name for it");
  const latest = await z.locator(".wcard.front .wl").allInnerTexts();
  check(latest.length === 3 && latest.every((t) => t.includes("bank")), "the card shows its 3 newest lines, all from the bank now: " + latest.map((t) => t.split("\n")[0]).join(" · "));
  await z.locator(".wcard.front .wl-all").click(); await z.waitForTimeout(1500);
  const all = await z.locator(".sheet.show .wl").allInnerTexts();
  check(all.filter((t) => t.includes("Green Leaf Cafe")).length === 1 && all.filter((t) => t.includes("1,220")).length === 1, "See all: the cafe is there once, by the bank's name");
  await z.keyboard.press("Escape"); await z.waitForTimeout(400);
  await z.screenshot({ path: `${OUT}/after.png` });

  console.log("Feed");
  await z.goto(BASE + "/feed"); await z.waitForLoadState("networkidle"); await calm(z);
  const post = z.locator(".st-post", { hasText: "uistmt Card statement" }); // the test couple has statements of its own
  await post.first().waitFor({ timeout: 8000 }).catch(() => {});
  const postText = (await post.count()) ? (await post.first().innerText()).replace(/\s+/g, " ") : "";
  check(await post.count() === 1 && postText.includes("added 1 from your uistmt Card statement") && postText.includes("1 expense"), "the Feed shows one card for the statement: " + postText.slice(0, 90));

  console.log("the same file again");
  await wallet(z); await upload(z, fakeFaysal({ holder: (zProf.display_name || "Zain").toUpperCase() + " RIVERS" }));
  await z.waitForURL(/\/accounts\/statement/, { timeout: 20000 }); await z.waitForSelector(".st-sec"); await calm(z);
  check((await z.locator(".st-warn.stop").innerText()).includes("already added"), "it says you've already added it");
  check(await z.locator(".st-bar .save-btn").isDisabled(), "and the button won't add it twice");

  console.log("removing it");
  await wallet(z);
  await z.locator(".wu-st .link-btn", { hasText: "remove" }).first().click(); await z.locator(".wu-st .link-btn", { hasText: "really" }).click(); await z.waitForTimeout(1500);
  const [{ data: h2 }, { data: left }, { data: stGone }] = await Promise.all([admin.from("entries").select("statement_id,account_id,amount").eq("id", hand.id).single(), admin.from("entries").select("id").eq("note", "Blue Door Books").eq("user_id", zId), admin.from("statements").select("id").eq("account_id", card.id)]);
  check(!stGone?.length && !left?.length && h2?.statement_id === null && h2?.account_id === null, "removing it takes out what it added and puts your cafe back as it was");
  check((await z.locator(".wcard.front .wc-hit").getAttribute("aria-label")).startsWith("uistmt Card: about Rs 100"), "the balance goes back to the starting one");

  console.log("same one?");
  // a near miss of yours (the books: Rs 30 less, three days late, no card) and one your partner logged with no card (the ATM cash, exact)
  ({ data: nearMine } = await admin.from("entries").insert({ couple_id: cid, user_id: zId, kind: "expense", amount: 450, category_id: cats[1].id, note: "uistmt books", happened_at: "2026-01-09T07:00:00Z" }).select().single());
  ({ data: nearHers } = await admin.from("entries").insert({ couple_id: cid, user_id: hId, kind: "expense", amount: 1000, category_id: cats[0].id, note: "uistmt cash", happened_at: "2026-01-05T07:00:00Z" }).select().single());
  await upload(z, fakeFaysal({ holder: (zProf.display_name || "Zain").toUpperCase() + " RIVERS" }));
  await z.waitForURL(/\/accounts\/statement/, { timeout: 20000 }); await z.waitForSelector(".st-sec"); await calm(z);
  check((await secText(z, 0)).startsWith("2 might be ones you logged"), "a box at the top: " + await secText(z, 0));
  check((await secText(z, 1)).startsWith("1 you already logged") && (await secText(z, 2)).startsWith("1 payment you didn't log"), "near misses are neither matched nor added: " + await secText(z, 1) + " · " + await secText(z, 2));
  const nearRow = (t) => z.locator("button.st-it.near", { hasText: t });
  check((await nearRow("Blue Door Books").innerText()).includes("you logged") && (await nearRow("Blue Door Books").innerText()).includes("Rs 450"), "the row says what it looks like: " + (await nearRow("Blue Door Books").innerText()).replace(/\s+/g, " "));
  check(/to check first/.test(await z.locator(".st-bar .save-btn").innerText()), "the button waits: " + await z.locator(".st-bar .save-btn").innerText());
  await z.locator(".st-bar .save-btn").click(); await z.waitForTimeout(600);
  check(/accounts\/statement/.test(z.url()) && !(await admin.from("statements").select("id").eq("account_id", card.id)).data?.length, "pressing it early saves nothing");
  await z.screenshot({ path: `${OUT}/same-box.png`, fullPage: true });
  // the same box in dark, on the smallest phone and on a laptop
  await z.waitForTimeout(3500); // let the note from the early press fade
  const themeWas = await z.evaluate(() => { const t = document.documentElement.dataset.theme; document.documentElement.dataset.theme = "dark"; return t; });
  await z.waitForTimeout(250); await z.screenshot({ path: `${OUT}/same-box-dark.png` });
  await z.setViewportSize({ width: 320, height: 640 }); await z.waitForTimeout(350);
  check(await noSideScroll(z) && await z.evaluate(() => [...document.querySelectorAll(".st-it.near > *")].every((e) => e.getBoundingClientRect().right <= innerWidth)), "the box fits a 320 px phone");
  await z.screenshot({ path: `${OUT}/same-box-320-dark.png` });
  await z.setViewportSize({ width: 1366, height: 860 }); await z.waitForTimeout(450);
  check(await noSideScroll(z), "and a laptop");
  await z.screenshot({ path: `${OUT}/same-box-laptop-dark.png` });
  await z.setViewportSize({ width: 390, height: 844 }); await z.waitForTimeout(350);
  await nearRow("Blue Door Books").click(); await z.waitForTimeout(400);
  const sameSheet = await z.locator(".sheet.show").innerText();
  check(sameSheet.includes("Same one?") && sameSheet.includes("Rs 480") && sameSheet.includes("Rs 450") && sameSheet.includes("your entry becomes Rs 480"), "the sheet shows both side by side and says what yes does");
  await z.screenshot({ path: `${OUT}/same-sheet-dark.png` });
  check(await z.evaluate(() => { const r = document.querySelector(".sheet.show").getBoundingClientRect(); return r.bottom <= innerHeight + 1 && r.top >= 0; }), "the sheet fits the screen");
  await z.evaluate((t) => { document.documentElement.dataset.theme = t || "light"; }, themeWas); await z.waitForTimeout(250);
  await z.screenshot({ path: `${OUT}/same-sheet.png` });
  await z.locator(".sheet.show .st-big button", { hasText: "Yes, the same one" }).click(); await z.waitForTimeout(400);
  await nearRow("Cash from an ATM").click(); await z.waitForTimeout(400);
  const hersSheet = await z.locator(".sheet.show").innerText();
  check(/logged/i.test(hersSheet) && hersSheet.includes("no card") && hersSheet.includes("entry stays as it is"), "your partner's entry is offered too, and yes would leave it alone");
  await z.locator(".sheet.show .st-big button", { hasText: "No, a different payment" }).click(); await z.waitForTimeout(400);
  check((await secText(z, 0)).startsWith("2 checked"), "both answered: " + await secText(z, 0));
  check((await secText(z, 1)).startsWith("2 you already logged") && (await secText(z, 2)).startsWith("2 payments you didn't log"), "yes joins “already logged”, no joins “didn't log”: " + await secText(z, 1) + " · " + await secText(z, 2));
  check(/1 to check first/.test(await z.locator(".st-bar .save-btn").innerText()), "the transfer to your name still waits for its card: " + await z.locator(".st-bar .save-btn").innerText());
  await z.locator("button.st-it", { hasText: "Rs 800" }).click(); await z.waitForTimeout(400);
  await z.locator(".sheet.show .st-big button", { hasText: "uistmt Two" }).click(); await z.waitForTimeout(400);
  check(/Add 3 payments/.test(await z.locator(".st-bar .save-btn").innerText()), "the button is back: " + await z.locator(".st-bar .save-btn").innerText());
  await z.screenshot({ path: `${OUT}/same-done.png`, fullPage: true });
  await z.locator(".st-bar .save-btn").click(); await z.waitForURL(/\/accounts$/, { timeout: 20000 }); await z.waitForTimeout(1200);
  const { data: st3 } = await admin.from("statements").select("id").eq("account_id", card.id).single();
  const [{ data: m1 }, { data: hh }, { data: dup }, { data: cashOut }] = await Promise.all([admin.from("entries").select("amount,statement_id,account_id,category_id").eq("id", nearMine.id).single(), admin.from("entries").select("amount,statement_id,account_id").eq("id", nearHers.id).single(),
    admin.from("entries").select("id").eq("note", "Blue Door Books").eq("user_id", zId), admin.from("account_moves").select("id").eq("statement_id", st3.id).eq("kind", "cash_out")]);
  check(Number(m1?.amount) === 480 && m1?.statement_id === st3.id && m1?.account_id === card.id && m1?.category_id === cats[1].id, "yes: your entry is linked, on the card, Rs 480 now, category kept");
  check(!dup?.length, "…and the books were not added a second time");
  check(Number(hh?.amount) === 1000 && hh?.statement_id === null && hh?.account_id === null && cashOut?.length === 1, "no: the ATM cash was added, and your partner's entry is untouched");
  await z.locator(".wu-st .link-btn", { hasText: "remove" }).first().click(); await z.locator(".wu-st .link-btn", { hasText: "really" }).click(); await z.waitForTimeout(1500);
  const { data: m2 } = await admin.from("entries").select("amount,statement_id,account_id").eq("id", nearMine.id).single();
  check(Number(m2?.amount) === 450 && m2?.statement_id === null && m2?.account_id === null, "removing the statement gives your entry its own amount back");
  await admin.from("entries").delete().in("id", [nearMine.id, nearHers.id]); nearMine = nearHers = null;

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
