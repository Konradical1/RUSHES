// PHONE-SIDE STAND-IN. In the real app the iPhone does this with PhotoKit.
// Scan a camera-roll folder, read metadata, and grab small frames for the AI to look at.
// Nothing here talks to the network. GPS coordinates never leave this file: they are
// turned into vague labels ("place A", "place B, about 12 km from place A") and dropped.
import { readdir, stat, mkdir, open, rm } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import exifr from 'exifr';
import { ffmpeg, still, probe, pool } from './ff.mjs';

const VIDEO = new Set(['.mov', '.mp4', '.m4v']);
const IMAGE = new Set(['.jpg', '.jpeg', '.png', '.webp', '.heic', '.heif', '.gif', '.avif', '.tif', '.tiff', '.bmp']);
const MIN_SIDE = 100; // pixels. Anything smaller is an icon or a thumbnail and would fill the screen as a blur.
const tooSmall = v => { if (Math.min(v.width, v.height) < MIN_SIDE) throw new Error(`too small to show (${v.width}x${v.height})`); };

export const pad = n => String(n).padStart(2, '0');
// Local wall-clock time, the way the person lived it. No time zone on purpose.
const wall = d => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;

// Read the first 512 KB once: enough for a stable fingerprint and for the photo metadata.
// (exifr is given this buffer instead of a path because it leaves file handles open, which newer Node rejects.)
async function readHead(file, size) {
  const fh = await open(file);
  try {
    const buf = Buffer.alloc(Math.min(size, 1 << 19));
    await fh.read(buf, 0, buf.length, 0);
    return buf;
  } finally {
    await fh.close();
  }
}
const fingerprint = (head, size) => createHash('sha1').update(head.subarray(0, 1 << 16)).update(String(size)).digest('hex').slice(0, 16);

async function readVideo(file, item) {
  const p = await probe(file).catch(() => { throw new Error('not a readable video'); });
  const v = p.streams.find(s => s.codec_type === 'video');
  if (!v) throw new Error('no video track');
  tooSmall(v);
  // The picture can stop before the file does (sound that runs on), so trust the shorter of the two.
  item.dur = Math.min(Number(p.format.duration) || 0, Number(v.duration) || Infinity);
  if (!(item.dur > 0.3)) throw new Error('video is too short');
  item.hasAudio = p.streams.some(s => s.codec_type === 'audio');
  item.hdr = ['arib-std-b67', 'smpte2084'].includes(v.color_transfer); // HLG or PQ: the cut converts it to SDR
  const tags = p.format.tags || {};
  const apple = tags['com.apple.quicktime.creationdate']; // e.g. 2026-11-25T19:40:26-0500, already local time
  if (apple) {
    if (!Number.isNaN(Date.parse(apple.slice(0, 16)))) item.taken = apple.slice(0, 16);
    item.epoch = Date.parse(apple.replace(/([+-]\d\d)(\d\d)$/, '$1:$2')) || item.epoch;
  } else if (tags.creation_time) {
    const d = new Date(tags.creation_time);
    if (!Number.isNaN(+d)) { item.taken = wall(d); item.epoch = +d; }
  }
  const loc = /^([+-]\d+(?:\.\d+)?)([+-]\d+(?:\.\d+)?)/.exec(tags['com.apple.quicktime.location.ISO6709'] || '');
  if (loc) item.gps = { lat: Number(loc[1]), lon: Number(loc[2]) };
  item.origin = apple || tags['com.apple.quicktime.make'] ? 'camera' : 'saved';
  // iPhones write which lens was used ("iPhone 15 back camera 6.86mm") in a metadata track ffprobe does not print, so the bytes are searched.
  // ponytail: first and last megabyte only (the metadata sits at one end of the file). PhotoKit gives this directly on the phone.
  const fh = await open(file);
  try {
    const { size } = await fh.stat(), n = Math.min(size, 1 << 20), buf = Buffer.alloc(n * 2);
    await fh.read(buf, 0, n, 0);
    await fh.read(buf, n, n, Math.max(0, size - n));
    item.lens = /(front|back)[ \w]{0,24}camera/i.exec(buf.toString('latin1'))?.[1].toLowerCase() ?? null;
  } finally { await fh.close(); }
}

async function readImage(file, item, ext, head) {
  const p = await probe(file).catch(() => { throw new Error('not a readable image'); });
  const v = p.streams.find(s => s.codec_type === 'video');
  if (!v || !v.width) throw new Error('not a readable image');
  tooSmall(v);
  item.dur = 0;
  item.hasAudio = false;
  let x = null;
  try { x = await exifr.parse(head, { gps: true }); } catch { /* saved images often have no metadata */ }
  const d = x?.DateTimeOriginal || x?.CreateDate;
  if (d instanceof Date && !Number.isNaN(+d)) { item.taken = wall(d); item.epoch = +d; }
  if (Number.isFinite(x?.latitude) && Number.isFinite(x?.longitude)) item.gps = { lat: x.latitude, lon: x.longitude };
  const tall = Math.max(v.width, v.height) / Math.min(v.width, v.height);
  item.origin = x?.Make ? 'camera' : ext === '.png' && tall > 1.9 && tall < 2.4 ? 'screenshot' : 'saved';
  const lens = String(x?.LensModel ?? '');
  item.lens = /front/i.test(lens) ? 'front' : /back|rear/i.test(lens) ? 'back' : x?.Make && !/apple|samsung|google|huawei|xiaomi|oneplus|motorola|oppo|nothing/i.test(x.Make) ? 'dedicated' : null;
}

// Frames for the AI: one per photo, about one a second (at most 24) across each video, 1568 pixels on the long side.
// Measured on a roll with an answer key: at 640 pixels every model invented the words on a menu board it could not read
// (a bagel shop became a donut shop); from 1024 up they read it. Frames two seconds apart also hid a one-second jump.
const LONG = 1568;
const fit = (n, flip) => `scale='min(${n},iw)':'min(${n},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2${flip ? ',hflip' : ''}`;
async function shoot(item, base, flip = false) {
  if (item.kind === 'photo') {
    await still(item.file, fit(LONG, flip), `${base}.jpg`, 2);
    return [{ file: `${base}.jpg`, t: 0 }];
  }
  const n = Math.max(3, Math.min(24, Math.ceil(item.dur) + 1));
  const times = Array.from({ length: n }, (_, i) => +(item.dur * (0.08 + (0.84 * i) / (n - 1))).toFixed(2));
  return pool(times, 8, async (t, i) => {
    const out = `${base}-${i}.jpg`;
    try {
      await ffmpeg(['-ss', String(t), '-i', item.file, '-frames:v', '1', '-vf', fit(LONG, flip), '-q:v', '2', out]);
      await stat(out);
      return { file: out, t };
    } catch { return null; } // no picture at this point in the file
  });
}

// MIRROR CHECK. Front cameras and some apps save footage flipped left to right, so every sign in it reads backwards.
// Text recognition on the device (Apple Vision here, the same call the phone makes) only reads words that face the right way,
// so each frame is read as recorded and flipped: when the flipped copy is the readable one, the AI is shown the flipped frames.
// ponytail: tools/ocr.swift is compiled once into cache/ocr. Not on a Mac, or no Swift compiler: no verdict, and the describer checks letter shapes itself.
const exec = promisify(execFile);
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
let ocr;
const ocrTool = () => (ocr ??= (async () => {
  if (process.platform !== 'darwin') return null;
  const bin = path.join(ROOT, 'cache', 'ocr');
  try { await stat(bin); return bin; } catch { /* not built yet */ }
  try {
    await mkdir(path.dirname(bin), { recursive: true });
    await exec('swiftc', ['-O', path.join(ROOT, 'tools', 'ocr.swift'), '-o', bin], { timeout: 180_000 });
    return bin;
  } catch { return null; }
})());
const readable = async (tool, frames) => (await exec(tool, frames.map(f => f.file), { timeout: 60_000, maxBuffer: 1 << 24 })).stdout.trim().split('\n').reduce((s, l) => s + JSON.parse(l).score, 0);
// true = mirrored, false = reads normally, null = no text to judge by. One side has to read at least twice as well as the other.
export const mirrorVerdict = (recorded, flipped) => (flipped >= 2 * recorded + 8 ? true : recorded >= 2 * flipped + 8 ? false : null);

async function grab(item, dir) {
  const base = path.join(dir, item.id);
  const got = await shoot(item, base);
  item.frames = got.filter(Boolean);
  if (!item.frames.length) throw new Error('no picture in this video');
  // A file that was cut off promises more than it holds: keep only the part that plays.
  if (!got.at(-1)) item.dur = item.frames.at(-1).t;
  // A back camera, a dedicated camera and a screen capture never mirror. Everything else is checked.
  item.mirrored = item.origin === 'screenshot' || item.lens === 'back' || item.lens === 'dedicated' ? false : null;
  const tool = item.mirrored === null && await ocrTool();
  if (tool) {
    try {
      const flipped = (await shoot(item, `${base}-m`, true)).filter(Boolean);
      item.mirrored = mirrorVerdict(await readable(tool, item.frames), await readable(tool, flipped));
      if (item.mirrored) item.frames = flipped; // the AI (and nobody else) sees it the right way round
    } catch { /* no verdict */ }
  }
  // The frame is already upright (rotation applied), so its shape is the true shape.
  const v = (await probe(item.frames[0].file)).streams[0];
  item.aspect = +(v.width / v.height).toFixed(3);
}

const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ponytail: places are just clusters within 200 m, named by how often they appear.
// The phone can swap in real categories ("a gym", "home") from MapKit later.
export function labelPlaces(items) {
  const centers = [];
  for (const it of items) {
    if (!it.gps) continue;
    let c = centers.find(c => km(c, it.gps) < 0.2);
    if (!c) centers.push(c = { ...it.gps, n: 0, items: [] });
    c.n++;
    c.items.push(it);
  }
  centers.sort((a, b) => b.n - a.n);
  centers.forEach((c, i) => {
    const name = i < 26 ? `place ${String.fromCharCode(65 + i)}` : `place ${i + 1}`;
    const far = i === 0 ? '' : `, about ${km(centers[0], c) < 1 ? 'under 1' : Math.round(km(centers[0], c))} km from place A`;
    for (const it of c.items) it.place = name + far;
  });
  for (const it of items) delete it.gps; // coordinates stop here
}

export async function ingest(folder, workDir) {
  const dir = path.join(workDir, 'frames');
  await rm(dir, { recursive: true, force: true }); // never show the AI a frame left over from an earlier run
  await mkdir(dir, { recursive: true });
  const names = (await readdir(folder)).filter(n => !n.startsWith('.')).sort();
  const skipped = [];
  const found = await pool(names, 6, async name => {
    const file = path.join(folder, name);
    const ext = path.extname(name).toLowerCase();
    const kind = VIDEO.has(ext) ? 'video' : IMAGE.has(ext) ? 'photo' : null;
    if (!kind) { skipped.push({ name, why: 'not a photo or video' }); return null; }
    try {
      const st = await stat(file);
      if (!st.isFile()) throw new Error('not a file');
      if (st.size < 64) throw new Error('empty file');
      const head = await readHead(file, st.size);
      const item = { name, file, kind, hash: fingerprint(head, st.size), epoch: st.mtimeMs, taken: null, origin: 'saved', place: null, lens: null };
      await (kind === 'video' ? readVideo(file, item) : readImage(file, item, ext, head));
      return item;
    } catch (e) {
      skipped.push({ name, why: e.code === 'ENOENT' ? 'file is missing' : e.message.split('\n')[0] });
      return null;
    }
  });
  let items = found.filter(Boolean).sort((a, b) => a.epoch - b.epoch);
  items.forEach((it, i) => { it.id = `c${pad(i + 1)}`; });
  await pool(items, 6, async it => {
    try { await grab(it, dir); } catch (e) { it.bad = `could not be decoded (${e.message.split('\n')[0].slice(0, 140)})`; }
  });
  for (const it of items) if (it.bad) skipped.push({ name: it.name, why: it.bad });
  items = items.filter(it => !it.bad);
  labelPlaces(items);
  return { items, skipped };
}
