// RUSHES_DUMP=<dir> (off unless set): a make writes what its decision logic took in and gave out, so the on-device port can be proven
// against it (mobile/localreel/docs/tl-schema.md). Into <dir>:
//   inputs.json    what timeline() and the steps after it took in: plan, items, vo, look, bed, seeds, the switches
//   stages.json    the timeline after timeline() and after each step that changes it, in order
//   tl.json        the timeline as render() was given it (the last stage before "render")
//   overlays.json  every sprite the render drew: captions, speakers, dress layers, tints, with their frames' files
//   mix.json       every sound in the mix (file, start, gain, fades, ducking), the ffmpeg graph, and the reel's measured loudness
// Everything not plain data (a canvas, a function) is described instead, and its place listed in `nonserial`.
import path from 'node:path';
import { mkdir, writeFile, readdir } from 'node:fs/promises';
import { POP } from './text.mjs';
import { ffmpeg } from './ff.mjs';

const DIR = process.env.RUSHES_DUMP;
const W = 1080, H = 1920, FPS = 30;
const nonserial = new Set(), stages = [];
let given = null;

// A deep copy JSON can hold. A path's indices are written [] so a list of canvases is listed once.
export function plain(x, at = '$', up = new Set()) {
  const note = what => { nonserial.add(`${at.replace(/\[\d+\]/g, '[]')}: ${what}`); };
  if (typeof x === 'function') { note('function'); return '[function]'; }
  if (typeof x === 'number' && !Number.isFinite(x)) { note(String(x)); return String(x); }
  if (x === null || typeof x !== 'object') return x;
  if (up.has(x)) { note('circular'); return '[circular]'; }
  const kind = x.constructor?.name;
  if (x instanceof Map) x = Object.fromEntries(x);
  else if (x instanceof Set) x = [...x];
  else if (kind && !['Object', 'Array'].includes(kind)) { note(kind); return { $nonserial: kind, ...(x.width ? { w: x.width, h: x.height } : {}), ...(x.says ? { says: x.says } : {}) }; }
  up.add(x);
  const out = Array.isArray(x) ? x.map((v, i) => plain(v, `${at}[${i}]`, up)) : Object.fromEntries(Object.entries(x).filter(([, v]) => v !== undefined).map(([k, v]) => [k, plain(v, `${at}.${k}`, up)]));
  up.delete(x);
  return out;
}

// The timeline after one step (a copy now: later steps change the same object).
export const stage = (name, tl) => { if (DIR) stages.push({ stage: name, tl: plain({ ...tl, drawn: undefined, mixed: undefined }, `${name}`) }); };
// What the decision logic took in, copied now (cut and censor change the items later).
export const inputs = o => { if (DIR) given = plain(o, 'inputs'); };

// The PNG frames of a sprite's pattern (base_%02d.png) on disk.
const framesOf = async pattern => {
  const dir = path.dirname(pattern), stem = path.basename(pattern).replace(/_%0\d+d\.png$/, '_');
  return (await readdir(dir).catch(() => [])).filter(f => f.startsWith(stem) && f.endsWith('.png')).length;
};

// Every sprite the render drew, in the order it laid them (dress under, speakers, captions, dress over), with where each frame sequence goes.
async function overlays(tl, look) {
  const d = tl.drawn;
  if (!d) return { note: 'tl.drawn missing: the render did not run its drawing step' };
  const tf = look.textFade ?? 0.18, out = [];
  const layer = async l => ({ kind: 'layer', over: !!l.over, ...plain({ ...l, sp: undefined }, 'layer'), sprite: { ...l.sp, frames: await framesOf(l.sp.pattern) },
    at: { x: Math.round(l.x) - l.sp.padX, y: Math.round(l.y) - l.sp.padY, t0: l.t0, t1: (Math.round(Math.min(l.t1, tl.total) * FPS) - l.sp.exit) / FPS } });
  for (const l of d.layers.filter(l => !l.over)) out.push(await layer(l));
  for (const f of tl.faces ?? []) {
    const sp = d.pics[f.file];
    out.push({ kind: 'speaker', who: f.who, file: f.file, side: f.side, t0: f.t0, t1: f.t1, sprite: { ...sp, frames: await framesOf(sp.pattern) }, at: { x: f.side ? W - sp.w : 0, y: Math.max(0, H - (look.face?.feet ?? 300) - sp.h) } });
  }
  for (const c of d.cards) {
    const swapped = d.cards.some(o => o !== c && Math.abs(o.t0 - c.t1) < 0.02);
    out.push({
      kind: 'caption', role: c.role, text: c.text, line: c.line ?? null, spoken: !!c.spoken, t0: c.t0, t1: c.t1,
      style: plain({ ...(look[c.role] ?? look.caption), ...(c.color ? { color: c.color } : {}) }, 'caption.style'), pop: c.t0 > 0.01 ? POP : null,
      box: { x: c.x + c.padX, y: c.y + c.padY, w: c.w, h: c.h }, at: { x: c.x, y: c.y }, fadeOut: swapped || c.t1 >= tl.total - 0.01 ? 0 : tf,
      sprite: { pattern: c.pattern, w: c.w, h: c.h, padX: c.padX, padY: c.padY, intro: c.intro, exit: c.exit, frames: await framesOf(c.pattern) },
    });
  }
  for (const l of d.layers.filter(l => l.over)) out.push(await layer(l));
  return { order: 'as drawn: layers under, speakers, captions, layers over', overlays: out, tints: plain(d.tints, 'tints') };
}

// Every sound in the mix, as soundOf and clipSound in lib/render.mjs build it, and the reel's loudness as measured on the finished file.
async function mix(tl, look, bed, out) {
  const m = tl.mixed ?? {}, lift = m.lift ?? [], sources = [], last = tl.shots.length - 1;
  tl.shots.forEach((s, i) => {
    if (s.kind !== 'video' || !s.hasAudio || !((s.vol ?? look.clipVol) > 0)) return;
    const w = (s.effects ?? []).find(e => e.kind === 'freeze' || e.kind === 'slowmo');
    sources.push({ kind: 'clip', shot: i, file: s.direct ? s.src : s.piece, from: s.direct ? s.start : 0, t0: s.t0, dur: s.dur, gain: s.vol ?? look.clipVol,
      ...(s.loudAt != null ? { gainRamp: { from: look.clipVol, to: s.vol ?? 1, at: s.t0 + s.loudAt, over: 0.25 } } : {}), fadeIn: 0.06, fadeOut: i === last ? 1.2 : 0.08,
      ...(w ? { warp: { kind: w.kind, at: w.at, hold: w.hold ?? look.freeze?.hold ?? 0.8 } } : {}) });
  });
  tl.vos.forEach((v, i) => sources.push({ kind: 'voice', b: v.b, text: v.text, file: v.file, t0: v.t0, dur: v.dur, rate: Math.round(v.rate * v.age), highpass: 70, gain: +((look.voVol ?? 1) * (lift[i] ?? 1)).toFixed(4), lift: lift[i] ?? null }));
  if (bed) sources.push({ kind: 'bed', ...(bed.stems ? { stems: bed.stems.map(s => ({ ...s, entry: bed.arrange?.entries?.[s.role] ?? 0 })), stackGain: bed.gain ?? 1, arrange: bed.arrange ?? null } : { file: bed.file, start: bed.start ?? 0, loudnorm: 'I=-16:TP=-2:LRA=11' }),
    bpm: bed.bpm ?? null, gain: look.bedVol, fadeIn: look.bedFade ?? 0.4, fadeOut: { at: Math.max(0, tl.total - 1.2), dur: 1.2 }, windows: tl.music ?? [], talk: tl.talk ?? [], talkRamp: 0.15,
    sidechain: tl.vos.length ? { key: 'voice', threshold: 0.06, ratio: 2, attack_ms: 20, release_ms: 800 } : null });
  if (tl.riser) sources.push({ kind: 'riser', file: tl.riser.file, skip: tl.riser.skip, t0: tl.riser.t1 - tl.riser.dur, peak: tl.riser.t1, gain: +((tl.riser.vol ?? 1) * (look.fxVol ?? 1)).toFixed(4), fadeIn: tl.riser.skip > 0 ? 0.25 : 0.02 });
  for (const e of tl.fx ?? []) sources.push({ kind: 'fx', name: e.name, file: e.file, t0: e.t, ...(e.dur ? { dur: e.dur } : {}), gain: +((e.vol ?? 1) * (look.fxVol ?? 1)).toFixed(4), duckAt: e.duckAt ?? null, fadeOutAt: Math.max(0, tl.total - 1.2) });
  const { stderr } = await ffmpeg(['-loglevel', 'info', '-i', out, '-vn', '-af', 'ebur128=peak=true', '-f', 'null', '-']).catch(() => ({ stderr: '' }));
  const num = re => Number([...stderr.matchAll(re)].pop()?.[1]);
  return { total: tl.total, sources, limiter: 0.84, master: m.master ?? null, measured: { I: num(/I:\s+(-?[\d.]+) LUFS/g), TP: num(/Peak:\s+(-?[\d.]+)/g) },
    ffmpeg: m.graph ? { inputs: m.inputs, graph: m.graph } : null };
}

// Writes every file. extra: what is only known after the timeline (the bed's arrangement, the transitions' knob).
export async function write(tl, { look, bed, out, extra = {} }) {
  if (!DIR) return;
  await mkdir(DIR, { recursive: true });
  const put = (f, x) => writeFile(path.join(DIR, f), JSON.stringify(x, null, 2));
  const before = stages.findLast(s => s.stage !== 'render');
  await put('inputs.json', { ...given, ...plain(extra, 'extra') });
  await put('stages.json', stages);
  await put('tl.json', { stage: before?.stage, nonserial: [...nonserial].filter(x => x.startsWith(`${before?.stage}.`)).sort(), tl: before?.tl });
  await put('overlays.json', await overlays(tl, look));
  await put('mix.json', await mix(tl, look, bed, out));
  await put('nonserial.json', [...nonserial].sort());
}
