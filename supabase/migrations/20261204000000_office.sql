-- ============================================================================
-- Money plan, step 3: the Office ledger
--  profiles.office_on   "I log office expenses" — a per-person switch, set by the person themselves
--  office_imports       one row per sheet brought in, so a whole import can be taken back out
--  office_expenses      day-by-day office items. NOT household spending: a separate table, so they never
--                       count in Spending, soft caps, the recap, the feed or the logging streak.
--  import_office()      brings in a whole sheet in one transaction (all or nothing)
--  move_entry_to_office() / move_office_to_entry()   "Move to Office" / "Move to General", one transaction each
-- Everything is SECURITY INVOKER: row-level security still decides what each person may write.
-- ============================================================================

alter table public.profiles add column office_on boolean not null default false;

create table public.office_imports (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  file_name   text not null check (char_length(btrim(file_name)) between 1 and 120),
  row_count   int not null default 0 check (row_count >= 0),
  created_at  timestamptz not null default now()
);
create index office_imports_couple_idx on public.office_imports(couple_id);

create table public.office_expenses (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  user_id     uuid not null references auth.users(id) on delete cascade,
  item        text not null check (char_length(btrim(item)) between 1 and 120),
  amount      numeric(12,2) not null check (amount > 0),        -- office keeps paisa (3,411.19)
  account_id  uuid references public.accounts(id) on delete set null,
  note        text not null default '' check (char_length(note) <= 120),
  spent_on    date not null,
  source      text not null default 'manual' check (source in ('manual','csv','statement')),
  import_id   uuid references public.office_imports(id) on delete cascade, -- removing an import takes its rows
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);
create index office_expenses_couple_day_idx on public.office_expenses(couple_id, spent_on desc);
create index office_expenses_import_idx on public.office_expenses(import_id) where import_id is not null;
create trigger office_expenses_touch before update on public.office_expenses for each row execute function public.touch_updated_at();

-- "has this person switched office on?" (security definer: profiles RLS must not hide your own flag from the check)
create or replace function public.office_on_for(p uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select office_on from public.profiles where id = p), false)
$$;
revoke execute on function public.office_on_for(uuid) from anon;

-- an import you started, in your current Duo (null = typed by hand, always fine)
create or replace function public.own_import(i uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select i is null or exists (
    select 1 from public.office_imports where id = i and user_id = auth.uid() and couple_id = public.current_couple_id())
$$;
revoke execute on function public.own_import(uuid) from anon;

alter table public.office_imports enable row level security;
alter table public.office_imports replica identity full;
alter table public.office_expenses enable row level security;
alter table public.office_expenses replica identity full;

-- both partners read; only the person who logs office writes, and only their own rows
create policy office_imports_select on public.office_imports for select to authenticated
  using (couple_id = public.current_couple_id());
create policy office_imports_insert on public.office_imports for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.office_on_for(auth.uid()));
create policy office_imports_delete on public.office_imports for delete to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());

create policy office_expenses_select on public.office_expenses for select to authenticated
  using (couple_id = public.current_couple_id());
create policy office_expenses_insert on public.office_expenses for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid() and public.office_on_for(auth.uid())
    and public.own_account(account_id) and public.own_import(import_id));
create policy office_expenses_update on public.office_expenses for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.own_account(account_id) and public.own_import(import_id));
create policy office_expenses_delete on public.office_expenses for delete to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid());

-- ---------------------------------------------------------------------------
-- a whole sheet in one go: the import row and every item, or nothing at all
-- p_rows: [{ item, amount, spent_on, account_id?, note? }]
-- ---------------------------------------------------------------------------
create or replace function public.import_office(p_file text, p_rows jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid; v_couple uuid := public.current_couple_id(); v_n int := coalesce(jsonb_array_length(p_rows), 0);
begin
  if v_couple is null then raise exception 'you are not in a Duo'; end if;
  if v_n = 0 then raise exception 'nothing to bring in'; end if;
  if v_n > 5000 then raise exception 'that sheet is too long to bring in at once'; end if;
  insert into public.office_imports (couple_id, user_id, file_name, row_count)
  values (v_couple, auth.uid(), left(btrim(coalesce(nullif(p_file, ''), 'a sheet')), 120), v_n)
  returning id into v_id;
  insert into public.office_expenses (couple_id, user_id, item, amount, account_id, note, spent_on, source, import_id)
  select v_couple, auth.uid(), btrim(r->>'item'), round((r->>'amount')::numeric, 2),
         nullif(r->>'account_id', '')::uuid, coalesce(r->>'note', ''), (r->>'spent_on')::date, 'csv', v_id
  from jsonb_array_elements(p_rows) r;
  return v_id;
end $$;
revoke execute on function public.import_office(text, jsonb) from public, anon;
grant execute on function public.import_office(text, jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- "Move to Office" / "Move to General": one row becomes the other, in one transaction.
-- The new row's values come from the edit sheet; the old row must be your own.
-- ---------------------------------------------------------------------------
create or replace function public.move_entry_to_office(p_entry uuid, p_row jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid; v_gone int;
begin
  insert into public.office_expenses (couple_id, user_id, item, amount, account_id, note, spent_on, source)
  values (public.current_couple_id(), auth.uid(), btrim(p_row->>'item'), round((p_row->>'amount')::numeric, 2),
          nullif(p_row->>'account_id', '')::uuid, coalesce(p_row->>'note', ''), (p_row->>'spent_on')::date, 'manual')
  returning id into v_id;
  delete from public.entries where id = p_entry and user_id = auth.uid() and kind = 'expense';
  get diagnostics v_gone = row_count;
  if v_gone <> 1 then raise exception 'that expense is not yours to move'; end if;
  return v_id;
end $$;
revoke execute on function public.move_entry_to_office(uuid, jsonb) from public, anon;
grant execute on function public.move_entry_to_office(uuid, jsonb) to authenticated;

create or replace function public.move_office_to_entry(p_office uuid, p_row jsonb)
returns uuid language plpgsql security invoker set search_path = public as $$
declare v_id uuid; v_gone int;
begin
  insert into public.entries (couple_id, user_id, kind, amount, category_id, account_id, note, happened_at)
  values (public.current_couple_id(), auth.uid(), 'expense', greatest(1, round((p_row->>'amount')::numeric)),
          nullif(p_row->>'category_id', '')::uuid, nullif(p_row->>'account_id', '')::uuid,
          coalesce(p_row->>'note', ''), (p_row->>'happened_at')::timestamptz)
  returning id into v_id;
  delete from public.office_expenses where id = p_office and user_id = auth.uid();
  get diagnostics v_gone = row_count;
  if v_gone <> 1 then raise exception 'that office item is not yours to move'; end if;
  return v_id;
end $$;
revoke execute on function public.move_office_to_entry(uuid, jsonb) from public, anon;
grant execute on function public.move_office_to_entry(uuid, jsonb) to authenticated;

alter publication supabase_realtime add table public.office_imports;
alter publication supabase_realtime add table public.office_expenses;
