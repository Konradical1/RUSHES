-- my_day() also says how many photos are in each of my shots today (judged and showing), so Home can show
-- "TOP 12%" once I'm out of the top nine. Same as 20261210000200_contest.sql otherwise; a new column changes the
-- return type, so drop and create. Older builds ignore the extra column.
drop function public.my_day();
create function public.my_day()
returns table (day date, slot smallint, entry_id uuid, status text, refused text, fits smallint, creative smallint,
               funny smallint, craft smallint, ai int, votes int, bonus int, score int, line text, swaps_left int,
               rank int, hidden boolean, entrants int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date;
begin
  perform private.settle();
  d := private.contest_day();
  return query
  select e.day, e.slot, e.id, e.status, e.refused, e.fits, e.creative, e.funny, e.craft, e.ai::int, e.votes::int,
    e.bonus::int, e.score::int, e.line, 3 - e.swaps,
    case when e.status = 'scored' and e.hidden_at is null then
      (select count(*)::int + 1 from public.entries o
       where o.day = e.day and o.slot = e.slot and o.status = 'scored' and o.hidden_at is null and o.score > e.score)
    end,
    e.hidden_at is not null,
    (select count(*)::int from public.entries o
     where o.day = e.day and o.slot = e.slot and o.status = 'scored' and o.hidden_at is null)
  from public.entries e
  where e.user_id = me and e.day = d
  order by e.slot;
end $$;
revoke execute on function public.my_day() from public, anon, authenticated, service_role;
grant execute on function public.my_day() to authenticated;
