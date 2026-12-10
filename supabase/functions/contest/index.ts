// The photo contest's AI judge (docs/superpowers/specs/2026-12-09-photo-contest-design.md): Claude Haiku scores each
// entry against the day's shot once its photo is in the bucket. The words, schema and checks are in verdict.ts.
//   POST /contest/score {entry_id}  the entry's owner, or the service key. Judges the stored photo, never one the phone
//        sends, so what is scored is what voters see; score_entry keeps the four parts and the line. A face, something
//        unsafe or a screenshot refuses the entry and its photo leaves the bucket. An entry already judged answers as it
//        stands. -> {status, refused, ai, fits, creative, funny, craft, line}
//        401 not_signed_in, 400 bad_entry, 404 not_found (not yours), 409 no_photo, 429 too_many (the daily cap),
//        502 judge_failed (the entry stays 'scoring': call again), 500 server.
//   POST /contest/house {user_id, n, slot, jpeg (base64)}  the service key only (supabase/seed-house.mjs): judges one
//        house player's picture for shot row n, keeps it at house/{user_id}/{n}-{slot}.jpg and in house_photos.
//        -> {ai, line}; 409 refused when a check fails.
// Nothing else is kept: the photo is read for the call and dropped; only the scores and the line are stored.
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

import { presign, remove } from '../_shared/s3.ts';
import { aiScore, ask, refusal, SCHEMA, SYSTEM, type Verdict, verdict } from './verdict.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
// Legacy keys first; newer projects only have the JSON maps of named keys.
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 2_097_152; // what media/entry-upload lets in; the phone sends about 1280 px, 300 KB
const MAX_BASE64 = 2_800_000; // the same 2 MB, as base64 characters
const COLUMNS = 'id, user_id, day, slot, photo_key, status, refused, ai, fits, creative, funny, craft, line';
// enter allows 3 entries and 9 swaps a day; twice that leaves room for retries after a 502.
// ponytail: counted per isolate, so a cold start forgets it; a judged count on entries if anyone ever loops on 502.
const DAILY_CALLS = 24;
const calls = new Map<string, number>(); // `${user_id}:${day}` -> judge calls

const anthropic = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), maxRetries: 2, timeout: 30_000 });
const json = (body: unknown, status = 200) => Response.json(body, { status });
const isJpeg = (b: Uint8Array) => b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff;
// btoa takes a string of bytes; in pieces, as one spread of 2 MB overflows the call stack.
const base64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};
// The service role, whichever form of its key the caller holds: only it can read push_tokens (as in push/index.ts).
const isService = async (token: string) =>
  !(await createClient(env('SUPABASE_URL'), token, { auth: { persistSession: false } }).from('push_tokens').select('token').limit(1)).error;
const state = (e: Record<string, unknown>) =>
  ({ status: e.status, refused: e.refused, ai: e.ai, fits: e.fits, creative: e.creative, funny: e.funny, craft: e.craft, line: e.line });

// A decline by the model's own safety check is final, so it refuses the entry as unsafe rather than leaving it to be
// retried forever. null: no usable answer (cut short, or JSON that does not fit), worth another try.
const DECLINED: Verdict = { face: false, unsafe: true, not_a_photo: false, fits: 0, creative: 0, funny: 0, craft: 0, line: '' };
async function judge(words: string, slot: number, jpeg: string): Promise<Verdict | null> {
  const res = await anthropic.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 1000,
    thinking: { type: 'disabled' }, // one quick look; thinking would only make the wait longer
    system: SYSTEM,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: ask(words, slot) },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
      ],
    }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
  });
  console.log(JSON.stringify({ judge: res.stop_reason, in: res.usage.input_tokens, out: res.usage.output_tokens }));
  if (res.stop_reason === 'refusal') return DECLINED;
  if (res.stop_reason !== 'end_turn') return null;
  return verdict(res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join(''));
}

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    // The service role: entries and house_photos are closed to everyone else, and score_entry is its alone.
    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const body = await req.json().catch(() => ({}));
    const route = new URL(req.url).pathname.split('/').pop();

    if (route === 'score') {
      const caller = createClient(env('SUPABASE_URL'), ANON_KEY, { auth: { persistSession: false } });
      const { data: { user } } = await caller.auth.getUser(token);
      if (!user && !(await isService(token))) return json({ error: 'not_signed_in' }, 401);
      if (typeof body.entry_id !== 'string' || !UUID.test(body.entry_id)) return json({ error: 'bad_entry' }, 400);
      const { data: e, error } = await admin.from('entries').select(COLUMNS).eq('id', body.entry_id).maybeSingle();
      if (error) throw error;
      if (!e || (user && e.user_id !== user.id)) return json({ error: 'not_found' }, 404);
      if (e.status !== 'scoring') return json(state(e));

      const got = await fetch(await presign('GET', e.photo_key, 60));
      if (!got.ok || Number(got.headers.get('content-length') ?? 0) > MAX_BYTES) {
        await got.body?.cancel();
        return json({ error: 'no_photo' }, 409);
      }
      const bytes = new Uint8Array(await got.arrayBuffer());
      if (bytes.length > MAX_BYTES || !isJpeg(bytes)) return json({ error: 'no_photo' }, 409);
      const { data: words, error: noWords } = await admin.rpc('shot_words', { day: e.day, slot: e.slot });
      if (noWords) throw noWords;
      if (!words) throw new Error(`no shot words for ${e.day} slot ${e.slot}`);

      if (user) {
        const key = `${user.id}:${e.day}`;
        const n = calls.get(key) ?? 0;
        if (n >= DAILY_CALLS) return json({ error: 'too_many' }, 429);
        calls.set(key, n + 1);
      }
      let v: Verdict | null;
      try {
        v = await judge(words, e.slot, base64(bytes));
      } catch (err) {
        if (!(err instanceof Anthropic.APIError)) throw err;
        console.error(err); // down, busy after the SDK's own retries, or the picture turned away
        v = null;
      }
      if (!v) return json({ error: 'judge_failed' }, 502);
      const refused = refusal(v);
      const { data: status, error: notSaved } = await admin.rpc('score_entry', {
        entry: e.id, fits: v.fits, creative: v.creative, funny: v.funny, craft: v.craft, line: v.line, refused,
      });
      if (notSaved) throw notSaved;
      // By the answer, not the verdict: a second call that judged it first may have scored it already.
      if (status === 'refused') await remove(e.photo_key);
      const { data: now, error: notRead } = await admin.from('entries').select(COLUMNS).eq('id', e.id).maybeSingle();
      if (notRead) throw notRead;
      return now ? json(state(now)) : json({ error: 'not_found' }, 404); // swapped out while it was being judged
    }

    if (route === 'house') {
      if (!(await isService(token))) return json({ error: 'not_allowed' }, 403);
      const { user_id, n, slot, jpeg } = body;
      if (typeof user_id !== 'string' || !UUID.test(user_id) || !Number.isInteger(n) || ![0, 1, 2].includes(slot)
          || typeof jpeg !== 'string' || !jpeg || jpeg.length > MAX_BASE64) return json({ error: 'bad_photo' }, 400);
      let bytes: Uint8Array<ArrayBuffer>;
      try {
        bytes = Uint8Array.from(atob(jpeg), (c) => c.charCodeAt(0));
      } catch {
        return json({ error: 'bad_photo' }, 400);
      }
      if (!isJpeg(bytes)) return json({ error: 'bad_photo' }, 400);
      const [shot, who] = await Promise.all([
        admin.from('shots').select('thing, place, moment').eq('n', n).maybeSingle(),
        admin.from('profiles').select('house').eq('id', user_id).maybeSingle(),
      ]);
      if (shot.error ?? who.error) throw shot.error ?? who.error;
      if (!who.data?.house) return json({ error: 'not_found' }, 404); // only a house player enters on its own each day
      const words = shot.data && [shot.data.thing, shot.data.place, shot.data.moment][slot];
      if (!words) return json({ error: 'bad_shot' }, 400);

      const v = await judge(words, slot, jpeg);
      if (!v) return json({ error: 'judge_failed' }, 502);
      const refused = refusal(v);
      if (refused) return json({ error: 'refused', refused }, 409);
      const key = `house/${user_id}/${n}-${slot}.jpg`;
      const headers = { 'content-type': 'image/jpeg' };
      const put = await fetch(await presign('PUT', key, 600, headers), { method: 'PUT', headers, body: bytes });
      await put.body?.cancel();
      if (!put.ok) throw new Error(`put ${key}: ${put.status}`);
      const { error } = await admin.from('house_photos').upsert(
        { user_id, n, slot, photo_key: key, fits: v.fits, creative: v.creative, funny: v.funny, craft: v.craft, line: v.line },
        { onConflict: 'user_id,n,slot' },
      );
      if (error) throw error;
      return json({ ai: aiScore(v), line: v.line });
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
