// Presigned bucket URLs. The database keeps object keys; the app only ever holds URLs that expire.
//   POST /media/upload-urls {job_id}  -> {urls: [{n, url, headers}]}: one PUT per item of the caller's uploading job, in
//                                        item order. Content-Type (by ext) and Content-Length (items[n].bytes) are signed:
//                                        send exactly `headers`.
//   POST /media/upload-url {job_id, n, ext, bytes} -> {url, headers}: one PUT for item n of the caller's open job
//                                        (open_job), the moment the phone has it ready; sign_item holds it to the job's
//                                        limits first and records its real ext and size. Send exactly `headers`.
//   POST /media/inbox-url {client_key, kind, ext, bytes, taken_at} -> {id, status, url?, headers?}: one item of the day
//                                        sent before the tap (20261205000001_inbox.sql). inbox_sign holds it to the inbox
//                                        switch, both yeses, its kind, 150 MB, its day, the day's count and the cap. url
//                                        (an hour; send exactly `headers`) only while status is 'signed': 'stored' or
//                                        'noted' means the server has it already.
//   POST /media/inbox-slots           -> {slots: [{id, url, until}]}: new blind PUTs, valid 7 days, for the PhotoKit
//                                        background upload extension. Nothing but the key is signed (it sends whatever the
//                                        asset is), so the worker's check of the stored size is what holds it to 150 MB.
//                                        Bind each used one with inbox_bind.
//   POST /media/urls {reel_ids}       -> {[reel_id]: {video, poster}}: GETs for the reels the caller can read, but a local
//                                        one (its video is only on the author's phone, 20261210000300_three_ways.sql).
//   POST /media/reel-upload {reel_id, video_bytes, poster_bytes?} -> {video: {url, headers}, poster?: {url, headers}}:
//                                        PUTs of one of the caller's own reels made on the phone (way 'words' or 'phone') to
//                                        its keys, the mp4 at most 100 MB and the poster JPEG at most 1 MB; poster_bytes
//                                        left out or 0: no poster, and no `poster` in the answer. Send exactly `headers`,
//                                        then /media/reel-stored before posting it. 404 not_found, 400 bad_size or too_big.
//   POST /media/reel-stored {reel_id} -> {stored: true}: the reel's video is in the bucket (a HEAD), so it is marked
//                                        stored (reel_stored, service role) and can be posted. 404 not_found (not the
//                                        caller's reel made on the phone), 409 not_uploaded.
//   POST /media/reel-delete {reel_id} -> {deleted: true}: one of the caller's own reels, for good: its video and poster
//                                        leave the bucket first, then the row (20261209000400_own_reel.sql lets the author
//                                        delete it; likes, comments and views go with it). 404 not_found otherwise.
//   POST /media/photo-upload {bytes}  -> {url, headers}: one PUT of the caller's profile picture (a JPEG, at most 1 MB)
//                                        to photos/{uid}.jpg. Send exactly `headers`, then call set_photo(true).
//   POST /media/photo-remove          -> {removed: true}: deletes that object and clears profiles.photo_at.
//   POST /media/photo-urls {user_ids} -> {[user_id]: {url, at}}: GETs for the pictures of the caller, their friends and
//                                        anyone with a friend request either way, not blocked, that have one; `at` is
//                                        photo_at, to cache by. Anyone else is left out.
//   POST /media/entry-upload {slot, bytes, taken_at} -> {entry_id, url, headers, swaps_left}: one contest entry, a JPEG
//                                        of at most 2 MB. enter (20261210000200_contest.sql) holds it to the day, the
//                                        consent and the swaps, and makes the row; a swapped-out photo leaves the bucket.
//                                        Send exactly `headers` to entries/{uid}/{entry_id}.jpg within 60 s, then
//                                        /contest/score.
//   POST /media/entry-upload {entry_id, bytes} -> the same: the PUT again for one of the caller's entries whose photo
//                                        never arrived (reupload: no new row, no swap). 409 no_entry once the judge has it.
//   POST /media/entry-urls {entry_ids} -> {[entry_id]: url}: GETs (10 minutes) for the entries the caller may see
//                                        (entry_keys: their own, and others' only once they have entered today).
import { createClient } from 'npm:@supabase/supabase-js@2.119.0';

import { head, presign, remove } from '../_shared/s3.ts';

const TYPES: Record<string, string> = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', heic: 'image/heic', heif: 'image/heif', webp: 'image/webp',
  mov: 'video/quicktime', mp4: 'video/mp4', m4v: 'video/x-m4v',
};
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
// Legacy key first; newer projects only have the JSON map of named keys.
const ANON_KEY = Deno.env.get('SUPABASE_ANON_KEY') || JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') || '{}').default;
const SERVICE_KEY = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY') || JSON.parse(Deno.env.get('SUPABASE_SECRET_KEYS') || '{}').default;

// What inbox_sign and inbox_slots refuse with; anything else is a server error.
const INBOX_REFUSALS = ['inbox_off', 'no_consent', 'no_prepare', 'bad_item', 'too_big', 'bad_day', 'inbox_full', 'daily_cap', 'signed', 'failed', 'dropped'];
// What enter refuses with.
const ENTER_REFUSALS = ['not_signed_in', 'no_profile', 'bad_slot', 'no_consent', 'closed', 'not_today', 'no_swaps'];

type Item = { n: number; ext: string; bytes: number };
const json = (body: unknown, status = 200) => Response.json(body, { status });
const isId = (v: unknown): v is string => typeof v === 'string' && UUID.test(v);

Deno.serve(async (req) => {
  try {
    // Never redirect an Incognito client to the storage URL. Its path identifies the author.
    // This bearer link has the same lifetime and scope as the normal signed photo URL.
    const url = new URL(req.url);
    if (req.method === 'GET' && url.pathname.endsWith('/world-photo')) {
      const receipt = url.searchParams.get('receipt');
      if (!isId(receipt)) return json({ error: 'not_found' }, 404);
      const admin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE_KEY, { auth: { persistSession: false } });
      const { data: key, error } = await admin.rpc('resolve_world_photo', { receipt });
      if (error || !key) return json({ error: 'not_found' }, 404);
      const photo = await fetch(await presign('GET', key, 30));
      if (!photo.ok) return json({ error: 'not_found' }, 404);
      return new Response(photo.body, { headers: { 'Content-Type': 'image/jpeg', 'Cache-Control': 'private, no-store' } });
    }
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

    if (route === 'upload-url') {
      const { job_id, n, bytes } = body;
      const ext = typeof body.ext === 'string' ? body.ext : '';
      if (!isId(job_id) || !Number.isInteger(n) || !Object.hasOwn(TYPES, ext) || !Number.isInteger(bytes)) return json({ error: 'bad_item' }, 400);
      // As the caller: the job must be theirs, still uploading and open; n one it declared; ext one of its kind's; bytes
      // within its declared ceiling and the job's 1.5 GB; an item signed before only ever the same file again.
      const { error } = await db.rpc('sign_item', { job: job_id, n, ext, bytes });
      if (error) {
        if (['not_uploading', 'not_open', 'bad_item', 'signed', 'too_big', 'job_too_big'].includes(error.message)) return json({ error: error.message }, 409);
        throw error;
      }
      const headers = { 'content-length': String(bytes), 'content-type': TYPES[ext] };
      const url = await presign('PUT', `raw/${user.id}/${job_id}/${String(n).padStart(2, '0')}.${ext}`, 600, headers);
      return json({ url, headers });
    }

    if (route === 'inbox-url') {
      const { client_key, kind, bytes, taken_at } = body;
      const ext = typeof body.ext === 'string' ? body.ext : '';
      if (typeof client_key !== 'string' || typeof kind !== 'string' || !Object.hasOwn(TYPES, ext) || !Number.isInteger(bytes)
          || typeof taken_at !== 'string' || isNaN(Date.parse(taken_at))) return json({ error: 'bad_item' }, 400);
      const { data: it, error } = await db.rpc('inbox_sign', { client_key, kind, ext, bytes, taken_at });
      if (error) {
        if (INBOX_REFUSALS.includes(error.message)) return json({ error: error.message }, 409);
        throw error;
      }
      if (it.status !== 'signed') return json({ id: it.id, status: it.status });
      const headers = { 'content-length': String(bytes), 'content-type': TYPES[ext] };
      return json({ id: it.id, status: it.status, url: await presign('PUT', `raw/${user.id}/inbox/${it.id}`, 3600, headers), headers });
    }

    if (route === 'inbox-slots') {
      const { data: rows, error } = await db.rpc('inbox_slots');
      if (error) {
        if (INBOX_REFUSALS.includes(error.message)) return json({ error: error.message }, 409);
        throw error;
      }
      // 604800 s: the longest link R2 signs.
      const slots = await Promise.all((rows as { id: string; until: string }[]).map(async (s) => (
        { id: s.id, url: await presign('PUT', `raw/${user.id}/inbox/${s.id}`, 604800), until: s.until }
      )));
      return json({ slots });
    }

    if (route === 'urls') {
      const ids = Array.isArray(body.reel_ids) ? body.reel_ids.filter(isId).slice(0, 100) : [];
      if (!ids.length) return json({});
      const { data: reels, error } = await db.from('reels').select('id, video_key, poster_key, local').in('id', ids);
      if (error) throw error;
      const out: Record<string, { video: string; poster: string }> = {};
      // A local reel's keys name nothing yet: the author plays it from the phone.
      await Promise.all(reels.filter((r) => !r.local).map(async (r) => {
        out[r.id] = { video: await presign('GET', r.video_key, 3600), poster: await presign('GET', r.poster_key, 3600) };
      }));
      return json(out);
    }

    if (route === 'reel-upload' || route === 'reel-stored') {
      if (!isId(body.reel_id)) return json({ error: 'not_found' }, 404);
      const { data: reel, error } = await db.from('reels').select('id, user_id, way, video_key, poster_key').eq('id', body.reel_id).maybeSingle();
      if (error) throw error;
      // The author's own, and only one the phone made: a server reel's files are the worker's to write.
      if (!reel || reel.user_id !== user.id || !['words', 'phone'].includes(reel.way)) return json({ error: 'not_found' }, 404);

      if (route === 'reel-stored') {
        // The video, not the client's word for it: a reel posted with no file would be a reel friends cannot play. The
        // poster may be missing (the app keeps a reel without one).
        if (await head(reel.video_key) === null) return json({ error: 'not_uploaded' }, 409);
        const admin = createClient(Deno.env.get('SUPABASE_URL')!, SERVICE_KEY, { auth: { persistSession: false } });
        const { error: refused } = await admin.rpc('reel_stored', { uid: user.id, reel: reel.id });
        if (refused) {
          if (refused.message === 'not_found') return json({ error: 'not_found' }, 404); // deleted meanwhile
          throw refused;
        }
        return json({ stored: true });
      }

      // The sizes are signed, so a PUT of anything bigger (or smaller) than declared is refused by the bucket.
      const { video_bytes } = body, poster_bytes = body.poster_bytes ?? 0;
      if (!Number.isInteger(video_bytes) || video_bytes < 1 || !Number.isInteger(poster_bytes) || poster_bytes < 0) return json({ error: 'bad_size' }, 400);
      if (video_bytes > 104_857_600 || poster_bytes > 1_048_576) return json({ error: 'too_big' }, 400);
      const put = async (key: string, bytes: number, type: string) => {
        const headers = { 'content-length': String(bytes), 'content-type': type };
        return { url: await presign('PUT', key, 600, headers), headers };
      };
      const video = await put(reel.video_key, video_bytes, 'video/mp4');
      return json(poster_bytes ? { video, poster: await put(reel.poster_key, poster_bytes, 'image/jpeg') } : { video });
    }

    if (route === 'reel-delete') {
      if (!isId(body.reel_id)) return json({ error: 'not_found' }, 404);
      const { data: reel, error } = await db.from('reels').select('id, user_id, video_key, poster_key').eq('id', body.reel_id).maybeSingle();
      if (error) throw error;
      if (!reel || reel.user_id !== user.id) return json({ error: 'not_found' }, 404); // a friend's reel reads fine; it isn't theirs to delete
      // The files first: if this fails the reel is still there to try again, and no video is left behind with no row.
      await Promise.all([remove(reel.video_key), remove(reel.poster_key)]);
      const { data: gone, error: refused } = await db.from('reels').delete().eq('id', reel.id).select('id');
      if (refused) throw refused;
      // A delete RLS turns down is no error, only no rows: the migration with the "author deletes" policy isn't there.
      if (!gone?.length) throw new Error(`reel ${reel.id} not deleted: is 20261209000400_own_reel.sql deployed?`);
      return json({ deleted: true });
    }

    if (route === 'photo-upload') {
      // The app sends a 512 px JPEG of about 100 KB; 1 MB leaves room without letting the bucket fill with originals.
      if (!Number.isInteger(body.bytes) || body.bytes < 1 || body.bytes > 1_048_576) return json({ error: 'bad_photo' }, 400);
      const headers = { 'content-length': String(body.bytes), 'content-type': 'image/jpeg' };
      return json({ url: await presign('PUT', `photos/${user.id}.jpg`, 600, headers), headers });
    }

    if (route === 'photo-remove') {
      await remove(`photos/${user.id}.jpg`);
      const { error } = await db.rpc('set_photo', { has: false });
      if (error) throw error;
      return json({ removed: true });
    }

    if (route === 'photo-urls') {
      // Only people you are connected to: yourself, friends, and a friend request either way. Nobody checks the
      // pictures, so a stranger's (in search, a commenter on a friend's reel) is never handed out; the app shows letters.
      const { data: pairs, error: notRead } = await db.from('friendships').select('user_a, user_b'); // RLS: rows with you in them
      if (notRead) throw notRead;
      const near = new Set<string>([user.id, ...pairs.flatMap((f) => [f.user_a, f.user_b])]);
      const ids = Array.isArray(body.user_ids) ? body.user_ids.filter(isId).filter((id: string) => near.has(id)).slice(0, 200) : [];
      if (!ids.length) return json({});
      const { data: rows, error } = await db.from('profiles').select('id, photo_at').in('id', ids).not('photo_at', 'is', null);
      if (error) throw error;
      const out: Record<string, { url: string; at: string }> = {};
      await Promise.all(rows.map(async (p) => {
        out[p.id] = { url: await presign('GET', `photos/${p.id}.jpg`, 3600), at: p.photo_at };
      }));
      return json(out);
    }

    if (route === 'entry-upload') {
      // The app sends a 1280 px JPEG of about 300 KB.
      const { bytes, taken_at } = body;
      if (!Number.isInteger(bytes) || bytes < 1 || bytes > 2_097_152) return json({ error: 'bad_photo' }, 400);
      const headers = { 'content-length': String(bytes), 'content-type': 'image/jpeg' };
      // 60 s: the phone PUTs at once. The PUT stays usable till then, so functions/contest copies what it judged to a
      // key of its own; this one is only ever the upload.
      const put = (key: string) => presign('PUT', key, 60, headers);
      if (body.entry_id !== undefined) {
        // The PUT again for an entry whose photo never arrived (reupload): same row, no swap. 'no_entry', not
        // not_found, which the app reads as a server without the contest.
        if (!isId(body.entry_id)) return json({ error: 'no_entry' }, 409);
        const { data, error } = await db.rpc('reupload', { entry: body.entry_id });
        if (error) {
          if (error.message === 'not_found') return json({ error: 'no_entry' }, 409);
          if (ENTER_REFUSALS.includes(error.message)) return json({ error: error.message }, 409);
          throw error;
        }
        const [it] = data as { photo_key: string; swaps_left: number }[];
        return json({ entry_id: body.entry_id, url: await put(it.photo_key), headers, swaps_left: it.swaps_left });
      }
      if (typeof taken_at !== 'string' || isNaN(Date.parse(taken_at))) return json({ error: 'bad_photo' }, 400);
      const slot = Number.isInteger(body.slot) ? body.slot : -1; // enter answers bad_slot
      const { data, error } = await db.rpc('enter', { slot, taken_at });
      if (error) {
        if (ENTER_REFUSALS.includes(error.message)) return json({ error: error.message }, 409);
        throw error;
      }
      const [it] = data as { entry_id: string; photo_key: string; old_key: string | null; swaps_left: number }[];
      // The swapped-out row is gone already; a photo left behind is only bytes (account/delete still finds it).
      if (it.old_key) await remove(it.old_key).catch(console.error);
      return json({ entry_id: it.entry_id, url: await put(it.photo_key), headers, swaps_left: it.swaps_left });
    }

    if (route === 'entry-urls') {
      const ids = Array.isArray(body.entry_ids) ? body.entry_ids.filter(isId).slice(0, 100) : [];
      if (!ids.length) return json({});
      const { data: rows, error } = await db.rpc('entry_keys', { ids });
      if (error) throw error;
      const out: Record<string, string> = {};
      // 10 minutes, not an hour: a photo hidden after reports, or from someone who blocked you, stops opening soon
      // after (the app asks again before then).
      await Promise.all((rows as { id: string; photo_key: string }[]).map(async (e) => {
        out[e.id] = e.photo_key.startsWith('masked/')
          ? `${Deno.env.get('SUPABASE_URL')}/functions/v1/media/world-photo?receipt=${e.photo_key.slice(7)}`
          : await presign('GET', e.photo_key, 600);
      }));
      return json(out);
    }

    return json({ error: 'not_found' }, 404);
  } catch (e) {
    console.error(e);
    return json({ error: 'server' }, 500);
  }
});
