-- Push notifications (supabase/functions/push sends them through Apple's APNs).
-- push_tokens: each phone's APNs device token and whose it is now; sandbox for a debug build (development APNs).
-- nudges: one friend nudging another to film, at most once per friend every nudge_gap_hours and nudges_per_day a day.

create table public.push_tokens (
  token text primary key check (token ~ '^[0-9a-f]{64,200}$'),
  user_id uuid not null references public.profiles on delete cascade,
  sandbox boolean not null default false,
  updated_at timestamptz not null default now()
);
create index push_tokens_user on public.push_tokens (user_id);
alter table public.push_tokens enable row level security; -- no policies: only the functions below and the service role
grant select, insert, update, delete on public.push_tokens to service_role;

create table public.nudges (
  id bigint generated always as identity primary key,
  from_user uuid not null references public.profiles on delete cascade,
  to_user uuid not null references public.profiles on delete cascade,
  at timestamptz not null default now()
);
create index nudges_from on public.nudges (from_user, at desc);
alter table public.nudges enable row level security;
grant select, insert, update, delete on public.nudges to service_role;

insert into public.settings (key, value) values ('nudge_gap_hours', '4'), ('nudges_per_day', '10');

-- This phone's token is now the caller's (a phone signed in to another account takes it over).
create function public.save_push_token(token text, sandbox boolean) returns void
language sql security definer set search_path = '' as $$
  insert into public.push_tokens (token, user_id, sandbox)
  values (save_push_token.token, (select auth.uid()), coalesce(save_push_token.sandbox, false))
  on conflict (token) do update set user_id = excluded.user_id, sandbox = excluded.sandbox, updated_at = now();
$$;

-- Signing out: this phone gets no more of the caller's pushes.
create function public.drop_push_token(token text) returns void
language sql security definer set search_path = '' as $$
  delete from public.push_tokens where token = drop_push_token.token and user_id = (select auth.uid());
$$;

-- The caller nudges a friend: refused unless friends, or too soon after nudging them, or past the day's limit.
-- Returns the caller's username for the push's words. The push function calls it as the caller, then sends.
create function public.nudge(friend uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  s jsonb := (select jsonb_object_agg(key, value) from public.settings);
  name text;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if nudge.friend is null or nudge.friend not in (select private.friend_ids(me)) then raise exception 'not_friends'; end if;
  -- One at a time per sender, so two quick taps cannot both pass the checks.
  perform pg_advisory_xact_lock(hashtext('nudge:' || me::text));
  if exists (select 1 from public.nudges n where n.from_user = me and n.to_user = nudge.friend
             and n.at > now() - make_interval(hours => (s->>'nudge_gap_hours')::int)) then
    raise exception 'too_soon';
  end if;
  if (select count(*) from public.nudges n where n.from_user = me and n.at > now() - interval '1 day')
     >= (s->>'nudges_per_day')::int then
    raise exception 'too_many';
  end if;
  insert into public.nudges (from_user, to_user) values (me, nudge.friend);
  select p.username into name from public.profiles p where p.id = me;
  return name;
end $$;

revoke execute on function public.save_push_token(text, boolean), public.drop_push_token(text), public.nudge(uuid)
  from public, anon, authenticated, service_role;
grant execute on function public.save_push_token(text, boolean), public.drop_push_token(text), public.nudge(uuid) to authenticated;
