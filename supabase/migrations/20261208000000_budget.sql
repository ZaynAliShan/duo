-- ============================================================================
-- Budget (../plan-budgeting.md §0, v3): one plan per card (cash included) per month
--  budget_months   one row per card per month that has its own plan: the money to plan (total)
--  budget_lines    what each pile is for, on that card: a category (everyday) or a jar (savings).
--                  amount = the plan, and what carries forward; moved = this month's "cover it from…" only
--  goal_contributions.account_id   "from which card" money was put in a jar — a card's savings jars fill
--                  only with that card's money
--  accounts.design / accounts.network   how a card looks on Budget (chosen by its owner; no bank in code)
-- A month with no row of its own reads the card's newest earlier plan (lib/budget.js planFor). The first
-- change in a month copies that plan in, then applies the change. Nobody writes the two plan tables
-- directly: three SECURITY DEFINER functions do, and each refuses any month but the current one in the
-- couple's timezone — that is what keeps finished months read-only. Either partner may change any card's
-- plan. Office never counts: it's another table.
-- ============================================================================

alter table public.accounts
  add column design text check (design is null or design in ('teal','blue','silver','plain')),
  add column network text check (network is null or network in ('visa','mastercard'));

alter table public.goal_contributions add column account_id uuid references public.accounts(id) on delete set null;
create index goal_contribs_account_idx on public.goal_contributions(account_id) where account_id is not null;
-- money put in a jar can only come from one of your own cards (null = not said, as before)
drop policy gc_insert on public.goal_contributions;
create policy gc_insert on public.goal_contributions for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.goal_in_couple(goal_id) and public.own_account(account_id));
drop policy gc_update on public.goal_contributions;
create policy gc_update on public.goal_contributions for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.goal_in_couple(goal_id) and public.own_account(account_id));

create table public.budget_months (
  couple_id   uuid not null references public.couples(id) on delete cascade,
  account_id  uuid not null references public.accounts(id) on delete cascade,
  month       date not null check (extract(day from month) = 1),
  total       numeric(14,0) check (total is null or total >= 0),          -- null = not set yet
  updated_by  uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (account_id, month)
);
create index budget_months_couple_idx on public.budget_months(couple_id, month);

create table public.budget_lines (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  account_id  uuid not null,
  month       date not null,
  kind        text not null check (kind in ('category','goal')),
  category_id uuid references public.categories(id) on delete set null,
  goal_id     uuid references public.goals(id) on delete set null,
  name        text not null,          -- copies, so a finished month still reads right after a jar is deleted
  emoji       text not null,
  amount      numeric(14,0) not null check (amount > 0),
  moved       numeric(14,0) not null default 0,
  updated_at  timestamptz not null default now(),
  foreign key (account_id, month) references public.budget_months(account_id, month) on delete cascade,
  constraint budget_lines_kind check ((kind = 'category' and goal_id is null) or (kind = 'goal' and category_id is null)),
  constraint budget_lines_room check (amount + moved >= 0),
  unique (account_id, month, category_id),
  unique (account_id, month, goal_id)
);
create index budget_lines_couple_idx on public.budget_lines(couple_id, month);

alter table public.budget_months enable row level security;
alter table public.budget_months replica identity full;
alter table public.budget_lines enable row level security;
alter table public.budget_lines replica identity full;

-- both of you read; nobody writes directly (no insert/update/delete policies, and no grants either)
create policy budget_months_select on public.budget_months for select to authenticated
  using (couple_id = public.current_couple_id());
create policy budget_lines_select on public.budget_lines for select to authenticated
  using (couple_id = public.current_couple_id());
revoke insert, update, delete, truncate on public.budget_months from anon, authenticated;
revoke insert, update, delete, truncate on public.budget_lines from anon, authenticated;

alter publication supabase_realtime add table public.budget_months;
alter publication supabase_realtime add table public.budget_lines;

-- ---------------------------------------------------------------------------
-- budget_open(card, month) — internal. Checks you're in a Duo, that the card (or cash) is a live one of
-- your couple, and that `month` is this month; locks the card so two first changes at once can't both
-- copy; and on the month's first change copies the card's plan it was inheriting: the total and each
-- line's amount (no covers). A full jar, an archived category and anything deleted are left behind — the
-- same rules planFor() reads with.
-- ---------------------------------------------------------------------------
create or replace function public.budget_open(p_account uuid, p_month date)
returns uuid language plpgsql security definer set search_path = public as $$
declare v_couple uuid := public.current_couple_id(); v_from date;
begin
  if v_couple is null then raise exception 'you are not in a Duo'; end if;
  perform 1 from public.accounts where id = p_account and couple_id = v_couple and not archived for update;
  if not found then raise exception 'that card isn''t one of yours'; end if;
  if p_month is distinct from date_trunc('month', public.couple_today())::date then
    raise exception 'only this month''s plan can be changed';
  end if;
  if not exists (select 1 from public.budget_months where account_id = p_account and month = p_month) then
    select max(month) into v_from from public.budget_months where account_id = p_account and month < p_month;
    insert into public.budget_months (couple_id, account_id, month, total, updated_by)
    values (v_couple, p_account, p_month,
            (select total from public.budget_months where account_id = p_account and month = v_from), auth.uid());
    if v_from is not null then
      insert into public.budget_lines (couple_id, account_id, month, kind, category_id, goal_id, name, emoji, amount)
      select v_couple, p_account, p_month, l.kind, l.category_id, l.goal_id,
             coalesce(c.name, g.name, l.name), coalesce(c.emoji, g.emoji, l.emoji), l.amount
      from public.budget_lines l
      left join public.categories c on c.id = l.category_id and c.couple_id = v_couple
      left join public.goals g on g.id = l.goal_id and g.couple_id = v_couple
      where l.account_id = p_account and l.month = v_from
        and ((l.kind = 'category' and c.id is not null and not c.archived)
          or (l.kind = 'goal' and g.id is not null and g.completed_at is null));
    end if;
  end if;
  return v_couple;
end $$;
revoke execute on function public.budget_open(uuid, date) from public, anon, authenticated;

create or replace function public.budget_touch(p_account uuid, p_month date)
returns void language sql security definer set search_path = public as $$
  update public.budget_months set updated_by = auth.uid(), updated_at = now() where account_id = p_account and month = p_month
$$;
revoke execute on function public.budget_touch(uuid, date) from public, anon, authenticated;

-- "Rs 12,345" for the messages below
create or replace function public.budget_rs(x numeric)
returns text language sql immutable as $$ select 'Rs ' || to_char(round(x), 'FM999,999,999,999,990') $$;
revoke execute on function public.budget_rs(numeric) from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- a card's money to plan this month, in whole rupees. It can't go below what the card's jars already hold,
-- and it can't be cleared while they hold anything. (That it isn't more than the card has in the bank is
-- checked in the app, which works balances out: lib/balance.js.)
-- ---------------------------------------------------------------------------
create or replace function public.budget_set_total(p_account uuid, p_month date, p_total numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_planned numeric;
begin
  perform public.budget_open(p_account, p_month);
  if p_total is not null and (p_total < 0 or p_total >= 1e13) then raise exception 'that amount doesn''t look right'; end if;
  select coalesce(sum(amount + moved), 0) into v_planned from public.budget_lines where account_id = p_account and month = p_month;
  if p_total is null and v_planned > 0 then raise exception 'this card''s jars hold % — take them out first', public.budget_rs(v_planned); end if;
  if round(p_total) < v_planned then raise exception 'this card''s jars already hold % — lower a jar first', public.budget_rs(v_planned); end if;
  update public.budget_months set total = round(p_total) where account_id = p_account and month = p_month;
  perform public.budget_touch(p_account, p_month);
end $$;
revoke execute on function public.budget_set_total(uuid, date, numeric) from public, anon;
grant execute on function public.budget_set_total(uuid, date, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- one pile's plan on a card. kind 'category' or 'goal'; amount 0 takes the line out (its covers go back
-- to "not planned yet"). Lowering a plan below what it has given away hands the rest back the same way.
-- The card's jars together can never hold more than its money to plan, so that has to be set first.
-- ---------------------------------------------------------------------------
create or replace function public.budget_set_line(p_account uuid, p_month date, p_kind text, p_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_couple uuid := public.budget_open(p_account, p_month); v_amt numeric := round(p_amount); v_name text; v_emoji text; v_line uuid;
        v_moved numeric := 0; v_total numeric; v_others numeric;
begin
  if p_kind not in ('category','goal') or p_id is null then raise exception 'nothing to plan'; end if;
  if p_amount is null or p_amount < 0 or p_amount >= 1e13 then raise exception 'that amount doesn''t look right'; end if;
  select id, moved into v_line, v_moved from public.budget_lines
   where account_id = p_account and month = p_month and kind = p_kind
     and (case when p_kind = 'category' then category_id else goal_id end) = p_id;
  if v_amt = 0 then
    delete from public.budget_lines where id = v_line;
    perform public.budget_touch(p_account, p_month);
    return;
  end if;
  select total into v_total from public.budget_months where account_id = p_account and month = p_month;
  if v_total is null then raise exception 'set this card''s money to plan first'; end if;
  select coalesce(sum(amount + moved), 0) into v_others from public.budget_lines
   where account_id = p_account and month = p_month and id is distinct from v_line;
  if v_others + v_amt + greatest(coalesce(v_moved, 0), -v_amt) > v_total then
    raise exception 'that''s more than this card has left to plan (%)', public.budget_rs(greatest(0, v_total - v_others - greatest(coalesce(v_moved, 0), 0)));
  end if;
  if p_kind = 'category' then
    select name, emoji into v_name, v_emoji from public.categories where id = p_id and couple_id = v_couple and not archived;
    if not found then raise exception 'that category isn''t one of yours'; end if;
  else
    select name, emoji into v_name, v_emoji from public.goals where id = p_id and couple_id = v_couple and completed_at is null;
    if not found then raise exception 'that jar isn''t one of yours, or it''s already full'; end if;
  end if;
  if v_line is null then
    insert into public.budget_lines (couple_id, account_id, month, kind, category_id, goal_id, name, emoji, amount)
    values (v_couple, p_account, p_month, p_kind,
            case when p_kind = 'category' then p_id end, case when p_kind = 'goal' then p_id end, v_name, v_emoji, v_amt);
  else
    update public.budget_lines
       set amount = v_amt, moved = greatest(moved, -v_amt), name = v_name, emoji = v_emoji, updated_at = now()
     where id = v_line;
  end if;
  perform public.budget_touch(p_account, p_month);
end $$;
revoke execute on function public.budget_set_line(uuid, date, text, uuid, numeric) from public, anon;
grant execute on function public.budget_set_line(uuid, date, text, uuid, numeric) to authenticated;

-- ---------------------------------------------------------------------------
-- "cover it from…": this month only, within one card. Moves `amount` from one pile (or from "not planned
-- yet", when p_from_kind is null) to an everyday pile. Neither side may go below zero.
-- ---------------------------------------------------------------------------
create or replace function public.budget_cover(p_account uuid, p_month date, p_from_kind text, p_from_id uuid, p_to_id uuid, p_amount numeric)
returns void language plpgsql security definer set search_path = public as $$
declare v_amt numeric := round(p_amount); v_to uuid; v_from uuid; v_total numeric; v_planned numeric; v_room numeric;
begin
  perform public.budget_open(p_account, p_month);
  if p_amount is null or v_amt <= 0 or p_amount >= 1e13 then raise exception 'that amount doesn''t look right'; end if;
  select id into v_to from public.budget_lines
   where account_id = p_account and month = p_month and kind = 'category' and category_id = p_to_id;
  if v_to is null then raise exception 'that pile has no plan this month'; end if;
  if p_from_kind is null then
    select total into v_total from public.budget_months where account_id = p_account and month = p_month;
    select coalesce(sum(amount + moved), 0) into v_planned from public.budget_lines where account_id = p_account and month = p_month;
    if v_total is null or v_total - v_planned < v_amt then raise exception 'there isn''t that much left to plan'; end if;
  else
    if p_from_kind not in ('category','goal') then raise exception 'nothing to cover from'; end if;
    select id, amount + moved into v_from, v_room from public.budget_lines
     where account_id = p_account and month = p_month and kind = p_from_kind
       and (case when p_from_kind = 'category' then category_id else goal_id end) = p_from_id;
    if v_from is null then raise exception 'that pile has no plan this month'; end if;
    if v_from = v_to then raise exception 'a pile can''t cover itself'; end if;
    if v_room < v_amt then raise exception 'that pile doesn''t have that much room'; end if;
    update public.budget_lines set moved = moved - v_amt, updated_at = now() where id = v_from;
  end if;
  update public.budget_lines set moved = moved + v_amt, updated_at = now() where id = v_to;
  perform public.budget_touch(p_account, p_month);
end $$;
revoke execute on function public.budget_cover(uuid, date, text, uuid, uuid, numeric) from public, anon;
grant execute on function public.budget_cover(uuid, date, text, uuid, uuid, numeric) to authenticated;
