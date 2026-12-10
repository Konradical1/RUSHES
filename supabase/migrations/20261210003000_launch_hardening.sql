-- Hardening before the App Store launch.
-- 1. judge_use and judge_spend: the per-person and whole-app daily call caps of the judge function (functions/judge), as
--    voice_use and voice_spend are the voice relay's (20261210000300_three_ways.sql).
-- 2. job_position also fails the caller's running job once its heartbeat has stopped for 10 minutes.
-- 3. create_job's shared daily sum counts an upload only while it is younger than 15 minutes.
-- 4. push_tokens and nudges: nothing but their functions and the service role (the push and contest functions tell
--    the service key by whether it can read push_tokens, so this revoke is what keeps a signed-in user out).
-- Applies the same with 20261205000001_inbox.sql and without it (the live database has not got it): see 3.

-- 1. The judge (functions/judge), counted in calls per UTC day. A first reel's look is up to 8 calls (150 previews, 20 a
-- call); a call is about $0.001 (Haiku 5.5 at $0.10 / $0.50 a million tokens: ~4 000 in, ~1 000 out), so 40 a person
-- is 5 looks and 3000 for everyone is about $3 a day.
create table public.judge_use (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  calls int not null,
  primary key (user_id, day)
);
alter table public.judge_use enable row level security; -- no policies: only judge_spend and the service role
revoke all on public.judge_use from anon, authenticated;
grant select, insert, update, delete on public.judge_use to service_role;

insert into public.settings (key, value) values ('judge_calls_per_user', '40'), ('judge_calls_per_day', '3000');

-- Service role only (functions/judge, before it calls Anthropic): true and counted, or false when either cap is reached
-- (nothing counted), or for someone with no profile.
create function public.judge_spend(uid uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
declare
  d date := (now() at time zone 'UTC')::date;
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
begin
  if not exists (select 1 from public.profiles p where p.id = judge_spend.uid) then return false; end if;
  -- ponytail: one global lock, as voice_spend; per-user locks if this ever queues up.
  perform pg_advisory_xact_lock(hashtext('public.judge_spend'));
  if coalesce((select u.calls from public.judge_use u where u.user_id = judge_spend.uid and u.day = d), 0)
       >= (s->>'judge_calls_per_user')::int
     or coalesce((select sum(u.calls) from public.judge_use u where u.day = d), 0) >= (s->>'judge_calls_per_day')::int then
    return false;
  end if;
  insert into public.judge_use as u (user_id, day, calls) values (judge_spend.uid, d, 1)
  on conflict (user_id, day) do update set calls = u.calls + 1;
  return true;
end $$;

-- 2. As in 20261210000300_three_ways.sql, and a running job whose claimed_at is 10 minutes old is failed too, with the
-- same words: the worker renews claimed_at every minute while it has the job (engine/worker/lib.mjs), so its worker is
-- gone. claim_next would hand it out again only once a worker asks, and with the Dell off nobody does.
-- create or replace keeps its grants.
create or replace function public.job_position(job uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare j public.jobs;
begin
  update public.jobs set status = 'failed', error = 'That took too long. Try again later.', finished_at = now()
  where id = job_position.job and user_id = (select auth.uid())
    and ((status = 'queued' and coalesce(queued_at, created_at) < now() - interval '30 minutes')
         or (status = 'running' and claimed_at < now() - interval '10 minutes'));

  select * into j from public.jobs where id = job_position.job and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
  if j.status <> 'queued' then return 0; end if;
  return (select count(*)::int from public.jobs q
          where q.status = 'queued' and (q.way <> 'words', q.created_at, q.id) < (j.way <> 'words', j.created_at, j.id));
end $$;

-- 3. Everyone together, today in UTC: what jobs cost and the estimate for the ones still to run, as before, but an upload
-- holds its estimate for 15 minutes only: one the app abandoned no longer blocks everyone's reels till the UTC day ends.
-- ponytail: an upload slower than that is uncounted till queue_job (which checks no cap), so the cap can be passed by one
-- job's estimate; count by its last signed item if that ever matters.
-- Plus, on a database with the day inbox, what its notes cost (20261205000001_inbox.sql, whose own copy of this function
-- has the same 15 minutes). plpgsql, so the inbox part is only looked up where the table exists.
create or replace function private.spent_today() returns numeric
language plpgsql stable security definer set search_path = '' as $$
declare
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
  d timestamptz := date_trunc('day', now(), 'UTC');
  total numeric;
begin
  select coalesce(sum(coalesce(j.usd, 0)
           + case when j.status in ('uploading', 'queued', 'running')
                  then jsonb_array_length(j.items) * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric
                  else 0 end), 0)
  into total
  from public.jobs j
  where j.created_at >= d
    and (j.status in ('queued', 'running', 'done', 'failed')
         or (j.status = 'uploading' and j.created_at > now() - interval '15 minutes'));
  if to_regclass('public.inbox') is not null then
    total := total + coalesce((select sum(case when i.usd_at >= d then i.usd
                                               when i.usd is null and i.status in ('signed', 'stored') and i.bound_at >= d
                                                 then (s->>'est_usd_per_item')::numeric
                                               else 0 end)
                               from public.inbox i where i.bound_at >= d or i.usd_at >= d), 0);
  end if;
  return total;
end $$;
revoke execute on function private.spent_today() from public, anon, authenticated, service_role;

-- create_job exactly as in 20261205000001_inbox.sql (20261204000002_dev_limits.sql's but for the sum, which is
-- private.spent_today()), so the live database, which has the older one, gets the 15 minutes too.
-- create or replace keeps its owner and grants.
create or replace function public.create_job(day date, kind text, genre text, items jsonb) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
  cnt int;
  clean jsonb;
  spent numeric;
  j public.jobs;
  dev boolean := coalesce((select p.dev from public.profile_private p where p.id = me), false);
begin
  if not exists (select 1 from public.profile_private where id = me and ai_consent_at is not null) then
    raise exception 'no_consent';
  end if;
  if create_job.kind is null or create_job.kind not in ('daily', 'first', 'remake') then raise exception 'bad_kind'; end if;
  if coalesce(create_job.genre, 'auto') <> 'auto'
     and not exists (select 1 from public.genres g where g.id = create_job.genre and g.public) then
    raise exception 'bad_genre';
  end if;
  -- The user's today, or yesterday for a reel made after midnight. Any other day would dodge the per-day limits.
  -- A dev account goes six days back, to make a past day's reel from its camera roll.
  if create_job.day is null
     or create_job.day not between private.today(me) - (case when dev then 6 else 1 end)
                               and private.today(me) then
    raise exception 'bad_day';
  end if;
  if create_job.kind = 'remake'
     and not exists (select 1 from public.reels r where r.user_id = me and r.day = create_job.day) then
    raise exception 'nothing_to_remake';
  end if;

  -- Items: 1 to max_items, n is 1..N once each, an extension the worker knows, a size the upload URL can sign
  -- (150 MB at most), a time that parses. Only those five fields are kept.
  if jsonb_typeof(create_job.items) is distinct from 'array' or jsonb_array_length(create_job.items) = 0 then
    raise exception 'bad_items';
  end if;
  cnt := jsonb_array_length(create_job.items);
  if cnt > (s->>'max_items')::int then raise exception 'too_many_items'; end if;
  begin
    select jsonb_agg(jsonb_build_object('n', x.n, 'ext', x.ext, 'kind', x.kind, 'taken_at', x.taken_at, 'bytes', x.bytes) order by x.n)
    into clean
    from jsonb_to_recordset(create_job.items) as x(n int, ext text, kind text, taken_at timestamptz, bytes bigint)
    having count(distinct x.n) = cnt and min(x.n) = 1 and max(x.n) = cnt
       and count(*) filter (where x.ext in ('jpg', 'jpeg', 'png', 'heic', 'heif', 'webp', 'mov', 'mp4', 'm4v')
                              and x.kind in ('photo', 'video')
                              and x.bytes between 1 and 157286400
                              and x.taken_at is not null) = cnt;
  exception when data_exception then
    clean := null; -- a value that does not parse, or an item that is not an object
  end;
  if clean is null then raise exception 'bad_items'; end if;

  -- ponytail: one global lock so two quick taps cannot both pass the limits; per-user locks if this ever queues up.
  perform pg_advisory_xact_lock(hashtext('public.create_job'));

  -- A new job replaces the same day's unfinished upload of the same kind (the app quit mid-upload).
  update public.jobs j2 set status = 'canceled', finished_at = now()
  where j2.user_id = me and j2.day = create_job.day and j2.kind = create_job.kind and j2.status = 'uploading';

  -- Per user per day: failed and canceled jobs do not count, so a failure can be made again. A dev account has no
  -- such limit; the daily cap below still holds for it.
  if not dev and (select count(*) from public.jobs j2
      where j2.user_id = me and j2.day = create_job.day and j2.kind = create_job.kind
        and j2.status in ('queued', 'running', 'done'))
     >= (case when create_job.kind = 'remake' then (s->>'remakes_per_day')::int else (s->>'reels_per_day')::int end) then
    raise exception 'user_limit';
  end if;

  -- Everyone together, today in UTC: what finished jobs cost, plus an estimate for the ones still to run and this one,
  -- plus the inbox's notes (private.spent_today). The estimate is items x est_usd_per_item plus est_usd_story.
  spent := private.spent_today();
  if spent + cnt * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric > (s->>'daily_usd_cap')::numeric then
    raise exception 'daily_cap';
  end if;

  insert into public.jobs (user_id, day, kind, genre, items)
  values (me, create_job.day, create_job.kind, coalesce(create_job.genre, 'auto'), clean)
  returning * into j;
  return j;
end $$;

-- 4. The app reads neither table (mobile/src has no from('push_tokens') or from('nudges')): save_push_token,
-- drop_push_token and nudge are its way in, and they run as their owner.
revoke all on public.push_tokens, public.nudges from anon, authenticated;

-- Supabase grants execute on new functions to everyone by default, so start from nothing.
revoke execute on function public.judge_spend(uuid) from public, anon, authenticated, service_role;
grant execute on function public.judge_spend(uuid) to service_role;
