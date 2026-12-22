// Push notifications to every phone in push_tokens of the person they are for: iPhones through Apple's APNs, Android
// phones through Firebase Cloud Messaging (push_tokens.platform says which).
//   POST /push/nudge {friend}  the caller nudges a friend to film (the nudge RPC checks they are friends and the limits:
//                              too_soon, too_many). Answers {sent} with how many phones it reached.
//   POST /push/gold            the caller's own waiting Gold pushes (take_gold_pushes): a challenge, a Crew War asked for or
//                              on, the first Fourth Shot of the day. The words and who they go to are the database's.
//   POST /push/job {job}       the service role only (the Dell worker, once a job has ended): "your reel is ready" with the
//                              reel's id, which the app opens on a tap; or, failed for good, that it could not be made.
//   POST /push (a Database Webhook's payload: table reports goes to report, any other table to event)
//   POST /push/report {record} the service role only (a Database Webhook on public.reports INSERT, set up in the
//                              dashboard): "new report." with what was reported and why, to the moderator, the user id
//                              in the MODERATOR_ID secret. Without that secret it sends nothing.
//   POST /push/event {type, table, record}  the service role only (Database Webhooks on friendships INSERT and comments
//                              INSERT, set up in the dashboard): a new friend request tells the person asked, a comment
//                              tells the reel's owner (not on their own reel). Nothing between blocked people.
//                              A days row that reaches all three of the day's shots tells each friend who has fewer, once
//                              a day each at most (days.shots_told): "{name} got all three." with how many they have.
//                              Needs a Database Webhook on public.days INSERT and UPDATE. Turned off with nudges.
// Each push but the moderator's has a kind the person can turn off in Profile (profile_private.push_off): 'request',
// 'comment', 'nudge', 'reel' (ready or failed), 'crew' (Gold's). No pushes for likes.
// Without the APNS_KEY_ID and APNS_P8 secrets (an APNs auth key from the Apple developer site) it sends nothing to
// iPhones; without FCM_CLIENT_EMAIL and FCM_PRIVATE_KEY (a service account key of the Firebase project, allowed to send
// messages) nothing to Android phones.
import { createClient, type SupabaseClient } from 'npm:@supabase/supabase-js@2.119.0';
import { importPKCS8, SignJWT } from 'npm:jose@6.2.17';

const env = (name: string) => Deno.env.get(name) ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const TEAM = 'QH96BJ4G7W'; // the Apple team the app is signed by (app.config.js)
const TOPIC = 'com.konradfischer.rushes'; // the bundle id
const FCM_PROJECT = 'rushes-516500'; // the Google Cloud project the Android app's Firebase is in
const GOOGLE_TOKEN = 'https://oauth2.googleapis.com/token';
const GOOGLE_WAIT = 10_000; // ms: a Google that stalls must not hold the iPhones' pushes or the friends after this one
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

// FCM takes an OAuth access token, which the service account's key buys from Google for an hour; renewed 10 minutes early.
let fcmAuth = { token: '', until: 0 };
async function fcmToken() {
  if (Date.now() < fcmAuth.until) return fcmAuth.token;
  const key = await importPKCS8(env('FCM_PRIVATE_KEY').replace(/\\n/g, '\n'), 'RS256');
  const assertion = await new SignJWT({ scope: 'https://www.googleapis.com/auth/firebase.messaging' })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' }).setIssuer(env('FCM_CLIENT_EMAIL')).setAudience(GOOGLE_TOKEN)
    .setIssuedAt().setExpirationTime('1h').sign(key);
  const res = await fetch(GOOGLE_TOKEN, {
    method: 'POST',
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
    signal: AbortSignal.timeout(GOOGLE_WAIT),
  });
  const got = await res.json().catch(() => ({}));
  if (!res.ok || !got.access_token) throw new Error(`Google's token endpoint said ${res.status} ${got.error ?? ''}`);
  fcmAuth = { token: got.access_token, until: Date.now() + (got.expires_in ?? 3600) * 1000 - 10 * 60_000 };
  return fcmAuth.token;
}

type Row = { token: string; sandbox: boolean; platform?: string };

/** One alert to one iPhone; a token Apple says is dead is dropped. */
async function apns(admin: SupabaseClient, auth: string, { token, sandbox }: Row, title: string, body: string, data: Record<string, unknown>) {
  // expo-notifications reads custom data from the payload's "body" key.
  const res = await fetch(`https://api${sandbox ? '.sandbox' : ''}.push.apple.com/3/device/${token}`, {
    method: 'POST',
    headers: { authorization: `bearer ${auth}`, 'apns-topic': TOPIC, 'apns-push-type': 'alert', 'apns-priority': '10' },
    body: JSON.stringify({ aps: { alert: { title, body }, sound: 'default' }, body: data }),
  });
  if (res.ok) return 1;
  const reason = (await res.json().catch(() => ({}))).reason;
  console.error(JSON.stringify({ apns: res.status, reason }));
  if (res.status === 410 || reason === 'BadDeviceToken' || reason === 'Unregistered') await admin.from('push_tokens').delete().eq('token', token);
  return 0;
}

/**
 * One alert to one Android phone; a token FCM says is no longer registered (the app gone, its data cleared) or not a
 * token at all is dropped (the payload is ours and small, so FCM's INVALID_ARGUMENT naming the token means the token).
 */
async function fcm(admin: SupabaseClient, auth: string, { token }: Row, title: string, body: string, data: Record<string, unknown>) {
  const res = await fetch(`https://fcm.googleapis.com/v1/projects/${FCM_PROJECT}/messages:send`, {
    method: 'POST',
    headers: { authorization: `Bearer ${auth}`, 'content-type': 'application/json' },
    signal: AbortSignal.timeout(GOOGLE_WAIT),
    body: JSON.stringify({
      message: {
        token,
        // Shown by Android itself while the app is away, in the channel the app made (src/lib/notify.ts).
        notification: { title, body },
        android: { priority: 'high', notification: { channel_id: 'default', default_sound: true } },
        // FCM data is strings only; expo-notifications reads custom data from a "body" key holding JSON, as from APNs.
        data: { body: JSON.stringify(data) },
      },
    }),
  });
  if (res.ok) return 1;
  const error = (await res.json().catch(() => ({}))).error;
  const code = error?.details?.find((d: { errorCode?: string }) => d.errorCode)?.errorCode;
  console.error(JSON.stringify({ fcm: res.status, code: code ?? error?.status }));
  const notToken = (code ?? error?.status) === 'INVALID_ARGUMENT' && /registration token/i.test(error?.message ?? '');
  if (code === 'UNREGISTERED' || notToken) await admin.from('push_tokens').delete().eq('token', token);
  return 0;
}

/**
 * Sends one alert to each of the user's phones. `data` reaches the app as content.data. Nothing when the user turned
 * this `kind` off (null: the moderator's, always sent), nor to a phone whose service has no secrets here.
 */
async function send(admin: SupabaseClient, user: string, kind: string | null, title: string, body: string, data: Record<string, unknown>) {
  const ios = !!env('APNS_KEY_ID') && !!env('APNS_P8');
  const android = !!env('FCM_CLIENT_EMAIL') && !!env('FCM_PRIVATE_KEY');
  if (!ios && !android) return 0;
  if (kind) {
    // A database without push_off yet answers with an error: sent as before.
    const { data: own } = await admin.from('profile_private').select('push_off').eq('id', user).maybeSingle();
    if (own?.push_off?.includes(kind)) return 0;
  }
  // Every column: a database without platform yet (all iPhones) still answers.
  const { data: rows, error } = await admin.from('push_tokens').select('*').eq('user_id', user);
  if (error) throw error;
  const phones = (rows ?? []) as Row[];
  const isAndroid = (r: Row) => r.platform === 'android';
  const apnsAuth = ios && phones.some((r) => !isAndroid(r)) ? await apnsToken() : '';
  // Google is asked beside the iPhones' pushes, never before them. A key Google refuses, a Google that stalls or a line
  // that drops is logged and skips the Android phones; the iPhones still get theirs.
  const said = (what: string) => (e: unknown) => (console.error(`push: ${what}: ${e instanceof Error ? e.message : e}`), 0 as const);
  const fcmAuth = android && phones.some(isAndroid) ? fcmToken().catch(said('no FCM token')) : Promise.resolve(0 as const);
  const sent = await Promise.all(phones.map(async (r) => {
    if (!isAndroid(r)) return apnsAuth ? apns(admin, apnsAuth, r, title, body, data) : 0;
    const auth = await fcmAuth;
    return auth ? fcm(admin, auth, r, title, body, data).catch(said('FCM')) : 0;
  }));
  return sent.reduce((a: number, b) => a + b, 0);
}

Deno.serve(async (req) => {
  try {
    // A Database Webhook made in the dashboard sends the secret key as `apikey`, with no Authorization.
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '') ?? req.headers.get('apikey');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    // The dashboard's webhooks can only call /push itself: there the payload's table says which route it is.
    const last = new URL(req.url).pathname.split('/').pop();
    const route = last !== 'push' ? last : body.table === 'reports' ? 'report' : body.table ? 'event' : last;

    // The service role, whichever form of its key the caller holds: only it can read push_tokens.
    const isService = async () =>
      !(await createClient(env('SUPABASE_URL'), token, { auth: { persistSession: false } }).from('push_tokens').select('token').limit(1)).error;

    if (route === 'job') {
      if (!(await isService())) return json({ error: 'not_allowed' }, 403);
      const { data: job, error } = await admin.from('jobs').select('user_id, status, reel_id, kind').eq('id', body.job).maybeSingle();
      if (error) throw error;
      if (!job) return json({ error: 'not_found' }, 404);
      if (job.status === 'done') {
        return json({ sent: await send(admin, job.user_id, 'reel', 'your reel is ready.', 'tap to watch it.', { type: 'reel', reelId: job.reel_id, kind: job.kind }) });
      }
      if (job.status === 'failed') {
        return json({ sent: await send(admin, job.user_id, 'reel', "your reel couldn't be made.", 'open RUSHES to try again.', { type: 'failed' }) });
      }
      return json({ sent: 0 }); // queued again for its second try: nothing to say yet
    }

    if (route === 'report') {
      if (!(await isService())) return json({ error: 'not_allowed' }, 403);
      const r = body.record ?? {};
      if (!env('MODERATOR_ID')) return json({ sent: 0 });
      const what = r.gold_file ? 'a Crew photo or Motion clip' : r.crew ? 'a Crew' : r.entry_id ? 'a photo' : r.comment_id ? 'a comment' : r.reel_id ? 'a reel' : 'an account';
      return json({ sent: await send(admin, env('MODERATOR_ID'), null, 'new report.', `${what}: ${r.reason ?? 'no reason given'}`, { type: 'report' }) });
    }

    if (route === 'event') {
      if (!(await isService())) return json({ error: 'not_allowed' }, 403);
      const r = body.record ?? {};
      // A friendship row is inserted only for a new request (one the other side had sent already is updated instead).
      // ponytail: asking, taking it back and asking again pushes each time; the one asked can block. A per-pair gap if
      // anyone does it.
      if (body.table === 'days') {
        // Only the write that completes the three, and only for today (a phone's own date: a day either side of UTC's).
        if (r.shots !== 7 || body.old_record?.shots === 7 || Math.abs(Date.parse(r.day) - Date.now()) > 36 * 3600_000) return json({ sent: 0 });
        const [who, links, blocks] = await Promise.all([
          admin.from('profiles').select('username').eq('id', r.user_id).maybeSingle(),
          admin.from('friendships').select('user_a, user_b').eq('status', 'accepted').or(`user_a.eq.${r.user_id},user_b.eq.${r.user_id}`),
          admin.from('blocks').select('blocker, blocked').or(`blocker.eq.${r.user_id},blocked.eq.${r.user_id}`),
        ]);
        if (who.error ?? links.error ?? blocks.error) throw who.error ?? links.error ?? blocks.error;
        const out = new Set((blocks.data ?? []).flatMap((b) => [b.blocker, b.blocked]));
        const friends = (links.data ?? []).map((f) => (f.user_a === r.user_id ? f.user_b : f.user_a)).filter((id) => !out.has(id));
        if (!who.data || !friends.length) return json({ sent: 0 });
        const { data: theirs, error } = await admin.from('days').select('user_id, shots, shots_told').eq('day', r.day).in('user_id', friends);
        if (error) throw error;
        let sent = 0;
        for (const id of friends) {
          const row = theirs?.find((d) => d.user_id === id);
          const have = [1, 2, 4].filter((b) => (row?.shots ?? 0) & b).length;
          if (have === 3 || row?.shots_told) continue;
          // Marked first: a second friend finishing in the same moment must not tell them twice.
          const mark = await admin.from('days').upsert({ user_id: id, day: r.day, shots_told: true });
          if (mark.error) throw mark.error;
          sent += await send(admin, id, 'nudge', `${who.data.username} got all three.`, `you're on ${have} of 3. there's still time today.`, { type: 'nudge' });
        }
        return json({ sent });
      }
      const request = body.type === 'INSERT' && body.table === 'friendships' && r.status === 'pending';
      const comment = body.type === 'INSERT' && body.table === 'comments';
      if (!request && !comment) return json({ sent: 0 });
      const from: string = request ? r.requested_by : r.user_id;
      let to: string = request ? (from === r.user_a ? r.user_b : r.user_a) : '';
      if (comment) {
        const { data: reel, error } = await admin.from('reels').select('user_id').eq('id', r.reel_id).maybeSingle();
        if (error) throw error;
        to = reel?.user_id ?? '';
      }
      if (!from || !to || to === from) return json({ sent: 0 }); // a reel that is gone, or a comment on your own
      const [who, blocks] = await Promise.all([
        admin.from('profiles').select('username').eq('id', from).maybeSingle(),
        admin.from('blocks').select('blocker').in('blocker', [from, to]).in('blocked', [from, to]),
      ]);
      if (who.error ?? blocks.error) throw who.error ?? blocks.error;
      if (!who.data || blocks.data?.length) return json({ sent: 0 });
      const name = who.data.username;
      if (request) {
        return json({ sent: await send(admin, to, 'request', `${name} wants to be friends.`, 'open Friends to say yes.', { type: 'request' }) });
      }
      const chars = [...String(r.text ?? '')]; // by character, so an emoji is never cut in half
      const said = chars.length > 60 ? `${chars.slice(0, 60).join('').trimEnd()}…` : chars.join('');
      return json({ sent: await send(admin, to, 'comment', `${name} commented.`, said, { type: 'comment', reelId: r.reel_id }) });
    }

    if (route === 'gold') {
      const { data: { user } } = await createClient(env('SUPABASE_URL'), ANON_KEY, { auth: { persistSession: false } }).auth.getUser(token);
      if (!user) return json({ error: 'not_signed_in' }, 401);
      const { data, error } = await admin.rpc('take_gold_pushes', { who: user.id });
      if (error) throw error;
      const sent = await Promise.all((data ?? []).map((p: { target: string; kind: string; crew: string | null; title: string; body: string }) =>
        send(admin, p.target, 'crew', p.title, p.body, {
          type: p.kind === 'challenge' ? 'challenge' : 'crew', view: p.kind === 'fourth' ? 'fourth' : 'wars', crewId: p.crew,
        })));
      return json({ sent: sent.reduce((a: number, b: number) => a + b, 0) });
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
      return json({ sent: await send(admin, body.friend, 'nudge', `${name} nudged you.`, 'film a bit of your day. it goes in your reel tonight.', { type: 'nudge' }) });
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server_error' }, 500);
  }
});
