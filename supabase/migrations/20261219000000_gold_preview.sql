-- Private beta. The contest's existing tables, grants, scoring functions and return types remain intact.
-- No minimum is active. Only raise it to a build that is already available to everyone in the App Store.
create table private.ios_policy (singleton boolean primary key default true check (singleton),
  minimum int not null default 0 check (minimum >= 0), latest int not null default 0 check (latest >= minimum));
insert into private.ios_policy default values;
create function public.rushes_ios_release() returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('minimum',minimum,'latest',latest) from private.ios_policy
$$;
revoke all on function public.rushes_ios_release() from public;
grant execute on function public.rushes_ios_release() to anon, authenticated;

create table private.gold_testers (
  uid uuid primary key references public.profiles on delete cascade, until_at timestamptz,
  badge boolean not null default true, incognito boolean not null default false,
  tried boolean not null default false, ticket_month date, free_week date
);
create table private.crews (
  id uuid primary key default gen_random_uuid(), host uuid not null references public.profiles on delete cascade,
  name text not null check (length(name) between 2 and 30),
  code text unique not null default upper(left(replace(gen_random_uuid()::text,'-',''),12)),
  created_at timestamptz not null default now()
);
create table private.crew_members (
  crew uuid references private.crews on delete cascade, uid uuid references public.profiles on delete cascade,
  primary key(crew,uid)
);
create index crew_members_by_user on private.crew_members(uid);
create table private.fourth_prompts (
  crew uuid references private.crews on delete cascade, day date, prompt text not null check (length(prompt) between 3 and 100),
  primary key(crew,day)
);
create table private.crew_wars (
  id uuid primary key default gen_random_uuid(), first_id uuid not null references private.crews on delete cascade,
  second_id uuid not null references private.crews on delete cascade, day date not null, accepted boolean not null default false,
  unique(first_id,second_id,day), check (first_id <> second_id)
);
create table private.gold_challenges (
  sender uuid references public.profiles on delete cascade, target uuid references public.profiles on delete cascade,
  day date, slot int not null check (slot between 0 and 2), primary key(sender,target,day)
);
create table private.gold_files (
  id uuid primary key default gen_random_uuid(), uid uuid not null references public.profiles on delete cascade,
  day date not null, crew uuid references private.crews on delete cascade,
  entry uuid references public.entries on delete cascade, published boolean not null default false,
  created_at timestamptz not null default now(), check ((crew is null) <> (entry is null))
);
create unique index gold_one_fourth on private.gold_files (crew,uid,day) where published;
create unique index gold_one_motion on private.gold_files (entry) where published;
create index gold_file_owner on private.gold_files(uid,day);
create table private.fourth_votes (
  photo uuid references private.gold_files on delete cascade, voter uuid references public.profiles on delete cascade,
  primary key(photo,voter)
);
create function private.has_gold(who uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select from public.profile_private where id=who and dev)
      or exists(select from private.gold_testers where uid=who and until_at>now())
$$;
create function private.in_beta(who uuid) returns boolean language sql stable set search_path = '' as $$
  select private.has_gold(who) or exists(select from private.gold_testers where uid=who)
$$;
create function private.in_crew(who uuid, which uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select from private.crew_members m join private.crews c on c.id=m.crew
    where m.uid=who and c.id=which and private.has_gold(c.host) and not private.blocked_pair(who,c.host))
$$;
create function private.gold_visible(who uuid) returns boolean language sql stable set search_path = '' as $$
  select private.has_gold(who) and coalesce((select badge from private.gold_testers where uid=who),true)
$$;
create function private.crew_average(which uuid, d date) returns int language sql stable set search_path = '' as $$
  select coalesce(round(sum(e.score)::numeric / nullif(count(distinct m.uid),0)),0)::int
  from private.crew_members m left join public.entries e on e.user_id=m.uid and e.day=d
  where m.crew=which
$$;
-- Each call is scoped to auth.uid(). No client supplied membership, points, week, day or subscriber flag.
create function public.gold_state_v1() returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); d date := private.contest_day(); paid boolean := private.has_gold(me);
  t private.gold_testers; result jsonb;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if not private.in_beta(me) then return jsonb_build_object('tester',false,'paid',false); end if;
  select * into t from private.gold_testers where uid=me;
  with scores as (
    select e.user_id, sum(e.score) filter(where day=d)::int today,
      sum(e.score) filter(where day>d-7)::int week, sum(e.score)::int as month_points,
      max(e.score) filter(where day>d-7)::int best, count(distinct day) filter(where day>d-7)::int days,
      count(*)::int shots from public.entries e
    where e.day between d-29 and d and e.status='scored' and e.hidden_at is null
      and (e.user_id=me or e.user_id in (select private.friend_ids(me))
        or e.user_id in (select cm.uid from private.crew_members cm where private.in_crew(me,cm.crew)))
    group by e.user_id
  ), people as (
    select p.id, jsonb_build_object('id',p.id,'username',p.username,'color',p.color,'gold',private.gold_visible(p.id),
      'today',coalesce(s.today,0),'week',coalesce(s.week,0),'month',coalesce(s.month_points,0),'days',coalesce(s.days,0),
      'shots',coalesce(s.shots,0),'best',coalesce(s.best,0)) as info
    from public.profiles p left join scores s on s.user_id=p.id
    where not private.blocked_pair(me,p.id)
  ), crew_data as (
    select c.id,c.created_at,jsonb_build_object('id',c.id,'name',c.name,'host',c.host,'code',case when me=c.host then c.code end,
      'prompt',(select prompt from private.fourth_prompts where crew=c.id and day=d),
      'members',(select coalesce(jsonb_agg(p.info order by m.uid),'[]') from private.crew_members m join people p on p.id=m.uid
                 where m.crew=c.id and not private.blocked_pair(c.host,m.uid)),
      'photos',(select coalesce(jsonb_agg(jsonb_build_object('id',f.id,'uid',f.uid,
        'hearts',(select count(*) from private.fourth_votes v where v.photo=f.id),
        'liked',exists(select from private.fourth_votes v where v.photo=f.id and v.voter=me)) order by f.created_at),'[]')
        from private.gold_files f where f.crew=c.id and f.day=d and f.published and private.in_crew(f.uid,c.id)
          and not private.blocked_pair(me,f.uid)),
      'wars',(select coalesce(jsonb_agg(jsonb_build_object('id',w.id,'name',other.name,'incoming',w.second_id=c.id,
        'accepted',w.accepted,'ours',private.crew_average(c.id,d),'theirs',case when w.accepted then private.crew_average(other.id,d) end)),'[]')
        from private.crew_wars w join private.crews other on other.id=case when w.first_id=c.id then w.second_id else w.first_id end
        where c.id in(w.first_id,w.second_id) and w.day=d and not private.blocked_pair(me,other.host) and private.has_gold(other.host))
      ) as info
    from private.crews c where private.in_crew(me,c.id)
  )
  select jsonb_build_object('tester',true,'paid',paid,'day',d,'until',t.until_at,'badge',private.gold_visible(me),
    'incognito',paid and coalesce(t.incognito,false),'trial',not coalesce(t.tried,false),
    'ticket',paid and t.ticket_month is distinct from date_trunc('month',d::timestamp)::date,
    'freeMotion',t.free_week is distinct from date_trunc('week',d::timestamp)::date,
    'self',(select info from people where id=me),
    'crews',(select coalesce(jsonb_agg(info order by created_at),'[]') from crew_data),
    'rivals',case when paid then (select coalesce(jsonb_agg(info),'[]') from people where id in(select private.friend_ids(me))) else '[]'::jsonb end,
    'reports',case when paid then (select coalesce(jsonb_agg(jsonb_build_object('slot',e.slot,'count',e.stars_n,
      'average',round(e.stars_sum::numeric/nullif(e.stars_n,0),1))),'[]') from public.entries e where e.user_id=me and day=d and status='scored') else '[]'::jsonb end,
    'motions',(select coalesce(jsonb_agg(f.entry),'[]') from private.gold_files f where f.entry is not null and f.published and f.day=d
      and (f.uid=me or (f.uid in(select private.friend_ids(me)) and not private.blocked_pair(me,f.uid)))),
    'challenges',(select coalesce(jsonb_agg(jsonb_build_object('sender',g.sender,'target',g.target,'slot',g.slot,
      'mine',(select e.score from public.entries e where e.user_id=me and e.day=d and e.slot=g.slot and status='scored' and hidden_at is null),
      'theirs',(select e.score from public.entries e where e.user_id=p.id and e.day=d and e.slot=g.slot and status='scored' and hidden_at is null),
      'username',p.username)),'[]') from private.gold_challenges g join public.profiles p on p.id=case when g.sender=me then g.target else g.sender end
      where me in(g.sender,g.target) and g.day=d and p.id in(select private.friend_ids(me)) and not private.blocked_pair(me,p.id))
  ) into result;
  return result;
end $$;

create function public.gold_action_v1(op text, args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid(); d date := private.contest_day(); c uuid := (args->>'crew')::uuid;
  other uuid := (args->>'target')::uuid; fid uuid := (args->>'file')::uuid; e uuid := (args->>'entry')::uuid;
  words text := btrim(args->>'text'); host uuid; new_id uuid; paid boolean;
  this_week date := date_trunc('week',d::timestamp)::date; this_month date := date_trunc('month',d::timestamp)::date;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if op='join' then
    select id,crews.host into c,host from private.crews where code=upper(words) for update;
    if c is null or not private.has_gold(host) or private.blocked_pair(me,host) then raise exception 'no_crew'; end if;
    if (select count(*) from private.crew_members where crew=c)>=24 then raise exception 'crew_full'; end if;
    insert into private.gold_testers(uid) values(me) on conflict do nothing;
    insert into private.crew_members values(c,me) on conflict do nothing;
    return jsonb_build_object('crew',c);
  end if;
  if not private.in_beta(me) then raise exception 'invite_only'; end if;
  insert into private.gold_testers(uid) values(me) on conflict do nothing;
  perform 1 from private.gold_testers where uid=me for update;
  paid := private.has_gold(me);
  if op='trial' then
    update private.gold_testers set tried=true, until_at=now()+interval '7 days', badge=true
      where uid=me and not tried and not paid;
    if not found then raise exception 'trial_used'; end if;
  elsif op='leave' then
    delete from private.crew_members where uid=me and crew=c and not exists(select from private.crews x where x.id=c and x.host=me);
    delete from private.gold_files where uid=me and crew=c and not exists(select from private.crew_members where uid=me and crew=c);
  elsif op='heart' then
    if not exists(select from private.gold_files f where f.id=fid and f.published and f.day=d and f.uid<>me
      and private.in_crew(me,f.crew) and private.in_crew(f.uid,f.crew) and not private.blocked_pair(me,f.uid)) then raise exception 'no_photo'; end if;
    delete from private.fourth_votes where photo=fid and voter=me;
    if not found then insert into private.fourth_votes values(fid,me); end if;
  elsif op='remove_photo' then
    delete from private.gold_files f where f.id=fid and (f.uid=me or exists(select from private.crews x where x.id=f.crew and x.host=me));
  elsif op='prepare' then
    if e is not null and c is null then
      if not exists(select from public.entries x where x.user_id=me and x.id=e and x.day=d and status in('scored','scoring') and hidden_at is null)
        then raise exception 'no_entry'; end if;
      if not paid and exists(select from private.gold_testers where uid=me and free_week=this_week) then raise exception 'weekly_limit'; end if;
    elsif c is not null and e is null then
      if not private.in_crew(me,c) or not exists(select from private.fourth_prompts where crew=c and day=d)
        then raise exception 'no_crew'; end if;
    else raise exception 'bad_media'; end if;
    if (select count(*) from private.gold_files f where f.uid=me and f.day=d)>=24 then raise exception 'daily_limit'; end if;
    insert into private.gold_files(uid,day,crew,entry) values(me,d,c,e) returning id into new_id;
    return jsonb_build_object('file',new_id);
  elsif op='publish' then
    select f.entry,f.crew into e,c from private.gold_files f where f.id=fid and f.uid=me and not f.published and f.day=d;
    if not found then raise exception 'no_photo'; end if;
    if e is not null then
      if not paid then
        update private.gold_testers set free_week=this_week where uid=me and free_week is distinct from this_week;
        if not found then raise exception 'weekly_limit'; end if;
      end if;
    else
      if not private.in_crew(me,c) then raise exception 'no_crew'; end if;
      perform 1 from private.crews where id=c for update;
    end if;
    delete from private.gold_files f where f.uid=me and f.day=d and f.published and (f.entry=e or f.crew=c);
    update private.gold_files set published=true where id=fid;
  elsif not paid then raise exception 'gold_required';
  elsif op='badge' then
    update private.gold_testers set badge=(args->>'on')::boolean where uid=me;
  elsif op='incognito' then
    update private.gold_testers set incognito=(args->>'on')::boolean where uid=me;
  elsif op in ('challenge','ticket') then
    if not exists(select from private.friend_ids(me) friend where friend=other) or private.blocked_pair(me,other)
      then raise exception 'friend_required'; end if;
    if op='ticket' then
      if private.has_gold(other) then raise exception 'already_gold'; end if;
      update private.gold_testers set ticket_month=this_month where uid=me and ticket_month is distinct from this_month;
      if not found then raise exception 'ticket_used'; end if;
      insert into private.gold_testers(uid,until_at) values(other,now()+interval '7 days')
        on conflict(uid) do update set until_at=excluded.until_at;
    else
      insert into private.gold_challenges values(me,other,d,(args->>'slot')::int)
        on conflict(sender,target,day) do update set slot=excluded.slot;
    end if;
  elsif op='create' then
    if words is null or length(words) not between 2 and 30 or exists(select from private.blocked_words w where words ~* ('\m'||w.word||'s?\M')) then raise exception 'bad_name'; end if;
    if (select count(*) from private.crews x where x.host=me)>=3 then raise exception 'crew_limit'; end if;
    insert into private.crews(host,name) values(me,words) returning id into c;
    insert into private.crew_members values(c,me);
    return jsonb_build_object('crew',c);
  else
    perform 1 from private.crews x where x.id=c and x.host=me for update;
    if not found then raise exception 'host_only'; end if;
    if op='prompt' then
      if words is null or length(words) not between 3 and 100 or exists(select from private.blocked_words w where words ~* ('\m'||w.word||'s?\M')) then raise exception 'bad_prompt'; end if;
      if exists(select from private.gold_files f where f.crew=c and f.day=d) then raise exception 'prompt_locked'; end if;
      insert into private.fourth_prompts values(c,d,words) on conflict(crew,day) do update set prompt=words;
    elsif op='rotate' then
      update private.crews set code=default where id=c;
    elsif op='remove' and other<>me then
      delete from private.crew_members where uid=other and crew=c;
      delete from private.gold_files where uid=other and crew=c;
      update private.crews set code=default where id=c;
    elsif op='war' then
      select x.id into other from private.crews x where x.code=upper(words) and x.host<>me and private.has_gold(x.host) and not private.blocked_pair(me,x.host);
      if other is null then raise exception 'no_crew'; end if;
      insert into private.crew_wars(first_id,second_id,day) values(c,other,d) on conflict do nothing;
    elsif op='accept' then
      update private.crew_wars set accepted=true where id=(args->>'war')::uuid and second_id=c and day=d;
      if not found then raise exception 'no_crew'; end if;
    elsif op='close' then delete from private.crews where id=c;
    else raise exception 'bad_action'; end if;
  end if;
  return '{}'::jsonb;
end $$;

-- Signed URLs are only issued by gold-media. A film belongs to its owner or a friend who voted on the still.
create function public.gold_keys_v1(ids uuid[], writing boolean default false)
returns table(id uuid, obj text, film boolean) language sql stable security definer set search_path = '' as $$
  with viewer as (select auth.uid() me)
  select coalesce(f.entry,f.id), 'entries/'||f.uid||'/gold/'||f.id||case when f.entry is null then '.jpg' else '.mp4' end,
    f.entry is not null
  from private.gold_files f cross join viewer v
  where private.in_beta(v.me) and f.day=private.contest_day() and
    case when writing then f.id=any(ids[1:24]) and f.uid=v.me and not f.published
    else coalesce(f.entry,f.id)=any(ids[1:24]) and f.published and not private.blocked_pair(v.me,f.uid) and
      case when f.crew is not null then private.in_crew(v.me,f.crew) and private.in_crew(f.uid,f.crew)
      else exists(select from public.entries e where e.id=f.entry and e.status='scored' and e.hidden_at is null and
        (e.user_id=v.me or (e.user_id in(select private.friend_ids(v.me)) and exists(select from public.votes b where b.voter=v.me and b.entry_id=e.id))))
      end end
$$;
revoke all on function private.has_gold(uuid),private.in_beta(uuid),private.in_crew(uuid,uuid),private.gold_visible(uuid),private.crew_average(uuid,date) from public,anon,authenticated,service_role;
revoke all on function public.gold_state_v1(),public.gold_action_v1(text,jsonb),public.gold_keys_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.gold_state_v1(),public.gold_action_v1(text,jsonb),public.gold_keys_v1(uuid[],boolean) to authenticated;
