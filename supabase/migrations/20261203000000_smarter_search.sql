-- Smarter people search. Before: usernames starting with the words, A to Z. Now a name matches anywhere in it, or
-- close enough to forgive a typo, and the people you are likelier to know come first: a close match, then friends,
-- requests and mutual friends, then how well the rest of the name fits.
create extension if not exists pg_trgm with schema extensions;

-- The return table grows a column, so the function is made again, and its rights with it.
drop function public.search_users(text);
-- ponytail: scores every profile per call; fine at test-week size, add a gin_trgm_ops index on username when users grow.
create function public.search_users(q text)
returns table (id uuid, username text, color text, relation text, mutuals int)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  -- Only the letters a username can hold: "@Konrad F" looks for "konradf".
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
    join public.profiles p on p.id <> me.id
    left join public.friendships f on f.user_a = least(me.id, p.id) and f.user_b = greatest(me.id, p.id)
    left join fof on fof.id = p.id
    where length(t.q) > 0
      -- A typo is forgiven from four letters on ("konard" finds "konradfischer"); under that only the letters themselves match. Dots and underscores are
      -- left out of the typo match, or "konrad.f" would count as "konrad" and "f".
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
revoke execute on function public.search_users(text) from public, anon, authenticated, service_role;
grant execute on function public.search_users(text) to authenticated;
