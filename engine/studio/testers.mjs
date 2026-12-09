// The Studio's testers tab: what beta testers said about their reels in the app (public.feedback), the job's skip log, the reel itself from
// R2, and a day's clips a tester chose to share (keep/{user}/{job}/), made into a roll. Contract: docs/superpowers/specs/2026-12-07-tester-feedback-design.md.
// Secrets come from engine/.env into a plain object, never into process.env (the makes the Studio spawns inherit that), and are never printed.
import path from 'node:path';
import { createRequire } from 'node:module';
import { parseEnv } from 'node:util';
import { createWriteStream, existsSync } from 'node:fs';
import { mkdir, readFile, readdir, rename, rm, utimes } from 'node:fs/promises';
import { pipeline } from 'node:stream/promises';

export const CHIPS = { too_fast: 'too fast', too_slow: 'too slow', wrong_clips: 'wrong clips', missed_best: 'missed the best part',
  cringe_words: 'words were cringe', music_off: 'music off', voice_off: 'voice off', loved_it: 'loved it' };
export const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// engine/.env as the worker reads it; the real environment wins.
export async function loadEnv(engine) {
  let file = {};
  try { file = parseEnv(await readFile(path.join(engine, '.env'), 'utf8')); } catch { /* everything may come from the environment */ }
  return { ...file, ...process.env };
}

// db(table, query): PostgREST rows with the service role. s3.list(prefix) / s3.get(key, file): the bucket, signed by the worker's aws4fetch
// (engine/worker/node_modules; `npm ci` there). An error says which table or call and the status, never a key.
export function clients(env, { fetch: f = fetch, s3fetch } = {}) {
  const need = names => { const miss = names.filter(k => !env[k]); if (miss.length) throw new Error(`${miss.join(', ')} not set in engine/.env`); };
  // `patch`: the rows the query names are changed to it (the shots page); without it, a read.
  const db = async (table, query, patch) => {
    need(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
    const key = env.SUPABASE_SERVICE_ROLE_KEY;
    const res = await f(`${env.SUPABASE_URL.replace(/\/+$/, '')}/rest/v1/${table}?${query}`, { headers: { apikey: key, Authorization: `Bearer ${key}`, ...(patch && { 'content-type': 'application/json', Prefer: 'return=representation' }) },
      ...(patch && { method: 'PATCH', body: JSON.stringify(patch) }) });
    if (!res.ok) { const b = await res.json().catch(() => ({})); throw new Error(`${table}: ${res.status}${b?.message ? ` ${String(b.message).slice(0, 200)}` : ''}`); }
    return res.json();
  };
  const sign = async (url, init) => {
    need(['S3_ENDPOINT', 'S3_REGION', 'S3_BUCKET', 'S3_ACCESS_KEY_ID', 'S3_SECRET_ACCESS_KEY']);
    if (!s3fetch) {
      const { AwsClient } = createRequire(new URL('../worker/package.json', import.meta.url))('aws4fetch');
      const aws = new AwsClient({ accessKeyId: env.S3_ACCESS_KEY_ID, secretAccessKey: env.S3_SECRET_ACCESS_KEY, service: 's3', region: env.S3_REGION });
      s3fetch = (u, i) => aws.fetch(u, i);
    }
    return s3fetch(url, init);
  };
  const base = () => `${env.S3_ENDPOINT.replace(/\/+$/, '')}/${env.S3_BUCKET}`;
  const s3 = {
    // ponytail: one page of ListObjectsV2 (1000 keys); a day's share is capped far below that.
    list: async prefix => {
      const res = await sign(`${base()}?list-type=2&prefix=${encodeURIComponent(prefix)}`);
      if (!res.ok) throw new Error(`storage list: ${res.status}`);
      return [...(await res.text()).matchAll(/<Key>([^<]+)<\/Key>/g)].map(m => m[1].replace(/&amp;/g, '&'));
    },
    // Into file.part first, so a half download is never taken for the file.
    get: async (key, file) => {
      const res = await sign(`${base()}/${key.split('/').map(encodeURIComponent).join('/')}`);
      if (!res.ok) throw new Error(`storage get: ${res.status}`);
      await pipeline(res.body, createWriteStream(`${file}.part`));
      await rename(`${file}.part`, file);
    },
  };
  // Every sign-up (auth.users), for the growth tab. ponytail: pages of 1000 until a short page.
  const users = async () => {
    need(['SUPABASE_URL', 'SUPABASE_SERVICE_ROLE_KEY']);
    const key = env.SUPABASE_SERVICE_ROLE_KEY, out = [];
    for (let page = 1; ; page++) {
      const res = await f(`${env.SUPABASE_URL.replace(/\/+$/, '')}/auth/v1/admin/users?page=${page}&per_page=1000`, { headers: { apikey: key, Authorization: `Bearer ${key}` } });
      if (!res.ok) throw new Error(`auth users: ${res.status}`);
      const list = (await res.json()).users ?? [];
      out.push(...list);
      if (list.length < 1000) return out;
    }
  };
  return { db, s3, users };
}

// jobs.report (worker/lib.mjs reportOf): items is the skip log, one row per upload with used and why.
export function summary(rep) {
  const items = (Array.isArray(rep?.items) ? rep.items : []).map(i => ({ n: i?.n, kind: i?.kind ?? null, seconds: i?.seconds ?? null, used: !!i?.used, why: i?.why ?? null }));
  const skipped = {};
  for (const i of items) if (!i.used && i.why) skipped[i.why] = (skipped[i.why] ?? 0) + 1;
  const left = items.filter(i => !i.used && !i.why).length, used = items.filter(i => i.used).length;
  const line = !items.length ? 'no skip log' : [`used ${used} of ${items.length}`,
    ...(Object.keys(skipped).length ? [`skipped ${Object.entries(skipped).map(([w, n]) => `${n} ${w.replace(/_/g, ' ')}`).join(', ')}`] : []),
    ...(left ? [`${left} usable left out by the story`] : [])].join('; ');
  return { title: rep?.title ?? null, seconds: rep?.seconds ?? null, usd: rep?.usd ?? null, used, total: items.length, skipped, left, line, items };
}

// Every reel with feedback or a job whose clips were kept, newest first. Each read fails soft: what failed is in errors, the rest still shows.
export async function load({ db }) {
  const errors = [], soft = p => p.catch(e => { const m = String(e.message ?? e); if (!errors.includes(m)) errors.push(m); return []; });
  const fb = await soft(db('feedback', 'select=id,reel_id,at_s,rating,chips,text,created_at,updated_at&order=created_at.asc'));
  const fbReels = [...new Set(fb.map(x => x.reel_id))].filter(id => UUID.test(id));
  const jobs = await soft(db('jobs', `select=id,user_id,day,genre,reel_id,report,keep,kept_at,created_at&or=(kept_at.not.is.null${fbReels.length ? `,reel_id.in.(${fbReels})` : ''})`));
  const ids = [...new Set([...fbReels, ...jobs.map(j => j.reel_id).filter(id => UUID.test(id ?? ''))])];
  if (!ids.length) return { reels: [], errors };
  const reels = await soft(db('reels', `select=id,user_id,day,genre,title,seconds,video_key,created_at&id=in.(${ids})`));
  const users = [...new Set(reels.map(r => r.user_id))].filter(id => UUID.test(id));
  const names = new Map((users.length ? await soft(db('profiles', `select=id,username&id=in.(${users})`)) : []).map(p => [p.id, p.username]));
  const out = reels.map(r => {
    const mine = fb.filter(x => x.reel_id === r.id), card = mine.find(x => x.at_s == null);
    const job = jobs.filter(j => j.reel_id === r.id).sort((a, b) => !!b.kept_at - !!a.kept_at || String(b.created_at).localeCompare(String(a.created_at)))[0];
    return {
      id: r.id, user_id: r.user_id, username: names.get(r.user_id) ?? '(unknown)', day: r.day, genre: r.genre, title: r.title, seconds: r.seconds,
      created_at: r.created_at, video_key: r.video_key,
      card: card ? { rating: card.rating, chips: (card.chips ?? []).map(c => CHIPS[c] ?? c), text: card.text ?? '', created_at: card.created_at, updated_at: card.updated_at } : null,
      notes: mine.filter(x => x.at_s != null).map(x => ({ id: x.id, at_s: Number(x.at_s), text: x.text, created_at: x.created_at, updated_at: x.updated_at })).sort((a, b) => a.at_s - b.at_s),
      job: job ? { id: job.id, keep: !!job.keep, kept_at: job.kept_at ?? null, report: summary(job.report) } : null,
    };
  }).sort((a, b) => String(b.created_at).localeCompare(String(a.created_at)));
  return { reels: out, errors };
}

// A tester's shared day as a roll folder: keep/{user}/{job}/NN.ext into dir/<job>/, items.json beside it as dir/<job>.items.json (so the
// engine never sees it as a skipped file) and each clip dated by its taken_at, as the worker does. Files already here are not fetched again.
export async function keepRoll({ s3, dir, job }) {
  const prefix = `keep/${job.user_id}/${job.id}/`, folder = path.join(dir, job.id);
  await mkdir(folder, { recursive: true });
  for (const key of await s3.list(prefix)) {
    const name = key.slice(prefix.length);
    if (!key.startsWith(prefix) || !/^[\w-]+\.\w{1,5}$/.test(name)) continue; // only plain names: nothing can land outside the folder
    const dest = name === 'items.json' ? path.join(dir, `${job.id}.items.json`) : path.join(folder, name);
    if (!existsSync(dest)) await s3.get(key, dest);
  }
  try {
    const j = JSON.parse(await readFile(path.join(dir, `${job.id}.items.json`), 'utf8'));
    for (const it of (Array.isArray(j) ? j : j?.items) ?? []) {
      const file = path.join(folder, `${String(it?.n).padStart(2, '0')}.${it?.ext}`), taken = new Date(it?.taken_at);
      if (/^\w{1,5}$/.test(it?.ext ?? '') && it?.taken_at && !isNaN(taken) && existsSync(file)) await utimes(file, taken, taken);
    }
  } catch { /* no items.json: the clips keep their download time */ }
  const media = (await readdir(folder)).filter(f => !f.endsWith('.part'));
  if (!media.length) { await rm(folder, { recursive: true, force: true }); throw new Error('no kept clips in storage for this job'); }
  return folder;
}

// The privacy policy: a tester who stops sharing (or deletes the job or account) gets the Studio's copy deleted too. Every kept/<job>/ whose
// job is gone, or has keep false or no kept_at, is removed with its items.json; the caller drops its roll and runs. If the jobs cannot be
// read, nothing is removed. Returns the removed job ids.
export async function purgeKept({ db, dir }) {
  const ids = (await readdir(dir, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory() && UUID.test(e.name)).map(e => e.name);
  if (!ids.length) return [];
  let jobs;
  try { jobs = new Map((await db('jobs', `select=id,keep,kept_at&id=in.(${ids})`)).map(j => [j.id, j])); } catch { return []; }
  const gone = ids.filter(id => !(jobs.get(id)?.keep && jobs.get(id)?.kept_at));
  for (const id of gone) {
    await rm(path.join(dir, id), { recursive: true, force: true });
    await rm(path.join(dir, `${id}.items.json`), { force: true });
  }
  return gone;
}

export const rollFor = (reel, folder) => ({ id: reel.job.id.slice(0, 8), label: `${reel.username} ${reel.day}`, folder, owner: reel.username });

// The handoff's Testers section: every card and note written or changed after `since` (all of them when since is empty).
export function testersSection(reels, since, { names = {}, rolls = [], video = () => null } = {}) {
  const after = x => !since || Date.parse(x.updated_at ?? x.created_at) > Date.parse(since);
  const md = [];
  let n = 0;
  for (const r of reels) {
    const card = r.card && after(r.card) ? r.card : null, notes = r.notes.filter(after);
    if (!card && !notes.length) continue;
    n++;
    const roll = r.job && rolls.find(x => x.id === r.job.id.slice(0, 8));
    md.push(`## ${names[r.genre] ?? r.genre} (${r.genre}) on ${r.username} ${r.day}, reel ${r.id}`, '',
      `- Title: ${r.title || '(none)'}`, `- Video: ${video(r) ?? `R2 ${r.video_key}`}`,
      `- Skip log: ${r.job ? r.job.report.line : 'no job found'}`,
      ...(roll ? [`- Kept clips: roll ${roll.id} in the Studio (${roll.folder})`] : r.job?.kept_at ? ['- Kept clips: shared, not made into a roll yet'] : []), '');
    if (card) md.push(`Tester's card: ${card.rating ? `${card.rating}/5` : 'no rating'}${card.chips.length ? `, ${card.chips.join(', ')}` : ''}`, '',
      ...(card.text?.trim() ? card.text.trim().split('\n').map(l => `> ${l}`) : ['> (no text)']), '');
    if (notes.length) md.push('Notes at a moment:', '', ...notes.map(x => `- at ${x.at_s.toFixed(1)} s: ${x.text.replace(/\s*\n\s*/g, ' ')}`), '');
  }
  return { md, n };
}
