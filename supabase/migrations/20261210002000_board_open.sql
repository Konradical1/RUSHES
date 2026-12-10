-- Open board (Konrad 2026-12-10, for App Review: a reviewer can't see the leaderboard before entering a photo): while
-- settings.board_open is true, everyone sees every photo on the boards and someone's three, and may vote, without
-- entering one first. Turn it off with:
--   update public.settings set value = 'false' where key = 'board_open';
-- The app asks board_open() with my_day, so the switch needs no new build.

insert into public.settings (key, value) values ('board_open', 'true')
on conflict (key) do update set value = excluded.value;

create function private.board_open() returns boolean
language sql stable security definer set search_path = '' as $$
  select coalesce((select s.value = 'true'::jsonb from public.settings s where s.key = 'board_open'), false)
$$;
revoke execute on function private.board_open() from public, anon, authenticated, service_role;

create function public.board_open() returns boolean
language sql stable security definer set search_path = '' as $$ select private.board_open() $$;
revoke execute on function public.board_open() from public, anon, service_role;
grant execute on function public.board_open() to authenticated;

-- 20261210000200_contest.sql's unlocked(), plus the switch.
create or replace function private.unlocked(uid uuid, d date) returns boolean
language sql stable security definer set search_path = '' as $$
  select private.board_open() or exists (select 1 from public.entries e
                 where e.user_id = unlocked.uid and e.day = unlocked.d and e.status = 'scored' and e.hidden_at is null)
$$;
