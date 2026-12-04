-- The TestFlight build: learn how real camera rolls behave, and run two jobs at once on the worker.
-- 1. jobs.phone: the phone's own report of a make, written through job_phone_report.
-- 2. job_position: where a queued job stands in line, for the app's "3 ahead of you".
-- 3. claim_job: never waits on another claim, so several workers (or WORKER_JOBS slots) can claim at once.
-- 4. The daily cap goes from $10 to $25.

-- { v: 1, app, total_ms, error, items: [{ kind, ext, seconds, w, h, bytes_in, outcome, why, export, upload_ms }] }, one
-- item per photo or video the phone considered, the skipped ones too. No names, no asset ids.
-- The table-wide grants already cover a new column: "read own" lets the app read its own jobs' phone, and jobs has no
-- write policy, so the app writes it only through job_phone_report.
alter table public.jobs add column phone jsonb;

-- The app sends this when a make ends, any way it ends, so it may land in any status, even after the worker is done.
-- ponytail: 32 kB of text is about 150 items; raise it if a real roll's report ever comes close.
create function public.job_phone_report(job uuid, report jsonb) returns void
language plpgsql security definer set search_path = '' as $$
begin
  -- Measured as Postgres prints it, with a space after each : and , (a little longer than JSON.stringify's).
  if jsonb_typeof(job_phone_report.report) is distinct from 'object'
     or octet_length(job_phone_report.report::text) > 32768 then
    raise exception 'bad_report';
  end if;
  update public.jobs set phone = job_phone_report.report
  where id = job_phone_report.job and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
end $$;

-- How many queued jobs claim_job hands out before this one: 0 when it is next, and for any job not queued.
-- Same order as claim_job. Definer so it can count other people's jobs; it gives away only the count.
create function public.job_position(job uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = job_position.job and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
  if j.status <> 'queued' then return 0; end if;
  return (select count(*)::int from public.jobs q
          where q.status = 'queued' and (q.created_at, q.id) < (j.created_at, j.id));
end $$;

-- The pick already skipped locked rows, so two claims never got the same job, but the clean-up before it waited on any
-- row another claim or a finish_job held. Both skip now: a locked row is the other transaction's to settle.
-- The pick also checks attempts itself, so a stale second try the clean-up skipped is never handed out a third time.
-- create or replace keeps the first migration's grant (service role only).
create or replace function public.claim_job(worker text) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  -- A job whose worker vanished on its second try is failed, not handed out forever.
  update public.jobs set status = 'failed', error = 'timed out', finished_at = now()
  where id in (
    select id from public.jobs
    where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 2
    for update skip locked
  );

  -- Oldest first; id breaks a tie so job_position can count the same order.
  update public.jobs set status = 'running', attempts = attempts + 1, worker = claim_job.worker, claimed_at = now(), stage = null
  where id = (
    select id from public.jobs
    where status = 'queued' or (status = 'running' and claimed_at < now() - interval '10 minutes' and attempts < 2)
    order by created_at, id
    limit 1
    for update skip locked
  )
  returning * into j;
  return j;
end $$;

-- Signed-in users only, like the other app RPCs (Supabase grants execute on new functions to everyone by default).
revoke execute on function public.job_phone_report(uuid, jsonb), public.job_position(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.job_phone_report(uuid, jsonb), public.job_position(uuid) to authenticated;

update public.settings set value = '25' where key = 'daily_usd_cap';
