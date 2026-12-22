-- Gold, ready for everyone: Crews open to every account, prompts set days ahead (and picked for a host who sets none),
-- a Crew that outlives its host's membership, reports and a safety check on Crew pictures, store purchases, and pushes.
-- Older test builds call the same functions and keep working.

-- One switch for launch day. Off: the seven free days need no store, and a challenge pushes only to people already in
-- the test. On: Gold comes from the store (or a Golden Ticket) and pushes reach everyone.
create table private.gold_policy (singleton boolean primary key default true check (singleton),
  launched boolean not null default false);
insert into private.gold_policy default values;
create function private.gold_launched() returns boolean language sql stable set search_path = '' as $$
  select launched from private.gold_policy
$$;

-- Every account may find and join Crews.
create or replace function private.in_beta(who uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select from public.profiles where id=who)
$$;

-- ---------- store purchases ----------
-- What RevenueCat last said, apart from gold_testers.until_at (free days, Golden Tickets): neither overwrites the other.
create table private.gold_purchases (
  uid uuid primary key references public.profiles on delete cascade,
  until_at timestamptz, product text, store text, renews boolean not null default false, as_of timestamptz not null
);
create function private.gold_until(who uuid) returns timestamptz language sql stable set search_path = '' as $$
  select greatest((select until_at from private.gold_testers where uid=who),
                  (select until_at from private.gold_purchases where uid=who))
$$;
create or replace function private.has_gold(who uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select from public.profile_private where id=who and dev) or coalesce(private.gold_until(who)>now(),false)
$$;
-- functions/gold-store only. An answer older than the one kept changes nothing.
create function public.save_gold_purchase(who uuid, until_at timestamptz, product text, store text, renews boolean, as_of timestamptz)
returns void language sql security definer set search_path = '' as $$
  insert into private.gold_purchases as g
    select p.id, save_gold_purchase.until_at, save_gold_purchase.product, save_gold_purchase.store,
      coalesce(save_gold_purchase.renews,false), save_gold_purchase.as_of from public.profiles p where p.id=who
  on conflict (uid) do update set until_at=excluded.until_at, product=excluded.product, store=excluded.store,
    renews=excluded.renews, as_of=excluded.as_of where g.as_of<=excluded.as_of
$$;
create function private.trial_open() returns trigger language plpgsql set search_path='' as $$
begin
  if private.gold_launched() then raise exception 'store_only'; end if;
  return new;
end $$;
create trigger trial_open before update of tried on private.gold_testers for each row
  when (new.tried and not old.tried) execute function private.trial_open();

-- ---------- a Crew outlives its host's Gold ----------
-- A week as before, then its members can look but nothing new starts, until the host has Gold again.
create function private.crew_open(host uuid) returns boolean language sql stable set search_path = '' as $$
  select private.has_gold(host) or coalesce(private.gold_until(host)>now()-interval '7 days',false)
$$;
create or replace function private.in_crew(who uuid, which uuid) returns boolean language sql stable set search_path = '' as $$
  select exists(select from private.crew_members m join private.crews c on c.id=m.crew
    where m.uid=who and c.id=which and not private.blocked_pair(who,c.host))
$$;

-- ---------- prompts ----------
-- The easy ones from mobile/src/lib/fourthIdeas.ts, word for word (gold.test.mjs checks): what a Crew gets on a day its
-- host set nothing. 50 of them, 13 apart, so a Crew sees every one before any comes back.
create table private.fourth_ideas (n int primary key, words text not null);
insert into private.fourth_ideas select ord-1, words from unnest(array[
  'Make something tiny look terrifying.', 'Find a face where there isn’t one.', 'Give a vegetable a job.',
  'Photograph a terrible hiding spot.', 'Put a snack on trial. Show the evidence.',
  'Take a passport photo of something with no face.', 'Make two shoes look like they just broke up.',
  'Photograph the worst seat in the house.', 'Give your keys a much-needed vacation.',
  'Find something that looks like it’s judging you.', 'Stage a family portrait with fridge condiments.',
  'Show the dramatic last moments of an ice cube.', 'Sell us a single sock like a luxury car.',
  'Make a household item look deeply embarrassed.', 'Show what your alarm clock sees every morning.',
  'Find an object that’s trying its best.', 'Make your lunch look like a dating profile.',
  'Make your life look like an album cover.', 'Turn a reflection into a portal.',
  'Make two objects look like they’re in love.', 'Find a photo inside a photo.', 'Make a room look like a movie set.',
  'Line up two unrelated things so they become one.', 'Shoot a portrait with no person in it.',
  'Shoot a still life in just one color.', 'Hide a perfectly round object in plain sight.',
  'Make the smallest thing in the room look enormous.', 'Make a hand look like part of the landscape.',
  'Frame something ordinary like a museum exhibit.', 'Tell a love story using only two colors.',
  'Make it look like gravity stopped.', 'Make a mess look expensive.', 'Show us what the group chat feels like.',
  'Catch a pillow in midair.', 'Make a perfectly normal hallway feel haunted.',
  'Show us the aftermath of a very small party.', 'Make dinner look like a science experiment.',
  'Find the wildest combination of patterns you can.', 'Catch a shadow doing something suspicious.',
  'Make the contents of a drawer look like a treasure hunt.', 'Make a perfectly timed blur.',
  'Find order in the messiest thing you can see.', 'Show the view from your childhood height.',
  'Find a sign that time has passed.', 'Photograph the most worn-out thing you still love.',
  'Find something that smells like a memory.', 'Take a photo your future self would want to keep.',
  'Photograph something that reminds you of summer break.', 'Show the oldest thing you still use every day.',
  'Capture what a Saturday morning used to feel like.'
]) with ordinality as t(words,ord);
create function private.fourth_prompt(which uuid, on_day date) returns text language sql stable set search_path = '' as $$
  select coalesce((select prompt from private.fourth_prompts where crew=which and day=on_day),
    (select words from private.fourth_ideas
      where n=((abs(hashtext(which::text)::bigint)+(on_day-date '2026-01-01')*13)%50)::int))
$$;

-- ---------- reports and the safety check ----------
-- A Crew picture (a Fourth Shot, a banner) is shown to nobody until functions/gold-media has had it looked at, once.
alter table private.gold_files add column hidden_at timestamptz, add column checked_at timestamptz,
  add column refused boolean not null default false, add column tries int not null default 0;
alter table private.crew_covers add column checked_at timestamptz,
  add column refused boolean not null default false, add column tries int not null default 0;
alter table private.crews add column hidden_at timestamptz; -- reported: out of the directory, its banner off
alter table public.reports add column gold_file uuid references private.gold_files on delete set null,
  add column crew uuid references private.crews on delete set null;
create index reports_gold_file on public.reports (gold_file) where gold_file is not null;
create index reports_crew on public.reports (crew) where crew is not null;

-- These go to the same AI as an entry, so they need the same yes.
create function private.picture_rules() returns trigger language plpgsql set search_path='' as $$
begin
  if not exists(select from public.profile_private where id=new.uid and ai_consent_at is not null) then
    raise exception 'no_consent'; end if;
  if tg_table_name='gold_files' and not (select private.crew_open(c.host) from private.crews c where c.id=new.crew) then
    raise exception 'crew_asleep'; end if;
  return new;
end $$;
create trigger picture_rules before insert on private.gold_files for each row when (new.crew is not null)
  execute function private.picture_rules();
create trigger picture_rules before insert on private.crew_covers for each row execute function private.picture_rules();

create function private.reported(who uuid, which uuid) returns boolean language sql stable set search_path='' as $$
  select exists(select from public.reports where reporter=who and gold_file=which)
$$;
create function public.report_gold(kind text, target uuid, reason text) returns void
language plpgsql security definer set search_path='' as $$
declare me uuid := auth.uid(); f private.gold_files; c private.crews; why text := left(coalesce(nullif(btrim(reason),''),'no reason given'),500);
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if kind='crew' then
    select * into c from private.crews x where x.id=target and not private.blocked_pair(me,x.host);
    if not found then raise exception 'not_found'; end if;
    insert into public.reports(reporter,target_user,crew,reason) values(me,c.host,c.id,why);
    if (select count(distinct r.reporter) from public.reports r where r.crew=c.id and r.gold_file is null and r.handled_at is null)>=3 then
      update private.crews set hidden_at=coalesce(hidden_at,now()), cover=null where id=c.id;
    end if;
    return;
  end if;
  -- Only what they can see: a Fourth Shot in their Crew, a friend's Motion clip.
  select * into f from private.gold_files x where x.published and x.uid<>me and not private.blocked_pair(me,x.uid) and
    case kind when 'photo' then x.id=target and private.in_crew(me,x.crew)
              when 'motion' then x.entry=target and x.uid in(select private.friend_ids(me)) else false end;
  if not found then raise exception 'not_found'; end if;
  insert into public.reports(reporter,target_user,gold_file,crew,reason) values(me,f.uid,f.id,f.crew,why);
  -- Few people can see these, so two are enough; someone who is in it needs nobody else.
  if why='I''m in this photo' or (select count(distinct r.reporter) from public.reports r where r.gold_file=f.id and r.handled_at is null)>=2 then
    update private.gold_files set hidden_at=coalesce(hidden_at,now()) where id=f.id;
  end if;
end $$;

-- functions/gold-media only: takes one of six looks at a picture nobody has checked yet, and keeps the answer.
-- ponytail: viewers arriving in the same second each spend a look; a claim like claim_judge's if Crews get busy.
create function public.gold_check_start(which uuid) returns text language plpgsql security definer set search_path='' as $$
declare owner uuid;
begin
  update private.gold_files f set tries=tries+1 where f.id=which and f.crew is not null and f.checked_at is null and not f.refused
    and f.tries<6 returning f.uid into owner;
  if owner is null then
    update private.crew_covers f set tries=tries+1 where f.id=which and f.checked_at is null and not f.refused
      and f.tries<6 returning f.uid into owner;
  end if;
  if not exists(select from public.profile_private where id=owner and ai_consent_at is not null) then return null; end if;
  return 'entries/'||owner||'/gold/'||which;
end $$;
create function public.gold_check_done(which uuid, ok boolean) returns void language plpgsql security definer set search_path='' as $$
begin
  update private.gold_files set checked_at=case when ok then now() end, refused=not ok where id=which and checked_at is null;
  update private.crew_covers set checked_at=case when ok then now() end, refused=not ok where id=which and checked_at is null;
  if not ok then update private.crews set cover=null where cover=which; end if;
end $$;

create function public.gold_keys_v2(ids uuid[],writing boolean default false)
returns table(id uuid,obj text,film boolean,file uuid,checked boolean) language sql stable security definer set search_path='' as $$
  with viewer as (select auth.uid() me)
  select coalesce(f.entry,f.id), 'entries/'||f.uid||'/gold/'||f.id||case when f.entry is not null then '.mp4'
      when f.checked_at is not null then '.ok.jpg' else '.jpg' end,
    f.entry is not null, f.id, f.entry is not null or f.checked_at is not null
  from private.gold_files f cross join viewer v
  where private.in_beta(v.me) and f.day=private.contest_day() and
    case when writing then f.id=any(ids[1:24]) and f.uid=v.me and not f.published
    else coalesce(f.entry,f.id)=any(ids[1:24]) and f.published and f.hidden_at is null and not f.refused
      and not private.blocked_pair(v.me,f.uid) and not private.reported(v.me,f.id) and
      case when f.crew is not null then private.in_crew(v.me,f.crew) and private.in_crew(f.uid,f.crew)
      else exists(select from public.entries e where e.id=f.entry and e.status='scored' and e.hidden_at is null and
        (e.user_id=v.me or (e.user_id in(select private.friend_ids(v.me)) and exists(select from public.votes b where b.voter=v.me and b.entry_id=e.id))))
      end end
  union all
  select f.id,'entries/'||f.uid||'/gold/'||f.id||case when f.checked_at is not null then '.ok.jpg' else '.jpg' end,false,f.id,f.checked_at is not null
    from private.crew_covers f cross join viewer v
    where f.id=any(ids[1:24]) and private.in_beta(v.me) and not f.refused
      and case when writing then f.uid=v.me and f.crew is null and private.has_gold(v.me) and f.created_at>now()-interval '30 minutes'
        else exists(select from private.crews c where c.cover=f.id and c.host=f.uid and c.id=f.crew
          and not private.blocked_pair(v.me,c.host)) end
$$;
create or replace function public.gold_keys_v1(ids uuid[],writing boolean default false)
returns table(id uuid,obj text,film boolean) language sql stable security definer set search_path='' as $$
  select k.id,k.obj,k.film from public.gold_keys_v2(ids,writing) k
$$;

-- ---------- pushes ----------
-- What an action owes other people, written with it and handed to functions/push when the person who acted asks. The key
-- keeps each to one a day, whatever is undone and done again.
create table private.gold_pushes (
  target uuid references public.profiles on delete cascade, kind text, ref uuid, day date default private.contest_day(),
  actor uuid not null references public.profiles on delete cascade, crew uuid, title text not null, body text not null,
  sent boolean not null default false, created_at timestamptz not null default now(), primary key(target,kind,ref,day)
);
create index gold_pushes_waiting on private.gold_pushes (actor) where not sent;
create function private.tell(actor uuid,target uuid,kind text,ref uuid,crew uuid,title text,body text) returns void
language sql set search_path='' as $$
  insert into private.gold_pushes(actor,target,kind,ref,crew,title,body)
    select tell.actor,tell.target,tell.kind,tell.ref,tell.crew,tell.title,tell.body
    where tell.actor<>tell.target and not private.blocked_pair(tell.actor,tell.target)
      and (private.gold_launched() or exists(select from private.gold_testers t where t.uid=tell.target))
  on conflict do nothing
$$;
create function private.tell_challenge() returns trigger language plpgsql set search_path='' as $$
begin
  perform private.tell(new.sender,new.target,'challenge',new.sender,null,
    (select username from public.profiles where id=new.sender)||' challenged you.',
    'higher score on "'||coalesce(public.shot_words(new.day,new.slot),'today''s shot')||'" wins.');
  return null;
end $$;
create trigger tell_challenge after insert on private.gold_challenges for each row execute function private.tell_challenge();
create function private.tell_war() returns trigger language plpgsql set search_path='' as $$
declare a private.crews; b private.crews;
begin
  select * into a from private.crews where id=new.first_id;
  select * into b from private.crews where id=new.second_id;
  if tg_op='INSERT' then
    perform private.tell(a.host,b.host,'war',a.id,b.id,a.name||' challenged '||b.name||'.','accept it in Crew Wars.');
  elsif new.accepted and not old.accepted then
    perform private.tell(b.host,p.uid,'war_on',new.id,p.crew,a.name||' vs '||b.name||'.','the war is on. your three shots count.')
      from private.war_players p where p.war=new.id;
  end if;
  return null;
end $$;
create trigger tell_war after insert or update of accepted on private.crew_wars for each row execute function private.tell_war();
create function private.tell_fourth() returns trigger language plpgsql set search_path='' as $$
begin
  perform private.tell(new.uid,m.uid,'fourth',c.id,c.id,c.name||': today''s Fourth Shot.',
      (select username from public.profiles where id=new.uid)||' went first. "'||private.fourth_prompt(c.id,new.day)||'"')
    from private.crews c join private.crew_members m on m.crew=c.id
    where c.id=new.crew and not exists(select from private.gold_files f where f.crew=c.id and f.uid=m.uid and f.day=new.day and f.published);
  return null;
end $$;
create trigger tell_fourth after update of published on private.gold_files for each row
  when (new.published and not old.published and new.crew is not null) execute function private.tell_fourth();
create function public.take_gold_pushes(who uuid) returns table(target uuid,kind text,crew uuid,title text,body text)
language sql security definer set search_path='' as $$
  update private.gold_pushes p set sent=true where p.actor=who and not p.sent and p.created_at>now()-interval '1 hour'
  returning p.target,p.kind,p.crew,p.title,p.body
$$;
alter table public.profile_private drop constraint profile_private_push_off_check;
alter table public.profile_private add constraint profile_private_push_off_check
  check (push_off <@ array['request','comment','nudge','reel','crew']);

-- ---------- what the app calls ----------
-- Every listed Crew, busiest first, private ones too. Still only directory facts: how many played today, never who.
create or replace function public.crew_search_v1(term text default '', skip_count int default 0, for_war uuid default null)
returns jsonb language plpgsql stable security definer set search_path='' as $$
declare me uuid := auth.uid(); d date := private.contest_day();
begin
  if me is null or not private.in_beta(me) then return '[]'::jsonb; end if;
  if for_war is not null and not exists(select from private.crews where host=me and id=for_war and private.has_gold(me))
    then raise exception 'host_only'; end if;
  return (select coalesce(jsonb_agg(row_to_json(r)),'[]') from (
    select c.id,c.name,c.art,c.cover,c.open_join as "public",
      (select count(*) from private.crew_members m where m.crew=c.id) as players,
      (select count(distinct e.user_id) from private.crew_members m join public.entries e on e.user_id=m.uid
        where m.crew=c.id and e.day=d and e.status='scored' and e.hidden_at is null) as today,
      private.in_crew(me,c.id) as joined,
      exists(select from private.crew_removed x where x.crew=c.id and x.uid=me) as removed
    from private.crews c where private.has_gold(c.host) and c.hidden_at is null and not private.blocked_pair(me,c.host)
      and not exists(select from public.reports x where x.reporter=me and x.crew=c.id and x.gold_file is null)
      and strpos(lower(c.name),lower(left(btrim(coalesce(term,'')),30)))>0
      and (for_war is null or (c.host<>me and not exists(
        select from private.crew_wars w where w.day=d
          and for_war in (w.first_id,w.second_id) and c.id in(w.first_id,w.second_id))))
    order by players desc,lower(c.name),c.id limit 24 offset greatest(0,skip_count)
  ) r);
end $$;

alter function public.gold_action_v2(text,jsonb) set schema private;
revoke all on function private.gold_action_v2(text,jsonb) from public,anon,authenticated,service_role;
create function public.gold_action_v2(op text,args jsonb default '{}') returns jsonb
language plpgsql security definer set search_path='' as $$
declare
  me uuid := auth.uid(); c uuid := (args->>'crew')::uuid; d date := private.contest_day();
  other uuid := (args->>'target')::uuid; words text := nullif(btrim(args->>'text'),''); on_day date;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if op='prompt' then
    -- Today and the six days after it. No words: back to the one picked for that day.
    if not private.has_gold(me) then raise exception 'gold_required'; end if;
    perform 1 from private.crews x where x.id=c and x.host=me for update;
    if not found then raise exception 'host_only'; end if;
    on_day := coalesce((args->>'day')::date,d);
    if on_day not between d and d+6 then raise exception 'bad_day'; end if;
    if on_day=d and exists(select from private.gold_files f where f.crew=c and f.day=d) then raise exception 'prompt_locked'; end if;
    if words is null then
      delete from private.fourth_prompts where crew=c and day=on_day;
    else
      if length(words) not between 3 and 100 or exists(select from private.blocked_words w where words ~* ('\m'||w.word||'s?\M')) then raise exception 'bad_prompt'; end if;
      insert into private.fourth_prompts values(c,on_day,words) on conflict(crew,day) do update set prompt=words;
    end if;
    return '{}'::jsonb;
  elsif op='prepare' and c is not null and private.in_crew(me,c) then
    -- The day's own pick is written down with the first shot, so it can no longer change under it.
    insert into private.fourth_prompts values(c,d,private.fourth_prompt(c,d)) on conflict do nothing;
  elsif op in('remove','close') and not private.has_gold(me) then
    -- A host whose Gold ended can still put someone out, or close up.
    perform 1 from private.crews x where x.id=c and x.host=me for update;
    if not found then raise exception 'host_only'; end if;
    if op='close' then delete from private.crews where id=c;
    elsif other<>me then
      delete from private.crew_members where uid=other and crew=c;
      delete from private.gold_files where uid=other and crew=c;
      update private.crews set code=default where id=c;
    end if;
    return '{}'::jsonb;
  end if;
  return private.gold_action_v2(op,args);
end $$;

-- As before, with a War kept on screen through the other host's grace week.
create or replace function private.match_cards(which uuid, viewer uuid, d date) returns jsonb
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
  where which in(w.first_id,w.second_id) and private.crew_open(o.host) and not private.blocked_pair(viewer,o.host)
    and ((w.accepted and w.starts+w.duration>d-14) or (not w.accepted and w.day+w.duration>d
      and (w.duration=7 or private.contest_now()<private.contest_closes(d))))
$$;

-- `asleep`: read-only until the host has Gold again. `ends`: when it will be, while the host's grace week runs.
-- `week`, for the host: today and six days of prompts, each their own or picked (auto).
create or replace function public.gold_state_v2() returns jsonb language plpgsql stable security definer set search_path='' as $$
declare base jsonb:=private.gold_state_v2(); me uuid:=auth.uid(); d date:=private.contest_day();
begin
  if not private.in_beta(me) then return base; end if;
  return base||jsonb_build_object(
    'trial',(base->>'trial')::boolean and not private.gold_launched(),
    'until',private.gold_until(me),
    'plan',(select jsonb_build_object('product',g.product,'store',g.store,'renews',g.renews,'until',g.until_at)
      from private.gold_purchases g where g.uid=me and g.until_at>now()),
    'crews',(select coalesce(jsonb_agg(item||jsonb_build_object(
      'wars',private.match_cards(c.id,me,d),'pastCups',private.past_cups(c.id,me,d),
      'asleep',not private.crew_open(c.host),
      'ends',case when private.crew_open(c.host) and not private.has_gold(c.host) then private.gold_until(c.host)+interval '7 days' end,
      'prompt',case when private.crew_open(c.host) then private.fourth_prompt(c.id,d) end,
      'week',case when c.host=me then (select jsonb_agg(jsonb_build_object('day',d+i,'prompt',private.fourth_prompt(c.id,d+i),
        'auto',not exists(select from private.fourth_prompts f where f.crew=c.id and f.day=d+i)) order by i) from generate_series(0,6) i) end,
      'refused',exists(select from private.gold_files f where f.crew=c.id and f.uid=me and f.day=d and f.published and f.refused),
      'photos',(select coalesce(jsonb_agg(photo order by n),'[]') from jsonb_array_elements(item->'photos') with ordinality as t(photo,n)
        join private.gold_files f on f.id=(photo->>'id')::uuid
        where f.hidden_at is null and not f.refused and not private.reported(me,f.id))
      ) order by ord),'[]')
    from jsonb_array_elements(base->'crews') with ordinality as teams(item,ord) join private.crews c on c.id=(item->>'id')::uuid));
end $$;

revoke all on private.gold_policy,private.gold_purchases,private.fourth_ideas,private.gold_pushes from public,anon,authenticated,service_role;
revoke all on function private.gold_launched(),private.gold_until(uuid),private.trial_open(),private.crew_open(uuid),
  private.fourth_prompt(uuid,date),private.picture_rules(),private.reported(uuid,uuid),
  private.tell(uuid,uuid,text,uuid,uuid,text,text),private.tell_challenge(),private.tell_war(),private.tell_fourth()
  from public,anon,authenticated,service_role;
revoke all on function public.save_gold_purchase(uuid,timestamptz,text,text,boolean,timestamptz),public.gold_check_start(uuid),
  public.gold_check_done(uuid,boolean),public.take_gold_pushes(uuid),public.report_gold(text,uuid,text),
  public.gold_keys_v2(uuid[],boolean),public.gold_action_v2(text,jsonb) from public,anon,authenticated,service_role;
grant execute on function public.save_gold_purchase(uuid,timestamptz,text,text,boolean,timestamptz),public.gold_check_start(uuid),
  public.gold_check_done(uuid,boolean),public.take_gold_pushes(uuid) to service_role;
grant execute on function public.report_gold(text,uuid,text),public.gold_keys_v2(uuid[],boolean),public.gold_action_v2(text,jsonb) to authenticated;
