-- Keep board(int) for older builds. Rank before blocks, paginate after them. A UUID breaks
-- simultaneous ties for paging only. Positions, including the caller's, are one-based.
create function public.board_page(slot int, start_at int default 0, only_user uuid default null)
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
  select l.place, l.user_id, p.username::text, p.color, l.score,
    case when see or l.user_id = me then l.top end, l.line, p.house, l.user_id = me, l.top is null, l.pos, l.n, l.mine, d
  from numbered l
  join public.profiles p on p.id = l.user_id
  -- A profile can ask directly for its visible row, even when that page is not loaded.
  where case when only_user is not null then l.user_id = only_user
             else l.pos > start_at and l.pos <= start_at::bigint + 50 end
  order by l.pos;
end $$;
revoke execute on function public.board_page(int, int, uuid) from public, anon, authenticated, service_role;
grant execute on function public.board_page(int, int, uuid) to authenticated;
