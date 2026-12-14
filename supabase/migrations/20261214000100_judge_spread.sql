-- The judge's scores, spread out (Konrad, 2026-12-13: "too generous", "they're all kind of scoring the same", a black
-- screen "still scored like a 200"). Measured on 58 real entries before this: junk 96 of 400, weak photos 158, good
-- ones 226, and every photo had 250 vote points before anyone voted. Three changes, and functions/contest asks the
-- judge a checklist instead of four numbers (verdict.ts; supabase/judge-bench measures it):
--   1. ai_points: how well the photo fits the shot multiplies the rest, so a lovely photo of the wrong thing scores low.
--   2. The votes' head start follows the judge: five phantom votes at the judge's own opinion instead of at 3 stars.
--      A photo the judge gave nothing starts with nothing; real votes still pull it to what people think.
--   3. House players' points are scaled by settings.house_ai_factor: their pictures are made to order and outscored
--      every person. Konrad: "slightly lower than the human competition", "they still should be able to compete".
-- Entries judged before this keep their points: their head start stays the 200 that gives the old 250.

-- 400 x fits/10 x (1/3 for answering the shot at all + 2/3 x quality), quality = (5 creative + 4 craft + 1.5 funny) / 100,
-- at most 1. In whole numbers, the same sum as aiScore in functions/contest/verdict.ts and mobile/src/lib/contest.ts.
create function private.ai_points(fits int, creative int, funny int, craft int) returns int
language sql immutable set search_path = '' as $$
  select (2 * ai_points.fits * (200 + 2 * least(200, 10 * ai_points.creative + 8 * ai_points.craft + 3 * ai_points.funny)) + 15) / 30
$$;
-- Supabase grants execute on new functions to everyone by default; only score_entry and open_day (definers) call this.
revoke execute on function private.ai_points(int, int, int, int) from public, anon, authenticated, service_role;

-- The phantom votes' worth, in the judge's points: 200 is five votes at 3 stars (the old 250), 400 five at 5.
-- Only the votes' points use it: the voting bonus (private.bonus) still compares a voter to the photo's average with
-- five phantom 3s, so what a voter earns does not depend on what the judge thought.
alter table public.entries add column head_start smallint not null default 200 check (head_start between 0 and 400);
alter table public.entries
  alter column votes set expression as (round(125.0 * (head_start / 20.0 + stars_sum - stars_n) / (5 + stars_n))::smallint),
  alter column score set expression as (case when status = 'scored' and hidden_at is null
    then ai + bonus + round(125.0 * (head_start / 20.0 + stars_sum - stars_n) / (5 + stars_n))::int else 0 end);

insert into public.settings (key, value) values ('house_ai_factor', '0.65') on conflict (key) do update set value = excluded.value;

-- As it was (20261210000600_free_refusals.sql), with the new points and the head start set from them.
create or replace function public.score_entry(entry uuid, fits int, creative int, funny int, craft int, line text, refused text,
                                              key text default null)
returns text
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  f int := least(greatest(coalesce(score_entry.fits, 0), 0), 10);
  c int := least(greatest(coalesce(score_entry.creative, 0), 0), 10);
  fu int := least(greatest(coalesce(score_entry.funny, 0), 0), 10);
  cr int := least(greatest(coalesce(score_entry.craft, 0), 0), 10);
  ok boolean := score_entry.refused is null;
  pts int := case when ok then private.ai_points(f, c, fu, cr) else 0 end;
  said text := nullif(left(trim(score_entry.line), 90), '');
  s text;
  uid uuid;
  sl int;
begin
  if not ok and score_entry.refused not in ('face', 'unsafe', 'not_a_photo') then raise exception 'bad_refused'; end if;
  select e.status, e.user_id, e.slot into s, uid, sl from public.entries e where e.id = score_entry.entry for update;
  if s is distinct from 'scoring' then return s; end if;
  -- A refused photo is no shot in (a swap deleted the one before it): its part of the friends' ring goes dark again.
  if not ok then
    update public.days x set shots = x.shots & ~(1 << sl)::smallint where x.user_id = uid and x.day = private.today(uid);
  end if;
  update public.entries e set
    status = case when ok then 'scored' else 'refused' end,
    refused = score_entry.refused,
    fits = f, creative = c, funny = fu, craft = cr,
    ai = pts, head_start = pts,
    line = case when private.has_blocked_word(said) then null else said end,
    photo_key = case when ok and score_entry.key is not null then score_entry.key else e.photo_key end
  where e.id = score_entry.entry;
  perform private.recount(array[score_entry.entry]);
  return case when ok then 'scored' else 'refused' end;
end $$;

-- As it was (20261210000200_contest.sql), with the new points scaled by the house factor (1 when the setting is gone).
create or replace function private.open_day(d date) returns void
language plpgsql security definer set search_path = '' as $$
declare
  k numeric := coalesce((select (s.value #>> '{}')::numeric from public.settings s where s.key = 'house_ai_factor'), 1);
begin
  insert into public.contest_days (day) values (open_day.d) on conflict do nothing;
  insert into public.entries (user_id, day, slot, photo_key, taken_at, status, fits, creative, funny, craft, ai, head_start, line)
  select h.user_id, open_day.d, h.slot, h.photo_key, now(), 'scored', h.fits, h.creative, h.funny, h.craft, x.pts, x.pts, h.line
  from public.house_photos h
  join public.profiles p on p.id = h.user_id and p.house
  cross join lateral (select least(400, greatest(0, round(k * private.ai_points(h.fits, h.creative, h.funny, h.craft))))::int as pts) x
  where h.n = private.shot_n(open_day.d)
  on conflict (user_id, day, slot) do nothing;
end $$;
