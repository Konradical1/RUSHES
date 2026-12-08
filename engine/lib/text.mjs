// On-screen text and speaker pictures are drawn here, as short PNG sequences that ffmpeg lays over the video.
// This avoids depending on ffmpeg's own text filters, which many builds (including Homebrew's) lack.
//   words:   shown(), groupWords(), shareTime()   a line becomes groups of one to three words, each with its time on screen
//   drawing: textCanvas(), captionSprite(), faceSprite()   a pop-in or slide-in with the motion blur drawn into the frames
//   motion:  OUT, HIT, IN, MOVE, backOut(), spring(), inFrames()   the curves and lengths every move uses (research: motion.md)
//            ENTRANCES, exitOf(), contactOf()   how a dress layer comes in, leaves, and the frame it lands on (where its sound goes)
//            layerSprite()   a genre's dress layer (lib/dress.mjs) with its entrance and exit, or its own frames
//   placing: clearOf(), placeOff(), onFace(), facesIn()   texts and graphics off the faces under them (dress.mjs offFaces for a genre's layers)
import { createCanvas, GlobalFonts, loadImage } from '@napi-rs/canvas';
import { writeFile } from 'node:fs/promises';
import { existsSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

// The caption typeface ships with the engine (TikTok Sans Bold, SIL OFL 1.1, assets/fonts/OFL.txt),
// so a reel looks the same on every machine. A missing file must fail loudly, not fall back to Arial.
const FONT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'fonts', 'TikTokSans-Bold.ttf');
if (!GlobalFonts.registerFromPath(FONT, 'TikTok Sans') || !GlobalFonts.has('TikTok Sans')) throw new Error(`caption font did not load: ${FONT}`);
// The poster face of the app (League Gothic, SIL OFL 1.1, assets/fonts/LeagueGothic-OFL.md), for genre dressing. Optional: without it text falls back to TikTok Sans.
const POSTER = path.join(path.dirname(FONT), 'LeagueGothic-Regular.ttf');
if (existsSync(POSTER)) GlobalFonts.registerFromPath(POSTER, 'League Gothic');
// The genre faces (SIL OFL 1.1, each with its <Family>-OFL.txt), under their own names and weights: 'Courier Prime' 400 700,
// 'IBM Plex Sans Condensed' 500 600, 'Passion One' 700 900, 'Jost' any weight (one variable file), 'Kaushan Script', 'Lilita One',
// 'Barlow Condensed' 600 700, 'Londrina Solid' 900. A weight a family lacks gets its nearest.
for (const f of readdirSync(path.dirname(FONT))) if (f.endsWith('.ttf') && ![FONT, POSTER].includes(path.join(path.dirname(FONT), f))) GlobalFonts.registerFromPath(path.join(path.dirname(FONT), f));
// Families drawn from one variable file (Jost-Variable.ttf, as 'Jost'): every weight draws, though the font list shows only its default.
export const VARIABLE = new Set(readdirSync(path.dirname(FONT)).filter(f => f.endsWith('-Variable.ttf')).map(f => f.slice(0, -'-Variable.ttf'.length)));

// Every canvas remembers the words drawn on it (canvas.says, in order), and a canvas drawn onto another passes them on, so pace() in
// lib/pace.mjs can time the text a genre draws by itself without being told what it says. saysOf() reads it back.
{
  const ctx = Object.getPrototypeOf(createCanvas(1, 1).getContext('2d')), fill = ctx.fillText, draw = ctx.drawImage;
  ctx.fillText = function (str, ...rest) { (this.canvas.says ??= []).push(String(str)); return fill.call(this, str, ...rest); };
  ctx.drawImage = function (img, ...rest) { const w = img?.says && saysOf(img); if (w) (this.canvas.says ??= []).push(w); return draw.call(this, img, ...rest); };
}
// What a canvas says: letters drawn one at a time join into their words, and a second pass over the same text (a drop, a shadow) counts
// once. A genre that draws letters without their spaces sets canvas.says = [text] itself.
export function saysOf(c) {
  const s = (c?.says ?? []).filter((x, i, a) => x.length === 1 || x !== a[i - 1]), p = s.findIndex((_, k) => s.length % (k + 1) === 0 && s.every((x, i) => x === s[i % (k + 1)])) + 1;
  return s.slice(0, p).map(x => (x.length === 1 ? x : ` ${x} `)).join('').replace(/\s+/g, ' ').trim();
}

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

// A line as its sentences, for subtitles drawn a sentence at a time: a closing quote or bracket stays with its stop, and a piece with no
// letter or digit after the first (a "?!" after the stop) joins the one before, so no subtitle is a lone mark. ponytail: like the genres'
// old splitters it cuts at every stop, also after "Mr.", inside brackets or before a lowercase word ("Wait... and"); split only before a
// capital if a reel shows one.
export const sentences = str => (String(str).match(/[^.!?…]+(?:[.!?…]+["'”’)]*|$)/g) ?? []).map(p => p.trim()).filter(Boolean)
  .reduce((a, p) => (a.length && !/[\p{L}\p{N}]/u.test(p) ? [...a.slice(0, -1), `${a.at(-1)} ${p}`] : [...a, p]), []);

// ---------------------------------------------------------------- reading time (research: pacing.md rules every time number)

// Reading time is law: text the story needs stays fully on screen for readTime(text) seconds. ENTER for it to land, GLANCE to find it
// (the eyes settle about 0.33 s after a cut, plus one fixation), its characters at CPS (CPS_CAPS for capitals: they read slower), DWELL
// before it goes (pacing.md's SETTLE: that name is the motion curve below); never under GLANCE_MIN. Typed text counts from its last letter (one a frame) instead of ENTER.
export const ENTER = 0.2, GLANCE = 0.5, CPS = 15, CPS_CAPS = 13, DWELL = 0.3, GLANCE_MIN = 1.2;
// A shot that carries a line or text lasts SHOT_MIN (settle 0.33 s, about 1 s to recognise a picture, 0.3); a silent photo STILL_MIN.
export const SHOT_MIN = 1.6, STILL_MIN = 1.2;
// A plain photo with no words in a music-led reel may flash by, but for FLASH_MIN at least (2026-12-08, Konrad: 0.6 s flexing photos went
// "really quick... I like it quick, but just not that quick"). A screenshot is read, never flashed: STILL_MIN.
export const FLASH_MIN = 0.75;
// Quiet before the payoff's line and the hold after its last word; the most of a narrated reel the voice may fill.
export const PRE_PAYOFF = 0.5, POST_PAYOFF = 1.2, TALK_MAX = 0.7;
export const isCaps = s => /\p{Lu}/u.test(s) && s === s.toUpperCase();
export function readTime(str, { caps = isCaps(shown(String(str ?? ''))), typed = false } = {}) {
  const n = shown(String(str ?? '')).length;
  return n ? Math.max(GLANCE_MIN, (typed ? n / FPS : ENTER) + GLANCE + n / (caps ? CPS_CAPS : CPS) + DWELL) : 0;
}
// One or two fixations: 16 characters and 3 words at most. Only such text may sit under a voice that says something else.
export const glanceable = str => { const s = shown(String(str ?? '')); return s.length <= 16 && s.split(' ').length <= 3; };
// Does the line say this text? 75 % of its words in the line: then the voice reads it to the viewer, who needs no time of their own.
const NUMBER = Object.fromEntries('zero one two three four five six seven eight nine ten'.split(' ').map((w, i) => [w, String(i)])); // "Round one" reads "ROUND 1"
const tokens = s => (shown(String(s ?? '')).toLowerCase().replace(/[’']/g, '').match(/[\p{L}\p{N}]+/gu) ?? []).map(w => NUMBER[w] ?? w);
export function reads(line, str) {
  const heard = new Set(tokens(line)), w = tokens(str);
  return w.length > 0 && w.filter(x => heard.has(x)).length >= 0.75 * w.length;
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
  // color may be a list of colours: a gradient from the top of each line to its bottom. drop is one offset shadow { x, y, blur, color }.
  const { font = 'Georgia', size = 64, weight = '400', italic = false, color = '#ffffff', stroke = 0, strokeColor = '#000000', shadow = 0, shadowColor = 'rgba(0,0,0,0.6)', drop = null, maxWidth = 920, lineHeight = 1.2, upper = false, spacing = 0, maxLines = 3, plate = null, pad = 0, align = 'center' } = st;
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
  // As many lines as the words need, broken by meaning (design.md 2.3): a line ends at a comma or a full stop when it can (and no line is
  // then under 10 letters: never "We / said..."), never on a short word ("later, the / filter"), and otherwise as even as they come. Up to 3.
  if (lines.length > 1 && lines.length <= 3) {
    const words = str.split(' '), wide = l => measure.measureText(l).width;
    const cost = ls => Math.max(...ls.map(wide)) / maxWidth + ls.slice(0, -1).reduce((c, l) => c + (WEAK.has(l.split(' ').at(-1).toLowerCase()) ? 2 : /[.,!?;:]$/.test(l) && ls.every(x => x.length >= 10) ? -1 : 0), 0);
    let best = null;
    const walk = (i, ls) => {
      if (ls.length === lines.length - 1) { const all = [...ls, words.slice(i).join(' ')], c = wide(all.at(-1)) <= maxWidth && cost(all); if (c !== false && (!best || c < best.c)) best = { all, c }; return; }
      for (let j = i + 1; j < words.length && wide(words.slice(i, j).join(' ')) <= maxWidth; j++) walk(j, [...ls, words.slice(i, j).join(' ')]);
    };
    walk(0, []);
    if (best) lines = best.all;
  }
  const widest = Math.max(...lines.map(l => measure.measureText(l).width));
  if (tries > 0 && (lines.length > maxLines || widest > maxWidth)) return textCanvas(text, { ...st, size: Math.round(size * 0.82) }, tries - 1);
  if (widest > maxWidth && size > 16) return textCanvas(text, { ...st, size: Math.max(16, Math.floor(size * maxWidth / widest)) }, 0);
  const margin = Math.ceil(stroke + shadow * 2 + 6 + pad * 2 + (drop ? Math.max(Math.abs(drop.x ?? 0), Math.abs(drop.y ?? 0)) + (drop.blur ?? 0) : 0));
  const lh = Math.round(size * lineHeight);
  const w = Math.ceil(widest) + margin * 2;
  const h = lh * lines.length + margin * 2;
  const canvas = createCanvas(w + (w % 2), h + (h % 2));
  const ctx = canvas.getContext('2d');
  setup(ctx);
  ctx.textAlign = align === 'left' ? 'left' : 'center'; // align: 'left' lines up the lines' left edges (a message, a card), as broken above
  ctx.textBaseline = 'middle';
  ctx.lineJoin = 'round';
  if (plate) {
    ctx.fillStyle = plate;
    ctx.beginPath();
    ctx.roundRect(margin / 2, margin / 2, canvas.width - margin, canvas.height - margin, pad ? 22 : 14);
    ctx.fill();
  }
  lines.forEach((line, i) => {
    const x = align === 'left' ? margin : canvas.width / 2 + spacing / 2;
    const y = margin + lh * i + lh / 2;
    if (drop) { ctx.shadowColor = drop.color ?? 'rgba(0,0,0,0.45)'; ctx.shadowBlur = drop.blur ?? 0; ctx.shadowOffsetX = drop.x ?? 0; ctx.shadowOffsetY = drop.y ?? 6; }
    else if (shadow) { ctx.shadowColor = shadowColor; ctx.shadowBlur = shadow; ctx.shadowOffsetY = Math.round(shadow / 4); }
    if (stroke) { ctx.lineWidth = stroke * 2; ctx.strokeStyle = strokeColor; ctx.strokeText(line, x, y); ctx.shadowColor = 'transparent'; }
    if (Array.isArray(color)) {
      const g = ctx.createLinearGradient(0, y - size / 2, 0, y + size / 2);
      color.forEach((c, k) => g.addColorStop(k / Math.max(1, color.length - 1), c));
      ctx.fillStyle = g;
    } else ctx.fillStyle = color;
    ctx.fillText(line, x, y);
    bleepBars(ctx, line, align === 'left' ? x : x - ctx.measureText(line).width / 2, y, size, stroke);
  });
  return Object.assign(canvas, { size, margin, lines: lines.length }); // what it was drawn at, after any shrinking (dress.mjs redraws from it)
}

// Every "[bleep]" in a drawn line (its left edge at left) is covered by a black bar the width of the word, the way a name is blacked out.
function bleepBars(ctx, line, left, y, size, stroke) {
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
const lerp = (a, b, e) => a + (b - a) * e;

// ---------------------------------------------------------------- motion: curves and lengths (research: motion.md, the binding spec)

export const FPS = 30;
// CSS cubic-bezier(x1, y1, x2, y2) as an easing from 0 to 1: solve x(u) = p by Newton (bisection where the curve is flat), return y(u).
export function bez(x1, y1, x2, y2) {
  const cx = 3 * x1, bx = 3 * (x2 - x1) - cx, ax = 1 - cx - bx, cy = 3 * y1, by = 3 * (y2 - y1) - cy, ay = 1 - cy - by;
  const X = u => ((ax * u + bx) * u + cx) * u, Y = u => ((ay * u + by) * u + cy) * u, dX = u => (3 * ax * u + 2 * bx) * u + cx;
  return p => {
    if (!(p > 0)) return 0;
    if (p >= 1) return 1;
    let u = p;
    for (let i = 0; i < 8; i++) { const e = X(u) - p, d = dX(u); if (Math.abs(e) < 1e-7 || Math.abs(d) < 1e-6) break; u -= e / d; }
    if (!(Math.abs(X(u) - p) < 1e-5)) { let lo = 0, hi = 1; for (let i = 0; i < 40; i++) { u = (lo + hi) / 2; if (X(u) < p) lo = u; else hi = u; } }
    return Y(u);
  };
}
export const OUT = bez(0.25, 1, 0.5, 1); // every entrance that slides, rises, fades or grows: fast start, long soft landing (ease-out quart)
export const HIT = bez(0.16, 1, 0.3, 1); // slams, drops, impacts, bands opening (ease-out expo)
export const IN = bez(0.4, 0, 1, 1); // every exit: gathers speed and leaves at full speed
export const MOVE = bez(0.4, 0, 0.2, 1); // something already on screen moving to a new place
// Linear (p itself) is only for motion that never starts or stops in view: a map's scroll, a slow push on a held card, typing.

// Back-out that peaks at exactly 1 + o (0.04 is 4 % past the target) and comes back. Overshoot goes on scale only, never on a long move.
const backPeak = s => { const q = (-2 * s) / (3 * (s + 1)); return 1 + (s + 1) * q ** 3 + s * q ** 2; };
export function backOut(o) {
  let lo = 0, hi = 10;
  for (let i = 0; i < 50; i++) { const m = (lo + hi) / 2; if (backPeak(m) - 1 < o) lo = m; else hi = m; }
  const s = (lo + hi) / 2;
  return p => (!(p > 0) ? 0 : p >= 1 ? 1 : back(p, s));
}
// A spring from 0 to 1 (Apple's numbers: d the perceptual duration in seconds, bounce 0 for none; never above 0.3) as an easing over its
// own length: e.frames is the frames it takes to stay within 0.2 % of 1, where it snaps to exactly 1.
export function spring(d = 0.4, bounce = 0) {
  const w = (2 * Math.PI) / d, z = 1 - bounce, wd = w * Math.sqrt(Math.max(0, 1 - z * z));
  const f = z >= 1 ? t => 1 - Math.exp(-w * t) * (1 + w * t) : t => 1 - Math.exp(-z * w * t) * (Math.cos(wd * t) + ((z * w) / wd) * Math.sin(wd * t));
  let frames = 0;
  for (let k = 0; k < 120; k++) if (Math.abs(1 - f(k / FPS)) > 0.002) frames = k + 1;
  return Object.assign(p => (!(p > 0) ? 0 : p >= 1 ? 1 : f((p * frames) / FPS)), { frames });
}
export const SETTLE = spring(0.4, 0.1); // a value or a position that moves after it is on screen: 12 frames, no visible overshoot
export const SPRING = spring(0.35, 0.3); // the one playful move a genre may have: 16 frames, 4.5 % over. Never for a slam (it starts slow)
// Frames for an entrance that travels px (a scale change counts as max(w, h) * change / 2): 5 for a nudge, 10 across the frame, 12 at most.
// An exit takes about 70 % of that.
export const inFrames = px => Math.max(4, Math.min(12, Math.round(5 + 2.2 * Math.log(1 + px / 100))));
export const outFrames = px => Math.max(3, Math.round(0.7 * inFrames(px)));

// The motion, in numbers. Frames are 1/30 s. SHUTTER is the part of each frame the "camera" is open: 0.5 is film's 180 degree shutter.
export const SHUTTER = 0.5;
export const POP = { frames: 6, from: 0.55, over: 2.2, rise: 0.3, fade: 0.18 }; // captions: scale 0.55 -> 1.08 -> 1 in 0.2 s, rising 0.3 of the font size, solid after the first 0.04 s
export const SLIDE = { frames: 7, over: 1.4, from: 0.8, pop: 2.4, exit: 3, height: 440 }; // speakers: from off their own edge, 7 % past their place and back, growing 0.8 -> 1.04 -> 1; leave in 0.1 s

// A picture as a pose draws it: text() pictures redraw their words wider (spacing, px added) or typed in part (chars, 0 to 1). Cached.
const REDRAWN = new WeakMap();
function drawn(img, { spacing, chars }) {
  if ((spacing == null && chars == null) || !img.redraw) return img; // not from text(): the move still fades and scales, the letters stay
  const n = chars != null ? Math.min(img.chars, Math.floor(chars * img.chars) + 1) : null, key = n != null ? `c${n}` : `s${Math.round(spacing * 2) / 2}`;
  let m = REDRAWN.get(img);
  if (!m) REDRAWN.set(img, (m = new Map()));
  if (!m.has(key)) m.set(key, img.redraw(n != null ? { chars: n } : { spacing: Math.round(spacing * 2) / 2 }));
  return m.get(key);
}
// Draws `img` at a pose: its anchor (ax, ay) at (x, y), scaled by s (and sx, sy on top), at opacity a, uncovered up to reveal (0 to 1)
// from the `from` side. A typed part sits on the full line's left edge; a wider redraw stays centred.
function put(ctx, img, ax, ay, p, share) {
  const { x, y, s = 1, sx = 1, sy = 1, a = 1, reveal = 1, from = 'left' } = p, im = drawn(img, p);
  const dx = -ax - (p.chars != null ? 0 : (im.width - img.width) / 2), dy = -ay - (im.height - img.height) / 2, w = im.width, h = im.height;
  ctx.globalAlpha = Math.max(0, Math.min(1, a)) * share;
  ctx.setTransform(s * sx, 0, 0, s * sy, x, y);
  if (reveal >= 1) return ctx.drawImage(im, dx, dy);
  if (!(reveal > 0)) return;
  ctx.save();
  ctx.beginPath();
  ctx.rect(...{ left: [dx, dy, w * reveal, h], right: [dx + w * (1 - reveal), dy, w * reveal, h], top: [dx, dy, w, h * reveal], bottom: [dx, dy + h * (1 - reveal), w, h * reveal] }[from]);
  ctx.clip();
  ctx.drawImage(im, dx, dy);
  ctx.restore();
}
// The frames of a moving picture: intro.frames moving frames, the frame at rest (unless rest is null), then exit.frames moving frames.
// pose(p) gives the picture's pose (see put) for p from 0 to 1. Exit frames are taken one step in, so the first is already on its way
// and the last still shows a little; an exit's src(k) gives frame k its own picture (a genre's frames, still playing as they leave).
// Motion blur is real: each moving frame is the average of the picture at up to 64 moments inside that frame's exposure (blur: false, one).
function framesOf(img, { cw, ch, ax, ay, rest, intro, exit, blur = true }) {
  const moving = ({ frames: n, pose, src }, k, after) => {
    const im = src ? src(k) : img, c = createCanvas(cw, ch), ctx = c.getContext('2d');
    const at = j => (k + after + j * SHUTTER) / (n + after), a = pose(at(0)), b = pose(at(1)), dim = Math.max(im.width, im.height);
    const travel = Math.hypot(b.x - a.x, b.y - a.y) + (Math.abs((b.s ?? 1) - (a.s ?? 1)) + Math.abs((b.sx ?? 1) - (a.sx ?? 1)) + Math.abs((b.sy ?? 1) - (a.sy ?? 1))) * dim / 2
      + Math.abs((b.reveal ?? 1) - (a.reveal ?? 1)) * dim + Math.abs((b.spacing ?? 0) - (a.spacing ?? 0)) * (img.chars ?? 1) / 2;
    const N = !blur ? 1 : 2 ** Math.ceil(Math.log2(Math.max(4, Math.min(64, travel / 2.4)))); // a copy every 2 px or so (at 4 px the blur shows as stripes)
    if (N === 1) { put(ctx, im, ax, ay, pose(at(0.5)), 1); return c; }
    // The copies are averaged in floats: adding up N faint 8-bit copies rounded each one, which turned a moving gold band a different
    // gold (246,200,74 came out 240,208,80) and flicked back on the frame it landed.
    const sum = new Float32Array(cw * ch * 4), t = createCanvas(cw, ch).getContext('2d');
    for (let j = 0; j < N; j++) {
      t.setTransform(1, 0, 0, 1, 0, 0); t.clearRect(0, 0, cw, ch);
      put(t, im, ax, ay, pose(at((j + 0.5) / N)), 1);
      const d = t.getImageData(0, 0, cw, ch).data;
      for (let i = 3; i < d.length; i += 4) { const w = d[i]; if (w) { sum[i - 3] += d[i - 3] * w; sum[i - 2] += d[i - 2] * w; sum[i - 1] += d[i - 1] * w; sum[i] += w; } }
    }
    const out = ctx.createImageData(cw, ch), o = out.data;
    for (let i = 3; i < o.length; i += 4) { const w = sum[i]; if (w) { o[i - 3] = sum[i - 3] / w; o[i - 2] = sum[i - 2] / w; o[i - 1] = sum[i - 1] / w; o[i] = w / N; } }
    ctx.putImageData(out, 0, 0);
    return c;
  };
  const still = rest && createCanvas(cw, ch);
  if (still) put(still.getContext('2d'), img, ax, ay, rest, 1);
  return [
    ...Array.from({ length: intro?.frames ?? 0 }, (_, k) => moving(intro, k, 0)),
    ...(still ? [still] : []),
    ...Array.from({ length: exit?.frames ?? 0 }, (_, k) => moving(exit, k, 1)),
  ];
}
// Writes frames as a numbered PNG sequence; each distinct canvas is encoded once however often it is used (a HUD's cached frames, a held pose).
const PNG = new WeakMap();
async function writeFrames(base, list) {
  const digits = Math.max(2, String(list.length - 1).length);
  for (const c of list) if (!PNG.has(c)) PNG.set(c, c.encode('png'));
  await Promise.all(list.map(async (c, i) => writeFile(`${base}_${String(i).padStart(digits, '0')}.png`, await PNG.get(c))));
  return `${base}_%0${digits}d.png`;
}
async function sequence(base, img, o) {
  return { pattern: await writeFrames(base, framesOf(img, o)), w: o.cw, h: o.ch, intro: o.intro?.frames ?? 0, exit: o.exit?.frames ?? 0 };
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

// How a dress layer comes in and leaves (see lib/dress.mjs for the layer shape). Each move has its frames in and out (a number, or worked
// out from the picture and the layer), its contact frame (where it lands: the layer's sound fires there) and state(e), the picture at
// progress e (0 away, 1 at rest). The entrance runs state with its curve (ease, OUT unless said) or its own pose(p); an exit runs state
// backwards with IN, or the move named in `leave`. A layer's from, dist and scale tune a move; so do the same keys in an object
// enter / exit, { kind: 'rise', frames: 9, dist: 24 }, which tune only that end.
const SIDE = { left: [-1, 0], right: [1, 0], top: [0, -1], bottom: [0, 1] };
const slideFrom = (l, img) => (l.dist != null ? SIDE[l.from ?? 'left'].map(v => v * l.dist) : { left: [-(l.x + img.width), 0], right: [1080 - l.x, 0], top: [0, -(l.y + img.height)], bottom: [0, 1920 - l.y] }[l.from ?? 'left']);
const nudge = (e, l, side) => { const [dx, dy] = SIDE[l.from ?? side].map(v => v * (l.dist ?? 16) * (1 - e)); return { x: dx, y: dy }; };
const POPS = backOut(0.15); // pop's scale: 0.8 -> 1.03 -> 1
const move = m => ({ ease: OUT, ...m, pose: m.pose ?? ((p, img, l) => m.state((m.ease ?? OUT)(p), img, l)) });
export const ENTRANCES = {
  cut: null,
  fade: move({ frames: 5, out: 4, contact: 0, state: e => ({ a: e }) }),
  // a small thing that appears (a tag, a bubble): scale 0.8 -> 1.03 -> 1 while it rises 12 px, solid by frame 2
  pop: move({ frames: 6, out: 4, contact: 2, state: e => ({ y: 12 * (1 - e), s: lerp(0.8, 1, e), a: e }),
    pose: p => ({ y: 12 * (1 - OUT(p)), s: lerp(0.8, 1, POPS(p)), a: OUT(Math.min(1, p * 3)) }) }),
  // a stamp or a call: from 1.4 times its size to rest in 4 frames (HIT), solid by frame 2, then a 1.5 % settle (1, 0.985, 0.995, 1).
  // It leaves by shrinking to 0.92 as it fades.
  slam: move({ frames: 7, out: 5, contact: 2, state: e => ({ s: lerp(0.92, 1, e), a: e }),
    pose: p => { const u = p * 7; if (u < 4) return { s: lerp(1.4, 1, HIT(u / 4)), a: OUT(Math.min(1, u / 2)) }; const v = (u - 4) / 3; return { s: 1 - 0.032 * Math.sin(Math.PI * v) * (1 - v) ** 1.5 }; } }),
  // from off its own edge of the frame (from: left, right, top, bottom), or `dist` px with a fade; never past its place. It lands
  // softly, with no frame of impact, so its sound (a whoosh) goes with its start.
  slide: move({ frames: (img, l) => inFrames(Math.hypot(...slideFrom(l, img))), out: (img, l) => outFrames(Math.hypot(...slideFrom(l, img))), contact: 0,
    state: (e, img, l) => { const [dx, dy] = slideFrom(l, img); return { x: dx * (1 - e), y: dy * (1 - e), ...(l.dist != null ? { a: e } : {}) }; } }),
  // fade plus 16 px (dist) up from below (from); leaves the way it came
  rise: move({ frames: 7, out: 5, contact: 3, state: (e, img, l) => ({ ...nudge(e, l, 'bottom'), a: e }) }),
  // the documentary's calm version of rise: 12 frames, solid two thirds of the way in
  drift: move({ frames: 12, out: 8, contact: 4, state: (e, img, l) => ({ ...nudge(e, l, 'bottom'), a: e }), pose: (p, img, l) => ({ ...nudge(OUT(p), l, 'bottom'), a: OUT(Math.min(1, p * 1.5)) }) }),
  // uncovered through a mask from the `from` side (a strap, a plate, a band): nothing moves, so nothing smears
  wipe: move({ frames: 8, out: 6, contact: 3, state: (e, img, l) => ({ reveal: e, from: l.from ?? 'left' }) }),
  // a full-width band that opens from its centre line and closes back to it: no travel, so no edge ever shows a gap
  band: move({ frames: 8, out: 6, contact: 3, ease: HIT, state: e => ({ sy: e }) }),
  // grows from `scale` (0.92) as it fades in; as an exit it shrinks away (a stamp's exit)
  zoom: move({ frames: 9, out: 5, contact: 3, state: (e, img, l) => ({ s: lerp(l.scale ?? 0.92, 1, e), a: e }) }),
  // a title word whose letters close up: spacing from +24 px (dist) to its own, scale 1.04 -> 1, solid by frame 6 (needs text())
  track: move({ frames: 14, out: 6, contact: 6, state: (e, img, l) => ({ spacing: (l.dist ?? 24) * (1 - e), s: lerp(1.04, 1, e), a: e }),
    pose: (p, img, l, n = 14) => { const e = OUT(p); return { spacing: (l.dist ?? 24) * (1 - e), s: lerp(1.04, 1, e), a: OUT(Math.min(1, (p * n) / 6)) }; } }),
  // one line typed at cps letters a second (30), from its first letter on frame 0 (needs text()); it leaves with a fade
  type: move({ frames: (img, l) => Math.max(1, Math.ceil(((img.chars ?? 1) * FPS) / (l.cps ?? 30))), out: 6, contact: 0, leave: 'fade',
    state: e => ({ chars: e }), pose: (p, img, l, n = 1) => ({ chars: Math.floor(p * n + 1e-6) / n }) }),
};

// A layer's entrance or exit: { kind, m (the move), o (the layer with that end's own keys on top), n (its frames) }, or null for a cut.
export function moveOf(l, end, img = l.image) {
  const v = end === 'enter' ? l.enter ?? 'cut' : l.exit;
  if (!v || v === 'cut') return null;
  const kind = typeof v === 'string' ? v : v.kind;
  let m = ENTRANCES[kind];
  if (m === undefined) throw new Error(`no ${end === 'enter' ? 'entrance' : 'exit'} "${kind}": use ${Object.keys(ENTRANCES).join(', ')}`);
  if (end === 'exit' && m?.leave) m = ENTRANCES[m.leave];
  if (!m) return null;
  const o = typeof v === 'string' ? l : { ...l, ...v }, def = end === 'enter' ? m.frames : m.out;
  const n = typeof v === 'object' && v.frames != null ? v.frames : typeof def === 'function' ? def(img, o) : def;
  return { kind, m, o, n: Math.max(1, Math.round(n)), contact: typeof def === 'number' ? Math.round((m.contact * n) / def) : m.contact };
}
// How a layer leaves: its own exit (null or 'cut': gone on the frame); with none, a 4-frame fade (design.md: nothing blinks off mid-shot),
// except when it ends on a picture cut or the reel's end (it goes with the cut), it fills the frame (a card drawn as a layer: its end is
// a cut, and fading it would show the clip under it), or its own frames are still playing (a flash, a spark).
export function exitOf(l, { cuts = [], total = Infinity } = {}) {
  if (l.exit !== undefined) return l.exit === 'cut' ? null : l.exit;
  const t1 = Math.min(l.t1, total), near = t => Math.abs(t - t1) <= 2 / FPS, im = l.image ?? l.frames?.[0];
  if (near(total) || cuts.some(near) || (im?.width >= 1080 && im?.height >= 1920)) return null;
  if (l.frames?.length && !l.loop && Math.round(t1 * FPS) - Math.round(l.t0 * FPS) < l.frames.length + 4) return null;
  return 'fade';
}
// The frame a layer lands on, from its first: its entrance's contact frame (slam 2, pop 2, rise 3, band 3, a cut or a tint 0), or
// soundAt for frames a genre drew itself. soundTime is when its sound fires on the reel.
export const contactOf = l => l.soundAt ?? (l.frames?.length ? 0 : moveOf(l, 'enter')?.contact ?? 0);
export const soundTime = l => l.t0 + contactOf(l) / FPS;

// A dress layer as a sprite. win is how many frames it is on screen, exit how it leaves (exitOf). Its own `frames` play once from t0
// (or over and over with loop) and the last one holds; an `image` gets its entrance. The exit takes the last frames of the window,
// drawn from whatever was showing then. The returned w, h are the picture at rest; the sprite is padX, padY larger on its top and left,
// so the overlay goes at (layer x - padX, layer y - padY), and it plays `exit` frames after the frame at rest.
export async function layerSprite(base, l, { win = Infinity, exit = exitOf(l) } = {}) {
  const own = l.frames?.length ? l.frames : null, img = own ? own.at(-1) : l.image, { width: w, height: h } = img;
  const enter = own ? null : moveOf(l, 'enter', img), out = exit ? moveOf({ ...l, exit }, 'exit', img) : null;
  // the exit needs the entrance and one frame at rest before it (a genre's frames may still be playing), and a few frames to be seen
  let E = out ? Math.min(out.n, win - (own ? 1 : (enter?.n ?? 0) + 1)) : 0;
  if (E < 2 || (own && l.loop && !Number.isFinite(win))) E = 0;
  const full = r => ({ x: 0, y: 0, s: 1, sx: 1, sy: 1, a: 1, ...r });
  const inPose = enter && (p => full(enter.m.pose(p, img, enter.o, enter.n))), outPose = E && (q => full(out.m.state(1 - IN(q), img, out.o)));
  // The sprite is as big as everywhere the picture goes on its way in and out (sampled), so no frame is cut off.
  let x0 = 0, y0 = 0, x1 = w, y1 = h;
  for (const f of [inPose, outPose]) for (let i = 0; f && i <= 64; i++) {
    const r = f(i / 64), im = drawn(img, r), hw = (im.width * r.s * r.sx) / 2, hh = (im.height * r.s * r.sy) / 2;
    x0 = Math.min(x0, w / 2 + r.x - hw); x1 = Math.max(x1, w / 2 + r.x + hw); y0 = Math.min(y0, h / 2 + r.y - hh); y1 = Math.max(y1, h / 2 + r.y + hh);
  }
  const m = inPose || outPose ? 2 : 0, padX = even(-x0 + m), padY = even(-y0 + m), cw = even(x1 + padX + m), ch = even(y1 + padY + m);
  const at = f => p => { const r = f(p); return { ...r, x: padX + w / 2 + r.x, y: padY + h / 2 + r.y }; };
  const base0 = { cw, ch, ax: w / 2, ay: h / 2, blur: l.blur !== false };
  if (!own) {
    const list = framesOf(img, { ...base0, rest: { x: padX + w / 2, y: padY + h / 2 }, intro: inPose ? { frames: enter.n, pose: at(inPose) } : null, exit: E ? { frames: E, pose: at(outPose) } : null });
    return { pattern: await writeFrames(base, list), w, h, padX, padY, intro: inPose ? enter.n : 0, exit: E, cycle: 0 };
  }
  const n = own.length;
  if (!E) return { pattern: await writeFrames(base, own), w, h, intro: n - 1, exit: 0, padX: 0, padY: 0, cycle: l.loop ? n : 0 };
  // With an exit, a loop is laid out over its whole window; frames that do not move are placed on the bigger canvas once each.
  const pick = k => own[l.loop ? k % n : Math.min(k, n - 1)], placed = new Map();
  const place = c => { if (cw === w && ch === h) return c; if (!placed.has(c)) { const o = createCanvas(cw, ch); o.getContext('2d').drawImage(c, padX, padY); placed.set(c, o); } return placed.get(c); };
  const pre = Array.from({ length: Math.min(l.loop ? Infinity : n, win - E) }, (_, k) => place(pick(k)));
  const gone = framesOf(img, { ...base0, rest: null, exit: { frames: E, pose: at(outPose), src: k => pick(win - E + k) } });
  return { pattern: await writeFrames(base, [...pre, ...gone]), w, h, padX, padY, intro: pre.length - 1, exit: E, cycle: 0 };
}

// ---------------------------------------------------------------- placing: text off faces (Konrad 2026-12-08, every genre)

// The area the apps leave clear, and LOW: how far down a text may go to keep off a face. Most of the time a caption on a face only needs
// to go down a little (Konrad: "just move the captions down a little bit"), so the band under the clear area is free for it, down to where
// the app's own byline and comment start (77 % of the frame, mobile ReelPage) and other apps' captions.
export const SAFE = { x0: 160, x1: 920, y0: 290, y1: 1250 }, LOW = 1480;
// The faces on screen from reel second a to b, in every shot that plays then (a text can run over a cut). A shot is { t0, dur, start,
// kind, faces }: a clip's boxes carry the clip's own second (t, taken 0.3 s either side), a photo's are there all along.
export const facesIn = (shots, a, b) => (shots ?? []).filter(s => s.t0 < b && s.t0 + s.dur > a).flatMap(s => (s.faces ?? []).filter(f => s.kind !== 'video' || f.t == null
  || (f.t >= s.start + Math.max(a, s.t0) - s.t0 - 0.3 && f.t <= s.start + Math.min(b, s.t0 + s.dur) - s.t0 + 0.3)));
// A face box (faceBoxes in render.mjs) is grown upward over the hair: the face itself, from the brows down, is its lower 78 %.
const own = f => ({ ...f, y: f.y + f.h * 0.22, h: f.h * 0.78 });
const area = (a, b) => Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
// Does a box {x, y, w, h} cover a face? More than a tenth of the face from the brows down, or of the box (a small word on a big face).
export const onFace = (box, faces) => faces.some(f => { const c = own(f); return area(box, c) > 0.1 * Math.min(c.w * c.h, box.w * box.h); });

// Where a text h px tall goes when boxes (faces, or anything else to keep off) are on screen: where it was (top) if it covers none of
// them, else the clear place nearest it inside band, down before up (a move down a little reads as the same place), 24 px off every box
// and never on `others` (texts up at the same time: text over text reads as neither) while any place is off them. With no clear place,
// where it covers least: faces are summed over every moment they are seen, and a face from the brows down counts five times its hair, so a
// text that cannot leave a face goes over the forehead rather than the eyes or mouth; never more than where it was (unless that was on
// another text). Boxes are {x, y, w, h}
// on the screen; only what lies between band.x0 and band.x1 (the text's own width) counts.
export function clearOf(top, h, faces = [], band = SAFE, others = []) {
  const at = y => ({ x: band.x0, y, w: band.x1 - band.x0, h }), pad = b => ({ ...b, y: b.y - 24, h: b.h + 48 });
  if (!faces.some(f => area(at(top), f) > 0)) return top;
  const cost = y => Math.ceil(faces.reduce((c, f) => c + area(at(y), pad(f)) + 4 * area(at(y), own(f)), 0) / ((band.x1 - band.x0) * 8)); // in 8 px rows of the text's width
  const far = y => (y >= top ? y - top : 2 * (top - y)), onText = y => others.some(o => area(at(y), pad(o)) > 0);
  const ys = [top, band.y0, band.y1 - h, ...[...faces, ...others].map(pad).flatMap(b => [b.y - h, b.y + b.h])];
  for (let y = band.y0; y < band.y1 - h; y += 8) ys.push(y);
  return ys.filter(y => y === top || (y >= band.y0 && y + h <= band.y1)).map(y => [y, +onText(y), cost(y), far(y)]).sort((p, q) => p[1] - q[1] || p[2] - q[2] || p[3] - q[3])[0][0];
}

// Texts and graphics placed off the faces under them: each item { x, y, w, h, t0, t1 } (its box at rest and when it is up) gets a new y.
// A run of them in one place one after another in one shot (a line's captions, a speech's subtitles) moves as one, so the words hold still
// while the picture plays; one that the run's place still leaves on a face (it comes in later) then moves alone. Up from SAFE.y0, down to
// LOW, or as far as it already reached; never over what is in `fixed`, stays put, or was placed before it at the same time. The lowest
// goes first, so the room under a face goes to the text that was nearest it and a stack keeps its order. Returns the items.
export function placeOff(items, shots, fixed = []) {
  const shotOf = t => (shots ?? []).findIndex(s => t >= s.t0 - 1e-6 && t < s.t0 + s.dur), runs = [], faces = it => facesIn(shots, it.t0, it.t1);
  for (const it of [...items].sort((a, b) => a.t0 - b.t0)) {
    const same = r => { const p = r.at(-1); return shotOf(p.t0) === shotOf(it.t0) && p.t1 <= it.t0 + 1e-3 && Math.abs(p.x + p.w / 2 - it.x - it.w / 2) < 8 && (Math.abs(p.y - it.y) < 8 || Math.abs(p.y + p.h - it.y - it.h) < 8); };
    (runs.findLast(same) ?? runs[runs.push([]) - 1]).push(it);
  }
  const moving = runs.filter(run => run.some(it => onFace(it, faces(it)))), placed = [...fixed, ...runs.filter(r => !moving.includes(r)).flat()];
  const bottom = run => Math.max(...run.map(i => i.y + i.h));
  for (const run of moving.sort((p, q) => bottom(q) - bottom(p))) {
    const t0 = Math.min(...run.map(i => i.t0)), t1 = Math.max(...run.map(i => i.t1)), top = Math.min(...run.map(i => i.y)), h = bottom(run) - top;
    const up = placed.filter(o => o.t0 < t1 && o.t1 > t0), y0 = Math.max(0, Math.min(SAFE.y0, top)), y1 = Math.min(1920, Math.max(LOW, top + h));
    const dy = clearOf(top, h, facesIn(shots, t0, t1), { x0: Math.min(...run.map(i => i.x)), x1: Math.max(...run.map(i => i.x + i.w)), y0, y1 }, up) - top;
    for (const it of run) {
      it.y += Math.round(dy);
      if (onFace(it, faces(it))) it.y = Math.round(clearOf(it.y, it.h, faces(it), { x0: it.x, x1: it.x + it.w, y0, y1 }, up));
    }
    placed.push(...run);
  }
  return items;
}
