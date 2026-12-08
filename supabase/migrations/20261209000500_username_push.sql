-- Changing your username, and pushes for friend requests and comments with a switch for each kind of push.
-- 1. change_username(name): the checks create_profile makes (format, word filter, taken), at most once in 30 days
--    (name_cooldown). profiles.username_changed_at: when it last changed; null for never.
-- 2. profile_private.push_off: the kinds of push you turned off in Profile: 'request' (a friend request), 'comment' (on
--    your reel), 'nudge', 'reel' (ready, or couldn't be made). supabase/functions/push skips those. The request and
--    comment pushes come from two Database Webhooks set up in the dashboard (they carry the service key, which stays out
--    of this public repo): friendships INSERT and comments INSERT, each a POST to supabase/functions/push/event.

-- 1. Username changes.
alter table public.profiles add column if not exists username_changed_at timestamptz;

create or replace function public.change_username(name text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
begin
  if me is null then raise exception 'not_signed_in'; end if;
  if not coalesce(lower(change_username.name) ~ '^[a-z0-9._]{3,20}$', false) then raise exception 'bad_username'; end if;
  if private.has_blocked_word(change_username.name) then raise exception 'blocked_word'; end if;
  -- The name you have already: nothing changes, and the 30 days don't start.
  if exists (select 1 from public.profiles p where p.id = me and p.username::text = lower(change_username.name)) then
    return;
  end if;
  -- The 30 days are checked in the update itself, so two quick saves can't both pass.
  update public.profiles p set username = lower(change_username.name), username_changed_at = now()
  where p.id = me and (p.username_changed_at is null or p.username_changed_at <= now() - interval '30 days');
  if not found then raise exception 'name_cooldown'; end if;
exception when unique_violation then
  raise exception 'username_taken';
end $$;
revoke execute on function public.change_username(text) from public, anon, authenticated, service_role;
grant execute on function public.change_username(text) to authenticated;

-- 2. Push switches. Read with the rest of profile_private (read own); the app writes only this column of it here.
alter table public.profile_private add column if not exists push_off text[] not null default '{}'
  check (push_off <@ array['request', 'comment', 'nudge', 'reel']);
grant update (push_off) on public.profile_private to authenticated;
