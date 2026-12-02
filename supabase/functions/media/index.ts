// Presigned bucket URLs. The database keeps object keys; the app only ever holds URLs that expire.
//   POST /media/upload-urls {job_id}  -> {urls: [{n, url, headers}]}: one PUT per item of the caller's uploading job, in
//                                        item order. Content-Type (by ext) and Content-Length (items[n].bytes) are signed:
//                                        send exactly `headers`.
//   POST /media/urls {reel_ids}       -> {[reel_id]: {video, poster}}: GETs for the reels the caller can read.
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

import { presign } from '../_shared/s3.ts';

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp',
  mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Legacy key first; newer projects only have the JSON map of named keys.
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;

type Item = { n: number; ext: string; bytes: number };
const json = (body: unknown, status = 200) => Response.json(body, { status });
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

Deno.serve(async (req) => {
  try {
    const token = req.headers.get('Authorization')?.replace(/^Bearer /, '');
    if (req.method !== 'POST' || !token) return json({ error: 'not_signed_in' }, 401);
    // A client acting as the caller, so RLS decides every row it gets back.
    const db = createClient(Deno.env.get('SUPABASE_URL')!, ANON_KEY, {
      global: { headers: { Authorization: `Bearer ${token}` } },
      auth: { persistSession: false },
    });
    const { data: { user } } = await db.auth.getUser(token);
    if (!user) return json({ error: 'not_signed_in' }, 401);
    const body = await req.json().catch(() => ({}));
    const route = new URL(req.url).pathname.split('/').pop();

    if (route === 'upload-urls') {
      if (!isId(body.job_id)) return json({ error: 'bad_job' }, 400);
      const { data: job, error } = await db.from('jobs').select('id, user_id, status, items').eq('id', body.job_id).maybeSingle();
      if (error) throw error;
      if (!job || job.user_id !== user.id || job.status !== 'uploading') return json({ error: 'not_uploading' }, 409);
      // create_job already held every item to the extension list and 150 MB, and stored them sorted by n.
      const urls = await Promise.all((job.items as Item[]).map(async (it) => {
        const headers = { 'content-length': String(it.bytes), 'content-type': TYPES[it.ext] };
        const url = await presign('PUT', `raw/${user.id}/${job.id}/${String(it.n).padStart(2, '0')}.${it.ext}`, 600, headers);
        return { n: it.n, url, headers };
      }));
      return json({ urls });
    }

    if (route === 'urls') {
      const ids = Array.isArray(body.reel_ids) ? body.reel_ids.filter(isId).slice(0, 100) : [];
      if (!ids.length) return json({});
      const { data: reels, error } = await db.from('reels').select('id, video_key, poster_key').in('id', ids);
      if (error) throw error;
      const out: Record<string, { video: string; poster: string }> = {};
      await Promise.all(reels.map(async (r) => {
        out[r.id] = { video: await presign('GET', r.video_key, 3600), poster: await presign('GET', r.poster_key, 3600) };
      }));
      return json(out);
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
