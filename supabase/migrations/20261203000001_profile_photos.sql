-- Profile pictures. The picture itself is one object in the media bucket, photos/{id}.jpg, put there through the media
-- function (photo-upload) and read through it (photo-urls), so a block hides it like the rest of a profile.
-- photo_at: null = no picture; else when the current one went up (the app's cache key, so a new picture shows at once).
alter table public.profiles add column photo_at timestamptz;

-- The app calls this with true after its upload went through; the media function calls it with false on photo-remove.
create function public.set_photo(has boolean) returns timestamptz
language sql security definer set search_path = '' as $$
  update public.profiles set photo_at = case when has then now() end where id = (select auth.uid()) returning photo_at
$$;
revoke execute on function public.set_photo(boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_photo(boolean) to authenticated;
