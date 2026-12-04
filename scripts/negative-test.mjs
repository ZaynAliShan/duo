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
const TABLES = ["couples", "profiles", "invites", "categories", "entries", "hearts", "pings", "checkins", "answers", "goals", "goal_contributions", "bucket_items", "notes", "list_items", "facts", "calendar_marks", "accounts", "cycles", "cycle_logs", "recaps"];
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

console.log(fails ? `\n${fails} FAILED` : "\nall good — a third account sees nothing 💛");
// cleanup
for (const c of [A, B, C]) { const id = (await c.auth.getUser()).data.user.id; await admin.auth.admin.deleteUser(id); }
process.exit(fails ? 1 : 0);
