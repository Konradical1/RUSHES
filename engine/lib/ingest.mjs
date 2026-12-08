// PHONE-SIDE STAND-IN. In the real app the iPhone does this with PhotoKit.
// Scan a camera-roll folder, read metadata, and grab small frames for the AI to look at.
// Nothing here talks to the network. GPS coordinates never leave this file: they are
// turned into vague labels ("place A", "place B, about 12 km from place A") and dropped.
import { readdir, stat, mkdir, open, rm, readFile, writeFile, copyFile, rename, cp } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import exifr from 'exifr';
import { ffmpeg, still, probe, pool, childEnv, FFMPEG } from './ff.mjs';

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
  item.matrix = v.color_space; // how its colours are encoded (bt709, smpte170m...; none when untagged): the render's parts convert one not BT.709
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

// Frames for the AI: one per photo, and at most 10 per clip, picked where something happens (see pickTimes), 1024 pixels on the long side.
// Measured on a roll with an answer key: at 640 pixels every model invented the words on a menu board it could not read
// (a bagel shop became a donut shop); from 1024 up they read it. A photo with text in it is sent at 1568 so small print can be read.
// The old way (one frame a second, up to 24, all at 1568) cost about 5 cents an item and still missed anything shorter than a second.
// Text does not change within a clip, so only BIG of a clip's frames stay at 1024: the rest go at 512, a quarter of the price (thin).
const LONG = 1024, READ = 1568, SMALL = 512, BIG = 3;
const fit = (n, flip) => `scale='min(${n},iw)':'min(${n},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2${flip ? ',hflip' : ''}`;
// ONE PASS (RUSHES_ONEPASS, on unless 0): a clip's frames come out of the senses' own decode (a 1024 px branch of it, see senseClip) instead of
// up to 10 more ffmpeg runs that each seek and decode again. Each wanted second takes the pass's nearest frame, which is never more than SNAP
// away (the pass samples 6 a second, a clip over 67 s less often); a second with none that near is grabbed as before. Measured on a Job-A-like
// roll without the Swift tools: every mark the same, frames 0.03 s from before on average, ingest 12.2 -> 8.4 s.
// ponytail: a clip the mirror check reads keeps its own grabs (its verdicts sit close to their line and move with the frame), so on a Mac a
// clip with no lens in its metadata gains nothing; flip the pass's own frames for it if Mac ingest matters.
const SNAP = 0.11;
export const nearest = (frames, t, within = SNAP) => {
  const f = frames.reduce((a, x) => (!a || Math.abs(x.t - t) < Math.abs(a.t - t) ? x : a), null);
  return f && Math.abs(f.t - t) <= within ? f : null;
};
async function shoot(item, base, times, flip = false, pass = null) {
  if (item.kind === 'photo') {
    await still(item.file, fit(READ, flip), `${base}.jpg`, 2);
    return [{ file: `${base}.jpg`, t: 0 }];
  }
  return pool(times, 8, async (t, i) => {
    const out = `${base}-${i}.jpg`;
    const near = pass && nearest(pass.frames, t);
    if (near) {
      try { await copyFile(near.file, out); return { file: out, t: +near.t.toFixed(2) }; } catch { /* grabbed as before, below */ }
    }
    try {
      await ffmpeg(['-ss', String(t), '-i', item.file, '-frames:v', '1', '-vf', fit(LONG, flip), '-q:v', '2', out]);
      await stat(out);
      return { file: out, t };
    } catch { return null; } // no picture at this point in the file
  });
}

// Which seconds of a clip the describer sees. First the instants where something happens (a face doing something, the start,
// the first word, a loud moment, a cut or a sudden move, and how it ends), each frame at least 0.4 s from the others, then the widest gaps are filled.
export function pickTimes(dur, { faces = [], speech = null, loud = [], cuts = [] } = {}, n = Math.min(10, Math.max(3, Math.ceil(dur) + 1))) {
  const end = Math.max(0, dur - 0.05), t = [];
  for (const x of [...faces, 0, speech, ...loud, ...cuts, dur * 0.95]) {
    const c = Math.min(Math.max(0, x ?? -1), end);
    if (x != null && t.length < n && t.every(u => Math.abs(u - c) >= 0.4)) t.push(c);
  }
  while (t.length < n) {
    const s = [...t].sort((a, b) => a - b);
    const [a, b] = s.reduce((w, u, i) => { const v = s[i + 1] ?? end; return v - u > w[1] - w[0] ? [u, v] : w; }, [0, 0]);
    if (b - a < 0.8) break;
    t.push((a + b) / 2);
  }
  return t.sort((a, b) => a - b).map(x => +x.toFixed(2));
}

// The instants a series ([second, value] pairs) stands out: the highest values at or above `min`, at least `gap` seconds apart, at most n.
export const peaks = (series, min, n = 3, gap = 1.5) => series.filter(([, v]) => v >= min).sort((a, b) => b[1] - a[1])
  .reduce((out, p) => (out.length < n && out.every(q => Math.abs(q[0] - p[0]) >= gap) ? [...out, p] : out), []).map(([t]) => t).sort((a, b) => a - b);

// EXPRESSIONS. Each face sample is [x, y, w, h, mouth, eyes, brows, roll, yaw] (tools/sense.swift). A face is followed from sample to sample
// by where its box is; its own middle value is its resting face, and each number scores by how far it is from that, in units of how much
// that face usually moves (never less than SCALE, so a face that sits still does not score on noise). Each is capped at 4 so one noisy
// number (eyes in profile) cannot outweigh several that move together, and they add up as squares. A score of 3 or more is a peak.
// ponytail: tracks by box position only, so two faces that cross swap tracks. Faces smaller than 6% of the picture are skipped (their landmarks are noise).
const SCALE = [0.08, 0.06, 0.03, 0.3, 0.5];
const median = a => { const s = [...a].sort((x, y) => x - y); return s.length ? (s[(s.length - 1) >> 1] + s[s.length >> 1]) / 2 : 0; };
// The tracks themselves: one list of {t, cx, cy, v (the numbers after the box), i (the sample's index), box} per face (lib/cast.mjs uses them too).
export function faceTracks(samples) {
  const tracks = [];
  samples.forEach(({ t, f }, i) => {
    const taken = new Set();
    for (const face of f.filter(x => x[3] >= 0.06)) {
      const [x, y, w, h] = face, cx = x + w / 2, cy = y + h / 2;
      let tr = tracks.find(k => !taken.has(k) && t - k.at(-1).t <= 1 && Math.hypot(k.at(-1).cx - cx, k.at(-1).cy - cy) < 0.2);
      if (!tr) tracks.push(tr = []);
      taken.add(tr);
      tr.push({ t, cx, cy, v: face.slice(4), i, box: face.slice(0, 4) });
    }
  });
  return tracks;
}
export const expressionPeaks = samples => peaks(expressionScores(samples), 3);
// [second, score] for every sample of every face followed long enough; lib/score.mjs uses the highest as a free funny signal.
export function expressionScores(samples) {
  return faceTracks(samples).filter(k => k.length >= 6).flatMap(k => {
    const mid = SCALE.map((_, j) => median(k.map(s => s.v[j])));
    const spread = SCALE.map((m, j) => Math.max(m, 1.48 * median(k.map(s => Math.abs(s.v[j] - mid[j])))));
    return k.map(s => [s.t, Math.hypot(...s.v.map((v, j) => Math.min(4, Math.abs(v - mid[j]) / spread[j])))]);
  });
}

// Sound labels worth telling the describer about (Apple's built-in sound classifier has about 300; everything else is dropped).
// People are kept as labelled. Every instrument is just "music": the frames show what is played. Any knock, slam or smash is a
// "bang or thud" (a punch on a bag came back as a door slam). Animals and bangs are where the classifier guesses wrong (a duck in a
// drum solo, a cow in a gym), so they need confidence 0.5 over at least two windows in a row.
const PEOPLE = /^(speech|shout|yell|battle_cry|children_shouting|screaming|whispering|laughter|baby_laughter|giggling|snicker|belly_laugh|chuckle_chortle|crying_sobbing|gasp|cheering|applause|booing|clapping|singing|choir_singing|rapping|humming)$/;
const MUSIC = /^music$|guitar|piano|drum|organ|synth|cymbal|percussion|violin|cello|double_bass|trumpet|trombone|french_horn|flute|saxophone|clarinet|harp|ukulele|banjo|keyboard_musical|instrument|orchestra|hi_hat|tambourine|marimba/;
const BANG = /^(thump_thud|glass_breaking|slap_smack|crushing|boom|door_slam)$/;
const THINGS = /^(dog|dog_\w+|cat|cat_\w+|bird|bird_\w+|horse_\w+|cow_moo|pig_oink|sheep_bleat|rooster_crow|duck_quack|goose_honk|bang_or_thud)$/;
const VOICE = /^(speech|shout|yell|battle_cry|children_shouting|screaming|whispering)$/;
const family = l => (PEOPLE.test(l) || THINGS.test(l) ? l : MUSIC.test(l) ? 'music' : BANG.test(l) ? 'bang_or_thud' : null);
// Windows ({t0, t1, l: [[label, confidence]]}) become spans: the two most likely kept labels of a window, joined while a label runs on.
export function soundSpans(windows) {
  const open = new Map(), out = [];
  for (const w of windows) {
    const best = new Map();
    for (const [l, c] of w.l) { const f = family(l); if (f && c >= 0.3 && !(best.get(f) >= c)) best.set(f, c); }
    for (const [label, conf] of [...best].sort((a, b) => b[1] - a[1]).slice(0, 2)) {
      const s = open.get(label);
      if (s && w.t0 <= s.t1 + 0.75) { s.t1 = w.t1; s.conf = Math.max(s.conf, conf); s.n++; } else { const n = { label, t0: w.t0, t1: w.t1, conf, n: 1 }; open.set(label, n); out.push(n); }
    }
  }
  return out.filter(s => !THINGS.test(s.label) || (s.n >= 2 && s.conf >= 0.5)).sort((a, b) => a.t0 - b.t0)
    .map(({ n, ...s }) => ({ ...s, label: s.label.replace(/_/g, ' '), conf: +s.conf.toFixed(2) }));
}

// Speech to text (whisper.cpp) for clips where the sound labels hear a voice. No model: no transcript (null). Whisper failing throws.
// RUSHES_WHISPER_MODEL picks another model, RUSHES_WHISPER_VAD the voice filter's threshold. Measured 2026-12-07 (Metal, 11 talky clips):
// large-v3 (ggml-large-v3.bin, beside small) took 24.9 s against small's 5.8 s, a 13-item roll's ingest 21.0 s against 11.3 s, and
// wrote fuller sentences; neither heard the one word the owner says small got wrong. At its own 0.5 the voice filter kept 0.5 s of a
// clip the sound labels heard talking for 6 s (one word); 0.35 kept all of it. Both stay off by default for now: any change to the words
// heard makes the notes forget the names said in them (lib/ai.mjs describe: heard_names null), and lib/score.mjs then guesses every
// capitalised word a name, so "Operation" and a misheard "Ballad" were bleeped. Switch them on with that fixed, or the notes made again.
const WHISPER = process.env.RUSHES_WHISPER_MODEL || path.join(os.homedir(), 'radiopro-stt-bench', 'models', 'ggml-small.en-q8_0.bin');
const VAD = path.join(path.dirname(WHISPER), 'ggml-silero-v5.1.2.bin'); // skips the stretches without a voice, where whisper invents words
const VAD_AT = process.env.RUSHES_WHISPER_VAD || '0.5';
const has = f => stat(f).then(() => true, () => false);
// One large model is 3 GB in memory (RUSHES_WHISPER_MODEL): two at a time, however many clips ingest decodes at once.
let talking = 0;
const queue = [];
const gate = async f => { while (talking >= 2) await new Promise(r => queue.push(r)); talking++; try { return await f(); } finally { talking--; queue.shift()?.(); } };
// Lines as before, plus each word's seconds (words: [{t0, t1, w, k}], k the line it is in). With the voice filter whisper times words on the
// speech it kept, joined up: its stderr says where each kept stretch came from (vad_segment_info), and that maps them back.
async function transcribe(wav) {
  if (!await has(WHISPER)) return null;
  const vad = await has(VAD);
  const { stderr } = await gate(() => exec('whisper-cli', ['-m', WHISPER, '-f', wav, '-l', 'en', '-oj', '-ojf', '-of', wav.replace(/\.wav$/, ''), '-sns', '-t', '4', ...(vad ? ['--vad', '-vm', VAD, '-vt', VAD_AT] : [])], { timeout: 180_000, env: childEnv(), maxBuffer: 1 << 24 }));
  const kept = [...stderr.matchAll(/orig_start: ([\d.]+), orig_end: ([\d.]+), vad_start: ([\d.]+), vad_end: ([\d.]+)/g)].map(m => m.slice(1).map(Number));
  return wordsOf(JSON.parse(await readFile(wav.replace(/\.wav$/, '.json'), 'utf8')).transcription, kept);
}
// whisper's -ojf segments as lines with words. A token that starts with a space starts a word, the rest (pieces, punctuation) join it.
// kept: [[orig_start, orig_end, vad_start, vad_end]] (none without the voice filter): a word's time on the joined speech is moved back to the clip's.
export function wordsOf(segs, kept = []) {
  const real = t => { const k = kept.findLast(x => x[2] <= t + 1e-6) ?? kept[0]; return k ? Math.min(k[1] + 0.1, k[0] + Math.max(0, t - k[2])) : t; };
  return segs.map(s => {
    const words = [];
    for (const tk of s.tokens ?? []) {
      if (/^\[_/.test(tk.text)) continue;
      const t0 = real(tk.offsets.from / 1000), t1 = Math.max(t0, real(tk.offsets.to / 1000));
      if (/^\s/.test(tk.text) || !words.length) words.push({ t0, t1, w: tk.text.trim() }); else { words.at(-1).w += tk.text; words.at(-1).t1 = Math.max(words.at(-1).t1, t1); }
    }
    return { t0: s.offsets.from / 1000, t1: s.offsets.to / 1000, text: s.text, words: words.filter(w => /[\p{L}\p{N}]/u.test(w.w)) };
  });
}
// Items whose senses fell back this time (a tool or whisper failed): the ingest cache does not keep them, so the next make tries again.
const shaky = new WeakSet();
// What whisper wrote, minus what it makes up: tags like [Music] or (laughs), and any line said where the sound labels hear no voice
// (on music it writes "Thank you." and the like). Without labels only those stock lines are dropped. A line repeated in a loop is kept once.
// A line under music that is surer than the voice is a song's words, not someone talking: dropped (lyrics must never reach a reel).
// ponytail: so is real talk over loud music. Whisper mishears most of that anyway.
const STOCK = /^(thank you|thanks for watching|please subscribe|subscribe|you|bye)[.!]*$/i;
const over = (a, b, pad = 0) => a.t0 <= b.t1 + pad && a.t1 >= b.t0 - pad;
export function cleanHeard(segs, sounds) {
  const voice = sounds?.filter(s => VOICE.test(s.label.replace(/ /g, '_'))), music = sounds?.filter(s => s.label === 'music') ?? [];
  const out = [];
  for (const s of segs) {
    const text = s.text.replace(/\[[^\]]*\]|\([^)]*\)|\*[^*]*\*|[♪♫]/g, '').replace(/\s+/g, ' ').trim();
    const near = voice?.filter(v => over(v, s, 1)) ?? [], sure = Math.max(0, ...near.map(v => v.conf));
    const heard = voice ? near.length > 0 && !music.some(m => over(m, s) && m.conf > sure) : !STOCK.test(text);
    if (/\p{L}/u.test(text) && heard && text !== out.at(-1)?.text) out.push({ t0: +s.t0.toFixed(1), t1: +s.t1.toFixed(1), text, ...(s.words ? { words: s.words } : {}) });
  }
  return out;
}

// SENSES of a clip, measured on the phone before any frame is picked: one ffmpeg pass makes a small copy at 6 frames a second
// (with how much each frame differs from the one before), a 16 kHz mono copy of the sound, and its loudness every 0.1 s.
// On a Mac tools/sense.swift then finds faces and labels the sound, and whisper writes down speech. Elsewhere only the ffmpeg part runs.
// HARDWARE DECODE (RUSHES_HWDEC, on unless 0) of that pass, for a clip over 10 s (on a shorter one starting the decoder costs more than it
// saves): NVDEC (cuda) on Windows, the Dell, whose processor is the slow part of its ingest. Not measured there. Any failure, or a pass that
// saw no frame, runs again in software, and once software then works the hardware is not tried again in this run.
// Not on a Mac by default: VideoToolbox gave the same frames and marks bit for bit on 4 rolls, but one session decodes about 380 frames a
// second (ffmpeg waits for each frame) where software spreads over 10 cores, so a lone 50 s clip took 5 s against 1 s and ingest of the
// camera roll 1.5 -> 3.8 s; only the Job-A-like roll, 6 long clips at once, gained (4.4 -> 3.8 s). RUSHES_HWDEC=videotoolbox (or any
// decoder ffmpeg -hwaccels lists, such as d3d11va on the Dell) uses that one instead.
const HWACCEL = () => { const v = process.env.RUSHES_HWDEC ?? '1'; return v === '0' ? null : v === '1' ? { win32: 'cuda' }[process.platform] : v; };
let hwFailed = false;
export async function decodePass(args, dur, dirs = [], run = ffmpeg) {
  const hw = HWACCEL();
  if (!hw || hwFailed || !(dur > 10)) return run(args);
  let why = 'no frames';
  try {
    const r = await run(['-hwaccel', hw, ...args]);
    if (/pts_time:/.test(r.stderr)) return r;
  } catch (e) { why = String(e.message).trim().split('\n').pop(); }
  for (const d of dirs) { await rm(d, { recursive: true, force: true, maxRetries: 3 }); await mkdir(d, { recursive: true }); } // nothing of that pass is read (a folder Windows will not let go of fails the senses, not the clip)
  const r = await run(args); // the clip itself may be what fails: then it fails as before
  if (/pts_time:/.test(r.stderr) && !hwFailed) { hwFailed = true; console.log(`ingest: hardware decoding (${hw}) failed (${why}), so clips are decoded in software from here on`); }
  return r;
}

// pass ({ dir, frames }, RUSHES_ONEPASS): the same samples also go to pass.dir at 1024 px, and pass.frames lists them with their seconds.
async function senseClip(item, base, pass = null) {
  const dir = `${base}-6fps`, wav = `${base}.wav`, fps = Math.min(6, 400 / item.dur); // a long clip is sampled less often
  await mkdir(dir, { recursive: true });
  const args = !pass ? ['-loglevel', 'info', '-i', item.file, '-map', '0:v:0', '-vf', `fps=${fps.toFixed(3)},${fit(640)},select='gte(scene,0)',metadata=print:key=lavfi.scene_score`, '-q:v', '5', path.join(dir, '%04d.jpg')]
    : ['-loglevel', 'info', '-i', item.file, '-filter_complex', `[0:v:0]fps=${fps.toFixed(3)},split[a][b];[a]${fit(640)},select='gte(scene,0)',metadata=print:key=lavfi.scene_score[s];[b]${fit(LONG)}[l]`,
      '-map', '[s]', '-q:v', '5', path.join(dir, '%04d.jpg'), '-map', '[l]', '-q:v', '2', path.join(pass.dir, '%04d.jpg')];
  if (pass) await mkdir(pass.dir, { recursive: true });
  if (item.hasAudio) args.push('-map', '0:a:0', '-ac', '1', '-ar', '16000', wav, '-map', '0:a:0', '-af', 'ebur128', '-f', 'null', '-');
  const { stderr } = await decodePass(args, item.dur, [dir, pass?.dir].filter(Boolean));
  const at = [...stderr.matchAll(/pts_time:([\d.]+)/g)].map(m => Number(m[1]));
  if (pass) {
    const big = (await readdir(pass.dir)).sort();
    if (big.length === at.length) pass.frames = big.map((f, i) => ({ file: path.join(pass.dir, f), t: at[i] }));
    else console.log(`ingest: ${item.id} came out of its pass with ${big.length} frames for ${at.length} instants, so its frames are grabbed one by one`);
  }
  const motion = [...stderr.matchAll(/scene_score=([\d.]+)/g)].map((m, i) => [at[i] ?? i / fps, Number(m[1])]);
  const level = [...stderr.matchAll(/t: *([\d.]+) +TARGET.*?M: *(-?[\d.]+)/g)].map(m => [Math.max(0, m[1] - 0.2), Number(m[2])]).filter(([, v]) => v > -70);
  item.marks = {
    cuts: peaks(motion.filter(([t]) => t >= 0.5), Math.max(0.15, 4 * median(motion.map(m => m[1])))), // a cut or a sudden move (the start is always shown)
    loud: peaks(level, median(level.map(l => l[1])) + 8), // 8 LU over the clip's own middle level
    faces: [], speech: null,
  };
  item.curve = curveOf(motion, level, item.dur);
  item.faces = item.sounds = item.heard = item.words = null;
  if (!item.hasAudio) item.sounds = item.heard = item.words = []; // no sound track: nothing to hear, for certain
  const tool = await swiftTool('sense');
  if (!tool) return;
  try {
    const files = (await readdir(dir)).sort().map(f => path.join(dir, f));
    const samples = lines(await exec(tool, ['faces', ...files], { timeout: 180_000, maxBuffer: 1 << 26 })).map((o, i) => ({ t: +(at[i] ?? i / fps).toFixed(2), f: o.faces }));
    item.faces = samples.map(s => ({ t: s.t, boxes: s.f.map(x => x.slice(0, 4)) }));
    const scored = expressionScores(samples);
    item.marks.faces = peaks(scored, 3);
    item.marks.peak = +scored.reduce((m, s) => Math.max(m, s[1]), 0).toFixed(2); // how strongly the most changing face changed
    if (item.hasAudio) item.sounds = soundSpans(lines(await exec(tool, ['sound', wav], { timeout: 120_000, maxBuffer: 1 << 24 })));
  } catch { shaky.add(item); } // no faces or labels this time
  if (item.sounds?.some(s => VOICE.test(s.label.replace(/ /g, '_')))) {
    const said = await transcribe(wav).catch(() => { shaky.add(item); return null; });
    if (said) {
      // The words go beside the lines, not in them: the notes compare heard with what they were made from (lib/ai.mjs describe).
      const lines = cleanHeard(said, item.sounds);
      item.words = lines.flatMap((h, k) => (h.words ?? []).map(w => [+w.t0.toFixed(2), +w.t1.toFixed(2), w.w, k]));
      item.heard = lines.map(({ words, ...h }) => h);
    }
    item.marks.speech = item.heard?.[0]?.t0 ?? null;
  } else if (item.sounds) item.heard = [];
}
// How much happens in a clip over time, kept for the cut (lib/render.mjs interestOf): every CURVE seconds, the most the picture changed
// (scene score of the 6 fps pass: someone running scores, a held phone at a wall does not) and the sound's loudness (momentary LUFS, -70
// for none). A motion bin no sample fell in (a long clip is sampled less often) takes the sample nearest it.
export const CURVE = 0.25;
export function curveOf(motion, level, dur) {
  const n = Math.max(1, Math.ceil(dur / CURVE)), bin = (pairs, fill) => {
    const out = Array(n).fill(null);
    for (const [t, v] of pairs) { const i = Math.min(n - 1, Math.floor(t / CURVE)); out[i] = Math.max(out[i] ?? v, v); }
    return out.map((v, i) => v ?? fill(i));
  };
  const near = i => (motion.length ? motion.reduce((a, p) => (Math.abs(p[0] - (i + 0.5) * CURVE) < Math.abs(a[0] - (i + 0.5) * CURVE) ? p : a))[1] : 0);
  return { step: CURVE, motion: bin(motion, near).map(v => +v.toFixed(3)), loud: bin(level, () => -70).map(v => Math.round(v)) };
}
export const lines = r => r.stdout.trim().split('\n').filter(Boolean).map(l => JSON.parse(l));

// MIRROR CHECK. Front cameras and some apps save footage flipped left to right, so every sign in it reads backwards.
// Text recognition on the device (Apple Vision here, the same call the phone makes) only reads words that face the right way,
// so each frame is read as recorded and flipped: when the flipped copy is the readable one, the AI is shown the flipped frames.
// ponytail: tools/*.swift are compiled into cache/ the first time (and again when the source is newer). Not on a Mac, or no Swift compiler:
// no verdict (the describer checks letter shapes itself), and no faces, sound labels, speech or text boxes.
const run = promisify(execFile), exec = (cmd, args, o) => run(cmd, args, { env: childEnv(), ...o }); // these read files from other people's phones too: no keys
const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const built = {};
export const swiftTool = name => (built[name] ??= (async () => {
  if (process.platform !== 'darwin') return null;
  const bin = path.join(ROOT, 'cache', name), src = path.join(ROOT, 'tools', `${name}.swift`);
  try { if ((await stat(bin)).mtimeMs >= (await stat(src)).mtimeMs) return bin; } catch { /* not built yet */ }
  try {
    await mkdir(path.dirname(bin), { recursive: true });
    await exec('swiftc', ['-O', src, '-o', bin], { timeout: 180_000 });
    return bin;
  } catch { return null; }
})());
const readable = async (tool, frames) => (await exec(tool, frames.map(f => f.file), { timeout: 60_000, maxBuffer: 1 << 24 })).stdout.trim().split('\n').reduce((s, l) => s + JSON.parse(l).score, 0);
// true = mirrored, false = reads normally, null = no text to judge by. One side has to read at least twice as well as the other.
export const mirrorVerdict = (recorded, flipped) => (flipped >= 2 * recorded + 8 ? true : recorded >= 2 * flipped + 8 ? false : null);

// A photo's faces and text boxes, read from the upright frame (the same picture the cut shows). No text in it: the AI gets 1024 pixels.
async function sensePhoto(item, base) {
  item.faces = item.text = null;
  const tool = await swiftTool('sense');
  if (!tool) return;
  try {
    const [o] = lines(await exec(tool, ['photo', item.frames[0].file], { timeout: 60_000, maxBuffer: 1 << 24 }));
    item.faces = [{ t: 0, boxes: o.faces.map(x => x.slice(0, 4)) }];
    item.text = o.text;
  } catch { shaky.add(item); return; }
  if (!item.text.some(l => /\p{L}{3}/u.test(l.s))) {
    await still(item.frames[0].file, fit(LONG), `${base}-s.jpg`, 2);
    item.frames = [{ file: `${base}-s.jpg`, t: 0 }];
  }
}

// Where the names in a picture are, so the cut can blur them: [{x, y, w, h}], 0..1 of the photo as still() reads it (upright, before
// any crop or scale), top-left origin, padded a little. [] when there is nothing to hide; null when a name cannot be found in the text
// boxes (no text recognition here, or it read the name differently): the item must then be left out, never shown unblurred.
const words = s => s.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
// The words of a name of several (three letters or more, not an everyday word) are names on their own: a card signed "Sam Quinn"
// under a banner that says "HAPPY BIRTHDAY SAM". A group's "The Boys" or "Gym Bros" has none, so "the gym" stays in the notes.
const COMMON = new Set(['the', 'and', 'for', 'our', 'big', 'lil', 'little', 'team', 'group', 'chat', 'gym', 'bros', 'boys', 'girls', 'squad', 'fam', 'family', 'crew', 'club', 'class', 'gang', 'house', 'home', 'mum', 'mom', 'dad']);
export const nameParts = n => { const w = n.trim().split(/\s+/); return w.length > 1 ? w.filter(x => x.replace(/[^\p{L}]/gu, '').length >= 3 && !COMMON.has(x.toLowerCase())) : []; };
// Text recognition misreads: l, I and 1 swap, O and 0 swap, two words come out as one ("bysamquinn") and one handle as two. So a name is
// looked for in the line's letters run together, folded (I, l, 1 and | read alike, so do O and 0), with a letter or two wrong allowed in
// a longer name (one from 5 letters, two from 8). A miss leaves the picture out; a wrong hit only blurs a little more.
const fold = s => s.replace(/[i1|]/g, 'l').replace(/0/g, 'o');
// Where `want` occurs in `hay` with at most k letters wrong, missing or extra (Sellers): [first, last] letter of each end found.
export function fuzzyFind(hay, want, k) {
  const m = want.length, out = [];
  let prev = Array.from({ length: m + 1 }, (_, i) => i);
  for (let j = 1; j <= hay.length; j++) {
    const cur = [0];
    for (let i = 1; i <= m; i++) cur[i] = Math.min(prev[i] + 1, cur[i - 1] + 1, prev[i - 1] + (want[i - 1] === hay[j - 1] ? 0 : 1));
    if (cur[m] <= k) out.push([Math.max(0, j - m), j - 1]);
    prev = cur;
  }
  return out;
}
export function blurRects(item) {
  const names = (item.desc?.redact ?? []).filter(n => words(n).length);
  if (!names.length) return [];
  if (!item.text) return null;
  const out = [];
  for (const line of item.text) {
    const toks = line.w.flatMap(([s, ...b]) => words(s).map(t => ({ t: fold(t), b }))); // "@sam_q" is two tokens in one box
    const hay = toks.map(x => x.t).join(''), at = toks.flatMap((x, i) => [...x.t].map(() => i));
    for (const name of names) for (const [j, want] of [words(name), ...nameParts(name).map(words)].entries()) {
      const w = fold(want.join('')), k = w.length >= 8 ? 2 : w.length >= 5 ? 1 : 0;
      // a name of one or two letters only as a word of its own: inside other words it is everywhere
      const spans = w.length < 3 ? toks.flatMap((x, i) => (x.t === w ? [[i, i]] : [])) : fuzzyFind(hay, w, k).map(([a, b]) => [at[a], at[b]]);
      // the ends found next to each other are one hit: their tokens together
      const hits = spans.sort((p, q) => p[0] - q[0]).reduce((o, sp) => (o.length && sp[0] <= o.at(-1)[1] ? (o.at(-1)[1] = Math.max(o.at(-1)[1], sp[1]), o) : [...o, [...sp]]), []);
      for (const [a, b] of hits) {
        const bs = toks.slice(a, b + 1).map(x => x.b);
        const x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1])), x1 = Math.max(...bs.map(b => b[0] + b[2])), y1 = Math.max(...bs.map(b => b[1] + b[3]));
        const p = (y1 - y0) * 0.3, r = { x: Math.max(0, x0 - p), y: Math.max(0, y0 - p) };
        out.push({ ...r, w: Math.min(1, x1 + p) - r.x, h: Math.min(1, y1 + p) - r.y, name: j ? '' : name }); // a part alone is blurred too, but finding it is not finding the name
      }
    }
  }
  return names.every(n => out.some(r => r.name === n)) ? out.map(({ name, ...r }) => r) : null;
}

// Which of a clip's frames stay large: the BIG most detailed ones (the largest files: a sharp frame full of things compresses worst, a
// blurred swing of the camera best), at least a second apart so they are not three views of one instant. The others become 512 px copies.
// Measured 2026-12-04 on nine clips against the footage: with two large frames the notes held (no new wrong claim) at 2.0 cents a clip
// against 2.9, and lost one sign that was in neither large frame, which is why there are three.
export const bigFrames = (frames, sizes, n = BIG) => sizes.map((s, i) => [s, i]).sort((a, b) => b[0] - a[0])
  .reduce((big, [, i]) => (big.length < n && big.every(j => Math.abs(frames[j].t - frames[i].t) >= 1) ? [...big, i] : big), []);
async function thin(item) {
  if (item.frames.length <= BIG) return void (item.frames = item.frames.map(f => ({ ...f, big: true })));
  const big = bigFrames(item.frames, await Promise.all(item.frames.map(async f => (await stat(f.file)).size)));
  item.frames = await Promise.all(item.frames.map(async (f, i) => {
    if (big.includes(i)) return { ...f, big: true };
    const small = f.file.replace(/\.jpg$/, '-s.jpg');
    await still(f.file, fit(SMALL), small, 2);
    return { ...f, small }; // file stays the full-size frame: the censor, the cast list and the genres draw from it
  }));
}

// A pass's folder once its frames are copied out. Windows can refuse to delete a file antivirus still holds, so it is tried 3 more times
// and then left for --clean: a leftover folder must never drop a clip whose frames are made.
export const dropPass = dir => rm(dir, { recursive: true, force: true, maxRetries: 3 }).catch(e => console.log(`ingest: ${path.basename(dir)} could not be deleted (${e.code}), so it is left for --clean`));

async function grab(item, dir) {
  const base = path.join(dir, item.id);
  // RUSHES_ONEPASS (see SNAP), for a clip the mirror check below does not read
  const pass = item.kind === 'video' && process.env.RUSHES_ONEPASS !== '0' && (item.origin === 'screenshot' || item.lens === 'back' || item.lens === 'dedicated' || !await swiftTool('ocr')) ? { dir: `${base}-big`, frames: [] } : null;
  if (item.kind === 'video') {
    try { await senseClip(item, base, pass); } catch { item.marks = null; shaky.add(item); } // no senses: frames are spread evenly, as before
  }
  const times = item.kind === 'video' ? pickTimes(item.dur, item.marks ?? {}) : [0];
  const got = await shoot(item, base, times, false, pass);
  if (pass) await dropPass(pass.dir); // the frames it gave are copied out
  item.frames = got.filter(Boolean);
  if (!item.frames.length) throw new Error('no picture in this video');
  // A file that was cut off promises more than it holds: keep only the part that plays.
  if (!got.at(-1)) item.dur = item.frames.at(-1).t;
  if (item.kind === 'photo') await sensePhoto(item, base);
  if (item.kind === 'photo') item.look = await lookOf(item.frames[0].file).catch(() => { shaky.add(item); return null; }); // no look: never called a duplicate
  // A back camera, a dedicated camera and a screen capture never mirror. Everything else is checked.
  item.mirrored = item.origin === 'screenshot' || item.lens === 'back' || item.lens === 'dedicated' ? false : null;
  const tool = item.mirrored === null && await swiftTool('ocr');
  if (tool) {
    try {
      const flipped = (await shoot(item, `${base}-m`, item.frames.map(f => f.t), true)).filter(Boolean);
      item.mirrored = mirrorVerdict(await readable(tool, item.frames), await readable(tool, flipped));
      if (item.mirrored) item.frames = flipped; // the AI (and nobody else) sees it the right way round
    } catch { shaky.add(item); } // no verdict
  }
  if (item.kind === 'video') await thin(item); // after the mirror check, which reads the frames at full size
  // The frame is already upright (rotation applied), so its shape is the true shape.
  const v = (await probe(item.frames[0].file)).streams[0];
  item.aspect = +(v.width / v.height).toFixed(3);
}

// DUPLICATES. Two kinds are left out, and the first of each is kept:
//   the same file twice (the same fingerprint), photo or clip;
//   a burst: camera photos taken within BURST_MS of the one before that look the same as the first of the burst.
// A photo's look is a difference hash: the picture shrunk to 9x8 grey pixels, one bit for each pixel brighter than its right-hand neighbour,
// 64 bits as hex. Looks that differ in at most LOOK_NEAR bits are the same picture (measured 2026-12-04 on the two test rolls: 21 different
// photos were never closer than 21 bits; the same photo saved again at 60% of its size and a low quality was 0 to 3 bits away).
// ponytail: only camera photos with a capture time, since a flat picture (two chats, two dark shots) hashes alike; a saved copy with new
// bytes, a cropped copy and a second take of a clip are all kept. Compare the pictures themselves if those turn out to be common.
const LOOK_NEAR = 4, BURST_MS = 10_000;
async function lookOf(file) {
  const { stdout: px } = await ffmpeg(['-i', file, '-frames:v', '1', '-vf', 'scale=9:8:flags=area,format=gray', '-f', 'rawvideo', '-'], { encoding: 'buffer' });
  let bits = 0n;
  for (let y = 0; y < 8; y++) for (let x = 0; x < 8; x++) bits = (bits << 1n) | BigInt(px[y * 9 + x] > px[y * 9 + x + 1]);
  return bits.toString(16).padStart(16, '0');
}
export const looksApart = (a, b) => [...(BigInt(`0x${a}`) ^ BigInt(`0x${b}`)).toString(2)].filter(c => c === '1').length;
// [{ item, of }]: each item that repeats an earlier one, and the one it repeats.
export function duplicates(items) {
  const first = new Map(), out = [];
  let prev = null, lead = null; // the camera photo before this one, and the first photo of its burst
  for (const it of [...items].sort((a, b) => a.epoch - b.epoch)) {
    const shot = it.kind === 'photo' && it.origin === 'camera' && it.taken && it.look;
    const of = first.get(it.hash) ?? (shot && prev && it.epoch - prev.epoch <= BURST_MS && looksApart(lead.look, it.look) <= LOOK_NEAR ? lead : null);
    if (of) out.push({ item: it, of }); else first.set(it.hash, it);
    if (shot) { prev = it; if (!of) lead = it; }
  }
  return out;
}
// The clips that can never turn out duplicates, once the files are read: a clip is only ever left out as the second copy of a file (a burst
// is photos, and needs its neighbours' looks). So ingest can hand these on as soon as they are done (RUSHES_PIPELINE).
export function settled(items) {
  const first = new Map();
  for (const it of [...items].sort((a, b) => a.epoch - b.epoch)) if (!first.has(it.hash)) first.set(it.hash, it);
  return new Set(items.filter(it => it.kind === 'video' && first.get(it.hash) === it));
}

const km = (a, b) => {
  const r = Math.PI / 180, dLat = (b.lat - a.lat) * r, dLon = (b.lon - a.lon) * r;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLon / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
};

// ponytail: places are just clusters within 200 m, lettered in the order the roll reaches them (items come in time order), so place A
// is where the roll starts and every other place says how far it is from there, in miles ("318 km from place A" became "318 km from
// the filter" in a line: the busiest place was place A, and the writer took the letter for a thing). The phone can swap in real
// categories ("a gym", "home") from MapKit later.
const MILE = 1.609344;
export function labelPlaces(items) {
  const centers = [];
  for (const it of items) {
    if (!it.gps) continue;
    let c = centers.find(c => km(c, it.gps) < 0.2);
    if (!c) centers.push(c = { ...it.gps, items: [] });
    c.items.push(it);
  }
  centers.forEach((c, i) => {
    const name = i < 26 ? `place ${String.fromCharCode(65 + i)}` : `place ${i + 1}`, mi = km(centers[0], c) / MILE;
    const far = i === 0 ? '' : `, about ${mi < 1 ? 'under a mile' : `${Math.round(mi)} mile${Math.round(mi) === 1 ? '' : 's'}`} from where the roll starts`;
    for (const it of c.items) it.place = name + far;
  });
  for (const it of items) delete it.gps; // coordinates stop here
}

// THE INGEST CACHE (RUSHES_INGEST_CACHE, on unless 0). What grab() finds out about an item (marks, faces, sounds, what was said, frames,
// mirror verdict, look, shape) is kept beside its notes, in a folder named like its note (the same key) plus the file's size and a hash of
// this file and the switches that change frames, so a remake reads it instead of decoding again. The probe still runs (the key needs a
// clip's length) and nothing it found (GPS) is kept. In the worker's per-person notes folder (RUSHES_NOTES) dropNotes deletes it with the
// notes, after a day; on a Mac it goes in cache/ingest and stays until deleted. An entry is written in a folder of its own and renamed, so it
// is there whole or not at all; one that cannot be read whole (a frame gone) is a miss and the item is decoded as before.
// The 6 fps samples of a clip are kept only where Apple Vision runs: findHands and castRoll read them there, and nothing reads them elsewhere.
// The tag also covers what else changes grab()'s answer: lib/ff.mjs, the Swift tools' source and whether they run here, the ffmpeg used, and
// which whisper model (and voice filter) is there. An item whose senses fell back this time (shaky) is not kept at all; --fresh replaces it.
const SOURCE = createHash('sha1').update((await Promise.all(['ingest.mjs', 'ff.mjs', '../tools/sense.swift', '../tools/ocr.swift'].map(f => readFile(new URL(f, import.meta.url), 'utf8').catch(() => '')))).join('\0')).digest('hex');
const cacheTag = async () => createHash('sha1').update(`${SOURCE}|${process.env.RUSHES_ONEPASS !== '0'}|${HWACCEL()}|${FFMPEG}|${!!await swiftTool('sense')}|${!!await swiftTool('ocr')}|${WHISPER}|${VAD_AT}|${await has(WHISPER)}|${await has(VAD)}`).digest('hex').slice(0, 10);
const samples = async it => it.kind === 'video' && !!await swiftTool('sense');
async function reuse(it, dir, entry) {
  const got = JSON.parse(await readFile(path.join(entry, 'item.json'), 'utf8')), base = path.join(dir, it.id);
  for (const f of got.frames) for (const k of ['file', 'small']) if (f[k]) { await copyFile(path.join(entry, `x${f[k]}`), base + f[k]); f[k] = base + f[k]; }
  if (await samples(it)) await cp(path.join(entry, '6fps'), `${base}-6fps`, { recursive: true });
  Object.assign(it, got);
}
async function keep(it, before, dir, entry) {
  const base = path.join(dir, it.id), tmp = `${entry}.${process.pid}.${it.id}`;
  const rel = f => { if (!f.startsWith(base)) throw new Error(`${f} is not named after ${it.id}`); return f.slice(base.length); };
  try {
    const got = Object.fromEntries(Object.entries(it).filter(([k, v]) => before[k] !== v)); // what grab() set or changed, in its order
    got.frames = it.frames.map(f => ({ ...f, file: rel(f.file), ...(f.small && { small: rel(f.small) }) }));
    await mkdir(tmp, { recursive: true });
    for (const f of got.frames) for (const x of [f.file, f.small].filter(Boolean)) await copyFile(base + x, path.join(tmp, `x${x}`));
    if (await samples(it)) await cp(`${base}-6fps`, path.join(tmp, '6fps'), { recursive: true });
    await writeFile(path.join(tmp, 'item.json'), JSON.stringify(got));
    // Fails when another run kept it first: that one stays. Refused while nothing is there yet (Windows: antivirus still holds a file just
    // copied in, as in dropPass): tried 3 more times.
    for (let k = 1; ; k++) {
      try { await rename(tmp, entry); break; } catch (e) {
        if (k > 3 || !['EPERM', 'EACCES', 'EBUSY'].includes(e.code) || await has(entry)) throw e;
        await new Promise(r => setTimeout(r, 100 * k));
      }
    }
  } finally { await rm(tmp, { recursive: true, force: true, maxRetries: 3 }); }
}
// true when the item came from the cache
async function grabOrReuse(it, dir, entry, fresh) {
  if (entry && !fresh) {
    try { await reuse(it, dir, entry); return true; } catch (e) {
      if (e.path !== path.join(entry, 'item.json')) console.log(`ingest: ${it.id}'s kept ingest could not be read (${e.code ?? e.message}), so it is decoded again`);
      await rm(path.join(dir, `${it.id}-6fps`), { recursive: true, force: true });
    }
  }
  if (entry) await rm(entry, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); // --fresh, or one that could not be read: keep() writes it anew (a rename never replaces a folder)
  const before = { ...it };
  await grab(it, dir);
  if (entry && !shaky.has(it)) await keep(it, before, dir, entry).catch(() => {}); // not kept: the next make decodes it again
  return false;
}

// probed(items): every file read, ids given, nothing decoded yet. clip(item): a clip that is done and will stay in the roll (see settled).
// cache: the ingest cache's folder (above); none, or RUSHES_INGEST_CACHE=0: every item is decoded. fresh (--fresh): every item is decoded and
// its entry written anew. Returns how many came from it (cached).
export async function ingest(folder, workDir, { probed, clip, cache, fresh = false } = {}) {
  const dir = path.join(workDir, 'frames');
  await rm(dir, { recursive: true, force: true }); // never show the AI a frame left over from an earlier run
  await mkdir(dir, { recursive: true });
  const names = (await readdir(folder)).filter(n => !n.startsWith('.')).sort();
  const skipped = [], tag = cache && process.env.RUSHES_INGEST_CACHE !== '0' && await cacheTag(), entries = new Map(); // item -> its entry in the cache
  // What no make reads again goes, beside the decoding: an entry of another tag (this code, a tool or a switch changed) or a folder a crash
  // left, once it is a day old (a run with another switch the same day keeps its own).
  const sweep = tag && readdir(cache).then(es => Promise.all(es.filter(e => e.includes('-ingest-') && !e.endsWith(`-ingest-${tag}`)).map(e => stat(path.join(cache, e))
    .then(s => Date.now() - s.mtimeMs > 864e5 && rm(path.join(cache, e), { recursive: true, force: true, maxRetries: 3 })).catch(() => {}))), () => {});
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
      // In a notes folder that belongs to one person (RUSHES_NOTES, set by the worker) a clip's notes are filed by when it was taken (the
      // worker dates each file so) and how long it is: the phone exports a clip anew for every reel, so a remake's bytes are not the same.
      if (kind === 'video' && process.env.RUSHES_NOTES) item.key = createHash('sha1').update(`${Math.round(st.mtimeMs / 1000)}|${item.dur.toFixed(1)}`).digest('hex').slice(0, 16);
      if (tag) entries.set(item, path.join(cache, `${item.key ?? item.hash}-${st.size}-ingest-${tag}`));
      return item;
    } catch (e) {
      skipped.push({ name, why: e.code === 'ENOENT' ? 'file is missing' : e.message.split('\n')[0] });
      return null;
    }
  });
  let items = found.filter(Boolean).sort((a, b) => a.epoch - b.epoch);
  items.forEach((it, i) => { it.id = `c${pad(i + 1)}`; });
  probed?.(items);
  // RUSHES_PIPELINE (on unless 0): the longest clips go in first, so the one that takes longest does not start last, and each clip is handed
  // on the moment it is done. The items keep their time order (and their ids). Off: in time order, and nothing is handed on.
  const pipe = process.env.RUSHES_PIPELINE !== '0', early = pipe && clip ? settled(items) : new Set();
  let cached = 0;
  await pool(pipe ? [...items].sort((a, b) => b.dur - a.dur) : items, 6, async it => {
    try { if (await grabOrReuse(it, dir, entries.get(it), fresh)) cached++; } catch (e) { it.bad = `could not be decoded (${e.message.split('\n')[0].slice(0, 140)})`; }
    if (early.has(it) && !it.bad) clip(it);
  });
  for (const it of items) if (it.bad) skipped.push({ name: it.name, why: it.bad });
  items = items.filter(it => !it.bad);
  // A repeat is never described (the describer is paid per item) and never reaches the writer.
  const twins = duplicates(items);
  for (const { item, of } of twins) skipped.push({ name: item.name, why: `duplicate of ${of.name}` });
  items = items.filter(it => !twins.some(t => t.item === it));
  labelPlaces(items);
  await sweep;
  return { items, skipped, cached };
}
