-- ============================================================================
-- Duo 💛 — the bank's name on a matched row (the Wallet's "latest 3", 5 Dec)
--
-- Each Wallet card shows its 3 newest transactions. Something logged by hand shows at once; when a statement
-- later finds the same payment, the line shows the bank's name for it (Zain's rule: "the statement wins").
-- Rows a statement adds already carry the bank's name (entries.note, office_expenses.item, income.note,
-- account_moves.note); a row you logged and the statement matched did not keep it. Now it does:
--
--   bank_name             on entries, office_expenses, income, account_moves — the statement line's name.
--                         Shown only while the row is linked to a statement (statement_id not null), so
--                         remove_statement() needs no change: an unlinked row simply shows its own name again.
--   set_bank_names(st, p) after apply_statement(): p = [{ table, id, name }]. Touches only your own rows that
--                         are linked to that statement. security invoker, so row-level security applies as well.
-- Nothing here names a bank. No new table; no change to apply_statement() or remove_statement().
-- ============================================================================

alter table public.entries         add column bank_name text check (bank_name is null or char_length(bank_name) <= 60);
alter table public.office_expenses add column bank_name text check (bank_name is null or char_length(bank_name) <= 60);
alter table public.income          add column bank_name text check (bank_name is null or char_length(bank_name) <= 60);
alter table public.account_moves   add column bank_name text check (bank_name is null or char_length(bank_name) <= 60);

create or replace function public.set_bank_names(p_statement uuid, p_names jsonb)
returns int language plpgsql security invoker set search_path = public as $$
declare
  m jsonb; v text; v_n int; v_total int := 0;
begin
  if public.current_couple_id() is null then raise exception 'you are not in a Duo'; end if;
  for m in select * from jsonb_array_elements(coalesce(p_names, '[]'::jsonb)) loop
    v := nullif(left(btrim(regexp_replace(coalesce(m->>'name', ''), '\s+', ' ', 'g')), 60), '');
    if v is null then continue; end if;
    if m->>'table' = 'entries' then
      update public.entries set bank_name = v where id = (m->>'id')::uuid and statement_id = p_statement and user_id = auth.uid();
    elsif m->>'table' = 'office_expenses' then
      update public.office_expenses set bank_name = v where id = (m->>'id')::uuid and statement_id = p_statement and user_id = auth.uid();
    elsif m->>'table' = 'income' then
      update public.income set bank_name = v where id = (m->>'id')::uuid and statement_id = p_statement and user_id = auth.uid();
    elsif m->>'table' = 'account_moves' then
      update public.account_moves set bank_name = v where id = (m->>'id')::uuid and statement_id = p_statement and user_id = auth.uid();
    else
      raise exception 'unknown table %', m->>'table';
    end if;
    get diagnostics v_n = row_count;
    v_total := v_total + v_n;
  end loop;
  return v_total;
end $$;

revoke all on function public.set_bank_names(uuid, jsonb) from public, anon;
grant execute on function public.set_bank_names(uuid, jsonb) to authenticated;
