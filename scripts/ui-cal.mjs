#!/usr/bin/env node
/* Calendars UI check — B1 wall-calendar hub, picture-a-day grids, warm day card.
   Both partners, phone + laptop. Adds one mark and removes it again, so it saves nothing.
   usage: node scripts/ui-cal.mjs [base]   (screens in shots/cal) */
const pwDir = process.env.PLAYWRIGHT_DIR;
const { chromium } = await import(pwDir ? `${pwDir}/node_modules/playwright/index.mjs` : "playwright");
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";
import { mkdirSync } from "node:fs";

const BASE = process.argv[2] || "http://localhost:3000";
const OUT = new URL("../shots/cal", import.meta.url).pathname;
mkdirSync(OUT, { recursive: true });
const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const admin = createClient(env.API_URL, env.SERVICE_ROLE_KEY || env.SECRET_KEY, { auth: { persistSession: false } });

async function login(page, email) {
  const { data: link, error } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  if (error) throw error;
  await page.goto(`${BASE}/auth/callback?token_hash=${link.properties.hashed_token}&type=magiclink&next=/today`);
  await page.waitForLoadState("networkidle");
  if (await page.locator(".nux-welcome").count()) { await page.click(".nux-skip"); await page.waitForTimeout(600); }
  if (await page.locator(".nux-layer").count()) { await page.click(".nux-layer"); await page.waitForTimeout(300); }
}
const calm = async (page) => { await page.waitForTimeout(700); for (let i = 0; i < 3 && await page.locator(".nux-layer.show").count(); i++) { await page.locator(".nux-layer.show").click({ position: { x: 5, y: 5 } }).catch(() => {}); await page.waitForTimeout(400); } };

let fails = 0;
const ok = (c, m) => { console.log((c ? "  ✓ " : "  ✗ ") + m); if (!c) fails++; };
const browser = await chromium.launch();
const LABEL = "ui-cal check";

for (const [who, email] of [["zain", "a@duo.test"], ["hamna", "b@duo.test"]]) {
  for (const [dev, vp] of [["phone", { width: 390, height: 844 }], ["laptop", { width: 1366, height: 900 }]]) {
    console.log(`${who} · ${dev}`);
    const ctx = await browser.newContext({ viewport: vp, deviceScaleFactor: 2 });
    const p = await ctx.newPage();
    const errs = []; p.on("pageerror", (e) => errs.push(e.message));
    await login(p, email); await calm(p);

    await p.goto(BASE + "/cal"); await p.waitForLoadState("networkidle"); await calm(p); await p.waitForSelector("#hubFinCard .cw-big", { timeout: 30000 });
    ok(await p.locator("#hubFinCard .cw-band").count() === 1 && await p.locator("#hubCycCard .cw-band").count() === 1, "two wall calendars on the hub");
    ok(await p.locator("#hubFinCard .cw-wt").count() === 7, "this week has 7 days");
    ok(/Rs/.test(await p.textContent("#hubFinCard .cw-big")), "month total shown");
    await p.waitForTimeout(600); await p.screenshot({ path: `${OUT}/${who}_${dev}_hub.png`, fullPage: true });

    await p.click("#hubFinCard"); await p.waitForURL("**/cal/fin"); await p.waitForSelector(".cw-grid .cw-day", { timeout: 30000 }); await p.waitForTimeout(500);
    const n = await p.locator(".cw-grid .cw-day").count();
    ok(n >= 28 && n <= 31, `month grid has ${n} days`);
    ok(await p.locator(".cw-day.tdy").count() === 1, "today is ringed");
    ok((await p.textContent(".cw-head .k")).includes("today"), "day card opens on today");
    await p.screenshot({ path: `${OUT}/${who}_${dev}_month.png`, fullPage: true });
    await p.locator(".cw-grid .cw-day").first().click(); await p.waitForTimeout(400);
    ok(!(await p.textContent(".cw-head .k")).includes("today"), "tapping a day moves the card");
    await p.click(".cw-mh button[aria-label='Previous month']"); await p.waitForTimeout(300);
    ok(await p.locator(".cw-day.tdy").count() === 0, "last month has no today");
    await p.click(".cw-mh button[aria-label='Next month']"); await p.waitForTimeout(300);

    if (who === "zain" && dev === "phone") { // add a mark, then remove it (two taps) — leaves nothing behind
      await p.click("text=mark this day"); await p.fill(".mark-add input", LABEL); await p.click(".mark-add button"); await p.waitForTimeout(1200);
      ok((await p.textContent(".day-panel")).includes(LABEL), "mark added");
      const row = p.locator(".cw-row", { hasText: LABEL });
      await row.locator(".cw-x").click(); await p.waitForTimeout(200);
      ok((await row.locator(".cw-x").textContent()).includes("sure"), "remove asks twice");
      await row.locator(".cw-x").click(); await p.waitForTimeout(1200);
      ok(!(await p.textContent(".day-panel")).includes(LABEL), "mark removed");
    }

    await p.goto(BASE + "/cal/cycle"); await p.waitForSelector(".cw-grid .cw-day", { timeout: 30000 }); await p.waitForTimeout(500);
    ok(await p.locator(".cw-grid .cw-day").count() >= 28, "cycle grid shows the month");
    ok(await p.locator(".cw-head.dusk").count() === 1, "cycle day card");
    await p.screenshot({ path: `${OUT}/${who}_${dev}_cycle.png`, fullPage: true });

    ok(!errs.length, "no page errors" + (errs.length ? ": " + errs.slice(0, 2).join(" | ") : ""));
    await ctx.close();
  }
}
// belt and braces: nothing of ours left behind
await admin.from("calendar_marks").delete().eq("label", LABEL);
await browser.close();
console.log(fails ? `\n${fails} FAILED` : "\ncalendars clean 💛"); process.exit(fails ? 1 : 0);
