// E. Quandale Dingle: a deep announcer reads out his own criminal record, buried in sound effects, dressed as a police booking gone wrong:
// his booking photo on the greeting (height chart behind, placard under it), a red rubber stamp slammed over each charge with a flash,
// a CHARGES counter that ticks up, police lights on the frame edges that speed up as the charges pile on, and the payoff under a
// WANTED poster with the escape time. Everything is drawn here; the character picture is a local file that is never committed.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VOICED, one, knobs } from '../looks.mjs';
import { text, panel, createCanvas, loadImage, W, H, FPS, SAFE, deal, inkOf } from '../dress.mjs';
import { shareTime, groupWords, fitter, readTime, saysOf } from '../text.mjs';

const RED = '#d8231b', INK = '#3a2312';
const PIC = fileURLToPath(new URL('../../assets/characters-local/quandale.png', import.meta.url));
const CAP = { size: 84, stroke: 7, shadow: 8, maxWidth: 760, maxLines: 1 };
const fits = fitter({ font: 'TikTok Sans', weight: '700', ...CAP });

// A small seeded random, so a reel draws the same specks every time it is rendered.
const rnd = s => () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
const seedOf = str => [...str].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7);
// The hour as the narrator says it (hourOf in ai.mjs, which cannot be imported here: styles.mjs -> genres -> ai.mjs is a cycle).
const hourOf = taken => {
  if (!taken) return '';
  const h = (Number(taken.slice(11, 13)) + (Number(taken.slice(14, 16)) >= 45 ? 1 : 0)) % 24;
  return h === 0 ? 'midnight' : h === 12 ? 'noon' : `${h % 12} ${h < 12 ? 'am' : 'pm'}`;
};
const norm = s => s.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
// When a line says these words: the share of its letters said before them (the voice keeps a steady pace).
const said = (l, words) => {
  const a = norm(l.text), w = norm(words), i = a.indexOf(w), j = i >= 0 ? i : a.indexOf(w.split(' ')[0]);
  return l.t0 + ((l.t1 - l.t0) * Math.max(0, j)) / Math.max(1, a.length);
};

const lg = (str, size, st = {}) => text(str, { font: 'League Gothic', weight: '400', size, ...st });
// Draws a text canvas with its ink (not its line box) centred on cx, the ink's top at top or its middle at mid; returns where the ink went.
function put(x, t, cx, { top, mid }) {
  const k = inkOf(t), dx = Math.round(cx - k.cx), dy = Math.round(top != null ? top - k.y0 : mid - k.cy);
  x.drawImage(t, dx, dy);
  return { x0: dx + k.x0, y0: dy + k.y0, x1: dx + k.x1, y1: dy + k.y1, w: k.w, h: k.h };
}

// A rubber stamp in red ink on a pale label (red alone is lost on dark footage), turned, with specks and scratches where the ink did not
// take. Three frames (kind): a double box, heavy bars above and below, a double box with its corners cut. The words sit on their ink's
// centre with even room round them (League Gothic capitals ride high in their line box, so centring the box left them on the top rule).
function rubber(str, { size = 130, angle = -0.1, width = 560, kind = 0 } = {}) {
  const t = lg(str, size, { upper: true, color: RED, tracking: 0.03, maxWidth: width, maxLines: 2, lineHeight: 0.96 }), k = inkOf(t), s = t.size;
  const py = 20 + Math.round(s * 0.15), cut = kind === 2 ? Math.round(Math.min(k.h + 2 * py, 220) * 0.2) : 0, px = kind === 1 ? Math.round(s * 0.24) : 20 + Math.round(s * 0.2) + cut / 2;
  const bw = k.w + 2 * px, bh = k.h + 2 * py, box = createCanvas(bw, bh), b = box.getContext('2d'), r = rnd(seedOf(str));
  const shape = i => { // the box inset by i, its corners cut by cut (less the inset, so the cuts run parallel)
    const d = Math.max(0, cut - i * 0.6);
    b.beginPath(); b.moveTo(i + d, i); b.lineTo(bw - i - d, i); b.lineTo(bw - i, i + d); b.lineTo(bw - i, bh - i - d); b.lineTo(bw - i - d, bh - i); b.lineTo(i + d, bh - i); b.lineTo(i, bh - i - d); b.lineTo(i, i + d); b.closePath();
  };
  b.fillStyle = 'rgba(255,246,236,0.78)'; b.strokeStyle = RED;
  if (kind === 1) { b.fillRect(0, 5, bw, bh - 10); b.fillStyle = RED; b.fillRect(0, 0, bw, 12); b.fillRect(0, bh - 12, bw, 12); b.fillRect(0, 18, bw, 4); b.fillRect(0, bh - 22, bw, 4); }
  else { shape(5); b.fill(); b.lineWidth = 10; b.stroke(); shape(18); b.lineWidth = 4; b.stroke(); }
  put(b, t, bw / 2, { mid: bh / 2 });
  b.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < (bw * bh) / 240; k++) { b.globalAlpha = 0.25 + r() * 0.75; b.beginPath(); b.arc(r() * bw, r() * bh, 0.7 + r() * 2.8, 0, 7); b.fill(); }
  b.globalAlpha = 0.7; b.lineWidth = 2;
  for (let k = 0; k < 5; k++) { const y = r() * bh; b.beginPath(); b.moveTo(0, y); b.lineTo(bw, y + (r() - 0.5) * 50); b.stroke(); }
  const a = Math.abs(angle), cw = Math.ceil(bw * Math.cos(a) + bh * Math.sin(a)), ch = Math.ceil(bw * Math.sin(a) + bh * Math.cos(a));
  const c = createCanvas(cw + (cw % 2), ch + (ch % 2)), x = c.getContext('2d');
  x.globalAlpha = 0.94; x.translate(c.width / 2, c.height / 2); x.rotate(angle); x.drawImage(box, -bw / 2, -bh / 2);
  return c;
}

// Rows stacked by their ink, centred on a w px canvas as tall as the ink: each row a text canvas, a rule { rule: px, w, color } or a
// plate (a canvas drawn as it is), and the gap after it.
function stack(rows, w) {
  const hs = rows.map(([r]) => (r.rule ? r.rule : r.plate ? r.height : inkOf(r).h)), c = createCanvas(w, Math.ceil(rows.reduce((a, [, g = 0], i) => a + hs[i] + (i < rows.length - 1 ? g : 0), 0))), x = c.getContext('2d');
  let y = 0;
  rows.forEach(([r, g = 0], i) => {
    if (r.rule) { x.fillStyle = r.color ?? INK; x.fillRect(Math.round((w - r.w) / 2), y, r.w, r.rule); } else if (r.plate) x.drawImage(r, Math.round((w - r.width) / 2), y); else put(x, r, w / 2, { top: y });
    y += hs[i] + g;
  });
  return c;
}

// The booking photo: a height chart on the wall, the character in front of it, the placard under the chin, in one of two layouts (kind):
// the name over the week and the number, or the number, the name and the week in rows between rules. Even room round the ink, and
// never past y 1080, where the captions start.
async function mugshot(owner, taken, n, kind = 0) {
  const c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = '#c3c7c0'; x.fillRect(0, 0, W, H);
  const glow = x.createRadialGradient(W / 2, 640, 80, W / 2, 640, 950);
  glow.addColorStop(0, 'rgba(255,255,255,0.4)'); glow.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = glow; x.fillRect(0, 0, W, H);
  // A tick every inch, a line every six, the height on each line. 7 feet is at y 300, 26 px an inch.
  x.fillStyle = '#2a2c2e';
  for (let inch = 36; inch <= 90; inch++) {
    const y = 300 + (84 - inch) * 26;
    if (inch % 6) { x.fillRect(0, y - 1, 70, 2); x.fillRect(W - 70, y - 1, 70, 2); continue; }
    x.fillRect(0, y - 2, W, inch % 12 ? 2 : 4);
    const t = text(`${Math.floor(inch / 12)}'${inch % 12}"`, { font: 'League Gothic', weight: '400', size: 46, color: '#2a2c2e', spacing: 2 });
    x.drawImage(t, 166, y - t.height + 8); x.drawImage(t, 914 - t.width, y - t.height + 8);
  }
  if (existsSync(PIC)) { // without the picture the wall stays empty
    x.save(); x.shadowColor = 'rgba(0,0,0,0.45)'; x.shadowBlur = 40; x.shadowOffsetX = 26; x.shadowOffsetY = 10; x.imageSmoothingQuality = 'high';
    x.drawImage(await loadImage(PIC), 190, 250, 700, 700);
    x.restore();
  }
  const date = taken ? new Date(taken).toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' }) : '';
  const name = lg('QUANDALE DINGLE', kind ? 96 : 104, { tracking: 0.04, color: '#f4f4f4', maxWidth: 580 });
  const sub = text(owner ? `${owner}'s week` : 'booking', { size: kind ? 36 : 40, upper: true, tracking: 0.1, color: '#f4f4f4', maxWidth: 580 });
  const no = text([date, `No. ${taken ? taken.slice(5, 7) + taken.slice(8, 10) : '0000'}-${String(n).padStart(2, '0')}`].filter(Boolean).join('   '), { size: 30, upper: true, tracking: 0.1, color: '#c8c8c8', maxWidth: 580 });
  const rule = { rule: 2, w: 600, color: '#6a6a6a' };
  const words = stack(kind ? [[no, 14], [rule, 16], [name, 16], [rule, 14], [sub]] : [[name, 20], [sub, 14], [no]], 660), pad = 22, h = words.height + 2 * pad, top = Math.min(868, 1076 - h);
  x.drawImage(panel({ w: 660, h, color: '#151515', radius: 6, border: 4, borderColor: '#e6e6e6' }), 210, top);
  x.drawImage(words, 210, top + pad);
  return c;
}

// The WANTED poster's words, one block as wide as the poster's window, in one of three layouts (kind): WANTED over a rule and the line;
// WANTED between double rules, the line in two sizes (FOR ESCAPING small, what he escapes big); WANTED cut out of an ink bar. WANTED is
// tracked tight (+0.02, the house's for League Gothic this big), and every gap is measured from ink to ink.
const WIN = W - 128;
function wanted(label, kind) {
  const sub = (s, st = {}) => lg(s, 60, { upper: true, color: INK, tracking: 0.08, maxWidth: 760, maxLines: 1, ...st });
  if (kind === 1) {
    const thick = { rule: 10, w: 860 }, thin = { rule: 3, w: 860 };
    return stack([[thick, 7], [thin, 30], [lg('WANTED', 250, { color: INK, tracking: 0.02 }), 30], [thin, 7], [thick, 30], ...(label ? [[sub('for escaping', { size: 52, tracking: 0.16 }), 18], [sub(label, { size: 96, tracking: 0.04 })]] : [[sub('on the run', { size: 96, tracking: 0.04 })]])], WIN);
  }
  if (kind === 2) {
    const t = lg('WANTED', 230, { color: '#e9d4a1', tracking: 0.04 }), bar = Object.assign(panel({ w: WIN, h: inkOf(t).h + 64, color: INK }), { plate: true });
    put(bar.getContext('2d'), t, WIN / 2, { mid: bar.height / 2 });
    return stack([[bar, 26], [sub(label ? `for escaping ${label}` : 'on the run')]], WIN);
  }
  const t = lg('WANTED', 300, { color: INK, tracking: 0.02, maxWidth: 760 });
  return stack([[t, 28], [{ rule: 4, w: inkOf(t).w }, 26], [sub(label ? `for escaping ${label}` : 'on the run')]], WIN);
}

// Small print the eye takes for a description (bars of ink, never words) in rows centred between y0 and y1, and a sheriff's star under
// it when there is room: what a real bill has where the apps' bar covers this one.
function fine(x, y0, y1, r) {
  const star = y1 - y0 >= 420, rows = Math.min(star ? 6 : 3, Math.floor((y1 - y0 - 40) / 22)), h = rows * 22 + (rows > 3 ? 18 : 0) + (star ? 170 : 0);
  let y = Math.round((y0 + y1 - h) / 2);
  x.fillStyle = 'rgba(58,35,18,0.42)';
  for (let k = 0; k < rows; k++) {
    const last = k === 2 || k === rows - 1, words = []; let w = 0;
    while (w < (last ? 300 + r() * 160 : 640)) { const ww = 18 + r() * 64; words.push(ww); w += ww + 12; }
    let xx = Math.round((W - w + 12) / 2);
    for (const ww of words) { x.fillRect(xx, y, Math.round(ww), 9); xx += Math.round(ww) + 12; }
    y += 22 + (k === 2 ? 18 : 0);
  }
  if (!star) return;
  const cx = W / 2, cy = y + 90;
  x.strokeStyle = INK; x.lineWidth = 6; x.beginPath(); x.arc(cx, cy, 66, 0, 7); x.stroke(); x.lineWidth = 2; x.beginPath(); x.arc(cx, cy, 56, 0, 7); x.stroke();
  x.fillStyle = INK; x.beginPath();
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + (k * Math.PI) / 5, rr = k % 2 ? 19 : 46; x.lineTo(cx + rr * Math.cos(a), cy + rr * Math.sin(a)); }
  x.fill();
}

// The WANTED poster over the escape line: old paper round the edges, the clip playing through a window, and the words (wanted()) in the
// clear area on the side away from the faces: at its top (top), else at its foot. The payoff is never hidden. The paper left under the
// apps' bar gets small print; kind 2's window gets photo corners.
function poster(words, top, kind = 0, seed = 'wanted') {
  const c = createCanvas(W, H), x = c.getContext('2d'), r = rnd(seedOf(seed));
  x.fillStyle = '#e9d4a1'; x.fillRect(0, 0, W, H);
  for (let k = 0; k < 40; k++) { x.fillStyle = `rgba(120,80,30,${0.03 + r() * 0.05})`; x.beginPath(); x.arc(r() * W, r() * H, 20 + r() * 120, 0, 7); x.fill(); }
  const burn = x.createRadialGradient(W / 2, H / 2, 420, W / 2, H / 2, 1150);
  burn.addColorStop(0, 'rgba(80,40,10,0)'); burn.addColorStop(1, 'rgba(80,40,10,0.6)');
  x.fillStyle = burn; x.fillRect(0, 0, W, H);
  x.strokeStyle = INK; x.lineWidth = 5; x.strokeRect(24, 24, W - 48, H - 48);
  const by = top ? SAFE.y0 : SAFE.y1 - 10 - words.height, gap = 40; // the words' top
  const win = top ? { x: 64, y: by + words.height + gap, w: WIN, h: H - 210 - (by + words.height + gap) } : { x: 64, y: 64, w: WIN, h: by - gap - 64 };
  fine(x, top ? win.y + win.h + 10 : by + words.height + 30, H - 40, r);
  x.clearRect(win.x, win.y, win.w, win.h);
  x.drawImage(words, 64, by);
  x.strokeStyle = INK; x.lineWidth = 10; x.strokeRect(win.x - 5, win.y - 5, win.w + 10, win.h + 10);
  if (kind === 2) { // photo corners
    x.fillStyle = INK;
    for (const [px, py, sx, sy] of [[win.x, win.y, 1, 1], [win.x + win.w, win.y, -1, 1], [win.x, win.y + win.h, 1, -1], [win.x + win.w, win.y + win.h, -1, -1]]) {
      x.beginPath(); x.moveTo(px, py); x.lineTo(px + sx * 84, py); x.lineTo(px, py + sy * 84); x.closePath(); x.fill();
    }
  }
  return { image: c, win };
}

// The counter in the corner, one layout a reel (kind): CHARGES then the number in a red box, or the number first ("2 CHARGES"), on one
// dark plate no taller than the clear area above y 420 allows. The red box is as wide for 1 as for 9, so the tick never jumps.
function tally(n, kind = 0) {
  const p = 20, a = lg(kind && n === 1 ? 'CHARGE' : 'CHARGES', 84, { tracking: 0.04 }), b = lg(String(n), 84), ka = inkOf(a), kb = inkOf(b), box = Math.max(kb.w + 32, 64), h = ka.h + 2 * p + 4;
  const c = panel({ w: p + ka.w + 18 + box + 8, h, color: 'rgba(0,0,0,0.8)', radius: 12 }), x = c.getContext('2d'), bx = kind ? 8 : c.width - 8 - box;
  x.fillStyle = RED; x.beginPath(); x.roundRect(bx, 8, box, h - 16, 8); x.fill();
  put(x, b, bx + box / 2, { mid: h / 2 });
  put(x, a, kind ? 8 + box + 18 + ka.w / 2 : p + ka.w / 2, { mid: h / 2 });
  return c;
}

// A yellow evidence marker lettered like the exhibits in court, in one of three shapes (kind): a tent standing on the floor, EXHIBIT on
// its black band; a court sticker with the letter on its rule; a tag with the letter in a black box. Each word is centred on its ink in
// its own part (the letter used to be placed by its line box, so it rode up under the band and left the body's foot empty).
const YEL = '#f7cb16', BLK = '#111111';
function marker(letter, kind = 0) {
  const ex = st => lg('EXHIBIT', st.size, { tracking: 0.1, ...st }), lift = (x, f) => { x.save(); x.shadowColor = 'rgba(0,0,0,0.45)'; x.shadowBlur = 14; x.shadowOffsetY = 6; f(); x.restore(); };
  if (kind === 1) {
    const c = createCanvas(184, 222), x = c.getContext('2d');
    x.beginPath(); x.roundRect(14, 10, 156, 192, 14); lift(x, () => { x.fillStyle = YEL; x.fill(); }); x.lineWidth = 5; x.strokeStyle = BLK; x.stroke();
    x.lineWidth = 2; x.beginPath(); x.roundRect(25, 21, 134, 170, 8); x.stroke();
    const e = put(x, ex({ size: 34, color: BLK }), 92, { top: 38 });
    x.fillStyle = BLK; x.fillRect(48, 166, 88, 4);
    put(x, lg(letter, 104, { color: BLK }), 92, { mid: (e.y1 + 156) / 2 });
    return c;
  }
  if (kind === 2) {
    const c = createCanvas(296, 140), x = c.getContext('2d');
    x.beginPath(); x.moveTo(12, 66); x.lineTo(50, 18); x.lineTo(280, 18); x.lineTo(280, 114); x.lineTo(50, 114); x.closePath();
    lift(x, () => { x.fillStyle = YEL; x.fill(); }); x.lineWidth = 5; x.strokeStyle = BLK; x.stroke();
    x.save(); x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.arc(44, 66, 9, 0, 7); x.fill(); x.restore();
    x.lineWidth = 3; x.beginPath(); x.arc(44, 66, 9, 0, 7); x.stroke();
    x.fillStyle = BLK; x.beginPath(); x.roundRect(196, 26, 76, 80, 6); x.fill();
    put(x, ex({ size: 42, color: BLK }), 126, { mid: 66 });
    put(x, lg(letter, 84, { color: YEL }), 234, { mid: 66 });
    return c;
  }
  const c = createCanvas(180, 200), x = c.getContext('2d');
  x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.ellipse(90, 184, 86, 11, 0, 0, 7); x.fill();
  x.beginPath(); x.moveTo(37, 8); x.lineTo(143, 8); x.lineTo(170, 180); x.lineTo(10, 180); x.closePath();
  x.fillStyle = YEL; x.fill(); x.save(); x.clip(); x.fillStyle = BLK; x.fillRect(0, 0, 180, 48); x.restore();
  x.lineWidth = 5; x.strokeStyle = BLK; x.stroke();
  put(x, ex({ size: 30, color: YEL }), 90, { mid: 29 });
  put(x, lg(letter, 112, { color: BLK }), 90, { mid: 112 }); // the body runs 48 to 178: its middle is 113, a point up looks centred
  return c;
}

// A white flash that dies in five frames, at most 0.45 like the kit's flash tint (0.85 left a near-white frame on every stamp).
let FLASH;
const flash = t0 => ({ frames: (FLASH ??= [0.45, 0.2, 0.08, 0.03, 0].map(a => panel({ w: W, h: H, color: `rgba(255,255,255,${a})` }))), x: 0, y: 0, t0, t1: t0 + 5 / FPS + 0.02, over: true });

// Police lights on the two edges, outside the area the apps leave clear: red on the left and blue on the right, taking turns
// once every `period` frames. One canvas list per period, kept.
const LIGHTS = new Map();
function lights(period) {
  if (!LIGHTS.has(period)) {
    const side = (rgb, sign) => Array.from({ length: period }, (_, k) => {
      const a = Math.min(1, Math.max(0, sign * Math.cos((2 * Math.PI * k) / period) * 1.6)), c = createCanvas(150, H), x = c.getContext('2d'); // red is full on the first frame (the thumbnail)
      const g = x.createLinearGradient(sign > 0 ? 0 : 150, 0, sign > 0 ? 150 : 0, 0);
      g.addColorStop(0, `rgba(${rgb},${0.85 * a})`); g.addColorStop(0.35, `rgba(${rgb},${0.35 * a})`); g.addColorStop(1, `rgba(${rgb},0)`);
      x.fillStyle = g; x.fillRect(0, 0, 150, H);
      return c;
    });
    LIGHTS.set(period, [side('255,40,40', 1), side('40,110,255', -1)]);
  }
  return LIGHTS.get(period);
}

// How much of a w x h box at x, y lies on the boxes (faces, stamps), in square pixels.
const overlap = (boxes, x, y, w, h) => boxes.reduce((a, f) => a + Math.max(0, Math.min(f.x + f.w, x + w) - Math.max(f.x, x)) * Math.max(0, Math.min(f.y + f.h, y + h) - Math.max(f.y, y)), 0);
// Where a w x h box goes inside band without touching any of the boxes: row by row, nearest the preferred top edge (prefY) first,
// each row tried at the xs (centred, then against the band's left and right edges). With no free place, the place that covers the least.
function spot(w, h, boxes, band, prefY = band.y1 - h, xs = [Math.round((W - w) / 2), band.x0, band.x1 - w]) {
  const ys = [band.y1 - h];
  for (let y = band.y0; y + h < band.y1; y += 30) ys.push(y);
  ys.sort((a, b) => Math.abs(a - prefY) - Math.abs(b - prefY));
  let best = { x: xs[0], y: ys[0], cost: Infinity };
  for (const y of ys) for (const x of xs) {
    const cost = overlap(boxes, x, y, w, h);
    if (!cost) return { x, y, cost };
    if (cost < best.cost) best = { x, y, cost };
  }
  return best;
}
// The biggest stamp that lands off the boxes, near prefY: sizes tried from big to small.
function slam(str, boxes, band, { sizes = [180, 150, 120, 96], angle = -0.1, width = 660, prefY = 470, kind = 0 } = {}) {
  let s;
  for (const size of sizes) {
    const image = rubber(str, { size, angle, width, kind });
    s = { image, ...spot(image.width, image.height, boxes, band, prefY) };
    if (!s.cost) break;
  }
  return s;
}

async function dress({ total, shots, lines, owner, plan, facts }) {
  const under = [], over = [], busy = []; // busy: the stamps on screen, which captions keep off
  const of = b => shots.filter(s => s.b === b), end = b => Math.max(...of(b).map(s => s.t0 + s.dur));
  const facesIn = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - s.t0 - 0.3 && f.t <= s.start + b - s.t0 + 0.3));
  // The faces on screen from a to b seconds into the reel, in every shot that plays then (a caption can run over a cut).
  const faces = (a, b) => shots.filter(s => s.t0 < b && s.t0 + s.dur > a).flatMap(s => facesIn(s, Math.max(a, s.t0), Math.min(b, s.t0 + s.dur)));
  const payoff = shots.at(-1).payoff && shots.at(-1).kind !== 'card' ? shots.at(-1) : null;
  const hookEnd = shots[0].hook ? end(0) : 0;
  // Which layout each graphic takes (deal in dress.mjs): seeded by the roll, so a re-render matches and another roll looks different.
  const seed = [plan.title, ...shots.map(s => s.item?.hash ?? s.item?.id ?? '')].join('|'), layout = (kind, k, n) => deal(`${seed}|${kind}`, k, n);

  // The booking photo covers the greeting, and the camera goes off.
  if (hookEnd) {
    under.push({ image: await mugshot(owner, shots[0].item?.taken, facts.items, layout('booking', 2)[0]), x: 0, y: 0, t0: 0, t1: hookEnd, read: 'chrome' }); // the set: its name is said aloud
    over.push({ ...flash(0.3), sound: 'shutter' });
  }

  const shotAt = t => shots.find(s => t < s.t0 + s.dur - 1e-6) ?? shots.at(-1);
  // A face box is grown upward over the hair (22% of it): stamps and the poster's banner may cover that part, never the face itself.
  const core = (a, b) => faces(a, b).map(f => ({ ...f, y: f.y + f.h * 0.22, h: f.h * 0.78 }));
  const BAND = { ...SAFE, y0: 420 }; // the clear area under the counter
  // A stamp slams in with a thud and a flash, one impact (with the lights speeding up: group `hit <t0>`); captions keep off it.
  const hit = l => { const group = `hit ${l.t0}`; under.push({ ...l, enter: 'slam', sound: 'stamp', group }); busy.push({ x: l.x, y: l.y, w: l.image.width, h: l.image.height, t0: l.t0, t1: l.t1 }); over.push({ ...flash(l.t0), group }); };

  // Each charge is stamped big over its shot as the voice says it, off the faces. One said just after a cut lands on the cut (and the writer's shake).
  const charged = [...new Set(shots.filter(s => s.beat?.label && !s.payoff && !s.hook && s.kind !== 'card').map(s => s.b))];
  const stampKinds = layout('stamp', 3, charged.length + 2); // in screen order: ARRESTED, the charges, AT LARGE, so no two in a row match
  const marks = charged.map((b, k) => {
    const label = plan.beats[b].label, l = lines.find(x => x.b === b), t1 = end(b);
    let T = Math.max(of(b)[0].t0, Math.min(t1 - 0.4, l ? said(l, label) - 0.05 : of(b)[0].t0));
    if (T - shotAt(T).t0 < 0.3) T = shotAt(T).t0;
    hit({ ...slam(label, core(T, t1), BAND, { angle: [-0.13, 0.09, -0.06, 0.14, -0.1][k % 5], kind: stampKinds[k + 1] }), t0: T, t1 });
    return T;
  });
  // "Arrested" gets its own stamp, so the list opens with a hit; only a big one, with room left for the captions under it.
  const la = lines.find(x => x.b === charged[0] && /\barrested\b/i.test(x.text));
  if (la) {
    const T = said(la, 'arrested'), t1 = Math.min(marks[0], shotAt(T).t0 + shotAt(T).dur), s = slam('arrested', faces(T, t1), { ...BAND, y1: 1080 }, { sizes: [210, 170], angle: -0.07, kind: stampKinds[0] });
    if (t1 - T > 0.4 && !s.cost) hit({ ...s, t0: T, t1 });
  }
  // ponytail: the renderer shows a layer's first frame one frame late, so what runs on across a change (counter, lights) overlaps the next by a frame instead of blinking out
  const ONE = 1 / FPS;
  // The counter ticks 6 frames after its stamp, so one thing lands at a time.
  const TICK = 6 / FPS;
  const counter = layout('tally', 2)[0];
  marks.forEach((T, k) => over.push({ image: tally(k + 1, counter), x: 170, y: 300, t0: T + TICK, t1: (marks[k + 1] != null ? marks[k + 1] + TICK : payoff?.t0 ?? total) + ONE, enter: 'pop', read: 'chrome' }));

  // The statements are evidence: a lettered marker stands on the floor of each shot (low, under the captions), and the camera clicks.
  // They key off the beat (no charge label, not the hook or the payoff), never off the line saying "exhibit".
  const exhibits = shots.filter(s => !s.hook && !s.payoff && !s.beat?.label && s.kind !== 'card'), shapes = layout('exhibit', 3, exhibits.length);
  exhibits.forEach((s, k) => {
    const image = marker('ABCDEFGH'[k] ?? 'X', shapes[k]), t0 = s.t0 + 0.1, t1 = s.t0 + s.dur;
    const { x, y } = spot(image.width, image.height, faces(t0, t1), { ...BAND, y1: 1440 }, 1440 - image.height, [SAFE.x1 - image.width, SAFE.x0, Math.round((W - image.width) / 2)]);
    under.push({ image, x, y, t0, t1, enter: 'pop', sound: 'shutter' });
    busy.push({ x, y, w: image.width, h: image.height, t0, t1 });
  });

  // The escape line under a WANTED poster with a siren, up at least its reading time. On the plan after it the poster comes down, so the
  // payoff ends full screen, and AT LARGE with the escape hour lands on the last words.
  let up = null; // the poster's time and the clear part of its window
  if (payoff) {
    const l = lines.find(x => x.b === payoff.b), cut = l ? l.text.search(/[.!?]\s+\S/) : -1;
    const kind = layout('wanted', 3)[0], words = wanted(payoff.beat?.label ?? '', kind), need = readTime(saysOf(words));
    const down = cut > 0 ? Math.min(total - 0.8, Math.max(payoff.t0 + need, said(l, l.text.slice(cut + 1)))) : total, fs = core(payoff.t0, down);
    const top = overlap(fs, SAFE.x0, SAFE.y0, SAFE.x1 - SAFE.x0, words.height) <= overlap(fs, SAFE.x0, SAFE.y1 - 10 - words.height, SAFE.x1 - SAFE.x0, words.height);
    const { image, win } = poster(words, top, kind, seed);
    up = { t0: payoff.t0, t1: down, band: { ...SAFE, y0: Math.max(SAFE.y0, win.y) + 16, y1: Math.min(SAFE.y1, win.y + win.h) - 16 } };
    under.push({ image, x: 0, y: 0, t0: payoff.t0, t1: down, sound: 'siren', group: `hit ${payoff.t0}` });
    over.push({ ...flash(payoff.t0), group: `hit ${payoff.t0}` });
    const hour = hourOf(payoff.item?.taken);
    if (down < total) {
      over.push(flash(down));
      const T = Math.max(down + 0.5, Math.min(total - 0.5, l.t1 - 0.3));
      hit({ ...slam(hour ? `at large since ${hour}` : 'at large', core(T, total), BAND, { sizes: [200, 165, 130, 100], angle: -0.12, prefY: 760, kind: stampKinds.at(-1) }), t0: T, t1: total });
    }
  }

  // Captions a few words at a time, at the bottom of the clear area, moved off faces and stamps (over the booking photo: under the placard).
  const caps = [];
  for (const l of lines) for (const g of shareTime(groupWords(l.text, fits), l.t0, l.t1 - l.t0, 0.3)) {
    const image = text(g.text, CAP), booking = g.t0 < hookEnd;
    const band = booking ? { ...SAFE, y0: 1080 } : up && g.t0 >= up.t0 - 1e-6 && g.t0 < up.t1 ? up.band : BAND;
    const keepOff = booking ? [] : [...faces(g.t0, g.t1), ...busy.filter(b => b.t0 < g.t1 && b.t1 > g.t0)];
    const { x, y } = spot(image.width, image.height, keepOff, band);
    caps.push({ image, x, y, t0: g.t0, t1: g.t1, enter: 'pop', over: true });
  }

  // The lights speed up with every charge, and are at their fastest under the poster.
  const turns = [0, ...marks, ...(payoff ? [payoff.t0] : []), total], edge = [];
  for (let i = 0; i < turns.length - 1; i++) {
    if (turns[i + 1] - turns[i] < 0.05) continue;
    const [left, right] = lights(payoff && turns[i] >= payoff.t0 - 1e-6 ? 5 : [22, 16, 12, 9, 7, 6][Math.min(i, 5)]);
    const group = `hit ${turns[i]}`; // the lights speed up on the stamp's own impact
    edge.push({ frames: left, loop: true, x: 0, y: 0, t0: turns[i], t1: turns[i + 1] + ONE, over: true, group }, { frames: right, loop: true, x: W - 150, y: 0, t0: turns[i], t1: turns[i + 1] + ONE, over: true, group });
  }
  return [...under, ...over.filter(o => o.image), ...caps, ...over.filter(o => o.frames), ...edge];
}

const k = knobs(import.meta.url); // the quick knobs, in quandale.json (the Studio edits them)

export default {
  name: 'Quandale Dingle', montage: false, // every beat is a charge, the statement or the escape: code adds no montage of spare clips (lib/ai.mjs repair)
  // The model lines leave out the fixed frames (the greeting, "I have been arrested...", "I will be escaping"): the rule check sends back
  // any line that repeats seven words of an example, and the frames are meant to repeat.
  outline: k.outline,
  label: `The words the red stamp prints over the shot. On each charge beat: the charge exactly as the line says it, without "and" (two to four words). On the payoff: what he escapes, exactly as the line says it ("the trampoline"). "" on every other beat, the hook included.`,
  subs: one('arrest', 'The greeting over his booking photo, two or three charges stamped over spine items, one flat statement, the escape plan on the payoff.'),
  target: k.target, beats: k.beats,
  words: k.words, lineMax: k.lineMax,
  // Words a second (trimmed) of one reel's six lines: at 1.15 median 4.27, the escape line 4.75, over the 4.5 cap; at 1.0 median 4.1 and
  // the escape line 4.19. A four-word charge stays near 4.7 at any speed (Fish rushes fragments).
  voice: k.voice,
  bed: k.bed, captions: k.captions, sfx: k.sfx, owner: true,
  effects: ['punch', 'shake'], effectsMax: 6,
  sounds: {
    stamp: { synth: "aevalsrc='0.55*sin(2*PI*52*t)*exp(-10*t)+0.3*sin(2*PI*104*t)*exp(-16*t)+0.4*(2*random(0)-1)*exp(-55*t)':s=48000", secs: 0.6, vol: 1 }, // fired by the stamp on screen
    shutter: { synth: "aevalsrc='0.8*(2*random(0)-1)*(exp(-140*t)+gte(t,0.09)*exp(-140*(t-0.09)))':s=48000", secs: 0.35, vol: 0.8 }, // fired by the booking photo
    siren: { synth: "aevalsrc='0.4*sin(2*PI*760*t+85*sin(2*PI*1.7*t))*min(1,t*12)*min(1,(1.8-t)*5)':s=48000", secs: 1.8, vol: 0.55 }, // fired by the wanted poster
  },
  dress,
  // the voice stays on top of the effects; dress draws the captions; the payoff holds 2.4 s so AT LARGE SINCE 7 PM is read; a charge is
  // stamped when the line says it, so a long one the line does not say sends the plan back (P2), and the voice never waits for it
  look: { ...VOICED, outro: 2.4, clipVol: 0.25, voVol: 2.8, fxVol: 0.6, bedVol: k.look.bedVol, subtitles: false, punch: { zoom: 0.3 }, labelRead: 'said' },
};
