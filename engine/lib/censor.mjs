// THE CENSOR GAG. A raised middle finger is kept and censored the way television does it: the hand turns to a coarse mosaic and a bleep plays.
//   findHands()        after describe, on the phone: for an item the describer flagged (censor: [{t0, t1, what: 'hand gesture'}]) Apple Vision
//                      finds the hands (tools/sense.swift hands) in the photo or in every frame of the clip's 6 fps copy, and one of them must
//                      have the middle finger up (RUDE). None, or no Apple Vision (the Windows server): the item is left out, as before.
//                      So any other gesture the describer filed here (a sexual one) is left out too. Anything else sensitive is left out by describe.
//   censorPieces()     right after the cut, still on the phone: every piece near the raised finger gets a mosaic over it for its whole length,
//                      following the finger through a clip. The pieces the phone uploads and the reel show only the mosaic; the describer and
//                      the writer saw the original frames, as they do for every item. The render needs nothing.
//   bleeps()           the bleep on a censored shot, as the gesture comes up in it and never after the shot ends.
//   muteNames()        a name said in a clip: the clip's own sound goes quiet over that word, with a bleep as long as it.
//   speakWithBleeps()  "[bleep]" in a spoken line (a name in a quote) is spoken as the same bleep; captions draw it as a black bar (lib/text.mjs).
import path from 'node:path';
import { readdir, rename, stat, mkdir } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { swiftTool, lines, pad } from './ingest.mjs';
import { ffmpeg, probe, childEnv } from './ff.mjs';
import { encoder, X264, heardWords } from './render.mjs';

const run = promisify(execFile), exec = (cmd, args, o) => run(cmd, args, { env: childEnv(), ...o }); // the Swift tool reads other people's files: no keys
const MARGIN = 1; // seconds either side of what the describer flagged, or of a raised finger, that still count as showing it
const BLEEP = /\[bleep\]/i;
// A hand with the middle finger up: its tip clearly farther from the wrist than the index and ring tips (sense.swift hands, mid). Measured
// on the two test rolls: the one gesture photo 1.57 (1.29 on its flipped copy); about 1,000 other hands (drums, piano, gym, a punching bag) 1.11 at most.
// ponytail: one gesture measured. Tune on more, and on a middle finger pointed at the lens, which shortens it.
export const RUDE = 1.25;
// ffmpeg's sine is 1/8 of full scale; 1.4 times that is about as loud as the narrator (-18 dB), so the bleep replaces a word, not whispers it
const tone = (rate, secs) => `sine=frequency=1000:sample_rate=${rate}:duration=${secs},volume=1.4,afade=t=in:d=0.01,afade=t=out:st=${(secs - 0.02).toFixed(3)}:d=0.02`;

// One frame's hands from sense.swift, as { t, boxes, rude }: a photo keeps every hand (all are pixelated), a clip only raised middle fingers
// (the mosaic follows the finger, not a wave beside it).
export const handsAt = (t, hands, { photo = false, flip = false } = {}) => {
  const hs = hands.map(([x, y, w, h, , mid = 0]) => ({ box: [flip ? 1 - x - w : x, y, w, h], rude: mid >= RUDE }));
  return { t, boxes: hs.filter(h => photo || h.rude).map(h => h.box), rude: hs.some(h => h.rude) };
};

export async function findHands(items, workDir) {
  const out = [];
  for (const it of items.filter(i => i.desc && !i.desc.sensitive && i.desc.censor?.length)) {
    try {
      const tool = await swiftTool('sense');
      if (!tool) throw new Error('no Apple Vision');
      let picks = [{ t: 0, file: it.frames[0].file }];
      if (it.kind === 'video') { // the whole clip: the describer judged its seconds from ten frames and can be off by a few
        const dir = path.join(workDir, 'frames', `${it.id}-6fps`), files = (await readdir(dir)).sort();
        picks = (it.faces ?? []).map((s, i) => ({ t: s.t, file: files[i] && path.join(dir, files[i]) })).filter(p => p.file);
      }
      const flip = it.kind === 'photo' && it.mirrored === true; // the describer's copy of a mirrored photo is flipped; the cut uses the file as it is
      const got = picks.length ? lines(await exec(tool, ['hands', ...picks.map(p => p.file)], { timeout: 300_000, maxBuffer: 1 << 26 })) : [];
      const seen = picks.map((p, i) => handsAt(p.t, got[i]?.hands ?? [], { photo: it.kind === 'photo', flip }));
      if (seen.some(s => s.rude)) { it.hands = seen.filter(s => s.boxes.length).map(({ t, boxes }) => ({ t, boxes })); continue; }
    } catch { /* no hands this time */ }
    it.desc = { sensitive: true, sensitive_why: 'a rude gesture with no raised middle finger found to pixelate' };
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

// The keys for one shot, timed from its start. A photo: its hands as they are. A clip that could not be cut and is shown as a still: the
// whole picture (its hand samples are from other moments, in another orientation). A clip: the raised finger in the seconds the piece
// plays, a second either side; none there although the describer flagged these seconds: the whole picture, as the hand may only be missed.
const FULL = [{ t: 0, box: [0, 0, 1, 1] }];
export function keysOf(s, it) {
  if (s.kind === 'photo') return it.kind === 'photo' ? it.hands[0].boxes.map(b => ({ t: 0, box: grow(b) })) : FULL;
  const near = it.hands.filter(x => x.t >= s.start - MARGIN && x.t <= s.start + s.dur + MARGIN).map(x => ({ t: +(x.t - s.start).toFixed(3), box: grow(union(x.boxes)) }));
  return near.length ? near : it.desc.censor.some(c => c.t0 - MARGIN < s.start + s.dur && c.t1 + MARGIN > s.start) ? FULL : [];
}
// Seconds into a censored shot for its bleep: the first raised finger or flagged second inside it, and never after the shot ends.
export function bleepAt(s, it) {
  if (s.kind === 'photo') return 0;
  const end = s.start + s.dur, inside = [...it.hands.map(x => x.t), ...it.desc.censor.filter(c => c.t1 >= s.start).map(c => Math.max(c.t0, s.start))].filter(t => t >= s.start && t <= end);
  return +Math.min(Math.max(0, (inside.length ? Math.min(...inside) : s.start) - s.start), Math.max(0, s.dur - 0.35)).toFixed(3);
}

// A busy or missing hardware encoder falls back to the software one, as in cut(): one censored clip never costs the reel.
export const encodeWith = (run, enc = encoder()) => run(enc).catch(e => { if (enc === X264) throw e; return run(X264); });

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
      // on for the whole piece: before the first key and after the last it holds where the finger was
      const vf = `${mosaicOf(keys, s.w, s.h)},format=yuv420p`;
      await encodeWith(e => ffmpeg(['-i', s.piece, '-vf', vf, ...e, '-c:a', 'copy', tmp]));
    }
    await rename(tmp, s.piece);
    done.push({ shot: s, item: it, at: bleepAt(s, it) });
  }
  return done;
}

// The bleep file, made once with ffmpeg (no download): a 1 kHz tone of 2 s, which every bleep is cut from (fx dur, lib/render.mjs): 0.35 s
// on a gesture, a name's own length on a name.
const BLEEP_FILE = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'cache', 'bleep-3.wav'), GESTURE = 0.35;
export async function bleepFile() {
  if (await stat(BLEEP_FILE).then(() => false, () => true)) {
    await mkdir(path.dirname(BLEEP_FILE), { recursive: true });
    await ffmpeg(['-f', 'lavfi', '-i', tone(48000, 2), '-ac', '2', BLEEP_FILE]);
  }
  return BLEEP_FILE;
}

// On every censored shot that does not carry straight on from the same item: at the cut for a photo, or as the gesture comes up in a clip.
export async function bleeps(done, plan = null) {
  const out = [];
  for (const { shot: s, item: it, at = 0 } of done) {
    const before = done.find(d => d.shot.t0 + d.shot.dur > s.t0 - 0.05 && d.shot.t0 < s.t0 && d.item === it);
    if (before || BLEEP.test(plan?.beats?.[s.b]?.say ?? '')) continue; // the narrator already bleeps over this shot: one bleep, not two on top of each other
    out.push({ file: await bleepFile(), name: 'bleep', vol: 1, t: +(s.t0 + at).toFixed(3), dur: GESTURE });
  }
  return out;
}

// The seconds of a shot's piece where the clip says a name, timed from the piece's start: each name word (heardWords in lib/render.mjs,
// from the lines lib/score.mjs bleepHeard took a name out of) NAME_PAD either side, at least BLEEP_MIN long, names close together as one.
// The rest of the line plays: a whole line went quiet for one word before (one hook was muted from 0.4 to 3.75 s, four bleeps in a reel).
// A line with no word times (an older ingest) still goes quiet whole, a tenth of a second either side.
const NAME_PAD = 0.06, BLEEP_MIN = 0.15;
export const namedSpans = (s, it) => {
  const ws = heardWords(it), lines = (it?.desc?.heard ?? []).filter((h, k) => h.bleeped && !(it.words ?? []).some(w => w[3] === k));
  const end = s.start + s.dur;
  return [...ws.filter(w => w.name).map(w => [w.t0 - NAME_PAD, w.t1 + NAME_PAD]), ...lines.map(h => [h.t0 - 0.1, h.t1 + 0.1])]
    .filter(([a, b]) => a < end && b > s.start).sort((p, q) => p[0] - q[0])
    .map(([a, b]) => { const m = (a + b) / 2, h = Math.max(b - a, BLEEP_MIN) / 2; return [m - h, m + h]; })
    .reduce((o, x) => (o.length && x[0] <= o.at(-1)[1] + 0.05 ? (o.at(-1)[1] = Math.max(o.at(-1)[1], x[1]), o) : [...o, x]), [])
    .map(([a, b]) => [+Math.max(0, a - s.start).toFixed(2), +Math.min(s.dur + 0.25, b - s.start).toFixed(2)]);
};
// A shot that keeps its piece, never read straight from its source (RUSHES_NOCUT, lib/render.mjs): one with a name said in it to mute, and
// every shot of an item with a hand to pixelate, even one whose seconds show no finger. A cut of it that fails becomes a still of the clip,
// which censorPieces pixelates whole (keysOf); a shot read from its source would meet that failure only after censorPieces has run.
export const keepsPiece = (s, it) => !!it && (!!it.hands || namedSpans(s, it).length > 0);

// After the cut, on the phone: the clip's own sound is muted where it says a name, and a bleep plays there at the clip's level (none when
// the narrator bleeps over the shot already). Returns the bleeps for tl.fx.
export async function muteNames(tl, items, plan = null, clipVol = 0.5) {
  const byId = new Map(items.map(i => [i.id, i])), out = [];
  for (const s of tl.shots) {
    if (s.kind !== 'video' || !s.piece || !s.hasAudio || s.vol === 0) continue;
    const spans = namedSpans(s, byId.get(s.item));
    if (!spans.length) continue;
    const tmp = s.piece.replace(/(\.\w+)$/, '-quiet$1');
    await ffmpeg(['-i', s.piece, '-c:v', 'copy', '-af', `volume=0:enable='${spans.map(([a, b]) => `between(t,${a},${b})`).join('+')}'`, '-c:a', 'aac', '-b:a', '128k', tmp]);
    await rename(tmp, s.piece);
    if (BLEEP.test(plan?.beats?.[s.b]?.say ?? '')) continue;
    // as loud as the talk around it: a levelled clip's talk is at about the tone's own level (lib/render.mjs levelOf)
    for (const [a, b] of spans) if (a < s.dur - 0.05) out.push({ file: await bleepFile(), name: 'bleep', vol: s.said ? 1 : s.vol ?? clipVol, t: +(s.t0 + a).toFixed(3), dur: +(Math.min(b, s.dur) - a).toFixed(2) });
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
