// THE CENSOR GAG. A rude hand gesture is kept and censored the way television does it: the hand turns to a coarse mosaic and a bleep plays.
//   findHands()        after describe, on the phone: for an item the describer flagged (censor: [{t0, t1, what: 'hand gesture'}]) Apple Vision
//                      finds the hands (tools/sense.swift hands) in the flagged seconds, a second either side. No hand found, or no Apple
//                      Vision (the Windows server): the item is left out, as before. Anything else sensitive is still left out by describe.
//   censorPieces()     right after the cut, still on the phone: the hand region of every piece that shows it becomes a mosaic that follows
//                      the hand through a clip, so the gesture itself never leaves the phone. The render needs nothing.
//   bleeps()           the bleep on the cut to a censored shot (or the moment the gesture comes up in it).
//   speakWithBleeps()  "[bleep]" in a spoken line (a name in a quote) is spoken as the same bleep; captions draw it as a black bar (lib/text.mjs).
import path from 'node:path';
import { readdir, rename, stat, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { swiftTool, lines, pad } from './ingest.mjs';
import { ffmpeg, probe } from './ff.mjs';
import { encoder } from './render.mjs';

const exec = promisify(execFile);
const MARGIN = 1; // seconds either side of what the describer flagged
const BLEEP = /\[bleep\]/i;
// ffmpeg's sine is 1/8 of full scale; 1.4 times that is about as loud as the narrator (-18 dB), so the bleep replaces a word, not whispers it
const tone = (rate, secs) => `sine=frequency=1000:sample_rate=${rate}:duration=${secs},volume=1.4,afade=t=in:d=0.01,afade=t=out:st=${(secs - 0.02).toFixed(3)}:d=0.02`;

export async function findHands(items, workDir) {
  const out = [];
  for (const it of items.filter(i => i.desc && !i.desc.sensitive && i.desc.censor?.length)) {
    const wins = it.desc.censor.map(c => [Math.max(0, c.t0 - MARGIN), c.t1 + MARGIN]);
    try {
      const tool = await swiftTool('sense');
      if (!tool) throw new Error('no Apple Vision');
      let picks = [{ t: 0, file: it.frames[0].file }];
      if (it.kind === 'video') {
        const dir = path.join(workDir, 'frames', `${it.id}-6fps`), files = (await readdir(dir)).sort();
        picks = (it.faces ?? []).map((s, i) => ({ t: s.t, file: files[i] && path.join(dir, files[i]) })).filter(p => p.file && wins.some(([a, b]) => p.t >= a && p.t <= b));
      }
      const flip = it.kind === 'photo' && it.mirrored === true; // the describer's copy of a mirrored photo is flipped; the cut uses the file as it is
      const got = picks.length ? lines(await exec(tool, ['hands', ...picks.map(p => p.file)], { timeout: 120_000, maxBuffer: 1 << 24 })) : [];
      const hands = picks.map((p, i) => ({ t: p.t, boxes: (got[i]?.hands ?? []).map(([x, y, w, h]) => [flip ? 1 - x - w : x, y, w, h]) })).filter(s => s.boxes.length);
      if (hands.length) { it.hands = hands; continue; }
    } catch { /* no hands this time */ }
    it.desc = { sensitive: true, sensitive_why: 'a rude gesture whose hand could not be found to pixelate' };
    out.push(it);
  }
  return out;
}

// A hand box (0..1) grown by its own size on every side and kept inside the picture: the mosaic is generous.
const grow = ([x, y, w, h]) => { const x0 = Math.max(0, x - w * 0.6), y0 = Math.max(0, y - h * 0.6); return [x0, y0, Math.min(1, x + w * 1.6) - x0, Math.min(1, y + h * 1.6) - y0]; };
const union = bs => { const x0 = Math.min(...bs.map(b => b[0])), y0 = Math.min(...bs.map(b => b[1])); return [x0, y0, Math.max(...bs.map(b => b[0] + b[2])) - x0, Math.max(...bs.map(b => b[1] + b[3])) - y0]; };
const even = v => Math.max(2, Math.round(v / 2) * 2);

// The filter for one piece of w x h pixels. Keys: [{ t (seconds into the piece), box: [x, y, w, h] 0..1 }]; one key is a still mosaic.
// A moving box keeps one size (the biggest it needs) and its corner is drawn between keys in straight lines; before the first key and
// after the last it holds. Blocks are an eighth of the box, at least 12 pixels: the hand reads as a hand-shaped smear, never a finger.
// ponytail: two hands far apart in one frame become one big box (the union); follow each hand on its own if that hides too much.
export function mosaicOf(keys, w, h, from = null, to = null) {
  if (!keys.length) return '';
  const bw = Math.min(w - (w % 2), even(Math.max(...keys.map(k => k.box[2])) * w)), bh = Math.min(h - (h % 2), even(Math.max(...keys.map(k => k.box[3])) * h)), block = Math.max(12, Math.round(Math.max(bw, bh) / 8));
  const at = keys.map(k => ({ t: +k.t.toFixed(3), x: Math.round(Math.max(0, Math.min(w - bw, (k.box[0] + k.box[2] / 2) * w - bw / 2))), y: Math.round(Math.max(0, Math.min(h - bh, (k.box[1] + k.box[3] / 2) * h - bh / 2))) }));
  const path1 = c => {
    let e = String(at.at(-1)[c]);
    for (let k = at.length - 2; k >= 0; k--) e = `if(lt(t,${at[k + 1].t}),${at[k][c]}+${at[k + 1][c] - at[k][c]}*(t-${at[k].t})/${Math.max(0.001, at[k + 1].t - at[k].t).toFixed(3)},${e})`;
    return at.length > 1 ? `if(lt(t,${at[0].t}),${at[0][c]},${e})` : e;
  };
  const on = from != null ? `:enable='between(t,${from.toFixed(3)},${to.toFixed(3)})'` : '';
  return `split[cz0][cz1];[cz1]crop=w=${bw}:h=${bh}:x='${path1('x')}':y='${path1('y')}',scale=${Math.ceil(bw / block)}:${Math.ceil(bh / block)}:flags=area,scale=${bw}:${bh}:flags=neighbor[cz2];[cz0][cz2]overlay=x='${path1('x')}':y='${path1('y')}'${on}`;
}

// The keys for one shot: a photo's hands as they are; a clip's hand samples in the seconds this piece plays, timed from its start.
function keysOf(s, it) {
  if (s.kind === 'photo') return it.hands[0].boxes.map(b => ({ t: 0, box: grow(b) }));
  return it.hands.filter(x => x.t >= s.start - MARGIN && x.t <= s.start + s.dur + MARGIN).map(x => ({ t: x.t - s.start, box: grow(union(x.boxes)) }));
}

export async function censorPieces(tl, items) {
  const byId = new Map(items.map(i => [i.id, i])), done = [];
  for (const s of tl.shots) {
    const it = byId.get(s.item);
    if (!it?.hands || !s.piece) continue;
    const keys = keysOf(s, it);
    if (!keys.length) continue;
    const tmp = s.piece.replace(/(\.\w+)$/, '-censored$1');
    if (s.kind === 'photo') {
      // a photo's hands are each their own still mosaic, one after the other
      const vf = keys.map((k, i) => mosaicOf([k], s.w, s.h).replace(/cz(\d)/g, `c${i}z$1`)).join(',');
      await ffmpeg(['-i', s.piece, '-vf', vf, '-q:v', '3', tmp]);
    } else {
      const vf = mosaicOf(keys, s.w, s.h, Math.max(0, keys[0].t - 0.3), keys.at(-1).t + 0.3);
      await ffmpeg(['-i', s.piece, '-vf', `${vf},format=yuv420p`, ...encoder(), '-c:a', 'copy', tmp]);
    }
    await rename(tmp, s.piece);
    done.push({ shot: s, item: it });
  }
  return done;
}

// The bleep file, made once with ffmpeg (no download): a 1 kHz tone of 0.35 s.
const BLEEP_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'bleep-2.wav');
export async function bleepFile() {
  if (await stat(BLEEP_FILE).then(() => false, () => true)) {
    await mkdir(path.dirname(BLEEP_FILE), { recursive: true });
    await ffmpeg(['-f', 'lavfi', '-i', tone(48000, 0.35), '-ac', '2', BLEEP_FILE]);
  }
  return BLEEP_FILE;
}

// On every censored shot that does not carry straight on from the same item: at the cut for a photo, or as the gesture comes up in a clip.
export async function bleeps(done, plan = null) {
  const out = [];
  for (const { shot: s, item: it } of done) {
    const before = done.find(d => d.shot.t0 + d.shot.dur > s.t0 - 0.05 && d.shot.t0 < s.t0 && d.item === it);
    if (before || BLEEP.test(plan?.beats?.[s.b]?.say ?? '')) continue; // the narrator already bleeps over this shot: one bleep, not two on top of each other
    const c = s.kind === 'photo' ? { t0: 0 } : it.desc.censor.find(x => x.t1 + MARGIN >= s.start && x.t0 - MARGIN <= s.start + s.dur);
    if (c) out.push({ file: await bleepFile(), name: 'bleep', vol: 1, t: +(s.t0 + (s.kind === 'photo' ? 0 : Math.max(0, c.t0 - s.start))).toFixed(3) });
  }
  return out;
}

// speak() with "[bleep]" in lines: the words either side are spoken on their own and joined with the tone in between.
export async function speakWithBleeps(speak, lines, opts, whos = [], cast = {}) {
  const parts = lines.map(l => String(l ?? '').split(new RegExp(BLEEP.source, 'gi')));
  if (parts.every(p => p.length < 2)) return speak(lines, opts, whos, cast);
  const flat = parts.flatMap((p, i) => p.map(s => ({ i, s: /[\p{L}\p{N}]/u.test(s) ? s.trim() : '' })));
  const said = await speak(flat.map(f => f.s), opts, flat.map(f => whos[f.i]), cast);
  return Promise.all(parts.map(async (p, i) => {
    const mine = said.filter((_, k) => flat[k].i === i);
    if (p.length < 2) return mine[0];
    const any = mine.find(Boolean), rate = any?.rate ?? 24000, age = any?.age ?? opts.age ?? 1;
    const ins = [], chain = [];
    mine.forEach((v, k) => {
      if (v) { ins.push('-i', v.file); chain.push(`[${chain.length}:a]aresample=${rate},aformat=sample_fmts=fltp:channel_layouts=mono[s${chain.length}]`); }
      if (k < mine.length - 1) { ins.push('-f', 'lavfi', '-i', tone(rate, +(0.32 * age).toFixed(3))); chain.push(`[${chain.length}:a]aformat=sample_fmts=fltp:channel_layouts=mono,adelay=40,apad=pad_dur=0.04[s${chain.length}]`); }
    });
    const file = path.join(opts.dir, `bleeped-${pad(i)}.wav`);
    await ffmpeg([...ins, '-filter_complex', `${chain.join(';')};${chain.map((_, k) => `[s${k}]`).join('')}concat=n=${chain.length}:v=0:a=1[out]`, '-map', '[out]', file]);
    return { file, rate, age, dur: Number((await probe(file)).format.duration) / age };
  }));
}
