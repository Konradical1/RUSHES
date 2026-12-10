-- Late entries (Konrad 2026-12-10, for the App Store launch): while settings.contest_late is true, everyone may enter
-- and vote after 21:00 New York, as a dev account already does. The board still goes final at 21:00 and a late
-- entry's points are added by recount, as a dev account's are. Turn it off with:
--   update public.settings set value = 'false' where key = 'contest_late';
-- The app asks contest_late() on each load, so the switch needs no new build.
-- Also: house players (the contest's bots) no longer come up in search_users.

insert into public.settings (key, value) values ('contest_late', 'true')
on conflict (key) do update set value = excluded.value;

create function private.late() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'contest_late'), false)
$$;
revoke execute on function private.late() from public, anon, authenticated, service_role;

create function public.contest_late() returns boolean
language sql stable security definer set search_path = '' as $$ select private.late() $$;
revoke execute on function public.contest_late() from public, anon, service_role;
grant execute on function public.contest_late() to authenticated;

create or replace function private.contest_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.late() or private.contest_now() < private.contest_closes(private.contest_day())
$$;

create or replace function private.shut(me uuid, d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.contest_now() >= private.contest_closes(shut.d)
    and not private.late()
    and not coalesce((select p.dev from public.profile_private p where p.id = shut.me), false)
$$;

-- 20261203000000_smarter_search.sql's search_users, plus `not p.house`.
create or replace function public.search_users(q text)
returns table (id uuid, username text, color text, relation text, mutuals int)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  t as (select regexp_replace(lower(coalesce(q, '')), '[^a-z0-9._]', '', 'g') as q),
  fof as (
    select x.id, count(*)::int as mutuals
    from me, private.friend_ids(me.id) as fr(id), private.friend_ids(fr.id) as x(id)
    group by x.id
  ),
  hit as (
    select p.id, p.username::text as u, p.color,
      case when f.status = 'accepted' then 'friend'
           when f.requested_by = me.id then 'requested'
           when f.requested_by is not null then 'incoming'
           else 'none' end as relation,
      coalesce(fof.mutuals, 0) as mutuals,
      case when p.username::text = t.q then 100
           when starts_with(p.username::text, t.q) then 60
           when strpos(p.username::text, t.q) > 0 then 40
           else 40 * extensions.word_similarity(translate(t.q, '._', ''), translate(p.username::text, '._', '')) end as fit
    from me cross join t
    join public.profiles p on p.id <> me.id and not p.house
    left join public.friendships f on f.user_a = least(me.id, p.id) and f.user_b = greatest(me.id, p.id)
    left join fof on fof.id = p.id
    where length(t.q) > 0
      and (strpos(p.username::text, t.q) > 0 or (length(t.q) >= 4 and extensions.word_similarity(translate(t.q, '._', ''), translate(p.username::text, '._', '')) >= 0.4))
      and not private.blocked_pair(me.id, p.id)
  )
  select hit.id, hit.u, hit.color, hit.relation, hit.mutuals
  from hit
  order by hit.fit
    + case hit.relation when 'friend' then 25 when 'incoming' then 20 when 'requested' then 10 else 0 end
    + 8 * least(hit.mutuals, 5) desc,
    length(hit.u), hit.u
  limit 20
$$;
revoke execute on function public.search_users(text) from public, anon, service_role;
grant execute on function public.search_users(text) to authenticated;
