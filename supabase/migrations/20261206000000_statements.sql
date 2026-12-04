-- ============================================================================
-- Money plan, step 5: statements read from a file
--  A PDF is read in the browser (lib/statements/*), never uploaded or stored. What is kept:
--  the statement's numbers (statements, entered = 'read'), the rows it added, the hand-logged rows it
--  matched (linked by statement_id, so a balance never counts them twice), and remembered answers per shop.
--  apply_statement()   everything from one review, in one transaction (all or nothing)
--  remove_statement()  takes it all back out: imported rows go, matched rows are unlinked and put back on
--                      the card they were on before, the statement goes
-- ============================================================================

-- which reader a card's statements use, and the last 4 digits learned from the first statement read
alter table public.accounts
  add column statement_format text check (statement_format is null or statement_format in ('alfalah','scb','faysal')),
  add column account_tail text check (account_tail is null or account_tail ~ '^[0-9]{4}$');

-- every kind of row can belong to a statement; an entry also says where it came from
alter table public.entries
  add column source text not null default 'manual' check (source in ('manual','statement')),
  add column statement_id uuid references public.statements(id) on delete set null;
create index entries_statement_idx on public.entries(statement_id) where statement_id is not null;
alter table public.office_expenses
  add column statement_id uuid references public.statements(id) on delete set null;
create index office_statement_idx on public.office_expenses(statement_id) where statement_id is not null;
-- step 4 made these cascade; a statement must never delete a row it only matched
alter table public.income drop constraint income_statement_id_fkey,
  add constraint income_statement_id_fkey foreign key (statement_id) references public.statements(id) on delete set null;
alter table public.account_moves drop constraint account_moves_statement_id_fkey,
  add constraint account_moves_statement_id_fkey foreign key (statement_id) references public.statements(id) on delete set null;

-- remembered answers: "Foodpanda was Food" — only for lines with a real name
create table public.merchant_rules (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  pattern     text not null check (char_length(pattern) between 2 and 80),   -- the shop or person, normalised
  answer      text not null check (answer in ('office','general','mine','sent','skip','income','from','refund')),
  category_id uuid references public.categories(id) on delete set null,
  to_account  uuid references public.accounts(id) on delete set null,
  updated_at  timestamptz not null default now()
);
create unique index merchant_rules_uniq on public.merchant_rules(user_id, pattern);
alter table public.merchant_rules enable row level security;
create policy merchant_rules_select on public.merchant_rules for select to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());
create policy merchant_rules_write on public.merchant_rules for all to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.category_in_couple(category_id) and public.own_account(to_account));

-- ---------------------------------------------------------------------------
-- apply_statement(p): one review, all or nothing. SECURITY INVOKER — every write still passes RLS.
-- p = { account_id, format, tail?, period_start, period_end, opening, closing,
--       matched: [{ table: entries|office_expenses|income|account_moves, id }],
--       entries: [{ amount, category_id?, note?, happened_at }],
--       office:  [{ item, amount, spent_on }],
--       income:  [{ amount, source_label, received_on, note? }],
--       moves:   [{ kind, to_account?, from_account?, amount, moved_on, note? }],
--       rules:   [{ pattern, answer, category_id?, to_account? }],
--       ignored: [fingerprint…] }
-- ---------------------------------------------------------------------------
create or replace function public.apply_statement(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_couple uuid := public.current_couple_id();
  v_acct uuid := (p->>'account_id')::uuid;
  v_st uuid; m jsonb; v_prev uuid; v_undo jsonb := '[]'::jsonb; v_n int;
begin
  if v_couple is null then raise exception 'you are not in a Duo'; end if;
  if not public.own_account_strict(v_acct) then raise exception 'that account is not yours'; end if;
  if exists (select 1 from public.statements where account_id = v_acct and entered = 'read'
             and period_end = (p->>'period_end')::date and period_start is not distinct from nullif(p->>'period_start','')::date) then
    raise exception 'this statement is already added';
  end if;

  insert into public.statements (couple_id, account_id, user_id, entered, period_start, period_end, opening_balance, closing_balance, ignored)
  values (v_couple, v_acct, auth.uid(), 'read', nullif(p->>'period_start','')::date, (p->>'period_end')::date,
          nullif(p->>'opening','')::numeric, (p->>'closing')::numeric, coalesce(p->'ignored', '[]'::jsonb))
  returning id into v_st;

  -- rows you already logged: link them, and move them onto this card (remembering where they were)
  for m in select * from jsonb_array_elements(coalesce(p->'matched', '[]'::jsonb)) loop
    if m->>'table' = 'entries' then
      select account_id into v_prev from public.entries where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.entries set statement_id = v_st, account_id = v_acct where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'office_expenses' then
      select account_id into v_prev from public.office_expenses where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.office_expenses set statement_id = v_st, account_id = v_acct where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'income' then
      v_prev := null;
      update public.income set statement_id = v_st where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'account_moves' then
      v_prev := null;
      update public.account_moves set statement_id = v_st where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    else
      raise exception 'unknown table %', m->>'table';
    end if;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'a matched row is not yours, or already belongs to a statement'; end if;
    v_undo := v_undo || jsonb_build_object('table', m->>'table', 'id', m->>'id', 'account_id', v_prev);
  end loop;
  update public.statements set undo = v_undo where id = v_st;

  -- what you didn't log: added on its real day, on this card
  insert into public.entries (couple_id, user_id, kind, amount, category_id, account_id, note, happened_at, source, statement_id)
  select v_couple, auth.uid(), 'expense', greatest(1, round((r->>'amount')::numeric)), nullif(r->>'category_id','')::uuid, v_acct,
         left(coalesce(r->>'note',''), 60), (r->>'happened_at')::timestamptz, 'statement', v_st
  from jsonb_array_elements(coalesce(p->'entries', '[]'::jsonb)) r;
  insert into public.office_expenses (couple_id, user_id, item, amount, account_id, spent_on, source, statement_id)
  select v_couple, auth.uid(), left(btrim(r->>'item'), 120), round((r->>'amount')::numeric, 2), v_acct, (r->>'spent_on')::date, 'statement', v_st
  from jsonb_array_elements(coalesce(p->'office', '[]'::jsonb)) r;
  insert into public.income (couple_id, user_id, account_id, amount, source_label, note, received_on, statement_id)
  select v_couple, auth.uid(), v_acct, round((r->>'amount')::numeric, 2), left(coalesce(nullif(btrim(r->>'source_label'),''), 'Income'), 24),
         left(coalesce(r->>'note',''), 120), (r->>'received_on')::date, v_st
  from jsonb_array_elements(coalesce(p->'income', '[]'::jsonb)) r;
  insert into public.account_moves (couple_id, user_id, kind, from_account, to_account, amount, moved_on, note, statement_id)
  select v_couple, auth.uid(), r->>'kind',
         coalesce(nullif(r->>'from_account','')::uuid, case when nullif(r->>'to_account','') is null or (r->>'to_account')::uuid <> v_acct then v_acct end),
         nullif(r->>'to_account','')::uuid, round((r->>'amount')::numeric, 2), (r->>'moved_on')::date, left(coalesce(r->>'note',''), 120), v_st
  from jsonb_array_elements(coalesce(p->'moves', '[]'::jsonb)) r;

  -- remembered answers for next time
  insert into public.merchant_rules (couple_id, user_id, pattern, answer, category_id, to_account)
  select v_couple, auth.uid(), r->>'pattern', r->>'answer', nullif(r->>'category_id','')::uuid, nullif(r->>'to_account','')::uuid
  from jsonb_array_elements(coalesce(p->'rules', '[]'::jsonb)) r
  on conflict (user_id, pattern) do update set answer = excluded.answer, category_id = excluded.category_id, to_account = excluded.to_account, updated_at = now();

  -- the card learns which statements it takes
  update public.accounts set statement_format = coalesce(statement_format, nullif(p->>'format','')),
                             account_tail = coalesce(account_tail, nullif(p->>'tail',''))
  where id = v_acct;
  return v_st;
end $$;
revoke execute on function public.apply_statement(jsonb) from public, anon;
grant execute on function public.apply_statement(jsonb) to authenticated;

create or replace function public.remove_statement(p_id uuid)
returns void language plpgsql security invoker set search_path = public as $$
declare v_st public.statements; u jsonb;
begin
  select * into v_st from public.statements where id = p_id and user_id = auth.uid();
  if not found then raise exception 'that statement is not yours'; end if;
  -- matched rows: unlinked and put back where they were
  for u in select * from jsonb_array_elements(coalesce(v_st.undo, '[]'::jsonb)) loop
    if u->>'table' = 'entries' then
      update public.entries set statement_id = null, account_id = nullif(u->>'account_id','')::uuid where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'office_expenses' then
      update public.office_expenses set statement_id = null, account_id = nullif(u->>'account_id','')::uuid where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'income' then
      update public.income set statement_id = null where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'account_moves' then
      update public.account_moves set statement_id = null where id = (u->>'id')::uuid and statement_id = p_id;
    end if;
  end loop;
  -- what it added: gone
  delete from public.entries where statement_id = p_id and user_id = auth.uid();
  delete from public.office_expenses where statement_id = p_id and user_id = auth.uid();
  delete from public.income where statement_id = p_id and user_id = auth.uid();
  delete from public.account_moves where statement_id = p_id and user_id = auth.uid();
  delete from public.statements where id = p_id and user_id = auth.uid();
end $$;
revoke execute on function public.remove_statement(uuid) from public, anon;
grant execute on function public.remove_statement(uuid) to authenticated;
