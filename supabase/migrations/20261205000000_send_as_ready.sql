-- A job the phone sends item by item, each the moment its export is done, instead of after the last one (the app's
-- PIPELINE_UPLOADS). Additive only: create_job, queue_job, POST /media/upload-urls and every limit stay exactly as they
-- were, because builds already on phones keep calling them.
-- 1. open_job: create_job at the tap, before any item is exported. Each item's bytes is then the most it may be (its
--    ceiling, at most 150 MB like any item) and its ext a guess, so create_job's checks, per-day limits, daily cap and
--    spend estimate all apply as they are, counted on the declared items.
-- 2. sign_item: what POST /media/upload-url asks before it signs one item's PUT. It writes the real ext and size into
--    jobs.items.
-- 3. seal_job: keeps the signed items only (the estimate then counts those, as create_job would have) and queues the
--    job; with none signed it cancels it.
-- A sealed job is an ordinary queued job: claim_job and the worker see nothing new.

-- The n of each item signed so far; null on a job create_job made, which is never signed item by item.
alter table public.jobs add column signed int[];

create function public.open_job(day date, kind text, genre text, items jsonb) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  j := public.create_job(open_job.day, open_job.kind, open_job.genre, open_job.items);
  update public.jobs set signed = '{}' where id = j.id returning * into j;
  return j;
end $$;

-- One item of the caller's open job, before its upload is signed: an n the job declared, an extension of its kind, at
-- most the ceiling declared for it, and all the job's signed items together at most 1.5 GB (the worker's MAX_BYTES in
-- engine/worker/lib.mjs, which refuses a bigger job). Signing an item again (its link ran out) must be the same file.
create function public.sign_item(job uuid, n int, ext text, bytes bigint) returns void
language plpgsql security definer set search_path = '' as $$
declare
  j public.jobs;
  it jsonb;
begin
  -- The row lock makes the phone's signings, which come together, wait their turn, so the running total holds.
  select * into j from public.jobs where id = sign_item.job and user_id = (select auth.uid()) for update;
  if not found or j.status <> 'uploading' then raise exception 'not_uploading'; end if;
  if j.signed is null then raise exception 'not_open'; end if;
  select x into it from jsonb_array_elements(j.items) x where (x->>'n')::int = sign_item.n;
  if it is null or sign_item.bytes is null or sign_item.bytes < 1 or sign_item.ext is null
     or not (sign_item.ext = any(case it->>'kind' when 'photo' then array['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp']
                                                  else array['mov', 'mp4', 'm4v'] end)) then
    raise exception 'bad_item';
  end if;
  if sign_item.n = any(j.signed) then
    if it->>'ext' = sign_item.ext and (it->>'bytes')::bigint = sign_item.bytes then return; end if;
    raise exception 'signed';
  end if;
  if sign_item.bytes > (it->>'bytes')::bigint then raise exception 'too_big'; end if;
  if sign_item.bytes + coalesce((select sum((x->>'bytes')::bigint) from jsonb_array_elements(j.items) x
                                 where (x->>'n')::int = any(j.signed)), 0) > 1500000000 then
    raise exception 'job_too_big';
  end if;
  update public.jobs set
    items = (select jsonb_agg(case when (x->>'n')::int = sign_item.n
                                   then x || jsonb_build_object('ext', sign_item.ext, 'bytes', sign_item.bytes) else x end
                              order by (x->>'n')::int)
             from jsonb_array_elements(j.items) x),
    signed = j.signed || sign_item.n
  where id = j.id;
end $$;

-- The app calls this once every signed item is uploaded: 'queued', or 'canceled' when nothing was signed.
create function public.seal_job(job uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  select * into j from public.jobs where id = seal_job.job and user_id = (select auth.uid()) for update;
  if not found or j.status <> 'uploading' then raise exception 'not_uploading'; end if;
  if j.signed is null then raise exception 'not_open'; end if;
  if cardinality(j.signed) = 0 then
    update public.jobs set status = 'canceled', finished_at = now() where id = j.id;
    return 'canceled';
  end if;
  update public.jobs set
    items = (select jsonb_agg(x order by (x->>'n')::int) from jsonb_array_elements(j.items) x where (x->>'n')::int = any(j.signed)),
    status = 'queued'
  where id = j.id;
  return 'queued';
end $$;

-- Signed-in users only, like the other app RPCs (Supabase grants execute on new functions to everyone by default).
revoke execute on function public.open_job(date, text, text, jsonb), public.sign_item(uuid, int, text, bigint), public.seal_job(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.open_job(date, text, text, jsonb), public.sign_item(uuid, int, text, bigint), public.seal_job(uuid)
  to authenticated;
