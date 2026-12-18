// The photo contest's AI judge (docs/superpowers/specs/2026-12-09-photo-contest-design.md): Claude Haiku scores each
// entry against the day's shot once its photo is in the bucket: four calls at once, one for the checks and the line,
// three for the score's checklist. The words, schemas and maths are in verdict.ts.
//   POST /contest/score {entry_id}  the entry's owner, or the service key. Judges the stored photo, never one the phone
//        sends, and once it passes copies those very bytes to entries/{uid}/{id}.ok.jpg, a key no phone holds a PUT
//        for, so what voters see is what was judged; score_entry keeps that key, the four parts, the line and
//        whether there is a face in it (then only the owner's friends see it). Something unsafe or a screenshot
//        refuses the entry and its photo leaves the bucket. claim_judge first, so a
//        call already out, three calls spent or consent withdrawn costs nothing. An entry already judged, or with the
//        judge right now, answers as it stands. -> {status, refused, ai, fits, creative, funny, craft, line}
//        401 not_signed_in, 400 bad_entry, 404 not_found (not yours), 409 no_photo, 409 no_consent (Photos to AI is
//        off), 429 too_many (three calls spent), 502 judge_failed (the entry stays 'scoring': call again), 500 server.
//   POST /contest/house {user_id, n, slot, jpeg (base64)}  the service key only (supabase/seed-house.mjs): judges one
//        house player's picture for shot row n, keeps it at house/{user_id}/{n}-{slot}.jpg and in house_photos.
//        -> {ai, line}; 409 refused when a check fails, or there is a face: house pictures are made by AI,
//        and RUSHES shows no made-up people.
// Nothing else is kept: the photo goes to Haiku for the call only; the scores, private photo note, the line and the judged copy are stored.
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

import { presign, remove } from '../_shared/s3.ts';
import { aiScore, ask, look, LOOK, LOOK_SCHEMA, refusal, SCHEMA, settle, SYSTEM, type Verdict, verdict } from './verdict.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
// Legacy keys first; newer projects only have the JSON maps of named keys.
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_BYTES = 2_097_152; // what media/entry-upload lets in; the phone sends about 1280 px, 300 KB
const MAX_BASE64 = 2_800_000; // the same 2 MB, as base64 characters
const COLUMNS = 'id, user_id, day, slot, photo_key, status, refused, ai, fits, creative, funny, craft, line';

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
async function see(system: string, schema: Record<string, unknown>, words: string, slot: number, jpeg: string) {
  const res = await anthropic.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 1000,
    thinking: { type: 'disabled' }, // one quick look; thinking spread the scores no better and made the wait longer
    system,
    messages: [{
      role: 'user',
      content: [
        { type: 'text', text: ask(words, slot) },
        { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
      ],
    }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
  });
  console.log(JSON.stringify({ judge: res.stop_reason, look: system === LOOK, in: res.usage.input_tokens, out: res.usage.output_tokens }));
  return { stop: res.stop_reason, text: res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('') };
}
// Four calls at once, so the wait is one call's. The first decides whether the photo may stand and writes the line; if
// it fails, so does the judging. The other three answer the checklist: a look that fails is left out, and one is enough.
async function judge(words: string, slot: number, jpeg: string): Promise<Verdict | null> {
  const [first, ...looks] = await Promise.all([
    see(SYSTEM, SCHEMA, words, slot, jpeg),
    ...[1, 2, 3].map(() =>
      see(LOOK, LOOK_SCHEMA, words, slot, jpeg).then((r) => (r.stop === 'end_turn' ? look(r.text) : null), (e) => (console.error(e), null))
    ),
  ]);
  if (first.stop === 'refusal') return DECLINED;
  const v = first.stop === 'end_turn' ? verdict(first.text) : null;
  const seen = looks.filter((l) => l !== null);
  return v && seen.length ? { ...v, ...settle(seen) } : null;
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

      const reread = async () => {
        const { data: now, error: notRead } = await admin.from('entries').select(COLUMNS).eq('id', e.id).maybeSingle();
        if (notRead) throw notRead;
        return now ? json(state(now)) : json({ error: 'not_found' }, 404); // swapped out meanwhile
      };
      // Only once the photo is there, so a failed upload still has its reupload (which needs no call taken yet).
      const { data: claim, error: notClaimed } = await admin.rpc('claim_judge', { entry: e.id });
      if (notClaimed) throw notClaimed;
      if (claim === 'no_consent') return json({ error: 'no_consent' }, 409);
      if (claim === 'spent') return json({ error: 'too_many' }, 429);
      if (claim !== 'go') return reread(); // 'busy': another call has it; 'done': judged or swapped out
      let v: Verdict | null;
      try {
        v = await judge(words, e.slot, base64(bytes));
      } catch (err) {
        if (!(err instanceof Anthropic.APIError)) throw err;
        console.error(err); // down, busy after the SDK's own retries, or the picture turned away
        v = null;
      }
      if (!v) {
        // Free for the next call at once (claim_judge still counts this one toward the three).
        await admin.from('entries').update({ judging_at: null }).eq('id', e.id);
        return json({ error: 'judge_failed' }, 502);
      }
      const refused = refusal(v);
      // A pass: the bytes judged go to a key no phone can write, as the upload's PUT stays usable till it expires.
      const ok = refused ? null : `entries/${e.user_id}/${e.id}.ok.jpg`;
      if (ok) {
        const headers = { 'content-type': 'image/jpeg' };
        const put = await fetch(await presign('PUT', ok, 60, headers), { method: 'PUT', headers, body: bytes });
        await put.body?.cancel();
        if (!put.ok) throw new Error(`put ${ok}: ${put.status}`);
      }
      const { data: status, error: notSaved } = await admin.rpc('score_entry', {
        entry: e.id, fits: v.fits, creative: v.creative, funny: v.funny, craft: v.craft, line: v.line, refused, key: ok, face: v.face,
      });
      if (notSaved) throw notSaved;
      // The note is optional. A failed write must not undo a score or interfere with upload cleanup.
      if (status === 'scored' && v.replay) {
        await admin.from('entries').update({ replay_note: v.replay }).eq('id', e.id)
          .eq('status', 'scored').then(({ error }) => { if (error) console.warn('Replay note unavailable', error.code); },
            () => console.warn('Replay note unavailable'));
      }
      // The upload key goes either way: refused, or its judged copy is what voters see now. A row swapped out meanwhile
      // (null) takes the copy with it; account/delete sweeps entries/{uid}/ for anything left.
      if (status === 'refused' || status === 'scored') await remove(e.photo_key);
      if (ok && status !== 'scored') await remove(ok);
      return reread();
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
      const refused = refusal(v) ?? (v.face ? 'face' : null);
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
