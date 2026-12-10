-- The photo contest: docs/superpowers/specs/2026-12-09-photo-contest-design.md, and the build contract beside it (1).
-- Three shots a day, one photo each, scored 0 to 1,000: the AI judge's 0 to 400, the votes' 0 to 500 and the owner's
-- voting bonus 0 to 100. One contest day for everyone, in America/New_York, open 00:00 to 21:00.
--   entries        one row per person, day and shot. A swap deletes the row and makes a new one, so the new photo's
--                  votes start from zero: the old vote rows stay with entry_id gone null and count no more.
--   votes          one row per vote; a duel is two rows (the winner's 5 and the loser's 1), each against the other.
--   contest_days   a day was opened (the house players' entries made) and closed (bonus fixed, points added).
--   house_photos   the house players' pictures, judged once by functions/contest/house.
-- Nobody reads these tables directly: stars_sum would give away a photo's average. Everything goes through the
-- functions below, which hand out points and ranks only.
-- There is no scheduler (PGlite has no pg_cron either): every public contest function starts with private.settle(),
-- which opens today and closes any day past 21:00. A call that then refuses (closed, locked...) rolls that back with
-- itself; board() and my_day() never refuse, so the first of those after 21:00 makes the close stick.
-- Additive only, so build 7 keeps working: profile_cards gains two columns at the end, report() a fifth argument with
-- a default, and shots.person stays.

-- 20261210000100_shots_place.sql adds these first; repeated so this file also stands alone.
alter table public.shots add column if not exists place text, add column if not exists place_rule jsonb;

alter table public.profiles add column points int not null default 0, add column house boolean not null default false;

create table public.entries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,                                   -- contest day, America/New_York
  slot smallint not null check (slot between 0 and 2), -- 0 thing, 1 place, 2 moment
  -- entries/{uid}/{id}.jpg while it waits for the judge (the phone holds a PUT to it); once judged, the bytes the judge
  -- saw, copied by functions/contest to entries/{uid}/{id}.ok.jpg, which no phone can write. house: house/{uid}/{n}-{slot}.jpg
  photo_key text not null,
  taken_at timestamptz not null,
  swaps smallint not null default 0 check (swaps between 0 and 3),
  status text not null default 'scoring' check (status in ('scoring', 'scored', 'refused')),
  refused text check (refused in ('face', 'unsafe', 'not_a_photo')),
  fits smallint check (fits between 0 and 10), creative smallint check (creative between 0 and 10),
  funny smallint check (funny between 0 and 10), craft smallint check (craft between 0 and 10),
  ai smallint not null default 0 check (ai between 0 and 400),
  line text check (char_length(line) <= 90),
  stars_sum int not null default 0, stars_n int not null default 0,
  -- 500 x (avg - 1) / 4 with five phantom votes at 3, written so it is exact: 250 with no votes.
  votes smallint generated always as (round(125.0 * (10 + stars_sum - stars_n) / (5 + stars_n))::smallint) stored,
  bonus smallint not null default 0 check (bonus between 0 and 100), -- the owner's voting bonus
  -- A generated column cannot read another, so the votes sum is written out again.
  score smallint generated always as (case when status = 'scored' and hidden_at is null
    then ai + bonus + round(125.0 * (10 + stars_sum - stars_n) / (5 + stars_n))::int else 0 end) stored,
  hidden_at timestamptz,
  created_at timestamptz not null default now(),
  -- claim_judge: the last judge call taken and how many, so parallel or endless calls never pay for another look.
  judging_at timestamptz,
  judge_calls smallint not null default 0,
  -- How much of score is in the owner's profiles.points already (recount): 0 until the day closes.
  counted int not null default 0,
  unique (user_id, day, slot)
);
create index entries_day_slot_score on public.entries (day, slot, score desc);

create table public.votes (
  id bigint generated always as identity primary key,
  voter uuid not null references public.profiles on delete cascade,
  day date not null,
  entry_id uuid references public.entries on delete set null, -- null once that photo was swapped out
  against uuid references public.entries on delete set null,  -- duels: the other photo; null for stars
  stars smallint not null check (stars between 1 and 5),      -- duel: winner row 5, loser row 1
  -- The phone's look time, held to the time since this voter's last vote as the server saw it (vote_stars).
  look_ms int not null check (look_ms >= 0),
  created_at timestamptz not null default now(),
  -- Not in the contract's list: once a duel's other photo is swapped out its against goes null too, and without this
  -- the winner's row would pass for a 5-star vote in the bonus.
  duel boolean not null default false
);
create unique index votes_once on public.votes (voter, entry_id);
create index votes_day_voter on public.votes (day, voter);

create table public.contest_days (day date primary key, opened_at timestamptz not null default now(), closed_at timestamptz);

-- The house players' pool, one picture per player per list row per slot. The parts are checked here too: a bad one
-- would break open_day, and with it every contest call that day.
create table public.house_photos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  n int not null, slot smallint not null check (slot between 0 and 2),
  photo_key text not null,
  fits smallint not null check (fits between 0 and 10), creative smallint not null check (creative between 0 and 10),
  funny smallint not null check (funny between 0 and 10), craft smallint not null check (craft between 0 and 10),
  line text not null check (char_length(line) <= 90),
  unique (user_id, n, slot)
);

alter table public.reports add column entry_id uuid references public.entries on delete set null;

-- RLS on and no policy: the app gets nothing, the service role (functions/contest, the seed) everything.
alter table public.entries enable row level security;
alter table public.votes enable row level security;
alter table public.contest_days enable row level security;
alter table public.house_photos enable row level security;
revoke all on public.entries, public.votes, public.contest_days, public.house_photos from anon, authenticated;
grant select, insert, update, delete on public.entries, public.votes, public.contest_days, public.house_photos to service_role;

create or replace view public.profile_cards with (security_invoker = true) as
select p.id, p.username, p.color, private.streak(p.id) as streak, coalesce(d.clip_count, 0) as clips_today,
  coalesce(d.shots, 0) as shots_today, p.points, p.house
from public.profiles p
left join public.days d on d.user_id = p.id and d.day = private.today(p.id);

-- The clock. The tests set rushes.now; nothing the app or PostgREST can reach sets it.
create function private.contest_now() returns timestamptz
language sql stable security definer set search_path = '' as $$
  select coalesce(nullif(current_setting('rushes.now', true), '')::timestamptz, now())
$$;

-- ponytail: one time zone for everyone; per-region days if the app grows outside the US.
create function private.contest_day() returns date
language sql stable security definer set search_path = '' as $$
  select (private.contest_now() at time zone 'America/New_York')::date
$$;

create function private.contest_closes(d date) returns timestamptz
language sql stable security definer set search_path = '' as $$
  select (contest_closes.d + time '21:00') at time zone 'America/New_York'
$$;

create function private.contest_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select private.contest_now() < private.contest_closes(private.contest_day())
$$;

-- The day's row of the shot list, as mobile/src/lib/shots.ts dayIndex counts it.
create function private.shot_n(d date) returns int
language sql stable security definer set search_path = '' as $$
  select ((shot_n.d - date '2026-01-01') % s.c + s.c) % s.c from (select nullif(count(*), 0)::int as c from public.shots) s
$$;

-- Enter one to unlock: photos and voting open once you have a judged, visible entry that day.
create function private.unlocked(uid uuid, d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.entries e
                 where e.user_id = unlocked.uid and e.day = unlocked.d and e.status = 'scored' and e.hidden_at is null)
$$;

-- A voter's 0 to 100 for a day, against farming. The contract's 1e, in the same order of sums as
-- mobile/src/lib/contest.ts bonus(), in double precision, so the two agree number for number. Only votes looked at
-- for 800 ms count, and only while their photo (and a duel's other photo) is still in. floor(x + 0.5) is JS's
-- Math.round; Postgres rounds a double's halves to even.
create function private.bonus(uid uuid, d date) returns int
language sql stable security definer set search_path = '' as $$
  with v as (
    select v.stars::float8 as stars, v.duel,
      (15 + e.stars_sum)::float8 / (5 + e.stars_n) as mine, -- this photo's average now
      (15 + o.stars_sum)::float8 / (5 + o.stars_n) as other -- a duel's other photo
    from public.votes v
    join public.entries e on e.id = v.entry_id
    left join public.entries o on o.id = v.against
    where v.voter = bonus.uid and v.day = bonus.d and v.look_ms >= 800
      and (not v.duel or (v.stars = 5 and o.id is not null))
  ), t as (
    select count(*) filter (where not duel)::float8 as s, count(*) filter (where duel)::float8 as n,
      stddev_pop(stars) filter (where not duel) as sd,
      avg(abs(stars - mine)) filter (where not duel) as off,
      count(*) filter (where duel and mine >= other)::float8 as agreed
    from v
  ), f as (
    select s, n,
      least(s + n, 20) / 20 as count,
      case when s = 0 then 1 else 0.3 + 0.7 * least(sd, 0.8) / 0.8 end as spread,
      case when s = 0 or off <= 1 then 1 when off >= 2.5 then 0.3 else 1 - 0.7 * (off - 1) / 1.5 end as agree_s,
      case when n = 0 then 0 else agreed / n end as agree_d
    from t
  )
  select case when s + n = 0 then 0
    else floor(100 * count * spread * ((agree_s * s + agree_d * n) / (s + n)) + 0.5)::int end
  from f
$$;

-- The day's first call makes it: the house players enter from their pool, judged when the pool was made. Every call
-- also adds any house picture still missing, so a pool seeded after the day opened counts that same day.
-- ponytail: one small insert-select per contest call; a flag on contest_days if the pool ever grows large.
create function private.open_day(d date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  insert into public.contest_days (day) values (open_day.d) on conflict do nothing;
  insert into public.entries (user_id, day, slot, photo_key, taken_at, status, fits, creative, funny, craft, ai, line)
  select h.user_id, open_day.d, h.slot, h.photo_key, now(), 'scored', h.fits, h.creative, h.funny, h.craft,
    14 * h.fits + 12 * h.creative + 6 * h.funny + 8 * h.craft, h.line
  from public.house_photos h
  join public.profiles p on p.id = h.user_id and p.house
  where h.n = private.shot_n(open_day.d)
  on conflict (user_id, day, slot) do nothing;
end $$;

-- Lifetime points are the sum of every closed day's scores. A score that moves after its day closed (a verdict that
-- lands late, a dev account's vote or swap, a photo hidden by reports or put back) moves its owner's points with it:
-- each entry keeps how much of it is in points already (counted). The caller holds these rows' locks.
create function private.recount(ids uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.profiles p set points = p.points + t.delta
  from (select e.user_id, sum(e.score - e.counted)::int as delta
        from public.entries e join public.contest_days c on c.day = e.day and c.closed_at is not null
        where e.id = any(recount.ids) and e.score <> e.counted group by e.user_id) t
  where p.id = t.user_id;
  update public.entries e set counted = e.score
  from public.contest_days c
  where e.id = any(recount.ids) and c.day = e.day and c.closed_at is not null and e.score <> e.counted;
end $$;

-- Once, after 21:00: every entry takes its owner's final bonus, then each person's day goes onto their points.
create function private.close_day(d date) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- One closer at a time: the one that waited finds closed_at set and does nothing.
  perform pg_advisory_xact_lock(hashtext('contest:close'));
  if private.contest_now() < private.contest_closes(close_day.d)
     or not exists (select 1 from public.contest_days c where c.day = close_day.d and c.closed_at is null) then
    return;
  end if;
  -- Rows locked in id order, as the votes lock them, so a vote landing at 21:00 waits instead of deadlocking.
  perform 1 from public.entries e where e.day = close_day.d order by e.id for update;
  update public.entries e set bonus = private.bonus(e.user_id, e.day) where e.day = close_day.d;
  update public.contest_days c set closed_at = now() where c.day = close_day.d;
  perform private.recount(array(select e.id from public.entries e where e.day = close_day.d));
end $$;

create function private.settle() returns void
language plpgsql security definer set search_path = '' as $$
declare d date;
begin
  perform private.open_day(private.contest_day());
  for d in select c.day from public.contest_days c
           where c.closed_at is null and private.contest_closes(c.day) <= private.contest_now() order by c.day loop
    perform private.close_day(d);
  end loop;
end $$;

-- Day d is over for `me`: past 21:00 New York, and not a dev account, which enters and votes after 21:00 too (Konrad
-- tests in the SF evening, after 21:00 in New York). Asked again once a vote or an entry holds its locks, so one
-- that started at 20:59:59 and waited for close_day's locks is turned away instead of moving a closed day.
create function private.shut(me uuid, d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.contest_now() >= private.contest_closes(shut.d)
    and not coalesce((select p.dev from public.profile_private p where p.id = shut.me), false)
$$;

-- What every vote and the queue check first. Returns today.
create function private.voting(me uuid) returns date
language plpgsql security definer set search_path = '' as $$
begin
  if voting.me is null then raise exception 'not_signed_in'; end if;
  perform private.settle();
  if private.shut(voting.me, private.contest_day()) then raise exception 'closed'; end if;
  if not private.unlocked(voting.me, private.contest_day()) then raise exception 'locked'; end if;
  return private.contest_day();
end $$;

-- A photo `me` may vote on today: judged, not hidden, nobody blocked either way. Anything else looks like no photo.
create function private.votable(me uuid, d date, entry uuid) returns public.entries
language plpgsql stable security definer set search_path = '' as $$
declare e public.entries;
begin
  select * into e from public.entries x
  where x.id = votable.entry and x.day = votable.d and x.status = 'scored' and x.hidden_at is null
    and not private.blocked_pair(votable.me, x.user_id);
  if not found then raise exception 'not_found'; end if;
  return e;
end $$;

-- The media function calls this with the user's token, then signs a PUT to photo_key and removes old_key.
-- An entry or a swap: a swap deletes the old row (its votes keep their rows, entry_id gone null) and makes a new one,
-- judged again from scratch. One shot takes 1 + 3 rows a day at most, refused ones included, which caps the judge.
create function public.enter(slot int, taken_at timestamptz)
returns table (entry_id uuid, photo_key text, old_key text, swaps_left int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  consent boolean;
  dev boolean;
  d date;
  prev public.entries;
  nid uuid := gen_random_uuid();
  nkey text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  -- A house player enters only through open_day.
  if not exists (select 1 from public.profiles p where p.id = me and not p.house) then raise exception 'no_profile'; end if;
  if enter.slot is null or enter.slot not between 0 and 2 then raise exception 'bad_slot'; end if;
  select p.ai_consent_at is not null, p.dev into consent, dev from public.profile_private p where p.id = me;
  if not coalesce(consent, false) then raise exception 'no_consent'; end if;
  perform private.settle();
  d := private.contest_day();
  -- A dev account enters after 21:00 too, with anything from the last 24 hours.
  -- ponytail: the server trusts the phone's taken_at.
  if not dev and not private.contest_open() then raise exception 'closed'; end if;
  if enter.taken_at is null or enter.taken_at > private.contest_now() + interval '5 minutes'
     or (case when dev then enter.taken_at < private.contest_now() - interval '24 hours'
              else (enter.taken_at at time zone 'America/New_York')::date <> d end) then
    raise exception 'not_today';
  end if;

  perform pg_advisory_xact_lock(hashtext('enter:' || me));
  select * into prev from public.entries e where e.user_id = me and e.day = d and e.slot = enter.slot for update;
  if private.shut(me, d) then raise exception 'closed'; end if; -- closed while this waited for the row
  if prev.swaps >= 3 then raise exception 'no_swaps'; end if;
  -- A dev account's swap on a closed day: the old photo's points leave with it.
  if prev.counted <> 0 then update public.profiles p set points = p.points - prev.counted where p.id = me; end if;
  delete from public.entries e where e.id = prev.id;
  nkey := 'entries/' || me || '/' || nid || '.jpg';
  insert into public.entries (id, user_id, day, slot, photo_key, taken_at, swaps, bonus)
  values (nid, me, d, enter.slot, nkey, enter.taken_at, coalesce(prev.swaps + 1, 0), private.bonus(me, d));

  -- Bits 1 thing, 2 place, 4 moment, on the person's own local day: profile_cards.shots_today, the friends' rings and
  -- the days webhook push read it there. ponytail: a West Coast entry made after 21:00 local counts toward the local
  -- day; an NY-keyed column if anyone notices.
  insert into public.days as x (user_id, day, shots) values (me, private.today(me), (1 << enter.slot)::smallint)
  on conflict (user_id, day) do update set shots = x.shots | excluded.shots;

  return query select nid, nkey, prev.photo_key, 3 - coalesce(prev.swaps + 1, 0);
end $$;

-- functions/contest, before it pays for a look: takes the entry for one judge call. 'go' when taken; else why not:
-- 'done' (judged already, or swapped out), 'no_consent' (the owner turned Photos to AI off since entering), 'spent'
-- (three calls already), 'busy' (another call took it in the last two minutes: the SDK's own retries can run that long).
-- In the database, not the function's memory, so it holds across every isolate: a shot has at most 4 rows a day (enter's
-- swaps) and each row 3 calls, so one person costs at most 36 looks a day.
create function public.claim_judge(entry uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare e public.entries;
begin
  select * into e from public.entries x where x.id = claim_judge.entry for update;
  if not found or e.status <> 'scoring' then return 'done'; end if;
  if not exists (select 1 from public.profile_private p where p.id = e.user_id and p.ai_consent_at is not null) then
    return 'no_consent';
  end if;
  if e.judge_calls >= 3 then return 'spent'; end if;
  if e.judging_at > private.contest_now() - interval '2 minutes' then return 'busy'; end if;
  update public.entries x set judging_at = private.contest_now(), judge_calls = x.judge_calls + 1 where x.id = e.id;
  return 'go';
end $$;

-- media/entry-upload {entry_id}: the PUT again for an entry of mine still waiting for its photo (the first upload
-- failed, or the app was closed while it sent). The same row and key, so no swap is used. Once the judge has been
-- called the photo is there, and the key is not handed out again. Anything else looks like no entry.
create function public.reupload(entry uuid) returns table (photo_key text, swaps_left int)
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  e public.entries;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  select * into e from public.entries x
  where x.id = reupload.entry and x.user_id = me and x.status = 'scoring' and x.judge_calls = 0;
  if not found then raise exception 'not_found'; end if;
  if private.shut(me, e.day) then raise exception 'closed'; end if;
  return query select e.photo_key, 3 - e.swaps;
end $$;

-- functions/contest, once Haiku has looked. Only a row still 'scoring' changes; anything else answers as it stands
-- (null: swapped out while it was being judged). `key`: where the function put the bytes it judged, which voters are
-- shown from then on. A line with a blocked word is dropped: it is shown to everyone. On a day already closed (a
-- verdict that came in after 21:00) the score goes onto the owner's points at once.
create function public.score_entry(entry uuid, fits int, creative int, funny int, craft int, line text, refused text,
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
    ai = case when ok then 14 * f + 12 * c + 6 * fu + 8 * cr else 0 end,
    line = case when private.has_blocked_word(said) then null else said end,
    photo_key = case when ok and score_entry.key is not null then score_entry.key else e.photo_key end
  where e.id = score_entry.entry;
  perform private.recount(array[score_entry.entry]);
  return case when ok then 'scored' else 'refused' end;
end $$;

-- The words the judge scores against, as the phone shows them (data/shots.ts: place, else the old person).
create function public.shot_words(day date, slot int) returns text
language sql stable security definer set search_path = '' as $$
  select case shot_words.slot when 0 then s.thing when 1 then coalesce(s.place, s.person) when 2 then s.moment end
  from public.shots s where s.n = private.shot_n(shot_words.day)
$$;

-- How long a vote was looked at, for the bonus: what the phone says, but never more than the time since this voter's
-- last vote reached the server, so a script firing votes back to back earns nothing. Asked under the voter's lock.
-- ponytail: a voter's first vote of the day is measured from their last one, a day or more back, so that one vote takes
-- the phone's word; a served-at time per photo from next_votes if anyone farms one vote a day.
create function private.look(me uuid, said int) returns int
language sql stable security definer set search_path = '' as $$
  select least(greatest(coalesce(look.said, 0), 0), 600000,
               coalesce((select extract(epoch from private.contest_now() - max(v.created_at)) * 1000
                         from public.votes v where v.voter = look.me), 600000))::int
$$;

-- Lock and update in id order: two people voting on each other's photos at once would otherwise deadlock, each
-- holding the other's photo and waiting for their own entries (whose bonus a vote moves).
create function public.vote_stars(entry uuid, stars int, look_ms int) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date := private.voting(me);
  e public.entries;
begin
  if vote_stars.stars is null or vote_stars.stars not between 1 and 5 then raise exception 'bad_vote'; end if;
  e := private.votable(me, d, vote_stars.entry);
  if e.user_id = me then raise exception 'own'; end if;
  perform pg_advisory_xact_lock(hashtext('vote:' || me));
  if exists (select 1 from public.votes v where v.voter = me and v.entry_id = e.id) then raise exception 'voted'; end if;
  perform 1 from public.entries x where x.id = e.id or (x.user_id = me and x.day = d) order by x.id for update;
  if private.shut(me, d) then raise exception 'closed'; end if;
  insert into public.votes (voter, day, entry_id, stars, look_ms, created_at)
  values (me, d, e.id, vote_stars.stars, private.look(me, vote_stars.look_ms), private.contest_now());
  update public.entries x set stars_sum = x.stars_sum + vote_stars.stars, stars_n = x.stars_n + 1 where x.id = e.id;
  update public.entries x set bonus = private.bonus(me, d) where x.user_id = me and x.day = d;
  perform private.recount(array(select x.id from public.entries x where x.id = e.id or (x.user_id = me and x.day = d)));
end $$;

-- This or that: the winner counts as a 5, the loser as a 1.
create function public.vote_duel(winner uuid, loser uuid, look_ms int) returns void
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date := private.voting(me);
  w public.entries;
  l public.entries;
  look int;
begin
  if vote_duel.winner is null or vote_duel.loser is null or vote_duel.winner = vote_duel.loser
     or (select count(distinct x.slot) from public.entries x where x.id in (vote_duel.winner, vote_duel.loser)) > 1 then
    raise exception 'bad_vote';
  end if;
  w := private.votable(me, d, vote_duel.winner);
  l := private.votable(me, d, vote_duel.loser);
  if w.user_id = me or l.user_id = me then raise exception 'own'; end if;
  perform pg_advisory_xact_lock(hashtext('vote:' || me));
  if exists (select 1 from public.votes v where v.voter = me and v.entry_id in (w.id, l.id)) then raise exception 'voted'; end if;
  perform 1 from public.entries x where x.id in (w.id, l.id) or (x.user_id = me and x.day = d) order by x.id for update;
  if private.shut(me, d) then raise exception 'closed'; end if;
  look := private.look(me, vote_duel.look_ms);
  insert into public.votes (voter, day, entry_id, against, stars, look_ms, duel, created_at)
  values (me, d, w.id, l.id, 5, look, true, private.contest_now()), (me, d, l.id, w.id, 1, look, true, private.contest_now());
  update public.entries x set stars_sum = x.stars_sum + case when x.id = w.id then 5 else 1 end, stars_n = x.stars_n + 1
  where x.id in (w.id, l.id);
  update public.entries x set bonus = private.bonus(me, d) where x.user_id = me and x.day = d;
  perform private.recount(array(select x.id from public.entries x where x.id in (w.id, l.id) or (x.user_id = me and x.day = d)));
end $$;

-- What to vote on next: friends' photos first, then the fewest votes, so every photo gets seen. 'duel': pairs of the
-- same shot in that order, no photo twice, sides shuffled (a friend's is not always the first).
create function public.next_votes(mode text default 'stars', lim int default 10)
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
        and not private.blocked_pair(me, e.user_id)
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

-- Today's board, overall (slot null: the sum of each person's entries, shown with their best one) or for one shot.
-- Ranked over everyone; people blocked either way are left out after, so ranks can skip. The top 100, then my row.
-- Locked (no entry of mine yet): names, scores and lines, but no photo but my own.
create function public.board(slot int default null)
returns table (rank int, user_id uuid, username text, color text, score int, entry_id uuid, line text, house boolean,
               is_me boolean)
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
    select x.user_id, x.id, x.score, x.line, x.created_at, x.status = 'scored' and x.hidden_at is null as shown
    from public.entries x
    where x.day = d and (board.slot is null or x.slot = board.slot)
  ), per as (
    select e.user_id, sum(e.score)::int as score,
      (array_agg(e.id order by e.score desc, e.created_at) filter (where e.shown))[1] as top,
      (array_agg(e.line order by e.score desc, e.created_at) filter (where e.shown))[1] as line,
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
    case when see or l.user_id = me then l.top end, l.line, p.house, l.user_id = me
  from listed l
  join public.profiles p on p.id = l.user_id
  where l.pos <= 100 or l.user_id = me
  order by l.pos;
end $$;

-- My 0 to 3 entries today, with their parts and points (never the star average) and the rank within the shot.
create function public.my_day()
returns table (day date, slot smallint, entry_id uuid, status text, refused text, fits smallint, creative smallint,
               funny smallint, craft smallint, ai int, votes int, bonus int, score int, line text, swaps_left int,
               rank int, hidden boolean)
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
    e.hidden_at is not null
  from public.entries e
  where e.user_id = me and e.day = d
  order by e.slot;
end $$;

-- The keys media/entry-urls may sign: my own always; anyone else's only when judged, visible, not blocked, and I
-- have an entry that day (enter one to unlock). Ids I may not see are left out.
create function public.entry_keys(ids uuid[]) returns table (id uuid, photo_key text)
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
             and private.unlocked(me, e.day)));
end $$;

-- A photo hidden by reports, put back by a moderator (in the SQL editor: select private.unhide_entry('...')): its
-- reports close, and on a day already closed its points come back to its owner.
create function private.unhide_entry(id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.entries e set hidden_at = null where e.id = unhide_entry.id;
  update public.reports r set handled_at = now() where r.entry_id = unhide_entry.id and r.handled_at is null;
  perform private.recount(array[unhide_entry.id]);
end $$;

-- As in 20261209000100_moderation.sql, with a contest photo as a fourth kind of target. Build 7 calls it with the
-- first four names, which still resolve. A photo hidden on a closed day takes its points away (recount); put it back
-- with private.unhide_entry above.
drop function public.report(uuid, uuid, uuid, text);
create function public.report(target_user uuid default null, reel_id uuid default null, comment_id uuid default null,
                              reason text default null, entry_id uuid default null) returns void
language plpgsql security definer set search_path = '' as $$
declare whose uuid;
begin
  if coalesce(report.target_user, report.reel_id, report.comment_id, report.entry_id) is null then
    raise exception 'bad_report';
  end if;
  if report.entry_id is not null then
    select e.user_id into whose from public.entries e where e.id = report.entry_id;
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
     and (select count(distinct r.reporter) from public.reports r
          where r.entry_id = report.entry_id and r.handled_at is null) >= 3 then
    update public.entries set hidden_at = now() where id = report.entry_id and hidden_at is null;
    perform private.recount(array[report.entry_id]);
  end if;
end $$;

-- Supabase grants execute on new functions to everyone by default, so start from nothing.
revoke execute on function private.contest_now(), private.contest_day(), private.contest_closes(date),
  private.contest_open(), private.shot_n(date), private.unlocked(uuid, date), private.bonus(uuid, date),
  private.open_day(date), private.close_day(date), private.settle(), private.voting(uuid),
  private.votable(uuid, date, uuid), private.recount(uuid[]), private.shut(uuid, date), private.look(uuid, int),
  private.unhide_entry(uuid)
  from public, anon, authenticated, service_role;
revoke execute on function public.enter(int, timestamptz), public.score_entry(uuid, int, int, int, int, text, text, text),
  public.claim_judge(uuid), public.reupload(uuid),
  public.shot_words(date, int), public.vote_stars(uuid, int, int), public.vote_duel(uuid, uuid, int),
  public.next_votes(text, int), public.board(int), public.my_day(), public.entry_keys(uuid[]),
  public.report(uuid, uuid, uuid, text, uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.enter(int, timestamptz), public.reupload(uuid), public.vote_stars(uuid, int, int),
  public.vote_duel(uuid, uuid, int), public.next_votes(text, int), public.board(int), public.my_day(),
  public.entry_keys(uuid[]), public.report(uuid, uuid, uuid, text, uuid)
  to authenticated;
grant execute on function public.score_entry(uuid, int, int, int, int, text, text, text), public.claim_judge(uuid),
  public.shot_words(date, int)
  to service_role;
