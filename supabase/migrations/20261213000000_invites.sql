-- Invites and badges (Konrad 2026-12-13). Everyone has an invite code; someone new types it in and the two become
-- friends, and the inviter's count goes up. Badges are worked out, never stored:
--   dev     profile_private.dev (Konrad's account only)
--   beta    joined before 2026-12-12 New York time (the test weeks, before the App Store)
--   invite  one person joined with your code
--   crew    three did (it replaces 'invite')
-- Additive only: nothing an older app calls changes shape. The board keeps its columns; the app asks badges_of() for
-- the people on it.

alter table public.profiles add column invites int not null default 0;
alter table public.profile_private
  add column invite_code text unique,
  add column invited_by uuid references public.profiles on delete set null;

-- The end of the test weeks: midnight New York on 2026-12-12. Whoever joined before it wears 'beta'.
create function private.beta_until() returns timestamptz language sql immutable as $$ select timestamptz '2026-12-12 00:00-05' $$;

create function private.badges(uid uuid) returns text[]
language sql stable security definer set search_path = '' as $$
  select array_remove(array[
    case when pp.dev then 'dev' end,
    case when not p.house and p.created_at < private.beta_until() then 'beta' end,
    case when p.invites >= 3 then 'crew' when p.invites >= 1 then 'invite' end
  ], null)
  from public.profiles p
  left join public.profile_private pp on pp.id = p.id
  where p.id = badges.uid
$$;

-- 20261210000200_contest.sql's view, plus badges (a column added at the end, so `create or replace` takes it).
create or replace view public.profile_cards with (security_invoker = true) as
select p.id, p.username, p.color, private.streak(p.id) as streak, coalesce(d.clip_count, 0) as clips_today,
  coalesce(d.shots, 0) as shots_today, p.points, p.house, private.badges(p.id) as badges
from public.profiles p
left join public.days d on d.user_id = p.id and d.day = private.today(p.id);

-- Badges for a list of people (the board's rows, search results). Blocked people are left out, as everywhere.
create function public.badges_of(ids uuid[]) returns table (id uuid, badges text[])
language sql stable security definer set search_path = '' as $$
  select p.id, private.badges(p.id)
  from public.profiles p
  where p.id = any(badges_of.ids[1:200]) and not private.blocked_pair((select auth.uid()), p.id)
$$;

-- Who may still enter a code: someone who joined after the test weeks and no more than 14 days ago. It is for people
-- who came because of the invite, not for people already here to trade codes.
create function private.may_redeem(joined timestamptz) returns boolean language sql stable as $$
  select joined >= private.beta_until() and joined > now() - interval '14 days'
$$;

-- My code (made the first time it is asked for), how many joined with it, who invited me, and whether I may still
-- enter someone's code.
create function public.my_invite() returns table (code text, invites int, invited_by text, can_redeem boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  mine text;
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789'; -- no 0 O 1 I L
begin
  if not exists (select 1 from public.profiles p where p.id = me and not p.house) then raise exception 'no_profile'; end if;
  select pp.invite_code into mine from public.profile_private pp where pp.id = me;
  while mine is null loop
    begin
      update public.profile_private pp
      set invite_code = (select string_agg(substr(letters, 1 + floor(random() * length(letters))::int, 1), '') from generate_series(1, 6))
      where pp.id = me
      returning pp.invite_code into mine;
    exception when unique_violation then mine := null; -- taken: roll again
    end;
  end loop;
  return query
  select mine, p.invites, (select i.username::text from public.profiles i where i.id = pp.invited_by),
    pp.invited_by is null and private.may_redeem(p.created_at)
  from public.profiles p join public.profile_private pp on pp.id = p.id
  where p.id = me;
end $$;

-- Enter someone's code: once, soon after joining (may_redeem), never your own, never the code of someone you invited.
-- The two become friends (unless one blocked the other) and the inviter's count goes up. Returns the inviter's name.
-- ponytail: a join counts at once; count only invitees who entered a photo if throwaway accounts show up.
create function public.redeem_invite(code text) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  owner uuid;
  name text;
begin
  if not exists (select 1 from public.profiles p where p.id = me and not p.house) then raise exception 'no_profile'; end if;
  select pp.id into owner from public.profile_private pp
  where pp.invite_code = upper(regexp_replace(coalesce(redeem_invite.code, ''), '[^A-Za-z0-9]', '', 'g'));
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

-- Supabase grants execute on new functions to everyone by default, so start from nothing.
revoke execute on function private.badges(uuid), private.beta_until(), private.may_redeem(timestamptz), public.badges_of(uuid[]), public.my_invite(),
  public.redeem_invite(text) from public, anon, authenticated, service_role;
-- profile_cards runs as whoever reads it, so they must be able to call the helper it uses (as private.streak).
grant execute on function private.badges(uuid) to authenticated, service_role;
grant execute on function public.badges_of(uuid[]), public.my_invite(), public.redeem_invite(text) to authenticated;
