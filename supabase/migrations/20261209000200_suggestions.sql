-- People you may know are friends of friends only. Before, a new user with no friends was shown the newest accounts in
-- the whole app, strangers of any age, labelled "new here" (13+ users). Someone with no friends now gets nobody, and
-- the app offers search by username and Invite instead.
-- Same name, arguments and return table as before, so `create or replace` keeps its rights; they are set again anyway.
create or replace function public.suggest_friends(max int default 20)
returns table (id uuid, username text, color text, mutuals int)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  known as ( -- me, my friends, and anyone with a request either way
    select me.id from me
    union all
    select case when f.user_a = me.id then f.user_b else f.user_a end
    from public.friendships f, me where me.id in (f.user_a, f.user_b)
  ),
  fof as (
    select x.id, count(*)::int as mutuals
    from me, private.friend_ids(me.id) as fr(id), private.friend_ids(fr.id) as x(id)
    group by x.id
  )
  select p.id, p.username::text, p.color, fof.mutuals
  from fof
  join public.profiles p on p.id = fof.id
  cross join me
  where fof.mutuals > 0 and p.id not in (select k.id from known k) and not private.blocked_pair(me.id, p.id)
  order by fof.mutuals desc, p.created_at desc
  limit least(greatest(suggest_friends.max, 1), 50)
$$;
revoke execute on function public.suggest_friends(int) from public, anon, service_role;
grant execute on function public.suggest_friends(int) to authenticated;

-- The live username check says no to a name with a listed word in it, as create_profile does
-- (20261201000002_limits_and_names.sql), so the page never says "free" for a name that sign-up then refuses.
create or replace function public.username_available(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(lower(name) ~ '^[a-z0-9._]{3,20}$', false)
     and not private.has_blocked_word(name)
     and not exists (select 1 from public.profiles where username = lower(name))
$$;
revoke execute on function public.username_available(text) from public, anon, service_role;
grant execute on function public.username_available(text) to authenticated;
