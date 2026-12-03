-- ============================================================================
-- Money plan, step 1: payment methods ("paid with")
--  accounts            each person's own payment methods — Cash is made for everyone,
--                      every card / bank account is created by its owner. No bank names
--                      live in code or migrations.
--  entries.account_id  which of YOUR methods paid for an expense (null = not tagged)
-- Later steps add statements, balances and readers on top of this table.
-- ============================================================================

create table public.accounts (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  owner_id    uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(btrim(name)) between 1 and 24),
  kind        text not null default 'card' check (kind in ('cash','card')),
  archived    boolean not null default false,
  sort        int not null default 0,
  created_at  timestamptz not null default now()
);
create index accounts_couple_idx on public.accounts(couple_id);
-- one live "SCB" per person; an archived one doesn't block reusing the name
create unique index accounts_owner_name_uniq
  on public.accounts (couple_id, owner_id, lower(btrim(name))) where not archived;

alter table public.accounts enable row level security;
alter table public.accounts replica identity full;

-- both partners read (the feed shows "· SCB" on each other's entries); only the owner writes.
-- No delete policy on purpose: a method is archived, never removed — old entries keep its name.
create policy accounts_select on public.accounts for select to authenticated
  using (couple_id = public.current_couple_id());
create policy accounts_insert on public.accounts for insert to authenticated
  with check (couple_id = public.current_couple_id() and owner_id = auth.uid());
create policy accounts_update on public.accounts for update to authenticated
  using (couple_id = public.current_couple_id() and owner_id = auth.uid())
  with check (couple_id = public.current_couple_id() and owner_id = auth.uid());

-- "is this one of MY payment methods, in my current couple?" (null = not tagged, always fine)
create or replace function public.own_account(a uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select a is null or exists (
    select 1 from public.accounts
    where id = a and owner_id = auth.uid() and couple_id = public.current_couple_id())
$$;
revoke execute on function public.own_account(uuid) from anon;

-- ---------------------------------------------------------------------------
-- entries.account_id — you can only tag an entry with a method you own
-- ---------------------------------------------------------------------------
alter table public.entries add column account_id uuid references public.accounts(id) on delete set null;
create index entries_account_idx on public.entries(account_id) where account_id is not null;

drop policy entries_insert on public.entries;
create policy entries_insert on public.entries for insert to authenticated
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.category_in_couple(category_id) and public.own_account(account_id));
drop policy entries_update on public.entries;
create policy entries_update on public.entries for update to authenticated
  using (couple_id = public.current_couple_id() and user_id = auth.uid())
  with check (couple_id = public.current_couple_id() and user_id = auth.uid()
    and public.category_in_couple(category_id) and public.own_account(account_id));

-- ---------------------------------------------------------------------------
-- Cash for everyone, kept in step with the couple lifecycle by a trigger on
-- profiles.couple_id — so create_couple / redeem_invite / leave_couple stay untouched.
-- ---------------------------------------------------------------------------
create or replace function public.ensure_cash_account(p_couple uuid, p_profile uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.accounts
             where couple_id = p_couple and owner_id = p_profile and kind = 'cash' and not archived) then
    return;
  end if;
  insert into public.accounts (couple_id, owner_id, name, kind)
  values (p_couple, p_profile, 'Cash', 'cash')
  on conflict do nothing;
end $$;
revoke execute on function public.ensure_cash_account(uuid, uuid) from public, anon, authenticated;

create or replace function public.profile_couple_changed()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- leaving: your methods go quiet in the Duo you left (its entries keep their names)
  if old.couple_id is not null and old.couple_id is distinct from new.couple_id then
    update public.accounts set archived = true
    where couple_id = old.couple_id and owner_id = new.id and not archived;
  end if;
  -- joining or starting: Cash is waiting for you
  if new.couple_id is not null and new.couple_id is distinct from old.couple_id then
    perform public.ensure_cash_account(new.couple_id, new.id);
  end if;
  return null;
end $$;
revoke execute on function public.profile_couple_changed() from public, anon, authenticated;

create trigger profiles_accounts_lifecycle
  after update of couple_id on public.profiles
  for each row execute function public.profile_couple_changed();

-- everyone already in a Duo gets their Cash now
insert into public.accounts (couple_id, owner_id, name, kind)
select couple_id, id, 'Cash', 'cash' from public.profiles where couple_id is not null
on conflict do nothing;

alter publication supabase_realtime add table public.accounts;
