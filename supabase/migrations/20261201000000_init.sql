-- RUSHES database. The contract is docs/superpowers/specs/2026-12-01-rushes-real-backend-design.md, sections 3 and 7.
-- Every table has RLS on. Helpers that read past RLS live in `private`, which the API does not expose.

create extension if not exists citext with schema extensions;
create schema if not exists private;

-- Tables

create table public.profiles (
  id uuid primary key references auth.users on delete cascade,
  -- Stored lowercase. The cast to text keeps the check case-sensitive (citext's own ~ ignores case).
  username extensions.citext not null unique check (username::text ~ '^[a-z0-9._]{3,20}$'),
  color text not null,
  created_at timestamptz not null default now()
);

create table public.profile_private (
  id uuid primary key references public.profiles on delete cascade,
  birthday date not null,
  style text not null default 'surprise',
  liked_styles text[] not null default '{}',
  -- A zone Postgres does not know would make every view that works out this user's day throw, so it is refused here.
  tz text not null default 'UTC' check (('2000-01-01'::timestamp at time zone tz) is not null),
  terms_at timestamptz,
  ai_consent_at timestamptz,
  apple_refresh_token text
);

create table public.friendships (
  user_a uuid not null references public.profiles on delete cascade,
  user_b uuid not null references public.profiles on delete cascade,
  requested_by uuid not null,
  status text not null default 'pending' check (status in ('pending', 'accepted')),
  created_at timestamptz not null default now(),
  primary key (user_a, user_b),
  check (user_a < user_b),
  check (requested_by in (user_a, user_b))
);
create index friendships_user_b on public.friendships (user_b);

create table public.blocks (
  blocker uuid not null references public.profiles on delete cascade,
  blocked uuid not null references public.profiles on delete cascade,
  primary key (blocker, blocked),
  check (blocker <> blocked)
);

create table public.genres (
  id text primary key,
  name text not null,
  line text, -- null for a genre the worker added on its own: the app shows no line
  color text not null default '#A69E94',
  voiced boolean not null default false,
  sort int not null default 100,
  public boolean not null default true,
  updated_at timestamptz not null default now()
);

create table public.days (
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  clip_count int not null default 0 check (clip_count >= 0),
  primary key (user_id, day)
);

create table public.reels (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  kind text not null check (kind in ('daily', 'first')),
  genre text not null,
  variant text,
  title text,
  seconds numeric,
  video_key text not null,
  poster_key text not null,
  music_credit text,
  posted_at timestamptz, -- null: only the author sees it
  hidden_at timestamptz, -- set by hand to hide it (moderation)
  created_at timestamptz not null default now(),
  unique (user_id, day, kind)
);
create index reels_user_day on public.reels (user_id, day desc);

create table public.jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles on delete cascade,
  day date not null,
  kind text not null check (kind in ('daily', 'first', 'remake')),
  genre text not null default 'auto',
  status text not null default 'uploading' check (status in ('uploading', 'queued', 'running', 'done', 'failed', 'canceled')),
  items jsonb not null, -- [{n, ext, kind, taken_at, bytes}], rebuilt by create_job from what it checked
  stage text,
  error text,
  attempts int not null default 0,
  worker text,
  claimed_at timestamptz,
  created_at timestamptz not null default now(),
  finished_at timestamptz,
  reel_id uuid references public.reels on delete set null,
  usd numeric,
  report jsonb
);
create index jobs_status_created on public.jobs (status, created_at);
create index jobs_user_day on public.jobs (user_id, day);

create table public.likes (
  reel_id uuid not null references public.reels on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  primary key (reel_id, user_id)
);

create table public.comments (
  id uuid primary key default gen_random_uuid(),
  reel_id uuid not null references public.reels on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  text text not null check (char_length(text) between 1 and 300),
  created_at timestamptz not null default now(),
  hidden_at timestamptz
);
create index comments_reel_created on public.comments (reel_id, created_at);

-- The "at least one target" rule lives in report(): as a constraint it would block the set-null when a reel goes.
create table public.reports (
  id uuid primary key default gen_random_uuid(),
  reporter uuid not null references public.profiles on delete cascade,
  target_user uuid references public.profiles on delete set null,
  reel_id uuid references public.reels on delete set null,
  comment_id uuid references public.comments on delete set null,
  reason text not null check (char_length(reason) between 1 and 500),
  created_at timestamptz not null default now(),
  handled_at timestamptz
);

create table public.settings (
  key text primary key,
  value jsonb not null
);

create table private.blocked_words (word text primary key);

alter table public.profiles enable row level security;
alter table public.profile_private enable row level security;
alter table public.friendships enable row level security;
alter table public.blocks enable row level security;
alter table public.genres enable row level security;
alter table public.days enable row level security;
alter table public.reels enable row level security;
alter table public.jobs enable row level security;
alter table public.likes enable row level security;
alter table public.comments enable row level security;
alter table public.reports enable row level security;
alter table public.settings enable row level security;

-- Helpers. Security definer so a policy can ask about friendships and blocks without tripping their own RLS.

create function private.friend_ids(uid uuid) returns setof uuid
language sql stable security definer set search_path = '' as $$
  select user_b from public.friendships where user_a = uid and status = 'accepted'
  union all
  select user_a from public.friendships where user_b = uid and status = 'accepted'
$$;

create function private.blocked_pair(a uuid, b uuid) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (select 1 from public.blocks where (blocker = a and blocked = b) or (blocker = b and blocked = a))
$$;

-- The user's own date, in the zone their phone last reported.
create function private.today(uid uuid) returns date
language sql stable security definer set search_path = '' as $$
  select (now() at time zone coalesce((select tz from public.profile_private where id = uid), 'UTC'))::date
$$;

-- Consecutive days with a daily reel, ending today or yesterday. In a run, day + its place from the newest is constant.
create function private.streak(uid uuid) returns int
language sql stable security definer set search_path = '' as $$
  with d as (
    select day, row_number() over (order by day desc) as n
    from public.reels where user_id = uid and kind = 'daily' and day <= private.today(uid)
  )
  select count(*)::int from d
  where day + (n - 1)::int = (select max(day) from d)
    and (select max(day) from d) >= private.today(uid) - 1
$$;

-- Policies. auth.uid() sits in a sub-select so Postgres runs it once per query, not once per row.

create policy "read unless blocked" on public.profiles for select to authenticated
  using (not private.blocked_pair((select auth.uid()), id));
create policy "update own" on public.profiles for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

create policy "read own" on public.profile_private for select to authenticated
  using (id = (select auth.uid()));
create policy "update own" on public.profile_private for update to authenticated
  using (id = (select auth.uid())) with check (id = (select auth.uid()));

-- No write policy: friendships change only through the RPCs below.
create policy "the two people" on public.friendships for select to authenticated
  using ((select auth.uid()) in (user_a, user_b));

create policy "own" on public.blocks for all to authenticated
  using (blocker = (select auth.uid())) with check (blocker = (select auth.uid()));

create policy "signed in" on public.genres for select to authenticated using (true);

create policy "self and friends" on public.days for select to authenticated
  using (user_id = (select auth.uid()) or user_id in (select private.friend_ids((select auth.uid()))));
create policy "insert own" on public.days for insert to authenticated
  with check (user_id = (select auth.uid()));
create policy "update own" on public.days for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));

create policy "read own" on public.jobs for select to authenticated
  using (user_id = (select auth.uid()));

create policy "author, or friends once posted" on public.reels for select to authenticated using (
  user_id = (select auth.uid())
  or (posted_at is not null and hidden_at is null
      and user_id in (select private.friend_ids((select auth.uid())))
      and not private.blocked_pair((select auth.uid()), user_id))
);
create policy "author posts" on public.reels for update to authenticated
  using (user_id = (select auth.uid())) with check (user_id = (select auth.uid()));
-- The author may only post or unpost. A writable video_key would let anyone presign someone else's media.
revoke update on public.reels from anon, authenticated;
grant update (posted_at) on public.reels to authenticated;

-- The sub-selects on reels run under the reels policy, so these follow whoever can read the reel.
create policy "on readable reels" on public.likes for select to authenticated
  using (exists (select 1 from public.reels r where r.id = likes.reel_id));
create policy "like" on public.likes for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.reels r where r.id = likes.reel_id));
create policy "unlike" on public.likes for delete to authenticated
  using (user_id = (select auth.uid()));

create policy "on readable reels, minus blocked" on public.comments for select to authenticated using (
  hidden_at is null
  and exists (select 1 from public.reels r where r.id = comments.reel_id)
  and not private.blocked_pair((select auth.uid()), user_id)
);
create policy "comment" on public.comments for insert to authenticated
  with check (user_id = (select auth.uid()) and exists (select 1 from public.reels r where r.id = comments.reel_id));
create policy "delete own" on public.comments for delete to authenticated
  using (user_id = (select auth.uid()));

-- Read in the dashboard with the service role.
create policy "report" on public.reports for insert to authenticated
  with check (reporter = (select auth.uid()));

-- settings: no policy, so only the service role (and the definer functions) see it.

-- Triggers

-- Blocking someone also ends the friendship or the request, either way.
create function private.unfriend_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
  where user_a = least(new.blocker, new.blocked) and user_b = greatest(new.blocker, new.blocked);
  return null;
end $$;
create trigger unfriend_on_block after insert on public.blocks
  for each row execute function private.unfriend_on_block();

-- Apple 1.2: comments with a slur from the list are refused. Whole words, any case, plural too.
-- ponytail: a plain word list misses spaced-out or swapped-letter spellings; add a moderation API if reports show it.
create function private.filter_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from private.blocked_words w where new.text ~* ('\m' || w.word || 's?\M')) then
    raise exception 'blocked_word';
  end if;
  return new;
end $$;
create trigger filter_comment before insert on public.comments
  for each row execute function private.filter_comment();

-- Views. security_invoker, so the reader's RLS applies to every table underneath.

create view public.profile_cards with (security_invoker = true) as
select p.id, p.username, p.color, private.streak(p.id) as streak, coalesce(d.clip_count, 0) as clips_today
from public.profiles p
left join public.days d on d.user_id = p.id and d.day = private.today(p.id);

create view public.reel_cards with (security_invoker = true) as
select r.*,
  (select count(*) from public.likes l where l.reel_id = r.id)::int as like_count,
  exists (select 1 from public.likes l where l.reel_id = r.id and l.user_id = (select auth.uid())) as liked_by_me,
  (select count(*) from public.comments c where c.reel_id = r.id)::int as comment_count
from public.reels r;

-- RPCs. Errors are raised as short codes the app turns into words.

create function public.username_available(name text) returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce(lower(name) ~ '^[a-z0-9._]{3,20}$', false)
     and not exists (select 1 from public.profiles where username = lower(name))
$$;

create function public.create_profile(username text, birthday date, tz text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  -- Light enough for ink letters at better than 4.5:1.
  colors text[] := array['#9DB8FF', '#7FD1AE', '#F5A3C7', '#C9B6FF', '#8ED1E6', '#E6D28A', '#B8E07A', '#FFC9A8', '#FFB38A', '#A8E6CF', '#FFD3B6'];
  p public.profiles;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  -- Nothing is stored for an under-13 answer, the birthday included.
  if create_profile.birthday is null or create_profile.birthday + interval '13 years' > current_date then
    raise exception 'under_13';
  end if;
  if not coalesce(lower(create_profile.username) ~ '^[a-z0-9._]{3,20}$', false) then raise exception 'bad_username'; end if;
  if exists (select 1 from public.profiles where id = me) then raise exception 'profile_exists'; end if;
  insert into public.profiles (id, username, color)
  values (me, lower(create_profile.username), colors[1 + floor(random() * array_length(colors, 1))::int])
  returning * into p;
  -- The sign-in page carries the Terms link, so making the profile is accepting them.
  insert into public.profile_private (id, birthday, tz, terms_at)
  values (me, create_profile.birthday, coalesce(create_profile.tz, 'UTC'), now());
  return p;
exception when unique_violation then
  raise exception 'username_taken';
end $$;

create function public.request_friend(target uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  -- A blocked pair gets the same answer as an account that does not exist.
  if me is null or target is null or target = me or private.blocked_pair(me, target)
     or not exists (select 1 from public.profiles where id = target) then
    raise exception 'not_found';
  end if;
  -- If the other side already asked, this accepts.
  insert into public.friendships as f (user_a, user_b, requested_by)
  values (least(me, target), greatest(me, target), me)
  on conflict (user_a, user_b) do update set status = 'accepted'
  where f.status = 'pending' and f.requested_by <> me;
end $$;

create function public.respond_friend(other uuid, accept boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare me uuid := (select auth.uid());
begin
  if accept then
    update public.friendships set status = 'accepted'
    where user_a = least(me, other) and user_b = greatest(me, other) and status = 'pending' and requested_by = other;
  else
    delete from public.friendships
    where user_a = least(me, other) and user_b = greatest(me, other) and status = 'pending' and requested_by = other;
  end if;
end $$;

-- Ends a friendship, or takes back a request either way.
create function public.remove_friend(other uuid) returns void
language sql security definer set search_path = '' as $$
  delete from public.friendships
  where user_a = least((select auth.uid()), other) and user_b = greatest((select auth.uid()), other)
$$;

-- Friends of friends by mutual count, then the newest other users.
-- ponytail: scans every profile per call; fine for the test week, page by created_at when users grow.
create function public.suggest_friends(max int default 20)
returns table (id uuid, username text, color text, mutuals int)
language sql stable security definer set search_path = '' as $$
  with me as (select (select auth.uid()) as id),
  known as ( -- me, my friends, and anyone with a request either way
    select me.id from me
    union all
    select case when f.user_a = me.id then f.user_b else f.user_a end
    from public.friendships f, me where me.id in (f.user_a, f.user_b)
  ),
  fof as (
    select x.id, count(*)::int as mutuals
    from me, private.friend_ids(me.id) as fr(id), private.friend_ids(fr.id) as x(id)
    group by x.id
  )
  select p.id, p.username::text, p.color, coalesce(fof.mutuals, 0)
  from public.profiles p
  cross join me
  left join fof on fof.id = p.id
  where p.id not in (select k.id from known k) and not private.blocked_pair(me.id, p.id)
  order by coalesce(fof.mutuals, 0) desc, p.created_at desc
  limit least(greatest(suggest_friends.max, 1), 50)
$$;

create function public.search_users(q text)
returns table (id uuid, username text, color text, relation text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username::text, p.color,
    case when f.status = 'accepted' then 'friend'
         when f.requested_by = me.id then 'requested'
         when f.requested_by is not null then 'incoming'
         else 'none' end
  from (select (select auth.uid()) as id) me
  join public.profiles p on p.id <> me.id
  left join public.friendships f on f.user_a = least(me.id, p.id) and f.user_b = greatest(me.id, p.id)
  where length(trim(q)) > 0 and starts_with(p.username::text, lower(trim(q)))
    and not private.blocked_pair(me.id, p.id)
  order by p.username
  limit 20
$$;

create function public.incoming_requests() returns setof public.profile_cards
language sql stable security definer set search_path = '' as $$
  select c.* from public.profile_cards c
  join public.friendships f on f.requested_by = c.id and f.status = 'pending'
  where (select auth.uid()) in (f.user_a, f.user_b) and c.id <> (select auth.uid())
  order by f.created_at desc
$$;

-- The one way a reel gets made, and where section 7's limits hold.
-- A remake re-uploads its items: the app still has the roll, and the first run's raw objects are gone by then.
create function public.create_job(day date, kind text, genre text, items jsonb) returns public.jobs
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
  if create_job.day is null or create_job.day not between private.today(me) - 1 and private.today(me) then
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
  select coalesce(sum(coalesce(j2.usd, 0)
           + case when j2.status in ('queued', 'running')
                  then jsonb_array_length(j2.items) * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric
                  else 0 end), 0)
  into spent
  from public.jobs j2
  where j2.status in ('queued', 'running', 'done', 'failed') and j2.created_at >= date_trunc('day', now(), 'UTC');
  if spent + cnt * (s->>'est_usd_per_item')::numeric + (s->>'est_usd_story')::numeric > (s->>'daily_usd_cap')::numeric then
    raise exception 'daily_cap';
  end if;

  insert into public.jobs (user_id, day, kind, genre, items)
  values (me, create_job.day, create_job.kind, coalesce(create_job.genre, 'auto'), clean)
  returning * into j;
  return j;
end $$;

-- The app calls this once every item is uploaded.
create function public.queue_job(job uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set status = 'queued'
  where id = queue_job.job and user_id = (select auth.uid()) and status = 'uploading';
  if not found then raise exception 'not_uploading'; end if;
end $$;

-- Service role only (the Dell worker). Returns a row of nulls when there is nothing to do.
create function public.claim_job(worker text) returns public.jobs
language plpgsql security definer set search_path = '' as $$
declare j public.jobs;
begin
  -- A job whose worker vanished on its second try is failed, not handed out forever.
  update public.jobs set status = 'failed', error = 'timed out', finished_at = now()
  where status = 'running' and claimed_at < now() - interval '10 minutes' and attempts >= 2;

  update public.jobs set status = 'running', attempts = attempts + 1, worker = claim_job.worker, claimed_at = now(), stage = null
  where id = (
    select id from public.jobs
    where status = 'queued' or (status = 'running' and claimed_at < now() - interval '10 minutes')
    order by created_at
    limit 1
    for update skip locked
  )
  returning * into j;
  return j;
end $$;

-- Service role only. reel: {id?, genre, variant, title, seconds, video_key, poster_key, music_credit}.
create function public.finish_job(job uuid, ok boolean, reel jsonb default null, error text default null,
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
    insert into public.reels as r (id, user_id, day, kind, genre, variant, title, seconds, video_key, poster_key, music_credit)
    values (coalesce((finish_job.reel->>'id')::uuid, gen_random_uuid()), j.user_id, j.day, rkind,
            coalesce(finish_job.reel->>'genre', j.genre), finish_job.reel->>'variant', finish_job.reel->>'title',
            (finish_job.reel->>'seconds')::numeric, finish_job.reel->>'video_key', finish_job.reel->>'poster_key',
            finish_job.reel->>'music_credit')
    on conflict (user_id, day, kind) do update set
      genre = excluded.genre, variant = excluded.variant, title = excluded.title, seconds = excluded.seconds,
      video_key = excluded.video_key, poster_key = excluded.poster_key, music_credit = excluded.music_credit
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

create function public.my_streak() returns int
language sql stable security definer set search_path = '' as $$
  select private.streak((select auth.uid()))
$$;

create function public.report(target_user uuid default null, reel_id uuid default null, comment_id uuid default null,
                              reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(report.target_user, report.reel_id, report.comment_id) is null then raise exception 'bad_report'; end if;
  insert into public.reports (reporter, target_user, reel_id, comment_id, reason)
  values ((select auth.uid()), report.target_user, report.reel_id, report.comment_id,
          left(coalesce(nullif(trim(report.reason), ''), 'no reason given'), 500));
end $$;

-- Who may run what: nothing for anon, the RPCs for signed-in users, claim and finish for the worker only.
-- Supabase grants execute on new functions to everyone by default, so start from nothing.
revoke execute on all functions in schema public, private from public, anon, authenticated, service_role;
grant usage on schema private to authenticated, service_role;
-- The policies and views call these as the reader.
grant execute on function private.friend_ids(uuid), private.blocked_pair(uuid, uuid), private.today(uuid), private.streak(uuid)
  to authenticated, service_role;
grant execute on function
  public.username_available(text), public.create_profile(text, date, text), public.request_friend(uuid),
  public.respond_friend(uuid, boolean), public.remove_friend(uuid), public.suggest_friends(int), public.search_users(text),
  public.incoming_requests(), public.create_job(date, text, text, jsonb), public.queue_job(uuid), public.my_streak(),
  public.report(uuid, uuid, uuid, text)
  to authenticated;
grant execute on function public.claim_job(text), public.finish_job(uuid, boolean, jsonb, text, numeric, jsonb)
  to service_role;

-- Seeds

insert into public.settings (key, value) values
  ('max_items', '12'),
  ('reels_per_day', '1'),
  ('remakes_per_day', '2'),
  ('daily_usd_cap', '10'),
  ('est_usd_per_item', '0.035'),
  ('est_usd_story', '0.06');

-- The eight engine styles. The worker keeps name and voiced in step with engine/lib/styles.mjs and never touches
-- line, color, sort or public.
insert into public.genres (id, name, line, color, voiced, sort) values
  ('nature', 'Nature doc', 'an old british narrator follows your day like it is rare wildlife.', '#7FC46B', true, 1),
  ('roast', 'Roast', 'a friend roasts your day to its face, with love.', '#FF5A4D', true, 2),
  ('tiktokvoice', 'TikTok voice', 'the flat robot voice reads out the best bits of your day.', '#5CB8FF', true, 3),
  ('recap', 'Recap', 'your day cut to music, with a few small captions.', '#FF8A3D', false, 4),
  ('story', 'Story', 'a friend tells your day out loud, like a story they could not wait to tell.', '#B79CFF', true, 5),
  ('oneline', 'One line', 'one line up top, then your day plays to music.', '#F6EFE4', false, 6),
  ('quandale', 'Quandale Dingle', 'a calm deep voice reads your day out as his criminal record.', '#3FD9C1', true, 7),
  ('familyguy', 'Family Guy', 'three cartoon voices argue over what happened in your day.', '#FFE14D', true, 8);

-- Apple 1.2 word filter for comments. Add more in the SQL editor: insert into private.blocked_words values ('...');
insert into private.blocked_words (word) values
  ('nigger'), ('nigga'), ('faggot'), ('fag'), ('retard'), ('retarded'), ('tranny'),
  ('chink'), ('spic'), ('kike'), ('wetback'), ('gook'), ('paki');
