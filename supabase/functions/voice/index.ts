// The voice of a reel made on the phone (words only, on phone): each spoken line goes through here to Fish Audio, so the
// app never holds a Fish key. The voice, model and speed are what the Dell uses for the genre (engine/lib/voice.mjs fish()
// with engine/lib/genres/<genre>.json voice.fish; the Dell runs with RUSHES_SAFE_VOICES off, Konrad's call of 2026-12-09).
//   POST /voice {text, genre} -> the line as audio/mpeg, exactly as Fish sends it (the request is voice.mjs's, so the mp3
//                                is the one the phone's FishVoice reads: mobile/localreel/Sources/ReelVoice/Voices.swift)
//   401 not_signed_in; 400 bad_text (not 1 to 300 characters) or bad_genre (not a genre the phone makes that has a
//   voice); 429 voice_cap (voice_spend: the caller's or everyone's bytes for the UTC day), and 429 means only that.
//   When Fish fails: 503 {error: 'fish', status} with Fish's Retry-After for Fish's own 429 (too many lines at once:
//   the phone asks again, as for any 5xx), 502 {error: 'fish', status} for anything else, so none of Fish's codes
//   reads as one of ours (Fish's 401 is our key, not the person's sign-in).
// Every call is counted before it is sent, as Fish bills it (by UTF-8 byte, every call). The text is never logged.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const env = (name: string) => Deno.env.get(name) ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const MAX_TEXT = 300;
// The genres the phone can make (recap and roast) that have a voice: recap has none.
const VOICES: Record<string, { id: string; speed: number }> = {
  roast: { id: 'ba3f035601774fc1bdfbf768e56330a1', speed: 1.1 },
};
// voice.mjs: s2.1-pro ($15 a million bytes), and on a 402 (no API credit) the same model free.
const MODEL = 's2.1-pro';
const FREE = 's2.1-pro-free';

const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => Response.json(body, { status, headers });

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    const caller = createClient(env('SUPABASE_URL'), ANON_KEY, { auth: { persistSession: false } });
    const { data: { user } } = await caller.auth.getUser(token);
    if (!user) return json({ error: 'not_signed_in' }, 401);

    const { text, genre } = await req.json().catch(() => ({}));
    if (typeof text !== 'string' || !text.trim() || text.length > MAX_TEXT) return json({ error: 'bad_text' }, 400);
    const voice = typeof genre === 'string' && Object.hasOwn(VOICES, genre) ? VOICES[genre] : null;
    if (!voice) return json({ error: 'bad_genre' }, 400);

    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const { data: ok, error } = await admin.rpc('voice_spend', { uid: user.id, bytes: new TextEncoder().encode(text).length });
    if (error) throw error;
    if (ok !== true) return json({ error: 'voice_cap' }, 429);

    // voice.mjs fish(): the model always in its header (a missing one silently becomes the paid default).
    const call = (model: string) => fetch('https://api.fish.audio/v1/tts', {
      method: 'POST',
      headers: { authorization: `Bearer ${env('FISH_API_KEY')}`, 'content-type': 'application/json', model },
      body: JSON.stringify({ text, reference_id: voice.id, format: 'mp3', normalize: true, latency: 'normal', prosody: { speed: voice.speed, volume: 0 } }),
      signal: AbortSignal.timeout(60_000),
    });
    let res = await call(MODEL);
    if (res.status === 402) {
      await res.body?.cancel();
      res = await call(FREE);
    }
    if (!res.ok) {
      await res.body?.cancel(); // Fish's answer may quote the line
      console.error(`voice: Fish Audio said ${res.status}`);
      const wait = res.headers.get('retry-after');
      return json({ error: 'fish', status: res.status }, res.status === 429 ? 503 : 502, wait ? { 'retry-after': wait } : {});
    }
    return new Response(res.body, { headers: { 'content-type': 'audio/mpeg' } });
  } catch (e) {
    console.error(e instanceof DOMException && e.name === 'TimeoutError' ? 'voice: Fish Audio timed out' : e);
    return json({ error: 'server' }, 500);
  }
});
