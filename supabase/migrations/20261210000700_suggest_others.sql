-- Suggested friends: friends of friends first (most mutuals), then other people on RUSHES at random to fill the list,
-- so someone new has people to add (Konrad 2026-12-10). House players (the contest's bots) are never suggested.
-- Same name, arguments and return table, so `create or replace` keeps its rights; they are set again anyway.
-- ponytail: random() scans every profile per call; fine at test-week size, sample with tablesample when users grow.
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
  select p.id, p.username::text, p.color, coalesce(fof.mutuals, 0)
  from public.profiles p
  cross join me
  left join fof on fof.id = p.id
  where not p.house and p.id not in (select k.id from known k) and not private.blocked_pair(me.id, p.id)
  order by coalesce(fof.mutuals, 0) desc, random()
  limit least(greatest(suggest_friends.max, 1), 50)
$$;
revoke execute on function public.suggest_friends(int) from public, anon, service_role;
grant execute on function public.suggest_friends(int) to authenticated;
