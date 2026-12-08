// GENRE DRESSING KIT. A genre file (lib/genres/<id>.mjs) may export
//   dress(ctx)            -> layers drawn over the footage (see README "Genre files" for ctx)
//   drawCard(card, ctx)   -> a W x H canvas for a beat that is a card instead of footage
// and draws them with these helpers, on @napi-rs/canvas. A layer is
//   { t0, t1, x, y, image | frames, enter, exit, from, dist, scale, loop, over, blur, sound, soundAt, group, name }
//   image: a canvas, shown with an entrance (ENTRANCES in text.mjs): 'cut' (default), 'fade', 'pop', 'slam', 'slide', 'rise', 'drift',
//          'wipe', 'band', 'zoom', 'track', 'type'. from ('left' | 'right' | 'top' | 'bottom'), dist (px) and scale tune it, or
//          enter: { kind, frames, from, dist, scale } tunes the entrance alone.
//   frames: a list of canvases of one size that play once from t0 (loop: true repeats them); the last one holds to t1
//   x, y: the top left corner on the 1080 x 1920 frame (whole pixels: motion lives inside the sprite). over: true draws it above the captions.
//   exit: how it leaves, a move's name or { kind, frames, ... }, played backwards with IN and over by t1. Without one it fades over
//          4 frames, unless t1 is on a picture cut or the reel's end (then it goes with the cut), it fills the whole frame (a card:
//          its end is a cut), or its own frames still play. 'cut': gone on the frame.
//   blur: false draws its moves without motion blur. sound: an effect fired on the entrance's contact frame (soundAt: frames after t0).
//   group: parts of one graphic share it (stagger), so crowded() does not count them twice. name: what crowded() calls it.
// A tint(...) goes in the same list: a full-screen flash, dim, grey or vignette done by ffmpeg under every layer.
import { createCanvas, loadImage, GlobalFonts } from '@napi-rs/canvas';
import { textCanvas, shown, SAFE, contactOf, FPS, OUT, CPS, readTime, reads, VARIABLE, placeOff, saysOf } from './text.mjs';

export { createCanvas, loadImage, SAFE, FPS };
export { LOW, clearOf, facesIn, onFace } from './text.mjs';
export { OUT, HIT, IN, MOVE, bez, backOut, spring, SETTLE, SPRING, inFrames, outFrames, ENTRANCES, contactOf } from './text.mjs';
export const W = 1080, H = 1920;

// Styled text: textCanvas options (font: any family in assets/fonts, 'TikTok Sans' unless said; weight; size; color, or a list of colours
// for a gradient; stroke, strokeColor, shadow, shadowColor, upper, spacing, maxWidth, maxLines, plate, pad) plus the house's edges:
//   tracking: letter-spacing as a share of the size (caps want 0.05 to 0.12; League Gothic +0.08 at 64 px and under, +0.02 at 150 and over)
//   outline: the one outline, a share of the size (0.07) or px (over 1), in outlineColor (the genre's ink, not black). Letters get at
//            least that much spacing so outlines never touch.
//   drop: the one shadow, offset not glowing: true for the house's (down 4 to 8 px, no blur, black at 45 %) or { x, y, blur, color }
//   shear: 0.2 leans it right like italics (display calls only)
// No glow and no gradient unless asked. The canvas can redraw itself wider (enter 'track') or typed in part (enter 'type'): one line.
const MISSING = new Set();
export function text(str, st = {}) {
  const line = shown(str), size = st.size ?? 96, font = st.font ?? 'TikTok Sans', weight = String(st.weight ?? '700');
  if (!MISSING.has(`${font}/${weight}`) && !VARIABLE.has(font.replace(/ /g, '')) && !GlobalFonts.families.some(f => f.family === font && f.styles.some(s => String(s.weight) === weight))) {
    MISSING.add(`${font}/${weight}`);
    console.warn(`text: no ${font} at weight ${weight} in assets/fonts, so the nearest face draws it`);
  }
  const ol = !st.outline ? 0 : st.outline < 1 ? st.outline * size : st.outline, track = st.spacing ?? (st.tracking ?? 0) * size;
  const drop = st.drop === true ? { x: 0, y: Math.round(Math.max(4, Math.min(8, size * 0.05))), blur: 0, color: 'rgba(0,0,0,0.45)' } : st.drop || null;
  const s0 = { ...st, font, weight, size, spacing: ol ? Math.max(track, ol) : track, drop, ...(ol ? { stroke: ol, strokeColor: st.outlineColor ?? st.strokeColor ?? '#15110d' } : {}) };
  const make = (s, part = line, tries) => { const c = textCanvas(part, s, tries); return st.shear ? Object.assign(shear(c, st.shear), { size: c.size, margin: c.margin, lines: c.lines }) : c; };
  const c = make(s0);
  return Object.assign(c, { chars: line.length, redraw: ({ spacing = 0, chars = line.length }) => make({ ...s0, size: c.size, spacing: s0.spacing + spacing, maxWidth: 1e5, maxLines: 1 }, line.slice(0, chars), 0) });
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
    const p = k / frames, v = from + (to - from) * OUT(Math.min(1, p * 1.6)), trail = from + (to - from) * OUT(p);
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

// A number counting from `from` to `to` over `frames` frames (15 to 18 reads best), slowing down as it arrives (OUT). format turns the number into the text.
export function counter({ from = 0, to, frames = 18, st = {}, format = n => String(Math.round(n)) }) {
  return { frames: sameSize(Array.from({ length: frames + 1 }, (_, k) => text(format(from + (to - from) * OUT(k / frames)), st))) };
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

// A lower third: a coloured tab, a name in poster type and a line under it, sliding 160 px in from the left as it fades in.
export function lowerThird({ title, sub = '', color = '#e8322b', w = 760 }) {
  const t = text(title, { font: 'League Gothic', weight: '400', size: 92, upper: true, maxWidth: w - 60 }), s = sub ? text(sub, { size: 40, maxWidth: w - 60 }) : null;
  const h = t.height + (s ? s.height - 10 : 0) + 24, c = createCanvas(w, h), ctx = c.getContext('2d');
  ctx.drawImage(panel({ w, h, color: 'rgba(10,10,10,0.82)' }), 0, 0);
  ctx.fillStyle = color; ctx.fillRect(0, 0, 18, h);
  ctx.drawImage(t, 30, 8);
  if (s) ctx.drawImage(s, 30, t.height - 4);
  return { image: c, enter: { kind: 'slide', dist: 160 }, from: 'left' };
}

// A flat plate behind words (a strap, a tag, a lower third), padded by the house rule: a third of the size above and below the line,
// half the size at the sides. One solid fill, square corners unless asked (12 to 16 for phone UI), and an optional tab of colour on its
// left edge (tabW px, a tenth of the size unless said).
export function plate(str, st = {}, { fill = 'rgba(14,15,18,0.9)', radius = 0, tab = null, tabW } = {}) {
  const t = text(str, st), m = t.margin ?? 0, px = Math.round(t.size * 0.5), py = Math.round(t.size * 0.33), tw = tab ? tabW ?? Math.max(6, Math.round(t.size * 0.1)) : 0;
  const c = panel({ w: tw + px * 2 + t.width - m * 2, h: py * 2 + t.height - m * 2, color: fill, radius }), ctx = c.getContext('2d');
  if (tab) { ctx.fillStyle = tab; ctx.fillRect(0, 0, tw, c.height); }
  ctx.drawImage(t, tw + px - m, py - m);
  return c;
}

// A number from 0 to 1 that is the same for the same seed every time (re-renders match).
export function seeded(seed) {
  let a = [...String(seed)].reduce((h, ch) => Math.imul(h ^ ch.charCodeAt(0), 16777619) >>> 0, 2166136261);
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
// Which of k layouts each of n graphics of one kind takes (a reel's stamps, its exhibits): the k shuffled by the seed and dealt in turn.
// The same seed deals the same (a re-render matches), another roll another order, and no two in a row share a layout. Seed it with the
// roll and the kind of graphic ('<items>|stamp').
export function deal(seed, k, n = 1) {
  const r = seeded(seed), order = [...Array(k).keys()];
  for (let i = k - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [order[i], order[j]] = [order[j], order[i]]; }
  return Array.from({ length: n }, (_, i) => order[i % k]);
}
// Where a canvas's ink is (alpha over 24), so words are centred on what shows: textCanvas centres a line's em box, so capitals without
// descenders (League Gothic) sit about 0.13 of the size above its middle, and a lone letter's side bearings are not its advance.
export function inkOf(c) {
  const { width: w, height: h } = c, d = c.getContext('2d').getImageData(0, 0, w, h).data;
  let x0 = w, y0 = h, x1 = 0, y1 = 0;
  for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (d[(y * w + x) * 4 + 3] > 24) { x0 = Math.min(x0, x); x1 = Math.max(x1, x + 1); y0 = Math.min(y0, y); y1 = y + 1; }
  if (x1 <= x0) { x0 = 0; y0 = 0; x1 = w; y1 = h; }
  return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0, cx: (x0 + x1) / 2, cy: (y0 + y1) / 2 };
}
// Ink printed by hand: a second copy offset by [x, y] px at 25 % (misregistration), then specks of dropout over `dropout` of it (8 to 15 %).
export function inked(c, { seed = 'ink', offset = [2.5, 2], dropout = 0.12 } = {}) {
  const [ox, oy] = offset, out = createCanvas(c.width + Math.ceil(Math.abs(ox)), c.height + Math.ceil(Math.abs(oy))), ctx = out.getContext('2d'), rnd = seeded(seed);
  ctx.globalAlpha = 0.25; ctx.drawImage(c, Math.max(0, ox), Math.max(0, oy));
  ctx.globalAlpha = 1; ctx.drawImage(c, Math.max(0, -ox), Math.max(0, -oy));
  ctx.globalCompositeOperation = 'destination-out';
  for (let k = 0, n = Math.round((dropout * out.width * out.height) / 9.6); k < n; k++) { // a speck is 0.8 to 2.6 px across: about 9.6 px² on average
    ctx.beginPath(); ctx.arc(rnd() * out.width, rnd() * out.height, 0.8 + rnd() * 1.8, 0, 2 * Math.PI); ctx.fill();
  }
  return out;
}

// A rubber stamp that slams in: words in poster type in a double box, turned a little. rough: true prints it by hand (inked).
export function stamp(str, { color = '#e8322b', size = 150, angle = -0.12, rough = false } = {}) {
  const t = text(str, { font: 'League Gothic', weight: '400', size, upper: true, color, spacing: 4, shadow: 0, stroke: 0 });
  const bw = t.width + 40, bh = t.height + 20, flat = createCanvas(bw, bh), b = flat.getContext('2d');
  b.strokeStyle = color; b.lineWidth = 10; b.strokeRect(5, 5, bw - 10, bh - 10); b.lineWidth = 4; b.strokeRect(20, 20, bw - 40, bh - 40);
  b.drawImage(t, 20, 10);
  const box = rough ? inked(flat, { seed: str }) : flat, { width: w, height: h } = box;
  const r = Math.abs(angle), cw = Math.ceil(w * Math.cos(r) + h * Math.sin(r)), ch = Math.ceil(w * Math.sin(r) + h * Math.cos(r));
  const c = createCanvas(cw + (cw % 2), ch + (ch % 2)), ctx = c.getContext('2d');
  ctx.translate(c.width / 2, c.height / 2); ctx.rotate(angle); ctx.drawImage(box, -w / 2, -h / 2);
  return { image: c, enter: 'slam' };
}

// A chat screenshot (an item with said_in_chat) is never shown: the renderer draws its lines as our own message thread instead, so no
// name in it can leak. chatCard is the flat ground (under look.cardUnder 'blur' the renderer lays the footage blurred instead), chatThread
// the caption, "a friend" and the bubbles, one block in the middle of the safe area. A genre restyles both with look.chat (any of CHAT's
// fields, plus caption: 'MESSAGE RECOVERED').
export const CHAT = { bg: ['#202127', '#0e0f13'], bubble: '#3a3b41', color: '#ffffff', label: 'rgba(255,255,255,0.55)', font: 'TikTok Sans', weight: '700', size: 64, caption: '', captionStyle: { size: 40, spacing: 6, color: 'rgba(255,255,255,0.7)' } };
export const chatCard = (st = {}) => panel({ w: W, h: H, color: { ...CHAT, ...st }.bg });
// One bubble: the words left-aligned, wrapped at `max` px.
function bubble(str, s, max) {
  const font = `${s.weight} ${s.size}px "${s.font}", "Helvetica Neue", Arial, sans-serif`, m = createCanvas(8, 8).getContext('2d');
  m.font = font;
  const lines = [];
  for (const w of str.split(' ')) { const next = lines.length ? `${lines.at(-1)} ${w}` : w; if (lines.length && m.measureText(next).width <= max) lines[lines.length - 1] = next; else lines.push(w); }
  const lh = Math.round(s.size * 1.22), px = Math.round(s.size * 0.62), py = Math.round(s.size * 0.42);
  const c = createCanvas(Math.ceil(Math.min(max, Math.max(...lines.map(l => m.measureText(l).width)))) + px * 2, lh * lines.length + py * 2), ctx = c.getContext('2d');
  ctx.fillStyle = s.bubble; ctx.beginPath(); ctx.roundRect(0, 0, c.width, c.height, Math.min(s.size * 0.8, c.height / 2)); ctx.fill();
  ctx.font = font; ctx.fillStyle = s.color; ctx.textBaseline = 'middle';
  lines.forEach((l, i) => ctx.fillText(l, px, py + lh * i + lh / 2));
  return c;
}
// Does the narrator read this chat text out? 75 % of its words are in the line (reads), and it is two words or more: a one-word bubble
// ("no", "ok", "lol") turns up in any number of lines that say something else.
export const quotes = (say, str) => shown(String(str ?? '')).split(' ').filter(w => /[\p{L}\p{N}]/u.test(w)).length >= 2 && reads(say, str);
// What a chat shows (pacing.md 4.9 rule 4): its lines without emoji, links or handles. The line the narrator reads out (say) alone,
// so the voice can go over it; else at most 2 bubbles and 80 characters, ending on the last (usually the doubt the payoff answers).
export function chatLines(said, say = '') {
  const lines = said.map(l => String(l).replace(/\p{Extended_Pictographic}|\p{Emoji_Modifier}|\p{Regional_Indicator}|[⃣‍️]/gu, '').replace(/\s+/g, ' ').trim()).filter(l => l && !/https?:|www\.|@\w/i.test(l));
  const quoted = lines.findLast(l => quotes(say, l));
  if (quoted) return [quoted];
  while (lines.length > 2 || (lines.length > 1 && lines.join('').length > 80)) lines.shift();
  return lines;
}
// Bubble k lands on the cut, each one 0.25 s plus its characters at CPS after the one before; the last is up its whole reading time.
const landings = (lines, t0) => lines.reduce((at, l, k) => [...at, k ? at.at(-1) + 0.25 + lines[k - 1].length / CPS : t0], []);
export const chatNeed = lines => (lines.length ? landings(lines, 0).at(-1) + readTime(lines.at(-1)) : 0);
// The layers for a chat shown from t0 for dur seconds, its bubbles landing at reading pace (a short slot never makes them faster: the
// timeline gives a chat chatNeed). The caption, "a friend" in the chat's own face and the bubbles are one block, centred both ways in the
// safe area above the captions' band, the bubbles left-aligned to each other like a real thread. Too many words: the type shrinks, then
// the earliest lines go.
export function chatThread(said, { t0 = 0, dur = 2, ...st } = {}) {
  const s0 = { ...CHAT, ...st }, bottom = 1080;
  const cap = s0.caption && text(s0.caption, { ...CHAT.captionStyle, ...s0.captionStyle, maxWidth: SAFE.x1 - SAFE.x0 }), above = cap ? cap.height + 16 : 0;
  let lines = chatLines(said);
  let s = s0, label, bubbles, height;
  for (;;) {
    label = text('a friend', { size: Math.round(s.size * 0.6), font: s.font, weight: s.weight, color: s.label, maxWidth: 600 });
    bubbles = lines.map(l => bubble(l, s, SAFE.x1 - SAFE.x0 - 120));
    height = above + label.height - 6 + bubbles.reduce((n, b) => n + b.height + 18, -18);
    if (height <= bottom - SAFE.y0 || lines.length <= 1) break;
    if (s.size > 40) s = { ...s, size: Math.round(s.size * 0.9) }; else lines = lines.slice(1);
  }
  const at = landings(lines, t0), x = Math.round((W - Math.max(label.width, ...bubbles.map(b => b.width))) / 2), group = `chat${++groups}`;
  let y = Math.max(SAFE.y0, Math.round(Math.min((SAFE.y0 + SAFE.y1 - height) / 2, bottom - height)));
  const out = cap ? [{ image: cap, x: Math.round((W - cap.width) / 2), y, t0, t1: t0 + dur, enter: 'fade', group, name: 'chat caption' }] : [];
  y += above;
  out.push({ image: label, x: x - 4, y, t0, t1: t0 + dur, enter: 'fade', group, name: 'chat label' });
  y += label.height - 6;
  bubbles.forEach((image, k) => { out.push({ image, x, y, t0: at[k], t1: t0 + dur, enter: 'rise', group, name: 'chat bubble', said: lines[k] }); y += image.height + 18; }); // said: its line, for its message sound (chatPings in sounds.mjs)
  return out;
}

// ---------------------------------------------------------------- staging: one thing at a time (motion.md 6.3 and 6.5)

// The parts of one graphic (a plate, then its words, then a label) in the order given, each entering `gap` frames after the one before
// (2; at most 4 parts), as one entrance: they share a group, so crowded() does not count them against each other.
let groups = 0;
export function stagger(parts, gap = 2) {
  const group = `g${++groups}`;
  return parts.map((p, k) => ({ ...p, t0: p.t0 + (k * gap) / FPS, group }));
}
const nameOf = l => l.name ?? (l.tint ? `${l.tint} tint` : `${(typeof l.enter === 'object' ? l.enter?.kind : l.enter) ?? (l.frames ? 'frames' : 'cut')} at ${Math.round(l.x ?? 0)},${Math.round(l.y ?? 0)}`);
// Unrelated entrances that start within `gap` frames of each other (6): [{ a, b, frames, says }]. Parts of one group do not count, nor a
// tint that starts on another layer's contact frame (its accent), nor what is already up on the first frame. It reports and moves nothing:
// the lower one should wait until 4 frames after the other's contact frame (words > title > HUD value > decoration).
export function crowded(layers, gap = 6) {
  const at = l => Math.round(l.t0 * FPS), starts = layers.filter(l => at(l) > 0).sort((p, q) => at(p) - at(q)), out = [];
  const accent = (t, o) => t.tint && Math.abs(at(t) - (at(o) + contactOf(o))) <= 1;
  for (let i = 0; i < starts.length; i++) for (let j = i + 1; j < starts.length && at(starts[j]) - at(starts[i]) < gap; j++) {
    const a = starts[i], b = starts[j];
    if ((a.group != null && a.group === b.group) || accent(a, b) || accent(b, a)) continue;
    out.push({ a, b, frames: at(b) - at(a), says: `${nameOf(a)} and ${nameOf(b)} ${at(b) - at(a)} frames apart at ${a.t0.toFixed(2)} s` });
  }
  return out;
}

// ---------------------------------------------------------------- off the faces (Konrad 2026-12-08: no graphic over anyone's face)

// render() runs every genre's layers through this before drawing them: whatever a genre left on a face moves up or down to the nearest
// clear place (placeOff in text.mjs), the parts of one graphic (a group) as one, a run of them in one place (a speech's subtitles) as one.
// Left where they are: tints, what fills the frame's height (a card, a flash, the police lights: there is nowhere to move it), and
// furniture (a group all read: 'chrome', such as a channel mark or a counter), which the others keep off. Returns { layers (a moved one is
// a new object), boxes: each graphic at rest, when it is up and what it says (chrome marked), which the captions keep off and pace checks }.
export function offFaces(layers, shots) {
  const im = l => l.image ?? l.frames?.at(-1), units = new Map();
  layers.forEach((l, i) => { const k = l.group ?? `#${i}`; if (!l.tint && im(l) && im(l).height < H * 0.75) units.set(k, [...(units.get(k) ?? []), l]); });
  const boxes = [...units.values()].map(ls => {
    const x = Math.min(...ls.map(l => l.x)), y = Math.min(...ls.map(l => l.y));
    return { ls, y0: y, x, y, w: Math.max(...ls.map(l => l.x + im(l).width)) - x, h: Math.max(...ls.map(l => l.y + im(l).height)) - y, t0: Math.min(...ls.map(l => l.t0)), t1: Math.max(...ls.map(l => l.t1)),
      chrome: ls.every(l => l.read === 'chrome'), says: ls.map(l => saysOf(im(l))).filter(Boolean).join(' ') || ls[0].name || 'a graphic' };
  });
  placeOff(boxes.filter(b => !b.chrome), shots, boxes.filter(b => b.chrome));
  const dy = new Map(boxes.flatMap(b => b.ls.map(l => [l, b.y - b.y0])));
  return { layers: layers.map(l => (dy.get(l) ? { ...l, y: l.y + dy.get(l) } : l)), boxes: boxes.map(({ ls, y0, ...b }) => b) };
}

// ---------------------------------------------------------------- tints: the whole picture, done by ffmpeg (render.mjs tintFilters)

// A full-screen tint, under every layer (a HUD over a dimmed picture stays bright), from t0 to t1 (the reel's end unless said):
//   flash      3 frames of `color` (white) at amount, then 0.2 / 0.45 and 0.08 / 0.45 of it (amount 0.45 at most)
//   dim        towards black by amount (0.42), in over 15 frames, out over 9
//   grey       the colour drains by amount (1 = none left), in over 18 frames, out over 9
//   vignette   the corners darken (amount 0.4 is ffmpeg's usual, 1 is black corners), in over 18, out over 9
// `in` frames ease with OUT and `out` frames with IN. It goes in the list dress() returns, like a layer, and may carry a sound.
export const TINTS = { flash: { amount: 0.45, color: 'white' }, dim: { amount: 0.42, in: 15, out: 9 }, grey: { amount: 1, in: 18, out: 9 }, vignette: { amount: 0.4, in: 18, out: 9 } };
export function tint(kind, { t0, t1 = Infinity, ...o } = {}) {
  if (!TINTS[kind]) throw new Error(`no tint "${kind}": use ${Object.keys(TINTS).join(', ')}`);
  return { ...TINTS[kind], ...o, tint: kind, t0, t1: kind === 'flash' ? t0 + 3 / FPS : t1 };
}
// At most 3 full-screen flashes a reel, never two within 1 s, never above 0.45 (WCAG 2.3.1; motion.md): the rest are left out, loudly.
export function capFlashes(tints) {
  let n = 0, last = -Infinity;
  return [...tints].sort((p, q) => p.t0 - q.t0).flatMap(tn => {
    if (tn.tint !== 'flash') return [tn];
    if (n >= 3 || tn.t0 - last < 1) { console.warn(`motion: the flash at ${tn.t0.toFixed(2)} s is left out (at most 3 a reel, 1 s apart)`); return []; }
    n++; last = tn.t0;
    return [{ ...tn, amount: Math.min(0.45, tn.amount ?? 0.45) }];
  });
}

// The card a style gets when it draws none of its own: its words in white poster type on black.
export function plainCard(card) {
  const c = createCanvas(W, H), ctx = c.getContext('2d');
  ctx.fillStyle = '#000000'; ctx.fillRect(0, 0, W, H);
  if (card?.text) { const t = text(card.text, { font: 'League Gothic', weight: '400', size: 170, upper: true, maxWidth: 860 }); ctx.drawImage(t, Math.round((W - t.width) / 2), Math.round((H - t.height) / 2)); }
  return c;
}
