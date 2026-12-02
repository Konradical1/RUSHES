// GENRE DRESSING KIT. A genre file (lib/genres/<id>.mjs) may export
//   dress(ctx)            -> layers drawn over the footage (see README "Genre files" for ctx)
//   drawCard(card, ctx)   -> a W x H canvas for a beat that is a card instead of footage
// and draws them with these helpers, on @napi-rs/canvas. A layer is
//   { t0, t1, x, y, image | frames, enter, from, loop, over, exit, sound }
//   image: a canvas, shown with an entrance: 'cut' (default), 'pop', 'slide' (from 'left' | 'right' | 'top' | 'bottom'), 'fade', 'slam'
//   frames: a list of canvases of one size that play once from t0 (loop: true repeats them); the last one holds to t1
//   x, y: the top left corner on the 1080 x 1920 frame. over: true draws it above the captions (default: under them).
//   exit: 'fade' fades it out at t1 (default: gone on the frame). sound: the name of an effect to fire at t0.
import { createCanvas, loadImage } from '@napi-rs/canvas';
import { textCanvas, shown, SAFE } from './text.mjs';

export { createCanvas, loadImage, SAFE };
export const W = 1080, H = 1920, FPS = 30;
const ease = p => 1 - (1 - p) ** 3;

// Styled text: textCanvas options (font 'TikTok Sans' or 'League Gothic', size, weight, color or a list of colours for a gradient,
// stroke, strokeColor, shadow, shadowColor, upper, spacing, maxWidth, plate, pad) plus shear (0.2 leans it right like italics).
export function text(str, st = {}) {
  const c = textCanvas(shown(str), { font: 'TikTok Sans', weight: '700', size: 96, ...st });
  return st.shear ? shear(c, st.shear) : c;
}
export function shear(c, k) {
  const out = createCanvas(Math.ceil(c.width + Math.abs(k) * c.height), c.height), ctx = out.getContext('2d');
  ctx.setTransform(1, 0, -k, 1, k > 0 ? k * c.height : 0, 0);
  ctx.drawImage(c, 0, 0);
  return out;
}

// A box: a colour or a top-to-bottom gradient [a, b], rounded corners, an optional border.
export function panel({ w, h, color = 'rgba(0,0,0,0.7)', radius = 0, border = 0, borderColor = '#ffffff' }) {
  const c = createCanvas(Math.ceil(w), Math.ceil(h)), ctx = c.getContext('2d');
  if (Array.isArray(color)) { const g = ctx.createLinearGradient(0, 0, 0, h); color.forEach((x, k) => g.addColorStop(k / Math.max(1, color.length - 1), x)); ctx.fillStyle = g; } else ctx.fillStyle = color;
  ctx.beginPath(); ctx.roundRect(border / 2, border / 2, w - border, h - border, radius); ctx.fill();
  if (border) { ctx.lineWidth = border; ctx.strokeStyle = borderColor; ctx.stroke(); }
  return c;
}

// A bar that drains (or fills) from `from` to `to` (0 to 1) over `frames` frames: a health bar. A pale strip shows what was just
// lost and catches up after it; the bar turns `low` under a third. skew leans it like a fighting game's.
export function bar({ w = 700, h = 44, from = 1, to = 0.15, frames = 20, color = '#f5d327', low = '#e8322b', back = 'rgba(0,0,0,0.65)', border = 4, borderColor = '#ffffff', skew = 0 } = {}) {
  const lean = Math.abs(skew) * h, out = [];
  for (let k = 0; k <= frames; k++) {
    const p = k / frames, v = from + (to - from) * ease(Math.min(1, p * 1.6)), trail = from + (to - from) * ease(p);
    const c = createCanvas(Math.ceil(w + lean + border * 2), Math.ceil(h + border * 2)), ctx = c.getContext('2d');
    ctx.setTransform(1, 0, -skew, 1, border + (skew > 0 ? lean : 0), border);
    const box = (x0, x1, fill) => { ctx.fillStyle = fill; ctx.fillRect(x0 * w, 0, (x1 - x0) * w, h); };
    box(0, 1, back);
    box(Math.min(v, trail), Math.max(v, trail), 'rgba(255,255,255,0.85)');
    box(0, v, v < 0.33 ? low : color);
    if (border) { ctx.lineWidth = border; ctx.strokeStyle = borderColor; ctx.strokeRect(0, 0, w, h); }
    out.push(c);
  }
  return { frames: out };
}

// Every frame drawn on one canvas size (the largest), centred, so a changing text does not jump about.
function sameSize(cs) {
  const w = Math.max(...cs.map(c => c.width)), h = Math.max(...cs.map(c => c.height));
  return cs.map(c => { const o = createCanvas(w, h); o.getContext('2d').drawImage(c, Math.round((w - c.width) / 2), Math.round((h - c.height) / 2)); return o; });
}

// A number counting from `from` to `to` over `frames` frames, slowing down as it arrives. format turns the number into the text.
export function counter({ from = 0, to, frames = 24, st = {}, format = n => String(Math.round(n)) }) {
  return { frames: sameSize(Array.from({ length: frames + 1 }, (_, k) => text(format(from + (to - from) * ease(k / frames)), st))) };
}

// One line typed out a letter at a time (cps letters a second). Each frame is the line so far, left-aligned on the full line's canvas.
// ponytail: one line only; long text is shrunk by nothing here, so pick a size that fits.
export function typewriter(str, st = {}, { cps = 18 } = {}) {
  const line = shown(str), one = { ...st, maxWidth: 4000, maxLines: 1 };
  const full = text(line, one), per = Math.max(1, Math.round(FPS / cps)), out = [];
  for (let n = 1; n <= line.length; n++) {
    if (line[n - 1] === ' ') continue;
    const part = text(line.slice(0, n), one), c = createCanvas(full.width, full.height);
    c.getContext('2d').drawImage(part, 0, 0);
    for (let k = 0; k < per; k++) out.push(c);
  }
  return { frames: out };
}

// A lower third: a coloured tab, a name in poster type and a line under it, sliding in from the left.
export function lowerThird({ title, sub = '', color = '#e8322b', w = 760 }) {
  const t = text(title, { font: 'League Gothic', weight: '400', size: 92, upper: true, maxWidth: w - 60 }), s = sub ? text(sub, { size: 40, maxWidth: w - 60 }) : null;
  const h = t.height + (s ? s.height - 10 : 0) + 24, c = createCanvas(w, h), ctx = c.getContext('2d');
  ctx.drawImage(panel({ w, h, color: 'rgba(10,10,10,0.82)' }), 0, 0);
  ctx.fillStyle = color; ctx.fillRect(0, 0, 18, h);
  ctx.drawImage(t, 30, 8);
  if (s) ctx.drawImage(s, 30, t.height - 4);
  return { image: c, enter: 'slide', from: 'left' };
}

// A rubber stamp that slams in: words in poster type in a double box, turned a little.
export function stamp(str, { color = '#e8322b', size = 150, angle = -0.12 } = {}) {
  const t = text(str, { font: 'League Gothic', weight: '400', size, upper: true, color, spacing: 4, shadow: 0, stroke: 0 });
  const bw = t.width + 40, bh = t.height + 20, box = createCanvas(bw, bh), b = box.getContext('2d');
  b.strokeStyle = color; b.lineWidth = 10; b.strokeRect(5, 5, bw - 10, bh - 10); b.lineWidth = 4; b.strokeRect(20, 20, bw - 40, bh - 40);
  b.drawImage(t, 20, 10);
  const r = Math.abs(angle), cw = Math.ceil(bw * Math.cos(r) + bh * Math.sin(r)), ch = Math.ceil(bw * Math.sin(r) + bh * Math.cos(r));
  const c = createCanvas(cw + (cw % 2), ch + (ch % 2)), ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2); ctx.rotate(angle); ctx.drawImage(box, -bw / 2, -bh / 2);
  return { image: c, enter: 'slam' };
}

// The card a style gets when it draws none of its own: its words in white poster type on black.
export function plainCard(card) {
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  if (card?.text) { const t = text(card.text, { font: 'League Gothic', weight: '400', size: 170, upper: true, maxWidth: 860 }); ctx.drawImage(t, Math.round((W - t.width) / 2), Math.round((H - t.height) / 2)); }
  return c;
}
