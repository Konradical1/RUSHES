-- Your own reel (docs/ui-plan-2026-12-08.md, features 11, 12 and 19).
-- 1. Delete: the author may delete their reel. The app goes through supabase/functions/media (reel-delete), which
--    removes the video and poster from the bucket first, then the row. Likes, comments, feedback and views go with it;
--    jobs and reports keep a null reel_id. The day's done job still counts toward create_job's per-day limit, so no new
--    reel of that day can be made (the app says so before it deletes). Deploy this before the media function.
-- 2. Caption: the author may change the title (the engine's line under the reel). 100 characters at most and the
--    shared word filter, for the author's own edits only: a remake (finish_job, as the service role) writes the
--    engine's new line as it is.
-- 3. Seen by: reel_views, one row per friend who watched a reel for 2 seconds. Only the reel's author reads them, minus
--    people either side blocked; a viewer can't see their own rows, and nobody can mark their own reel seen.

-- 1. grants.sql already granted delete on reels; this policy is what lets the author use it.
drop policy if exists "author deletes" on public.reels;
create policy "author deletes" on public.reels for delete to authenticated
  using (user_id = (select auth.uid()));

-- 2. Column rights add up: posted_at stays writable, video_key and the rest stay not.
grant update (title) on public.reels to authenticated;

create or replace function private.check_caption() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if (select auth.uid()) is null then return new; end if; -- the worker or the dashboard, not a person
  if char_length(new.title) > 100 then raise exception 'too_long'; end if;
  if private.has_blocked_word(new.title) then raise exception 'blocked_word'; end if;
  return new;
end $$;
revoke execute on function private.check_caption() from public, anon, authenticated, service_role;
drop trigger if exists check_caption on public.reels;
create trigger check_caption before update of title on public.reels
  for each row when (new.title is distinct from old.title) execute function private.check_caption();

-- 3.
create table if not exists public.reel_views (
  reel_id uuid not null references public.reels on delete cascade,
  user_id uuid not null references public.profiles on delete cascade,
  at timestamptz not null default now(),
  primary key (reel_id, user_id)
);
alter table public.reel_views enable row level security;
-- The reels sub-select runs under the reels policy: a friend's posted reel. The user_id check keeps your own out.
drop policy if exists "watched" on public.reel_views;
create policy "watched" on public.reel_views for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.reels r where r.id = reel_views.reel_id and r.user_id <> (select auth.uid())));
drop policy if exists "author reads" on public.reel_views;
create policy "author reads" on public.reel_views for select to authenticated
  using (exists (select 1 from public.reels r where r.id = reel_views.reel_id and r.user_id = (select auth.uid()))
         and not private.blocked_pair((select auth.uid()), user_id));
-- A new table gets no rights for the API roles (20261201000001_grants.sql granted only the tables there were then).
-- The app inserts with on conflict do nothing (a second watch), which needs no update right.
grant select, insert on public.reel_views to authenticated;
