-- Comments and moderation.
-- 1. The reel's owner may delete any comment on it (everyone could already delete their own).
-- 2. report(): a reel or comment that 3 different people reported is hidden for everyone until the moderator looks.
--    Every report also reaches the moderator as a push: a Database Webhook on reports INSERT, set up in the dashboard
--    (it carries the service key, which stays out of this public repo), calls supabase/functions/push/report.
-- 3. One word filter for comments and usernames, private.has_blocked_word(): any case, leetspeak, stretched letters,
--    and a longer list. Words marked `anywhere` count inside other words too, the rest only as whole words.
-- 4. blocked_users(): the people you blocked, with their names, which the profiles policy hides from you.
-- 5. Blocking someone also deletes their comments on your reels, for everyone.

-- 1. Reel owners delete comments. Permissive policies add up: the author's "delete own" still stands.
drop policy if exists "reel owner deletes" on public.comments;
create policy "reel owner deletes" on public.comments for delete to authenticated
  using (exists (select 1 from public.reels r where r.id = comments.reel_id and r.user_id = (select auth.uid())));

-- 2. Reports hide at three open ones (handled_at null). Put one back by clearing hidden_at and closing its reports, or
--    the next report hides it again at once:
--    update public.reels set hidden_at = null where id = '...';
--    update public.reports set handled_at = now() where reel_id = '...' and handled_at is null;
--    (for a comment: public.comments, and comment_id)
create or replace function public.report(target_user uuid default null, reel_id uuid default null, comment_id uuid default null,
                                         reason text default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if coalesce(report.target_user, report.reel_id, report.comment_id) is null then raise exception 'bad_report'; end if;
  insert into public.reports (reporter, target_user, reel_id, comment_id, reason)
  values ((select auth.uid()), report.target_user, report.reel_id, report.comment_id,
          left(coalesce(nullif(trim(report.reason), ''), 'no reason given'), 500));
  if report.reel_id is not null
     and (select count(distinct r.reporter) from public.reports r
          where r.reel_id = report.reel_id and r.handled_at is null) >= 3 then
    update public.reels set hidden_at = now() where id = report.reel_id and hidden_at is null;
  end if;
  if report.comment_id is not null
     and (select count(distinct r.reporter) from public.reports r
          where r.comment_id = report.comment_id and r.handled_at is null) >= 3 then
    update public.comments set hidden_at = now() where id = report.comment_id and hidden_at is null;
  end if;
end $$;

-- 3. The word filter.
alter table private.blocked_words add column if not exists anywhere boolean not null default false;

-- Three readings of the text: as typed, and leetspeak with 1 as i or as l. Dots and underscores (usernames) break
-- words. Each letter of a listed word may be stretched ("faaag"), and a space in a phrase may be any gap or none
-- ("kill urself", "killyourself"). Whole words may take a plural.
-- ponytail: letters spaced out ("f a g") and look-alike accents get through; a moderation API if reports show it.
create or replace function private.has_blocked_word(t text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1
    from private.blocked_words w,
         unnest(array[
           translate(lower(t), '._', '  '),
           translate(lower(t), '0134579@$!|._', 'oieastgasil  '),
           translate(lower(t), '0134579@$!|._', 'oleastgasil  ')
         ]) as f(s)
    where f.s ~ (case when w.anywhere then '' else '\m' end
                 || regexp_replace(regexp_replace(w.word, '([a-z])', '\1+', 'g'), ' ', '[^a-z]*', 'g')
                 || case when w.anywhere then '' else '(e?s)?\M' end)
  )
$$;
revoke execute on function private.has_blocked_word(text) from public, anon, authenticated, service_role;

create or replace function private.filter_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if private.has_blocked_word(new.text) then raise exception 'blocked_word'; end if;
  return new;
end $$;

-- As in 20261201000002_limits_and_names.sql, with the shared filter in place of the substring test.
create or replace function public.create_profile(username text, birthday date, tz text) returns public.profiles
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := (select auth.uid());
  -- Light enough for ink letters at better than 4.5:1.
  colors text[] := array['#9DB8FF', '#7FD1AE', '#F5A3C7', '#C9B6FF', '#8ED1E6', '#E6D28A', '#B8E07A', '#FFC9A8', '#FFB38A', '#A8E6CF', '#FFD3B6'];
  p public.profiles;
begin
  if me is null then raise exception 'not_signed_in'; end if;
  -- Nothing is stored for an under-13 answer, the birthday included.
  if create_profile.birthday is null or create_profile.birthday + interval '13 years' > current_date then
    raise exception 'under_13';
  end if;
  if not coalesce(lower(create_profile.username) ~ '^[a-z0-9._]{3,20}$', false) then raise exception 'bad_username'; end if;
  if private.has_blocked_word(create_profile.username) then raise exception 'blocked_word'; end if;
  if exists (select 1 from public.profiles where id = me) then raise exception 'profile_exists'; end if;
  insert into public.profiles (id, username, color)
  values (me, lower(create_profile.username), colors[1 + floor(random() * array_length(colors, 1))::int])
  returning * into p;
  -- The sign-in page carries the Terms link, so making the profile is accepting them.
  insert into public.profile_private (id, birthday, tz, terms_at)
  values (me, create_profile.birthday, coalesce(create_profile.tz, 'UTC'), now());
  return p;
exception when unique_violation then
  raise exception 'username_taken';
end $$;

-- Apple 1.2. Lowercase letters and spaces only (the pattern above is built from them). Slurs, sexual words, and
-- bullying phrases aimed at a person. Add more in the SQL editor:
-- insert into private.blocked_words (word, anywhere) values ('...', false);
insert into private.blocked_words (word, anywhere) values
  -- slurs, inside other words too
  ('nigger', true), ('nigga', true), ('faggot', true), ('kike', true), ('tranny', true), ('trannie', true),
  ('wetback', true), ('retard', true), ('jigaboo', true), ('towelhead', true), ('raghead', true), ('shemale', true),
  ('fag', true), ('chink', true), ('gook', true),
  -- slurs, whole words (inside other words they are innocent: spicy, pakistan, raccoon)
  ('spic', false), ('paki', false), ('coon', false), ('dyke', false),
  ('tard', false), ('beaner', false), ('mongoloid', false), ('zipperhead', false), ('porch monkey', false),
  -- hate
  ('heil hitler', false), ('sieg heil', false), ('white power', false), ('gas the jew', false),
  -- sexual
  ('porn', true), ('pedophile', true), ('paedophile', true), ('masturbat', true), ('hentai', true), ('onlyfans', true),
  ('cocksucker', true), ('slut', true), ('whore', true), ('dildo', true), ('jizz', true), ('orgasm', true), ('nsfw', true),
  -- sexual, whole words (inside other words: therapist, peacock, swanky, Milford, title, canal)
  ('nudes', false), ('blow job', false), ('hand job', false), ('rim job', false), ('cum', false),
  ('cum shot', false), ('horny', false), ('thot', false),
  ('rape', false), ('raped', false), ('raping', false), ('rapist', false), ('pedo', false), ('molest', false),
  ('molested', false), ('molester', false), ('boob', false), ('tit', false), ('titties', false), ('pussy', false),
  ('cock', false), ('dick pic', false), ('anal', false), ('milf', false), ('deep throat', false),
  ('jerk off', false), ('jack off', false), ('wank', false), ('wanker', false), ('fap', false), ('sext', false),
  ('sexting', false),
  -- bullying
  ('kys', false), ('kill your self', false), ('kill ur self', false), ('kill yo self', false), ('neck your self', false),
  ('hang your self', false), ('unalive your self', false), ('slit your wrist', false), ('drink bleach', false),
  ('hope you die', false), ('you should die', false), ('nobody likes you', false), ('everyone hates you', false)
on conflict (word) do update set anywhere = excluded.anywhere;

-- 4. Your blocked list with names: the profiles policy hides a blocked person from you too.
create or replace function public.blocked_users() returns table (id uuid, username text, color text)
language sql stable security definer set search_path = '' as $$
  select p.id, p.username::text, p.color
  from public.blocks b join public.profiles p on p.id = b.blocked
  where b.blocker = (select auth.uid())
$$;
revoke execute on function public.blocked_users() from public, anon, authenticated, service_role;
grant execute on function public.blocked_users() to authenticated;

-- 5. As in 20261201000000_init.sql, and their comments on your reels go for everyone: once blocked you can no longer
--    see them (the comments policy hides them from you), so you could not delete them. Unblocking does not bring them back.
create or replace function private.unfriend_on_block() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  delete from public.friendships
  where user_a = least(new.blocker, new.blocked) and user_b = greatest(new.blocker, new.blocked);
  delete from public.comments c using public.reels r
  where r.id = c.reel_id and r.user_id = new.blocker and c.user_id = new.blocked;
  return null;
end $$;
