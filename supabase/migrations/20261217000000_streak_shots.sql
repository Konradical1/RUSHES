-- The streak counts a day with a shot, not only a day with a reel (Konrad, 2026-12-17: 12 of 246 people had a streak
-- while 80 had shot in the last two days). A shot is an entry that was not refused and has not been taken down, the
-- same ones days.shots counts. As it was (20261201000000_init.sql) otherwise: consecutive days ending today or
-- yesterday. Entry days are New York's and reel days the phone's own, so "today" is the earlier of the two: nobody
-- loses a streak while the contest day they can still shoot in is open.
create or replace function private.streak(uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  with days as (
    select day from public.reels where user_id = uid and kind = 'daily' and day <= private.today(uid)
    union
    select day from public.entries
    where user_id = uid and status <> 'refused' and hidden_at is null and day <= private.contest_day()
  ), d as (
    select day, row_number() over (order by day desc) as n from days
  )
  select count(*)::int from d
  where day + (n - 1)::int = (select max(day) from d)
    and (select max(day) from d) >= least(private.today(uid), private.contest_day()) - 1
$$;
