-- /waiting: "join theirs instead" (Zain's decision 15, 6 Dec 2026).
-- When both people pressed "Start a Duo", each sits in a one-person Duo and redeem_invite refuses
-- ("you're already in a Duo"). join_instead(code) does leave + join in ONE transaction: it only runs for someone
-- who is alone in their Duo, checks the invite first, and if anything fails nothing changes — so nobody ends up
-- with no Duo at all. The one-person Duo is deleted by leave_couple() as usual (its rows cascade; storage is swept
-- by /api/cleanup). The app says first what that takes with it, if they logged anything while waiting.
--
-- Two people pasting each other's codes at the same second (amended 7 Dec, before any deploy — Reviewer 5): each
-- used to lock their partner's invite row, then leave_couple() deleted their own Duo, whose invite the other had
-- locked → "deadlock detected". Now each call first takes transaction advisory locks on BOTH Duos (its own and the
-- invite's), always in the same order (lower couple id first), so the second call simply waits for the first to
-- finish, then re-reads everything. If the first call was the code's owner joining THIS person's Duo, they are now
-- linked — the second call returns that Duo as a success, so both phones say "linked". Otherwise it gets a plain
-- answer (that code is gone / that Duo is full). The key
-- is the one redeem_invite() already locks on (hashtext(couple_id::text)); advisory locks are re-entrant, so its own
-- lock inside the same transaction doesn't wait on itself.
create or replace function public.join_instead(p_code text)
returns uuid language plpgsql security definer set search_path = public as $$
declare me uuid := auth.uid(); mine uuid; theirs uuid; them uuid; inv public.invites; members int;
begin
  if me is null then raise exception 'not signed in'; end if;
  select couple_id into mine from public.profiles where id = me;
  if mine is null then return public.redeem_invite(p_code); end if;

  -- which Duo the code is for (no row lock yet), then both Duos' locks in a fixed order, before anything is read for real
  select i.couple_id, i.created_by into theirs, them from public.invites i where i.code = upper(trim(p_code));
  if theirs is null then raise exception 'that code doesn''t look right'; end if;
  perform pg_advisory_xact_lock(hashtext(least(mine, theirs)::text));
  perform pg_advisory_xact_lock(hashtext(greatest(mine, theirs)::text));

  -- re-read: the other call may have finished while this one waited
  select couple_id into mine from public.profiles where id = me;
  if mine is null then return public.redeem_invite(p_code); end if;
  select count(*) into members from public.profiles where couple_id = mine;
  if members > 1 then
    -- they pasted this person's code at the same moment and got in first: the two are linked, which is what both wanted
    if them is not null and exists (select 1 from public.profiles where id = them and couple_id = mine) then return mine; end if;
    raise exception 'your Duo already has two people in it';
  end if;

  -- the same checks redeem_invite makes, before anything is left behind
  select * into inv from public.invites i where i.code = upper(trim(p_code)) for update;
  if inv.code is null then raise exception 'that code doesn''t look right'; end if;
  if inv.couple_id = mine or inv.created_by = me then raise exception 'that''s your own invite 😄'; end if;
  if inv.used_at is not null then raise exception 'that invite was already used'; end if;
  if inv.expires_at < now() then raise exception 'that invite has expired — ask for a fresh one'; end if;
  select count(*) into members from public.profiles where couple_id = inv.couple_id;
  if members >= 2 then raise exception 'this Duo already has two people in it'; end if;

  perform public.leave_couple();          -- alone: deletes the one-person Duo
  return public.redeem_invite(p_code);    -- raises → the whole call is undone, the old Duo included
end $$;

revoke execute on function public.join_instead(text) from public, anon;
grant execute on function public.join_instead(text) to authenticated;
