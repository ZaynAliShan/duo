# Duo 💛

A cozy little world for two — Next.js 15 + Supabase (Postgres, Auth, Storage, Realtime), PWA.

## Run it locally (one command)
Prereqs: Docker Desktop running, Node 20+.

```bash
docker compose up --build     # run from this duo/ directory
```
That's it. Compose starts a `supabase` supervisor container (the Supabase CLI, talking to your Docker daemon) which brings up Postgres, Auth, REST, Realtime, Storage, Studio and Mailpit, applies `supabase/migrations` + `supabase/seed.sql` + buckets — then builds and starts the `web` container once Supabase is healthy. `docker compose down` stops everything and keeps the data.

- App: http://localhost:3000
- Mailpit (unused by the app — sign-in is email + password, no emails are sent): http://127.0.0.1:54324
- Supabase Studio: http://127.0.0.1:54323
- Stop everything: `docker compose down` (data kept) · wipe + re-migrate: `npm run db:reset`

The `web` container runs `next dev` with your source bind-mounted, so every save hot-reloads at http://localhost:3000 — no rebuild. Only `package.json` changes need `docker compose up --build web` (then `docker compose run --rm web npm ci` refreshes the `node_modules` volume). Production build in Docker (what Vercel ships): `npm run up:prod`. Host-side dev without the web container: `docker compose up supabase` then `npm run dev` (uses `.env.local`).

> ⚠️ The `supabase` service mounts your Docker socket — it controls your Docker daemon. That's how the CLI manages its stack. **Local dev only; never deploy this compose file.** The npm scripts (`npm run db:reset`, `npm test`, …) additionally need `npm install` once.

## How the compose file is wired
`docker/supabase.Dockerfile` builds a tiny supervisor (Supabase CLI + docker-cli + socat). It mounts your Docker socket and the project at the same absolute path, runs `supabase start`, forwards ports 54321–54324 to the host so the CLI can reach its own stack, and on `docker compose down` runs `supabase stop` (data kept). The `web` service waits for its healthcheck.

## Tests
- `npm test` — pure functions in `lib/`, one file per library in `tests/` (balances, budget, spending, statements, office, latest lines, nav, cycle, calendar, feed, goals, scrapbook, forget-me-nots, Us, sky, pace, recap, format — `safeNext`/`coupleNoonISO` — and invite codes).
- The browser suites work on whatever the test couple holds now: they find their own made-up cards by name, read the tab bar from `lib/nav.js` (`scripts/lib/nav-expect.mjs`), touch only the test couple, and put back what they change.
- **Run the browser suites one at a time, never two together.** Two suites signing in the same person at once cancel each other's magic link, and two together push `next dev` past its memory limit, so it restarts mid-run. Run them one after another, e.g. `for s in scripts/ui-*.mjs; do node "$s" || echo "FAILED: $s"; done`. The test couple holds Zain's real local data, so take a `pg_dump` into `../backups/db/` first and check the office rows afterwards (51 · Rs 729,088.46 on 7 Dec).
- `node scripts/negative-test.mjs` — the RLS gate: a third account sees zero rows/objects, can't join, can't redeem; partner blur/own-only rules; "join theirs instead" (`join_instead`) for two one-person Duos. Uses its own throwaway accounts and removes them (and the Duos they leave empty).
- `node scripts/ui-statements.mjs` — money plan step 5: uploads a made-up Faysal-style PDF (built by `scripts/lib/fake-pdf.mjs`) through the real file picker; the review's boxes, "What was this?", "which card?" for a transfer to your own name (a second made-up card), what gets saved, the balance, the Feed card, the same file twice, removing it, a file Duo can't read, Hamna's view, a laptop. Removes everything it adds.
- `node scripts/ui-accounts.mjs` — money plan step 4: the wallet (stack, shuffle, the owner's name and tab), ＋ income with paisa, move money to Cash (and editing/removing it), "the bank says…" comparing with what Duo expected and logging the difference, the balance-check reminder (35 days) and taking a bank number back out, the Today tile, Hamna's read-only view, laptop typing, phone sizes. Uses two made-up cards on the seeded couple and removes them.
- `node scripts/ui-office.mjs` — money plan step 3: switching office on, the ＋ sheet's Office tab (paisa), bringing in a made-up sheet (a day for undated rows, one card for all; a CSV whose dates read both ways asks which way), type to find for the item, the graph ↔ day link, Misc. folding, editing, removing, moving to General and back, taking an import out, the CSV download, household totals untouched, Hamna's read-only view, the laptop quick-add, phone sizes. Removes everything it adds.
- `node scripts/ui-spending.mjs` — money plan step 2: the one-sentence Spending page (week / month / all time / custom, whose, spent or saved), categories and their entries, the bar charts, paid with, the four-tab bar with More and its one-time note, the "This week" card on Today, phone sizes, laptop columns and highlight. Every number on screen is checked against sums worked out separately from the database.
- `node scripts/ui-money.mjs` — the money plan walk-through on the one-sentence ＋ sheet: add a card from the sheet, log with it, feed tag, pre-selection, edit, day/note/Moment, settings, partner's view, typing the amount on a laptop, and "sentence + keys + button all visible" at six phone sizes.
- `node scripts/seed-demo.mjs` — a linked demo couple (`a@duo.test` Zain · `b@duo.test` Hamna) with a month of data. Only for an empty database: it stops if the couple already exists (the test couple holds Zain's real local data now). `node scripts/seed-fresh.mjs` — the test couple's current mock data (Hamna's Meezan card, money in, moves, a statement, budgets); runs once.
- More browser suites, each touching only the test couple and putting back what it changes: `ui-budget` (cards, jars, plans, the ceiling — keeps the couple's plans aside with a copy on disk), `ui-today`, `ui-feed`, `ui-goals`, `ui-scrapbook`, `ui-fmn`, `ui-cycle` (keeps Hamna's cycles aside), `ui-us`, `ui-cal`.
- Headless UI (Playwright, installed separately): `scripts/ui-check.mjs` (every page, both viewports, add-sheet), `scripts/ui-responsive.mjs` (every public + private page at 16 viewports 320px→4K; fails on horizontal overflow, screenshots to `shots/responsive/`; `ONLY=phone-320,4k` to narrow), `scripts/ui-flows.mjs` (two live browsers: blur/reveal, QOTD, hearts, ping, jars, notes, cycle, marks), `scripts/ui-onboarding.mjs` (email + password sign-up → profile → Start a Duo → waiting code + QR → a second person pastes the whole invite message → linked live; the tour stays seen after signing out and in; two people who both started a Duo join with "join theirs instead"). `npm run dev:local` (`scripts/up.mjs`) starts the stack from the host.

## Two-phone test
Sign in as A → onboarding → **Start a Duo** → copy the invite link. In a second browser/profile sign in as B → open the link → sign in → linked. A third account sees nothing (see `supabase/schema.md` and `scripts/negative-test.mjs`).

## Security notes (audit 2026-08-29 → `errors-v1.md`)
- Invite codes are 10 chars, live 48 h, and `invite_preview` returns no name to anonymous callers.
- Every child row (contribution, heart, list item, pinned goal, fact, category) must point at a parent inside the caller's couple — enforced in RLS (`20260829000002_audit_fixes.sql`).
- `?next=` after login only accepts same-origin paths. Security headers + a report-only CSP ship from `next.config.mjs`.
- Still open on purpose: no password reset / email verification (see errors-v1 A1/A2).

## Production
Supabase project + Vercel; env vars from `.env.local.example`. `vercel.json` schedules the keep-alive and cleanup crons (`CRON_SECRET` header).
