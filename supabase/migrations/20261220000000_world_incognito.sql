-- Keep both World APIs and rank on the actual entrant, then mask the displayed row.
-- A fresh opaque ID per entrant and contest day works with older clients' UUID row keys.
-- Friend stories, Crew rosters, votes and result history have separate visibility rules.
alter table private.gold_testers add column board_seed uuid not null default gen_random_uuid();

create or replace function public.board(slot int default null)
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
  select l.place,
    case when t.uid is null then l.user_id
         else ('00000000' || substr(md5(t.board_seed::text || d::text), 9))::uuid end,
    case when t.uid is null then p.username::text else 'Incognito' end,
    case when t.uid is null then p.color else '#534767' end, l.score,
    case when see or l.user_id = me then l.top end, l.line, (t.uid is null and p.house), l.user_id = me, l.top is null
  from listed l
  join public.profiles p on p.id = l.user_id
  left join private.gold_testers t on t.uid = l.user_id and t.incognito and private.has_gold(t.uid)
  where l.pos <= 100 or l.user_id = me
  order by l.pos;
end $$;

create or replace function public.board_page(slot int, start_at int default 0, only_user uuid default null)
returns table (rank int, user_id uuid, username text, color text, score int, entry_id uuid, line text, house boolean,
               is_me boolean, friends_only boolean, position_no bigint, visible_count bigint, my_position bigint, contest_date date)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date;
  see boolean;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if start_at is null or start_at < 0 then raise exception 'bad_offset'; end if;
  if board_page.slot is not null and board_page.slot not between 0 and 2 then raise exception 'bad_slot'; end if;
  perform private.settle();
  d := private.contest_day();
  see := private.unlocked(me, d);
  return query
  with e as (
    select x.user_id, x.id, x.score, x.line, x.created_at, x.status = 'scored' and x.hidden_at is null as shown,
      private.sees(me, x.user_id, x.face) as mine
    from public.entries x
    where x.day = d and (board_page.slot is null or x.slot = board_page.slot)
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
    select r.*, row_number() over (order by r.score desc, r.first_at, r.user_id) as pos
    from ranked r
    where r.user_id not in (
      select b.blocker from public.blocks b where b.blocked = me
      union all select b.blocked from public.blocks b where b.blocker = me
    )
  ), numbered as (
    select l.*, count(*) over () as n, max(pos) filter (where user_id = me) over () as mine
    from listed l
  )
  select l.place,
    case when t.uid is null then l.user_id
         else ('00000000' || substr(md5(t.board_seed::text || d::text), 9))::uuid end,
    case when t.uid is null then p.username::text else 'Incognito' end,
    case when t.uid is null then p.color else '#534767' end, l.score,
    case when see or l.user_id = me then l.top end, l.line, (t.uid is null and p.house), l.user_id = me, l.top is null, l.pos, l.n, l.mine, d
  from numbered l
  join public.profiles p on p.id = l.user_id
  left join private.gold_testers t on t.uid = l.user_id and t.incognito and private.has_gold(t.uid)
  -- A profile can ask directly for its visible row, even when that page is not loaded.
  where case when only_user is not null then l.user_id = only_user and (t.uid is null or me = l.user_id)
             else l.pos > start_at and l.pos <= start_at::bigint + 50 end
  order by l.pos;
end $$;

-- Moderation must still work without sending the author's account ID to the viewer.
create function public.block_world_entry(photo uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  author uuid;
  d date := private.contest_day();
begin
  if me is null or not private.unlocked(me, d) then raise exception 'not_visible'; end if;
  select e.user_id into author from public.entries e
  where e.id = photo and e.day = d and e.user_id <> me and e.status = 'scored'
    and e.hidden_at is null and private.sees(me, e.user_id, e.face)
    and not private.blocked_pair(me, e.user_id);
  if author is null then raise exception 'not_visible'; end if;
  insert into public.blocks(blocker, blocked) values(me, author) on conflict do nothing;
end $$;
revoke all on function public.block_world_entry(uuid) from public, anon, authenticated, service_role;
grant execute on function public.block_world_entry(uuid) to authenticated;

-- The private bucket path contains an account ID. For a masked photo return an
-- opaque, expiring capability after the usual entry visibility check. At most
-- one per entry/minute, shared like a signed URL, valid for 9–10 minutes.
create table private.world_photos (
  entry_id uuid not null references public.entries(id) on delete cascade,
  expires_at timestamptz not null,
  token uuid not null unique default gen_random_uuid(),
  primary key (entry_id, expires_at)
);
create index world_photos_expiry on private.world_photos (expires_at);
revoke all on private.world_photos from public, anon, authenticated, service_role;

create function private.world_photo_link(photo uuid) returns text
language plpgsql volatile set search_path = '' as $$
declare
  expiry timestamptz := date_trunc('minute', now()) + interval '10 minutes';
  link uuid;
begin
  select token into link from private.world_photos where entry_id = photo and expires_at = expiry;
  if link is null then
    delete from private.world_photos where expires_at <= now();
    insert into private.world_photos(entry_id, expires_at) values (photo, expiry)
      on conflict (entry_id, expires_at) do nothing;
    select token into link from private.world_photos where entry_id = photo and expires_at = expiry;
  end if;
  return 'masked/' || link;
end $$;
revoke all on function private.world_photo_link(uuid) from public, anon, authenticated, service_role;

create or replace function public.entry_keys(ids uuid[]) returns table (id uuid, photo_key text)
language plpgsql volatile security definer set search_path = '' as $$
#variable_conflict use_column
declare me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if cardinality(entry_keys.ids) > 100 then raise exception 'too_many'; end if;
  return query
  select e.id, case when t.uid is not null then private.world_photo_link(e.id) else e.photo_key end
  from public.entries e
  left join private.gold_testers t on t.uid = e.user_id and t.incognito
    and e.day = private.contest_day() and e.status = 'scored' and private.has_gold(t.uid)
  where e.id = any(entry_keys.ids)
    and (e.user_id = me
         or (e.status = 'scored' and e.hidden_at is null and not private.blocked_pair(me, e.user_id)
             and private.sees(me, e.user_id, e.face)
             and (e.day < private.contest_day() or private.unlocked(me, e.day))));
end $$;

create function public.resolve_world_photo(receipt uuid) returns text
language sql stable security definer set search_path = '' as $$
  select e.photo_key from private.world_photos w join public.entries e on e.id = w.entry_id
  where w.token = receipt and w.expires_at > now() and e.status = 'scored' and e.hidden_at is null
$$;
revoke all on function public.resolve_world_photo(uuid) from public, anon, authenticated;
grant execute on function public.resolve_world_photo(uuid) to service_role;
