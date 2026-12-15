-- Faces are back in contest photos (Konrad, 2026-12-15: "i really want that in"), with three guards:
--   1. The judge scores the shot, never the person (functions/contest/verdict.ts).
--   2. A photo with a face is shown to its owner's friends only: private.sees, asked wherever a photo is handed out
--      (entry_keys signs the links, so that one is the lock; the rest keep ids and votes in step with it).
--      It still scores and ranks on the public board, by name, points and the judge's line, without its picture.
--   3. "I'm in this photo": one report with that reason from someone who can see a face photo takes it down at once.
-- Additive, so the builds out now keep working: they refuse a face on the phone before it is sent, and read rows by
-- column name, so the new columns on my_day() and board() pass them by.

alter table public.entries add column face boolean not null default false;

-- May `me` see `owner`'s photo? Anything without a face; one with a face when it is mine or a friend's.
create function private.sees(me uuid, owner uuid, face boolean) returns boolean
language sql stable security definer set search_path = '' as $$
  select not sees.face or sees.owner = sees.me or sees.owner in (select private.friend_ids(sees.me))
$$;
revoke execute on function private.sees(uuid, uuid, boolean) from public, anon, authenticated, service_role;

-- As it was (20261214000100_judge_spread.sql), with whether the judge saw a face. A ninth argument, so drop and
-- create; the function deployed before this one still calls it with eight, and 'face' stays a refusal it may send.
drop function public.score_entry(uuid, int, int, int, int, text, text, text);
create function public.score_entry(entry uuid, fits int, creative int, funny int, craft int, line text, refused text,
                                   key text default null, face boolean default false)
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
    face = coalesce(score_entry.face, false),
    fits = f, creative = c, funny = fu, craft = cr,
    ai = pts, head_start = pts,
    line = case when private.has_blocked_word(said) then null else said end,
    photo_key = case when ok and score_entry.key is not null then score_entry.key else e.photo_key end
  where e.id = score_entry.entry;
  perform private.recount(array[score_entry.entry]);
  return case when ok then 'scored' else 'refused' end;
end $$;
revoke execute on function public.score_entry(uuid, int, int, int, int, text, text, text, boolean) from public, anon, authenticated, service_role;
grant execute on function public.score_entry(uuid, int, int, int, int, text, text, text, boolean) to service_role;

-- As it was (20261210000800_best_shots.sql), and a face photo only for its owner and their friends.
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
             and private.sees(me, e.user_id, e.face)
             and (e.day < private.contest_day() or private.unlocked(me, e.day))));
end $$;

-- As it was (20261210000200_contest.sql): nobody votes on a photo they may not see.
create or replace function private.votable(me uuid, d date, entry uuid) returns public.entries
language plpgsql stable security definer set search_path = '' as $$
declare e public.entries;
begin
  select * into e from public.entries x
  where x.id = votable.entry and x.day = votable.d and x.status = 'scored' and x.hidden_at is null
    and not private.blocked_pair(votable.me, x.user_id) and private.sees(votable.me, x.user_id, x.face);
  if not found then raise exception 'not_found'; end if;
  return e;
end $$;

-- As it was (20261210000200_contest.sql), without the face photos of people who are not my friends.
create or replace function public.next_votes(mode text default 'stars', lim int default 10)
returns table (slot smallint, words text, a uuid, b uuid)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date := private.voting(me);
begin
  if next_votes.mode is null or next_votes.mode not in ('stars', 'duel') then raise exception 'bad_vote'; end if;
  return query
  with c as (
    select x.id, x.slot, row_number() over (order by x.friend desc, x.stars_n, random()) as o
    from (
      select e.id, e.slot, e.stars_n, e.user_id in (select f.id from private.friend_ids(me) as f(id)) as friend
      from public.entries e
      where e.day = d and e.status = 'scored' and e.hidden_at is null and e.user_id <> me
        and not private.blocked_pair(me, e.user_id) and private.sees(me, e.user_id, e.face)
        and not exists (select 1 from public.votes v where v.voter = me and v.entry_id = e.id)
    ) x
  ), r as (
    select c.id, c.slot, c.o, row_number() over (partition by c.slot order by c.o) as k from c
  ), p as (
    select x.slot, x.o, x.id as one, y.id as two, random() < 0.5 as flip
    from r x
    left join r y on next_votes.mode = 'duel' and y.slot = x.slot and y.k = x.k + 1
    where next_votes.mode = 'stars' or (x.k % 2 = 1 and y.id is not null)
  )
  select p.slot, public.shot_words(d, p.slot),
    case when p.flip and p.two is not null then p.two else p.one end,
    case when p.flip and p.two is not null then p.one else p.two end
  from p
  order by p.o
  limit least(greatest(coalesce(next_votes.lim, 10), 1), 30);
end $$;

-- As it was (20261210000200_contest.sql). Each person's photo is the best one I may see; friends_only says they have
-- one in that I may not (a face, and we are not friends), so the app can say why there is no picture. The points
-- and the rank count every photo, seen or not. A new column changes the return type, so drop and create.
drop function public.board(int);
create function public.board(slot int default null)
returns table (rank int, user_id uuid, username text, color text, score int, entry_id uuid, line text, house boolean,
               is_me boolean, friends_only boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date;
  see boolean;
begin
  if board.slot is not null and board.slot not between 0 and 2 then raise exception 'bad_slot'; end if;
  perform private.settle();
  d := private.contest_day();
  see := private.unlocked(me, d);
  return query
  with e as (
    select x.user_id, x.id, x.score, x.line, x.created_at, x.status = 'scored' and x.hidden_at is null as shown,
      private.sees(me, x.user_id, x.face) as mine
    from public.entries x
    where x.day = d and (board.slot is null or x.slot = board.slot)
  ), per as (
    select e.user_id, sum(e.score)::int as score,
      (array_agg(e.id order by e.score desc, e.created_at) filter (where e.shown and e.mine))[1] as top,
      coalesce((array_agg(e.line order by e.score desc, e.created_at) filter (where e.shown and e.mine))[1],
               (array_agg(e.line order by e.score desc, e.created_at) filter (where e.shown))[1]) as line,
      min(e.created_at) filter (where e.shown) as first_at
    from e group by e.user_id
    having bool_or(e.shown)
  ), ranked as (
    select per.*, rank() over (order by per.score desc)::int as place from per
  ), listed as (
    select r.*, row_number() over (order by r.score desc, r.first_at) as pos
    from ranked r
    where r.user_id = me or not private.blocked_pair(me, r.user_id)
  )
  select l.place, l.user_id, p.username::text, p.color, l.score,
    case when see or l.user_id = me then l.top end, l.line, p.house, l.user_id = me, l.top is null
  from listed l
  join public.profiles p on p.id = l.user_id
  where l.pos <= 100 or l.user_id = me
  order by l.pos;
end $$;
revoke execute on function public.board(int) from public, anon, authenticated, service_role;
grant execute on function public.board(int) to authenticated;

-- As it was (20261210000900_my_day_entrants.sql), with `face`: my card says "friends only" on one.
drop function public.my_day();
create function public.my_day()
returns table (day date, slot smallint, entry_id uuid, status text, refused text, fits smallint, creative smallint,
               funny smallint, craft smallint, ai int, votes int, bonus int, score int, line text, swaps_left int,
               rank int, hidden boolean, entrants int, face boolean)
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
     where o.day = e.day and o.slot = e.slot and o.status = 'scored' and o.hidden_at is null),
    e.face
  from public.entries e
  where e.user_id = me and e.day = d
  order by e.slot;
end $$;
revoke execute on function public.my_day() from public, anon, authenticated, service_role;
grant execute on function public.my_day() to authenticated;

-- As it was (20261210000800_best_shots.sql): the trophy wall leaves out the face photos I may not see. The wins count
-- them all the same.
create or replace function public.best_shots(who uuid)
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
    select e.id, e.day, e.slot, e.score, e.face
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
  where private.sees(me, best_shots.who, m.face)
  order by m.score desc, m.day desc
  limit 6;
end $$;
revoke execute on function public.best_shots(uuid) from public, anon, service_role;
grant execute on function public.best_shots(uuid) to authenticated;

-- As it was (20261210000200_contest.sql), and "I'm in this photo" on a photo with a face, from someone who can see it,
-- takes it down at once: nobody should have to find two more people to get their own face off the board. Only a face
-- photo, so the reason is no way to take down anything else; private.unhide_entry puts one back.
create or replace function public.report(target_user uuid default null, reel_id uuid default null, comment_id uuid default null,
                                         reason text default null, entry_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  whose uuid;
  face boolean;
begin
  if coalesce(report.target_user, report.reel_id, report.comment_id, report.entry_id) is null then
    raise exception 'bad_report';
  end if;
  if report.entry_id is not null then
    select e.user_id, e.face into whose, face from public.entries e where e.id = report.entry_id;
    if whose is null then raise exception 'not_found'; end if;
  end if;
  insert into public.reports (reporter, target_user, reel_id, comment_id, entry_id, reason)
  values ((select auth.uid()), coalesce(report.target_user, whose), report.reel_id, report.comment_id, report.entry_id,
          left(coalesce(nullif(trim(report.reason), ''), 'no reason given'), 500));
  if report.reel_id is not null
     and (select count(distinct r.reporter) from public.reports r
          where r.reel_id = report.reel_id and r.handled_at is null) >= 3 then
    update public.reels set hidden_at = now() where id = report.reel_id and hidden_at is null;
  end if;
  if report.comment_id is not null
     and (select count(distinct r.reporter) from public.reports r
          where r.comment_id = report.comment_id and r.handled_at is null) >= 3 then
    update public.comments set hidden_at = now() where id = report.comment_id and hidden_at is null;
  end if;
  if report.entry_id is not null
     and ((face and trim(report.reason) = 'I''m in this photo' and private.sees((select auth.uid()), whose, face))
          or (select count(distinct r.reporter) from public.reports r
              where r.entry_id = report.entry_id and r.handled_at is null) >= 3) then
    update public.entries set hidden_at = now() where id = report.entry_id and hidden_at is null;
    perform private.recount(array[report.entry_id]);
  end if;
end $$;
