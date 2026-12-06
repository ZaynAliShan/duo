#!/usr/bin/env node
/** Negative test (plan §3): a third account, via raw REST with its own JWT, must see zero rows in every
 *  table, zero storage objects, and be unable to redeem a used code or join a full couple.
 *  Usage: node scripts/negative-test.mjs   (needs local Supabase running; uses service role to create users) */
import { createClient } from "@supabase/supabase-js";
import { execSync } from "node:child_process";

const env = Object.fromEntries(execSync("npx supabase status -o env", { encoding: "utf8" }).split("\n").filter((l) => l.includes("=")).map((l) => { const i = l.indexOf("="); return [l.slice(0, i).trim(), l.slice(i + 1).trim().replace(/^"|"$/g, "")]; }));
const URL = env.API_URL, ANON = env.ANON_KEY || env.PUBLISHABLE_KEY, SERVICE = env.SERVICE_ROLE_KEY || env.SECRET_KEY;
const admin = createClient(URL, SERVICE, { auth: { persistSession: false } });

async function userClient(email) {
  const { data: u, error } = await admin.auth.admin.createUser({ email, email_confirm: true });
  if (error && !/already/i.test(error.message)) throw error;
  const { data: link } = await admin.auth.admin.generateLink({ type: "magiclink", email });
  const c = createClient(URL, ANON, { auth: { persistSession: false } });
  const { error: e2 } = await c.auth.verifyOtp({ token_hash: link.properties.hashed_token, type: "magiclink" });
  if (e2) throw e2;
  return c;
}
const TABLES = ["couples", "profiles", "invites", "categories", "entries", "hearts", "pings", "checkins", "answers", "goals", "goal_contributions", "bucket_items", "notes", "list_items", "facts", "calendar_marks", "accounts", "cycles", "cycle_logs", "recaps", "budget_months", "budget_lines"];
let fails = 0;
const check = (ok, msg) => { console.log((ok ? "  ✓ " : "  ✗ ") + msg); if (!ok) fails++; };

const stamp = Date.now();
const A = await userClient(`a${stamp}@duo.test`), B = await userClient(`b${stamp}@duo.test`), C = await userClient(`c${stamp}@duo.test`);
for (const [c, n] of [[A, "A"], [B, "B"], [C, "C"]]) await c.from("profiles").update({ display_name: n }).eq("id", (await c.auth.getUser()).data.user.id);

console.log("A starts a Duo, B joins");
const { data: created, error: ce } = await A.rpc("create_couple"); if (ce) throw ce;
const code = created.code;
const { error: be } = await B.rpc("redeem_invite", { p_code: code }); check(!be, "B redeems the code" + (be ? " — " + be.message : ""));
const { data: prof } = await A.from("profiles").select("*"); check(prof.length === 2, `A sees exactly 2 profiles (${prof.length})`);

console.log("A writes some data");
const aId = (await A.auth.getUser()).data.user.id, bId = (await B.auth.getUser()).data.user.id;
const cid = created.couple_id;
const { data: cats } = await A.from("categories").select("id").limit(1);
await A.from("entries").insert({ couple_id: cid, user_id: aId, kind: "expense", amount: 500, category_id: cats[0].id, note: "chai" });
await A.from("checkins").insert({ couple_id: cid, user_id: aId, day: "2026-08-28", mood: "😊" });
await A.from("notes").insert({ couple_id: cid, user_id: aId, body: "hi B" });
await A.from("cycles").insert({ couple_id: cid, user_id: aId, period_start: "2026-08-01" });
const png = new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10]);
const { error: upErr } = await A.storage.from("checkins").upload(`${cid}/${aId}/2026-08-28.jpg`, png, { contentType: "image/jpeg" }); check(!upErr, "A uploads a check-in photo" + (upErr ? " — " + upErr.message : ""));
// the budget works on the couple's current month (both test couples use the default timezone)
const MONTH = new Intl.DateTimeFormat("en-CA", { timeZone: "Asia/Karachi", year: "numeric", month: "2-digit" }).format(new Date()) + "-01";
const monthPlus = (by) => { const [y, m] = MONTH.split("-").map(Number); const d = new Date(Date.UTC(y, m - 1 + by, 1)); return d.toISOString().slice(0, 10); };
const { data: aCash0 } = await A.from("accounts").select("id").eq("owner_id", aId).eq("kind", "cash").single();
const { error: bt0 } = await A.rpc("budget_set_total", { p_account: aCash0.id, p_month: MONTH, p_total: 100000 }); check(!bt0, "A sets this month's money to plan on their cash" + (bt0 ? " — " + bt0.message : ""));

console.log("C (third account) sees nothing");
for (const t of TABLES) { const { data, error } = await C.from(t).select("*"); const want = t === "profiles" ? 1 : 0; check(!error && data.length === want, `${t}: ${data?.length ?? "err"} rows${t === "profiles" ? " (only its own)" : ""}`); }
const { data: objs } = await C.storage.from("checkins").list(cid); check(!objs || objs.length === 0, "storage: 0 objects listed");
const { data: dl, error: dlErr } = await C.storage.from("checkins").download(`${cid}/${aId}/2026-08-28.jpg`); check(!!dlErr && !dl, "storage: cannot download A's photo");
const { error: r1 } = await C.rpc("redeem_invite", { p_code: code }); check(!!r1, "cannot redeem the used code: " + (r1?.message || "ALLOWED!"));
const { data: inv2 } = await A.rpc("create_invite"); check(!inv2, "A cannot mint a new invite for a full couple" + (inv2 ? " — got " + inv2 : ""));
const { error: w1 } = await C.from("entries").insert({ couple_id: cid, user_id: (await C.auth.getUser()).data.user.id, kind: "expense", amount: 1, category_id: cats[0].id }); check(!!w1, "cannot insert into A+B's couple");
const { error: g1 } = await C.from("profiles").update({ couple_id: cid }).eq("id", (await C.auth.getUser()).data.user.id); const { data: cp } = await C.from("profiles").select("couple_id").single(); check(!cp?.couple_id, "cannot set own couple_id directly");

console.log("B (the partner): blur + own-only rules");
const { data: bci } = await B.from("checkins").select("*"); check(bci.length === 0, "B can't see A's check-in before posting (" + bci.length + ")");
const { error: bdl } = await B.storage.from("checkins").download(`${cid}/${aId}/2026-08-28.jpg`); check(!!bdl, "B can't download A's check-in photo before posting");
await B.from("checkins").insert({ couple_id: cid, user_id: bId, day: "2026-08-28", mood: "🥰" });
const { data: bci2 } = await B.from("checkins").select("*"); check(bci2.length === 2, "after posting, B sees both check-ins (" + bci2.length + ")");
const { error: bdl2 } = await B.storage.from("checkins").download(`${cid}/${aId}/2026-08-28.jpg`); check(!bdl2, "after posting, B can download A's photo");
const { data: be1 } = await B.from("entries").update({ amount: 1 }).eq("user_id", aId).select(); check(!be1?.length, "B cannot edit A's entry");
const { data: bn } = await B.from("notes").update({ body: "hacked" }).eq("user_id", aId).select(); check(!bn?.length || bn[0].body === "hi B", "B cannot rewrite A's note text");
const { data: bp } = await B.from("notes").update({ pinned_top: true }).eq("user_id", aId).select(); check(bp?.length === 1 && bp[0].pinned_top, "B CAN pin A's note");
const { data: bcy } = await B.from("cycles").select("*"); check(bcy.length === 0, "B can't see A's cycle while sharing is off");
await A.from("profiles").update({ cycle_shared: true }).eq("id", aId);
const { data: bcy2 } = await B.from("cycles").select("*"); check(bcy2.length === 1, "B sees A's cycle once shared");

console.log("review-fix guarantees");
const { data: pv } = await C.rpc("invite_preview", { p_code: "ZZZZZZ" });
check(pv && pv.ok === false && !("reason" in pv), "invite preview is opaque to strangers");
const { error: sp } = await B.from("bucket_items").insert({ couple_id: cid, title: "forged", added_by: aId });
check(!!sp, "cannot forge the partner as author of a bucket item");
const { data: delCi } = await B.from("checkins").delete().eq("user_id", bId).select();
check(!delCi?.length, "a posted check-in cannot be deleted (peek-and-retract closed)");
const { data: gRow } = await A.from("goals").insert({ couple_id: cid, name: "t", target_amount: 100 }).select().single();
await A.from("goal_contributions").insert({ goal_id: gRow.id, couple_id: cid, user_id: aId, amount: 100 });
const { data: gDone } = await A.from("goals").select("completed_at").eq("id", gRow.id).single();
check(!!gDone.completed_at, "goal completion is set by the DB trigger");

console.log("audit-fix guarantees (errors-v1)");
check(/^[A-Z2-9]{10}$/.test(code), "invite codes are 10 characters: " + code);
const anon = createClient(URL, ANON, { auth: { persistSession: false } });
const { error: anonCc } = await anon.rpc("create_couple"); check(!!anonCc, "anon cannot call create_couple: " + (anonCc?.message || "ALLOWED!"));
const { error: anonCi } = await anon.rpc("current_couple_id"); check(!!anonCi, "anon cannot call current_couple_id: " + (anonCi?.message || "ALLOWED!"));
// C starts their own Duo, then tries to reach across into A+B's rows through child→parent references
const { data: cDuo, error: cDuoErr } = await C.rpc("create_couple"); check(!cDuoErr, "C can start their own Duo");
const cId = (await C.auth.getUser()).data.user.id;
const { data: pvAnon } = await anon.rpc("invite_preview", { p_code: cDuo.code }); check(pvAnon?.ok === true && !("inviter" in pvAnon), "anon preview of a valid code carries no inviter name");
const { data: pvAuth } = await A.rpc("invite_preview", { p_code: cDuo.code }); check(pvAuth?.ok === true && typeof pvAuth.inviter === "string", "signed-in preview of a valid code does show the inviter");
const { error: xgc } = await C.from("goal_contributions").insert({ goal_id: gRow.id, couple_id: cDuo.couple_id, user_id: cId, amount: 5 });
check(!!xgc, "C cannot contribute to A+B's goal from their own couple");
const { data: aEntry } = await A.from("entries").select("id").limit(1).single();
const { error: xh } = await C.from("hearts").insert({ entry_id: aEntry.id, couple_id: cDuo.couple_id, user_id: cId });
check(!!xh, "C cannot heart A+B's entry from their own couple");
const { data: aNote } = await A.from("notes").select("id").limit(1).single();
const { error: xli } = await C.from("list_items").insert({ note_id: aNote.id, couple_id: cDuo.couple_id, text: "x", added_by: cId });
check(!!xli, "C cannot add a list item to A+B's note");
const { data: cNote } = await C.from("notes").insert({ couple_id: cDuo.couple_id, user_id: cId, body: "mine" }).select().single();
const { data: xpin } = await C.from("notes").update({ goal_id: gRow.id }).eq("id", cNote.id).select();
check(!xpin?.length, "C cannot pin their note to A+B's goal");
const { error: xfact } = await C.from("facts").insert({ couple_id: cDuo.couple_id, about_profile_id: aId, label: "x" });
check(!!xfact, "C cannot write a fact 'about' A");
const { error: xcat } = await C.from("entries").insert({ couple_id: cDuo.couple_id, user_id: cId, kind: "expense", amount: 1, category_id: cats[0].id });
check(!!xcat, "C cannot file an expense under A+B's category");
const { error: negCap } = await A.from("categories").update({ monthly_cap: -5 }).eq("id", cats[0].id); check(!!negCap, "a negative soft cap is rejected");
// check-in photos now carry a version suffix: <day>.<v>.jpg — the blur rule must still read the day
const { error: vUp } = await A.storage.from("checkins").upload(`${cid}/${aId}/2026-08-27.k1x.jpg`, png, { contentType: "image/jpeg" }); check(!vUp, "A uploads a versioned check-in photo" + (vUp ? " — " + vUp.message : ""));
const { error: vB } = await B.storage.from("checkins").download(`${cid}/${aId}/2026-08-27.k1x.jpg`); check(!!vB, "B can't download A's versioned photo for a day B hasn't posted");
const { error: vA } = await A.storage.from("checkins").download(`${cid}/${aId}/2026-08-27.k1x.jpg`); check(!vA, "A can download their own versioned photo");
const { data: streaks, error: stErr } = await A.rpc("checkin_streaks"); check(!stErr && Array.isArray(streaks) && streaks.length === 2, "checkin_streaks() returns both members" + (stErr ? " — " + stErr.message : ""));
const { data: cFactsOnce } = await C.from("facts").select("id"); const nFacts = cFactsOnce.length;
await admin.rpc("seed_person_facts", { p_couple: cDuo.couple_id, p_profile: cId }); // service role may re-seed; the function must no-op
const { data: cFactsTwice } = await C.from("facts").select("id"); check(cFactsTwice.length === nFacts, "seed_person_facts is idempotent");

console.log("payment methods (money plan, step 1)");
const { data: accAll } = await A.from("accounts").select("*");
const aCash = accAll?.find((x) => x.owner_id === aId && x.kind === "cash"), bCash = accAll?.find((x) => x.owner_id === bId && x.kind === "cash");
check(!!aCash && !!bCash && accAll.length === 2, `starting and joining a Duo each made a Cash (${accAll?.length} methods)`);
const { data: aCard, error: aCardErr } = await A.from("accounts").insert({ couple_id: cid, owner_id: aId, name: "Bank One", kind: "card" }).select().single();
check(!aCardErr && !!aCard, "A adds a card of their own" + (aCardErr ? " — " + aCardErr.message : ""));
const { error: dupErr } = await A.from("accounts").insert({ couple_id: cid, owner_id: aId, name: "  bank one ", kind: "card" });
check(dupErr?.code === "23505", "the same name twice is rejected");
const { error: forgeErr } = await B.from("accounts").insert({ couple_id: cid, owner_id: aId, name: "Forged", kind: "card" });
check(!!forgeErr, "B cannot create a method in A's name");
const { data: bRen } = await B.from("accounts").update({ name: "Hijacked" }).eq("id", aCard.id).select();
check(!bRen?.length, "B cannot rename A's card");
const { data: bArch } = await B.from("accounts").update({ archived: true }).eq("id", aCard.id).select();
check(!bArch?.length, "B cannot archive A's card");
const { data: bDel } = await B.from("accounts").delete().eq("id", aCard.id).select();
const { data: aDel } = await A.from("accounts").delete().eq("id", aCard.id).select();
check(!bDel?.length && !aDel?.length, "nobody can delete a method (archive only)");
const { error: tagOwn } = await A.from("entries").insert({ couple_id: cid, user_id: aId, kind: "expense", amount: 70, category_id: cats[0].id, account_id: aCard.id });
check(!tagOwn, "A tags an expense with their own card" + (tagOwn ? " — " + tagOwn.message : ""));
const { error: tagTheirs } = await B.from("entries").insert({ couple_id: cid, user_id: bId, kind: "expense", amount: 71, category_id: cats[0].id, account_id: aCard.id });
check(!!tagTheirs, "B cannot tag an expense with A's card");
const { data: bOwnEntry } = await B.from("entries").insert({ couple_id: cid, user_id: bId, kind: "expense", amount: 72, category_id: cats[0].id, account_id: bCash.id }).select().single();
const { data: bRetag } = await B.from("entries").update({ account_id: aCard.id }).eq("id", bOwnEntry.id).select();
check(!bRetag?.length, "B cannot move their own expense onto A's card");
const { error: tagForeign } = await C.from("entries").insert({ couple_id: cDuo.couple_id, user_id: cId, kind: "expense", amount: 1, account_id: aCard.id });
check(!!tagForeign, "C cannot tag an expense with a card from another Duo");
const { data: cSees } = await C.from("accounts").select("id").in("id", [aCard.id, aCash.id, bCash.id]);
check(!cSees?.length, "C sees none of A+B's methods");
const { data: bSees } = await B.from("accounts").select("id").eq("id", aCard.id);
check(bSees?.length === 1, "B can read A's card (the feed shows its name)");
// leaving archives your methods in the Duo you left; the entry keeps pointing at the (archived) card
await C.rpc("leave_couple");
const { data: cAfter } = await admin.from("accounts").select("archived").eq("owner_id", cId);
check(!cAfter?.length || cAfter.every((x) => x.archived), "leaving a Duo retires your methods there (or removes them with the Duo)");

console.log("office (money plan, step 3)");
const today = new Date().toISOString().slice(0, 10);
const { error: offA0 } = await A.from("office_expenses").insert({ couple_id: cid, user_id: aId, item: "Paper", amount: 10, spent_on: today });
check(!!offA0, "no office rows while the switch is off");
const { error: offImp0 } = await A.rpc("import_office", { p_file: "x.csv", p_rows: [{ item: "Paper", amount: 10, spent_on: today }] });
check(!!offImp0, "no sheet import while the switch is off either");
const { data: bFlip } = await B.from("profiles").update({ office_on: true }).eq("id", aId).select();
check(!bFlip?.length, "B cannot switch office on for A");
await A.from("profiles").update({ office_on: true }).eq("id", aId);
const { data: offRow, error: offA1 } = await A.from("office_expenses").insert({ couple_id: cid, user_id: aId, item: "Paper", amount: 3411.19, spent_on: today, account_id: aCard.id }).select().single();
check(!offA1 && Number(offRow?.amount) === 3411.19, "switched on, A adds an office row on their own card, paisa kept" + (offA1 ? " — " + offA1.message : ""));
const { error: offCard } = await A.from("office_expenses").insert({ couple_id: cid, user_id: aId, item: "x", amount: 1, spent_on: today, account_id: bCash.id });
check(!!offCard, "A cannot tag an office row with B's Cash");
const { error: offForge } = await B.from("office_expenses").insert({ couple_id: cid, user_id: aId, item: "forged", amount: 1, spent_on: today });
check(!!offForge, "B cannot add an office row in A's name");
const { error: offB } = await B.from("office_expenses").insert({ couple_id: cid, user_id: bId, item: "mine", amount: 1, spent_on: today });
check(!!offB, "B, with office off, cannot add their own");
const { data: bReads } = await B.from("office_expenses").select("id");
check(bReads?.length === 1, "B can read A's office rows");
const { data: bEdit } = await B.from("office_expenses").update({ amount: 1 }).eq("id", offRow.id).select();
const { data: bDelO } = await B.from("office_expenses").delete().eq("id", offRow.id).select();
check(!bEdit?.length && !bDelO?.length, "B cannot change or remove A's office row");
const { data: impId, error: impErr } = await A.rpc("import_office", { p_file: "made-up.csv", p_rows: [{ item: "Chair", amount: 9000, spent_on: today }, { item: "Misc.", amount: 1.25, spent_on: today, account_id: aCard.id }] });
check(!impErr && !!impId, "A brings in a sheet in one go" + (impErr ? " — " + impErr.message : ""));
const { error: impBad } = await A.rpc("import_office", { p_file: "bad.csv", p_rows: [{ item: "ok", amount: 5, spent_on: today }, { item: "bad", amount: -1, spent_on: today }] });
const { data: afterBad } = await A.from("office_expenses").select("id").eq("item", "ok");
check(!!impBad && !afterBad?.length, "one bad row and nothing from that sheet is saved");
const { error: impTheirCard } = await A.rpc("import_office", { p_file: "c.csv", p_rows: [{ item: "x", amount: 5, spent_on: today, account_id: bCash.id }] });
check(!!impTheirCard, "an import cannot tag rows with B's card");
const { data: bDelImp } = await B.from("office_imports").delete().eq("id", impId).select();
check(!bDelImp?.length, "B cannot take A's import out");
const { data: cOff } = await C.from("office_expenses").select("id"); const { data: cImp } = await C.from("office_imports").select("id");
check(!cOff?.length && !cImp?.length, "C sees no office rows and no imports");
const { data: anonOff } = await anon.from("office_expenses").select("id");
check(!anonOff?.length, "anonymous sees no office rows");
const { error: anonImp } = await anon.rpc("import_office", { p_file: "x", p_rows: [] });
check(!!anonImp, "anonymous cannot call import_office");
await A.from("office_imports").delete().eq("id", impId);
const { data: impGone } = await A.from("office_expenses").select("id").eq("import_id", impId);
check(!impGone?.length, "taking the import out removes its rows");
// moving between household and office: only your own rows, in one step
const { data: aExp } = await A.from("entries").insert({ couple_id: cid, user_id: aId, kind: "expense", amount: 500, category_id: cats[0].id, note: "toner" }).select().single();
const { error: bMove } = await B.rpc("move_entry_to_office", { p_entry: aExp.id, p_row: { item: "x", amount: 500, spent_on: today } });
const { data: stillThere } = await A.from("entries").select("id").eq("id", aExp.id);
check(!!bMove && stillThere?.length === 1, "B cannot move A's expense to Office (and nothing half-happens)");
const { data: movedId, error: aMove } = await A.rpc("move_entry_to_office", { p_entry: aExp.id, p_row: { item: "toner", amount: 500, spent_on: today } });
const { data: entGone } = await A.from("entries").select("id").eq("id", aExp.id);
check(!aMove && !!movedId && !entGone?.length, "A moves their own expense to Office");
const { error: bBack } = await B.rpc("move_office_to_entry", { p_office: movedId, p_row: { amount: 500, category_id: cats[0].id, happened_at: new Date().toISOString() } });
check(!!bBack, "B cannot move A's office row to General");
const { data: backId, error: aBack } = await A.rpc("move_office_to_entry", { p_office: movedId, p_row: { amount: 499.6, category_id: cats[0].id, note: "toner", happened_at: new Date().toISOString() } });
const { data: backRow } = await A.from("entries").select("amount").eq("id", backId).single();
check(!aBack && Number(backRow?.amount) === 500, "…and back to General, as whole rupees");

console.log("balances, income and moving money (money plan, step 4)");
{
  const { data: tr, error: trErr } = await A.from("accounts").update({ tracked: true, label: "made up", emoji: "🏦", color: "#7FA477", opening_balance: 1000.5, opening_on: today }).eq("id", aCard.id).select().single();
  check(!trErr && tr?.tracked, "A keeps a balance for their own card" + (trErr ? " — " + trErr.message : ""));
  const { data: bTr } = await B.from("accounts").update({ tracked: false, opening_balance: 1 }).eq("id", aCard.id).select();
  check(!bTr?.length, "B cannot change A's card or its starting balance");
  const { error: cashTr } = await A.from("accounts").update({ tracked: true }).eq("id", aCash.id);
  check(!!cashTr, "Cash never keeps a bank balance");
  const { error: halfOpen } = await A.from("accounts").update({ opening_balance: 5, opening_on: null }).eq("id", aCard.id);
  check(!!halfOpen, "a starting balance needs its day");
  // the bank's number
  const { data: st, error: stErr } = await A.from("statements").insert({ couple_id: cid, account_id: aCard.id, user_id: aId, period_end: today, closing_balance: 990.25 }).select().single();
  check(!stErr && !!st, "A types what the bank says for their own card" + (stErr ? " — " + stErr.message : ""));
  const { error: stB } = await B.from("statements").insert({ couple_id: cid, account_id: aCard.id, user_id: bId, period_end: today, closing_balance: 1 });
  check(!!stB, "B cannot type a bank number for A's card");
  const { error: stBforge } = await B.from("statements").insert({ couple_id: cid, account_id: aCard.id, user_id: aId, period_end: today, closing_balance: 1 });
  check(!!stBforge, "B cannot do it in A's name either");
  const { data: stBdel } = await B.from("statements").delete().eq("id", st.id).select();
  check(!stBdel?.length, "B cannot remove A's bank number");
  // income
  const { data: inc, error: incErr } = await A.from("income").insert({ couple_id: cid, user_id: aId, account_id: aCard.id, amount: 85000.5, source_label: "Freelance", received_on: today }).select().single();
  check(!incErr && Number(inc?.amount) === 85000.5, "A adds income into their own card, paisa kept" + (incErr ? " — " + incErr.message : ""));
  const { error: incTheirs } = await A.from("income").insert({ couple_id: cid, user_id: aId, account_id: bCash.id, amount: 1, received_on: today });
  check(!!incTheirs, "A cannot put income into B's Cash");
  const { error: incB } = await B.from("income").insert({ couple_id: cid, user_id: bId, account_id: aCard.id, amount: 1, received_on: today });
  check(!!incB, "B cannot put income into A's card");
  const { error: incNeg } = await A.from("income").insert({ couple_id: cid, user_id: aId, account_id: aCard.id, amount: -5, received_on: today });
  check(!!incNeg, "income is never negative");
  const { data: bIncEdit } = await B.from("income").update({ amount: 1 }).eq("id", inc.id).select();
  const { data: bIncDel } = await B.from("income").delete().eq("id", inc.id).select();
  check(!bIncEdit?.length && !bIncDel?.length, "B cannot change or remove A's income");
  // moving money
  const { data: mv, error: mvErr } = await A.from("account_moves").insert({ couple_id: cid, user_id: aId, kind: "cash_out", from_account: aCard.id, to_account: aCash.id, amount: 200, moved_on: today }).select().single();
  check(!mvErr && !!mv, "A moves money from their card to their Cash" + (mvErr ? " — " + mvErr.message : ""));
  const { error: mvSent } = await A.from("account_moves").insert({ couple_id: cid, user_id: aId, kind: "sent", from_account: aCard.id, to_account: null, amount: 25, moved_on: today, note: "made up" });
  check(!mvSent, "A sends money to someone else" + (mvSent ? " — " + mvSent.message : ""));
  const { error: mvInto } = await A.from("account_moves").insert({ couple_id: cid, user_id: aId, kind: "transfer", from_account: aCard.id, to_account: bCash.id, amount: 1, moved_on: today });
  check(!!mvInto, "A cannot move money into B's Cash");
  const { error: mvB } = await B.from("account_moves").insert({ couple_id: cid, user_id: bId, kind: "transfer", from_account: aCard.id, to_account: bCash.id, amount: 1, moved_on: today });
  check(!!mvB, "B cannot move money out of A's card");
  const { error: mvSame } = await A.from("account_moves").insert({ couple_id: cid, user_id: aId, kind: "transfer", from_account: aCard.id, to_account: aCard.id, amount: 1, moved_on: today });
  check(!!mvSame, "a move needs two different sides");
  const { error: mvSentTo } = await A.from("account_moves").insert({ couple_id: cid, user_id: aId, kind: "sent", from_account: aCard.id, to_account: aCash.id, amount: 1, moved_on: today });
  check(!!mvSentTo, "money sent away has no account of yours on the other side");
  const { data: bMvDel } = await B.from("account_moves").delete().eq("id", mv.id).select();
  check(!bMvDel?.length, "B cannot remove A's move");
  // everyone in the Duo reads; nobody else does
  const [{ data: bSt }, { data: bInc }, { data: bMv }] = await Promise.all([B.from("statements").select("id"), B.from("income").select("id"), B.from("account_moves").select("id")]);
  check(bSt?.length === 1 && bInc?.length === 1 && bMv?.length === 2, "B reads A's bank numbers, income and moves");
  const [{ data: cSt }, { data: cInc }, { data: cMv }] = await Promise.all([C.from("statements").select("id"), C.from("income").select("id"), C.from("account_moves").select("id")]);
  check(!cSt?.length && !cInc?.length && !cMv?.length, "C sees no bank numbers, income or moves");
  const [{ data: nSt }, { data: nInc }, { data: nMv }] = await Promise.all([anon.from("statements").select("id"), anon.from("income").select("id"), anon.from("account_moves").select("id")]);
  check(!nSt?.length && !nInc?.length && !nMv?.length, "anonymous sees none of it");
  const cUid = (await C.auth.getUser()).data.user.id;
  const { error: cInc2 } = await C.from("income").insert({ couple_id: cid, user_id: cUid, account_id: aCard.id, amount: 1, received_on: today });
  check(!!cInc2, "C cannot add income into A's card");
  const { data: stGone } = await A.from("statements").delete().eq("id", st.id).select();
  check(stGone?.length === 1, "A can take their own bank number back out");
}

console.log("statements read from a file (money plan, step 5)");
{
  const day = today;
  const { data: aExp2 } = await A.from("entries").insert({ couple_id: cid, user_id: aId, kind: "expense", amount: 1220, category_id: cats[0].id, happened_at: new Date().toISOString() }).select().single();
  const p = { account_id: aCard.id, format: "faysal", tail: "1234", period_start: day, period_end: day, opening: 100, closing: 2080,
    matched: [{ table: "entries", id: aExp2.id }],
    entries: [{ amount: 650.4, category_id: cats[0].id, note: "made up cafe", happened_at: new Date().toISOString() }],
    office: [{ item: "made up paper", amount: 99.5, spent_on: day }],
    income: [{ amount: 5000, source_label: "Income", received_on: day }],
    moves: [{ kind: "cash_out", to_account: aCash.id, amount: 1000, moved_on: day }, { kind: "sent", amount: 50, moved_on: day, note: "made up" }],
    rules: [{ pattern: "madeupcafe", answer: "general", category_id: cats[0].id }], ignored: ["x"] };
  const { error: bApply } = await B.rpc("apply_statement", { p });
  check(!!bApply, "B cannot add a statement to A's card");
  const { error: cApply } = await C.rpc("apply_statement", { p });
  check(!!cApply, "C cannot add a statement to A's card");
  const { data: stId, error: aApply } = await A.rpc("apply_statement", { p });
  check(!aApply && !!stId, "A adds a statement to their own card in one go" + (aApply ? " — " + aApply.message : ""));
  const [{ data: e1 }, { data: e2 }, { data: o1 }, { data: i1 }, { data: m1 }] = await Promise.all([
    A.from("entries").select("statement_id,account_id,source,amount").eq("id", aExp2.id).single(),
    A.from("entries").select("amount,source").eq("statement_id", stId).eq("source", "statement"),
    A.from("office_expenses").select("amount").eq("statement_id", stId), A.from("income").select("amount").eq("statement_id", stId), A.from("account_moves").select("kind,from_account").eq("statement_id", stId)]);
  check(e1?.statement_id === stId && e1?.account_id === aCard.id && e1?.source === "manual" && Number(e1?.amount) === 1220, "the matched entry is linked and moved onto the card, still yours, its amount untouched");
  check(e2?.length === 1 && Number(e2[0].amount) === 650 && o1?.length === 1 && Number(o1[0].amount) === 99.5 && i1?.length === 1 && m1?.length === 2 && m1.every((m) => m.from_account === aCard.id),
    "it added the new expense (whole rupees), office item (paisa), income and both moves from the card");
  const { error: again } = await A.rpc("apply_statement", { p: { ...p, matched: [] } });
  check(!!again && /already added/.test(again.message), "the same statement can't be added twice");
  const { error: steal } = await A.rpc("apply_statement", { p: { ...p, period_end: "2026-01-02", matched: [{ table: "entries", id: aExp2.id }] } });
  check(!!steal, "a row already on a statement can't be matched again (and nothing half-happens)");
  const { data: halfSt } = await A.from("statements").select("id").eq("period_end", "2026-01-02");
  check(!halfSt?.length, "…the failed one left no statement behind");
  const { data: bEntryMatch } = await B.from("entries").insert({ couple_id: cid, user_id: bId, kind: "expense", amount: 5, category_id: cats[0].id }).select().single();
  const { error: theirRow } = await A.rpc("apply_statement", { p: { ...p, period_end: "2026-01-03", entries: [], office: [], income: [], moves: [], matched: [{ table: "entries", id: bEntryMatch.id }] } });
  check(!!theirRow, "A cannot match B's entry onto a statement");
  const { data: rulesB } = await B.from("merchant_rules").select("id");
  const { data: rulesA } = await A.from("merchant_rules").select("pattern");
  check(!rulesB?.length && rulesA?.length === 1, "remembered answers are A's alone");
  // the bank's name for a matched row (the Wallet's latest lines, migration 20261210000000) — only yours, only on that statement
  if (!(await A.from("entries").select("bank_name").limit(1)).error) {
    const names = [{ table: "entries", id: aExp2.id, name: "MADE UP SHOP" }];
    const { data: bN } = await B.rpc("set_bank_names", { p_statement: stId, p_names: names });
    const { data: cN } = await C.rpc("set_bank_names", { p_statement: stId, p_names: names });
    const { data: nameStill } = await A.from("entries").select("bank_name").eq("id", aExp2.id).single();
    check(!bN && !cN && nameStill?.bank_name == null, "B and C cannot put a bank name on A's matched entry");
    const { data: wrongSt } = await A.rpc("set_bank_names", { p_statement: crypto.randomUUID(), p_names: names });
    check(wrongSt === 0, "a bank name only goes on a row that's on that statement");
    const { data: aN } = await A.rpc("set_bank_names", { p_statement: stId, p_names: [...names, { table: "entries", id: bEntryMatch.id, name: "NOT YOURS" }] });
    const [{ data: named }, { data: bRow }] = await Promise.all([A.from("entries").select("bank_name").eq("id", aExp2.id).single(), B.from("entries").select("bank_name").eq("id", bEntryMatch.id).single()]);
    check(aN === 1 && named?.bank_name === "MADE UP SHOP" && bRow?.bank_name == null, "A names their own matched entry, and nobody else's");
  } else console.log("  (bank names: migration 20261210000000 not applied — skipped)");
  const { error: bRemove } = await B.rpc("remove_statement", { p_id: stId });
  const { data: stStill } = await A.from("statements").select("id").eq("id", stId);
  check(!!bRemove && stStill?.length === 1, "B cannot remove A's statement");
  const { error: aRemove } = await A.rpc("remove_statement", { p_id: stId });
  const [{ data: e1b }, { data: gone1 }, { data: gone2 }, { data: gone3 }] = await Promise.all([
    A.from("entries").select("statement_id,account_id").eq("id", aExp2.id).single(), A.from("entries").select("id").eq("source", "statement"),
    A.from("office_expenses").select("id").eq("item", "made up paper"), A.from("account_moves").select("id").eq("note", "made up").eq("amount", 50)]);
  check(!aRemove && e1b?.statement_id === null && e1b?.account_id === null && !gone1?.length && !gone2?.length && !gone3?.length,
    "removing it takes out what it added and puts the matched entry back as it was");
  // "same one?" — a matched row may also take the bank's amount, and removing the statement gives its own amount back
  const { data: nearE } = await A.from("entries").insert({ couple_id: cid, user_id: aId, kind: "expense", amount: 4800, category_id: cats[0].id }).select().single();
  const base = { ...p, period_start: "2026-02-01", period_end: "2026-02-28", entries: [], office: [], income: [], moves: [], rules: [], ignored: [] };
  const { error: zeroAmt } = await A.rpc("apply_statement", { p: { ...base, matched: [{ table: "entries", id: nearE.id, amount: 0 }] } });
  check(!!zeroAmt, "a “same one” amount must be more than zero");
  const { error: theirAmt } = await A.rpc("apply_statement", { p: { ...base, matched: [{ table: "entries", id: bEntryMatch.id, amount: 999 }] } });
  const { data: bStill } = await B.from("entries").select("amount,statement_id").eq("id", bEntryMatch.id).single();
  check(!!theirAmt && Number(bStill?.amount) === 5 && bStill?.statement_id === null, "A cannot change the amount of B's entry through a statement");
  const { data: noSt } = await A.from("statements").select("id").eq("period_end", "2026-02-28");
  check(!noSt?.length, "…and neither failed try left a statement behind");
  const { data: st2, error: sameErr } = await A.rpc("apply_statement", { p: { ...base, matched: [{ table: "entries", id: nearE.id, amount: 5000.4 }] } });
  const { data: n1 } = await A.from("entries").select("amount,statement_id,account_id").eq("id", nearE.id).single();
  check(!sameErr && Number(n1?.amount) === 5000 && n1?.statement_id === st2 && n1?.account_id === aCard.id, "“same one”: A's entry is linked, moved onto the card and takes the bank's amount (whole rupees)" + (sameErr ? " — " + sameErr.message : ""));
  const { error: rm2 } = await A.rpc("remove_statement", { p_id: st2 });
  const { data: n2 } = await A.from("entries").select("amount,statement_id,account_id").eq("id", nearE.id).single();
  check(!rm2 && Number(n2?.amount) === 4800 && n2?.statement_id === null && n2?.account_id === null, "removing that statement gives the entry its own amount back");
  await A.from("entries").delete().eq("id", nearE.id);
  await A.from("entries").delete().eq("id", aExp2.id); await B.from("entries").delete().eq("id", bEntryMatch.id);
}

console.log("budget: one plan per card a month, written only through its functions (plan-budgeting.md §0)");
{
  const { data: aCats } = await A.from("categories").select("id").eq("archived", false).order("sort").limit(3);
  const [c1, c2] = aCats;
  const { data: jar } = await A.from("goals").insert({ couple_id: cid, name: "jar", target_amount: 100000 }).select().single();
  const { data: gone } = await A.from("categories").insert({ couple_id: cid, name: "gone", archived: true }).select().single();
  const { data: aCash } = await A.from("accounts").select("id").eq("owner_id", aId).eq("kind", "cash").single();
  const { data: bCash } = await B.from("accounts").select("id").eq("owner_id", bId).eq("kind", "cash").single();
  const P = (acct, extra) => ({ p_account: acct, p_month: MONTH, ...extra });
  const totalOf = async (acct) => Number((await A.from("budget_months").select("total").eq("account_id", acct).eq("month", MONTH).maybeSingle()).data?.total);
  const lineOf = async (acct, catId) => (await A.from("budget_lines").select("amount,moved").eq("account_id", acct).eq("month", MONTH).eq("category_id", catId).maybeSingle()).data;

  const { error: dIns } = await A.from("budget_months").insert({ couple_id: cid, account_id: aCash.id, month: monthPlus(1) });
  check(!!dIns, "nobody writes budget_months directly");
  const { error: dUpdE, data: dUpd } = await A.from("budget_months").update({ total: 1 }).eq("couple_id", cid).select();
  check((!!dUpdE || !dUpd?.length) && (await totalOf(aCash.id)) === 100000, "…or changes a total without the function");
  const { error: dLine } = await A.from("budget_lines").insert({ couple_id: cid, account_id: aCash.id, month: MONTH, kind: "category", category_id: c1.id, name: "x", emoji: "x", amount: 5 });
  check(!!dLine, "nobody writes budget_lines directly");

  const { error: noTot } = await B.rpc("budget_set_line", P(bCash.id, { p_kind: "goal", p_id: jar.id, p_amount: 10000 }));
  check(!!noTot && /money to plan first/.test(noTot.message), "a jar can't be planned on a card with no money to plan yet");
  await B.rpc("budget_set_total", P(bCash.id, { p_total: 30000 }));
  const { error: l1 } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c1.id, p_amount: 20000.4 }));
  const { error: l2 } = await B.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c2.id, p_amount: 5000 }));
  const { error: l3 } = await B.rpc("budget_set_line", P(bCash.id, { p_kind: "goal", p_id: jar.id, p_amount: 10000 }));
  check(!l1 && !l2 && !l3 && Number((await lineOf(aCash.id, c1.id))?.amount) === 20000, "A plans on their cash; B plans on A's cash and on their own (whole rupees)" + (l1 || l2 || l3 ? " — " + (l1 || l2 || l3).message : ""));
  const { data: perCard } = await B.from("budget_lines").select("account_id").eq("month", MONTH);
  check(perCard?.filter((x) => x.account_id === aCash.id).length === 2 && perCard?.filter((x) => x.account_id === bCash.id).length === 1, "each card keeps its own lines, and B reads them all");
  check(await totalOf(bCash.id) === 30000, "a total set on one card isn't on another");
  const { error: over } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c2.id, p_amount: 80001 }));
  const { error: fits } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c2.id, p_amount: 80000 }));
  check(!!over && /left to plan \(Rs 80,000\)/.test(over.message) && !fits, "a card's jars can't hold more than its money to plan — up to it is fine" + (over ? " (" + over.message + ")" : ""));
  await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c2.id, p_amount: 5000 }));
  const { error: under } = await A.rpc("budget_set_total", P(aCash.id, { p_total: 24999 }));
  const { error: clear } = await A.rpc("budget_set_total", P(aCash.id, { p_total: null }));
  check(!!under && !!clear && (await totalOf(aCash.id)) === 100000, "the money to plan can't go below what the jars hold, or be cleared while they hold something");
  const { data: dDel } = await A.from("budget_lines").delete().eq("couple_id", cid).select();
  check(!dDel?.length && (await A.from("budget_lines").select("id").eq("month", MONTH)).data?.length === 3, "nobody deletes plan lines directly");

  const { error: past } = await A.rpc("budget_set_total", { p_account: aCash.id, p_month: monthPlus(-1), p_total: 5 });
  const { error: ahead } = await A.rpc("budget_set_line", { p_account: aCash.id, p_month: monthPlus(1), p_kind: "category", p_id: c1.id, p_amount: 5 });
  const { data: noPast } = await A.from("budget_months").select("month").neq("month", MONTH);
  check(!!past && !!ahead && !noPast?.length, "a finished month and a future month can't be changed (and nothing was copied for them)");
  const { error: full } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "goal", p_id: gRow.id, p_amount: 5 }));
  check(!!full, "a full jar can't be planned");
  const { error: arch } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: gone.id, p_amount: 5 }));
  check(!!arch, "an archived category can't be planned");
  const { error: neg } = await A.rpc("budget_set_total", P(aCash.id, { p_total: -1 }));
  check(!!neg && (await totalOf(aCash.id)) === 100000, "a negative total is refused");

  // covers: this month only, within one card, never below zero on either side
  const { error: cv1 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: "category", p_from_id: c1.id, p_to_id: c2.id, p_amount: 3000 }));
  const [f1, t1] = [await lineOf(aCash.id, c1.id), await lineOf(aCash.id, c2.id)];
  check(!cv1 && Number(f1?.moved) === -3000 && Number(t1?.moved) === 3000 && Number(f1?.amount) === 20000, "“cover it from…” moves room between a card's piles without changing the plan" + (cv1 ? " — " + cv1.message : ""));
  const { error: cv2 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: "category", p_from_id: c1.id, p_to_id: c2.id, p_amount: 17001 }));
  check(!!cv2, "a pile can't give more room than it has");
  const { error: cv3 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: null, p_from_id: null, p_to_id: c2.id, p_amount: 75001 }));
  const { error: cv4 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: null, p_from_id: null, p_to_id: c2.id, p_amount: 75000 }));
  check(!!cv3 && !cv4 && Number((await lineOf(aCash.id, c2.id))?.moved) === 78000, "“not planned yet” covers up to what's left of the card's total" + (cv4 ? " — " + cv4.message : ""));
  const { error: cv5 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: "category", p_from_id: c2.id, p_to_id: c2.id, p_amount: 1 }));
  const { error: cv6 } = await A.rpc("budget_cover", P(aCash.id, { p_from_kind: "category", p_from_id: c1.id, p_to_id: jar.id, p_amount: 1 }));
  const { error: cv7 } = await A.rpc("budget_cover", P(bCash.id, { p_from_kind: "category", p_from_id: c1.id, p_to_id: c2.id, p_amount: 1 }));
  check(!!cv5 && !!cv6 && !!cv7, "a pile can't cover itself, only an everyday pile is covered, and a cover stays within its card");
  const { error: low } = await A.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c1.id, p_amount: 2000 }));
  const f2 = await lineOf(aCash.id, c1.id);
  check(!low && Number(f2?.amount) === 2000 && Number(f2?.moved) === -2000, "lowering a plan below what it gave away hands the rest back" + (low ? " — " + low.message : ""));
  const { error: rm } = await B.rpc("budget_set_line", P(aCash.id, { p_kind: "category", p_id: c2.id, p_amount: 0 }));
  check(!rm && !(await lineOf(aCash.id, c2.id)), "planning 0 takes the line out");

  // money put in a jar can only come from your own card
  const { error: jOwn } = await A.from("goal_contributions").insert({ goal_id: jar.id, couple_id: cid, user_id: aId, amount: 10, account_id: aCash.id });
  const { error: jTheirs } = await B.from("goal_contributions").insert({ goal_id: jar.id, couple_id: cid, user_id: bId, amount: 10, account_id: aCash.id });
  check(!jOwn && !!jTheirs, "jar money: “from which card” must be one of your own" + (jOwn ? " — " + jOwn.message : ""));

  // C (who left their first Duo above) starts another, and can't reach into A+B's plans from it
  const { data: cNew, error: cNewErr } = await C.rpc("create_couple"); check(!cNewErr, "C starts a new Duo" + (cNewErr ? " — " + cNewErr.message : ""));
  const { data: cCash } = await C.from("accounts").select("id").eq("owner_id", cId).eq("kind", "cash").single();
  const { error: xa } = await C.rpc("budget_set_total", P(aCash.id, { p_total: 5 }));
  const { error: xl } = await C.rpc("budget_set_line", P(cCash.id, { p_kind: "category", p_id: c1.id, p_amount: 5 }));
  const { error: xj } = await C.rpc("budget_set_line", P(cCash.id, { p_kind: "goal", p_id: jar.id, p_amount: 5 }));
  const { data: xr } = await C.from("budget_lines").select("id").eq("couple_id", cid);
  check(!!xa && !!xl && !!xj && !xr?.length, "C can't plan on A's card, or plan A+B's category or jar on their own, or read A+B's lines");

  // the first change in a month copies the card's plan it was inheriting (C's couple, last month written as if it had happened)
  const { data: cCats } = await C.from("categories").select("id").order("sort").limit(2);
  const { data: cGone } = await C.from("categories").insert({ couple_id: cNew.couple_id, name: "old", archived: true }).select().single();
  const { data: cFull } = await C.from("goals").insert({ couple_id: cNew.couple_id, name: "full", target_amount: 10 }).select().single();
  await C.from("goal_contributions").insert({ goal_id: cFull.id, couple_id: cNew.couple_id, user_id: cId, amount: 10 });
  const prev = monthPlus(-1);
  const { error: seedM } = await admin.from("budget_months").insert({ couple_id: cNew.couple_id, account_id: cCash.id, month: prev, total: 50000 });
  const row = (extra) => ({ couple_id: cNew.couple_id, account_id: cCash.id, month: prev, category_id: null, goal_id: null, moved: 0, ...extra });
  const { error: seedL } = await admin.from("budget_lines").insert([
    row({ kind: "category", category_id: cCats[0].id, name: "a", emoji: "a", amount: 7000, moved: 500 }),
    row({ kind: "category", category_id: cCats[1].id, name: "b", emoji: "b", amount: 3000 }),
    row({ kind: "category", category_id: cGone.id, name: "old", emoji: "o", amount: 100 }),
    row({ kind: "goal", goal_id: cFull.id, name: "full", emoji: "f", amount: 100 }),
  ]);
  check(!seedM && !seedL, "(last month's plan written for the test)" + (seedM || seedL ? " — " + (seedM || seedL).message : ""));
  const { error: first } = await C.rpc("budget_set_line", P(cCash.id, { p_kind: "category", p_id: cCats[1].id, p_amount: 4000 }));
  const { data: cm } = await C.from("budget_months").select("total").eq("account_id", cCash.id).eq("month", MONTH).single();
  const { data: cl } = await C.from("budget_lines").select("category_id,goal_id,amount,moved").eq("account_id", cCash.id).eq("month", MONTH);
  const byCat = Object.fromEntries((cl || []).map((l) => [l.category_id || l.goal_id, l]));
  check(!first && Number(cm?.total) === 50000 && cl?.length === 2
    && Number(byCat[cCats[0].id]?.amount) === 7000 && Number(byCat[cCats[0].id]?.moved) === 0 && Number(byCat[cCats[1].id]?.amount) === 4000,
    "a card's first change in a month copies its last plan (total, amounts; no covers, no archived category, no full jar), then applies itself" + (first ? " — " + first.message : ""));
  const { data: prevStill } = await C.from("budget_lines").select("amount").eq("account_id", cCash.id).eq("month", prev).eq("category_id", cCats[1].id).single();
  check(Number(prevStill?.amount) === 3000, "…and last month is left as it was");
}

console.log("join theirs instead (both pressed Start a Duo — decision 15)");
const D = await userClient(`d${stamp}@duo.test`), E = await userClient(`e${stamp}@duo.test`);
const dId = (await D.auth.getUser()).data.user.id, eId = (await E.auth.getUser()).data.user.id;
{
  const { data: dDuo } = await D.rpc("create_couple"), { data: eDuo } = await E.rpc("create_couple");
  const { data: dCats } = await D.from("categories").select("id").limit(1);
  await D.from("entries").insert({ couple_id: dDuo.couple_id, user_id: dId, kind: "expense", amount: 300, category_id: dCats[0].id, note: "while waiting" });
  const { error: plain } = await D.rpc("redeem_invite", { p_code: eDuo.code });
  check(!!plain, "redeem_invite still refuses someone already in a Duo");
  const { error: bad } = await D.rpc("join_instead", { p_code: "ZZZZZZZZZZ" });
  const { data: dStill } = await D.from("profiles").select("couple_id").eq("id", dId).single();
  check(!!bad && dStill?.couple_id === dDuo.couple_id, "a wrong code changes nothing — still in their own Duo" + (bad ? "" : " — ALLOWED"));
  const { error: own } = await D.rpc("join_instead", { p_code: dDuo.code });
  check(!!own && /own invite/.test(own.message), "their own code is refused");
  const { error: full } = await A.rpc("join_instead", { p_code: eDuo.code });
  check(!!full && /two people/.test(full.message), "someone in a full Duo can't leave it this way");
  const { error: anonJ } = await anon.rpc("join_instead", { p_code: eDuo.code });
  check(!!anonJ, "anon cannot call join_instead");
  const { data: joined, error: jErr } = await D.rpc("join_instead", { p_code: eDuo.code });
  const { data: dNow } = await D.from("profiles").select("couple_id").eq("id", dId).single();
  const { count: oldLeft } = await admin.from("couples").select("id", { count: "exact", head: true }).eq("id", dDuo.couple_id);
  const { count: oldRows } = await admin.from("entries").select("id", { count: "exact", head: true }).eq("couple_id", dDuo.couple_id);
  check(!jErr && joined === eDuo.couple_id && dNow?.couple_id === eDuo.couple_id, "the other code links them into that Duo" + (jErr ? " — " + jErr.message : ""));
  check(oldLeft === 0 && oldRows === 0, "their one-person Duo is gone, with what was logged in it (nothing orphaned)");
  const { data: dCash } = await D.from("accounts").select("id").eq("owner_id", dId).eq("kind", "cash").eq("archived", false);
  check(dCash?.length === 1, "Cash is waiting for them in the new Duo");
  const { data: eSees } = await E.rpc("couple_members");
  check(eSees?.length === 2, "the other person sees them arrive");
  const { error: again } = await E.rpc("join_instead", { p_code: dDuo.code });
  check(!!again, "a full Duo can't be left by joining a gone one");
}

console.log("join theirs instead — both paste each other's code at the same moment (the deadlock, fixed 7 Dec)");
const racers = [];
{
  // before the fix, 6 of 8 such rounds ended in "deadlock detected" for one of the two
  let dead = 0, linked = 0, bothOk = 0, gone = 0; const ROUNDS = 4;
  for (let r = 0; r < ROUNDS; r++) {
    const F = await userClient(`f${stamp}${r}@duo.test`), G = await userClient(`g${stamp}${r}@duo.test`);
    racers.push(F, G);
    const fId = (await F.auth.getUser()).data.user.id, gId = (await G.auth.getUser()).data.user.id;
    const { data: fDuo } = await F.rpc("create_couple"), { data: gDuo } = await G.rpc("create_couple");
    const [a, b] = await Promise.all([F.rpc("join_instead", { p_code: gDuo.code }), G.rpc("join_instead", { p_code: fDuo.code })]);
    if ([a.error, b.error].some((e) => /deadlock/i.test(e?.message || ""))) dead++;
    const { data: ps } = await admin.from("profiles").select("couple_id").in("id", [fId, gId]);
    const one = ps?.length === 2 && !!ps[0].couple_id && ps[0].couple_id === ps[1].couple_id;
    if (one) linked++;
    if (one && !a.error && !b.error && a.data === ps[0].couple_id && b.data === ps[0].couple_id) bothOk++;
    const { count: left } = await admin.from("couples").select("id", { count: "exact", head: true }).in("id", [fDuo.couple_id, gDuo.couple_id]);
    if (left === 1) gone++;
  }
  check(dead === 0, `no "deadlock detected" in ${ROUNDS} rounds (${dead})`);
  check(linked === ROUNDS && gone === ROUNDS, `every round ends with the two in one Duo and the other one-person Duo gone (${linked}/${ROUNDS}, ${gone}/${ROUNDS})`);
  check(bothOk === ROUNDS, `…and both phones are told they're linked (${bothOk}/${ROUNDS})`);
}

console.log(fails ? `\n${fails} FAILED` : "\nall good — a third account sees nothing 💛");
// cleanup
// the throwaway users, and the Duos they leave empty (only theirs: a Duo is removed only when nobody is left in it)
const made = []; for (const c of [A, B, C, D, E, ...racers]) made.push((await c.auth.getUser()).data.user.id);
const { data: theirDuos } = await admin.from("profiles").select("couple_id").in("id", made);
for (const id of made) await admin.auth.admin.deleteUser(id);
for (const cpl of new Set((theirDuos || []).map((p) => p.couple_id).filter(Boolean))) {
  const { count } = await admin.from("profiles").select("id", { count: "exact", head: true }).eq("couple_id", cpl);
  if (!count) await admin.from("couples").delete().eq("id", cpl);
}
process.exit(fails ? 1 : 0);
