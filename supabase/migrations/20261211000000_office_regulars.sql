-- ============================================================================
-- Office: "↻ regular bills" (Zain, 6 Dec — option C: "Duo guesses, you can correct it")
--  Duo guesses which office items are regular monthly bills from their own history (lib/office.js
--  regularsFor: the same item in 2 of the 3 months before, month names and years ignored, never "Misc.").
--  office_regulars keeps the corrections, one row per item name:
--    regular = true    "↻ this comes every month"
--    regular = false   "not a regular bill"
--  No row = Duo's guess. Deleting a row goes back to the guess.
--  name_key is the item's name as lib/office.js itemKey() writes it: lowercased, spaces squeezed, month
--  names and years taken out ("Maintenance Charges December 2026" → "maintenance charges").
--  Both of you read; only someone who logs office (profiles.office_on) changes it.
-- ============================================================================

create table public.office_regulars (
  couple_id   uuid not null references public.couples(id) on delete cascade,
  name_key    text not null check (char_length(name_key) between 1 and 120),
  regular     boolean not null,
  set_by      uuid references auth.users(id) on delete set null,
  updated_at  timestamptz not null default now(),
  primary key (couple_id, name_key)
);
create trigger office_regulars_touch before update on public.office_regulars for each row execute function public.touch_updated_at();

alter table public.office_regulars enable row level security;
alter table public.office_regulars replica identity full;

create policy office_regulars_select on public.office_regulars for select to authenticated
  using (couple_id = public.current_couple_id());
create policy office_regulars_insert on public.office_regulars for insert to authenticated
  with check (couple_id = public.current_couple_id() and set_by = auth.uid() and public.office_on_for(auth.uid()));
create policy office_regulars_update on public.office_regulars for update to authenticated
  using (couple_id = public.current_couple_id() and public.office_on_for(auth.uid()))
  with check (couple_id = public.current_couple_id() and set_by = auth.uid() and public.office_on_for(auth.uid()));
create policy office_regulars_delete on public.office_regulars for delete to authenticated
  using (couple_id = public.current_couple_id() and public.office_on_for(auth.uid()));

alter publication supabase_realtime add table public.office_regulars;
