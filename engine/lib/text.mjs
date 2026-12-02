// On-screen text and speaker pictures are drawn here, as short PNG sequences that ffmpeg lays over the video.
// This avoids depending on ffmpeg's own text filters, which many builds (including Homebrew's) lack.
//   words:   shown(), groupWords(), shareTime()   a line becomes groups of one to three words, each with its time on screen
//   drawing: textCanvas(), captionSprite(), faceSprite()   a pop-in or slide-in with the motion blur drawn into the frames
//            layerSprite()   a genre's dress layer (lib/dress.mjs) with its entrance: cut, pop, slide, fade, slam, or its own frames
//   placing: clearOf()   moves a caption off the faces in its shot
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The caption typeface ships with the engine (TikTok Sans Bold, SIL OFL 1.1, assets/fonts/OFL.txt),
// so a reel looks the same on every machine. A missing file must fail loudly, not fall back to Arial.
const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts', 'TikTokSans-Bold.ttf');
if (!GlobalFonts.registerFromPath(FONT, 'TikTok Sans') || !GlobalFonts.has('TikTok Sans')) throw new Error(`caption font did not load: ${FONT}`);
// The poster face of the app (League Gothic, SIL OFL 1.1, assets/fonts/LeagueGothic-OFL.md), for genre dressing. Optional: without it text falls back to TikTok Sans.
const POSTER = path.join(path.dirname(FONT), 'LeagueGothic-Regular.ttf');
if (existsSync(POSTER)) GlobalFonts.registerFromPath(POSTER, 'League Gothic');

// ---------------------------------------------------------------- words: which are on screen, and when

// What is shown of a line: stage directions for the voice ("[shouting]") are never drawn. "[bleep]" (a name taken out of a quote) stays: textCanvas draws it as a black bar.
export const shown = text => text.replace(/\[(?!bleep\])[^\]]*\]/gi, ' ').replace(/\s+/g, ' ').trim();

// Does this text fit on one line in this caption style?
export function fitter(st) {
  const ctx = createCanvas(8, 8).getContext('2d');
  ctx.font = `${st.italic ? 'italic ' : ''}${st.weight ?? '400'} ${st.size}px "${st.font}", "Helvetica Neue", Arial, sans-serif`;
  if (st.spacing) ctx.letterSpacing = `${st.spacing}px`;
  return text => ctx.measureText(st.upper ? text.toUpperCase() : text).width <= (st.maxWidth ?? 760);
}

const WEAK = new Set('a an the to of and or but in on at for with from my your his her our their its is are was were so that this it\'s i\'m'.split(' '));
const ENDS = /[.,!?;:…—–]["'”’)]*$/; // a word that closes a clause

// A line as groups of 1 to 3 words. A group never runs past punctuation, never needs a second line,
// and a word is left alone only when its clause has no other (4 words are 2+2, never 3+1).
// Words are split at spaces only, so a hyphenated word is never broken.
// A single word before a comma ("Peter,") joins the next group when that makes three words or fewer, so a name is never
// shown apart from what is being said to it.
export function groupWords(text, fits = () => true) {
  const words = [];
  for (const w of shown(text).split(' ').filter(Boolean)) {
    if (words.length && !/[\p{L}\p{N}]/u.test(w)) words[words.length - 1] += ` ${w}`; // a dash standing alone belongs to the word before it
    else words.push(w);
  }
  const clauses = [[]];
  for (const w of words) { clauses.at(-1).push(w); if (ENDS.test(w)) clauses.push([]); }
  const groups = clauses.filter(c => c.length).flatMap(c => {
    let best = null;
    const walk = (i, groups, cost) => { // every way to cut the clause into groups of 1-3 words; at most 13 words, so a few hundred ways
      if (best && cost >= best.cost) return;
      if (i === c.length) { best = { groups, cost }; return; }
      for (const n of [3, 2, 1]) {
        if (i + n > c.length) continue;
        const g = c.slice(i, i + n).join(' '), end = c[i + n - 1].toLowerCase();
        if (n > 1 && !fits(g)) continue;
        walk(i + n, [...groups, g], cost + 4 + (n === 1 && c.length > 1 ? 3 : 0) + (i + n < c.length && WEAK.has(end) ? 2 : 0));
      }
    };
    walk(0, [], 0);
    return best.groups;
  });
  for (let i = 0; i < groups.length - 1; i++) {
    const both = `${groups[i]} ${groups[i + 1]}`;
    if (/^\S+,$/.test(groups[i]) && both.split(' ').length <= 3 && fits(both)) groups.splice(i, 2, both);
  }
  return groups;
}

// When each group is up. Time is shared by letters (plus the pause a comma or a full stop takes in speech),
// and no group gets less than `min` seconds while the line has room for that: 0.3 for a spoken line, SILENT_MIN for a caption nobody reads aloud.
export const SILENT_MIN = 0.6;
export function shareTime(groups, t0, dur, min = 0.3) {
  const n = groups.length, floor = Math.min(min, dur / n);
  const wt = groups.map((g, i) => g.replace(/[^\p{L}\p{N}]/gu, '').length + 1 + (i < n - 1 && /[.!?…]\W*$/.test(g) ? 4 : i < n - 1 && ENDS.test(g) ? 2 : 0));
  const d = new Array(n).fill(0), free = new Set(wt.keys());
  let left = dur;
  for (;;) { // groups whose share is under the floor get the floor; the others share what is left
    const sum = [...free].reduce((a, i) => a + wt[i], 0);
    const low = [...free].filter(i => (left * wt[i]) / sum < floor - 1e-9);
    if (!low.length) { for (const i of free) d[i] = (left * wt[i]) / sum; break; }
    for (const i of low) { d[i] = floor; left -= floor; free.delete(i); }
  }
  let at = t0;
  return groups.map((text, i) => ({ text, t0: at, t1: (at += d[i]) }));
}

// ---------------------------------------------------------------- drawing

// One caption, title or end card drawn on a transparent canvas: wrapped, balanced, and shrunk until it fits.
export function textCanvas(text, st, tries = 2) {
  // color may be a list of colours: a gradient from the top of each line to its bottom
  const { font = 'Georgia', size = 64, weight = '400', italic = false, color = '#ffffff', stroke = 0, strokeColor = '#000000', shadow = 0, shadowColor = 'rgba(0,0,0,0.6)', maxWidth = 920, lineHeight = 1.2, upper = false, spacing = 0, maxLines = 3, plate = null, pad = 0 } = st;
  const str = upper ? text.toUpperCase() : text;
  const css = `${italic ? 'italic ' : ''}${weight} ${size}px "${font}", "Helvetica Neue", Arial, sans-serif`;
  const setup = ctx => { ctx.font = css; if (spacing) ctx.letterSpacing = `${spacing}px`; };
  const measure = createCanvas(8, 8).getContext('2d');
  setup(measure);
  const wrap = limit => {
    const out = [];
    let cur = '';
    for (const word of str.split(' ')) {
      const next = cur ? `${cur} ${word}` : word;
      if (cur && measure.measureText(next).width > limit) { out.push(cur); cur = word; } else cur = next;
    }
    out.push(cur);
    return out;
  };
  let lines = wrap(maxWidth);
  for (let limit = maxWidth * 0.5; lines.length > 1 && limit < maxWidth; limit += maxWidth * 0.05) {
    const tighter = wrap(limit);
    if (tighter.length === lines.length) { lines = tighter; break; }
  }
  const widest = Math.max(...lines.map(l => measure.measureText(l).width));
  if (tries > 0 && (lines.length > maxLines || widest > maxWidth)) return textCanvas(text, { ...st, size: Math.round(size * 0.82) }, tries - 1);
  if (widest > maxWidth && size > 16) return textCanvas(text, { ...st, size: Math.max(16, Math.floor(size * maxWidth / widest)) }, 0);
  const margin = Math.ceil(stroke + shadow * 2 + 6 + pad * 2);
  const lh = Math.round(size * lineHeight);
  const w = Math.ceil(widest) + margin * 2;
  const h = lh * lines.length + margin * 2;
  const canvas = createCanvas(w + (w % 2), h + (h % 2));
  const ctx = canvas.getContext('2d');
  setup(ctx);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (plate) {
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(margin / 2, margin / 2, canvas.width - margin, canvas.height - margin, pad ? 22 : 14);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const x = canvas.width / 2 + spacing / 2;
    const y = margin + lh * i + lh / 2;
    if (shadow) { ctx.shadowColor = shadowColor; ctx.shadowBlur = shadow; ctx.shadowOffsetY = Math.round(shadow / 4); }
    if (stroke) { ctx.lineWidth = stroke * 2; ctx.strokeStyle = strokeColor; ctx.strokeText(line, x, y); ctx.shadowColor = 'transparent'; }
    if (Array.isArray(color)) {
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
      color.forEach((c, k) => g.addColorStop(k / Math.max(1, color.length - 1), c));
      ctx.fillStyle = g;
    } else ctx.fillStyle = color;
    ctx.fillText(line, x, y);
    bleepBars(ctx, line, x, y, size, stroke);
  });
  return canvas;
}

// Every "[bleep]" in a drawn line (centred on x) is covered by a black bar the width of the word, the way a name is blacked out.
function bleepBars(ctx, line, x, y, size, stroke) {
  const left = x - ctx.measureText(line).width / 2;
  for (const m of line.matchAll(/\[bleep\]/gi)) {
    const bx = left + ctx.measureText(line.slice(0, m.index)).width, ink = ctx.measureText(m[0]), pad = stroke + 2; // the brackets' ink and outline, all of it
    ctx.shadowColor = 'transparent';
    ctx.fillStyle = '#000000';
    ctx.beginPath();
    ctx.roundRect(bx - pad, y - ink.actualBoundingBoxAscent - pad, ink.width + pad * 2, ink.actualBoundingBoxAscent + ink.actualBoundingBoxDescent + pad * 2, size * 0.1);
    ctx.fill();
  }
}

// Ease out past the target by a little and come back: arrives at exactly 1 with no speed left, so the last moving frame meets the held one.
const back = (p, s) => 1 + (s + 1) * (p - 1) ** 3 + s * (p - 1) ** 2;
const even = x => Math.ceil(x / 2) * 2;
const pad2 = n => String(n).padStart(2, '0');

// The motion, in numbers. Frames are 1/30 s. SHUTTER is the part of each frame the "camera" is open: more is more blur.
export const SHUTTER = 0.75;
export const POP = { frames: 6, from: 0.55, over: 2.2, rise: 0.3, fade: 0.18 }; // scale 0.55 -> 1.08 -> 1 in 0.2 s, rising 0.3 of the font size, solid after the first 0.04 s
export const SLIDE = { frames: 7, over: 1.4, from: 0.8, pop: 2.4, exit: 3, height: 440 }; // from off its own edge, 7 % past its place and back, growing 0.8 -> 1.04 -> 1; leaves in 0.1 s

// Draws `img` (a canvas) as a numbered PNG sequence: `intro.frames` moving frames, one frame at rest, then `exit.frames` moving frames.
// pose(p) says where the picture's anchor (ax, ay) is on the sprite canvas, its scale and its opacity, for p from 0 to 1.
// Motion blur is real: each moving frame is the average of the picture at up to 64 moments inside that frame's exposure.
async function sequence(base, img, { cw, ch, ax, ay, rest, intro, exit }) {
  const draw = (ctx, { x, y, s = 1, a = 1 }, share) => {
    ctx.globalAlpha = Math.max(0, Math.min(1, a)) * share;
    ctx.setTransform(s, 0, 0, s, x, y);
    ctx.drawImage(img, -ax, -ay);
  };
  const moving = ({ frames, pose }, k) => {
    const c = createCanvas(cw, ch), ctx = c.getContext('2d');
    ctx.globalCompositeOperation = 'lighter'; // adds up: N copies at 1/N each is the average
    const a = pose(k / frames), b = pose((k + SHUTTER) / frames);
    const travel = Math.hypot(b.x - a.x, b.y - a.y) + Math.abs((b.s ?? 1) - (a.s ?? 1)) * Math.max(img.width, img.height) / 2;
    const N = 2 ** Math.ceil(Math.log2(Math.max(4, Math.min(64, travel / 2.4)))); // a copy every 2 px or so (at 4 px the blur shows as stripes); each copy costs 0.15 ms; a power of two keeps solid white solid after rounding
    // More than 16 copies are added up in two steps (16 at a time, then the sums), or rounding each faint copy to 8 bits would eat the dark colours.
    const inner = Math.min(N, 16), outer = N / inner;
    const sum = outer > 1 ? createCanvas(cw, ch).getContext('2d') : ctx;
    sum.globalCompositeOperation = 'lighter';
    for (let o = 0; o < outer; o++) {
      if (sum !== ctx) { sum.setTransform(1, 0, 0, 1, 0, 0); sum.clearRect(0, 0, cw, ch); }
      for (let j = 0; j < inner; j++) draw(sum, pose((k + ((o * inner + j + 0.5) / N) * SHUTTER) / frames), 1 / inner);
      if (sum !== ctx) { ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalAlpha = 1 / outer; ctx.drawImage(sum.canvas, 0, 0); }
    }
    return c;
  };
  const still = createCanvas(cw, ch);
  draw(still.getContext('2d'), rest, 1);
  const all = [
    ...Array.from({ length: intro?.frames ?? 0 }, (_, k) => moving(intro, k)),
    still,
    ...Array.from({ length: exit?.frames ?? 0 }, (_, k) => moving(exit, k)),
  ];
  await Promise.all(all.map(async (c, i) => writeFile(`${base}_${pad2(i)}.png`, await c.encode('png'))));
  return { pattern: `${base}_%02d.png`, w: cw, h: ch, intro: intro?.frames ?? 0, exit: exit?.frames ?? 0 };
}

// A caption that pops in about its centre. The returned w and h are the card itself (what the layout places);
// the images are padX and padY larger on every side, so the overlay goes at (card x - padX, card y - padY).
// pop = null draws the card with no entrance (a card that is up on the reel's first frame).
export async function captionSprite(base, text, st, pop = POP) {
  const img = textCanvas(shown(text), st);
  if (!pop) return { ...await sequence(base, img, { cw: img.width, ch: img.height, ax: 0, ay: 0, rest: { x: 0, y: 0 } }), w: img.width, h: img.height, padX: 0, padY: 0 };
  const rise = Math.round((st.size ?? 64) * pop.rise);
  const peak = Math.max(...Array.from({ length: 50 }, (_, i) => pop.from + (1 - pop.from) * back(i / 49, pop.over)));
  const padX = even(img.width * (peak - 1) / 2 + 2), padY = even(img.height * (peak - 1) / 2 + rise + 2);
  const cx = img.width / 2 + padX, cy = img.height / 2 + padY;
  const pose = p => { const e = back(p, pop.over); return { x: cx, y: cy + rise * (1 - e), s: pop.from + (1 - pop.from) * e, a: p / pop.fade }; };
  const seq = await sequence(base, img, { cw: img.width + padX * 2, ch: img.height + padY * 2, ax: img.width / 2, ay: img.height / 2, rest: { x: cx, y: cy }, intro: { frames: pop.frames, pose } });
  return { ...seq, w: img.width, h: img.height, padX, padY };
}

// A speaker's picture that slides in from its own edge of the screen (side 0 left, 1 right), overshoots and settles, and leaves the same way.
// The sprite is drawn in screen terms: its outer edge is the screen's edge, its bottom edge is the picture's feet.
// Overlay it at x = side ? W - w : 0, y = feet - h. One sprite per speaker serves every time that speaker comes in.
// margin is the gap between the screen edge and the picture at rest: 40 on the left, 150 on the right to stay clear of the app's buttons.
export async function faceSprite(base, file, side, opts = {}) {
  const m = { ...SLIDE, margin: side ? 150 : 40, ...opts };
  const src = await loadImage(file);
  const ih = m.height, iw = even(src.width * ih / src.height);
  const img = createCanvas(iw, ih), ictx = img.getContext('2d');
  ictx.imageSmoothingQuality = 'high';
  ictx.drawImage(src, 0, 0, iw, ih);
  const off = -iw / 2 - 8, home = m.margin + iw / 2, peakX = Math.max(...Array.from({ length: 50 }, (_, i) => back(i / 49, m.over))), peakS = Math.max(...Array.from({ length: 50 }, (_, i) => m.from + (1 - m.from) * back(i / 49, m.pop)));
  const cw = even(off + (home - off) * peakX + iw * peakS / 2 + 2), ch = even(ih * peakS + 2);
  const flip = x => (side ? cw - x : x);
  const intro = p => ({ x: flip(off + (home - off) * back(p, m.over)), y: ch, s: m.from + (1 - m.from) * back(p, m.pop) });
  const exit = q => ({ x: flip(home + (off - home) * 0.8 * q ** 1.5), y: ch, a: 1 - q ** 1.5 }); // speeds up as it goes, fading
  return sequence(base, img, { cw, ch, ax: iw / 2, ay: ih, rest: { x: flip(home), y: ch }, intro: { frames: m.frames, pose: intro }, exit: m.exit ? { frames: m.exit, pose: exit } : null });
}

// ---------------------------------------------------------------- genre dressing

// A dress layer as a sprite (see lib/dress.mjs for the layer shape). Its own `frames` play once from t0 (or over and over with
// loop) and the last one holds; an `image` gets one of the entrances below. The returned w, h are the image at rest; the
// sprite is padX, padY larger on its top and left, so the overlay goes at (layer x - padX, layer y - padY).
export const ENTRANCES = {
  cut: null,
  fade: { frames: 6, pose: p => ({ a: p }) },
  pop: { frames: POP.frames, pose: (p, img) => { const e = back(p, POP.over); return { y: Math.min(img.height, 120) * POP.rise * (1 - e), s: POP.from + (1 - POP.from) * e, a: p / POP.fade }; } },
  slam: { frames: 6, pose: p => ({ s: 2.2 - 1.2 * back(p, 1.8), a: Math.min(1, p * 4) }) }, // from twice its size, lands a little under it and settles: a stamp
  slide: { frames: SLIDE.frames, pose: (p, img, l) => { const k = 1 - back(p, SLIDE.over), d = slideFrom(l, img); return { x: d[0] * k, y: d[1] * k }; } },
};
const slideFrom = (l, img) => ({ left: [-(l.x + img.width), 0], right: [1080 - l.x, 0], top: [0, -(l.y + img.height)], bottom: [0, 1920 - l.y] })[l.from ?? 'left'];

export async function layerSprite(base, l) {
  if (l.frames?.length) {
    await Promise.all(l.frames.map(async (c, i) => writeFile(`${base}_${String(i).padStart(3, '0')}.png`, await c.encode('png'))));
    return { pattern: `${base}_%03d.png`, w: l.frames[0].width, h: l.frames[0].height, intro: l.frames.length - 1, exit: 0, padX: 0, padY: 0, cycle: l.loop ? l.frames.length : 0 };
  }
  const img = l.image, { width: w, height: h } = img, move = ENTRANCES[l.enter ?? 'cut'];
  if (move === undefined) throw new Error(`no entrance "${l.enter}": use ${Object.keys(ENTRANCES).join(', ')}`);
  const rel = p => ({ x: 0, y: 0, s: 1, a: 1, ...(move ? move.pose(p, img, l) : {}) });
  // The sprite is as big as everywhere the picture goes on its way in (sampled), so no frame is cut off.
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  for (let i = 0; move && i <= 64; i++) {
    const r = rel(i / 64);
    x0 = Math.min(x0, w / 2 + r.x - (w * r.s) / 2); x1 = Math.max(x1, w / 2 + r.x + (w * r.s) / 2);
    y0 = Math.min(y0, h / 2 + r.y - (h * r.s) / 2); y1 = Math.max(y1, h / 2 + r.y + (h * r.s) / 2);
  }
  const padX = even(-x0 + (move ? 2 : 0)), padY = even(-y0 + (move ? 2 : 0)), cx = padX + w / 2, cy = padY + h / 2;
  const pose = p => { const r = rel(p); return { x: cx + r.x, y: cy + r.y, s: r.s, a: r.a }; };
  const seq = await sequence(base, img, { cw: even(x1 + padX + (move ? 2 : 0)), ch: even(y1 + padY + (move ? 2 : 0)), ax: w / 2, ay: h / 2, rest: { x: cx, y: cy }, intro: move ? { frames: move.frames, pose } : null });
  return { ...seq, w, h, padX, padY, cycle: 0 };
}

// Where a caption goes in a shot with faces: a caption whose band (top to top + h) would cover a face moves to the clear band
// just above or just below the faces, whichever is nearer, as long as that stays inside the area the apps leave clear.
// faces are boxes on the screen {x, y, w, h} in pixels. With none, or no clear band, the caption stays where it was.
export const SAFE = { x0: 160, x1: 920, y0: 290, y1: 1250 };
export function clearOf(top, h, faces = [], safe = SAFE) {
  const hit = faces.filter(f => f.x < safe.x1 && f.x + f.w > safe.x0);
  const covers = y => hit.some(f => y < f.y + f.h && y + h > f.y);
  if (!covers(top)) return top;
  const fits = [Math.min(...hit.map(f => f.y)) - h - 24, Math.max(...hit.map(f => f.y + f.h)) + 24].filter(y => y >= safe.y0 && y + h <= safe.y1 && !covers(y));
  return fits.length ? fits.reduce((a, b) => (Math.abs(a - top) <= Math.abs(b - top) ? a : b)) : top;
}
