-- ============================================================================
-- Her cycle: "care she can see" (Zain, 6 Dec — the window reskin, duo-cycle-window.html)
--  On the Her cycle page the partner has a little fridge note of care ideas for her phase
--  ("🫖 feed her warm"). Ticking one saves a row here; she sees "💛 Zain made you chai · today".
--  Unticking deletes it. One row per person, day and thing (ticking twice changes nothing).
--  Both of you read; only the one who did it adds or takes it back.
--  Nothing here is cycle data: it says what he did, not anything about her body, so it doesn't
--  follow profiles.cycle_shared (the page only shows him the note while she shares anyway).
-- ============================================================================

create table public.cycle_care (
  id          uuid primary key default gen_random_uuid(),
  couple_id   uuid not null references public.couples(id) on delete cascade,
  from_user   uuid not null default auth.uid() references auth.users(id) on delete cascade,
  day         date not null,
  emoji       text not null check (char_length(emoji) between 1 and 16),
  care        text not null check (char_length(care) between 1 and 60),
  created_at  timestamptz not null default now(),
  unique (from_user, day, care)
);
create index cycle_care_couple_idx on public.cycle_care(couple_id, day desc);

alter table public.cycle_care enable row level security;
alter table public.cycle_care replica identity full;

create policy cycle_care_select on public.cycle_care for select to authenticated
  using (couple_id = public.current_couple_id());
create policy cycle_care_insert on public.cycle_care for insert to authenticated
  with check (couple_id = public.current_couple_id() and from_user = auth.uid());
create policy cycle_care_delete on public.cycle_care for delete to authenticated
  using (couple_id = public.current_couple_id() and from_user = auth.uid());

alter publication supabase_realtime add table public.cycle_care;
