-- Preserve build 24's 12-character invitations. New clients see a separate
-- six-character alias. Rotating or removing invalidates both versions.
create function private.crew_pin() returns text language plpgsql volatile set search_path='' as $$
declare b bytea; next_pin text;
begin
  loop
    b := uuid_send(gen_random_uuid());
    select string_agg(substr('ABCDEFGHJKLMNPQRSTUVWXYZ23456789',1+(get_byte(b,i)%32),1),'' order by i)
      into next_pin from generate_series(0,5) i;
    exit when not exists(select 1 from private.crews c where c.pin=next_pin);
  end loop;
  return next_pin;
end $$;
alter table private.crews add column pin text unique, add column open_join boolean not null default false,
  add column art text not null default 'friends', add column trophy text not null default 'The Traveling Cup';
alter table private.crews alter column pin set default private.crew_pin();
update private.crews set pin=default;
alter table private.crews alter column pin set not null;
create function private.refresh_crew_pin() returns trigger language plpgsql set search_path='' as $$
begin new.pin := private.crew_pin(); return new; end $$;
create trigger reset_pin before update of code on private.crews for each row
  when (old.code is distinct from new.code) execute function private.refresh_crew_pin();
create table private.crew_attempts (
  uid uuid primary key references public.profiles on delete cascade, started timestamptz not null, attempts int not null
);
create table private.crew_covers (
  id uuid primary key default gen_random_uuid(), uid uuid not null references public.profiles on delete cascade,
  created_at timestamptz not null default now(), crew uuid references private.crews on delete cascade
);
create index crew_covers_owner on private.crew_covers(uid,created_at);
alter table private.crews add column cover uuid references private.crew_covers(id) on delete set null;
-- Owner removals must also work for an open Crew, including older clients.
create table private.crew_removed (
  crew uuid references private.crews on delete cascade, uid uuid references public.profiles on delete cascade, primary key(crew,uid)
);
create function private.crew_removal() returns trigger language plpgsql set search_path='' as $$
begin
  if exists(select from private.crews c where c.id=old.crew and c.host=auth.uid() and c.host<>old.uid)
      and exists(select from public.profiles p where p.id=old.uid) then
    insert into private.crew_removed values(old.crew,old.uid) on conflict do nothing;
  end if;
  return old;
end $$;
create trigger after_remove after delete on private.crew_members for each row execute function private.crew_removal();
-- A new explicit invite can readmit a previously removed member.
create function private.crew_readmit() returns trigger language plpgsql set search_path='' as $$
begin delete from private.crew_removed where crew=new.crew and uid=new.uid; return new; end $$;
create trigger readmit after insert on private.crew_members for each row execute function private.crew_readmit();

-- Only invited testers can browse. Only directory metadata is disclosed.
create function public.crew_search_v1(term text default '', skip_count int default 0, for_war uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid := auth.uid();
begin
  if me is null or not private.in_beta(me) then return '[]'::jsonb; end if;
  if for_war is not null and not exists(select from private.crews where host=me and id=for_war and private.has_gold(me))
    then raise exception 'host_only'; end if;
  return (select coalesce(jsonb_agg(row_to_json(r)),'[]') from (
    select c.id,c.name,c.art,c.cover,c.open_join as "public",
      (select count(*) from private.crew_members m where m.crew=c.id) as players,
      private.in_crew(me,c.id) as joined,
      exists(select from private.crew_removed x where x.crew=c.id and x.uid=me) as removed
    from private.crews c where private.has_gold(c.host) and not private.blocked_pair(me,c.host)
      and strpos(lower(c.name),lower(left(btrim(coalesce(term,'')),30)))>0
      and (for_war is null or (c.host<>me and not exists(
        select from private.crew_wars w where w.day=private.contest_day()
          and for_war in (w.first_id,w.second_id) and c.id in(w.first_id,w.second_id))))
    order by lower(c.name),c.id limit 24 offset greatest(0,skip_count)
  ) r);
end $$;

-- Public and private refer to joining, never to the photos, prompt or roster.
create function public.gold_action_v2(op text,args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid(); c uuid := (args->>'crew')::uuid; other uuid := (args->>'target')::uuid;
  pic uuid := (args->>'cover')::uuid; art_name text := args->>'art'; d date := private.contest_day();
  words text := btrim(args->>'text'); matched private.crews; n int; file_id uuid;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if op='join' then
    words := upper(regexp_replace(words,'[[:space:]-]','','g'));
    if length(words)=12 then return public.gold_action_v1('join',jsonb_build_object('text',words)); end if;
    -- Return a value on misses. Throwing would roll back the rate limiter.
    insert into private.crew_attempts as a values(me,now(),1) on conflict(uid) do update
      set attempts=case when a.started<now()-interval '10 minutes' then 1 else a.attempts+1 end,
          started=case when a.started<now()-interval '10 minutes' then now() else a.started end
      returning attempts into n;
    if n>12 then return '{"error":"slow_down"}'::jsonb; end if;
    select * into matched from private.crews x where x.pin=words and (c is null or x.id=c)
      and private.has_gold(x.host) and not private.blocked_pair(me,x.host) for update;
    if not found then return '{"error":"no_crew"}'::jsonb; end if;
    return public.gold_action_v1('join',jsonb_build_object('text',matched.code));
  end if;
  if not private.in_beta(me) then raise exception 'invite_only'; end if;
  if op='join_public' then
    select * into matched from private.crews x where x.id=c and x.open_join and private.has_gold(x.host)
      and not private.blocked_pair(me,x.host) and not exists(
        select from private.crew_removed r where r.uid=me and r.crew=c) for update;
    if not found then raise exception 'code_required'; end if;
    return public.gold_action_v1('join',jsonb_build_object('text',matched.code));
  end if;
  if op not in ('create','customize','stage_cover','trophy','duel','decline') then
    return public.gold_action_v1(op,args);
  end if;
  if not private.has_gold(me) then raise exception 'gold_required'; end if;
  if op='stage_cover' then
    perform 1 from public.profiles where id=me for update;
    if (select count(*) from private.crew_covers where uid=me and created_at>now()-interval '1 day')>=24 then
      raise exception 'daily_limit'; end if;
    insert into private.crew_covers(uid) values(me) returning id into file_id;
    return jsonb_build_object('file',file_id);
  elsif op='create' then
    c := (public.gold_action_v1('create',args)->>'crew')::uuid;
  end if;
  -- Lock both sides in a stable order to serialize simultaneous challenges.
  if op='duel' then
    perform 1 from private.crews x where x.id in(c,other) order by x.id for update;
  end if;
  select * into matched from private.crews x where x.id=c and x.host=me for update;
  if not found then raise exception 'host_only'; end if;
  if op in ('create','customize') then
    art_name := coalesce(art_name,matched.art);
    if art_name not in ('friends','surf','sunset','court','alpine','swell','dusk','rally','orbit','desert') then raise exception 'bad_art'; end if;
    if pic is not null and pic is distinct from matched.cover then
      update private.crew_covers set crew=c where id=pic and uid=me and crew is null and created_at>now()-interval '30 minutes';
      if not found then raise exception 'bad_art'; end if;
    end if;
    update private.crews set art=art_name,cover=case when args ? 'cover' then pic else cover end,
      open_join=coalesce((args->>'public')::boolean,open_join) where id=c;
    return jsonb_build_object('crew',c);
  elsif op='trophy' then
    if words is null or length(words) not between 2 and 26 or exists(select from private.blocked_words w where words ~* ('\m'||w.word||'s?\M')) then raise exception 'bad_trophy'; end if;
    update private.crews set trophy=words where id=c;
  elsif op='decline' then
    delete from private.crew_wars where id=(args->>'war')::uuid and c in (first_id,second_id) and not accepted and day=d;
    if not found then raise exception 'no_crew'; end if;
  elsif op='duel' then
    if not exists(select from private.crews x where x.id=other and x.host<>me and private.has_gold(x.host)
      and not private.blocked_pair(me,x.host)) then raise exception 'no_crew'; end if;
    if not exists(select from private.crew_wars where c in(first_id,second_id) and other in(first_id,second_id) and day=d) then
      if (select count(*) from private.crew_wars where first_id=c and day=d)>=8 then raise exception 'war_limit'; end if;
      insert into private.crew_wars(first_id,second_id,day) values(c,other,d);
    end if;
  end if;
  return '{}'::jsonb;
end $$;

-- Retain the existing signed-media service, including its checks for Motion and Fourth Shots.
alter function public.gold_keys_v1(uuid[],boolean) set schema private;
revoke all on function private.gold_keys_v1(uuid[],boolean) from public,anon,authenticated,service_role;
create function public.gold_keys_v1(ids uuid[],writing boolean default false)
returns table(id uuid,obj text,film boolean) language sql stable security definer set search_path='' as $$
  select * from private.gold_keys_v1(ids,writing)
  union all
  select f.id,'entries/'||f.uid||'/gold/'||f.id||'.jpg',false from private.crew_covers f
    where f.id=any(ids[1:24]) and private.in_beta(auth.uid()) and private.has_gold(f.uid)
      and case when writing then f.uid=auth.uid() and f.crew is null and f.created_at>now()-interval '30 minutes'
        else exists(select from private.crews c where c.cover=f.id and c.host=f.uid and c.id=f.crew
          and not private.blocked_pair(auth.uid(),c.host)) end
$$;

create function public.gold_state_v2() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid := auth.uid(); base jsonb := public.gold_state_v1(); d date := private.contest_day();
begin
  if not private.in_beta(me) then return base; end if;
  return base || jsonb_build_object('crews',(
    select coalesce(jsonb_agg(item || jsonb_build_object('art',c.art,'cover',c.cover,'public',c.open_join,
      'code',case when c.host=me then c.pin end,'trophy',c.trophy,
      'wars',(select coalesce(jsonb_agg(war||jsonb_build_object('art',o.art,'cover',o.cover,'other',o.id)
                order by w.accepted desc,w.second_id=c.id desc,w.id),'[]')
         from jsonb_array_elements(item->'wars') war join private.crew_wars w on w.id=(war->>'id')::uuid
         join private.crews o on o.id=case when w.first_id=c.id then w.second_id else w.first_id end)
    ) order by c.created_at,c.id),'[]') from jsonb_array_elements(base->'crews') item
      join private.crews c on c.id=(item->>'id')::uuid
  ),'weekScores',case when private.has_gold(me) then (
    select jsonb_agg(coalesce(score,0) order by i) from generate_series(-6,0) i
      left join (select e.day,sum(e.score) as score from public.entries e where e.user_id=me and e.day between d-6 and d
        and e.status='scored' and e.hidden_at is null group by e.day) t on t.day=d+i
  ) else '[]'::jsonb end,
  'ratings',case when private.has_gold(me) then (
    select coalesce(jsonb_agg(row_to_json(dist)),'[]') from (
      select e.slot,v.stars,count(*) as n from public.entries e join public.votes v on v.entry_id=e.id
      where e.day=d and e.user_id=me and e.status='scored' and e.hidden_at is null
      group by e.slot,v.stars
    ) dist
  ) else '[]'::jsonb end);
end $$;

revoke all on function private.crew_pin(),private.refresh_crew_pin(),private.crew_removal(),private.crew_readmit()
  from public,anon,authenticated,service_role;
revoke all on function public.gold_state_v2(),public.gold_action_v2(text,jsonb),public.crew_search_v1(text,int,uuid),
  public.gold_keys_v1(uuid[],boolean) from public,anon,authenticated,service_role;
grant execute on function public.gold_state_v2(),public.gold_action_v2(text,jsonb),public.crew_search_v1(text,int,uuid),
  public.gold_keys_v1(uuid[],boolean) to authenticated;
