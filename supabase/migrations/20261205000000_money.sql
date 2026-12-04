-- ============================================================================
-- Money plan, step 4: balances, income and moving money ("Zain's money")
--  accounts.tracked …      "keep a balance for this one": a starting balance and the day it was true,
--                          plus how the card looks in the wallet (a line under the name, an emoji, a colour)
--  statements              what the bank said: a closing balance on a day. Typed by hand in this step;
--                          step 5 adds statements read from a file (entered = 'read')
--  income                  money in, into one of your own accounts
--  account_moves           money moved, never spending or income: between your own accounts,
--                          out as cash, or sent to someone else
-- A balance is worked out in the app (lib/balance.js): the bank's latest number, plus or minus
-- everything logged on that account after that day. Nothing here is hardcoded to a bank.
-- ============================================================================

alter table public.accounts
  add column tracked boolean not null default false,
  add column label text check (label is null or char_length(label) <= 40),
  add column emoji text check (emoji is null or char_length(emoji) <= 12),
  add column color text check (color is null or color ~ '^#[0-9A-Fa-f]{6}$'),
  add column opening_balance numeric(14,2),
  add column opening_on date,
  add constraint accounts_cash_untracked check (kind <> 'cash' or not tracked),
  -- a starting balance always comes with the day it was true
  add constraint accounts_opening_pair check ((opening_balance is null) = (opening_on is null));

-- the accounts page's name, set by its owner ("Wallet"); unset = "<name>'s money"
alter table public.profiles add column wallet_name text
  check (wallet_name is null or char_length(btrim(wallet_name)) between 1 and 30);

-- ---------------------------------------------------------------------------
-- what the bank said
-- ---------------------------------------------------------------------------
create table public.statements (
  id              uuid primary key default gen_random_uuid(),
  couple_id       uuid not null references public.couples(id) on delete cascade,
  account_id      uuid not null references public.accounts(id) on delete cascade,
  user_id         uuid not null references auth.users(id) on delete cascade,
  entered         text not null default 'typed' check (entered in ('typed','read')),
  period_start    date,
  period_end      date not null,
  opening_balance numeric(14,2),
  closing_balance numeric(14,2) not null,
  ignored         jsonb not null default '[]'::jsonb,
  undo            jsonb,
  created_at      timestamptz not null default now()
);
create index statements_account_idx on public.statements(account_id, period_end desc);
create index statements_couple_idx on public.statements(couple_id);

-- ---------------------------------------------------------------------------
-- money in
-- ---------------------------------------------------------------------------
create table public.income (
  id            uuid primary key default gen_random_uuid(),
  couple_id     uuid not null references public.couples(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  account_id    uuid not null references public.accounts(id) on delete cascade,
  amount        numeric(14,2) not null check (amount > 0),
  source_label  text not null default 'Income' check (char_length(btrim(source_label)) between 1 and 24),
  note          text not null default '' check (char_length(note) <= 120),
  received_on   date not null,
  statement_id  uuid references public.statements(id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now()
);
create index income_couple_day_idx on public.income(couple_id, received_on desc);
create trigger income_touch before update on public.income for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------------
-- money moved: not spending, not income
--  transfer  your account → your account      cash_out  your account → your cash
--  sent      your account → someone else (to_account is null)
--  refund / adjust are kept for statements (step 5)
-- ---------------------------------------------------------------------------
create table public.account_moves (
  id            uuid primary key default gen_random_uuid(),
  couple_id     uuid not null references public.couples(id) on delete cascade,
  user_id       uuid not null references auth.users(id) on delete cascade,
  kind          text not null check (kind in ('transfer','cash_out','sent','refund','adjust')),
  from_account  uuid references public.accounts(id) on delete cascade,
  to_account    uuid references public.accounts(id) on delete cascade,
  amount        numeric(14,2) not null check (amount > 0),
  moved_on      date not null,
  note          text not null default '' check (char_length(note) <= 120),
  statement_id  uuid references public.statements(id) on delete cascade,
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  constraint account_moves_some_side check (from_account is not null or to_account is not null),
  constraint account_moves_two_sides check (from_account is distinct from to_account),
  constraint account_moves_sent check (kind <> 'sent' or to_account is null)
);
create index account_moves_couple_day_idx on public.account_moves(couple_id, moved_on desc);
create trigger account_moves_touch before update on public.account_moves for each row execute function public.touch_updated_at();

-- "is this one of MY accounts?" without the null pass that own_account() gives "not tagged"
create or replace function public.own_account_strict(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select a is not null and public.own_account(a)
$$;
revoke execute on function public.own_account_strict(uuid) from anon;

alter table public.statements enable row level security;
alter table public.statements replica identity full;
alter table public.income enable row level security;
alter table public.income replica identity full;
alter table public.account_moves enable row level security;
alter table public.account_moves replica identity full;

-- both partners read; only the owner of the account writes, and only their own rows
create policy statements_select on public.statements for select to authenticated
  using (couple_id = public.current_couple_id());
create policy statements_insert on public.statements for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.own_account_strict(account_id));
create policy statements_update on public.statements for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.own_account_strict(account_id));
create policy statements_delete on public.statements for delete to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());

create policy income_select on public.income for select to authenticated
  using (couple_id = public.current_couple_id());
create policy income_insert on public.income for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.own_account_strict(account_id));
create policy income_update on public.income for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.own_account_strict(account_id));
create policy income_delete on public.income for delete to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());

create policy account_moves_select on public.account_moves for select to authenticated
  using (couple_id = public.current_couple_id());
create policy account_moves_insert on public.account_moves for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.own_account(from_account) and public.own_account(to_account));
create policy account_moves_update on public.account_moves for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.own_account(from_account) and public.own_account(to_account));
create policy account_moves_delete on public.account_moves for delete to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());

alter publication supabase_realtime add table public.statements;
alter publication supabase_realtime add table public.income;
alter publication supabase_realtime add table public.account_moves;
