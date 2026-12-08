// The first reel's look at the week: Claude Haiku rates small previews of the week's photos and videos for how much each
// would make the reel worth watching, so the phone's pick (mobile/src/lib/rules.ts pickBest) favours what happens in a
// picture and not only how sharp it is.
//   POST /judge {items: [{jpeg (base64, about 384 px), kind: 'photo' | 'video', seconds}]}  up to MAX_ITEMS a call
//     -> {items: [{interest 0-10, junk}]} in the same order; junk: a screenshot, a meme, a receipt, a note...
// Only for someone who said yes to AI consent (the words in mobile/src/data/store.tsx CONSENT say previews go to
// Anthropic). Nothing is stored: the previews live only for the call.
import Anthropic from 'npm:@anthropic-ai/sdk@1.14.0';
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

const env = (name: string) => Deno.env.get(name) ?? '';
const ANON_KEY = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const MAX_ITEMS = 25;
const MAX_JPEG = 200_000; // base64 characters: a 384 px preview is about 30 000
// ponytail: no per-person daily cap; a call is about $0.001 (Haiku 5.5, 25 previews). Count calls per day if anyone
// ever calls it in a loop.

const anthropic = new Anthropic({ apiKey: env('ANTHROPIC_API_KEY'), maxRetries: 2, timeout: 30_000 });
const json = (body: unknown, status = 200) => Response.json(body, { status });

const SYSTEM = `You help pick the moments for someone's highlight reel of their week, a short video their friends watch. You are shown numbered pictures from their camera roll; a video is shown as one frame from it.

For each picture give:
- what: what it shows, in a few words (look at the picture itself, never at its neighbours).
- interest, 0 to 10: how much it would make the reel worth watching.
  8-10: people doing something together, a face with real expression, an event (a concert, a party, a game, a trip, a celebration), action, animals, a striking place, a moment that tells a story.
  4-7: a pleasant but quiet shot: food, scenery, a place, someone posing still, a pet asleep.
  0-3: nothing is happening: a wall, a floor, a ceiling, a blurry, dark or accidental shot, a random object.
  A video moves, so rate the moment it shows, not how sharp the frame is.
- junk: true for things that are not a moment of their life: a screenshot, a meme or an image saved from elsewhere, a document, a receipt, a note, a whiteboard, a QR code, a price tag or sign photographed to remember it.

Answer for every number, in order.`;

const SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['items'],
  properties: {
    items: {
      type: 'array',
      items: {
        type: 'object',
        additionalProperties: false,
        required: ['n', 'what', 'interest', 'junk'],
        properties: { n: { type: 'integer' }, what: { type: 'string' }, interest: { type: 'integer' }, junk: { type: 'boolean' } },
      },
    },
  },
};

type Item = { jpeg: string; kind: 'photo' | 'video'; seconds?: number };
const valid = (i: Item) =>
  typeof i?.jpeg === 'string' && i.jpeg.length > 0 && i.jpeg.length <= MAX_JPEG && (i.kind === 'photo' || i.kind === 'video');

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    const caller = createClient(env('SUPABASE_URL'), ANON_KEY, { auth: { persistSession: false } });
    const { data: { user } } = await caller.auth.getUser(token);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const admin = createClient(env('SUPABASE_URL'), SERVICE_KEY, { auth: { persistSession: false } });
    const { data: me, error } = await admin.from('profile_private').select('ai_consent_at').eq('id', user.id).maybeSingle();
    if (error) throw error;
    if (!me?.ai_consent_at) return json({ error: 'no_consent' }, 403);

    const items: Item[] = (await req.json().catch(() => ({}))).items;
    if (!Array.isArray(items) || !items.length || items.length > MAX_ITEMS || !items.every(valid)) return json({ error: 'bad_items' }, 400);

    const content: Anthropic.ContentBlockParam[] = items.flatMap((i, n) => [
      { type: 'text' as const, text: `${n + 1}: ${i.kind === 'video' ? `video, ${Math.round(i.seconds ?? 0)} s` : 'photo'}` },
      { type: 'image' as const, source: { type: 'base64' as const, media_type: 'image/jpeg' as const, data: i.jpeg } },
    ]);
    const res = await anthropic.messages.create({
      model: 'claude-haiku-5-5',
      max_tokens: 4000,
      thinking: { type: 'disabled' }, // a quick rating per picture; thinking would only make it slower
      system: SYSTEM,
      messages: [{ role: 'user', content }],
      output_config: { effort: 'low', format: { type: 'json_schema', schema: SCHEMA } },
    });
    if (res.stop_reason !== 'end_turn') return json({ error: `model_${res.stop_reason}` }, 502);
    const text = res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('');
    const rated = new Map<number, { interest: number; junk: boolean }>(
      (JSON.parse(text).items as { n: number; interest: number; junk: boolean }[]).map((r) => [r.n, r]),
    );
    // One the model skipped comes back null: the phone then picks it by its own judge alone.
    return json({
      items: items.map((_, n) => {
        const r = rated.get(n + 1);
        return r ? { interest: Math.max(0, Math.min(10, r.interest)), junk: r.junk } : null;
      }),
      usage: { in: res.usage.input_tokens, out: res.usage.output_tokens },
    });
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
