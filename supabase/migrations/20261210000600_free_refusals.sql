-- Only swapping out a photo that got in uses a swap: 3 a shot a day (Konrad 2026-12-10: "if there is no photo then it
-- should not give you a limit, lets do 3 swaps per category"). A photo the judge sent back, for any reason (face,
-- unsafe, screenshot), is no photo, so the next one keeps the old count. ponytail: 20 free goes a shot a day is the
-- backstop so nobody can loop the judge (60 calls a shot at most); nobody trying for real gets near it.
-- Same names, arguments and return tables, so `create or replace` keeps their rights.
alter table public.entries rename column faces to free_goes;
alter table public.entries drop constraint entries_faces_check;
alter table public.entries add constraint entries_free_goes_check check (free_goes between 0 and 20);

create or replace function public.enter(slot int, taken_at timestamptz)
returns table (entry_id uuid, photo_key text, old_key text, swaps_left int)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  consent boolean;
  dev boolean;
  d date;
  prev public.entries;
  nid uuid := gen_random_uuid();
  nkey text;
  free boolean;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  -- A house player enters only through open_day.
  if not exists (select 1 from public.profiles p where p.id = me and not p.house) then raise exception 'no_profile'; end if;
  if enter.slot is null or enter.slot not between 0 and 2 then raise exception 'bad_slot'; end if;
  select p.ai_consent_at is not null, p.dev into consent, dev from public.profile_private p where p.id = me;
  if not coalesce(consent, false) then raise exception 'no_consent'; end if;
  perform private.settle();
  d := private.contest_day();
  -- A dev account enters after 21:00 too, with anything from the last 24 hours.
  -- ponytail: the server trusts the phone's taken_at.
  if not dev and not private.contest_open() then raise exception 'closed'; end if;
  if enter.taken_at is null or enter.taken_at > private.contest_now() + interval '5 minutes'
     or (case when dev then enter.taken_at < private.contest_now() - interval '24 hours'
              else (enter.taken_at at time zone 'America/New_York')::date <> d end) then
    raise exception 'not_today';
  end if;

  perform pg_advisory_xact_lock(hashtext('enter:' || me));
  select * into prev from public.entries e where e.user_id = me and e.day = d and e.slot = enter.slot for update;
  if private.shut(me, d) then raise exception 'closed'; end if; -- closed while this waited for the row
  free := prev.status = 'refused' and prev.free_goes < 20; -- null with no row before: the first photo
  if prev.swaps >= 3 and not coalesce(free, false) then raise exception 'no_swaps'; end if;
  -- A dev account's swap on a closed day: the old photo's points leave with it.
  if prev.counted <> 0 then update public.profiles p set points = p.points - prev.counted where p.id = me; end if;
  delete from public.entries e where e.id = prev.id;
  nkey := 'entries/' || me || '/' || nid || '.jpg';
  insert into public.entries (id, user_id, day, slot, photo_key, taken_at, swaps, free_goes, bonus)
  values (nid, me, d, enter.slot, nkey, enter.taken_at,
    case when free then prev.swaps else coalesce(prev.swaps + 1, 0) end,
    coalesce(prev.free_goes, 0) + case when free then 1 else 0 end, private.bonus(me, d))
  returning swaps into prev.swaps;

  -- Bits 1 thing, 2 place, 4 moment, on the person's own local day: profile_cards.shots_today, the friends' rings and
  -- the days webhook push read it there. ponytail: a West Coast entry made after 21:00 local counts toward the local
  -- day; an NY-keyed column if anyone notices.
  insert into public.days as x (user_id, day, shots) values (me, private.today(me), (1 << enter.slot)::smallint)
  on conflict (user_id, day) do update set shots = x.shots | excluded.shots;

  return query select nid, nkey, prev.photo_key, 3 - prev.swaps::int;
end $$;

create or replace function public.my_day()
returns table (day date, slot smallint, entry_id uuid, status text, refused text, fits smallint, creative smallint,
               funny smallint, craft smallint, ai int, votes int, bonus int, score int, line text, swaps_left int,
               rank int, hidden boolean)
language plpgsql security definer set search_path = '' as $$
#variable_conflict use_column
declare
  me uuid := (select auth.uid());
  d date;
begin
  perform private.settle();
  d := private.contest_day();
  return query
  select e.day, e.slot, e.id, e.status, e.refused, e.fits, e.creative, e.funny, e.craft, e.ai::int, e.votes::int,
    e.bonus::int, e.score::int, e.line, 3 - e.swaps + case when e.status = 'refused' and e.free_goes < 20 then 1 else 0 end,
    case when e.status = 'scored' and e.hidden_at is null then
      (select count(*)::int + 1 from public.entries o
       where o.day = e.day and o.slot = e.slot and o.status = 'scored' and o.hidden_at is null and o.score > e.score)
    end,
    e.hidden_at is not null
  from public.entries e
  where e.user_id = me and e.day = d
  order by e.slot;
end $$;
