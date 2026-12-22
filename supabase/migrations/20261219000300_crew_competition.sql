-- Classic matches are still readable on build 24. Seven-day matches start when
-- both hosts agree. The accepted lineup is fixed, so kicking a player cannot
-- increase a side's average.
alter table private.crew_wars add column duration int not null default 1 check(duration in(1,7)),
  add column starts date;
update private.crew_wars set starts=day where accepted;
create table private.war_players(
  war uuid references private.crew_wars on delete cascade, crew uuid references private.crews on delete cascade,
  uid uuid references public.profiles on delete cascade, primary key(war,crew,uid)
);
insert into private.war_players
  select w.id,m.crew,m.uid from private.crew_wars w join private.crew_members m on m.crew in(w.first_id,w.second_id) where w.accepted;
create function private.war_lineup() returns trigger language plpgsql set search_path='' as $$
begin
  new.starts:=private.contest_day();
  if new.duration=7 and private.contest_now()>=private.contest_closes(new.starts) then new.starts:=new.starts+1; end if;
  insert into private.war_players select new.id,m.crew,m.uid from private.crew_members m
    where m.crew in(new.first_id,new.second_id);
  return new;
end $$;
create trigger war_lineup before update of accepted on private.crew_wars for each row
  when (new.accepted and not old.accepted) execute function private.war_lineup();

create function private.war_points(w private.crew_wars,side_id uuid) returns int language sql stable set search_path='' as $$
  select coalesce(round(sum(e.score)::numeric/nullif(count(distinct p.uid),0)),0)::int
  from private.war_players p left join public.entries e on e.user_id=p.uid
    and e.day>=w.starts and e.day<w.starts+w.duration and e.status='scored' and e.hidden_at is null
  where p.war=w.id and p.crew=side_id
$$;

create function public.crew_match_v1(op text,args jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare me uuid:=auth.uid(); c uuid:=(args->>'crew')::uuid; other uuid:=(args->>'target')::uuid;
  war_id uuid:=(args->>'war')::uuid; d date:=private.contest_day(); span int:=coalesce((args->>'duration')::int,7);
begin
  if me is null or not private.has_gold(me) then raise exception 'gold_required'; end if;
  if op in ('accept','decline') then
    select case when first_id=c then second_id else first_id end into other from private.crew_wars where id=war_id and c in(first_id,second_id);
  end if;
  perform 1 from private.crews where id in (c,other) order by id for update;
  if not exists(select from private.crews where host=me and id=c) then raise exception 'host_only'; end if;
  if not exists(select from private.crews x where x.id=other and x.host<>me and private.has_gold(x.host)
    and not private.blocked_pair(me,x.host)) then raise exception 'no_crew'; end if;
  if op='duel' then
    if span not in(1,7) then raise exception 'bad_action'; end if;
    if span=1 and private.contest_now()>=private.contest_closes(d) then raise exception 'day_closed'; end if;
    if exists(select from private.crew_wars w where c in(w.first_id,w.second_id) and other in(w.first_id,w.second_id)
      and coalesce(w.starts,w.day)+w.duration>d) then raise exception 'already_matched'; end if;
    if (select count(*) from private.crew_wars where first_id=c and day=d)>=8 then raise exception 'war_limit'; end if;
    insert into private.crew_wars(first_id,second_id,day,duration) values(c,other,d,span);
  elsif op='accept' then
    update private.crew_wars set accepted=true where id=war_id and second_id=c and not accepted and day+duration>d
      and (duration=7 or private.contest_now()<private.contest_closes(d));
    if not found then raise exception 'match_closed'; end if;
  elsif op='decline' then
    delete from private.crew_wars where id=war_id and c in(first_id,second_id) and not accepted;
    if not found then raise exception 'match_closed'; end if;
  else raise exception 'bad_action'; end if;
  return '{}'::jsonb;
end $$;

-- Show current wars and recent finals without exposing the other team's shots or individual scores.
create function private.match_cards(which uuid, viewer uuid, d date) returns jsonb
language sql stable set search_path='' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id',w.id,'name',o.name,'other',o.id,'cover',o.cover,'art',o.art,
    'accepted',w.accepted,'incoming',w.second_id=which,'duration',w.duration,'starts',w.starts,
    'round',case when w.accepted then greatest(0,least(w.duration,d-w.starts+1)) end,
    'finished',w.accepted and private.contest_now()>=private.contest_closes(w.starts+w.duration-1),
    'ours',case when w.accepted then private.war_points(w,which) else private.crew_average(which,d) end,
    'theirs',case when w.accepted then private.war_points(w,o.id) end,
    'lineup',(select coalesce(jsonb_agg(p.uid),'[]') from private.war_players p
      where p.war=w.id and p.crew=which and private.in_crew(p.uid,which) and not private.blocked_pair(viewer,p.uid)))
    order by (w.second_id=which and not w.accepted) desc,coalesce(w.starts,w.day) desc,w.id),'[]')
  from private.crew_wars w join private.crews o on o.id=case when w.first_id=which then w.second_id else w.first_id end
  where which in(w.first_id,w.second_id) and private.has_gold(o.host) and not private.blocked_pair(viewer,o.host)
    and ((w.accepted and w.starts+w.duration>d-14) or (not w.accepted and w.day+w.duration>d
      and (w.duration=7 or private.contest_now()<private.contest_closes(d))))
$$;

-- Last four completed Sunday standings. Only include members who were already in this Crew.
alter table private.crew_members add column joined_on date;
update private.crew_members m set joined_on=(c.created_at at time zone 'America/New_York')::date from private.crews c where m.crew=c.id;
alter table private.crew_members alter column joined_on set default private.contest_day(), alter column joined_on set not null;
create function private.past_cups(which uuid,viewer uuid,d date) returns jsonb language sql stable set search_path='' as $$
  with sundays as (select d-extract(isodow from d)::int-7*n as day from generate_series(0,3) n),
  totals as (select s.day,m.uid,sum(e.score)::int pts from sundays s join private.crew_members m
     on m.crew=which and m.joined_on<=s.day and private.in_crew(m.uid,which)
    join public.entries e on e.user_id=m.uid and e.day between s.day-6 and s.day and e.status='scored' and e.hidden_at is null
    group by s.day,m.uid), standings as (select *,rank() over(partition by day order by pts desc) as place from totals)
  select coalesce(jsonb_agg(jsonb_build_object('day',day,'uid',uid,'score',pts) order by day desc,uid),'[]')
    from standings where place=1 and not private.blocked_pair(viewer,uid)
$$;

alter function public.gold_state_v2() set schema private;
revoke all on function private.gold_state_v2() from public,anon,authenticated,service_role;
create function public.gold_state_v2() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb:=private.gold_state_v2(); me uuid:=auth.uid(); d date:=private.contest_day();
begin
  if not private.in_beta(me) then return base; end if;
  return base||jsonb_build_object('crews',(select coalesce(jsonb_agg(item||jsonb_build_object(
    'wars',private.match_cards((item->>'id')::uuid,me,d),'pastCups',private.past_cups((item->>'id')::uuid,me,d)) order by ord),'[]')
    from jsonb_array_elements(base->'crews') with ordinality as teams(item,ord)));
end $$;
revoke all on function private.war_lineup(),private.war_points(private.crew_wars,uuid),private.match_cards(uuid,uuid,date),
  private.past_cups(uuid,uuid,date) from public,anon,authenticated,service_role;
revoke all on function public.crew_match_v1(text,jsonb),public.gold_state_v2() from public,anon,authenticated,service_role;
grant execute on function public.crew_match_v1(text,jsonb),public.gold_state_v2() to authenticated;
