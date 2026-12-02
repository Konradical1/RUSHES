#!/usr/bin/env node
// MOTION DEMO. Every entrance and exit of the kit (ENTRANCES in lib/text.mjs) plays in turn on a plain dark background with its name on
// screen, then a graphic whose parts are staggered, then the full-screen tints over colour bars, so the curves can be judged by eye:
//   node tools/motion-demo.mjs   ->   out/motion-demo.mp4
// Free: no footage, no voice, no music. A faint box marks where each graphic rests, so an overshoot shows; the frame number is bottom left.
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { render } from '../lib/render.mjs';
import { moveOf } from '../lib/text.mjs';
import { text, plate, panel, stamp, lowerThird, tint, stagger, createCanvas, W, H, FPS } from '../lib/dress.mjs';

const root = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const BG = '#16171c', INK = '#15110d', GOLD = '#f6c84a', f = n => n / FPS;
const strap = () => plate('THE BIG JOB', { font: 'League Gothic', weight: '400', size: 84, tracking: 0.04, upper: true }, { tab: GOLD });
const band = () => panel({ w: W, h: 220, color: GOLD });
const MOVES = [ // [label, layer]: every entrance, each leaving with the exit that matches it
  ['cut / cut', { image: strap(), enter: 'cut', exit: 'cut' }],
  ['fade / fade', { image: strap(), enter: 'fade', exit: 'fade' }],
  ['pop / pop', { image: plate('EXHIBIT A', { size: 48, tracking: 0.08 }, { fill: '#e8322b' }), enter: 'pop', exit: 'pop' }],
  ['slam / slam (shrinks)', { image: stamp('CASE CLOSED', { rough: true }).image, enter: 'slam', exit: 'slam' }],
  ['slide, full width, from the left / slide', { image: band(), x: 0, enter: 'slide', from: 'left', exit: 'slide' }],
  ['lowerThird: slide 160 px / rise 40 px left', { ...lowerThird({ title: 'A witness', sub: 'THE KEYBOARD', w: 560 }), exit: { kind: 'rise', from: 'left', dist: 40 } }],
  ['rise / rise', { image: strap(), enter: 'rise', exit: 'rise' }],
  ['drift / drift', { image: strap(), enter: 'drift', exit: 'drift' }],
  ['wipe / wipe', { image: strap(), enter: 'wipe', exit: 'wipe' }],
  ['band / band', { image: band(), x: 0, enter: 'band', exit: 'band' }],
  ['zoom / zoom', { image: strap(), enter: 'zoom', exit: 'zoom' }],
  ['track / track', { image: text('THE BIG JOB', { font: 'League Gothic', weight: '400', size: 150, color: GOLD, outline: 0.07, outlineColor: INK, drop: true }), enter: 'track', exit: 'track' }],
  ['type / (fades)', { image: text('Get to the kitchen.', { size: 64, outline: 0.06, outlineColor: INK, drop: true }), enter: 'type', exit: 'type' }],
];
const label = (s, t0, t1) => ({ image: text(s.toUpperCase(), { size: 36, tracking: 0.1, color: 'rgba(255,255,255,0.75)', maxWidth: 900 }), x: 0, y: 320, t0, t1, exit: 'cut', name: 'label', centre: true });
const guide = l => { const c = createCanvas(l.image.width + 8, l.image.height + 8), x = c.getContext('2d'); x.strokeStyle = 'rgba(255,255,255,0.16)'; x.lineWidth = 2; x.strokeRect(1, 1, c.width - 2, c.height - 2); return { image: c, x: l.x - 4, y: l.y - 4, t0: l.t0, t1: l.t1, exit: 'cut', name: 'guide' }; };

const layers = [];
let T = f(10);
for (const [name, l0] of MOVES) {
  const l = { x: Math.round((W - l0.image.width) / 2), y: 880, ...l0, t0: T + f(8), group: name }; // its guide box is part of it
  const n = moveOf(l, 'enter')?.n ?? 0, e = moveOf(l, 'exit')?.n ?? 0;
  l.t1 = l.t0 + f(n + 24 + e);
  layers.push(label(`${name}: in ${n} f, out ${e} f`, T, l.t1 + f(6)), { ...guide(l), group: name }, l);
  console.log(`${name.padEnd(44)} enters on frame ${Math.round(l.t0 * FPS)}, at rest ${Math.round(l.t0 * FPS) + n}, leaves ${Math.round(l.t1 * FPS) - e} to ${Math.round(l.t1 * FPS)}`);
  T = l.t1 + f(14);
}
// Parts of one graphic: the strap wipes in, its words rise 2 frames later, the label 2 frames after that; one entrance, so not crowded.
{
  const st = { font: 'League Gothic', weight: '400', size: 84, tracking: 0.04 }, words = text('RED CORNER', st), small = text('TEAM SAM', { size: 36, tracking: 0.1, color: GOLD });
  const p = plate('RED CORNER', st, { tab: GOLD }), back = panel({ w: p.width, h: p.height, color: 'rgba(14,15,18,0.9)' }), x = Math.round((W - p.width) / 2), t0 = T + f(8), t1 = t0 + f(50);
  back.getContext('2d').fillStyle = GOLD; back.getContext('2d').fillRect(0, 0, 8, back.height);
  const m = words.margin ?? 0; // where plate() puts the words: after the 8 px tab, half the size in, a third of it down
  layers.push(label('stagger: wipe, rise, rise, 2 frames apart', T, t1 + f(6)),
    ...stagger([{ image: back, x, y: 880, t0, t1, enter: 'wipe' }, { image: words, x: x + 8 + 42 - m, y: 880 + 28 - m, t0, t1, enter: 'rise' }, { image: small, x, y: 880 - small.height - 8, t0, t1, enter: 'rise' }]));
  T = t1 + f(14);
}
const movesEnd = T;
// The tints, over colour bars: each with its own ramps (a flash is 3 frames).
const TINTS = [['flash', {}], ['dim 0.42', { kind: 'dim' }], ['grey', { kind: 'grey' }], ['vignette 0.6', { kind: 'vignette', amount: 0.6 }]];
for (const [name, o] of TINTS) {
  const t0 = T + f(10), t1 = t0 + f(36);
  layers.push(label(`tint: ${name}`, T, t1 + f(16)), tint(o.kind ?? 'flash', { ...o, t0, t1 }));
  T = t1 + f(22);
}
const total = +T.toFixed(3);
for (const l of layers) if (l.centre) l.x = Math.round((W - l.image.width) / 2);
// the frame number, bottom left
const num = Array.from({ length: Math.round(total * FPS) }, (_, k) => text(`frame ${k}`, { size: 36, color: 'rgba(255,255,255,0.6)', maxWidth: 400 }));
const box = createCanvas(Math.max(...num.map(c => c.width)), num[0].height);
layers.push({ frames: num.map(c => { const o = createCanvas(box.width, box.height); o.getContext('2d').drawImage(c, 0, 0); return o; }), x: 160, y: 1500, t0: 0, t1: total, name: 'frame number' });

const bars = () => {
  const c = createCanvas(W, H), x = c.getContext('2d');
  ['#f2f2f2', '#f6c84a', '#27c4d8', '#3ccf5a', '#e04fd0', '#e8322b', '#2a5bd8'].forEach((col, i, a) => { x.fillStyle = col; x.fillRect(Math.round((i * W) / a.length), 0, Math.ceil(W / a.length), H * 0.7); });
  for (let i = 0; i < 16; i++) { const v = Math.round((i * 255) / 15); x.fillStyle = `rgb(${v},${v},${v})`; x.fillRect(Math.round((i * W) / 16), H * 0.7, Math.ceil(W / 16), H * 0.3); }
  return c;
};
const flat = () => panel({ w: W, h: H, color: BG });
const tl = {
  total, texts: [], vos: [], fx: [], faces: [], music: [], riser: null, layers,
  shots: [{ kind: 'card', card: { kind: 'flat' }, t0: 0, dur: movesEnd, b: 0 }, { kind: 'card', card: { kind: 'bars' }, t0: movesEnd, dur: total - movesEnd, b: 1 }],
};
const out = path.join(root, 'out', 'motion-demo.mp4');
await render(tl, { dir: path.join(root, 'work', 'motion-demo'), out, look: { cardGrain: 0 }, bed: null, drawCard: card => (card.kind === 'bars' ? bars() : flat()) });
console.log(`${out}  ${total} s; moves until ${movesEnd.toFixed(2)} s, then tints`);
