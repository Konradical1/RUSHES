// Push notifications through Apple's APNs, to every phone in push_tokens of the person they are for.
//   POST /push/nudge {friend}  the caller nudges a friend to film (the nudge RPC checks they are friends and the limits:
//                              too_soon, too_many). Answers {sent} with how many phones it reached.
//   POST /push/job {job}       the service role only (the Dell worker, once a job has ended): "your reel is ready" with the
//                              reel's id, which the app opens on a tap; or, failed for good, that it could not be made.
//   POST /push/report {record} the service role only (a Database Webhook on public.reports INSERT, set up in the
//                              dashboard): "new report." with what was reported and why, to the moderator, the user id
//                              in the MODERATOR_ID secret. Without that secret it sends nothing.
// Without the APNS_KEY_ID and APNS_P8 secrets (an APNs auth key from the Apple developer site) it sends nothing.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { importPKCS8, SignJWT } from 'npm:jose@6.2.17';

const env = (name: string) => Deno.env.get(name) ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const TEAM = 'QH96BJ4G7W'; // the Apple team the app is signed by (app.config.js)
const TOPIC = 'com.konradfischer.rushes'; // the bundle id
const KNOWN = ['not_signed_in', 'not_friends', 'too_soon', 'too_many'];

const json = (body: unknown, status = 200) => Response.json(body, { status });

// APNs takes the same ES256 token for up to an hour and refuses one renewed more often than every 20 minutes.
let jwt = { token: '', at: 0 };
async function apnsToken() {
  if (Date.now() - jwt.at < 40 * 60_000) return jwt.token;
  const key = await importPKCS8(env('APNS_P8').replace(/\\n/g, '\n'), 'ES256');
  const token = await new SignJWT({}).setProtectedHeader({ alg: 'ES256', kid: env('APNS_KEY_ID') }).setIssuer(TEAM).setIssuedAt().sign(key);
  jwt = { token, at: Date.now() };
  return token;
}

/** Sends one alert to each of the user's phones; a token Apple says is dead is dropped. `data` reaches the app as content.data. */
async function send(admin: SupabaseClient, user: string, title: string, body: string, data: Record<string, unknown>) {
  if (!env('APNS_KEY_ID') || !env('APNS_P8')) return 0;
  const { data: rows, error } = await admin.from('push_tokens').select('token, sandbox').eq('user_id', user);
  if (error) throw error;
  const auth = await apnsToken();
  // expo-notifications reads custom data from the payload's "body" key.
  const payload = JSON.stringify({ aps: { alert: { title, body }, sound: 'default' }, body: data });
  const sent = await Promise.all((rows ?? []).map(async ({ token, sandbox }) => {
    const res = await fetch(`https://api${sandbox ? '.sandbox' : ''}.push.apple.com/3/device/${token}`, {
      method: 'POST',
      headers: { authorization: `bearer ${auth}`, 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10' },
      body: payload,
    });
    if (res.ok) return 1;
    const reason = (await res.json().catch(() => ({}))).reason;
    console.error(JSON.stringify({ apns: res.status, reason }));
    if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') await admin.from('push_tokens').delete().eq('token', token);
    return 0;
  }));
  return sent.reduce((a: number, b) => a + b, 0);
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const route = new URL(req.url).pathname.split('/').pop();

    if (route === 'job') {
      if (token !== SERVICE_KEY) return json({ error: 'not_allowed' }, 403);
      const { data: job, error } = await admin.from('jobs').select('user_id, status, reel_id, kind').eq('id', body.job).maybeSingle();
      if (error) throw error;
      if (!job) return json({ error: 'not_found' }, 404);
      if (job.status === 'done') {
        return json({ sent: await send(admin, job.user_id, 'your reel is ready.', 'tap to watch it.', { type: 'reel', reelId: job.reel_id, kind: job.kind }) });
      }
      if (job.status === 'failed') {
        return json({ sent: await send(admin, job.user_id, "your reel couldn't be made.", 'open RUSHES to try again.', { type: 'failed' }) });
      }
      return json({ sent: 0 }); // queued again for its second try: nothing to say yet
    }

    if (route === 'report') {
      if (token !== SERVICE_KEY) return json({ error: 'not_allowed' }, 403);
      const r = body.record ?? {};
      if (!env('MODERATOR_ID')) return json({ sent: 0 });
      const what = r.comment_id ? 'a comment' : r.reel_id ? 'a reel' : 'an account';
      return json({ sent: await send(admin, env('MODERATOR_ID'), 'new report.', `${what}: ${r.reason ?? 'no reason given'}`, { type: 'report' }) });
    }

    if (route === 'nudge') {
      const caller = createClient(env('SUPABASE_URL'), ANON_KEY, {
        global: { headers: { Authorization: `Bearer ${token}` } },
        auth: { persistSession: false },
      });
      const { data: name, error } = await caller.rpc('nudge', { friend: body.friend });
      if (error) {
        const known = KNOWN.find((k) => error.message.includes(k));
        if (known) return json({ error: known }, known === 'not_signed_in' ? 401 : 400);
        throw error;
      }
      return json({ sent: await send(admin, body.friend, `${name} nudged you.`, 'film a bit of your day. it goes in your reel tonight.', { type: 'nudge' }) });
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
