-- Duo 💛 — "same one?" on a statement (after money step 5)
--
-- A statement line that nearly matches something you logged (amount within 10%, date within a week) is no longer
-- added as a new payment by default: the review asks "same one?". When you say yes, your row is linked to the
-- statement like any matched row and also takes the bank's amount. So:
--   apply_statement(p)   p.matched[] items may carry "amount"; the row's old amount is recorded in statements.undo
--   remove_statement(id) puts that old amount back
-- Nothing else changes; both functions are the step-5 ones with those two additions. No table changes.
-- (A partner's entry is never touched: saying "same one" there only leaves the line out — p.ignored, as before.)

create or replace function public.apply_statement(p jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare
  v_couple uuid := public.current_couple_id();
  v_acct uuid := (p->>'account_id')::uuid;
  v_st uuid; m jsonb; v_prev uuid; v_undo jsonb := '[]'::jsonb; v_n int; v_amt numeric; v_old numeric;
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
  -- a row with "amount" is a "same one": it also takes the bank's amount, and the old one is kept for remove_statement()
  -- (entries: "case", not coalesce(greatest(1, …)) — greatest() skips nulls and would turn every plain match into Rs 1)
  for m in select * from jsonb_array_elements(coalesce(p->'matched', '[]'::jsonb)) loop
    v_amt := nullif(m->>'amount', '')::numeric; v_old := null; v_prev := null;
    if v_amt is not null and v_amt <= 0 then raise exception 'an amount must be more than zero'; end if;
    if m->>'table' = 'entries' then
      select account_id, amount into v_prev, v_old from public.entries where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.entries set statement_id = v_st, account_id = v_acct, amount = case when v_amt is null then amount else greatest(1, round(v_amt)) end where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'office_expenses' then
      select account_id, amount into v_prev, v_old from public.office_expenses where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.office_expenses set statement_id = v_st, account_id = v_acct, amount = coalesce(round(v_amt, 2), amount) where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'income' then
      select amount into v_old from public.income where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.income set statement_id = v_st, amount = coalesce(round(v_amt, 2), amount) where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    elsif m->>'table' = 'account_moves' then
      select amount into v_old from public.account_moves where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
      update public.account_moves set statement_id = v_st, amount = coalesce(round(v_amt, 2), amount) where id = (m->>'id')::uuid and user_id = auth.uid() and statement_id is null;
    else
      raise exception 'unknown table %', m->>'table';
    end if;
    get diagnostics v_n = row_count;
    if v_n <> 1 then raise exception 'a matched row is not yours, or already belongs to a statement'; end if;
    v_undo := v_undo || (jsonb_build_object('table', m->>'table', 'id', m->>'id', 'account_id', v_prev)
                         || case when v_amt is not null then jsonb_build_object('amount', v_old) else '{}'::jsonb end);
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
  -- matched rows: unlinked and put back where they were (a "same one" also gets its own amount back)
  for u in select * from jsonb_array_elements(coalesce(v_st.undo, '[]'::jsonb)) loop
    if u->>'table' = 'entries' then
      update public.entries set statement_id = null, account_id = nullif(u->>'account_id','')::uuid, amount = coalesce(nullif(u->>'amount','')::numeric, amount) where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'office_expenses' then
      update public.office_expenses set statement_id = null, account_id = nullif(u->>'account_id','')::uuid, amount = coalesce(nullif(u->>'amount','')::numeric, amount) where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'income' then
      update public.income set statement_id = null, amount = coalesce(nullif(u->>'amount','')::numeric, amount) where id = (u->>'id')::uuid and statement_id = p_id;
    elsif u->>'table' = 'account_moves' then
      update public.account_moves set statement_id = null, amount = coalesce(nullif(u->>'amount','')::numeric, amount) where id = (u->>'id')::uuid and statement_id = p_id;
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
