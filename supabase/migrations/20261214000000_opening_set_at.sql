-- ============================================================================
-- When a card's starting balance was given (the audit, 8 Dec 2026).
--  accounts.opening_set_at   the moment the starting balance (or its day) was last set, or the card was put in the
--                            wallet. A starting balance given for that same day is "as of that moment": what was
--                            logged on the card that day before it is inside the number, what is logged after it
--                            counts on top — the rule a typed bank number already follows (Zain's decision 28).
--                            Before this, Duo used the end of the day, so the Vault's Rs 4,000 Bills logged at
--                            6:16 pm on 7 Dec (card added at 5:09 am) never left its balance.
-- Set by the database, never by the app, so every way of saving a card gets it.
-- ============================================================================
alter table public.accounts add column opening_set_at timestamptz;

-- cards that already have a starting balance: the best moment known is when the card was made
update public.accounts set opening_set_at = created_at where opening_balance is not null;

create or replace function public.accounts_opening_set_at() returns trigger
language plpgsql set search_path = public as $$
begin
  if new.opening_balance is null then
    new.opening_set_at := null;
  elsif tg_op = 'INSERT'
     or new.opening_balance is distinct from old.opening_balance
     or new.opening_on is distinct from old.opening_on
     or (new.tracked and not old.tracked) then
    new.opening_set_at := now();
  else
    new.opening_set_at := old.opening_set_at;  -- the app can't move it
  end if;
  return new;
end $$;

create trigger accounts_opening_set_at before insert or update on public.accounts
  for each row execute function public.accounts_opening_set_at();
