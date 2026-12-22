-- Home needs only today's visible friends, not a page per shot plus one lookup per off-page friend.
-- Rank the full visible contest before filtering by friendship, exactly like board_page(slot).
create function public.rushes_friend_shots_v1() returns jsonb
language sql stable security definer set search_path = '' as $$
  with viewer as (select auth.uid() me, private.contest_day() d),
  ranked as (
    select e.slot, e.id entry_id, e.user_id, e.score, e.line, e.face,
      rank() over (partition by e.slot order by e.score desc)::int rank
    from public.entries e, viewer v
    where e.day=v.d and e.status='scored' and e.hidden_at is null
  )
  select coalesce(jsonb_agg(jsonb_build_object(
    'slot',r.slot,'entry_id',r.entry_id,'user_id',r.user_id,'username',p.username,'score',r.score,
    'line',r.line,'rank',r.rank,'position_no',r.rank,'color',p.color,'house',p.house,'badges',private.badges(p.id)
  ) order by r.slot,r.rank,r.user_id),'[]')
  from viewer v cross join ranked r join public.profiles p on p.id=r.user_id
  where v.me is not null and r.user_id in(select private.friend_ids(v.me))
    and private.unlocked(v.me,v.d) and not private.blocked_pair(v.me,r.user_id)
    and private.sees(v.me,r.user_id,r.face)
$$;
revoke all on function public.rushes_friend_shots_v1() from public,anon,authenticated,service_role;
grant execute on function public.rushes_friend_shots_v1() to authenticated;
