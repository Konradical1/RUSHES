// Links to Gold's pictures and clips. Who may see what is gold_keys_v2's answer to the caller.
//   POST /gold-media {ids}         {id: link}, five minutes each. A Fourth Shot or banner nobody has checked yet is looked
//                                  at first (check.ts): fine, and the very bytes looked at are kept at {key}.ok.jpg, which
//                                  no phone can write to, and linked; not fine, or no answer, and there is no link.
//   POST /gold-media {ids, bytes}  where to PUT one new file of yours
// ponytail: a Motion clip is not looked at, only its still (the judge's); friends who voted see it, and can report it.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { presign, remove } from '../_shared/s3.ts';
import { looksSafe } from './check.ts';

const env = (name: string) => Deno.env.get(name) ?? '';
const key = env('SUPABASE_ANON_KEY') || JSON.parse(env('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const serviceKey = env('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(env('SUPABASE_SECRET_KEYS') || '{}').default;
const admin = createClient(env('SUPABASE_URL'), serviceKey, { auth: { persistSession: false } });
const error = (message: string, status: number) => Response.json({ error: message }, { status });
const MAX = 1_500_000;
const base64 = (b: Uint8Array) => {
  let s = '';
  for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000));
  return btoa(s);
};

/** The checked copy's key, or null while there is none to show. */
async function check(file: string): Promise<string | null> {
  const { data: base, error: refused } = await admin.rpc('gold_check_start', { which: file });
  if (refused) throw refused;
  if (!base) return null;
  const done = async (ok: boolean) => {
    const { error } = await admin.rpc('gold_check_done', { which: file, ok });
    if (error) throw error;
  };
  const got = await fetch(await presign('GET', `${base}.jpg`, 60));
  if (!got.ok || Number(got.headers.get('content-length') ?? 0) > MAX) return await got.body?.cancel(), null;
  const bytes = new Uint8Array(await got.arrayBuffer());
  if (bytes.length > MAX || bytes[0] !== 0xff || bytes[1] !== 0xd8) return await done(false), null;
  const ok = await looksSafe(base64(bytes));
  if (ok === null) return null;
  if (ok) {
    const headers = { 'content-type': 'image/jpeg' };
    const put = await fetch(await presign('PUT', `${base}.ok.jpg`, 60, headers), { method: 'PUT', headers, body: bytes });
    await put.body?.cancel();
    if (!put.ok) throw new Error(`put ${put.status}`);
  }
  await done(ok);
  await remove(`${base}.jpg`).catch(() => {}); // the checked copy is the one shown now, or there is nothing to show
  return ok ? `${base}.ok.jpg` : null;
}

Deno.serve(async request => {
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!token || request.method !== 'POST') return error('not_signed_in', 401);
    const db = createClient(env('SUPABASE_URL'), key, {
      global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false },
    });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return error('not_signed_in', 401);
    const { ids, bytes } = await request.json().catch(() => ({}));
    const writing = bytes !== undefined;
    if (!Array.isArray(ids) || !ids.length || ids.length > (writing ? 1 : 24)
      || ids.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))) return error('bad_ids', 400);
    const { data, error: refused } = await db.rpc('gold_keys_v2', { ids, writing });
    if (refused) return error('no_media', 400);
    if (writing) {
      const row = data?.[0];
      if (!row) return error('no_media', 403);
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > (row.film ? 3500000 : MAX)) return error('bad_size', 400);
      const headers = { 'content-length': String(bytes), 'content-type': row.film ? 'video/mp4' : 'image/jpeg' };
      return Response.json({ url: await presign('PUT', row.obj, 90, headers), headers });
    }
    const links: Record<string, string> = {};
    await Promise.all(data.map(async (row: { id: string; obj: string; file: string; checked: boolean }) => {
      const obj = row.checked ? row.obj : await check(row.file).catch(e => (console.error(e), null));
      if (obj) links[row.id] = await presign('GET', obj, 300);
    }));
    return Response.json(links);
  } catch (e) { console.error(e); return error('unavailable', 503); }
});
