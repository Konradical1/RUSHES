-- The profile's trophy wall (layout B, 2026-12-10): someone's six best judged photos and how many shots they won.
-- A win is a closed day's photo that came first in its shot (ties share it). A closed day's photos are on show to
-- anyone not blocked either way, so entry_keys signs them too; today's stay locked until you enter, as before.

create function public.best_shots(who uuid)
returns table (entry_id uuid, day date, slot smallint, score int, wins int)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date := private.contest_day();
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if best_shots.who <> me and private.blocked_pair(me, best_shots.who) then return; end if;
  return query
  with mine as (
    select e.id, e.day, e.slot, e.score
    from public.entries e
    where e.user_id = best_shots.who and e.status = 'scored' and e.hidden_at is null
      and (e.day < d or best_shots.who = me or private.unlocked(me, d))
  ), won as (
    select count(*)::int as n from mine m
    where m.day < d and not exists (
      select 1 from public.entries o
      where o.day = m.day and o.slot = m.slot and o.status = 'scored' and o.hidden_at is null and o.score > m.score)
  )
  select m.id, m.day, m.slot, m.score::int, won.n
  from mine m, won
  order by m.score desc, m.day desc
  limit 6;
end $$;

revoke execute on function public.best_shots(uuid) from public, anon, service_role;
grant execute on function public.best_shots(uuid) to authenticated;

-- As in 20261210000200_contest.sql, with a closed day's photos open to anyone not blocked.
create or replace function public.entry_keys(ids uuid[]) returns table (id uuid, photo_key text)
language plpgsql stable security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := (select auth.uid());
begin
  if cardinality(entry_keys.ids) > 100 then raise exception 'too_many'; end if;
  return query
  select e.id, e.photo_key from public.entries e
  where e.id = any(entry_keys.ids)
    and (e.user_id = me
         or (e.status = 'scored' and e.hidden_at is null and not private.blocked_pair(me, e.user_id)
             and (e.day < private.contest_day() or private.unlocked(me, e.day))));
end $$;
