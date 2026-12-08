-- Who liked a reel: the comments sheet says "liked by a, b and 3 more", newest first.
-- 1. When each like was given. Likes from before this read as given now.
-- 2. A like from someone either side blocked no longer shows or counts (comments already work this way). reel_cards
--    counts likes under the reader's rights, so its like_count follows.

-- 1. The time is the server's: the app sends only the reel and itself.
alter table public.likes add column if not exists created_at timestamptz not null default now();
revoke insert on public.likes from authenticated;
grant insert (reel_id, user_id) on public.likes to authenticated;

-- 2. Same rule as before, minus blocked people.
drop policy if exists "on readable reels" on public.likes;
create policy "on readable reels" on public.likes for select to authenticated using (
  exists (select 1 from public.reels r where r.id = likes.reel_id)
  and not private.blocked_pair((select auth.uid()), user_id)
);
