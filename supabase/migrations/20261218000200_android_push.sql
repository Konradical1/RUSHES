-- Android phones: push_tokens also keeps Firebase Cloud Messaging tokens, which supabase/functions/push sends through
-- FCM. platform says whose service a token is for; every row so far is an iPhone's APNs token.
-- save_push_token gains platform, 'ios' unless given, so the released iPhone builds, which call it by name with
-- (token, sandbox), land on it unchanged. Two functions of that name would leave PostgREST unable to choose, so the
-- old one goes in the same step.

alter table public.push_tokens add column platform text not null default 'ios' check (platform in ('ios', 'android'));
-- An APNs token is hex; an FCM token is longer, with letters, digits, ':', '_' and '-' (its length checked apart:
-- Postgres refuses a regex count over 255).
alter table public.push_tokens drop constraint push_tokens_token_check;
alter table public.push_tokens add constraint push_tokens_token_check check (
  case platform when 'ios' then token ~ '^[0-9a-f]{64,200}$'
    else token ~ '^[A-Za-z0-9_:-]+$' and length(token) between 32 and 1024 end
);

drop function public.save_push_token(text, boolean);
-- This phone's token is now the caller's (a phone signed in to another account takes it over). sandbox (Apple's
-- development push servers) is for an iPhone debug build only.
create function public.save_push_token(token text, sandbox boolean, platform text default 'ios') returns void
language sql security definer set search_path = '' as $$
  insert into public.push_tokens (token, user_id, sandbox, platform)
  values (save_push_token.token, (select auth.uid()),
          coalesce(save_push_token.sandbox, false) and save_push_token.platform = 'ios', save_push_token.platform)
  on conflict (token) do update
    set user_id = excluded.user_id, sandbox = excluded.sandbox, platform = excluded.platform, updated_at = now();
$$;

revoke execute on function public.save_push_token(text, boolean, text) from public, anon, authenticated, service_role;
grant execute on function public.save_push_token(text, boolean, text) to authenticated;
