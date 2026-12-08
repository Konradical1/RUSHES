// Where a reel's music and a genre's own sounds come from (rushes.mjs uses both).
import path from 'node:path';
import { readFileSync, existsSync } from 'node:fs';
import { readdir, readFile, writeFile, rename } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { ffmpeg } from './ff.mjs';
import { createHash } from 'node:crypto';

// A sequence of numbers in [0, 1) from a seed: the same seed gives the same sequence (mulberry32 on the seed's hash).
export function seeded(seed) {
  let a = createHash('sha1').update(String(seed)).digest().readUInt32BE(0);
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// How loud each effect file is: { lufs: its loudest 400 ms (max momentary, a file under 0.5 s padded with silence), peak: its true peak in
// dBTP }, measured once by ffmpeg and kept in cache/sfx-levels.json under a hash of the file's bytes. A file that cannot be read gets null.
const LEVELS = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'sfx-levels.json');
export async function fxLevels(files, cache = LEVELS) {
  const have = await readFile(cache, 'utf8').then(JSON.parse, () => ({})), keys = new Map();
  let fresh = false;
  await Promise.all([...new Set(files)].map(async f => {
    try {
      const key = createHash('sha1').update(await readFile(f)).digest('hex');
      if (!have[key]) {
        const { stderr } = await ffmpeg(['-loglevel', 'info', '-i', f, '-vn', '-af', 'apad=whole_dur=0.5,ebur128=peak=true', '-f', 'null', '-']);
        have[key] = { lufs: Math.max(...[...stderr.matchAll(/\sM:\s*(-?[\d.]+)/g)].map(m => Number(m[1]))), peak: Number(stderr.match(/Peak:\s+(-?[\d.]+)/)?.[1] ?? NaN) };
        fresh = true;
      }
      keys.set(f, key);
    } catch { /* an unreadable file plays at its own level */ }
  }));
  if (fresh) { const tmp = `${cache}.${process.pid}.tmp`; await writeFile(tmp, JSON.stringify(have)); await rename(tmp, cache); } // whole or not at all
  return new Map(files.map(f => [f, keys.has(f) ? have[keys.get(f)] : null]));
}

// A style's bed in assets/music/beds.json is one track or a list. From a list each roll gets one track (the same roll keeps it),
// and a track marked rare comes up for about one roll in ten. A track whose file is missing is skipped: assets/music/local/
// is not in git (tools/get-music.sh fetches it), nor are the stem stacks (assets/music-local/). has(entry) says whether its file or
// folder is there. A track marked fallback plays only when no other is there (the old tracks of a genre the stems took over).
export function pickBed(beds, roll, has = () => true) {
  const there = [beds ?? []].flat().filter(b => has(b)), all = there.some(b => !b.fallback) ? there.filter(b => !b.fallback) : there;
  const h = createHash('sha1').update(roll).digest().readUInt32BE(0), usual = all.filter(x => !x.rare), rare = all.filter(x => x.rare);
  const k = Math.floor(h / 10); // the last digit says rare or not, the rest which track: from the same digits, rare rolls left some tracks short
  return rare.length && (h % 10 === 0 || !usual.length) ? rare[k % rare.length] : usual[k % usual.length];
}

// A stem bed (README, "Stem beds"): {"stems": "<Stack>", "bpm"} names assets/music-local/<Stack>/, loops <role>.wav of 8 bars each,
// aligned from beat 1. Read here into { stack, stems: [{ role, file }], gain }: gain brings the whole stack, every stem in at its own
// level, to -16 LUFS (as loudnorm brings a track), once and for all, so a stem left out early really is quieter. dir: the folder.
export async function stemBed(b, dir) {
  const stems = (await readdir(dir)).filter(f => /\.wav$/i.test(f)).sort().map(f => ({ role: f.slice(0, -4).toLowerCase(), file: path.join(dir, f) }));
  if (!stems.length) throw new Error(`no stems (.wav) in ${dir}`);
  const { stderr } = await ffmpeg(['-loglevel', 'info', ...stems.flatMap(s => ['-i', s.file]), '-filter_complex', `${stems.map((_, i) => `[${i}:a]`).join('')}amix=inputs=${stems.length}:normalize=0,ebur128`, '-f', 'null', '-']);
  const lufs = Number([...stderr.matchAll(/I:\s+(-?[\d.]+) LUFS/g)].pop()?.[1]);
  return { ...b, file: dir, stack: b.stems, stems, gain: Number.isFinite(lufs) ? +(10 ** ((-16 - lufs) / 20)).toFixed(4) : 1 };
}

// How a stem bed comes in: an arrangement per roll, from its seed (the same roll keeps it), each the share of rolls in percent.
// plain: everything from the first frame. drums-late: everything but the drums under the hook, the drums on the first cut after it.
// build: the melodic stems alone, the bass from bar 2, the drums on that cut. drop-in: drums and bass, the melodic stems on that cut.
// The cut is put on the music's nearest beat (the cut of a music-led reel is on one already); with no hook (one beat), bar 2.
// Returns { stack, arrangement, entries: { role: seconds } } for the render (each stem fades in over 20 ms up to its entry).
export const ARRANGEMENTS = { plain: 60, 'drums-late': 15, build: 15, 'drop-in': 10 };
const groupOf = role => (/drum|perc/.test(role) ? 'drums' : /bass/.test(role) ? 'bass' : 'melody');
export function arrange(bed, tl, seed, name) {
  if (!name) { const h = createHash('sha1').update(`${seed}|arrange`).digest().readUInt32BE(0) % 100; let acc = 0; name = Object.keys(ARRANGEMENTS).find(k => h < (acc += ARRANGEMENTS[k])); }
  if (!(name in ARRANGEMENTS)) throw new Error(`no arrangement "${name}" (${Object.keys(ARRANGEMENTS).join(', ')})`);
  const beat = 60 / bed.bpm, bar = 4 * beat, cut = tl.shots[0]?.hook ? tl.shots.find(s => s.b > 0)?.t0 : null;
  const at = cut == null ? bar : Math.max(beat, Math.round(cut / beat) * beat);
  const when = { plain: {}, 'drums-late': { drums: at }, build: { bass: Math.min(bar, at), drums: at }, 'drop-in': { melody: at } }[name];
  return { stack: bed.stack, arrangement: name, entries: Object.fromEntries(bed.stems.map(s => [s.role, +(when[groupOf(s.role)] ?? 0).toFixed(3)])) };
}

// A genre's sound is a recording, { file } in assets/sfx/<genre id>/ (committed with its credits), or a lavfi recipe, { synth, secs },
// made on first use into assets/genres/<genre id>/<name>-<recipe hash>.wav (not committed; made again when the recipe changes).
export const soundFile = (root, genre, name, e) => (e.file
  ? path.join(root, 'assets', 'sfx', genre, e.file)
  : path.join(root, 'assets', 'genres', genre, `${name}-${createHash('sha1').update(`${e.synth}|${e.secs ?? 2}`).digest('hex').slice(0, 8)}.wav`));

// The credit line a CC BY recording needs: its row in the CREDITS.md beside it (the row naming the file), the line in backticks. Else null.
export function soundCredit(file) {
  let md = '';
  try { md = readFileSync(path.join(path.dirname(file), 'CREDITS.md'), 'utf8'); } catch { return null; }
  const row = md.split('\n').find(r => r.startsWith('|') && r.split('|')[1].split(',').map(f => f.trim()).includes(path.basename(file)));
  return /CC[ -]BY/i.test(row ?? '') ? row.match(/`([^`]+)`/)?.[1] ?? null : null;
}

// Message sounds on a chat's bubbles: a ding as each friend's message lands, a pop for the owner's own. Splice sounds the owner licensed
// (2026-12-07; they replaced Apple's, which no license covers), so only in the gitignored assets/sfx-local (README, "Message sounds"); missing
// there, a chat is silent as before. Every effect is brought to one level by its measured loudness (levelFx in lib/render.mjs), the 0.13 s
// sent pop by its peak (it reaches -1 dBTP long before it is as loud as a ding), so 1 and 0.5 keep them where they were: just over the bed.
// Risers (2026-12-08): the two Konrad picked, from YouTube sound channels, trimmed so each peaks on its last frame (their loudest 400 ms
// measured -15.2 and -9.8 LUFS; levelFx in lib/render.mjs brings both to the effects' level, vol below it).
// Gitignored in assets/sfx-local; lib/render.mjs riserFor puts at most one into a big moment. risers(dir): the ones on this machine.
export const RISERS = [{ file: 'riser-1.wav', dur: 1.77, vol: 0.7 }, { file: 'riser-2.wav', dur: 3.347, vol: 0.8 }];
export const risers = dir => RISERS.filter(r => existsSync(path.join(dir, r.file))).map(r => ({ ...r, file: path.join(dir, r.file) }));
export const PINGS = { received: { file: 'message-received.wav', vol: 1 }, sent: { file: 'message-sent.wav', vol: 0.5 } };
const wordsOf = s => String(s).toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim().split(' ').filter(Boolean);
// Was a chat line sent by the phone's owner? The screenshot's text boxes (item.text from tools/sense.swift: [{ s, b: [x, y, w, h] }], 0..1)
// say: the OCR lines that are mostly this line's words sit right of the middle (every messaging app puts your own bubbles on the right).
// No boxes, or no match: received.
export function sentLine(line, ocr) {
  const want = new Set(wordsOf(line));
  const hit = (ocr ?? []).filter(l => { const w = wordsOf(l.s); return w.length && w.filter(x => want.has(x)).length / w.length >= 0.6; });
  return hit.length > 0 && hit.filter(l => l.b[0] + l.b[2] / 2 > 0.5).length * 2 > hit.length;
}
// The sounds for every chat card in a timeline (fx entries), each on its bubble's contact frame, as chatThread lays the bubbles out in
// the render. byId: the items (their OCR); chat: the look's chat style; dir: assets/sfx-local.
export async function chatPings(tl, byId, chat, dir) {
  const { chatThread } = await import('./dress.mjs'), { soundTime } = await import('./text.mjs');
  const have = Object.fromEntries(Object.entries(PINGS).filter(([, e]) => existsSync(path.join(dir, e.file))).map(([k, e]) => [k, { ...e, file: path.join(dir, e.file) }]));
  if (!have.received) return [];
  return tl.shots.filter(s => s.card?.kind === 'chat').flatMap(s => chatThread(s.card.lines, { ...chat, t0: s.t0, dur: s.dur }).filter(l => l.said).map(l => {
    const kind = have.sent && sentLine(l.said, byId.get(s.item)?.text) ? 'sent' : 'received';
    return { ...have[kind], name: `message-${kind}`, t: +soundTime(l).toFixed(3) };
  }));
}
