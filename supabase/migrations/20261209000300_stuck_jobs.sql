-- A make the worker never picks up (the Dell off, asleep or crashed) sat on "waiting its turn" for good, and kept
-- counting toward the day's limit, so its owner could not make another. There is no scheduler, so the check rides on
-- the call the app makes every 2 s while its job is queued: job_position fails the caller's own job once it has
-- waited 30 minutes, with words the app can show as they are. Failed jobs count toward no limit, so Try again works.
-- Only the job its owner is watching: a queue the worker is working through while its people are away is left to it.
-- 1. jobs.queued_at: when the job last went to 'queued' (queue_job, seal_job, or finish_job's second try), kept by a
--    trigger, so the upload before it is not counted as waiting.
-- 2. job_position: as before, after that check.
-- Also: remakes_left, how many remakes of a day the caller has left (the style screen's "1 remake left today.").

alter table public.jobs add column if not exists queued_at timestamptz;
update public.jobs set queued_at = created_at where status = 'queued' and queued_at is null;

create or replace function private.stamp_queued() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.status = 'queued' and (tg_op = 'INSERT' or old.status is distinct from 'queued') then
    new.queued_at := now();
  end if;
  return new;
end $$;
drop trigger if exists stamp_queued on public.jobs;
create trigger stamp_queued before insert or update of status on public.jobs
  for each row execute function private.stamp_queued();

-- No longer stable: it may fail the caller's job first. create or replace keeps it the same function for the app.
create or replace function public.job_position(job uuid) returns int
language plpgsql volatile security definer set search_path = '' as $$
declare j public.jobs;
begin
  update public.jobs set status = 'failed', error = 'That took too long. Try again later.', finished_at = now()
  where id = job_position.job and user_id = (select auth.uid()) and status = 'queued'
    and coalesce(queued_at, created_at) < now() - interval '30 minutes';

  select * into j from public.jobs where id = job_position.job and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
  if j.status <> 'queued' then return 0; end if;
  return (select count(*)::int from public.jobs q
          where q.status = 'queued' and (q.created_at, q.id) < (j.created_at, j.id));
end $$;

-- What create_job's per-day limit leaves the caller for remakes of `day`: the same jobs counted the same way. Null for a
-- dev account, which has no such limit.
create or replace function public.remakes_left(day date) returns int
language plpgsql stable security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if coalesce((select p.dev from public.profile_private p where p.id = me), false) then return null; end if;
  return greatest(0, (select (k.value)::int from public.settings k where k.key = 'remakes_per_day')
    - (select count(*)::int from public.jobs j
       where j.user_id = me and j.day = remakes_left.day and j.kind = 'remake' and j.status in ('queued', 'running', 'done')));
end $$;

revoke execute on function private.stamp_queued() from public, anon, authenticated, service_role;
revoke execute on function public.job_position(uuid), public.remakes_left(date) from public, anon, authenticated, service_role;
grant execute on function public.job_position(uuid), public.remakes_left(date) to authenticated;
