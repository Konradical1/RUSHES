-- A new Supabase project gives the API roles no rights on tables in public. Row-level security decides which
-- rows; these grants let signed-in users and the worker reach the tables at all. Nothing for anon.
grant select, insert, update, delete on all tables in schema public to authenticated, service_role;
-- The grant above gives back the whole-row update on reels that the first migration took away.
revoke update on public.reels from authenticated;
grant update (posted_at) on public.reels to authenticated;
