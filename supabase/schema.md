# Duo — how the data works (plain English)

Every couple is one `couples` row. Every person is one `profiles` row (created automatically when they first sign in) that may point at a couple. **Every other table carries `couple_id`**, and Row Level Security only ever lets you see rows where `couple_id` matches *your* couple — a third account sees nothing, anywhere.

| Table | What it is | Who can change it |
|---|---|---|
| `profiles` | name, colour, photo, theme, `cycle_shared` | only you edit your row; `couple_id` can only change via the lifecycle functions (trigger-guarded), and a trigger caps a couple at 2 members |
| `couples` | together-since, anniversary, timezone (what "today" means) | either member |
| `invites` | 6-letter codes, 7-day expiry, single use | nobody directly — `create_couple()`, `create_invite()`, `redeem_invite(code)` |
| `categories` | Food, Groceries… + optional `monthly_cap` (soft caps); `archived` instead of delete | either |
| `accounts` | each person's own payment methods ("paid with"): `kind` is `cash` or `card`. A Cash is made for everyone when they start or join a Duo; every card or bank account is created by its owner — no bank names live in code | both partners read; **only the owner** adds, renames or archives. Never deleted (old entries keep the name); leaving a Duo archives yours there |
| `office_expenses` | office money, day by day: `item`, `amount` (keeps paisa), `account_id`, `spent_on` (a date), `source` (`manual`/`csv`), `import_id`. A separate table on purpose: it never counts in Spending, soft caps, the recap, the feed or the streak | both partners read; only someone with `profiles.office_on` adds, and only their own rows; own-only edit/delete; `own_account()` on the card |
| `statements` | what the bank said: `closing_balance` on `period_end`; `entered` = `typed` (step 4) or `read` (step 5). A balance follows the latest one | both read; only the account's owner adds/edits/removes, on their own account (`own_account_strict()`) |
| `income` | money in: `amount` (paisa), `source_label`, `account_id` (required), `received_on` | both read; owner only, into their own account |
| `account_moves` | money moved, never spending or income: `kind` `transfer` (yours → yours) · `cash_out` (yours → your cash) · `sent` (to someone else, `to_account` null); `refund`/`adjust` kept for statements | both read; owner only; both sides must be your own accounts |
| `office_imports` | one row per sheet brought in (`file_name`, `row_count`); deleting it takes its rows (`on delete cascade`) | both read; only the importer adds or removes |
| `entries` | the feed — expenses and moments in one table (`kind`); `account_id` = which of *your* methods paid (null = not tagged) | anyone reads; you edit/delete only your own, and can only tag an entry with a method you own (`own_account()`) |
| `hearts` | 💛 taps on entries | add/remove your own |
| `pings` | "thinking of you" | send as yourself |
| `checkins` | daily photo + mood + one line | your own (editable, **never deletable** — posting is what reveals your partner, so a post can't be taken back); reveal is scoped to the *current* couple |
| `questions` / `answers` | question of the day + both answers | partner's answer visible only after you've answered, in *this* couple; answers are editable, never deletable |
| `goals` / `goal_contributions` | jars + who put what in | jars: either; contributions: your own. `completed_at` is kept true by a DB trigger on every contribution/target change |
| `bucket_items` | dreams, not money | either |
| `notes` / `list_items` | corkboard stickies + shared checklists | note text/colour: author only (trigger); pins & position: either; list items: either |
| `facts` | forget-me-nots (`about_profile_id` null = Us) | either |
| `calendar_marks` | bills, trips, birthdays… (source of countdowns), with recurrence | either |
| `cycles` / `cycle_logs` | period starts/ends + daily logs | the logger only; partner can read only while the logger's `profiles.cycle_shared` is on |
| `cycle_care` | "care she can see": what the partner ticked on the Her cycle fridge note (`emoji`, `care` e.g. "made you chai", `day`); one per person, day and thing | both read; only the one who did it adds or takes it back (`from_user = auth.uid()`) |
| `recaps` | cached monthly envelope payload | either |
| `budget_months` / `budget_lines` | the Budget plans: **one per card (cash included) per month** — the money to plan (`total`) and per pile (a category or a jar) `amount` (carries forward) + `moved` (this month's covers only); names copied so finished months still read right | both read; **nobody writes directly** — only `budget_set_total`, `budget_set_line`, `budget_cover` (each takes the card), which refuse any month but the current one; either partner may change any card's plan |

## Storage (private buckets, signed URLs)
- `checkins/<couple>/<user>/<YYYY-MM-DD>.jpg` — the blur rule is enforced here too: the partner's object is readable only via `has_checked_in(day)`.
- `moments/<couple>/<user>/<uuid>.jpg` — couple-readable.
- `avatars/<user>/avatar.jpg` — readable by you and your partner.

## Lifecycle functions (SECURITY DEFINER — the only way `couple_id` changes)
`create_couple()` (seeds 7 categories + forget-me-not scaffolding + first invite) · `create_invite()` · `invite_preview(code)` (anon-safe: inviter name + validity) · `redeem_invite(code)` (rejects unknown/used/expired/full/self/already-in-a-couple) · `leave_couple()` (last one out deletes the couple; storage is swept by `/api/cleanup`) · `delete_account()`.

## Realtime
All couple tables are in the `supabase_realtime` publication with **REPLICA IDENTITY FULL** (DELETE events otherwise carry only the primary key, so neither the couple filter nor RLS could evaluate them and removals never reached the partner). RLS applies to live events too, so blur/reveal rules hold there as well.

## Hardening (2026-08-29 review)
- Reveal helpers (`has_checked_in` / `has_answered`) are couple-scoped, and check-ins/answers are unique per `(couple_id, user_id, day)` — a row from a *previous* couple can neither unlock nor block anything in a new one.
- Check-ins and answers cannot be deleted (insert → peek at the partner → delete is closed).
- `invite_preview` answers strangers with just ok/invalid — no enumeration oracle; the inviter's name only comes back for a live code.
- `list_items.added_by`, `bucket_items.added_by`, `calendar_marks.created_by` must be your own uid on insert.
- Internal helper functions aren't anon-callable; `shares_cycle` only answers within your own couple.
- Known, accepted: `recaps.payload` is client-computed and client-writable (couple-internal cache, no cross-couple surface).

## Money plan (from 2026-12-03, `plan-wife-requirements.md`)
- Step 1 — `20261203000000_accounts.sql`: `accounts`, `entries.account_id`, `own_account()`, and a trigger on `profiles.couple_id` (`profile_couple_changed`) that creates Cash on joining and archives your methods on leaving, so the lifecycle RPCs themselves are unchanged.
- Step 5 — `20261206000000_statements.sql`: statements read from a file. `accounts.statement_format`/`account_tail`; `entries.source` (`manual`/`statement`) + `statement_id`; `office_expenses.statement_id`; `merchant_rules` (remembered answers per shop, own-only); `apply_statement(p)` and `remove_statement(id)` (SECURITY INVOKER, one transaction each). Rows with a `statement_id` are inside the bank's number and never counted again in a balance.
- Step 4 — `20261205000000_money.sql`: `profiles.wallet_name` (the accounts page's name, set by its owner); `accounts` gains `tracked` ("keep a balance"), `label` (the line under the name), `emoji`, `color`, `opening_balance` + `opening_on` (always together; cash is never tracked); new `statements`, `income`, `account_moves` (all three in the realtime publication with REPLICA IDENTITY FULL); helper `own_account_strict()`. Balances are worked out in the app (`lib/balance.js`): the bank's latest number plus everything on that account dated after its day.
- Step 3 — `20261204000000_office.sql`: `profiles.office_on` (the person's own switch), `office_expenses`, `office_imports`, helpers `office_on_for()` / `own_import()`, and three SECURITY INVOKER functions (RLS still applies): `import_office(file, rows)` brings a whole sheet in one transaction; `move_entry_to_office(entry, row)` and `move_office_to_entry(office, row)` turn one kind of row into the other in one transaction. Both tables are in the realtime publication with REPLICA IDENTITY FULL.
- "Same one?" — `20261207000000_statement_same_one.sql`: no table changes. `apply_statement(p)`: a `p.matched[]` item may carry `amount` (a near miss you confirmed), which the row takes; the old amount is recorded in `statements.undo` and `remove_statement(id)` restores it.
- Bank names — `20261210000000_bank_names.sql` (the Wallet's latest 3, 5 Dec): `bank_name` (≤ 60) on `entries`, `office_expenses`, `income`, `account_moves` — the statement line's name for a row you logged that a statement matched. Shown only while `statement_id` is set, so `remove_statement()` is unchanged. `set_bank_names(p_statement, p_names)` (SECURITY INVOKER) is called by the statement page right after `apply_statement()`; it touches only the caller's rows linked to that statement and returns how many it named.
- Budget — `20261208000000_budget.sql` (`../plan-budgeting.md` §0, v3): `budget_months` (key: card + month) and `budget_lines` (realtime, REPLICA IDENTITY FULL; select-only policies, write privileges revoked). Three SECURITY DEFINER writers call the internal `budget_open(card, month)`: the card must be a live one of your couple, the month the couple's current one; it locks the card row and, on the card's first change in a month, copies the plan it was inheriting (total, amounts; not covers, archived categories, full or deleted jars). Also `goal_contributions.account_id` ("from which card"; must be your own) and `accounts.design` / `accounts.network` (how a card looks on Budget, set by its owner). The maths is in `lib/budget.js`. Office is never in the budget. (Soft caps are not converted: they can't belong to one card.)
- Office money — `20261209000000_office_money.sql`: `accounts.holds_office` ("this account holds office money", set by the card's owner on the Wallet). The Wallet's total and Today's Wallet tile leave those accounts out; the Wallet shows them on a line of their own.
