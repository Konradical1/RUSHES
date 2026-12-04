-- Missed days roll up into the next reel, and a dev account can make the reel of an older day.
-- 1. A reel takes up to 24 items: 12 of its day, and 4 more for each missed day before it (pickReel on the phone).
--    The cost estimate in create_job is per item, so the daily cap follows by itself.
-- 2. profile_private.dev: set by hand, never by the app (authenticated may update four other columns only). A dev
--    account may make the reel of any of the last 7 days; everyone else today's or yesterday's, as before.
-- create or replace keeps create_job's owner and grants.

update public.settings set value = '24' where key = 'max_items';

alter table public.profile_private add column dev boolean not null default false;

create or replace function public.create_job(day date, kind text, genre text, items jsonb) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
  cnt int;
  clean jsonb;
  spent numeric;
  j public.jobs;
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
     or create_job.day not between private.today(me) - (case when (select p.dev from public.profile_private p where p.id = me) then 6 else 1 end)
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

  -- Per user per day: failed and canceled jobs do not count, so a failure can be made again.
  if (select count(*) from public.jobs j2
      where j2.user_id = me and j2.day = create_job.day and j2.kind = create_job.kind
        and j2.status in ('queued', 'running', 'done'))
     >= (case when create_job.kind = 'remake' then (s->>'remakes_per_day')::int else (s->>'reels_per_day')::int end) then
    raise exception 'user_limit';
  end if;

  -- Everyone together, today in UTC: what finished jobs cost, plus an estimate for the ones still to run and this one.
  -- The estimate is items x est_usd_per_item plus est_usd_story (the plan and the voice).
  -- Uploads count too: queue_job does not check the cap, so a job left out here could be queued past it.
  -- ponytail: an upload the app abandons for good holds its estimate until the UTC day ends; count only recent
  -- uploads if that ever blocks real jobs.
  select coalesce(sum(coalesce(j2.usd, 0)
           + case when j2.status in ('uploading', 'queued', 'running')
                  then jsonb_array_length(j2.items) * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric
                  else 0 end), 0)
  into spent
  from public.jobs j2
  where j2.status in ('uploading', 'queued', 'running', 'done', 'failed') and j2.created_at >= date_trunc('day', now(), 'UTC');
  if spent + cnt * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric > (s->>'daily_usd_cap')::numeric then
    raise exception 'daily_cap';
  end if;

  insert into public.jobs (user_id, day, kind, genre, items)
  values (me, create_job.day, create_job.kind, coalesce(create_job.genre, 'auto'), clean)
  returning * into j;
  return j;
end $$;
