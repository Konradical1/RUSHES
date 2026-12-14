-- The share card prints "Find me @username", not the six-letter code, so redeem_invite takes either: a code first (so
-- nobody can take a name that reads like someone's code and collect their invites), then a username, with or without
-- the @. A house player's name is not an invite. Everything else is as 20261213000000_invites.sql.
create or replace function public.redeem_invite(code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  owner uuid;
  name text;
begin
  if not exists (select 1 from public.profiles p where p.id = me and not p.house) then raise exception 'no_profile'; end if;
  select pp.id into owner from public.profile_private pp
  where pp.invite_code = upper(regexp_replace(coalesce(redeem_invite.code, ''), '[^A-Za-z0-9]', '', 'g'));
  if owner is null then
    -- lower() on both sides: citext's own = is not on this function's empty search path.
    select p.id into owner from public.profiles p
    where lower(p.username::text) = lower(ltrim(btrim(coalesce(redeem_invite.code, '')), '@')) and not p.house;
  end if;
  if owner is null then raise exception 'bad_code'; end if;
  if owner = me then raise exception 'own_code'; end if;
  if exists (select 1 from public.profile_private pp where pp.id = owner and pp.invited_by = me) then raise exception 'own_code'; end if;
  if not exists (select 1 from public.profiles p where p.id = me and private.may_redeem(p.created_at)) then
    raise exception 'too_late';
  end if;
  -- The row lock makes a double tap's second call wait and then see invited_by set.
  update public.profile_private pp set invited_by = owner where pp.id = me and pp.invited_by is null;
  if not found then raise exception 'already_invited'; end if;
  update public.profiles p set invites = p.invites + 1 where p.id = owner returning p.username::text into name;
  if not private.blocked_pair(me, owner) then
    insert into public.friendships (user_a, user_b, requested_by, status)
    values (least(me, owner), greatest(me, owner), owner, 'accepted')
    on conflict (user_a, user_b) do update set status = 'accepted';
  end if;
  return name;
end $$;
