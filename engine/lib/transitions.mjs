// TRANSITIONS: an effect on the frames either side of a cut between two beats, in every genre (knobOf: lib/genres/<id>.json may set
// "transitions": { "share": 0.5 } or false). Nothing moves: each side is drawn on its own shot's last or first frames, so every cut, caption,
// sound and the reel's length stay where the timeline put them (the cuts are on the music's beat), and a part of the reel (RUSHES_CHUNKS),
// which starts on a cut, has all it needs. The looks are SharedCut's (~/Desktop/SharedCut/src/services/transitions.ts), the set the owner
// picked there (2026-12-07): whips and zooms quick, RGB split, glow bleed and camera flash sparingly, a couple of different light leaks.
import path from 'node:path';
import { existsSync, readFileSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { W, H, FPS } from './dress.mjs';
import { ffmpeg } from './ff.mjs';
import { knobs } from './looks.mjs';

// Seconds each side lasts (out: before the cut, in: after it) and how often a kind comes up. bright: glow, flash and leaks all light the
// frame up, so two never meet; glow and flash read as the same thing, so a reel has one of them at most.
export const KINDS = {
  whip: { out: 0.12, in: 0.13, weight: 3 },
  zoomin: { out: 0.15, in: 0.15, weight: 2 },
  zoomout: { out: 0.15, in: 0.15, weight: 2 },
  whipzoom: { out: 0.12, in: 0.13, weight: 2 },
  rgb: { out: 0.15, in: 0.15, weight: 1.5 },
  glow: { out: 0.2, in: 0.2, weight: 0.5, bright: true, optical: true },
  flash: { out: 0.1, in: 0.25, weight: 0.5, bright: true, optical: true },
  leak: { weight: 2, bright: true }, // its own length, around its brightest frame
};
// The light leaks a reel may use, in assets/leaks-local (licensed: never in git, so missing on a machine that was not given them);
// its manifest.json gives each one's length and peakAt, the fraction of it where the burn is brightest. A leak plays at most LEAK_PRE
// seconds into the cut (leak-20 builds for 1.7 s) and LEAK_POST after it, its brightest frame the first after the cut, its sound at -6 dB.
export const LEAKS = ['leak-02', 'leak-14', 'leak-20', 'leak-45'];
const LEAK_PRE = 0.5, LEAK_POST = 0.7, LEAK_VOL = 0.5, MAX_LEAKS = 2;
const DIRS = ['left', 'right', 'up', 'down'];
const ROOM = 4; // frames of plain picture a shot keeps between two transitions, and before its cut

// Whole frames a shot gets (frameCount in render.mjs: imported from there it would be a cycle).
const framesOf = s => Math.round((s.t0 + s.dur) * FPS) - Math.round(s.t0 * FPS);
// The roll's own random numbers (mulberry32 from a hash of the seed): the same roll gets the same transitions every render.
function rng(seed) {
  let a = createHash('sha1').update(String(seed)).digest().readUInt32BE(0);
  return () => { a = (a + 0x6d2b79f5) | 0; let t = Math.imul(a ^ (a >>> 15), 1 | a); t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t; return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
const shuffle = (xs, r) => { const a = [...xs]; for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

// The genre's knob: { share } from its JSON, else DEFAULT (every genre has transitions since 2026-12-08, Konrad: "use transitions for every
// video type"); "transitions": false turns them off for one.
export const DEFAULT = { share: 0.5 };
export const knobOf = id => { let k; try { k = knobs(new URL(`./genres/${id}.mjs`, import.meta.url).href).transitions; } catch {} return k === false ? null : k ?? DEFAULT; };
// The leaks on this machine: [{ id, file, dur, peak (seconds in), audio }].
export function leaksIn(dir) {
  try {
    const m = JSON.parse(readFileSync(path.join(dir, 'manifest.json'), 'utf8'));
    return m.leaks.filter(l => LEAKS.includes(l.id) && existsSync(path.join(dir, l.file))).map(l => ({ id: l.id, file: path.join(dir, l.file), dur: l.duration, peak: l.duration * l.peakAt, audio: !!l.hasAudio }));
  } catch { return []; }
}

// Which cuts get which transition. Only cuts between beats (never a beat's own jump cuts, never two shots of one clip), never the cut
// into the payoff (the music stops there: a hard cut is the point), never where the hook's text comes up. About `share` of those, picked
// with the roll's seed; no kind twice in a row, the whip's direction moves on each time. Pure: [{ i (the shot after the cut), kind, out,
// in (frames each side), dir, leak }].
export function pick(shots, texts = [], { seed = '', share = 0.5, leaks = [] } = {}) {
  const r = rng(seed), n = shots.map(framesOf), used = shots.map(() => 0); // frames of each shot's start already taken
  const ok = shots.map((b, i) => {
    const a = shots[i - 1];
    return i > 0 && a.b !== b.b && !(a.item && a.item === b.item) && !b.payoff && !texts.some(x => x.role === 'hook' && Math.abs(x.t0 - b.t0) < 0.3);
  });
  const cuts = shots.map((_, i) => i).filter(i => ok[i]);
  const chosen = new Set(shuffle(cuts, r).slice(0, Math.round(cuts.length * share)));
  const dirs = shuffle(DIRS, r), out = [];
  let leftLeaks = shuffle(leaks, r);
  for (const i of cuts.filter(i => chosen.has(i))) {
    const prev = out.at(-1);
    const roomOut = n[i - 1] - used[i - 1] - ROOM, roomIn = n[i] - ROOM * 2;
    const fits = k => Math.round(KINDS[k].out * FPS) <= roomOut && Math.round(KINDS[k].in * FPS) <= roomIn;
    const leak = leftLeaks.map(l => ({ ...l, pre: Math.min(l.peak, LEAK_PRE, roomOut / FPS), post: Math.min(l.dur - l.peak, LEAK_POST, roomIn / FPS) })).find(l => l.pre >= 0.15 && l.post >= 0.2);
    const can = Object.keys(KINDS).filter(k => k !== prev?.kind && !(KINDS[k].bright && prev && KINDS[prev.kind].bright)
      && !(KINDS[k].optical && out.some(x => KINDS[x.kind].optical)) && (k === 'leak' ? !!leak && out.filter(x => x.leak).length < MAX_LEAKS : fits(k)));
    if (!can.length) continue;
    let w = r() * can.reduce((s, k) => s + KINDS[k].weight, 0), kind = can.at(-1);
    for (const k of can) if ((w -= KINDS[k].weight) < 0) { kind = k; break; }
    const t = kind === 'leak' ? { out: Math.round(leak.pre * FPS), in: Math.round(leak.post * FPS), leak } : { out: Math.round(KINDS[kind].out * FPS), in: Math.round(KINDS[kind].in * FPS) };
    if (kind === 'leak') leftLeaks = leftLeaks.filter(l => l.id !== leak.id);
    used[i] = t.in;
    out.push({ i, kind, ...t, ...(kind === 'whip' ? { dir: dirs[out.filter(x => x.dir).length % dirs.length] } : {}) });
  }
  return out;
}

// Pick the transitions and hang each side on its shot (s.edges, drawn by edges() in the render), each leak's sound on tl.fx, and what
// was placed on tl.transitions (the report and the Studio's timeline). knob: knobOf(genre). dir: where the leaks' trimmed sounds go.
export async function place(tl, knob, { seed = '', dir, leakDir = new URL('../assets/leaks-local/', import.meta.url).pathname } = {}) {
  tl.transitions = [];
  if (!knob) return tl.transitions;
  const picked = pick(tl.shots, tl.texts, { seed, share: knob.share ?? 0.5, leaks: leaksIn(leakDir) });
  for (const p of picked) {
    const a = tl.shots[p.i - 1], b = tl.shots[p.i], at = Math.round(b.t0 * FPS) / FPS, side = { kind: p.kind, dir: p.dir, leak: p.leak };
    (a.edges ??= []).push({ ...side, side: 'out', n: p.out, ...(p.leak ? { from: p.leak.peak - p.out / FPS } : {}) });
    (b.edges ??= []).push({ ...side, side: 'in', n: p.in, ...(p.leak ? { from: p.leak.peak } : {}) });
    tl.transitions.push({ t: +at.toFixed(3), kind: p.kind, from: +(at - p.out / FPS).toFixed(3), to: +(at + p.in / FPS).toFixed(3), ...(p.dir ? { dir: p.dir } : {}), ...(p.leak ? { leak: p.leak.id } : {}) });
    if (!p.leak?.audio || !dir) continue;
    // The leak's own sound, the seconds its picture plays, so its whoosh peaks on the cut too.
    await mkdir(dir, { recursive: true });
    const from = p.leak.peak - p.out / FPS, len = (p.out + p.in) / FPS, file = path.join(dir, `${p.leak.id}-${from.toFixed(3)}-${len.toFixed(3)}.wav`);
    try {
      await ffmpeg(['-ss', from.toFixed(3), '-t', len.toFixed(3), '-i', p.leak.file, '-vn', '-af', `afade=t=in:d=0.03,afade=t=out:st=${Math.max(0, len - 0.1).toFixed(3)}:d=0.1`, '-ar', '48000', '-ac', '2', file]);
      tl.fx.push({ name: p.leak.id, file, t: +(at - p.out / FPS).toFixed(3), vol: LEAK_VOL });
    } catch { /* a leak with no sound that can be read is still seen */ }
  }
  return tl.transitions;
}

// A frame-by-frame value as ffmpeg filters with one per frame (enable on that frame): for the filters whose settings cannot follow time.
const perFrame = (n, p, f) => Array.from({ length: n }, (_, k) => f(p(k), k)).filter(Boolean).join(',');
// Twice the frame, its border the picture mirrored, so a zoom out or a pan has something to show beyond the edge (SharedCut's mirrorPad).
const PAD = `pad=${W * 2}:${H * 2}:${W / 2}:${H / 2}:color=black,fillborders=left=${W / 2}:right=${W / 2}:top=${H / 2}:bottom=${H / 2}:mode=mirror`;
// The highlights over `th` (0..1), lifted to full and blurred, screened over the picture, ramping toward the cut and away after it.
// Screen only means "brighten" in RGB (on YUV it turned a white flash pink in SharedCut): the blend is done in gbrp.
const bloom = (e, L, th, amount) => {
  const lift = `clip((val-${Math.round(th * 255)})*${(1 / (1 - th)).toFixed(3)},0,255)`;
  return `format=gbrp,split[${L}p][${L}q];[${L}q]lutrgb=r='${lift}':g='${lift}':b='${lift}',gblur=sigma=30,fade=t=${e.side === 'out' ? 'in' : 'out'}:start_frame=0:nb_frames=${e.n}[${L}g];[${L}p][${L}g]blend=all_mode=screen:all_opacity=${amount},format=yuv420p`;
};

// One side's look on its n frames, given p(k): 1 on the frame next to the cut, falling away from it. add: the graph's inputs (a leak).
function look(e, L, add) {
  const p = e.side === 'out' ? k => (k + 1) / e.n : k => 1 - k / e.n, P = e.side === 'out' ? '((n+1)/' + e.n + ')' : '(1-n/' + e.n + ')';
  const sign = e.side === 'out' ? 1 : -1; // the picture keeps moving the same way through the cut
  if (e.kind === 'whip') {
    // A pan that speeds into the cut and out of it, smeared along its way (a box blur as long as the frame's step).
    const [dx, dy] = { left: [1, 0], right: [-1, 0], up: [0, 1], down: [0, -1] }[e.dir ?? 'left'], D = dx ? W / 2 : H / 2;
    const at = (c, d) => `${c / 2}+${sign * d * D}*pow(${P},2)`;
    return `${PAD},crop=${W}:${H}:x='${at(W, dx)}':y='${at(H, dy)}',` + perFrame(e.n, p, (v, k) => {
      const r = Math.round((dx ? 110 : 160) * v * v);
      return r >= 2 && `avgblur=sizeX=${dx ? r : 1}:sizeY=${dx ? 1 : r}:enable='eq(n,${k})'`;
    });
  }
  if (/zoom/.test(e.kind)) {
    // zoompan on the mirrored double frame: z 2 is the picture as it is. A zoom in pushes in on both sides of the cut (the next shot
    // arrives from wider), a zoom out pulls back on both, a whip zoom is a harder push with more blur.
    // The side after the cut travels less: from a full double frame the mirrored border read as a kaleidoscope.
    const [out, inn, blur] = { zoomin: [0.5, 0.3, 10], zoomout: [-0.3, -0.4, 10], whipzoom: [0.8, 0.3, 18] }[e.kind], q = P.replace(/\bn\b/g, 'on');
    const z = `2+${2 * (e.side === 'out' ? out : -inn)}*pow(${q},2)`;
    return `${PAD},zoompan=z='${z}':x='iw/2-(iw/zoom/2)':y='ih/2-(ih/zoom/2)':d=1:s=${W}x${H}:fps=${FPS},` + perFrame(e.n, p, (v, k) => {
      const s = +(blur * v * v).toFixed(1);
      return s >= 1 && `gblur=sigma=${s}:enable='eq(n,${k})'`;
    });
  }
  if (e.kind === 'rgb') return perFrame(e.n, p, (v, k) => { const s = Math.round(54 * v * v); return s >= 2 && `rgbashift=rh=${s}:bh=${-s}:rv=${Math.round(s / 4)}:enable='eq(n,${k})'`; }) + ',format=yuv420p';
  if (e.kind === 'glow') return bloom(e, L, 0.62, 0.8);
  if (e.kind === 'flash') return `${bloom(e, L, 0.45, 1)},eq=brightness='0.9*pow(${P},2)':saturation='1-pow(${P},2)':eval=frame`;
  if (e.kind === 'leak') {
    // The leak turned upright (landscape in the pack: turned, none of its burn is cropped away), screened over the picture, its
    // first and last frames faded so a trimmed end does not pop.
    const k = add('-ss', e.from.toFixed(3), '-t', (e.n / FPS + 0.2).toFixed(3), '-i', e.leak.file);
    const fade = e.side === 'out' ? `fade=t=in:start_frame=0:nb_frames=3` : `fade=t=out:start_frame=${Math.max(0, e.n - 3)}:nb_frames=3`;
    return `format=gbrp[${L}p];[${k}:v]fps=${FPS},transpose=1,scale=${W}:${H},setsar=1,format=gbrp,trim=end_frame=${e.n},setpts=PTS-STARTPTS,${fade},tpad=stop_mode=add:stop=${e.n}:color=black[${L}l];[${L}p][${L}l]blend=all_mode=screen:shortest=1,format=yuv420p`;
  }
  return 'null';
}

// The filters that draw a shot's transition sides (s.edges) on its finished picture, as text to put after its chain's last filter: each
// side's frames are taken out, changed, and laid back on the same frames. '' when it has none.
export function edges(s, i, add) {
  const n = framesOf(s);
  return (s.edges ?? []).map((e, j) => {
    const a = e.side === 'in' ? 0 : n - e.n, L = `tr${i}x${j}`;
    return `[${L}a];[${L}a]split[${L}m][${L}w];[${L}w]trim=start_frame=${a}:end_frame=${a + e.n},setpts=PTS-STARTPTS,${look(e, L, add)},setsar=1,setpts=PTS-STARTPTS+${a}/${FPS}/TB[${L}e];[${L}m][${L}e]overlay=eof_action=pass:repeatlast=0`;
  }).join('');
}
