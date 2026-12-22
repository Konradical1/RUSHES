import { createClient } from 'npm:@supabase/supabase-js@2.119.0';
import { presign } from '../_shared/s3.ts';

const key = Deno.env.get('SUPABASE_ANON_KEY') || JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const error = (message: string, status: number) => Response.json({ error: message }, { status });
Deno.serve(async request => {
  try {
    const token = request.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (!token || request.method !== 'POST') return error('not_signed_in', 401);
    const db = createClient(Deno.env.get('SUPABASE_URL')!, key, {
      global: { headers: { Authorization: 'Bearer ' + token } }, auth: { persistSession: false },
    });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return error('not_signed_in', 401);
    const { ids, bytes } = await request.json().catch(() => ({}));
    const writing = bytes !== undefined;
    if (!Array.isArray(ids) || !ids.length || ids.length > (writing ? 1 : 24)
      || ids.some(id => typeof id !== 'string' || !/^[a-f0-9-]{36}$/i.test(id))) return error('bad_ids', 400);
    const { data, error: refused } = await db.rpc('gold_keys_v1', { ids, writing });
    if (refused) return error('no_media', 400);
    if (writing) {
      const row = data?.[0];
      if (!row) return error('no_media', 403);
      if (!Number.isSafeInteger(bytes) || bytes < 1 || bytes > (row.film ? 3500000 : 1500000)) return error('bad_size', 400);
      const headers = { 'content-length': String(bytes), 'content-type': row.film ? 'video/mp4' : 'image/jpeg' };
      return Response.json({ url: await presign('PUT', row.obj, 90, headers), headers });
    }
    const links: Record<string, string> = {};
    await Promise.all(data.map(async (row: { id: string; obj: string }) => { links[row.id] = await presign('GET', row.obj, 300); }));
    return Response.json(links);
  } catch { return error('unavailable', 503); }
});
