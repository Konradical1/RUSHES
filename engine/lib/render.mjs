// THE EDIT.
//   timeline(): turns a plan into exact times. Pure: no files, no clock. This is the formula in code.
//   cut():      phone-side stand-in. Trims and shrinks only the chosen pieces (what the phone would upload).
//   render():   the server. One ffmpeg run joins the pieces, lays text on top and mixes the sound.
// A beat may be a drawn card instead of footage, a shot may carry effects (punch, freeze, shake, flash, slowmo),
// the style's look may grade the picture, and a genre's dress layers (lib/dress.mjs) go over the footage.
import path from 'node:path';
import { Worker } from 'node:worker_threads';
import { mkdir, rename, unlink, rm, writeFile } from 'node:fs/promises';
import { ffmpeg, still, probe, pool, loudness } from './ff.mjs';
import { captionSprite, faceSprite, layerSprite, exitOf, placeOff, groupWords, shareTime, fitter, SILENT_MIN, POP, readTime, reads, glanceable, soundTime, SHOT_MIN, STILL_MIN, FLASH_MIN, DWELL, PRE_PAYOFF, POST_PAYOFF, TALK_MAX } from './text.mjs';
import { plainCard, chatCard, chatThread, chatLines, chatNeed, quotes, capFlashes, crowded, offFaces } from './dress.mjs';
import { pad, blurRects } from './ingest.mjs';
import { REEL, GAP_MAX } from './pace.mjs';
import { edges } from './transitions.mjs'; // a transition's sides, drawn on the end of each shot's chain (pictureGraph)
import { seeded, fxLevels } from './sounds.mjs';

export const W = 1080, H = 1920, FPS = 30;
const VOICE_DB = -22, REEL_LUFS = -14; // each spoken line's average level, and the finished reel's loudness
// The limiters' ceiling: -1.5 dBFS, as the AAC encode lifts peaks by a few tenths (0.89, -1 dBFS, left reels at -0.9 dBTP); master() lowers
// it further for a reel whose encode still passes -1 dBTP.
const LIMIT = 0.84;
const LABEL_AT = 0.5, LABEL_OFF = 0.3; // genres put a beat's label up about half a second in and take it down just before the cut
const CUT_OFF = /[—–-]\s*$/; // how the writer marks an interrupted line (the same test as cutOff in voice.mjs)
// Whole frames a shot gets, counted from the start of the reel so rounding never adds up and cuts stay on their planned times.
export const frameCount = (t0, dur) => Math.round((t0 + dur) * FPS) - Math.round(t0 * FPS);

export const X264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20'];
export function encoder() {
  const pick = process.env.RUSHES_VENC || (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libx264');
  if (pick === 'h264_videotoolbox') return ['-c:v', pick, '-b:v', '8M'];
  if (pick === 'h264_nvenc') return ['-c:v', pick, '-preset', 'p4', '-rc', 'vbr', '-cq', '23', '-b:v', '0'];
  return X264;
}

// Split `total` seconds between shots that can each fill at most room[i] seconds. Shares are equal,
// except that a clip too short for its share gives the rest to the others. If every clip is short, all stretch equally.
export function share(total, room) {
  const out = [], order = room.map((_, i) => i).sort((a, b) => room[a] - room[b]);
  let left = total;
  order.forEach((i, k) => { out[i] = Math.min(room[i], left / (order.length - k)); left -= out[i]; });
  return left > 1e-9 ? out.map(x => x + left / out.length) : out;
}

// The writer points a shot at the start of a moment in a clip. When the moment is longer than the shot,
// show its middle rather than only its opening seconds, so the action is on screen.
function windowStart(it, start, len) {
  const m = it.desc?.moments?.find(m => Math.abs(m.t0 - start) < 0.6);
  return m && m.t1 - m.t0 > len ? m.t0 + (m.t1 - m.t0 - len) / 2 : start;
}

// The moments a shot should land on: a face the notes score funny (3 or more), and a laugh, shout or cheer the phone heard.
const PEAK = /laugh|giggl|chuckle|snicker|shout|yell|scream|cheer|applause|gasp|battle cry/;
const hits = it => [...(it.desc?.faces ?? []).filter(f => f.funny >= 3 && f.t1 >= f.t0).map(f => ({ t0: f.t0, t1: f.t1, face: true })),
  ...(it.desc?.sounds ?? []).filter(s => PEAK.test(s.label)).map(s => ({ t0: s.t0, t1: s.t1 }))];
// Where a clip shot starts so the face or laugh the writer pointed at (a hit within 2 s of the asked second) is on screen. When the beat
// stops there (a freeze or punch `at` seconds into the shot), the face's middle lands on that frame; otherwise it comes in a little after the cut.
const hitNear = (it, asked) => hits(it).filter(h => asked >= h.t0 - 2 && asked <= h.t1 + 0.5).sort((a, b) => Math.abs(a.t0 - asked) - Math.abs(b.t0 - asked))[0];
export function onMoment(it, asked, from, len, at = null) {
  const m = hitNear(it, asked);
  if (!m) return from;
  const key = m.face ? (m.t0 + m.t1) / 2 : m.t0 + 0.3;
  const want = at != null ? key - at : key < from + 0.4 || key > from + len - 0.4 ? key - Math.min(0.6, len / 3) : from;
  return +Math.max(0, Math.min(want, it.dur - len)).toFixed(3);
}

// WHAT A CLIP SAYS, word by word: [{t0, t1, w, name}] in the clip's seconds (ingest keeps each word's time in it.words, [t0, t1, word,
// line]). A name lib/score.mjs bleepHeard took out of a line ("[bleep]" in desc.heard) is found among that line's words: the words before
// and after it match, and the one or more between are the name (w "[bleep]", name true). [] without word times (an older ingest).
const plain = w => w.toLowerCase().replace(/[^\p{L}\p{N}]/gu, '');
export function heardWords(it) {
  const words = it?.words ?? [];
  if (!words.length) return [];
  return (it.desc?.heard ?? []).flatMap((h, k) => {
    const ws = words.filter(w => w[3] === k).map(([t0, t1, w]) => ({ t0, t1, w }));
    if (!h.bleeped) return ws;
    const said = h.text.split(/\s+/).filter(x => /[\p{L}\p{N}]|\[bleep\]/iu.test(x));
    let i = 0;
    for (let j = 0; j < said.length && i < ws.length; j++) {
      if (!/\[bleep\]/i.test(said[j])) { i++; continue; }
      const after = said[j + 1] && !/\[bleep\]/i.test(said[j + 1]) ? plain(said[j + 1]) : null;
      // the name's own comma or full stop stays
      do { ws[i] = { ...ws[i], w: `[bleep]${ws[i].w.match(/[^\p{L}\p{N}]+$/u)?.[0] ?? ''}`, name: true }; i++; } while (i < ws.length && (after == null ? j === said.length - 1 : plain(ws[i].w) !== after));
    }
    return ws;
  });
}
// The seconds of a shot someone in it talks, on the reel: [{t0, t1}] from its words (else its heard lines), gaps under 0.4 s closed.
function speechIn(s, it) {
  const ws = heardWords(it), lines = ws.length ? ws : it?.desc?.heard ?? [], a = s.start, b = s.start + s.dur;
  return lines.filter(w => w.t1 > a && w.t0 < b).map(w => ({ t0: +(s.t0 + Math.max(0, w.t0 - a)).toFixed(3), t1: +(s.t0 + Math.min(s.dur, w.t1 - a)).toFixed(3) }))
    .reduce((o, x) => (o.length && x.t0 - o.at(-1).t1 < 0.4 ? (o.at(-1).t1 = Math.max(o.at(-1).t1, x.t1), o) : [...o, x]), []);
}
// Talk in a clip is brought to SPEECH_LUFS (momentary), from the loudness ingest measured over the seconds it is said (its louder quarter),
// so a mumble and a shout come out alike: a gain of -6 to +10 dB, as a plain volume. null without the curve.
const SPEECH_LUFS = -17;
function levelOf(it, s, said) {
  const { step, loud } = it.curve ?? {};
  if (!loud) return null;
  const db = said.flatMap(x => { const a = s.start + x.t0 - s.t0, b = s.start + x.t1 - s.t0; return loud.slice(Math.floor(a / step), Math.ceil(b / step)); }).filter(v => v > -70);
  return db.length ? +(10 ** (Math.max(-6, Math.min(10, SPEECH_LUFS - quantile(db, 0.75))) / 20)).toFixed(3) : null;
}

// WHICH SECONDS OF A CLIP. interestOf(it): how much is going on every CURVE seconds, from what the phone measured (lib/ingest.mjs curveOf
// and the senses): the picture moving (scene score, against the clip's own busiest tenth, so a sprint outscores the walk up to it), faces
// on screen and faces that change, someone talking, a laugh or a shout, the sound jumping. null without the curve (an old ingest, no
// senses): the shot then keeps the second the writer pointed at.
const looks = new WeakMap();
const quantile = (a, p) => { const s = [...a].sort((x, y) => x - y); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : 0; };
const inSpans = (spans, t, pad = 0) => spans.some(x => t >= x.t0 - pad && t <= x.t1 + pad);
export function interestOf(it) {
  if (it?.kind !== 'video' || !it.curve?.motion?.length) return null;
  if (looks.has(it)) return looks.get(it);
  const { step, motion, loud } = it.curve, top = Math.max(0.02, quantile(motion, 0.9)), mid = quantile(loud.filter(v => v > -70), 0.5);
  const faces = it.faces ?? [], heard = it.desc?.heard ?? it.heard ?? [], lively = (it.desc?.sounds ?? it.sounds ?? []).filter(x => PEAK.test(x.label));
  const funny = (it.desc?.faces ?? []).filter(f => f.funny >= 2), peaks = it.marks?.faces ?? [];
  const score = motion.map((m, i) => {
    const t = (i + 0.5) * step, f = faces.reduce((a, x) => (Math.abs(x.t - t) < Math.abs((a?.t ?? Infinity) - t) ? x : a), null);
    const big = f && Math.abs(f.t - t) < 0.4 ? f.boxes.filter(b => b[3] >= 0.08).length : 0;
    return Math.min(1.5, m / top) + 0.35 * Math.min(2, big) + (peaks.some(p => Math.abs(p - t) < 0.4) ? 0.8 : 0)
      + funny.filter(x => t >= x.t0 && t <= x.t1).reduce((a, x) => Math.max(a, x.funny >= 3 ? 1 : 0.5), 0)
      + (inSpans(heard, t) ? 0.5 : 0) + (inSpans(lively, t) ? 0.8 : 0) + (loud[i] > -70 ? 0.4 * Math.max(0, Math.min(1, (loud[i] - mid) / 8)) : 0);
  });
  const out = { step, score };
  looks.set(it, out);
  return out;
}
// How good `len` seconds from `a` are: the mean interest, weighted so what happens lands late in the shot (0.5 at the cut, 1.2 at 80 %,
// 0.8 at the end): a dunk shows the run-up and the leap, not the ball thrown up and the wait for it to come down.
function windowScore(look, a, len) {
  const { step, score } = look, i0 = Math.max(0, Math.floor(a / step)), i1 = Math.min(score.length, Math.ceil((a + len) / step - 1e-6));
  let sum = 0, w = 0;
  for (let i = i0; i < i1; i++) { const x = ((i + 0.5) * step - a) / len, k = x <= 0.8 ? 0.5 + 0.875 * x : 1.2 - 2 * (x - 0.8); sum += k * score[i]; w += k; }
  return w ? sum / w : 0;
}
// Where in a clip a shot looks for its seconds: the writer's moment (a second either side), the whole clip when the writer pointed at its
// first second (the brief's default, not a choice), else a second and a half either side of the asked window.
function regionOf(it, asked, len) {
  const m = it.desc?.moments?.find(x => Math.abs(x.t0 - asked) < 0.6);
  if (m) return [m.t0 - 1, Math.max(m.t1, m.t0 + len) + 1];
  return asked < 0.1 ? [0, it.dur] : [asked - 1.5, asked + len + 1.5];
}
// THE LEDGER: no second of a clip is shown twice in a reel (an earlier cut showed one clip's face twice, two beats having snapped to it).
// taken: [[a, b]] of the item. The best free start for `len` seconds: by interest inside [lo, hi] (else anywhere, a little worse per
// second away), or without interest the free start nearest `near`. null when no free stretch is that long.
const clear = (taken, a, b) => !taken.some(([x, y]) => a < y - 0.04 && b > x + 0.04);
function freeStart(it, taken, len, near, [lo, hi] = [0, it.dur], look = interestOf(it), from = 0) {
  let best = null;
  for (let a = from; a <= it.dur - len + 1e-6; a += 0.125) {
    if (!clear(taken, a, a + len)) continue;
    const off = a < lo ? lo - a : a + len > hi ? a + len - hi : 0;
    const v = look ? windowScore(look, a, len) - 0.15 * off - (near == null ? 0 : 0.08 * Math.abs(a - near)) : -Math.abs(a - near);
    if (!best || v > best.v) best = { a, v };
  }
  // the exact asked second, when it is free and nothing scores better (the grid above is eighths of a second)
  if (!look && clear(taken, near, near + len) && near >= from && near + len <= it.dur + 1e-6) return +near.toFixed(3);
  return best ? +best.a.toFixed(3) : null;
}
// The longest free stretch between lo and hi: [a, b].
const longestFree = (taken, lo, hi) => {
  let at = lo, best = [lo, lo];
  for (const [x, y] of [...taken.filter(([x, y]) => y > lo && x < hi).sort((p, q) => p[0] - q[0]), [hi, hi]]) { if (Math.min(x, hi) - at > best[1] - best[0]) best = [at, Math.min(x, hi)]; at = Math.max(at, y); }
  return best;
};
// JUMP CUTS: a clip of people (two or more, or a face that does several things) or a long one with talking does not get one sliver: a
// shot long enough is cut into 2 to 4 pieces at its best different moments, in time order, each at least JUMP_MIN, none shown before.
const JUMP_MIN = 0.7;
const talky = it => (it.desc?.heard ?? []).reduce((a, h) => a + h.t1 - h.t0, 0) >= 0.3 * it.dur;
const crowd = it => (it.desc?.people_count ?? 0) >= 2 || (it.faces ?? []).some(f => f.boxes.filter(b => b[3] >= 0.08).length >= 2);
function jumpCuts(it, taken, dur, unit, look, [lo, hi]) {
  const part = unit ? unit * Math.max(1, Math.ceil(JUMP_MIN / unit - 1e-6)) : 0.9;
  // a clip only a little longer than the shot has nothing to jump to
  const k = Math.min(4, Math.floor(dur / Math.max(part, 0.85) + 1e-6));
  if (k < 2 || it.dur < 3 * dur || !(crowd(it) || (it.dur >= 20 && talky(it)))) return null;
  const lens = Array.from({ length: k }, (_, i) => (i < k - 1 ? (unit ? Math.round(dur / k / unit) * unit || unit : dur / k) : 0));
  lens[k - 1] = dur - lens.slice(0, -1).reduce((a, b) => a + b, 0);
  if (lens.some(l => l < JUMP_MIN - 1e-6)) return null;
  // the best stretches one after the other, each at least a second from the others so the jump shows
  const mine = [...taken], picks = [], within = { ...it, dur: hi };
  for (const len of [...lens].sort((a, b) => b - a)) {
    const a = freeStart(within, mine, len, null, [lo, hi], look, lo);
    if (a == null) return null;
    picks.push({ a, len });
    mine.push([a - 1, a + len + 1]);
  }
  picks.sort((p, q) => p.a - q.a);
  return picks.map(p => ({ start: p.a, dur: p.len })); // in the clip's order, each with the length it was picked for (on the beat)
}
// After the cuts are timed: every clip shot gets seconds of its own. First what is fixed (the payoff and the lines rolling into it, a
// freeze or punch landing on a face), then every other shot in reel order, the hook last (it teases; the beats that tell the story get
// their moments first). A clip that has not enough free seconds for its shot plays what it has (whole beats when on the music) and the
// next shot comes in earlier (else the one before holds longer): no clip ever loops. Returns the shots, some split into jump cuts.
function place(shots, byId, unit) {
  const used = new Map(), taken = id => used.get(id) ?? used.set(id, []).get(id), placed = new Set(), out = new Map(); // out: a shot cut into jump cuts -> its pieces
  const last = shots.at(-1), n = shots.length;
  let run = n;
  if (last.kind === 'video' && last.payoff) for (run = n - 1; run > 1 && shots[run - 1].item === last.item && shots[run - 1].kind === 'video';) run--;
  // units: a shot and the lines rolling on from it play one stretch of the clip, and so do the payoff and the lines timed into it
  const units = [];
  shots.forEach((s, i) => {
    const u = units.at(-1);
    if (i > run || (s.kind === 'video' && s.rolls && i < run && u?.at(-1) === shots[i - 1] && u[0].item === s.item)) u.push(s);
    else units.push(Object.assign([s], { payRun: i === run }));
  });
  const span = u => [u[0].start, u.at(-1).start + u.at(-1).dur - (u.at(-1).held ?? 0)];
  const video = u => u[0].kind === 'video', fixed = u => u.payRun || u.some(s => s.stops);
  for (const u of units.filter(u => video(u) && fixed(u))) {
    // The payoff run is one take: each line's seconds follow the one before, and the run ends on the payoff's seconds (its best moment)
    // as far as the clip allows; a run longer than the clip starts at 0 (2026-12-07: a set-up from 0 to 3 s, then the payoff from 0.5 s,
    // showed the wind-up twice).
    if (u.payRun && u.length > 1 && !u.some(s => s.stops)) {
      const pre = u.slice(0, -1).reduce((a, s) => a + s.dur, 0);
      let at = Math.max(0, Math.min(u.at(-1).start - pre, byId.get(u[0].item).dur - pre - u.at(-1).dur));
      for (const s of u) { s.start = +at.toFixed(3); at += s.dur; }
    }
    const [a, b] = span(u), it = byId.get(u[0].item), mine = taken(it.id);
    if (!clear(mine, a, b)) { const x = freeStart(it, mine, b - a, a, [a, b], null); if (x != null) shift(u, x - a); }
    mine.push(span(u));
    u.forEach(s => placed.add(s));
  }
  const order = units.filter(u => video(u) && !fixed(u)).sort((p, q) => (p[0].hook ? 1 : 0) - (q[0].hook ? 1 : 0));
  const snapDown = l => (unit && l >= unit ? Math.floor(l / unit + 1e-6) * unit : l); // a shortened shot keeps whole beats on the music
  for (const u of order) {
    const it = byId.get(u[0].item), mine = taken(it.id), look = interestOf(it), asked = u[0].asked;
    let len = u.reduce((a, s) => a + s.dur, 0);
    // a hook on the payoff's clip is its wind-up: from the seconds before the payoff run, never after them
    const wind = u[0].hook && last.payoff && u[0].item === last.item, end = wind ? shots[run].start : it.dur;
    // a later beat on this clip that the writer pointed at a later second keeps that second: this shot ends by then
    const later = units.slice(units.indexOf(u) + 1).filter(v => video(v) && v[0].item === it.id && v[0].asked > asked + 0.1).map(v => v[0].asked);
    const [r0, r1] = wind ? [0, end] : regionOf(it, asked, len), lo = Math.max(0, r0), hi = Math.min(end, r1, ...later.map(x => x + 0.25));
    // the writer's second pulls a little (none when it pointed at the clip's first second, which is no choice)
    const pull = look && asked < 0.1 && !wind ? null : u[0].start, free = (l, h) => (h - l >= len - 1e-6 ? freeStart({ ...it, dur: h }, mine, len, pull, [l, h], look, l) : null);
    // Jump cuts, unless the writer pointed at one moment that the shot can show whole (a turn plays as it happened; a long clip of people
    // talking is jump cut all the same). They look a little either side of the writer's region, four times the shot's length in all.
    const m = it.desc?.moments?.find(x => Math.abs(x.t0 - asked) < 0.6), pointed = m && m.t1 - m.t0 < 2 * len && !(it.dur >= 20 && talky(it)), mid = (lo + hi) / 2, w = Math.max(hi - lo, 4 * len) / 2;
    const parts = u.length === 1 && !u[0].hook && look && !pointed ? jumpCuts(it, mine, len, unit, look, [Math.max(0, mid - w), Math.min(end, mid + w)]) : null;
    if (parts) {
      out.set(u[0], parts.map((p, i) => ({ ...u[0], start: p.start, dur: p.dur, t0: u[0].t0 + parts.slice(0, i).reduce((a, x) => a + x.dur, 0), jump: true, short: true })));
      for (const p of parts) mine.push([p.start, p.start + p.dur]);
      placed.add(u[0]);
      continue;
    }
    // A stretch shorter than the shot: whole beats of it, unless that drops over a fifth of a second of a short clip (2026-12-08: a 1.2 s
    // clip kept 0.67 s, its start, on a 90 bpm bed); a lone shot of something big (bigAt) plays it in slow motion, up to half speed, to fill
    // up to whole beats of the slot, so the action is seen.
    const shorten = ([x, y]) => {
      const have = y - x, slow = u.length === 1 && !u[0].hook && have >= 0.5 && bigAt({ ...u[0], start: x, dur: have }, it);
      let fit = Math.min(len, snapDown(slow ? Math.min(len, 2 * have) : have));
      if (fit < have - 0.2 && fit < len) fit = Math.min(len, have);
      if (fit < 0.3 || len - fit >= u.at(-1).dur - 0.3) return null;
      if (fit < len - 1e-6) { give(shots, u.at(-1), len - fit, { used, byId, placed, out }); if (u.length === 1) u[0].short = true; len = fit; }
      if (slow && fit > have + 0.05) { (u[0].effects ??= []).push({ kind: 'slowmo', at: +(2 * have - fit).toFixed(3) }); u[0].slowed = true; }
      return x;
    };
    // In the writer's region; else shorter there, when most of the shot still fits; else anywhere in the clip; else as much as is left.
    // (A short stretch of the writer's moment beats an equally short one of anything else.)
    const near = longestFree(mine, lo, hi), room = snapDown(near[1] - near[0]);
    let a = free(lo, hi);
    if (a == null && room >= Math.max(0.7 * len, STILL_MIN)) a = shorten(near);
    if (a == null) a = free(0, end);
    if (a == null && room >= STILL_MIN) a = shorten(near);
    // a tease with no seconds of its own before the payoff run: it plays the run's opening, and ends before the payoff's own seconds
    if (a == null && wind) a = shorten([shots[run].start, last.start]);
    if (a == null) a = shorten(longestFree(mine, 0, end));
    // nothing free at all: it shows seconds another shot shows, but never more of them than the clip has (2026-12-08: a 3 s hook on a
    // 1.2 s clip a later beat had taken whole held its last frame for 1.8 s)
    if (a == null && len > end + 1e-6) a = shorten([0, end]);
    if (a == null) a = Math.max(0, Math.min(u[0].start, end - len));
    shift(u, a - u[0].start);
    mine.push(span(u));
    u.forEach(s => placed.add(s));
  }
  return shots.flatMap(s => out.get(s) ?? [s]);
}
// A unit moved to start `d` seconds later in its clip.
const shift = (u, d) => u.forEach(s => { s.start = +Math.max(0, s.start + d).toFixed(3); });
// A shot cut short by `extra` seconds: the next shot comes in that much earlier (never the payoff's, whose time the music staging uses),
// else the shot before holds that much longer. A clip shot already placed takes the seconds from just before (or after) its own, when they
// are free. Else nothing can: the shot keeps its slot and holds its last frame.
function give(shots, s, extra, { used, byId, placed, out }) {
  const i = shots.indexOf(s), grow = (x, before) => {
    if (!x || x.payoff || x.stops || x.rolls || out.has(x)) return false;
    if (x.kind === 'video' && placed.has(x)) {
      const mine = used.get(x.item), d = byId.get(x.item).dur;
      if (before && x.start >= extra && clear(mine, x.start - extra, x.start)) x.start = +(x.start - extra).toFixed(3);
      else if (!clear(mine, x.start + x.dur, x.start + x.dur + extra) || x.start + x.dur + extra > d) return false;
      mine.push([x.start, x.start + x.dur + extra]);
    }
    x.dur += extra;
    return true;
  };
  s.dur -= extra;
  if (grow(shots[i + 1], true)) shots[i + 1].t0 -= extra;
  else if (grow(shots[i - 1], false)) s.t0 += extra;
  else s.dur += extra;
}

// Face boxes as ingest measures them ([{t, boxes: [[x, y, w, h]]}], 0..1 of the upright picture) as plain {x, y, w, h, t} boxes.
// A face box runs from the brows to the chin, so it is grown by 30% upward for the forehead and hair (a caption moved just above
// the bare box sat on the hair). Faces under 6% of the picture's height are background: captions do not dodge them and punches do not aim at them.
const r4 = v => +v.toFixed(4);
export const faceBoxes = faces => (faces ?? []).flatMap(f => (f.boxes ? f.boxes.map(([x, y, w, h]) => ({ x, y: r4(y - h * 0.3), w, h: r4(h * 1.35), t: f.t })) : [f])).filter(b => b.h >= 0.08);
// The faces on screen in a shot from a to b seconds after it starts (a photo's are there all along).
const facesAt = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - 0.3 && f.t <= s.start + b + 0.3));

// vo: one entry per beat (null = no spoken line). bed: { file, bpm } or null.
// opts.cast: { who: { color, image } } for styles with several speakers. opts.sfx: { name: { file, vol } } the effects this style may use.
// The first beat is the hook and the last is the payoff. A beat lasts the longest of: its line with a breath on each side, the reading
// time of what it shows (readTime in text.mjs, research: pacing.md), and its picture's minimum. Silent beats snap to the music's beat.
// Then the reel as a whole: its talk share, then its length (REEL.min to REEL.max), each repaired by laying the beats out again.
// Returns the times and the beats as cut (a chat is a beat of its own), which tl's b indexes.
export function timeline(plan, items, vo, look, bed, opts = {}) {
  const byId = new Map(items.map(i => [i.id, i]));
  ({ plan, vo } = ownBeats(plan, vo, byId));
  // The meme voices talk all the way through (karaoke captions or the overload): no share for them unless the genre sets one.
  const talkMax = look.talkMax ?? (opts.overload || look.subtitles === 'chunks' ? 1 : TALK_MAX), most = Math.max(look.gap ?? 0, GAP_MAX);
  let gap = look.gap ?? 0;
  const lay = (more = 0) => ({ ...timeBeats(plan, byId, vo, { ...look, gap }, bed, { ...opts, more }), beats: plan.beats, talkMax });
  const talk = tl => tl.vos.reduce((a, v) => a + v.dur, 0) / tl.total;
  let tl = lay();
  // The narrator fills more than talkMax of the reel: the gaps between lines open, up to GAP_MAX, rather than any word going. The seconds
  // missing are spread over the gaps between lines (the hook's lead and the payoff's quiet do not grow with them).
  for (let k = 0; k < 6 && talk(tl) > talkMax + 0.005 && gap < most - 1e-3; k++) {
    gap = Math.min(most, gap + (tl.vos.reduce((a, v) => a + v.dur, 0) / talkMax - tl.total) / Math.max(1, tl.vos.length - 1));
    tl = lay();
  }
  // Too long: the montage goes first, then silent beats come down to their minimum, then the least funny middle beat goes (never the hook,
  // the set-up, a chat, or the payoff and the beat that leads into it). Reading time and the payoff's pauses are never cut.
  for (let squeezed = false; tl.total > REEL.max + 0.01;) {
    const bs = plan.beats, n = bs.length;
    let k = bs.findIndex((x, i) => i > 0 && i < n - 1 && montageOf(x, vo[i]));
    if (k < 0 && !squeezed) { squeezed = true; plan = { ...plan, beats: bs.map((x, i) => (vo[i] || i === 0 || i === n - 1 ? x : { ...x, hold: 0 })) }; tl = lay(); continue; }
    const funny = i => byId.get(bs[i].shots[0]?.item)?.desc?.funny_score ?? 5;
    if (k < 0) k = [...bs.keys()].filter(i => i > 0 && i < n - 2 && bs[i].role !== 'setup' && !bs[i].card?.kind && !chatOf(bs[i], byId)).sort((a, b) => funny(a) - funny(b))[0] ?? -1;
    if (k < 0) break;
    plan = { ...plan, beats: bs.filter((_, i) => i !== k) };
    vo = vo.filter((_, i) => i !== k);
    tl = lay();
  }
  return tl.total < REEL.min - 0.01 ? lay(REEL.min - tl.total) : tl; // too short: the payoff plays on
}

const chatOf = (beat, byId) => !beat.card?.kind && beat.shots.length === 1 && byId.get(beat.shots[0].item)?.desc?.said_in_chat?.length > 0;
// A montage: the writer's, or a silent beat of several pictures with no words. Every picture in it is kept.
const montageOf = (beat, v) => beat.role === 'montage' || (!v && !beat.text && !beat.card?.kind && beat.shots.length > 1);

// A chat is a beat of its own (pacing.md 4.4): never one of several shots under a line. An old plan that put one in a beat with other
// shots is split here. The line goes with the chat it reads out, else with the footage; the parts that lose it are silent and keep the
// beat's hold. In the hook the footage comes first, in the payoff last; elsewhere the writer's order stands.
function ownBeats(plan, vo, byId) {
  const beats = [], voices = [], n = plan.beats.length;
  plan.beats.forEach((beat, b) => {
    const isChat = s => byId.get(s.item)?.desc?.said_in_chat?.length > 0;
    if (beat.card?.kind || beat.shots.length < 2 || !beat.shots.some(isChat)) { beats.push(beat); voices.push(vo[b] ?? null); return; }
    const parts = [];
    for (const s of beat.shots) { const foot = parts.find(p => !p.chat); if (isChat(s) || !foot) parts.push({ chat: isChat(s), shots: [s] }); else foot.shots.push(s); }
    const foot = parts.find(p => !p.chat);
    if (foot && (b === 0 || b === n - 1)) parts.splice(parts.indexOf(foot), 1), b === 0 ? parts.unshift(foot) : parts.push(foot);
    const reader = parts.find(p => p.chat && beat.say && quotes(beat.say, chatLines(byId.get(p.shots[0].item).desc.said_in_chat, beat.say).join(' '))) ?? foot ?? parts[0];
    for (const p of parts) {
      beats.push(p === reader ? { ...beat, shots: p.shots, label: p === foot ? beat.label : '' } : { ...beat, shots: p.shots, say: '', text: '', sfx: [], effects: [], label: p === foot ? beat.label : '' });
      voices.push(p === reader ? vo[b] ?? null : null);
    }
  });
  return { plan: { ...plan, beats }, vo: voices };
}

// One pass over the beats at one gap between lines: every time on the reel.
// A RISER only into something big that happens on screen (2026-12-08, Konrad: "only if something crazy happens, a video of Landen dunking
// the basketball, an actual occurrence"): at most one a reel, in any genre, its peak on the second it happens. A clip shot is big when the
// notes score its action 3 (a fail, a stunt, a crash), or 2 with a jump, a fall, a dunk... or a shout or a cheer starting in its seconds.
// riser: the sounds to pick from ([{ file, dur, vol }], RISERS in lib/sounds.mjs), [] or false for none. The reel's item ids pick which one,
// so reels take turns. The sound is cut from its start when there is less room before the peak than it lasts (never under a second).
const BIG = /\b(jumps?|jumping|leaps?|leaping|dunks?|dunking|flips?|backflips?|falls?(?! asleep)|falling|crash(es|ing)?|tackles?|dives?|diving|slams?|catch(es)?|wipes? out|knocks? over|launch(es)?)\b/i;
const LOUD = /shout|yell|scream|cheer|applause|battle cry/;
export function bigAt(s, it) {
  const act = it?.desc?.funny?.action ?? 0;
  if (s.kind !== 'video' || act < 2) return null;
  const a = s.start, b = s.start + s.dur, inside = x => x.t1 > a + 0.3 && x.t0 < b - 0.2;
  const hit = [...(it.desc.moments ?? []).filter(m => inside(m) && (act >= 3 || BIG.test(m.what))).map(m => ({ t0: m.t0, loud: false })),
    ...(it.desc.sounds ?? []).filter(x => LOUD.test(x.label) && x.t0 >= a && x.t0 < b - 0.2).map(x => ({ t0: x.t0, loud: true }))].sort((p, q) => p.t0 - q.t0)[0];
  return hit ? { t: +(s.t0 + Math.max(0, hit.t0 - a)).toFixed(3), score: act * 10 + (hit.loud ? 2 : 0) + (s.payoff ? 1 : 0) } : null;
}
export function riserFor(shots, byId, pool) {
  if (!pool?.length) return null;
  const best = shots.filter(s => !s.hook).map(s => bigAt(s, byId.get(s.item))).filter(x => x && x.t >= 1.2).sort((p, q) => q.score - p.score || q.t - p.t)[0];
  if (!best) return null;
  const pick = pool[[...shots.map(s => s.item ?? '').join('')].reduce((h, c) => (h * 31 + c.charCodeAt(0)) % 9973, 7) % pool.length];
  const dur = +Math.min(pick.dur, best.t - 0.2).toFixed(3);
  return { t1: best.t, dur, skip: +(pick.dur - dur).toFixed(3), file: pick.file, vol: pick.vol ?? 1 };
}

// WHICH EFFECT (2026-12-08, Konrad: "we're spamming the same sound effects", "the sound effect placements should be different"). An effect
// is pinned when the genre's outline names it for a role or its `when` says only or once (rushes.mjs marks it pin): it plays where the
// writer put it and is never drawn in for another. Any other written effect becomes one of its kin not yet played in this reel (itself
// included; kin: the effects whose `when` shares a word with its own, or that fit anywhere), drawn by the roll's seed. So a reel plays no
// effect twice while the style has another, and two rolls get different ones. None of its kin left: any effect not yet played; none at all:
// the written one. rnd: seeded(seed) from lib/sounds.mjs.
const STOP = new Set(['something', 'someone', 'happens', 'anywhere', 'after', 'before', 'about', 'under']);
const whenWords = e => new Set((e.when ?? '').toLowerCase().match(/[a-z]{5,}/g)?.filter(w => !STOP.has(w)).map(w => w.replace(/(ly|ing|s)$/, '')) ?? []);
const kin = (a, b) => /anywhere/i.test(`${a.when ?? ''} ${b.when ?? ''}`) || [...whenWords(a)].some(w => whenWords(b).has(w));
export function cuePicker(sfx, rnd) {
  const free = Object.keys(sfx).filter(n => !sfx[n].pin), used = new Set(), draw = list => list[Math.floor(rnd() * list.length)];
  return {
    free, used,
    pick(name) {
      const fresh = sfx[name].pin ? [] : free.filter(n => !used.has(n)), near = fresh.filter(n => n === name || kin(sfx[n], sfx[name]));
      const got = near.length ? draw(near) : fresh.length ? draw(fresh) : name;
      used.add(got);
      return got;
    },
  };
}

function timeBeats(plan, byId, vo, look, bed, { cast = {}, sfx = {}, overload = false, riser = [], more = 0, seed = '' } = {}) {
  const rnd = seeded(seed), picks = cuePicker(sfx, rnd);
  const want = []; // the plan's shot effects, at their time on the reel
  const unit = bed?.bpm ? 60 / bed.bpm : 0;
  const snap = (s, min) => (unit ? Math.max(Math.ceil(min / unit - 1e-6) * unit, Math.round(s / unit) * unit) : Math.max(min, s));
  const shots = [], texts = [], vos = [], fx = [], faces = [];
  const n = plan.beats.length;
  const fits = fitter(look.caption);
  const musicLed = !vo.some(Boolean); // no narrator: plain photos may flash by on the music
  // Captions are on screen one to three words at a time (never more than one line), each group up for its share of the line.
  const say = (line, t0, dur, min, more, alone = false) => {
    const gs = groupWords(line, fits), words = (gs.at(-1) ?? '').split(' ');
    // A line with one effect lands on its last word, so that word comes up alone ("pigs." yes, "am." no), if every group still gets its minimum.
    if (alone && words.length > 1 && words.at(-1).replace(/[^\p{L}\p{N}]/gu, '').length > 3 && dur >= min * (gs.length + 1)) gs.splice(-1, 1, words.slice(0, -1).join(' '), words.at(-1));
    for (const g of shareTime(gs, t0, dur, min)) texts.push({ role: 'caption', ...g, ...more });
  };
  let t = 0;
  plan.beats.forEach((beat, b) => {
    const v = vo[b] ?? null;
    const hook = b === 0 && n > 1, payoff = b === n - 1 && n > 1;
    const prev = plan.beats[b - 1], next = plan.beats[b + 1];
    // A line that ends on a dash is cut off: the next voice starts on the frame it stops, with no breath on either side.
    const cutsIn = v && prev && vo[b - 1] && CUT_OFF.test(prev.say), cutOff = v && next && vo[b + 1] && CUT_OFF.test(beat.say);
    const card = beat.card?.kind ? beat.card : null; // a drawn card instead of footage
    const first = card ? null : byId.get(beat.shots[0].item);
    const chat = first?.desc?.said_in_chat?.length ? chatLines(first.desc.said_in_chat, beat.say) : null; // alone in its beat (ownBeats)
    const quick = musicLed && !beat.text && !card && first.kind !== 'video' && first.origin !== 'screenshot'; // a plain photo with no words may flash by
    const montage = montageOf(beat, v);
    // The same chat as the beat before carries on in its shot (below): it was read there, so this line does not wait for it again.
    const again = chat && first.kind !== 'video' && !payoff && shots.at(-1)?.item === first.id && !shots.at(-1).hook;
    // Lines argued over one picture share its shot, so a one-word reply can be as short as it is spoken.
    const shared = !card && [prev, next].some(o => o && o.shots[0]?.item === beat.shots[0].item);
    // The least a picture needs: 1.6 s under a line or text, 1.2 s for a silent photo (pacing.md 4.4).
    const each = card ? 0 : quick ? FLASH_MIN : !montage && (v || beat.text || first.kind === 'video') ? SHOT_MIN : STILL_MIN;
    // What this beat shows to be read, and whether the voice waits for it: it does for a chat, and for a card or a required label that
    // is too long to glance at, when the line says something else. Text the line reads out needs only the line (and DWELL after it); a
    // card it reads still stays up its own reading time from the cut (least).
    const reading = [
      chat && !again && { text: chat.join(' '), need: chatNeed(chat), waits: true, said: !!v && quotes(beat.say, chat.join(' ')) },
      card?.text && { text: card.text, need: Math.max(1.5, readTime(card.text, { caps: true })), waits: !glanceable(card.text), least: true },
      beat.label && { text: beat.label, need: LABEL_AT + readTime(beat.label, { caps: true }) + LABEL_OFF, waits: look.labelRead === 'required' && !glanceable(beat.label) },
      beat.text && { text: beat.text, need: (hook ? 0 : look.textLead ?? 0.12) + readTime(beat.text) + 0.08 },
    ].filter(Boolean).map(x => ({ said: !!v && reads(beat.say, x.text), ...x }));
    let lead = v ? (b === 0 ? look.lead : cutsIn ? 0 : look.gap / 2) : 0; // a breath before the voice
    const heardLast = vos.at(-1) ? vos.at(-1).t0 + vos.at(-1).dur : -Infinity;
    if (v && payoff && !cutsIn) lead = Math.max(lead, heardLast + PRE_PAYOFF - t); // quiet before the payoff's line
    if (v) lead = Math.max(lead, ...reading.filter(x => x.waits && !x.said).map(x => x.need));
    const read = Math.max(0, ...reading.map(x => (x.said ? Math.max(lead + v.dur + DWELL, x.least ? x.need : 0) : x.need)));
    const pics = montage ? beat.shots.length * each : each;
    let dur;
    if (v) dur = Math.max(shared || cutOff ? 0.3 : pics, lead + v.dur + (cutOff ? -(look.overlap ?? 0) : look.gap / 2), read);
    else {
      const min = Math.max(pics, read);
      dur = snap(Math.max(beat.hold ?? 0, min), min);
      if ((card || chat) && !beat.text) dur = Math.max(min, Math.min(dur, read + 1)); // text alone on screen much longer than it takes to read gets re-read
    }
    const use = card ? [] : montage ? beat.shots : beat.shots.slice(0, Math.max(1, Math.floor(dur / each)));
    if (v) vos.push({ file: v.file, rate: v.rate, age: v.age, t0: t + lead, dur: v.dur, b, text: beat.say, who: beat.who ?? '' });
    // An effect's "at" counts from the start of the beat; -1 is its usual place: punch and freeze on the line's last word, the rest on the cut.
    const mine = (beat.effects ?? []).map(e => ({ ...e, T: t + Math.min(dur - 0.05, e.at >= 0 ? e.at : /punch|freeze/.test(e.kind) ? (v ? lead + Math.max(0, v.dur - 0.35) : dur * 0.5) : 0) }));
    want.push(...mine);
    const stop = mine.find(e => /freeze|punch/.test(e.kind))?.T; // where this beat stops: a funny face in it lands on that frame
    const held = mine.some(e => e.kind === 'freeze') ? look.freeze?.hold ?? 0.8 : 0; // a freeze holds one frame, so its shot needs that much less footage
    const color = cast[beat.who]?.color;
    const cues = (beat.sfx ?? []).filter(name => sfx[name]).map(picks.pick);
    // The hook line is the thumbnail, so it stays whole. A caption nobody reads aloud gets longer per group than a spoken one.
    if (beat.text && hook) texts.push({ role: 'hook', text: beat.text, t0: t, t1: t + dur - 0.08 });
    else if (beat.text) { const t0 = t + (look.textLead ?? 0.12); say(beat.text, t0, t + dur - 0.08 - t0, SILENT_MIN, { line: b }); }
    // A cut-off line's words leave on the frame the next speaker's arrive (the voices overlap by a few frames; two captions must not).
    else if (look.subtitles && v && beat.say) say(beat.say, t + lead, v.dur - (cutOff ? look.overlap ?? 0 : 0), 0.3, { line: b, ...(color ? { color } : {}) }, cues.length === 1 && !overload);
    if (v && cast[beat.who]?.image) {
      // A speaker who carries on (or comes straight back) stays on screen instead of sliding out and in again.
      const was = faces.at(-1), f = { who: beat.who, file: cast[beat.who].image, side: Object.keys(cast).indexOf(beat.who) % 2, t0: t + lead, t1: t + lead + v.dur };
      if (was?.who === f.who && f.t0 - was.t1 < 0.35) was.t1 = f.t1; else faces.push(f);
    }
    // One effect lands where the line lands (its end); several are spread through the beat.
    cues.forEach((name, k) => fx.push({ ...sfx[name], name, t: Math.max(0, !v ? t : cues.length === 1 ? t + lead + v.dur - 0.12 : t + (dur * (k + 0.6)) / cues.length) }));
    if (card) { shots.push({ kind: 'card', card, item: null, t0: t, dur, b, hook, payoff }); t += dur; return; }
    const its = use.map(s => byId.get(s.item));
    const lens = share(dur, its.map(it => (it.kind === 'video' ? Math.max(each, it.dur) : Infinity)));
    use.forEach((s, k) => {
      const it = its[k], each = lens[k];
      // The hook and the payoff play from the second they were pointed at; other shots show the middle of their moment.
      const before = shots.at(-1), same = before && !before.hook && before.item === it.id;
      // Several lines over one photo are one shot, so its slow zoom carries on instead of jumping back at every sentence.
      if (same && it.kind !== 'video' && !payoff) { before.dur += each; t += each; return; }
      // A chat is drawn as our own message thread (chatCard and chatThread in dress.mjs): no pixel of the screenshot, so no name, is shown or uploaded.
      if (chat) { shots.push({ kind: 'card', card: { kind: 'chat', text: '', lines: chat }, item: it.id, t0: t, dur: each, b, hook, payoff }); t += each; return; }
      // Lines in a row over one clip, pointed at the same second, keep rolling: the next carries on from the frame the last stopped on.
      // The payoff never rolls: it starts on the second it was pointed at.
      const rolls = same && it.kind === 'video' && !payoff && Math.abs(before.asked - s.start) < 0.05;
      let from = rolls ? before.start + before.dur : hook || payoff ? s.start : windowStart(it, s.start, each);
      // A funny face or a laugh near the asked second is put on screen, on the freeze or punch when the beat stops inside this shot. Never in the hook: it must not give the payoff away.
      const stops = stop >= t && stop < t + each, need = Math.max(0.1, each - (stops ? held : 0));
      if (it.kind === 'video' && !rolls && !hook) from = onMoment(it, s.start, from, need, stops ? stop - t : null);
      // A run of lines that would pass the clip's end is pulled back as a whole, so no second of the clip plays twice.
      const over = rolls ? from - Math.max(0, it.dur - each) : 0;
      for (let i = shots.length - 1; over > 0.01 && i >= 0 && shots[i].item === it.id && !shots[i].hook && Math.abs(shots[i].asked - s.start) < 0.05; i--) shots[i].start = Math.max(0, shots[i].start - over);
      shots.push({ item: it.id, kind: it.kind, src: it.file, clip: it.dur, hdr: !!it.hdr, matrix: it.matrix, still: it.frames?.[0]?.file, t0: t, dur: each, asked: s.start, start: it.kind === 'video' ? Math.max(0, Math.min(from, it.dur - need)) : 0, hook, payoff, b, ...(rolls ? { rolls } : {}), ...(stops && it.kind === 'video' ? { stops } : {}), ...(stops && held ? { held } : {}), ...(shared || cutOff ? { short: true } : {}), boxes: faceBoxes(it.faces), ...(it.kind === 'photo' ? { blur: blurRects(it) ?? [{ x: 0, y: 0, w: 1, h: 1 }] } : {}), ...((hook || payoff) && !v ? { vol: 1 } : {}) });
      t += each;
    });
  });
  // Whatever is left of an effect steps down as the next spoken line starts (to FX_DUCK, soundOf), so its tail sits under that line. (The overload style is left as it is.)
  if (!overload) for (const e of fx) { const nxt = vos.find(x => x.t0 > e.t + 0.05); if (nxt) e.duckAt = nxt.t0 - e.t; }
  const last = shots.at(-1), payoffAt = last.t0;
  // The last shot holds while the end card is read or the sound rings out, and at least POST_PAYOFF after the payoff's last word.
  const spoken = vos.at(-1)?.b === n - 1 ? vos.at(-1) : null, ends = spoken ? t - spoken.t0 - spoken.dur : Infinity;
  let tail = Math.max(plan.end_card ? Math.max(look.tail || 1.6, 0.1 + readTime(plan.end_card)) : look.outro, POST_PAYOFF - ends);
  // A reel under REEL.min: the payoff plays on, as long as its clip lasts past where it was pointed (it is never pulled back for this).
  tail += Math.min(more, last.kind === 'video' ? Math.max(0, byId.get(last.item).dur - last.start - last.dur - tail) : last.kind === 'photo' ? more : 0);
  if (plan.end_card) texts.push({ role: 'end', text: plan.end_card, t0: t + 0.1, t1: t + tail });
  last.dur += tail;
  if (last.kind === 'video') last.start = Math.max(0, Math.min(last.start, byId.get(last.item).dur - last.dur + (last.held ?? 0))); // the hold needs footage too (a freeze's hold does not)
  const heard = s => s.kind === 'video' && byId.get(s.item).hasAudio;
  // Music in the clip itself (decision 15): someone playing, a song in the room. Never two pieces of music at full level together.
  const tune = s => heard(s) && (byId.get(s.item).desc?.clip_music === 'live' || [...(byId.get(s.item).sounds ?? []), ...(byId.get(s.item).desc?.sounds ?? [])].some(x => x.label === 'music'));
  if (last.kind === 'video' && n > 1) {
    // The wind-up lines right before the payoff are timed backwards from it, so the clip rolls into the payoff on the frame the last line starts.
    let run = shots.length - 1;
    for (; run > 1 && shots[run - 1].item === last.item; run--) shots[run - 1].start = Math.max(0, shots[run].start - shots[run - 1].dur);
    // A payoff pointed past the clip's best moment shows only the aftermath (someone already lying there): it is pulled back to start a second before that moment ends.
    const it = byId.get(last.item), best = it.desc?.moments?.find(m => Math.abs(m.t0 - it.desc.best_start) < 0.6);
    const late = best ? shots[run].start - (best.t1 - 1) : 0;
    // Not when the writer pointed it at a funny face or a laugh: that is the moment, wherever the best one was.
    if (best && shots[run].start > best.t1 && !hitNear(it, shots[run].asked)) for (let i = run; i < shots.length; i++) shots[i].start = Math.max(0, shots[i].start - late);
    // A hook that teases the payoff clip stops before any of that starts.
    if (shots[0].item === last.item) shots[0].start = Math.max(0, Math.min(shots[0].start, shots[run].start - shots[0].dur));
    // A voiced payoff that plays on after the last word: the clip's own sound comes up as the voice stops, and the music steps back for it
    // (a clip with its own music always comes up).
    if (spoken && (tail >= 2 || tune(last)) && it.hasAudio) last.loudAt = Math.max(0, spoken.t0 + spoken.dur - last.t0);
  }
  // Every clip shot its own seconds (none shown twice, none looped), the best ones it can have; some cut into jump cuts.
  if (shots.some(s => s.kind === 'video')) shots.splice(0, shots.length, ...place(shots, byId, unit));
  // A quote beat (beat.quote, with no narrator over it): what is said in its seconds shows as subtitles, one to three words at a time on the
  // words' own seconds, a name as the black [bleep] bar; the beat's caption gives way to them. No words heard there: it keeps its caption.
  plan.beats.forEach((beat, b) => {
    if (!beat.quote || vo[b]) return;
    const mine = shots.filter(s => s.b === b && s.kind === 'video');
    const ws = mine.flatMap(s => heardWords(byId.get(s.item)).filter(w => w.t0 >= s.start - 0.05 && w.t0 < s.start + s.dur - 0.1)
      .map(w => ({ ...w, t0: s.t0 + Math.max(0, w.t0 - s.start), t1: s.t0 + Math.min(s.dur, w.t1 - s.start), end: s.t0 + s.dur })));
    if (!ws.length) return;
    mine.forEach(s => { s.quote = true; });
    for (let i = texts.length - 1; i >= 0; i--) if (texts[i].line === b && texts[i].role === 'caption') texts.splice(i, 1);
    const groups = [];
    for (const w of ws) {
      const g = groups.at(-1), text = g && `${g.text} ${w.w}`;
      if (g && g.n < 3 && w.t0 - g.t1 < 0.35 && w.end === g.end && !/[.,!?;:…]$/.test(g.text) && fits(text)) Object.assign(g, { text, t1: w.t1, n: g.n + 1 });
      else groups.push({ text: w.w, t0: w.t0, t1: w.t1, end: w.end, n: 1 });
    }
    groups.forEach((g, i) => texts.push({ role: 'caption', text: g.text, t0: +g.t0.toFixed(3), t1: +Math.min(g.end, Math.max(g.t0 + 0.3, Math.min(groups[i + 1]?.t0 ?? Infinity, g.t1 + 0.6))).toFixed(3), line: b, spoken: true }));
  });
  t += tail;
  // Sound staging. Music ducks under a silent hook clip's own sound (its own music too: that is the point of the clip), and stops dead for
  // about a second when the payoff starts. A payoff with its own music has the bed fade out under it instead; a clip with music anywhere
  // else (under the narrator, or in the middle) plays at 0.1 under the bed.
  const music = [], silentHook = s => s.hook && !vo[0];
  if (n > 1 && !vo[0] && heard(shots[0])) music.push({ t0: 0, t1: shots[0].dur, gain: 0.3 });
  if (n > 1 && tune(last)) music.push({ t0: payoffAt, t1: t, gain: 0, fade: 1 });
  else {
    if (look.musicStop && n > 1 && heard(last)) music.push({ t0: payoffAt, t1: payoffAt + snap(1, 0.8), gain: 0 });
    if (last.loudAt != null) music.push({ t0: last.t0 + last.loudAt, t1: t, gain: 0.4 });
  }
  // Talk in a clip with no narrator over it is levelled (levelOf), and the bed steps down under it (talk: to 0.3, to 0.12 under a quote),
  // so the music is never louder than what someone says. A clip with music in it that someone talks over keeps its level for the same
  // reason (before, a music label put it at 0.1 under the bed, talk and all).
  const talk = [];
  for (const s of shots) {
    if (!heard(s) || vos.some(v => v.t0 < s.t0 + s.dur && v.t0 + v.dur > s.t0)) continue;
    const it = byId.get(s.item), said = speechIn(s, it);
    if (!said.length) continue;
    s.said = said;
    s.vol = levelOf(it, s, said) ?? Math.max(s.vol ?? look.clipVol, look.clipVol);
    talk.push(...said.map(x => ({ ...x, gain: s.quote ? 0.12 : 0.3 })));
  }
  for (const s of shots) if (tune(s) && !s.said && !(s === last && n > 1) && !silentHook(s)) s.vol = Math.min(s.vol ?? look.clipVol, 0.1);
  const rise = riserFor(shots, byId, riser);
  // Overload: on top of the written cues, an effect about every 1.1 s (0.8 to 1.4, from a start of 0.3 to 0.9, all by the seed), never
  // within 0.35 s of a written cue, dealt from a shuffled deck of the free effects (those the written cues did not play first): none twice in a
  // row, none again before the deck runs out. At 0.28, quiet enough that the voice stays on top.
  if (overload && picks.free.length) {
    const shuffled = a => a.map(n => [rnd(), n]).sort((p, q) => p[0] - q[0]).map(p => p[1]);
    let deck = [...shuffled(picks.free.filter(n => !picks.used.has(n))), ...shuffled(picks.free.filter(n => picks.used.has(n)))], last = null;
    for (let x = 0.3 + 0.6 * rnd(); x < t - 0.6; x += 0.8 + 0.6 * rnd()) {
      if (fx.some(e => Math.abs(e.t - x) < 0.35)) continue;
      if (!deck.length) deck = shuffled(picks.free);
      if (deck[0] === last && deck.length > 1) deck.push(deck.shift());
      const name = (last = deck.shift());
      fx.push({ ...sfx[name], name, t: +x.toFixed(3), vol: (sfx[name].vol ?? 1) * 0.28 });
    }
  }
  // Each effect goes to the shot on screen at its time, timed from that shot's start. A freeze stays inside its clip's footage, off its
  // last three frames (a hand on the stop button): timed on the line's last word it could outlast the clip and hold that blur.
  for (const e of want) {
    const s = shots.find(x => e.T >= x.t0 - 1e-6 && e.T < x.t0 + x.dur) ?? last, end = e.kind === 'freeze' && s.kind === 'video' ? s.clip - s.start - 3 / FPS : Infinity;
    (s.effects ??= []).push({ kind: e.kind, at: +Math.min(e.T - s.t0, end).toFixed(3) });
  }
  // Nothing sits still for long: a shot (not the payoff, not a card) longer than look.still seconds gets hard punch-ins spread through it,
  // so the picture moves on even when the sentence does not.
  const still = look.still ?? 3.2;
  for (const s of shots) if (s !== last && s.kind !== 'card' && s.dur > still) for (let k = 1, n = Math.ceil(s.dur / still) - 1; k <= n; k++) (s.effects ??= []).push({ kind: 'punch', at: +((s.dur * k) / (n + 1)).toFixed(3), hard: true });
  return { total: +t.toFixed(3), shots, texts, vos, fx, faces, music, talk, riser: rise, musicLed };
}

// Where the cut and the render spent their time (ms, wall) and what they ran on, for the report (render_steps) and deploy/bench-render.mjs:
// pieces, stills, cards, sprites, levels (each line's level), graph (the main ffmpeg), loudness (the pass after it), the encoder,
// x264_fallbacks: pieces the hardware encoder refused and the software one cut instead; with RUSHES_AUDIO_PASS audio (the sound's own pass,
// beside the rest), mix_waited (how long the picture then waited for it) and mux (the two copied together).
export const renderSteps = {};
const since = t0 => Math.round(performance.now() - t0);

// What the phone would do before uploading: cut just the seconds that are used, at most 1080 wide.
// RUSHES_NOCUT (on unless 0): a clip shot whose piece nothing works on is not cut. The render reads its seconds straight from the source
// (input seeking, the same window) through the cut's own filters, so there is one lossy encode fewer and no piece to write and read back.
// Still cut as before: a clip from an HDR or HLG source (its conversion would move into the render's single thread and save nothing), a shot
// keep(s) says censor.mjs works on (a hand pixelated or a name muted on the piece itself), and a clip too short for its slot. If the render from the sources fails, render() cuts those shots and renders again.
export async function cut(tl, dir, keep = () => false) {
  await mkdir(dir, { recursive: true });
  const venc = encoder(), t0 = performance.now();
  renderSteps.x264_fallbacks = 0;
  tl.pieces = dir;
  await pool(tl.shots, 4, async (s, i) => {
    if (s.kind === 'card') { s.bytes = 0; return; } // drawn on the server, nothing to upload
    if (s.kind === 'video' && await direct(s, keep)) return;
    await cutShot(s, i, dir, venc);
  });
  renderSteps.pieces_ms = since(t0);
  return tl.shots.reduce((n, s) => n + s.bytes, 0); // upload size
}

// The cut's filters: at most 1080 x 1920, even sides, limited range, 30 frames a second (sdr: the HDR conversion's options for scale).
// RUSHES_FPS_FIRST (on unless 0): the frames fps drops (half of a 60 fps clip) are dropped before the scale instead of after it, so they
// are never scaled or converted. fps goes by timestamps alone and scale keeps them, so the same frames (test.mjs). Under 30 frames a second
// fps repeats frames instead, and each copy is then scaled again, so a clip read from its source (whose probe gives its average rate) of
// 30 or fewer (or none known) keeps the old order. A piece is cut with no probe (one cost about 30 ms here), so fps goes first: CPU of one
// 4K HLG cut 14-29% less at 60 fps, the same at 30, 6% more at 24 (README, "Speed switches").
export const cutFilters = (sdr = '', rate = Infinity) => {
  const scale = `scale='min(${W},iw)':'min(${H},ih)':force_original_aspect_ratio=decrease:force_divisible_by=2:out_range=tv${sdr}`;
  return process.env.RUSHES_FPS_FIRST !== '0' && rate > FPS ? `fps=${FPS},${scale},format=yuv420p` : `${scale},fps=${FPS},format=yuv420p`;
};
// A probed video stream's average frame rate (0 when it has none).
const rateOf = v => { const [a, b] = String(v?.avg_frame_rate).split('/').map(Number); return a / b || 0; };
// The size cutFilters gives a w x h picture (upright), by ffmpeg's own rounding (scale's force_original_aspect_ratio=decrease with
// force_divisible_by=2), so a shot read from its source is laid out, and its faces placed, exactly as its piece would be.
const rescale = (a, b, c) => Math.round((a * b) / c);
export function cutSize(w, h) {
  let ow = Math.min(W, w), oh = Math.min(H, h);
  const tw = rescale(oh, w, h * 2) * 2, th = rescale(ow, h, w * 2) * 2;
  ow = Math.min(tw, ow); oh = Math.min(th, oh);
  return [Math.floor(ow / 2) * 2, Math.floor(oh / 2) * 2];
}
const takeOf = s => Math.min(s.dur + 0.25, (s.clip || Infinity) - s.start); // never past the end of the picture
// A clip shot read straight from its source (RUSHES_NOCUT): what the cut's probe of its piece would have said, from a probe of the source.
// false when it must be cut after all (see cut), or its source has non-square pixels or cannot be probed here.
export async function direct(s, keep = () => false, see = probe) {
  const take = takeOf(s);
  if (process.env.RUSHES_NOCUT === '0' || s.hdr || keep(s) || take < s.dur - 0.2) return false;
  const p = await see(s.src).catch(() => null), v = p?.streams.find(x => x.codec_type === 'video');
  if (!v?.width || !v.height || (v.sample_aspect_ratio && !['1:1', '0:1', 'N/A'].includes(v.sample_aspect_ratio))) return false;
  const turned = Math.abs(Number(v.side_data_list?.find(d => d.rotation != null)?.rotation ?? v.tags?.rotate ?? 0)) % 180 === 90;
  [s.w, s.h] = cutSize(turned ? v.height : v.width, turned ? v.width : v.height);
  s.direct = { take, rate: rateOf(v) };
  s.len = take; // how long the picture lasts
  s.hasAudio = p.streams.some(x => x.codec_type === 'audio');
  s.bytes = 0;
  s.faces = screenBoxes(s.boxes ?? [], s.w, s.h, s.start, s.start + s.dur);
  return true;
}
// A shot's video as ffmpeg inputs, and what its chain starts with: its piece, or its window of the source and the cut's filters.
const inputOf = s => (s.direct ? ['-ss', s.start.toFixed(3), '-t', s.direct.take.toFixed(3), '-i', s.src] : ['-i', s.piece]);
const headOf = s => (s.direct ? `${cutFilters('', s.direct.rate)},` : '');

// One shot's piece, as the phone would cut it.
async function cutShot(s, i, dir, venc = encoder()) {
  if (s.kind === 'video') {
    s.piece = path.join(dir, `p${pad(i)}.mp4`);
    // Never cut past the end of the picture: a clip whose sound runs on longer would become a piece that ends on a frozen frame.
    const take = takeOf(s);
    const run = (enc, sdr) => ffmpeg(['-ss', s.start.toFixed(3), '-t', take.toFixed(3), '-i', s.src,
      '-vf', cutFilters(sdr),
      ...enc, '-c:a', 'aac', '-b:a', '128k', '-ac', '2', '-ar', '48000', s.piece]);
    // Phones record HDR by default and the reel is ordinary SDR video: convert here, or the clip looks washed out.
    const cutWith = enc => run(enc, s.hdr ? ':out_color_matrix=bt709:out_primaries=bt709:out_transfer=bt709' : '')
      .catch(e => { if (!s.hdr) throw e; return run(enc, ''); }); // an older ffmpeg cannot convert HDR: keep the clip as it is
    try {
      // A hardware encoder that is busy or missing must not turn clips into stills: try the plain software one first.
      await cutWith(venc).catch(e => { if (venc === X264) throw e; renderSteps.x264_fallbacks++; return cutWith(X264); });
    } catch (e) {
      // A damaged clip that cannot be cut is shown as a still of its first frame, so one bad file never costs the whole reel.
      if (!s.still) throw e;
      console.error(`could not cut ${path.basename(s.src)} (${e.message.split('\n')[0].slice(0, 100)}): showing a still frame of it instead`);
      s.kind = 'photo'; s.src = s.still;
    }
  }
  if (s.kind === 'photo') {
    s.piece = path.join(dir, `p${pad(i)}.jpg`);
    await still(s.src, `scale='min(1920,iw)':'min(1920,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2${blurOf(s.blur)}`, s.piece, 3);
  }
  const p = await probe(s.piece);
  const v = p.streams.find(x => x.codec_type === 'video');
  s.w = v.width; s.h = v.height;
  s.len = Number(v.duration) || Number(p.format.duration) || 0; // how long the picture lasts
  s.hasAudio = p.streams.some(x => x.codec_type === 'audio');
  s.bytes = Number(p.format.size) || 0;
  s.faces = screenBoxes(s.boxes ?? [], s.w, s.h, s.start, s.start + s.dur);
}

// Private names in a picture (blurRects in ingest.mjs: 0..1 boxes of the upright photo) are blurred on the piece itself, so nothing
// after the cut ever has them. A wide gaussian blur: big type turns to smears, and a small box averages out to one flat colour.
export const blurOf = rects => (rects ?? []).map(({ x, y, w, h }, i) => {
  const f = v => Math.max(0, Math.min(1, v)).toFixed(4);
  return `,split[na${i}][nb${i}];[nb${i}]crop=iw*${f(w)}:ih*${f(h)}:iw*${f(x)}:ih*${f(y)},gblur=sigma=40:steps=3[nk${i}];[na${i}][nk${i}]overlay=main_w*${f(x)}:main_h*${f(y)}`;
}).join('');

// Close enough to 9:16 that cropping loses little: fill the frame.
// Anything else (landscape, 3:4 photos, tall screenshots) is shown whole over a blurred copy of itself.
// (Phone screenshots are a little taller than 9:16; filling the frame costs them only the status bar and the tab bar.)
const fills = (w, h) => { const r = w / h, target = W / H; return r > target * 0.8 && r < target * 1.2; };
// A landscape picture shown whole is a thin strip on a phone, so it is enlarged 1.3 times and loses a little of each side.
// A strip wider than 2.5:1 (a cropped chat, a banner) is mostly words that must keep their first letters: it fills the width exactly.
const widen = (w, h) => (w / h >= 2.5 ? 1 : 1.3);

// Face boxes on an item (0..1 of the upright picture, optionally with the second t they were seen at) as pixels on the reel's
// frame, laid out the same way as the picture itself (see layout below). Boxes seen outside the seconds the shot plays are left out.
export function screenBoxes(boxes, w, h, from = 0, to = Infinity) {
  let k, ox, oy;
  if (fills(w, h)) { k = Math.max(W / w, H / h); ox = (w * k - W) / 2; oy = (h * k - H) / 2; }
  else if (w / h >= 1.2) { k = (W * widen(w, h)) / w; ox = (w * k - W) / 2; oy = -(H - h * k) / 2; }
  else { k = Math.min(W / w, H / h); ox = -(W - w * k) / 2; oy = -(H - h * k) / 2; }
  return boxes.filter(b => b.t == null || (b.t >= from - 0.5 && b.t <= to + 0.5)).map(b => ({ x: b.x * w * k - ox, y: b.y * h * k - oy, w: b.w * w * k, h: b.h * h * k, ...(b.t != null ? { t: b.t } : {}) }));
}

// SHOT EFFECTS the writer may ask for, as ffmpeg filters on one shot (times in seconds from the shot's start). A look.gradeOf grade may
// add these and one more, { kind: 'grey', at, amount, in }: the colour drains from `at` to the shot's end over `in` frames (9), OUT.
// A freeze may carry its own hold in seconds (Infinity: to the shot's end, as under an end screen).
export const EFFECTS = ['punch', 'freeze', 'shake', 'flash', 'slowmo'];
const SHAKE = 0.45, FLASH = 0.3, RAMP = 0.16; // seconds a shake and a flash last, and how long a punch takes to arrive
// The one change of speed a shot may have: a freeze holds the frame at `at` for look.freeze.hold seconds, slowmo plays on from `at`
// at half speed. Written as a map from the piece's own time T to the reel's: later frames move later and fps fills the gap.
function warpOf(s, look) {
  const w = s.effects?.find(e => e.kind === 'freeze' || e.kind === 'slowmo');
  if (!w) return null;
  const a = +Math.max(0.05, Math.min(w.at, s.dur - 0.15)).toFixed(3), hold = +Math.min(w.hold ?? look.freeze?.hold ?? 0.8, s.dur).toFixed(3);
  return { kind: w.kind, a, hold, expr: w.kind === 'freeze' ? `if(lt(T,${a}),T,T+${hold})` : `if(lt(T,${a}),T,${a}+(T-${a})*2)` };
}
// The ground of a card (look.cardUnder) and a grade's blur: true: the picture at a tenth of its size blurred (sigma 30 at full size),
// then darkened to 45 % (contrast 0.45 about the middle, brightness down by half the rest: v * 0.45, as the dim tint does), design.md 2.4,
// and its colour taken down as far, so a dark ground does not turn orange.
const BLUR = `scale=108:192:force_original_aspect_ratio=increase:out_color_matrix=bt709:out_range=tv,crop=108:192,format=yuv420p,gblur=sigma=3,scale=${W}:${H},eq=contrast=0.45:brightness=-0.275:saturation=0.45`;
// A shot's grade: look.gradeOf(shot, tl) when the style has one (null: none; it may grade a card, or the footage before the payoff and
// not the payoff), else look.grade on every shot that is not a card (a card is drawn the way the style wants it).
const gradeOf = (s, tl, look) => (look.gradeOf ? look.gradeOf(s, tl) ?? null : s.kind !== 'card' ? look.grade ?? null : null);
// RUSHES_FAST_GRADE=1 (off unless 1): colorbalance works in RGB, so each graded frame is converted to RGB and back inside the picture's
// graph (about 2 ms a frame here). This puts a lutyuv in its place that moves Y, U and V by colorbalance's own mean shift, measured on
// the frames of two reels (2 fps; the RGB round trip alone takes Y down 1.6). It cannot follow a tint that lives only in the shadows or
// the highlights (nature, the true-crime archive look), so it is a trial for the eye, off by default. A genre's colorbalance not listed
// here is left as it is.
const FAST_GRADE = {
  'colorbalance=rs=0.03:gs=0.01:bs=-0.06:rm=0.03:bm=-0.04:rh=0.02:bh=-0.03': 'lutyuv=y=val-1:u=val-3:v=val+2', // timecards
  'colorbalance=rs=0.025:bs=-0.03:rm=0.025:gm=0.005:bm=-0.025:rh=0.015:bh=-0.015': 'lutyuv=y=val-1:u=val-2:v=val+1', // reality
  'colorbalance=rh=0.04:bh=-0.04:rs=0.02:bs=-0.02': 'lutyuv=y=val-1:u=val-3:v=val+2', // nature
  'colorbalance=rs=-0.03:bs=0.04:rm=-0.02:bm=0.03': 'lutyuv=y=val-2:u=val+1:v=val-1', // true crime's archive
};
export const fastGrade = filter => (process.env.RUSHES_FAST_GRADE === '1' ? filter.replace(/colorbalance=[^,]*/g, cb => FAST_GRADE[cb] ?? cb) : filter);
// Where a shot's punches zoom to (0..1 of the frame): the punch's own point, else the biggest face on screen at the moment of the punch
// the writer asked for (not a pace punch-in), else the middle. How far one zooms in: 0.12 for a pace punch-in, else the genre's (0.25).
function aimOf(s, ps) {
  const p0 = ps.find(e => !e.hard) ?? ps[0], seen = p0 ? facesAt(s, p0.at, p0.at + 0.3) : [];
  const face = [...(seen.length ? seen : s.faces ?? [])].sort((a, b) => b.w * b.h - a.w * a.h)[0], aim = ps.find(e => e.x != null);
  return aim ? [aim.x, aim.y] : face ? [(face.x + face.w / 2) / W, (face.y + face.h / 2) / H] : [0.5, 0.5];
}
const zoomOf = (e, look) => e.zoom ?? (e.hard ? 0.12 : look.punch?.zoom ?? 0.25);
// A shot's faces where the viewer sees them: after a punch the picture is zoomed in on its aim (finish), so a face is that much bigger
// and nearer the aim; a photo's faces are there both before and after. Texts are placed off these (drawAndRun). ponytail: a shake's
// jitter, a still's slow zoom and a freeze's shift in time are left to the 24 px a text keeps off a face.
export function framed(s, look) {
  const ps = (s.effects ?? []).filter(e => e.kind === 'punch');
  if (!ps.length || !s.faces?.length) return s.faces ?? [];
  const [px, py] = aimOf(s, ps), clip = (v, hi) => Math.max(0, Math.min(hi, v));
  const at = (f, t) => { // the box at t seconds into the shot
    const z = 1 + ps.filter(e => e.at <= t).reduce((n, e) => n + zoomOf(e, look), 0), X = clip(px * W - W / z / 2, W - W / z), Y = clip(py * H - H / z / 2, H - H / z);
    return z === 1 ? f : { ...f, x: (f.x - X) * z, y: (f.y - Y) * z, w: f.w * z, h: f.h * z };
  };
  return s.faces.flatMap(f => (s.kind !== 'video' || f.t == null ? [f, ...ps.map(e => at(f, e.at))] : [at(f, f.t - s.start + 0.3)]));
}

// Everything else, drawn on the finished shot: punches and shakes as one zoom (toward the punch's point, the biggest face, or the
// middle), flashes, the grey of a freeze or a grey effect, the shot's grade (s.grade), and grain on a drawn card (look.cardGrain, 4).
function finish(s, look) {
  const fx = s.effects ?? [], t = 'it', at = e => +Math.max(0, e.at).toFixed(3), out = [];
  const ps = fx.filter(e => e.kind === 'punch'), sh = fx.filter(e => e.kind === 'shake'), fl = fx.filter(e => e.kind === 'flash');
  if (ps.length || sh.length) {
    const ease = e => (e.hard ? `gte(${t},${at(e)})` : `(1-pow(1-clip((${t}-${at(e)})/${RAMP},0,1),3))`);
    const env = e => `clip(1-(${t}-${at(e)})/${SHAKE},0,1)*gte(${t},${at(e)})`;
    const [px, py] = aimOf(s, ps);
    const z = ['1', ...ps.map(e => `${zoomOf(e, look)}*${ease(e)}`), ...sh.map(e => `0.06*${env(e)}`)].join('+');
    const pull = ps.length ? `min(1,${ps.map(ease).join('+')})` : '0', shake = sh.length ? `(${sh.map(env).join('+')})` : '0';
    const x = `max(0,min(iw-iw/zoom,(0.5+${(px - 0.5).toFixed(3)}*${pull})*iw-iw/zoom/2+iw*0.022*${shake}*sin(${t}*71)))`;
    const y = `max(0,min(ih-ih/zoom,(0.5+${(py - 0.5).toFixed(3)}*${pull})*ih-ih/zoom/2+ih*0.012*${shake}*cos(${t}*53)))`;
    out.push(`zoompan=z='${z}':x='${x}':y='${y}':d=1:s=${W}x${H}:fps=${FPS}`);
  }
  if (fl.length) { const e = `min(1,${fl.map(f => `pow(clip(1-(t-${at(f)})/${FLASH},0,1),2)*gte(t,${at(f)})`).join('+')})`; out.push(`eq=brightness='0.85*${e}':saturation='1-${e}':eval=frame`); } // decays fast, then softly
  const w = warpOf(s, look);
  if (w?.kind === 'freeze' && (look.freeze?.grey ?? true)) out.push(`hue=s=0:enable='between(t,${w.a},${(w.a + w.hold).toFixed(3)})'`);
  for (const e of fx.filter(e => e.kind === 'grey')) out.push(`eq=saturation='1-${e.amount ?? 1}*${ramp(at(e), (e.in ?? 9) / FPS)}':eval=frame:enable='gte(t,${at(e)})'`);
  const g = s.grade;
  if (g) {
    const eq = ['saturation', 'contrast', 'brightness', 'gamma'].filter(k => g[k] != null).map(k => `${k}=${g[k]}`).join(':');
    if (eq) out.push(`eq=${eq}`);
    if (g.vignette) out.push(`vignette=angle=${g.vignette === true ? 'PI/4' : g.vignette}`);
    if (g.bars) out.push(`drawbox=x=0:y=0:w=iw:h=${g.bars}:color=black:t=fill,drawbox=x=0:y=ih-${g.bars}:w=iw:h=${g.bars}:color=black:t=fill`);
    if (g.filter) out.push(fastGrade(g.filter));
    if (g.blur) out.push(BLUR);
  }
  if (s.kind === 'card' && (look.cardGrain ?? 4) > 0) out.push(`noise=alls=${look.cardGrain ?? 4}:allf=t`); // the grain footage has, so a drawn card is not flat
  return out.map(f => `,${f}`).join('');
}

// An eased ramp from 0 at `a` seconds to 1 `d` seconds later, as an ffmpeg expression in t: OUT is ease-out quart, IN is close to x^1.7.
const ramp = (a, d, curve = 'out') => (d > 0 ? (curve === 'out' ? `(1-pow(1-clip((t-${a})/${+d.toFixed(4)},0,1),4))` : `pow(clip((t-${a})/${+d.toFixed(4)},0,1),1.7)`) : `gte(t,${a})`);
// FULL-SCREEN TINTS (tint() in lib/dress.mjs) as filters on the joined picture, so they sit under every layer and cost no full-frame PNGs.
// A flash is three frames of a filled box; dim mixes towards black (contrast 1-k with brightness -k/2 is v(1-k), and saturation 1-k
// takes the colour down with it); grey drains the colour; vignette widens ffmpeg's lens angle. Each is off outside its own window.
export function tintFilters(tints, total) {
  const sec = v => +v.toFixed(4);
  return tints.flatMap(tn => {
    const a = Math.max(0, tn.t0), d = Math.min(tn.t1 ?? Infinity, total);
    if (!(d > a)) return [];
    if (tn.tint === 'flash') {
      const n = Math.round(a * FPS), k = Math.min(0.45, tn.amount ?? 0.45) / 0.45;
      return [0.45, 0.2, 0.08].map((v, i) => `drawbox=x=0:y=0:w=iw:h=ih:color=${tn.color ?? 'white'}@${+(v * k).toFixed(3)}:t=fill:enable='between(t,${sec((n + i - 0.5) / FPS)},${sec((n + i + 0.5) / FPS)})'`);
    }
    const up = (tn.in ?? 0) / FPS, down = (tn.out ?? 0) / FPS;
    const e = `${tn.amount}*${ramp(sec(a), up)}*(1-${ramp(sec(d - down), down, 'in')})`, on = `eval=frame:enable='between(t,${sec(a)},${sec(d)})'`;
    if (tn.tint === 'dim') return [`eq=contrast='1-${e}':brightness='-0.5*${e}':saturation='1-${e}':${on}`];
    if (tn.tint === 'grey') return [`eq=saturation='1-${e}':${on}`];
    if (tn.tint === 'vignette') return [`vignette=angle='${e}*PI/2':${on}`];
    return [];
  });
}

function layout(src, tag, w, h, ow, oh) {
  if (fills(w, h)) return `${src}scale=${ow}:${oh}:force_original_aspect_ratio=increase,crop=${ow}:${oh}[lay${tag}]`;
  const bw = Math.round(ow / 20) * 2, bh = Math.round(oh / 20) * 2;
  const fg = w / h >= 1.2 ? `scale=${Math.round((ow * widen(w, h)) / 2) * 2}:-2,crop=${ow}:ih`
    : `scale=${ow}:${oh}:force_original_aspect_ratio=decrease:force_divisible_by=2`;
  return `${src}split[a${tag}][b${tag}];`
    + `[a${tag}]scale=${bw}:${bh}:force_original_aspect_ratio=increase,crop=${bw}:${bh},gblur=sigma=5,scale=${ow}:${oh},eq=brightness=-0.1[bg${tag}];`
    + `[b${tag}]${fg}[fg${tag}];`
    + `[bg${tag}][fg${tag}]overlay=(W-w)/2:(H-h)/2[lay${tag}]`;
}

// The two filter lines that put a sprite (a PNG sequence, input k) on the video from t0 to t1, moved to whole frames.
// Its moving frames play once, the frame at rest is repeated until t1, then any exit frames play.
// The first frame a sprite shows on, and the frame its exit frames start on.
const framesOf = ({ t0, t1 }) => { const n0 = Math.round(t0 * FPS); return [n0, Math.max(n0 + 1, Math.round(t1 * FPS))]; };
// part: the first frame of the part of the reel this graph makes (RUSHES_CHUNKS); a sprite that started before it starts that many frames in.
// RUSHES_SPRITE_YUVA (on unless 0): a sprite's drawn frames are converted to the overlay's own format (yuva420p) as they are read, instead
// of kept as rgba, which overlay then converted again on every frame the sprite is held or looped. The same frames (test.mjs), except
// under a fade: the conversion turns alpha 128-254 into one more, so fading before or after it differs by 1 in some pixels of a frame
// shown part faded. A fade of a frame or more (nature's 0.18 s) shows such frames and keeps rgba; one shorter (0.02, 0.03 s) shows none.
function overlay(sp, k, from, to, { x, y, t0, t1, fadeOut = 0 }, part = 0) {
  const [n0, n1] = framesOf({ t0, t1 });
  const at = n => (n / FPS).toFixed(4), hold = Math.max(0, n1 - n0 - sp.intro - 1);
  const fade = fadeOut > 0 ? `,fade=t=out:st=${at(Math.max(n0, n1 - fadeOut * FPS))}:d=${fadeOut}:alpha=1` : '';
  const fmt = process.env.RUSHES_SPRITE_YUVA === '0' || fadeOut * FPS >= 1 ? 'rgba' : 'yuva420p';
  return [
    // The frame at rest is held without the loop filter: ffmpeg 9's loop repeats the frame before `start`, which held every caption on a blurred moving frame.
    // With nothing after it, tpad repeats the last frame; with exit frames after it, they are moved later and fps fills the gap with the frame at rest.
    // One spare frame past the window (never shown): a sprite that ended on the reel's last frame was dropped from it, so a looping reel flashed bare.
    `[${k}:v]format=${fmt},${sp.cycle ? `loop=loop=${Math.ceil((n1 - n0) / sp.cycle)}:size=${sp.cycle}:start=0,trim=end_frame=${n1 - n0}` : sp.exit ? `setpts='if(lte(N,${sp.intro}),N,N+${hold})/${FPS}/TB',fps=${FPS}` : `tpad=stop_mode=clone:stop=${hold}`},tpad=stop_mode=clone:stop=1,setpts=(N+${n0})/${FPS}/TB${fade}${part > n0 ? `,trim=start_frame=${part - n0}` : ''}[s${to}]`,
    `[${from}][s${to}]overlay=${x}:${y}:eof_action=pass:enable='between(t,${at(n0 - 0.5)},${at(n1 + sp.exit - 0.5)})'[${to}]`,
  ];
}

// A clip shot's input: its piece or its window of the source (see cut). Never looped: a clip that played again from its start showed
// its seconds twice (a 1.2 s clip three times under a 3.75 s hook). The timeline gives a clip no longer slot than it has seconds (place);
// a few frames short, tpad holds its last one.
const shotIn = s => inputOf(s);
const hears = (s, look) => s.hasAudio && (s.vol ?? look.clipVol) > 0;
// A clip shot's own sound, from input k, as one filter chain ending in [ca<i>]. last: the reel's last shot, whose sound fades out slowly.
// The clip's sound follows its picture through a freeze (silent while it holds) or a slowmo (half speed, an octave down).
function clipSound(s, i, k, look, last) {
  const sec = x => x.toFixed(3), warp = warpOf(s, look);
  const bend = !warp ? '' : `asplit[wa${i}][wb${i}];[wa${i}]atrim=end=${warp.a},afade=t=out:st=${sec(Math.max(0, warp.a - 0.03))}:d=0.03[wc${i}];[wb${i}]atrim=start=${warp.a},asetpts=PTS-STARTPTS,${warp.kind === 'freeze' ? `adelay=${Math.round(warp.hold * 1000)}:all=1` : 'asetrate=24000,aresample=48000'}[wd${i}];[wc${i}][wd${i}]concat=n=2:v=0:a=1,atrim=duration=${sec(s.dur)},`;
  return `[${k}:a]${s.direct ? 'aformat=sample_rates=48000:channel_layouts=stereo,' : ''}atrim=duration=${sec(s.dur)},asetpts=PTS-STARTPTS,${bend}afade=t=in:d=0.06,afade=t=out:st=${sec(Math.max(0, s.dur - (last ? 1.2 : 0.08)))}:d=${last ? 1.2 : 0.08},volume=${s.loudAt != null ? `eval=frame:volume='${look.clipVol}+${((s.vol ?? 1) - look.clipVol).toFixed(3)}*clip((t-${sec(s.loudAt)})/0.25,0,1)'` : s.vol ?? look.clipVol},aformat=channel_layouts=stereo,adelay=${Math.round(s.t0 * 1000)}:all=1[ca${i}]`;
}

// Cloned voices come back at very different levels, so each line is brought to the same average level first: the gain for each.
// Up to +16 dB: some Fish voices arrive at -34 dB mean after the trim (measured), and +10 left them 2 dB under the rest.
async function levelsOf(tl) {
  const t0 = performance.now();
  const lift = await Promise.all(tl.vos.map(async v => {
    const db = await loudness(v.file).catch(() => NaN);
    return Number.isFinite(db) ? 10 ** (Math.max(-12, Math.min(16, VOICE_DB - db)) / 20) : 1;
  }));
  renderSteps.levels_ms = since(t0);
  return lift;
}
// EFFECTS AT ONE LEVEL (2026-12-08, Konrad: "normalize the volume for everything"). The effects are meme mp3s, recordings and synth recipes
// whose loudest moments lay 40 dB apart, so each file is measured once (fxLevels in lib/sounds.mjs) and given the gain that puts its loudest
// 400 ms FX_OVER dB over the narrator's line level (VOICE_DB times the look's voVol: about his own loudest words) or, with no narrator, over
// the bed's (-16 LUFS times bedVol); never so much that its true peak passes -1 dBTP (a short click is held by its peak). An effect's vol and
// the look's fxVol stay trims on top. Called once by rushes.mjs before the render, so the report and the Studio's timeline show the level
// played. A bleep keeps its own: it is a tone made at the level of the talk it covers (lib/censor.mjs).
export const FX_OVER = 3, FX_DUCK = 0.4; // FX_DUCK: an effect's level under the next line (-8 dB), see soundOf
export const fxGain = (m, target) => (Number.isFinite(m?.lufs) && Number.isFinite(m?.peak) ? +(10 ** (Math.min(target - m.lufs, -1 - m.peak) / 20)).toFixed(4) : 1);
export const fxDuck = at => `volume=eval=frame:volume='1-${(1 - FX_DUCK).toFixed(2)}*clip((t-${at.toFixed(3)})/0.25,0,1)'`;
export async function levelFx(tl, look, cache) {
  const ref = tl.vos.length ? VOICE_DB + 20 * Math.log10(look.voVol ?? 1) : -16 + 20 * Math.log10(look.bedVol ?? 1);
  const all = [...(tl.fx ?? []).filter(e => e.file && e.name !== 'bleep'), ...(tl.riser ? [tl.riser] : [])];
  const level = await fxLevels(all.map(e => e.file), cache);
  for (const e of all) e.vol = +((e.vol ?? 1) * fxGain(level.get(e.file), ref + FX_OVER)).toFixed(4);
}
// The rest of the sound, as filters on `graph` with inputs from `add`, mixed with the clip sounds already in `audio` into [aout].
// lift: levelsOf(tl).
function soundOf(tl, look, bed, add, graph, audio, lift) {
  const sec = x => x.toFixed(3);
  // Sound: narrator (lowered and slowed by `age`), music ducked under the narrator, clip sound underneath.
  const sil = add('-f', 'lavfi', '-t', sec(tl.total), '-i', 'anullsrc=r=48000:cl=stereo');
  audio.push(`[${sil}:a]`);
  const voices = tl.vos.map((v, i) => {
    const k = add('-i', v.file);
    graph.push(`[${k}:a]asetrate=${Math.round(v.rate * v.age)},aresample=48000,highpass=f=70,volume=${(look.voVol * lift[i]).toFixed(3)},aformat=channel_layouts=stereo,adelay=${Math.round(v.t0 * 1000)}:all=1[vo${i}]`);
    return `[vo${i}]`;
  });
  // What steps back under the narrator, by a sidechain on his voice: the bed, and the sounds dress layers fire (a card's sting).
  const stung = e => (tl.layers ?? []).some(l => l.sound === e.name && Math.abs(soundTime(l) - e.t) < 1e-6), ducked = [];
  if (voices.length) {
    graph.push(`${voices.join('')}amix=inputs=${voices.length}:normalize=0:dropout_transition=0,apad=whole_dur=${sec(tl.total)}${bed || (tl.fx ?? []).some(stung) ? ',asplit[voice][key]' : '[voice]'}`); // padded to the end: the ducker stops the music when its key track ends
    audio.push('[voice]');
  }
  if (bed) {
    // A stem bed (lib/sounds.mjs stemBed): each stem looped to the reel's length and faded in over 20 ms up to its entry (bed.arrange),
    // summed and brought to -16 LUFS by the stack's own gain. A track: cut from its first beat and brought to -16 LUFS by loudnorm.
    const src = bed.stems
      ? `${bed.stems.map((s, i) => {
        const k = add('-stream_loop', '-1', '-i', s.file), at = bed.arrange?.entries?.[s.role] ?? 0;
        graph.push(`[${k}:a]atrim=end=${sec(tl.total)},asetpts=PTS-STARTPTS${at > 0 ? `,afade=t=in:st=${sec(Math.max(0, at - 0.02))}:d=0.02` : ''}[stem${i}]`);
        return `[stem${i}]`;
      }).join('')}amix=inputs=${bed.stems.length}:normalize=0:dropout_transition=0,volume=${bed.gain ?? 1}`
      : `[${add('-stream_loop', '-1', '-i', bed.file)}:a]atrim=start=${sec(bed.start ?? 0)}:end=${sec((bed.start ?? 0) + tl.total)},asetpts=PTS-STARTPTS,loudnorm=I=-16:TP=-2:LRA=11`;
    // The music's level over time: ducked under the hook, silent for the music stop, full otherwise.
    // A window with a fade goes down to its gain over `fade` seconds from its start (the bed leaving under a payoff with its own music).
    const gain = m => (m.fade ? `${m.gain}+${1 - m.gain}*clip(1-(t-${sec(m.t0)})/${m.fade},0,1)` : m.gain);
    const duck = (tl.music ?? []).length ? `,volume=eval=frame:volume='${tl.music.reduce((rest, m) => `if(between(t,${sec(m.t0)},${sec(m.t1)}),${gain(m)},${rest})`, '1')}'` : '';
    // and under talk in a clip (tl.talk): down to its gain over 0.15 s before the first word, back up over 0.15 s after the last
    const R = 0.15, env = m => `clip((t-${sec(m.t0 - R)})/${R},0,1)*clip((${sec(m.t1 + R)}-t)/${R},0,1)`;
    const under = (tl.talk ?? []).length ? `,volume=eval=frame:volume='${tl.talk.map(m => `(1-${(1 - m.gain).toFixed(2)}*${env(m)})`).join('*')}'` : '';
    // Real songs are mastered at very different levels (an orchestra opens far quieter than a pop track), so each is brought to one loudness first.
    graph.push(`${src},aresample=48000,aformat=channel_layouts=stereo,afade=t=in:d=${look.bedFade ?? 0.4},afade=t=out:st=${sec(Math.max(0, tl.total - 1.2))}:d=1.2,volume=${look.bedVol}${duck}${under}[bed]`);
    ducked.push('[bed]');
  }
  if (tl.riser) {
    const k = add('-i', tl.riser.file);
    graph.push(`[${k}:a]atrim=start=${sec(tl.riser.skip)},asetpts=PTS-STARTPTS,afade=t=in:d=${tl.riser.skip > 0 ? 0.25 : 0.02},aresample=48000,volume=${((tl.riser.vol ?? 1) * (look.fxVol ?? 1)).toFixed(3)},aformat=channel_layouts=stereo,adelay=${Math.round((tl.riser.t1 - tl.riser.dur) * 1000)}:all=1[riser]`);
    audio.push('[riser]');
  }
  (tl.fx ?? []).forEach((e, i) => {
    const k = add('-i', e.file);
    // an effect with a length (a bleep as long as the name it covers) is cut to it, with a short fade so it does not click
    const len = e.dur ? `atrim=duration=${sec(e.dur)},afade=t=out:st=${sec(Math.max(0, e.dur - 0.015))}:d=0.015,` : '';
    // It plays whole: under the next line it glides down to FX_DUCK over a quarter second (it used to drop 20 dB in 0.08 s, which cut every
    // cue on a line's last word to its first quarter second), and one still ringing as the reel ends fades with the music over its last 1.2 s.
    graph.push(`[${k}:a]${len}aresample=48000,volume=${((e.vol ?? 1) * (look.fxVol ?? 1)).toFixed(3)}${e.duckAt != null ? `,${fxDuck(e.duckAt)}` : ''},afade=t=out:st=${sec(Math.max(0, tl.total - 1.2 - e.t))}:d=1.2,aformat=channel_layouts=stereo,adelay=${Math.round(e.t * 1000)}:all=1[fx${i}]`);
    (stung(e) ? ducked : audio).push(`[fx${i}]`);
  });
  if (voices.length && ducked.length) {
    graph.push(`${ducked.length > 1 ? `${ducked.join('')}amix=inputs=${ducked.length}:normalize=0:dropout_transition=0[under];[under]` : ducked[0]}[key]sidechaincompress=threshold=0.06:ratio=2:attack=20:release=800[duck]`);
    audio.push('[duck]');
  } else audio.push(...ducked);
  graph.push(`${audio.join('')}amix=inputs=${audio.length}:normalize=0:dropout_transition=0,alimiter=limit=${LIMIT}:level=false,afade=t=out:st=${sec(Math.max(0, tl.total - 0.4))}:d=0.4,atrim=duration=${sec(tl.total)}[aout]`);
}

// RUSHES_AUDIO_PASS (on unless 0): the sound is mixed in its own ffmpeg (clip sounds read from their pieces or sources again), started as the
// render starts, so it runs while stills and sprites are made and the picture is encoded, instead of inside the picture's single-threaded
// graph. Its loudness is measured on that mix and the reel's gain and limiter (the same as the pass after the encode, which then has nothing
// to do) go on as it is encoded to AAC, still beside the picture, so the picture and the sound are only copied together at the end.
// The mix's inputs and graph alone: each clip shot that is heard read again for its sound, then everything soundOf adds.
export function mixGraph(tl, look, bed, lift) {
  const inputs = [], graph = [], audio = [];
  let n = 0;
  const add = (...args) => { inputs.push(...args); return n++; };
  tl.shots.forEach((s, i) => {
    if (s.kind !== 'video' || !hears(s, look)) return;
    graph.push(clipSound(s, i, add(...shotIn(s)), look, i === tl.shots.length - 1));
    audio.push(`[ca${i}]`);
  });
  soundOf(tl, look, bed, add, graph, audio, lift);
  return { inputs, graph };
}
async function mixAudio(tl, look, bed, dir) {
  const t0 = performance.now(), wav = path.join(dir, 'mix.wav'), file = path.join(dir, 'mix.m4a');
  const lift = await levelsOf(tl), { inputs, graph } = mixGraph(tl, look, bed, lift);
  await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', '[aout]', '-c:a', 'pcm_f32le', wav]);
  const got = await master(wav, file);
  if (process.env.RUSHES_DUMP) tl.mixed = { inputs, graph, lift, master: got }; // lib/dump.mjs
  renderSteps.audio_ms = since(t0);
  return file;
}
// Every reel leaves at the same loudness, the level the apps play at (REEL_LUFS), its true peak under -1 dBTP: the mix is measured, given
// one plain gain and the limiter, encoded, and the AAC file measured again. The limiter can take a few tenths of a unit off a reel it works
// hard on, and the encode can lift a bright hit's peak by up to a dB (a message ding: -0.6 dBTP out of the -1.5 dBFS limiter), so a file off
// by more than 0.2 units, or over -1 dBTP, is encoded again with the gain moved by what was missing and the ceiling lowered by the excess
// (twice at most). Returns the last measure, { I, TP }.
const meter = async file => {
  const { stderr } = await ffmpeg(['-loglevel', 'info', '-i', file, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']), num = re => Number([...stderr.matchAll(re)].pop()?.[1]);
  return { I: num(/I:\s+(-?[\d.]+) LUFS/g), TP: num(/Peak:\s+(-?[\d.]+)/g) };
};
export async function master(wav, file) {
  let gain = REEL_LUFS - (await meter(wav)).I, limit = LIMIT, got;
  if (!Number.isFinite(gain)) gain = 0;
  for (let k = 0; ; k++) {
    await ffmpeg(['-i', wav, '-af', `volume=${Math.max(-12, Math.min(12, gain)).toFixed(2)}dB,alimiter=limit=${limit.toFixed(3)}:level=false`, '-c:a', 'aac', '-b:a', '160k', file]);
    got = await meter(file);
    const short = REEL_LUFS - got.I, over = got.TP + 1;
    if (k === 2 || !(Math.abs(short) > 0.2 || over > 0)) return got;
    if (Number.isFinite(short)) gain += short;
    if (over > 0) limit *= 10 ** (-(over + 0.2) / 20);
  }
}
export const VIDEO_OUT = ['-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS)];

// RUSHES_CHUNKS=n (3 unless set; 1 is one graph): the picture's graph runs on one thread, so the reel is made as up to n parts at once,
// each a run of whole shots holding only the layers that show in it, and the parts are joined by copying. Each part starts on a cut
// (a sprite on screen across it is split at its exact frame), keeps the reel's times, and ends on an exact frame count, so the joined
// picture has the same frames at the same 1/30 s steps. Every shot's colour tags are pinned to BT.709 in the parts: a part opening on a
// photo would otherwise have its clips converted unlike the whole reel opening on a clip. Up to n encodes at once is no more than the cut
// already runs (4). A part failing, or the parts' headers not matching (so they could not be copied into one stream), makes the picture
// in one graph as before.
// The parts: shots a to b-1, frames from to to of the reel, cut at the cuts nearest each n-th of it, none shorter than 2 s.
export function chunksOf(tl, n) {
  const starts = [0];
  for (const s of tl.shots) starts.push(starts.at(-1) + frameCount(s.t0, s.dur));
  const N = Math.min(starts.at(-1), Math.round(tl.total * FPS)), at = [0];
  for (let k = 1; k < n; k++) {
    const want = (k * N) / n, ok = i => i > at.at(-1) && starts[i] - starts[at.at(-1)] >= 2 * FPS && N - starts[i] >= 2 * FPS;
    const i = starts.slice(0, tl.shots.length).reduce((best, f, j) => (ok(j) && (best < 0 || Math.abs(f - want) < Math.abs(starts[best] - want)) ? j : best), -1);
    if (i > 0) at.push(i);
  }
  return at.map((a, k) => ({ a, b: at[k + 1] ?? tl.shots.length, from: starts[a], to: k + 1 < at.length ? starts[at[k + 1]] : N }));
}
async function chunked(tl, look, parts, dir, bits) {
  const files = bits.map((_, k) => path.join(dir, `part${k}.mp4`));
  const runs = await Promise.allSettled(bits.map(({ a, b, from, to }, k) => {
    const { inputs, graph, last } = pictureGraph(tl, look, parts, { a, b, from, to, pin: true });
    return ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', `[${last}]`, ...encoder(), ...VIDEO_OUT, '-frames:v', String(to - from), files[k]]);
  }));
  const failed = runs.find(r => r.status === 'rejected');
  if (failed) throw failed.reason;
  const heads = await Promise.all(files.map(f => probe(f, ['-show_data_hash', 'MD5']).then(p => p.streams[0]?.extradata_hash)));
  if (!heads[0] || heads.some(h => h !== heads[0])) throw new Error('the parts\' headers differ');
  const list = path.join(dir, 'parts.txt');
  await writeFile(list, files.map(f => `file '${f.replace(/'/g, "'\\''")}'\n`).join(''));
  return list;
}
// The picture's graph without the sound (in parts, see chunksOf), then the sound from mixAudio copied in beside it.
async function splitEnd(tl, look, parts, { dir, out, mix }) {
  const t0 = performance.now(), video = path.join(dir, 'picture.mp4');
  renderSteps.encoder = encoder()[1];
  const bits = chunksOf(tl, Math.max(1, Number(process.env.RUSHES_CHUNKS ?? 3) || 1));
  const list = bits.length > 1 && await chunked(tl, look, parts, dir, bits).catch(e => { console.log(`render: the reel in ${bits.length} parts failed (${why(e)}), so its picture is made in one graph`); });
  renderSteps.chunks = list ? bits.length : 1;
  if (!list) {
    const { inputs, graph, last } = pictureGraph(tl, look, parts);
    await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', `[${last}]`, ...encoder(), ...VIDEO_OUT, '-t', tl.total.toFixed(3), video]);
  }
  renderSteps.graph_ms = since(t0);
  const t1 = performance.now();
  renderSteps.mix_waited_ms = mix.ready ? 0 : -1;
  const sound = await mix;
  if (renderSteps.mix_waited_ms) renderSteps.mix_waited_ms = since(t1);
  await ffmpeg([...(list ? ['-f', 'concat', '-safe', '0', '-i', list] : ['-i', video]), '-i', sound, '-map', '0:v', '-map', '1:a', '-c', 'copy', '-movflags', '+faststart', '-t', tl.total.toFixed(3), out]);
  renderSteps.mux_ms = since(t1);
  return out;
}

// The picture's inputs and graph: each shot's chain, the shots joined, the tints, the fade, then every layer, speaker and caption on top,
// in [last]. sound: each clip's own sound too, for the one-graph render (in `audio`, ready for soundOf; `add` adds more inputs).
// A part of the reel (RUSHES_CHUNKS) is shots a to b, frames from to to of the reel: it holds only what shows in those frames, keeps the
// reel's times (a sprite already on screen at its first frame starts that many frames in), and pin gives every shot the same colour tags
// (BT.709), so the joined picture is not converted by whichever shot happens to open a part.
const PIN = ',setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709:range=tv';
// A tag is only a label: a clip tagged with another matrix (BT.601, as many screen recordings and Android clips are) is converted to BT.709
// by its first scale before it is pinned (a piece, already cut, by one of its own), as the one graph converts it. A BT.709 clip goes
// through as before, and so does an untagged one, which players take for BT.709 at these sizes (scale would read it as BT.601); an HDR
// clip's piece is BT.709 already.
const foreign = s => !s.hdr && !!s.matrix && !['bt709', 'unknown'].includes(s.matrix);
const to709 = s => (s.direct ? `${cutFilters(':out_color_matrix=bt709', s.direct.rate)},` : 'scale=out_color_matrix=bt709:out_range=tv,');
export function pictureGraph(tl, look, { layers, pics, cards, tints }, { a = 0, b = tl.shots.length, from = 0, to = Infinity, pin = false, sound = false } = {}) {
  const sec = x => x.toFixed(3), tag = pin ? PIN : '', part = to < Infinity;
  const inputs = [], graph = [], audio = [];
  let n = 0;
  const add = (...args) => { inputs.push(...args); return n++; };
  const shows = (sp, at) => { const [n0, n1] = framesOf(at); return !part || (n0 < to && n1 + sp.exit > from); }; // the whole reel keeps every layer, as before

  // Every shot becomes standard video (BT.709, limited range) so a reel looks the same whether it opens on a photo or a clip.
  tl.shots.forEach((s, i) => {
    if (i < a || i >= b) return;
    const frames = frameCount(s.t0, s.dur), warp = warpOf(s, look);
    if (s.kind === 'photo') {
      const k = add('-i', s.comp); // read once; zoompan turns the one picture into `frames` frames
      const zm = +Math.min(0.16, look.zoom * Math.max(1, s.dur / 2.5)).toFixed(4); // a longer hold travels further, so it never feels frozen
      const z = i % 2 ? `${(1 + zm).toFixed(4)}-${zm}*on/${frames}` : `1+${zm}*on/${frames}`; // alternate push in / pull out
      graph.push(`[${k}:v]scale=out_color_matrix=bt709:out_range=tv,format=yuv420p,zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=${frames}:s=${W}x${H}:fps=${FPS}${warp ? `,setpts='(${warp.expr})/TB',fps=${FPS},trim=end_frame=${frames},setpts=PTS-STARTPTS` : ''}${finish(s, look)}${edges(s, i, add)},setsar=1,format=yuv420p${tag}[v${i}]`);
    } else if (s.kind === 'card') {
      const still = p => add('-loop', '1', '-framerate', String(FPS), '-t', sec(s.dur + 0.5), '-i', p), u = s.under;
      // the ground: a clip at half speed or slower, so a short piece still fills the card; a photo as it is
      const ground = u && `[${u.kind === 'video' ? `${add(...inputOf(u))}:v]${headOf(u)}setpts=${Math.max(2, s.dur / Math.max(0.1, u.len)).toFixed(3)}*PTS,fps=${FPS},tpad=stop_mode=clone:stop=-1,` : `${still(u.piece)}:v]`}trim=end_frame=${frames},setpts=PTS-STARTPTS,${BLUR}`;
      const drawn = s.comp && `[${still(s.comp)}:v]scale=out_color_matrix=bt709:out_range=tv,format=${ground ? 'yuva420p' : 'yuv420p'}`;
      graph.push(`${ground && drawn ? `${ground}[u${i}];${drawn}[c${i}];[u${i}][c${i}]overlay=0:0` : ground || drawn}${warp ? `,setpts='(${warp.expr})/TB',fps=${FPS}` : ''},trim=end_frame=${frames},setpts=PTS-STARTPTS${finish(s, look)}${edges(s, i, add)},setsar=1,format=yuv420p${tag}[v${i}]`);
    } else {
      const k = add(...shotIn(s));
      graph.push(layout(`[${k}:v]${pin && foreign(s) ? to709(s) : headOf(s)}fps=${FPS},`, i, s.w, s.h, W, H));
      // tpad holds the last frame for the few frames a clip can still be short of its slot
      graph.push(`[lay${i}]${warp ? `setpts='(${warp.expr})/TB',fps=${FPS},` : ''}tpad=stop_mode=clone:stop=-1,trim=end_frame=${frames},setpts=PTS-STARTPTS${finish(s, look)}${edges(s, i, add)},setsar=1,format=yuv420p${tag}[v${i}]`);
      if (sound && hears(s, look)) {
        graph.push(clipSound(s, i, k, look, i === tl.shots.length - 1));
        audio.push(`[ca${i}]`);
      }
    }
  });
  // concat hands out microsecond timestamps rounded per shot, so a frame after a cut can sit 1 µs before a layer's first frame: that layer
  // then came a frame late (a one-frame layer never). Back on whole frames, every layer starts on its own frame.
  // A part starts at its own first frame of the reel, so every time after this is the reel's.
  graph.push(`${tl.shots.slice(a, b).map((_, i) => `[v${a + i}]`).join('')}concat=n=${b - a}:v=1:a=0,settb=1/${FPS}${from ? `,setpts=PTS+${from}` : ''}[cat]`);
  let last = 'cat';
  const tinted = tintFilters(tints, tl.total);
  if (tinted.length) {
    graph.push(`[cat]${tinted.join(',')}[tinted]`);
    last = 'tinted';
  }
  if (look.fade) {
    graph.push(`[${last}]fade=t=out:st=${sec(Math.max(0, tl.total - 0.6))}:d=0.6[faded]`); // no fade in: a black first frame is a black thumbnail
    last = 'faded';
  }
  // Dress layers under the captions, then the speakers' pictures, the captions, and the layers that go over everything.
  // A layer's exit frames end on its t1, so its frame at rest holds until they start: t1 is rounded to its frame before they are taken
  // off, as t0 is, so a layer that ends on a half frame meets the one that starts there instead of leaving a frame bare.
  const dress = over => layers.forEach((l, i) => {
    if (!!l.over !== over) return;
    const at = { x: Math.round(l.x) - l.sp.padX, y: Math.round(l.y) - l.sp.padY, t0: l.t0, t1: (Math.round(Math.min(l.t1, tl.total) * FPS) - l.sp.exit) / FPS };
    if (!shows(l.sp, at)) return;
    const k = add('-framerate', String(FPS), '-i', l.sp.pattern);
    graph.push(...overlay(l.sp, k, last, `lo${i}`, at, from));
    last = `lo${i}`;
  });
  dress(false);
  // A speaker's picture while they talk: lower corner, under the captions (a picture made large with look.face.height must not hide them) and above the app's own buttons.
  (tl.faces ?? []).forEach((f, i) => {
    const sp = pics[f.file], at = { x: f.side ? W - sp.w : 0, y: Math.max(0, H - (look.face?.feet ?? 300) - sp.h), t0: f.t0, t1: f.t1 }; // look.face.height sets the size
    if (!shows(sp, at)) return;
    const k = add('-framerate', String(FPS), '-i', sp.pattern);
    graph.push(...overlay(sp, k, last, `fo${i}`, at, from));
    last = `fo${i}`;
  });

  const tf = look.textFade ?? 0.18;
  cards.forEach((c, i) => {
    // Each card is fed only for the frames it is visible. The next group of a line replaces it on the same frame (a hard swap);
    // a card with nothing after it fades out, unless it stays to the last frame (paused players show that one).
    const swapped = cards.some(o => o !== c && Math.abs(o.t0 - c.t1) < 0.02), at = { x: c.x, y: c.y, t0: c.t0, t1: c.t1, fadeOut: swapped || c.t1 >= tl.total - 0.01 ? 0 : tf };
    if (!shows(c, at)) return;
    const k = add('-framerate', String(FPS), '-i', c.pattern);
    graph.push(...overlay(c, k, last, `o${i}`, at, from));
    last = `o${i}`;
  });
  dress(true);
  if (part) { graph.push(`[${last}]setpts=PTS-STARTPTS[part]`); last = 'part'; } // each part a file of its own, from 0
  return { inputs, graph, last, add, audio };
}

// A caption's style and entrance, and what its sprite is drawn from (so one drawn early is used only while that is still the same).
function captionOf(x, look) {
  const st = { ...(look[x.role] ?? look.caption), ...(x.color ? { color: x.color } : {}) }, pop = x.t0 > 0.01 ? POP : null;
  return { st, pop, key: JSON.stringify([x.text, st, !!pop]) };
}
// RUSHES_EARLY_SPRITES (on unless 0): the captions' and the speakers' sprites need only the timeline's texts and faces, so rushes.mjs starts
// drawing them as soon as the timeline exists, on threads of their own (drawing them is mostly JavaScript, which would hold up the cut,
// the dressing and the layers' sprites on this one), into a folder of their own (the render's is cleared on every try). The render draws
// the layers while they finish, takes each caption whose text, style and entrance are unchanged and draws any other itself, and makes its
// stills beside its sprites.
// If drawing them early fails, the render draws them all, as before.
const DRAW = `const { workerData: w, parentPort } = require('node:worker_threads');
import(w.lib).then(async t => parentPort.postMessage(await Promise.all(w.jobs.map(j => (j.file ? t.faceSprite(j.base, j.file, j.side, w.face) : t.captionSprite(j.base, j.text, j.st, j.pop ? t.POP : null))))));`;
const thread = (jobs, face) => new Promise((res, rej) => {
  const w = new Worker(DRAW, { eval: true, workerData: { lib: new URL('./text.mjs', import.meta.url).href, jobs, face } });
  w.once('message', res);
  w.once('error', rej);
  w.once('exit', code => rej(new Error(`a drawing thread stopped (${code})`)));
});
// threads: the sprites are shared out between that many (each is mostly one caption after another, so 3 take a third of the time).
export function drawEarly(tl, look, dir, threads = 3) {
  const texts = tl.texts.map((x, i) => ({ ...captionOf(x, look), base: path.join(dir, `text${pad(i)}`), text: x.text })), first = new Map();
  for (const f of tl.faces ?? []) if (!first.has(f.file)) first.set(f.file, f); // one sprite per speaker, on the side they first come in from
  const faces = [...first.values()].map((f, k) => ({ base: path.join(dir, `face${k}`), file: f.file, side: f.side }));
  const jobs = [...texts.map(({ base, text, st, pop }) => ({ base, text, st, pop: !!pop })), ...faces], k = Math.min(threads, jobs.length);
  const drawn = (async () => {
    await rm(dir, { recursive: true, force: true }); // a longer run of caption frames left by an earlier reel would be read on
    await mkdir(dir, { recursive: true });
    const parts = await Promise.all(Array.from({ length: k }, (_, w) => thread(jobs.filter((_, i) => i % k === w), look.face)));
    const done = jobs.map((_, i) => parts[i % k][Math.floor(i / k)]);
    return { texts: new Map(texts.map((x, i) => [x.key, done[i]])), pics: Object.fromEntries(faces.map((f, j) => [f.file, done[texts.length + j]])) };
  })();
  drawn.catch(() => {}); // seen where the render waits for it
  return drawn;
}

// drawCard(card, { W, H, dur, b }) -> a W x H canvas, the style's own card (lib/dress.mjs plainCard when it has none).
// A reel whose clips are read straight from their sources (RUSHES_NOCUT, see cut) that fails to render has them cut, as before, and is
// rendered again: a clip ffmpeg cannot seek into then becomes a still of its first frame, as a clip the cut cannot cut always has.
// The same goes for the sound's own pass (RUSHES_AUDIO_PASS, see mixAudio): any failure there renders the reel again in one graph, as before.
const why = e => String(e.message).split('\n').at(-1).slice(0, 120); // a failure's last line, for the one line a fallback logs
export async function render(tl, opts) {
  const effects = tl.shots.map(s => s.effects); // a grade adds its effects to a shot's own on every render
  const once = async split => {
    tl.shots.forEach((s, i) => { s.effects = effects[i]; });
    try {
      return await renderOnce(tl, { ...opts, split });
    } catch (e) {
      if (!split) throw e;
      console.log(`render: the sound's own pass failed (${why(e)}), so the reel is made in one graph`);
      return once(false);
    }
  };
  try {
    return await once(process.env.RUSHES_AUDIO_PASS !== '0');
  } catch (e) {
    const direct = tl.shots.filter(s => s.direct);
    if (!direct.length) throw e;
    console.log(`render: the reel read straight from the clips failed (${why(e)}), so they are cut first`);
    await pool(direct, 4, s => { delete s.direct; return cutShot(s, tl.shots.indexOf(s), tl.pieces); });
    return once(false);
  }
}
async function renderOnce(tl, { dir, out, look, bed, drawCard = plainCard, split, early }) {
  await rm(dir, { recursive: true, force: true }); // everything in it is redrawn: a longer run of caption frames left by an earlier reel would be read on
  await mkdir(dir, { recursive: true });
  // The sound's own pass starts now, beside everything below (RUSHES_AUDIO_PASS); a failure there is seen where the picture waits for it.
  const mix = split ? mixAudio(tl, look, bed, dir) : null;
  mix?.then(() => { mix.ready = true; }, () => {});
  try {
    return await drawAndRun(tl, { dir, out, look, bed, drawCard, split, mix, early });
  } finally {
    await mix?.catch(() => {}); // never leave it writing into a folder the next try clears
  }
}
async function drawAndRun(tl, { dir, out, look, bed, drawCard, split, mix, early }) {
  const sec = x => x.toFixed(3);
  // 0. Each shot's grade, and any shot effects it brings (the last shot's freeze and grey under an end screen).
  for (const s of tl.shots) {
    s.grade = gradeOf(s, tl, look);
    if (s.grade?.effects?.length) s.effects = [...(s.effects ?? []), ...s.grade.effects];
  }

  // 1. Stills: lay each out once at twice the frame size, so the slow zoom stays sharp and moves in fine steps.
  const steps = renderSteps;
  let t0 = performance.now();
  steps.stills_ms = 0; // when the last still was made (not when this thread next looked: with early sprites it is busy drawing then)
  const stills = pool(tl.shots, 6, async (s, i) => {
    if (s.kind !== 'photo') return;
    s.comp = path.join(dir, `still${pad(i)}.jpg`);
    await ffmpeg(['-i', s.piece, '-filter_complex', layout('[0:v]', 's', s.w, s.h, W * 2, H * 2), '-map', '[lays]', '-frames:v', '1', '-q:v', '3', s.comp]);
    steps.stills_ms = since(t0);
  });
  if (early) stills.catch(() => {}); // with the sprites drawn early the stills are made beside them, and awaited before the picture
  else await stills;
  t0 = performance.now();
  // A card sits on the footage of the shot before it (after it, for the first) slowed, blurred and darkened, unless look.cardUnder is null:
  // a chat then needs no ground of its own, and what a drawn card leaves see-through shows the footage (true crime's black card shows none).
  for (const [i, s] of tl.shots.entries()) {
    if (s.kind !== 'card') continue;
    s.under = look.cardUnder !== null && (tl.shots.slice(0, i).findLast(x => x.piece || x.direct) ?? tl.shots.slice(i + 1).find(x => x.piece || x.direct));
    if (s.card.kind === 'chat' && s.under) continue;
    s.comp = path.join(dir, `card${pad(i)}.png`);
    await writeFile(s.comp, await (s.card.kind === 'chat' ? chatCard(look.chat) : await drawCard(s.card, { W, H, dur: s.dur, b: s.b })).encode('png'));
  }
  steps.cards_ms = since(t0);
  t0 = performance.now();

  // A genre's dress layers, each a sprite with its own entrance and exit, over a chat's bubbles; its tints go on the picture itself.
  // With the captions drawn early, the layers are drawn here while they finish. Whatever the genre left on a face (where the viewer sees
  // it, punches included) moves off it first.
  const seen = tl.shots.map(s => ({ ...s, faces: framed(s, look) })), unfaced = offFaces(tl.layers ?? [], seen);
  tl.layers = unfaced.layers;
  const dressed = () => {
    const chats = tl.shots.flatMap(s => (s.card?.kind === 'chat' ? chatThread(s.card.lines, { ...look.chat, t0: s.t0, dur: s.dur }) : []));
    const all = [...chats, ...(tl.layers ?? [])], tints = capFlashes(all.filter(l => l.tint)), cuts = tl.shots.map(s => s.t0);
    const crowd = crowded([...all.filter(l => !l.tint), ...tints]);
    if (crowd.length) console.log(`motion: ${crowd.length} entrance${crowd.length > 1 ? 's' : ''} within 6 frames of an unrelated one (one lead at a time): ${crowd.slice(0, 4).map(c => c.says).join('; ')}${crowd.length > 4 ? '; ...' : ''}`);
    return { tints, layers: Promise.all(all.filter(l => !l.tint).map(async (l, i) => {
      const n0 = Math.round(l.t0 * FPS), win = Math.max(1, Math.round(Math.min(l.t1, tl.total) * FPS) - n0);
      return { ...l, sp: await layerSprite(path.join(dir, `layer${pad(i)}`), l, { win, exit: exitOf(l, { cuts, total: tl.total }) }) };
    })) };
  };
  const laid = early ? dressed() : null;
  laid?.layers.catch(() => {}); // awaited below
  // 2. Text: every title and caption is drawn as a short run of frames that pops in (scale and rise, motion blur drawn in), then holds.
  // A card that is up on the reel's first frame has no entrance, so the thumbnail is solid.
  const pre = await early?.catch(e => { console.log(`render: the sprites drawn early failed (${why(e)}), so they are drawn now`); });
  const cards = await Promise.all(tl.texts.map(async (x, i) => {
    const { st, pop, key } = captionOf(x, look);
    const sp = pre?.texts.get(key) ?? await captionSprite(path.join(dir, `text${pad(i)}`), x.text, st, pop);
    // y is the card's centre unless the style anchors it by its top or bottom edge (so a second line cannot push it into the app's own buttons)
    const top = st.anchor === 'top' ? H * st.y : st.anchor === 'bottom' ? H * st.y - sp.h : H * st.y - sp.h / 2;
    return { ...x, ...sp, x: Math.round((W - sp.w) / 2), y: Math.max(0, Math.min(H - sp.h, Math.round(top))) };
  }));
  // Then off the faces in the shots under them (a line's captions in one shot hold one place) and off the genre's layers. What every text
  // and graphic ends up on is kept for the report (pace.mjs onFaces).
  placeOff(cards, seen, unfaced.boxes);
  tl.placed = { shots: seen, texts: [...unfaced.boxes.filter(b => !b.chrome), ...cards.map(c => ({ says: c.text, x: c.x, y: c.y, w: c.w, h: c.h, t0: c.t0, t1: c.t1 }))] };
  // The frames are larger than the card by the room its overshoot needs, so they sit that much up and left of it.
  for (const c of cards) { c.x -= c.padX; c.y -= c.padY; }
  // One sprite per speaker, however often they come in: the picture slides in from its own edge, overshoots, settles, and leaves the same way.
  const pics = { ...pre?.pics };
  for (const f of tl.faces ?? []) pics[f.file] ??= await faceSprite(path.join(dir, `face${Object.keys(pics).length}`), f.file, f.side, look.face);
  const { tints, layers: drawing } = laid ?? dressed(), layers = await drawing;
  steps.sprites_ms = since(t0);
  await stills;

  // 3. The picture, in one ffmpeg run with the sound (or without it, see splitEnd).
  const parts = { layers, pics, cards, tints };
  if (process.env.RUSHES_DUMP) tl.drawn = parts; // lib/dump.mjs
  if (split) return splitEnd(tl, look, parts, { dir, out, mix });
  const { inputs, graph, last, add, audio } = pictureGraph(tl, look, parts, { sound: true });
  const lift = await levelsOf(tl);
  soundOf(tl, look, bed, add, graph, audio, lift);
  if (process.env.RUSHES_DUMP) tl.mixed = { lift, note: 'one graph: picture and sound in one ffmpeg run, loudness set afterwards' }; // lib/dump.mjs

  t0 = performance.now();
  steps.encoder = encoder()[1];
  await ffmpeg([...inputs, '-filter_complex', graph.join(';'), '-map', `[${last}]`, '-map', '[aout]',
    ...encoder(), '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv', '-r', String(FPS), '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', '-t', sec(tl.total), out]);
  steps.graph_ms = since(t0);
  t0 = performance.now();

  // Every reel leaves at the same loudness, the level the apps play at: measure it, then one plain gain.
  const off = REEL_LUFS - await loudness(out, true).catch(() => NaN);
  if (Math.abs(off) > 0.2) {
    const raw = `${out}.raw.mp4`;
    await rename(out, raw);
    await ffmpeg(['-i', raw, '-c:v', 'copy', '-af', `volume=${Math.max(-12, Math.min(12, off)).toFixed(2)}dB,alimiter=limit=${LIMIT}:level=false`, '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out]);
    await unlink(raw);
  }
  steps.loudness_ms = since(t0);
  return out;
}
