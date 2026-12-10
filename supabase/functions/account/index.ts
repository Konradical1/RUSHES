// The caller's account.
//   POST /account/apple-code {code}  trades a Sign in with Apple code for a refresh token and keeps it, so /delete can
//                                    revoke it. Call it after create_profile (the token lives in profile_private); the
//                                    code lasts 5 minutes. Without the four APPLE_* secrets it does nothing.
//   POST /account/delete             revokes that token (a failed revoke is logged, not fatal), deletes the caller's
//                                    objects under raw/{uid}/, reels/{uid}/, keep/{uid}/ (clips they shared),
//                                    entries/{uid}/ (contest photos) and photos/{uid}.jpg, then the auth user; every row
//                                    goes with it (on delete cascade).
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { importPKCS8, SignJWT } from 'npm:jose@6.2.17';

import { list, remove } from '../_shared/s3.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
// Legacy keys first; newer projects only have the JSON maps of named keys.
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const APPLE = ['APPLE_TEAM_ID', 'APPLE_KEY_ID', 'APPLE_P8', 'APPLE_CLIENT_ID'].every((name) => env(name));

const json = (body: unknown, status = 200) => Response.json(body, { status });

// Apple's client secret is a short-lived ES256 JWT signed with the .p8 key. A secret pasted on one line keeps its \n.
async function appleSecret() {
  const key = await importPKCS8(env('APPLE_P8').replace(/\\n/g, '\n'), 'ES256');
  return new SignJWT({})
    .setProtectedHeader({ alg: 'ES256', kid: env('APPLE_KEY_ID') })
    .setIssuer(env('APPLE_TEAM_ID'))
    .setIssuedAt()
    .setExpirationTime('5m')
    .setAudience('https://appleid.apple.com')
    .setSubject(env('APPLE_CLIENT_ID'))
    .sign(key);
}
const apple = async (path: 'token' | 'revoke', fields: Record<string, string>) =>
  fetch(`https://appleid.apple.com/auth/${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ client_id: env('APPLE_CLIENT_ID'), client_secret: await appleSecret(), ...fields }),
  });

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    const caller = createClient(env('SUPABASE_URL'), ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await caller.auth.getUser(token);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    // The service role, for the one column users cannot write and for deleting the auth user.
    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const route = new URL(req.url).pathname.split('/').pop();

    if (route === 'apple-code') {
      if (!APPLE) return json({ stored: false });
      if (typeof body.code !== 'string' || !body.code) return json({ error: 'bad_code' }, 400);
      // Checked before the trade: a code works once, so it must not be spent with nowhere to keep the token.
      const { data: row, error } = await admin.from('profile_private').select('id').eq('id', user.id).maybeSingle();
      if (error) throw error;
      if (!row) return json({ error: 'no_profile' }, 409);
      const res = await apple('token', { code: body.code, grant_type: 'authorization_code' });
      const tokens = await res.json().catch(() => ({}));
      if (!res.ok || !tokens.refresh_token) return json({ error: 'apple' }, 502);
      const saved = await admin.from('profile_private').update({ apple_refresh_token: tokens.refresh_token }).eq('id', user.id);
      if (saved.error) throw saved.error;
      return json({ stored: true });
    }

    if (route === 'delete') {
      // Apple asks for the token to be revoked when the account goes. A revoke that fails is logged and the deletion goes
      // on: the person asked for their account to go, and Apple being down must not keep it (the token dies with the row).
      if (APPLE) {
        const { data: p, error } = await admin.from('profile_private').select('apple_refresh_token').eq('id', user.id).maybeSingle();
        if (error) throw error;
        if (p?.apple_refresh_token) {
          try {
            const res = await apple('revoke', { token: p.apple_refresh_token, token_type_hint: 'refresh_token' });
            await res.body?.cancel();
            if (!res.ok) console.error(`account: Apple revoke said ${res.status} for ${user.id}`);
          } catch (e) {
            console.error(`account: Apple revoke failed for ${user.id}: ${e instanceof Error ? e.message : e}`);
          }
        }
      }
      // Media first: if this throws, the account is still there to try again, with no objects left orphaned.
      // ponytail: a reel the worker uploads during this call can outlive it; a nightly sweep of unknown uids if it ever matters.
      for (const prefix of [`raw/${user.id}/`, `reels/${user.id}/`, `keep/${user.id}/`, `entries/${user.id}/`]) {
        let next: string | undefined;
        do {
          const page = await list(prefix, next);
          await Promise.all(page.keys.map(remove));
          next = page.next;
        } while (next);
      }
      await remove(`photos/${user.id}.jpg`);
      const { error } = await admin.auth.admin.deleteUser(user.id);
      if (error) throw error;
      return json({ deleted: true });
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
