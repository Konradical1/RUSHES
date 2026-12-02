// Makes the three test accounts that the dev-only email sign-in and the end-to-end check use:
// rushes-test-a and rushes-test-b are friends, rushes-test-c is a stranger to both. Safe to run again.
// It also makes rushes-test-d, which has not been through onboarding (and is wiped back to that each run).
// It needs the service-role key, so it runs on your own machine only, never in the app:
//   SUPABASE_URL=https://<ref>.supabase.co SUPABASE_SERVICE_ROLE_KEY=... TEST_PASSWORD=... node supabase/seed-test-users.mjs
const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key, TEST_PASSWORD: password } = process.env;
if (!url || !key || !password) {
  console.error('Set SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY and TEST_PASSWORD.');
  process.exit(1);
}

async function call(method, path, body) {
  const res = await fetch(`${url}${path}`, {
    method,
    headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', Prefer: 'resolution=merge-duplicates' },
    body: body && JSON.stringify(body),
  });
  const text = await res.text();
  if (!res.ok) throw new Error(`${method} ${path}: ${res.status} ${text}`);
  return text ? JSON.parse(text) : null;
}

const { users } = await call('GET', '/auth/v1/admin/users?per_page=1000');
const ids = {};
for (const k of ['a', 'b', 'c']) {
  const email = `rushes-test-${k}@example.com`;
  const found = users.find((u) => u.email === email);
  // An existing account gets the current TEST_PASSWORD, so the one in your env is always the one that works.
  const user = found
    ? await call('PUT', `/auth/v1/admin/users/${found.id}`, { password })
    : await call('POST', '/auth/v1/admin/users', { email, password, email_confirm: true });
  ids[k] = user.id;
}

const now = new Date().toISOString();
// Straight into the tables with the service role, as create_profile would leave them, plus AI consent so they can make reels.
await call('POST', '/rest/v1/profiles', Object.entries(ids).map(([k, id]) => ({ id, username: `test.${k}`, color: '#9DB8FF' })));
await call('POST', '/rest/v1/profile_private', Object.values(ids).map((id) => ({
  id, birthday: '2000-01-01', tz: 'America/Los_Angeles', terms_at: now, ai_consent_at: now,
})));
const [userA, userB] = [ids.a, ids.b].sort();
await call('POST', '/rest/v1/friendships', [{ user_a: userA, user_b: userB, requested_by: ids.a, status: 'accepted' }]);

// rushes-test-d has no profile, so signing in with it lands in onboarding. Made new each run: its rows go with it.
const fresh = 'rushes-test-d@example.com';
const old = users.find((u) => u.email === fresh);
if (old) await call('DELETE', `/auth/v1/admin/users/${old.id}`);
await call('POST', '/auth/v1/admin/users', { email: fresh, password, email_confirm: true });

console.log('test.a, test.b (friends) and test.c (stranger) are ready:', ids, `and ${fresh} is new, for onboarding.`);
