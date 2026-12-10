-- Three ways to make a reel (profile_private's choice in the app, mobile/src/data/types.ts Way): 'server' (best: the picks
-- go up to the Dell, as before), 'words' (words only: the phone sends a few words about each pick, the Dell writes the
-- story from them, the phone cuts the reel) and 'phone' (on phone: everything on the phone, nothing goes up). In 'words'
-- and 'phone' no photo or video leaves the phone while a reel is made; the finished reel goes up only when it is posted.
-- 1. jobs.way, jobs.notes (the words request) and jobs.story (the plan the Dell wrote from it). create_words_job queues
--    one through create_job, so consent, the day rule, the per-day limits and the daily cap hold as they are.
-- 2. claim_job hands out only 'server' jobs, so a worker that cannot make a words job never sees one; claim_next is what
--    a worker that can calls. finish_words ends a words job with its story.
-- 3. reels.way, engine, writer and local (its video is only on the author's phone). save_phone_reel keeps a reel the phone
--    made; reel_stored says its files are up. A local reel cannot be posted, and friends never read one.
-- 4. voice_use and voice_spend: the per-person and whole-app daily byte caps of the voice relay (functions/voice).
-- Not in 20261205000001_inbox.sql's way: nothing here redefines create_job or spent_today or names an inbox object, so it
-- applies the same with that migration and without it (the live database has not got it).

-- 1. Words jobs.
alter table public.jobs
  add column way text not null default 'server' check (way in ('server', 'words', 'phone')),
  add column notes jsonb, -- the words request (CONTRACT section 3), until the story is written
  add column story jsonb; -- {plan, usd, engine, writer}, until the phone has saved its reel or a day has gone by
-- claim_next clears notes and story a day after a job finished; this keeps that sweep cheap on every claim.
create index jobs_words_text on public.jobs (finished_at) where notes is not null or story is not null;

-- Words about the picks, never a picture: an object of at most 256 kB as Postgres prints it (a space after each : and ,,
-- so a little longer than JSON.stringify's), with 1 to max_items items. It is stored as sent; the engine keeps only the
-- fields it knows again before the writer reads it.
-- The job's items stay empty: it sends no files, and create_job's spend estimate is then the story alone (items x
-- est_usd_per_item + est_usd_story). The one stand-in item create_job needs to pass its own checks adds one item's
-- estimate to the cap check at the tap only.
create function public.create_words_job(day date, kind text, genre text, notes jsonb) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  cnt int := case when jsonb_typeof(create_words_job.notes -> 'items') = 'array'
                  then jsonb_array_length(create_words_job.notes -> 'items') end;
  j public.jobs;
begin
  -- The two genres the phone can cut.
  if create_words_job.genre is null or create_words_job.genre not in ('recap', 'roast') then raise exception 'bad_genre'; end if;
  if jsonb_typeof(create_words_job.notes) is distinct from 'object' or octet_length(create_words_job.notes::text) > 262144
     or coalesce(cnt, 0) = 0 then
    raise exception 'bad_notes';
  end if;
  -- Apart from the check above: items is an array by now.
  if exists (select 1 from jsonb_array_elements(create_words_job.notes -> 'items') x where jsonb_typeof(x) <> 'object') then
    raise exception 'bad_notes';
  end if;
  if cnt > (select (k.value)::int from public.settings k where k.key = 'max_items') then raise exception 'too_many_items'; end if;
  j := public.create_job(create_words_job.day, create_words_job.kind, create_words_job.genre,
                         jsonb_build_array(jsonb_build_object('n', 1, 'ext', 'jpg', 'kind', 'photo', 'taken_at', now(), 'bytes', 1)));
  -- Queued at once: there is nothing to upload. The stamp_queued trigger sets queued_at.
  update public.jobs set way = 'words', notes = create_words_job.notes, items = '[]', status = 'queued'
  where id = j.id
  returning * into j;
  return j;
end $$;

-- 2. The queue. As claim_job in 20261204000000_testflight.sql, for the ways the worker asks for.
create function public.claim_next(worker text, ways text[]) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  -- A job whose worker vanished on its second try is failed, not handed out forever (any way: whoever asks, it is done).
  update public.jobs set status = 'failed', error = 'timed out', finished_at = now()
  where id in (
    select id from public.jobs
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 2
    for update skip locked
  );

  -- A words job's notes and story are words about someone's day: they go a day after it finished, done or not
  -- (privacy.md). There is no scheduler; the worker claims every second.
  update public.jobs set notes = null, story = null
  where id in (
    select id from public.jobs
    where (notes is not null or story is not null) and finished_at < now() - interval '1 day'
    for update skip locked
  );

  -- Oldest first; id breaks a tie so job_position can count the same order.
  update public.jobs set status = 'running', attempts = attempts + 1, worker = claim_next.worker, claimed_at = now(), stage = null
  where id = (
    select id from public.jobs
    where way = any(claim_next.ways)
      and (status = 'queued' or (status = 'running' and claimed_at < now() - interval '10 minutes' and attempts < 2))
    order by created_at, id
    limit 1
    for update skip locked
  )
  returning * into j;
  return j;
end $$;

-- The worker on the Dell today calls this and cannot make a words job: it now gets only 'server' ones.
-- create or replace keeps the first migration's grant (service role only).
create or replace function public.claim_job(worker text) returns public.jobs
language plpgsql security definer set search_path = '' as $$
begin
  return public.claim_next(claim_job.worker, array['server']);
end $$;

-- Service role only. ok: the story is kept for the phone (it reads its own jobs) and the notes go; reel_id stays null
-- until save_phone_reel. Not ok: finish_job's one retry, then failed.
create function public.finish_words(job uuid, ok boolean, story jsonb default null, error text default null,
                                    usd numeric default null, report jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = finish_words.job and status = 'running' and way = 'words' for update;
  if not found then raise exception 'not_running'; end if;
  if not finish_words.ok then
    perform public.finish_job(finish_words.job, false, null, finish_words.error, finish_words.usd, finish_words.report);
    return;
  end if;
  if jsonb_typeof(finish_words.story) is distinct from 'object' then raise exception 'bad_story'; end if;
  update public.jobs set status = 'done', story = finish_words.story, notes = null, stage = null, error = null,
    finished_at = now(), usd = coalesce(jobs.usd, 0) + coalesce(finish_words.usd, 0), report = finish_words.report
  where id = j.id;
end $$;

-- 3. Reels made on the phone.
alter table public.reels
  add column way text not null default 'server' check (way in ('server', 'words', 'phone')),
  add column engine text, -- the engine's git sha (the Dell's, or the one the phone's bundle was built from)
  add column writer text, -- who wrote the story: the Dell's writer, the phone's, or the line bank
  add column local boolean not null default false, -- true: the video is only on the author's phone, the keys name nothing yet
  add constraint posted_is_stored check (posted_at is null or not local);

-- As in 20261201000000_init.sql, and never a local reel (the check above already keeps one from being posted).
drop policy "author, or friends once posted" on public.reels;
create policy "author, or friends once posted" on public.reels for select to authenticated using (
  user_id = (select auth.uid())
  or (posted_at is not null and not local and hidden_at is null
      and user_id in (select private.friend_ids((select auth.uid())))
      and not private.blocked_pair((select auth.uid()), user_id))
);

-- The columns as the first migration's r.* expanded them, then the two new ones (a view only gains columns at the end).
create or replace view public.reel_cards with (security_invoker = true) as
select r.id, r.user_id, r.day, r.kind, r.genre, r.variant, r.title, r.seconds, r.video_key, r.poster_key, r.music_credit,
  r.posted_at, r.hidden_at, r.created_at,
  (select count(*) from public.likes l where l.reel_id = r.id)::int as like_count,
  exists (select 1 from public.likes l where l.reel_id = r.id and l.user_id = (select auth.uid())) as liked_by_me,
  (select count(*) from public.comments c where c.reel_id = r.id)::int as comment_count,
  r.way, r.local
from public.reels r;

-- As in 20261201000000_init.sql, and the reel says which way it was made and by what (reel: {..., engine, writer}). Its
-- files are in the bucket, so a remake of a local reel is local no longer.
-- create or replace keeps the first migration's grant (service role only).
create or replace function public.finish_job(job uuid, ok boolean, reel jsonb default null, error text default null,
                                             usd numeric default null, report jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
  rkind text;
  rid uuid;
begin
  select * into j from public.jobs where id = finish_job.job and status = 'running' for update;
  if not found then raise exception 'not_running'; end if;

  if finish_job.ok then
    -- A remake replaces the day's reel: the daily one if there is one, else the first.
    rkind := case when j.kind <> 'remake' then j.kind else coalesce(
      (select r.kind from public.reels r where r.user_id = j.user_id and r.day = j.day order by r.kind = 'daily' desc limit 1),
      'daily') end;
    -- On a remake posted_at, hidden_at, likes and comments stay with the day's reel.
    insert into public.reels as r (id, user_id, day, kind, genre, variant, title, seconds, video_key, poster_key, music_credit,
                                   way, engine, writer)
    values (coalesce((finish_job.reel->>'id')::uuid, gen_random_uuid()), j.user_id, j.day, rkind,
            coalesce(finish_job.reel->>'genre', j.genre), finish_job.reel->>'variant', finish_job.reel->>'title',
            (finish_job.reel->>'seconds')::numeric, finish_job.reel->>'video_key', finish_job.reel->>'poster_key',
            finish_job.reel->>'music_credit', j.way, finish_job.reel->>'engine', finish_job.reel->>'writer')
    on conflict (user_id, day, kind) do update set
      genre = excluded.genre, variant = excluded.variant, title = excluded.title, seconds = excluded.seconds,
      video_key = excluded.video_key, poster_key = excluded.poster_key, music_credit = excluded.music_credit,
      way = excluded.way, engine = excluded.engine, writer = excluded.writer, local = false
    returning r.id into rid;
    update public.jobs set status = 'done', reel_id = rid, stage = null, error = null, finished_at = now(),
      usd = coalesce(jobs.usd, 0) + coalesce(finish_job.usd, 0), report = finish_job.report
    where id = j.id;
  else
    -- One retry, then failed for good. Money spent on a failed try still counts toward the daily cap.
    update public.jobs set
      status = case when j.attempts < 2 then 'queued' else 'failed' end,
      finished_at = case when j.attempts < 2 then null else now() end,
      error = finish_job.error, worker = null, claimed_at = null,
      usd = coalesce(jobs.usd, 0) + coalesce(finish_job.usd, 0), report = finish_job.report
    where id = j.id;
  end if;
end $$;

-- A reel the phone made, either way, kept as finish_job keeps the Dell's: create_job's day rule, a remake lands on the
-- day's reel (its id, posted_at, likes and comments stay), the streak counts it. A new one is local, with keys named after
-- its id for when it goes up. A remake of a posted reel stays posted and is not local: the app uploads it at once. With
-- `job`, the caller's finished words job whose story it used: its story goes. Title and music credit are what friends
-- read, so they are held to the caption rules (private.check_caption in 20261209000400_own_reel.sql).
-- use_column: on conflict (user_id, day, kind) names columns, not the parameters of the same names (which are always
-- written save_phone_reel.<name> here).
create function public.save_phone_reel(day date, kind text, genre text, title text, seconds numeric, music_credit text,
                                       way text, engine text, writer text, job uuid default null) returns public.reels
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  dev boolean := coalesce((select p.dev from public.profile_private p where p.id = me), false);
  rid uuid := gen_random_uuid();
  rkind text;
  r public.reels;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if save_phone_reel.way is null or save_phone_reel.way not in ('words', 'phone') then raise exception 'bad_way'; end if;
  if save_phone_reel.kind is null or save_phone_reel.kind not in ('daily', 'first', 'remake') then raise exception 'bad_kind'; end if;
  if save_phone_reel.genre is null or save_phone_reel.genre not in ('recap', 'roast') then raise exception 'bad_genre'; end if;
  if save_phone_reel.day is null
     or save_phone_reel.day not between private.today(me) - (case when dev then 6 else 1 end) and private.today(me) then
    raise exception 'bad_day';
  end if;
  if save_phone_reel.seconds is null or save_phone_reel.seconds <= 0 or save_phone_reel.seconds > 300 then
    raise exception 'bad_seconds';
  end if;
  if char_length(save_phone_reel.title) > 100 or char_length(save_phone_reel.music_credit) > 300
     or char_length(save_phone_reel.engine) > 64 or char_length(save_phone_reel.writer) > 64 then
    raise exception 'too_long';
  end if;
  if private.has_blocked_word(save_phone_reel.title) or private.has_blocked_word(save_phone_reel.music_credit) then
    raise exception 'blocked_word';
  end if;
  if save_phone_reel.job is not null and not exists (
    select 1 from public.jobs j
    where j.id = save_phone_reel.job and j.user_id = me and j.way = 'words' and j.status = 'done' and j.day = save_phone_reel.day
  ) then
    raise exception 'not_found';
  end if;

  rkind := case when save_phone_reel.kind <> 'remake' then save_phone_reel.kind else coalesce(
    (select r2.kind from public.reels r2 where r2.user_id = me and r2.day = save_phone_reel.day order by r2.kind = 'daily' desc limit 1),
    'daily') end;
  -- A remake keeps the day's keys: they are the author's (reels/{uid}/...), and an upload then replaces the old files.
  insert into public.reels as x (id, user_id, day, kind, genre, title, seconds, video_key, poster_key, music_credit,
                                 way, engine, writer, local)
  values (rid, me, save_phone_reel.day, rkind, save_phone_reel.genre, save_phone_reel.title, save_phone_reel.seconds,
          format('reels/%s/%s.mp4', me, rid), format('reels/%s/%s.jpg', me, rid), save_phone_reel.music_credit,
          save_phone_reel.way, save_phone_reel.engine, save_phone_reel.writer, true)
  on conflict (user_id, day, kind) do update set
    genre = excluded.genre, variant = null, title = excluded.title, seconds = excluded.seconds,
    music_credit = excluded.music_credit, way = excluded.way, engine = excluded.engine, writer = excluded.writer,
    local = x.posted_at is null
  returning * into r;

  if save_phone_reel.job is not null then
    update public.jobs set reel_id = r.id, story = null where id = save_phone_reel.job;
  end if;
  return r;
end $$;

-- The app calls this once both of the reel's files are up (POST /media/reel-upload), before it posts the reel.
create function public.reel_stored(reel uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.reels set local = false where id = reel_stored.reel and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
end $$;

-- 4. The voice relay (functions/voice). Fish bills by UTF-8 byte of text, so that is what is counted, per person and for
-- everyone together, in UTC days. 8000 bytes is about 15 roasts; 400 000 is $6 a day at s2.1-pro's $15 a million.
create table public.voice_use (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  bytes bigint not null,
  primary key (user_id, day)
);
alter table public.voice_use enable row level security; -- no policies: only voice_spend and the service role
revoke all on public.voice_use from anon, authenticated;
grant select, insert, update, delete on public.voice_use to service_role;

insert into public.settings (key, value) values ('voice_bytes_per_user', '8000'), ('voice_bytes_per_day', '400000');

-- Service role only (functions/voice, before it calls Fish): true and counted, or false when either cap would be passed
-- (nothing counted), or for someone with no profile.
create function public.voice_spend(uid uuid, bytes int) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'UTC')::date;
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
begin
  if voice_spend.bytes is null or voice_spend.bytes < 1
     or not exists (select 1 from public.profiles p where p.id = voice_spend.uid) then
    return false;
  end if;
  -- ponytail: one global lock so two lines at once cannot both pass the caps; per-user locks if this ever queues up.
  perform pg_advisory_xact_lock(hashtext('public.voice_spend'));
  if coalesce((select v.bytes from public.voice_use v where v.user_id = voice_spend.uid and v.day = d), 0) + voice_spend.bytes
       > (s->>'voice_bytes_per_user')::bigint
     or coalesce((select sum(v.bytes) from public.voice_use v where v.day = d), 0) + voice_spend.bytes
       > (s->>'voice_bytes_per_day')::bigint then
    return false;
  end if;
  insert into public.voice_use as v (user_id, day, bytes) values (voice_spend.uid, d, voice_spend.bytes)
  on conflict (user_id, day) do update set bytes = v.bytes + excluded.bytes;
  return true;
end $$;

-- Supabase grants execute on new functions to everyone by default, so start from nothing.
revoke execute on function public.create_words_job(date, text, text, jsonb), public.claim_next(text, text[]),
  public.finish_words(uuid, boolean, jsonb, text, numeric, jsonb),
  public.save_phone_reel(date, text, text, text, numeric, text, text, text, text, uuid), public.reel_stored(uuid),
  public.voice_spend(uuid, int)
  from public, anon, authenticated, service_role;
grant execute on function public.create_words_job(date, text, text, jsonb),
  public.save_phone_reel(date, text, text, text, numeric, text, text, text, text, uuid), public.reel_stored(uuid)
  to authenticated;
grant execute on function public.claim_next(text, text[]), public.finish_words(uuid, boolean, jsonb, text, numeric, jsonb),
  public.voice_spend(uuid, int)
  to service_role;
