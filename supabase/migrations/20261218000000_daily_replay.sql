-- Owner-only observation from the existing judging pass. Older entries use their original verdict.
alter table public.entries add column replay_note jsonb;

-- A date from a notification, or the latest day the player finished for the Board shortcut.
-- History skips missed days. Use the same visible population and competition ranks as board()
-- before blocks and the 100-row cut. Never return another player's entries or storage keys.
create function public.daily_replay(requested date default null) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  player uuid := auth.uid();
  d date := requested;
  older date;
  newer date;
  result jsonb;
begin
  if player is null then raise exception 'not_signed_in'; end if;
  perform private.settle();
  if d is not null and private.contest_now() < private.contest_closes(d) then
    return jsonb_build_object('day', d, 'pending', true);
  end if;
  if d is null then
    select max(e.day) into d from public.entries e join public.contest_days c using (day)
    where e.user_id = player and e.status = 'scored' and e.hidden_at is null and c.closed_at is not null;
  end if;
  if d is null then return null; end if;
  select max(e.day) filter (where e.day < d), min(e.day) filter (where e.day > d)
    into older, newer
  from public.entries e join public.contest_days c using (day)
  where e.user_id = player and e.status = 'scored' and e.hidden_at is null and c.closed_at is not null;

  with live as (
    select e.id, e.slot, e.user_id, e.score, e.face, e.line, e.replay_note
    from public.entries e join public.contest_days c using (day)
    where e.day = d and c.closed_at is not null and e.status = 'scored' and e.hidden_at is null
  ), overall as (
    select user_id, sum(score) as total, rank() over (order by sum(score) desc) as place,
      count(*) over () as players from live group by user_id
  ), shots as (
    select l.*, rank() over (partition by slot order by score desc) as place,
      count(*) over (partition by slot) as entrants from live l
  )
  select jsonb_build_object('day', d, 'older', older, 'newer', newer, 'total', o.total,
    'rank', o.place, 'players', o.players, 'shots', (
      select jsonb_agg(jsonb_build_object(
        'id', s.id, 'slot', s.slot, 'prompt', public.shot_words(d, s.slot::int),
        'rank', s.place, 'entrants', s.entrants, 'score', s.score, 'face', s.face, 'line', s.line,
        'note', case when not private.has_blocked_word(concat_ws(' ', s.replay_note->>'title', s.replay_note->>'body'))
                     then s.replay_note end
      ) order by s.slot) from shots s where s.user_id = player))
    into result from overall o where o.user_id = player;
  return coalesce(result, jsonb_build_object('day', d, 'older', older, 'newer', newer, 'shots', '[]'::jsonb));
end $$;
revoke execute on function public.daily_replay(date) from public, anon, authenticated, service_role;
grant execute on function public.daily_replay(date) to authenticated;
