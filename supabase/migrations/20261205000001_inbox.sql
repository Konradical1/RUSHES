-- The day inbox: with the person's yes (profile_private.prepare_at), the phone sends the items of today's pick before the
-- tap, so the worker can check them in and write their notes early and the tap only writes the script and renders.
-- Shipped off: settings.inbox_per_day is 0, and while it is 0 every app call below refuses with inbox_off and the worker's
-- list is empty, so nothing changes for anyone until it is raised. Raise it only once the worker reads jobs.items[].inbox:
-- an older worker fails a job that points at the inbox (it looks for the item under the job's own key).
-- 1. inbox: one row per item sent early. Its object is raw/{user_id}/inbox/{id}, no extension, so the account deletion
--    (raw/{uid}/) and the R2 lifecycle rule on raw/ already cover it. The app reads its own rows; every write goes
--    through the functions below.
-- 2. App: inbox_sign (one item, for POST /media/inbox-url); inbox_slots and inbox_bind (blind 7-day links for the PhotoKit
--    background upload spike, POST /media/inbox-slots); inbox_drop; inbox_note_now (the style screen opened); use_inbox
--    (at the tap, after open_job: an item points at its inbox object instead of being uploaded, no copy).
-- 3. Worker (service role): inbox_todo, inbox_mark, inbox_trash, inbox_gone.
-- 4. private.spent_today(): create_job's daily-cap sum, plus what inbox notes cost (an estimate until they are written).
--    create_job now calls it; with an empty inbox it is the same sum as before.

alter table public.profile_private add column prepare_at timestamptz, add column inbox_wanted_at timestamptz;
-- Set like ai_consent_at: the app writes its own row. inbox_wanted_at is written by inbox_note_now only.
grant update (prepare_at) on public.profile_private to authenticated;

-- inbox_per_day: items a person may send early per day of theirs (0: the inbox is off). inbox_slots: blind links a person
-- may hold unbound at once.
insert into public.settings (key, value) values ('inbox_per_day', '0'), ('inbox_slots', '40');

create table public.inbox (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  -- The next five are null together on a slot not yet bound (inbox_bind), and set together on every other row.
  client_key text check (client_key ~ '^[0-9a-f]{32}$'), -- the phone's own name for the asset
  day date, -- the owner's date it was taken
  kind text check (kind in ('photo', 'video')),
  ext text,
  taken_at timestamptz,
  bytes bigint, -- signed size; on a slot, the size the worker found
  status text not null default 'signed' check (status in ('signed', 'stored', 'noted', 'failed', 'dropped')),
  usd numeric, -- what its notes cost
  usd_at timestamptz, -- when usd was last added: it counts toward that UTC day's cap
  used_at timestamptz, -- when use_inbox last pointed a job at it
  until timestamptz not null, -- when its upload link runs out
  bound_at timestamptz, -- when it entered its day: counts toward the cap from then
  gone_at timestamptz, -- the worker deleted its object
  created_at timestamptz not null default now(),
  unique (user_id, client_key),
  check (num_nulls(client_key, day, kind, ext, taken_at) in (0, 5))
);
create index inbox_status on public.inbox (status, bound_at);

alter table public.inbox enable row level security;
create policy "read own" on public.inbox for select to authenticated using (user_id = (select auth.uid()));
revoke all on public.inbox from anon, authenticated, service_role;
grant select on public.inbox to authenticated, service_role;

-- Everyone together, today in UTC: jobs exactly as create_job summed them, plus what inbox notes cost if it was spent
-- today (usd_at), plus est_usd_per_item for each item that entered its day today and whose notes are still to come.
-- An upload counts for its first 15 minutes only, as in 20261210003000_launch_hardening.sql, which defines this
-- function too (the live database got that one first): or replace, so either order ends with the same sum.
create or replace function private.spent_today() returns numeric
language sql stable security definer set search_path = '' as $$
  with s as (select jsonb_object_agg(key, value) as v, date_trunc('day', now(), 'UTC') as d from public.settings)
  select coalesce((select sum(coalesce(j.usd, 0)
           + case when j.status in ('uploading', 'queued', 'running')
                  then jsonb_array_length(j.items) * (s.v->>'est_usd_per_item')::numeric + (s.v->>'est_usd_story')::numeric
                  else 0 end)
         from public.jobs j
         where j.created_at >= date_trunc('day', now(), 'UTC')
           and (j.status in ('queued', 'running', 'done', 'failed')
                or (j.status = 'uploading' and j.created_at > now() - interval '15 minutes'))), 0)
       + coalesce((select sum(case when i.usd_at >= s.d then i.usd
                                   when i.usd is null and i.status in ('signed', 'stored') and i.bound_at >= s.d
                                     then (s.v->>'est_usd_per_item')::numeric
                                   else 0 end)
         from public.inbox i where i.bound_at >= s.d or i.usd_at >= s.d), 0)
  from s
$$;

-- create_job exactly as in 20261204000002_dev_limits.sql but for the spend sum, which is private.spent_today().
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

-- What every app call checks first: the switch, then both yeses. Returns inbox_per_day.
create function private.inbox_gate(me uuid) returns int
language plpgsql stable security definer set search_path = '' as $$
declare lim int := coalesce((select (k.value)::int from public.settings k where k.key = 'inbox_per_day'), 0);
begin
  if lim <= 0 then raise exception 'inbox_off'; end if;
  if not exists (select 1 from public.profile_private p where p.id = me and p.ai_consent_at is not null) then raise exception 'no_consent'; end if;
  if not exists (select 1 from public.profile_private p where p.id = me and p.prepare_at is not null) then raise exception 'no_prepare'; end if;
  return lim;
end $$;

-- An item entering its day (inbox_sign, inbox_bind): taken today or yesterday in the owner's zone, under inbox_per_day
-- for that day (dropped items too: a drop gives no count back), and the daily cap with its notes' estimate on top.
-- Returns the day.
-- The caller holds the create_job lock, so two at once cannot both pass the count or the cap.
create function private.inbox_admit(me uuid, lim int, taken_at timestamptz) returns date
language plpgsql stable security definer set search_path = '' as $$
declare d date := (inbox_admit.taken_at at time zone (select p.tz from public.profile_private p where p.id = me))::date;
begin
  if d is null or d not between private.today(me) - 1 and private.today(me) then raise exception 'bad_day'; end if;
  if (select count(*) from public.inbox i where i.user_id = me and i.day = d) >= lim then
    raise exception 'inbox_full';
  end if;
  if private.spent_today() + (select (k.value)::numeric from public.settings k where k.key = 'est_usd_per_item')
     > (select (k.value)::numeric from public.settings k where k.key = 'daily_usd_cap') then
    raise exception 'daily_cap';
  end if;
  return d;
end $$;

-- One item the app sends early, before POST /media/inbox-url signs its PUT (an hour). Returns its row: status 'signed'
-- means send it; 'stored' or 'noted' means the server has it already. Signing the same client_key again while it is
-- still 'signed' (its link ran out, or a new export came out another size) gives the same row with the new ext and
-- bytes; it must be the same kind and time.
create function public.inbox_sign(client_key text, kind text, ext text, bytes bigint, taken_at timestamptz) returns public.inbox
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  lim int := private.inbox_gate(me);
  it public.inbox;
begin
  if inbox_sign.client_key is null or inbox_sign.client_key !~ '^[0-9a-f]{32}$' or inbox_sign.taken_at is null
     or inbox_sign.bytes is null or inbox_sign.bytes < 1
     or not coalesce(inbox_sign.ext = any(case inbox_sign.kind when 'photo' then array['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp']
                                                               when 'video' then array['mov', 'mp4', 'm4v'] end), false) then
    raise exception 'bad_item';
  end if;
  if inbox_sign.bytes > 157286400 then raise exception 'too_big'; end if;
  perform pg_advisory_xact_lock(hashtext('public.create_job'));
  select * into it from public.inbox i where i.user_id = me and i.client_key = inbox_sign.client_key;
  if found then
    if it.status in ('failed', 'dropped') then raise exception '%', it.status; end if;
    if it.status <> 'signed' then return it; end if;
    if it.kind <> inbox_sign.kind or it.taken_at <> inbox_sign.taken_at then raise exception 'signed'; end if;
    update public.inbox i set ext = inbox_sign.ext, bytes = inbox_sign.bytes, until = now() + interval '1 hour'
    where i.id = it.id returning * into it;
    return it;
  end if;
  insert into public.inbox (user_id, client_key, day, kind, ext, taken_at, bytes, until, bound_at)
  values (me, inbox_sign.client_key, private.inbox_admit(me, lim, inbox_sign.taken_at), inbox_sign.kind, inbox_sign.ext,
          inbox_sign.taken_at, inbox_sign.bytes, now() + interval '1 hour', now())
  returning * into it;
  return it;
end $$;

-- Blind slots for the background upload spike: tops the caller's unbound, unexpired slots up to settings.inbox_slots and
-- returns the new ones (none when full). Each is a row with nothing but an id and until (7 days, R2's longest link).
-- A dropped slot still counts till its link runs out: the link still works.
create function public.inbox_slots() returns setof public.inbox
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  perform private.inbox_gate(me);
  perform pg_advisory_xact_lock(hashtext('public.create_job'));
  return query
  insert into public.inbox (user_id, until)
  select me, now() + interval '7 days'
  from generate_series(1, (select (k.value)::int from public.settings k where k.key = 'inbox_slots')
                          - (select count(*)::int from public.inbox i
                             where i.user_id = me and i.kind is null and i.until > now()))
  returning *;
end $$;

-- A slot the extension sent an asset to becomes that item: held to its kind and the same day, count and cap as
-- inbox_sign. Binding it again to the same client_key gives the row back; another one is 'signed', and so is a
-- client_key already in the inbox. The worker then looks for its object like any signed item.
create function public.inbox_bind(id uuid, client_key text, kind text, ext text, taken_at timestamptz) returns public.inbox
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  lim int := private.inbox_gate(me);
  it public.inbox;
begin
  if inbox_bind.client_key is null or inbox_bind.client_key !~ '^[0-9a-f]{32}$' or inbox_bind.taken_at is null
     or not coalesce(inbox_bind.ext = any(case inbox_bind.kind when 'photo' then array['jpg', 'jpeg', 'png', 'heic', 'heif', 'webp']
                                                               when 'video' then array['mov', 'mp4', 'm4v'] end), false) then
    raise exception 'bad_item';
  end if;
  perform pg_advisory_xact_lock(hashtext('public.create_job'));
  select * into it from public.inbox i where i.id = inbox_bind.id and i.user_id = me;
  if not found or it.status = 'dropped' then raise exception 'not_found'; end if;
  if it.kind is not null then
    if it.client_key = inbox_bind.client_key then return it; end if;
    raise exception 'signed';
  end if;
  if exists (select 1 from public.inbox i where i.user_id = me and i.client_key = inbox_bind.client_key) then
    raise exception 'signed';
  end if;
  update public.inbox i set client_key = inbox_bind.client_key, day = private.inbox_admit(me, lim, inbox_bind.taken_at),
    kind = inbox_bind.kind, ext = inbox_bind.ext, taken_at = inbox_bind.taken_at, bound_at = now()
  where i.id = it.id returning * into it;
  return it;
end $$;

-- Takes the caller's items out (null: all of them, as when the yes is taken back). Never used again; the worker deletes
-- their objects. Works with the inbox off too: it only removes. Returns how many it took out.
create function public.inbox_drop(ids uuid[]) returns int
language sql security definer set search_path = '' as $$
  with d as (
    update public.inbox i set status = 'dropped'
    where i.user_id = (select auth.uid()) and i.status <> 'dropped' and (inbox_drop.ids is null or i.id = any(inbox_drop.ids))
    returning 1
  )
  select count(*)::int from d
$$;

-- The style screen opened: the tap is near, so the worker takes this person's items first (inbox_todo's wanted_at).
-- Returns how many of the caller's items still wait for their object or their notes.
create function public.inbox_note_now() returns int
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  perform private.inbox_gate(me);
  update public.profile_private set inbox_wanted_at = now() where id = me;
  return (select count(*)::int from public.inbox i where i.user_id = me and i.kind is not null and i.status in ('signed', 'stored'));
end $$;

-- At the tap, after open_job: refs [{n, inbox}] point items of the caller's open job at inbox objects the server holds
-- (stored or noted), instead of uploading them. Each such item takes the inbox row's ext, bytes and taken_at and an
-- `inbox` field (the row's id), and counts as signed, so seal_job keeps it and the job's 1.5 GB holds as with sign_item.
-- A ref that cannot be used (not the caller's, not there yet, another kind, n not declared or already signed by an
-- upload, over 1.5 GB) is skipped: the phone uploads that one as usual. Returns the n now pointing at the inbox, those
-- pointed by an earlier call included (its reply was lost).
create function public.use_inbox(job uuid, refs jsonb) returns int[]
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  j public.jobs;
  r record;
  item jsonb;
  it public.inbox;
  done int[] := '{}';
begin
  perform private.inbox_gate(me);
  select * into j from public.jobs where id = use_inbox.job and user_id = me for update;
  if not found or j.status <> 'uploading' then raise exception 'not_uploading'; end if;
  if j.signed is null then raise exception 'not_open'; end if;
  if jsonb_typeof(use_inbox.refs) is distinct from 'array' then raise exception 'bad_items'; end if;
  for r in select x.n, x.inbox from jsonb_to_recordset(use_inbox.refs) as x(n int, inbox uuid) loop
    item := (select x from jsonb_array_elements(j.items) x where (x->>'n')::int = r.n);
    continue when item is null;
    if r.n = any(j.signed) then
      if item->>'inbox' = r.inbox::text then done := done || r.n; end if;
      continue;
    end if;
    -- A write, not only a lock: inbox_trash skips a row this job is taking, sees used_at on one this job took while
    -- its statement ran (a lock alone is not rechecked), and one it took first is no longer stored here.
    update public.inbox i set used_at = now() where i.id = r.inbox and i.user_id = me and i.status in ('stored', 'noted')
    returning * into it;
    continue when not found or it.kind <> item->>'kind'
      or it.bytes + coalesce((select sum((x->>'bytes')::bigint) from jsonb_array_elements(j.items) x
                              where (x->>'n')::int = any(j.signed)), 0) > 1500000000;
    j.items := (select jsonb_agg(case when (x->>'n')::int = r.n
                                      then x || jsonb_build_object('ext', it.ext, 'bytes', it.bytes, 'taken_at', it.taken_at, 'inbox', it.id)
                                      else x end order by (x->>'n')::int)
                from jsonb_array_elements(j.items) x);
    j.signed := j.signed || r.n;
    done := done || r.n;
  end loop;
  update public.jobs set items = j.items, signed = j.signed where id = j.id;
  return done;
end $$;

-- The worker's list: items whose object it should look for (signed: HEAD the key, then inbox_mark 'stored') or whose
-- notes it should write (stored), people who opened the style screen first (wanted_at, newest first), then oldest first.
-- Empty while inbox_per_day is 0, and for anyone who took back either yes. A signed item whose link ran out over an hour
-- ago never came: it is failed here, and the tap uploads it as usual.
create function public.inbox_todo(max int default 100)
returns table (id uuid, user_id uuid, key text, status text, kind text, ext text, taken_at timestamptz, bytes bigint,
               wanted_at timestamptz)
language plpgsql security definer set search_path = '' as $$
begin
  update public.inbox i set status = 'failed'
  where i.status = 'signed' and i.kind is not null and i.until < now() - interval '1 hour';
  return query
  select i.id, i.user_id, format('raw/%s/inbox/%s', i.user_id, i.id), i.status, i.kind, i.ext, i.taken_at, i.bytes,
         p.inbox_wanted_at
  from public.inbox i join public.profile_private p on p.id = i.user_id
  where i.status in ('signed', 'stored') and i.kind is not null and p.ai_consent_at is not null and p.prepare_at is not null
    and coalesce((select (k.value)::int from public.settings k where k.key = 'inbox_per_day'), 0) > 0
  order by p.inbox_wanted_at desc nulls last, i.bound_at, i.id
  limit least(greatest(coalesce(inbox_todo.max, 100), 1), 500);
end $$;

-- The worker's word on one item. 'stored': a HEAD found its object, bytes the size R2 gave (over 150 MB, or not the size
-- signed, makes it 'failed' instead). 'noted': its notes are written. 'failed': they cannot be. A step that does not
-- follow (a dropped item, one already noted) leaves the status alone. usd, when given, always adds to what the item
-- cost, so money spent on an item dropped meanwhile still counts. Returns the status after.
create function public.inbox_mark(id uuid, status text, bytes bigint default null, usd numeric default null) returns text
language plpgsql security definer set search_path = '' as $$
declare
  it public.inbox;
  s text;
begin
  if inbox_mark.status is null or inbox_mark.status not in ('stored', 'noted', 'failed') then raise exception 'bad_status'; end if;
  select * into it from public.inbox i where i.id = inbox_mark.id for update;
  if not found then raise exception 'not_found'; end if;
  s := case
    when inbox_mark.status = 'stored' and it.status = 'signed' and it.kind is not null then
      case when inbox_mark.bytes between 1 and 157286400 and inbox_mark.bytes = coalesce(it.bytes, inbox_mark.bytes)
           then 'stored' else 'failed' end
    when inbox_mark.status = 'noted' and it.status = 'stored' then 'noted'
    when inbox_mark.status = 'failed' and it.status in ('signed', 'stored') then 'failed'
    else it.status end;
  update public.inbox i set
    status = s,
    bytes = case when it.status = 'signed' and s in ('stored', 'failed') and inbox_mark.bytes is not null then inbox_mark.bytes else i.bytes end,
    usd = case when inbox_mark.usd is null then i.usd else coalesce(i.usd, 0) + inbox_mark.usd end,
    usd_at = case when inbox_mark.usd is null then i.usd_at else now() end
  where i.id = it.id;
  return s;
end $$;

-- What the worker deletes: items taken out, items past the end of their day plus 3 hours (the owner's zone), and slots
-- never bound whose link ran out; never one a job queued or running, or uploading for less than a day, points at. Every row returned is
-- 'dropped' from here on (use_inbox no longer takes it): delete its object, then pass its id to inbox_gone. Rows a
-- worker got but never passed on come back next time.
create function public.inbox_trash(max int default 100) returns table (id uuid, key text)
language sql security definer set search_path = '' as $$
  update public.inbox i set status = 'dropped'
  where i.id in (
    select x.id from public.inbox x join public.profile_private p on p.id = x.user_id
    where x.gone_at is null
      and (x.status = 'dropped'
           or (x.kind is null and x.until < now())
           or ((x.day + 1)::timestamp at time zone p.tz) + interval '3 hours' < now())
      -- A job still uploading a day on is one the app abandoned: it holds nothing. A queued one waits for a worker, however long.
      and not exists (select 1 from public.jobs j
                      where j.user_id = x.user_id and j.status in ('uploading', 'queued', 'running')
                        and (j.status <> 'uploading' or j.created_at > now() - interval '1 day')
                        and j.items @> jsonb_build_array(jsonb_build_object('inbox', x.id)))
      -- A job that took it this past hour may have committed after this statement's snapshot, which then misses it.
      and (x.used_at is null or x.used_at < now() - interval '1 hour')
    order by x.created_at
    limit least(greatest(coalesce(inbox_trash.max, 100), 1), 1000)
    for update of x skip locked
  )
  returning i.id, format('raw/%s/inbox/%s', i.user_id, i.id)
$$;

-- The worker deleted these objects. Their rows stay till 3 days after their link ran out and their notes were paid, so
-- what they cost still counts toward the cap of the UTC day it was spent, a drop gives back neither the day's count
-- (inbox_admit can take an item up to 2 days after it entered) nor a slot whose link still works; then they go.
-- Returns how many it marked.
create function public.inbox_gone(ids uuid[]) returns int
language plpgsql security definer set search_path = '' as $$
declare n int;
begin
  update public.inbox i set gone_at = now() where i.id = any(inbox_gone.ids) and i.status = 'dropped' and i.gone_at is null;
  get diagnostics n = row_count;
  delete from public.inbox i where i.gone_at is not null and greatest(i.until, i.usd_at) < now() - interval '3 days';
  return n;
end $$;

-- Signed-in users get the app's calls, the worker its own; the private helpers only run inside them.
revoke execute on function private.spent_today(), private.inbox_gate(uuid), private.inbox_admit(uuid, int, timestamptz),
  public.inbox_sign(text, text, text, bigint, timestamptz), public.inbox_slots(),
  public.inbox_bind(uuid, text, text, text, timestamptz), public.inbox_drop(uuid[]), public.inbox_note_now(),
  public.use_inbox(uuid, jsonb), public.inbox_todo(int), public.inbox_mark(uuid, text, bigint, numeric),
  public.inbox_trash(int), public.inbox_gone(uuid[])
  from public, anon, authenticated, service_role;
grant execute on function public.inbox_sign(text, text, text, bigint, timestamptz), public.inbox_slots(),
  public.inbox_bind(uuid, text, text, text, timestamptz), public.inbox_drop(uuid[]), public.inbox_note_now(),
  public.use_inbox(uuid, jsonb)
  to authenticated;
grant execute on function public.inbox_todo(int), public.inbox_mark(uuid, text, bigint, numeric), public.inbox_trash(int),
  public.inbox_gone(uuid[])
  to service_role;
