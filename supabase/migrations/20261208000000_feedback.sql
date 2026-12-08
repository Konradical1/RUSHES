-- Build 4: tester feedback and kept clips (docs/superpowers/specs/2026-12-07-tester-feedback-design.md).
-- 1. feedback: the "how was it?" card (one row per reel and author, at_s null) and notes pinned to a second of the reel. Only the
--    author reads or writes their rows, and only on their own reels; Konrad reads them with the service role (the Studio).
--    The app writes the card through save_card and notes with plain insert and delete.
-- 2. jobs.keep and jobs.kept_at: the tester said share these clips (set_keep), and when the worker put its copies in
--    keep/{user_id}/{job_id}/. The worker deletes them once keep goes off again, and the account deletion deletes keep/{uid}/.

create table public.feedback (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles on delete cascade,
  reel_id uuid not null references public.reels on delete cascade,
  at_s numeric check (at_s >= 0),              -- null: the "how was it?" answer for the whole reel; set: a note at that second
  rating int check (rating between 1 and 5),   -- only on the whole-reel row
  chips text[] not null default '{}',          -- only on the whole-reel row: too_fast, too_slow, wrong_clips, missed_best, ...
  text text check (char_length(text) <= 2000),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  check (at_s is null or (text is not null and char_length(btrim(text)) > 0 and rating is null and chips = '{}'))
);
create unique index feedback_one_card on public.feedback (reel_id, user_id) where at_s is null;
create index feedback_user on public.feedback (user_id);

alter table public.feedback enable row level security;
create policy "read own" on public.feedback for select to authenticated
  using (user_id = (select auth.uid()));
-- On a reel of their own: the reels sub-select runs under the reels policy, so the user_id check is what keeps a friend's
-- posted reel out.
create policy "write own, on own reels" on public.feedback for insert to authenticated
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.reels r where r.id = feedback.reel_id and r.user_id = (select auth.uid())));
create policy "update own, on own reels" on public.feedback for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid())
              and exists (select 1 from public.reels r where r.id = feedback.reel_id and r.user_id = (select auth.uid())));
create policy "delete own" on public.feedback for delete to authenticated
  using (user_id = (select auth.uid()));
-- A new table gets no rights for the API roles (20261201000001_grants.sql granted only the tables there were then).
grant select, insert, update, delete on public.feedback to authenticated, service_role;

-- The card: one row per reel and author, written again each time. Invoker, so the policies above hold it to the caller's reels.
create function public.save_card(reel uuid, rating int, chips text[], text text) returns public.feedback
language sql security invoker set search_path = '' as $$
  insert into public.feedback (reel_id, rating, chips, text)
  values (save_card.reel, save_card.rating, coalesce(save_card.chips, '{}'), save_card.text)
  on conflict (reel_id, user_id) where at_s is null do update
    set rating = excluded.rating, chips = excluded.chips, text = excluded.text, updated_at = now()
  returning *
$$;

alter table public.jobs add column keep boolean not null default false;  -- the tester said share these clips
alter table public.jobs add column kept_at timestamptz;                  -- set by the worker once the copies are in keep/
-- The worker asks every minute for jobs whose clips are kept but no longer shared.
create index jobs_unkept on public.jobs (id) where kept_at is not null and not keep;

-- The owner, in any status: on right after open_job or create_job when the switch is on, off from "stop sharing".
-- jobs has no write policy for users, so this is the only way they change it.
create function public.set_keep(job uuid, "on" boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  update public.jobs set keep = coalesce(set_keep."on", false)
  where id = set_keep.job and user_id = (select auth.uid());
  if not found then raise exception 'not_found'; end if;
end $$;

-- Signed-in users only, like the other app RPCs (Supabase grants execute on new functions to everyone by default).
revoke execute on function public.save_card(uuid, int, text[], text), public.set_keep(uuid, boolean)
  from public, anon, authenticated, service_role;
grant execute on function public.save_card(uuid, int, text[], text), public.set_keep(uuid, boolean) to authenticated;
