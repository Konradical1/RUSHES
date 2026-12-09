// @napi-rs/canvas as the logic needs it on the phone: measureText is the host's (Core Text there, Skia in parity.mjs), and every canvas
// records what is drawn on it instead of drawing (Swift draws). So textCanvas() and captionSprite() in text.mjs run unchanged: their
// layout (lines, size, margin, w x h) and their frames' transforms come out as data (drawList, below).
// Host: RushesHost.measureText(family, sizePx, letterSpacingPx, text, weight, italic, file) -> { width, ascent, descent, left, right }.
// file: the font file a genre registered under that family name (mission.mjs: 'Passion One Black'), else null: the host finds the family
// the way Skia did on the Mac (README, "Fonts").
import EMBED from 'rushes:embedded';
const host = () => globalThis.RushesHost ?? {};
// Skia's widths for the faces Core Text measures otherwise (build.mjs METRIC_FACES): Σ advances + Σ pair kerning, at 1000 px, + spacing a letter.
let tables = true;
export const useTables = on => { tables = !!on; return tables; };
function tableWidth(f, sp, str) {
  const t = tables && EMBED.metrics?.[`${f.family}|${f.weight}`];
  if (!t || f.italic) return null;
  const cs = [...str];
  let w = 0;
  for (let i = 0; i < cs.length; i++) { const a = t.adv[cs[i]]; if (a == null) return null; w += a + (i ? t.kern[cs[i - 1] + cs[i]] ?? 0 : 0); }
  return (w * f.size) / 1000 + sp * cs.length;
}

// ctx.font as the engine writes it: `${italic }${weight} ${size}px "Family", "Helvetica Neue", Arial, sans-serif`
export function parseFont(css) {
  const m = /^\s*(italic\s+)?(?:(normal|bold|\d{3})\s+)?([\d.]+)px\s+(?:"([^"]+)"|'([^']+)'|([^,]+))/.exec(String(css)) ?? [];
  return { italic: !!m[1], weight: m[2] === 'bold' ? '700' : m[2] && m[2] !== 'normal' ? m[2] : '400', size: Number(m[3] ?? 10), family: (m[4] ?? m[5] ?? m[6] ?? 'sans-serif').trim() };
}

let ids = 0;
const live = new Map(); // id -> canvas, for drawList; resetCanvases() empties it after each call that draws
let samples = []; // getImageData snapshots since the last createImageData: the copies a motion-blurred frame averages (text.mjs framesOf)

const STATE = ['font', 'letterSpacing', 'fillStyle', 'strokeStyle', 'lineWidth', 'lineJoin', 'globalAlpha', 'textAlign', 'textBaseline', 'shadowColor', 'shadowBlur', 'shadowOffsetX', 'shadowOffsetY', 'imageSmoothingQuality'];
const DEFAULTS = { font: '10px sans-serif', letterSpacing: '0px', fillStyle: '#000000', strokeStyle: '#000000', lineWidth: 1, lineJoin: 'miter', globalAlpha: 1, textAlign: 'start', textBaseline: 'alphabetic', shadowColor: 'rgba(0, 0, 0, 0)', shadowBlur: 0, shadowOffsetX: 0, shadowOffsetY: 0, imageSmoothingQuality: 'low' };
const ref = x => (x && typeof x === 'object' && x.__id ? { canvas: x.__id } : x?.__gradient ? { gradient: x.__gradient } : x);

export class CanvasRenderingContext2D {
  constructor(canvas) { this.canvas = canvas; Object.assign(this, DEFAULTS); this._m = [1, 0, 0, 1, 0, 0]; this._stack = []; }
  _op(name, args, full) {
    const op = { op: name, args: args.map(ref) };
    if (full) { op.m = [...this._m]; for (const k of STATE) if (this[k] !== DEFAULTS[k]) op[k] = ref(this[k]); }
    this.canvas.ops.push(op);
  }
  measureText(text) {
    const f = parseFont(this.font), sp = parseFloat(this.letterSpacing) || 0, h = host();
    if (!h.measureText) throw new Error('RushesHost.measureText is missing: text cannot be laid out');
    const r = h.measureText(f.family, f.size, sp, String(text), f.weight, f.italic, aliases.get(f.family) ?? null);
    return { width: tableWidth(f, sp, String(text)) ?? r.width, actualBoundingBoxAscent: r.ascent, actualBoundingBoxDescent: r.descent, actualBoundingBoxLeft: r.left ?? 0, actualBoundingBoxRight: r.right ?? r.width };
  }
  fillText(t, x, y, w) { this._op('fillText', w == null ? [String(t), x, y] : [String(t), x, y, w], true); }
  strokeText(t, x, y, w) { this._op('strokeText', w == null ? [String(t), x, y] : [String(t), x, y, w], true); }
  drawImage(img, ...a) { this._op('drawImage', [img, ...a], true); }
  fill(...a) { this._op('fill', a, true); }
  stroke(...a) { this._op('stroke', a, true); }
  fillRect(...a) { this._op('fillRect', a, true); }
  strokeRect(...a) { this._op('strokeRect', a, true); }
  clearRect(...a) { if (a[0] <= 0 && a[1] <= 0 && a[2] >= this.canvas.width && a[3] >= this.canvas.height) this.canvas.ops.length = 0; else this._op('clearRect', a, true); }
  setTransform(a, b, c, d, e, f) { this._m = typeof a === 'object' ? [a.a, a.b, a.c, a.d, a.e, a.f] : [a, b, c, d, e, f]; }
  resetTransform() { this._m = [1, 0, 0, 1, 0, 0]; }
  getTransform() { const [a, b, c, d, e, f] = this._m; return { a, b, c, d, e, f }; }
  transform(a, b, c, d, e, f) { const [A, B, C, D, E, F] = this._m; this._m = [A * a + C * b, B * a + D * b, A * c + C * d, B * c + D * d, A * e + C * f + E, B * e + D * f + F]; }
  translate(x, y) { this.transform(1, 0, 0, 1, x, y); }
  scale(x, y) { this.transform(x, 0, 0, y, 0, 0); }
  rotate(r) { const c = Math.cos(r), s = Math.sin(r); this.transform(c, s, -s, c, 0, 0); }
  save() { this._stack.push({ m: [...this._m], ...Object.fromEntries(STATE.map(k => [k, this[k]])) }); this._op('save', []); }
  restore() { const s = this._stack.pop(); if (s) { this._m = s.m; for (const k of STATE) this[k] = s[k]; } this._op('restore', []); }
  createLinearGradient(...a) { const g = { __gradient: { kind: 'linear', args: a, stops: [] } }; g.addColorStop = (o, c) => g.__gradient.stops.push([o, c]); return g; }
  createRadialGradient(...a) { const g = { __gradient: { kind: 'radial', args: a, stops: [] } }; g.addColorStop = (o, c) => g.__gradient.stops.push([o, c]); return g; }
  createPattern(img) { return { __gradient: { kind: 'pattern', image: img?.__id ?? null } }; }
  // No pixels here: a read gives one transparent pixel, so the engine's per-pixel loops (motion blur, ink bounds) end at once.
  getImageData(x, y, w, h) { samples.push(this.canvas.ops.map(o => ({ ...o }))); return { width: w, height: h, data: new Uint8ClampedArray(4) }; }
  createImageData(w, h) { const got = samples; samples = []; return { width: w, height: h, data: new Uint8ClampedArray(4), samples: got }; }
  putImageData(img, x = 0, y = 0) { this.canvas.ops.push({ op: 'blurred', at: [x, y], copies: img.samples ?? [] }); }
  isPointInPath() { return false; }
}
// Path building is recorded as it is (no state needed): Swift replays it.
for (const name of ['beginPath', 'closePath', 'moveTo', 'lineTo', 'rect', 'roundRect', 'arc', 'arcTo', 'ellipse', 'quadraticCurveTo', 'bezierCurveTo', 'clip', 'setLineDash']) {
  CanvasRenderingContext2D.prototype[name] = function (...a) { this._op(name, a, name === 'clip'); };
}

export class Canvas {
  constructor(width, height) { this.width = width; this.height = height; this.ops = []; this.__id = ++ids; live.set(this.__id, this); }
  getContext() { return (this._ctx ??= new CanvasRenderingContext2D(this)); }
  encode() { return Promise.resolve(JSON.stringify({ canvas: this.__id })); } // a "PNG" is the canvas's id: drawList(id) is its picture
  encodeSync() { return JSON.stringify({ canvas: this.__id }); }
  toBuffer() { return this.encodeSync(); }
}
export const createCanvas = (w, h) => new Canvas(w, h);
// A picture file (a speaker's PNG): its size from the host (RushesHost.imageSize(path) -> { width, height }).
export async function loadImage(src) {
  const s = host().imageSize?.(String(src));
  if (!s) throw new Error(`no picture at ${src}`);
  return { width: s.width, height: s.height, src: String(src), __id: `file:${src}` };
}
export class Image {}

// Fonts are the host's: registering one only remembers its family (a file registered without a name is known by its file's stem), and a
// file registered under a name of its own goes to the host with every measure in that name.
const families = new Map(), aliases = new Map();
export const GlobalFonts = {
  registerFromPath(file, name) { if (name) aliases.set(name, String(file)); const fam = name ?? String(file).split('/').pop().replace(/\.[^.]+$/, '').replace(/-.*$/, '').replace(/([a-z])([A-Z])/g, '$1 $2'); families.set(fam, { family: fam, styles: [{ weight: 400 }, { weight: 500 }, { weight: 600 }, { weight: 700 }, { weight: 900 }] }); return true; },
  has: name => families.has(name),
  get families() { return [...families.values()]; },
};

// A canvas and every canvas it draws, as plain data: { root: id, canvases: { id: { w, h, says, ops } } }.
export function drawList(c) {
  const out = {}, walk = id => {
    const k = live.get(id);
    if (!k || out[id]) return;
    out[id] = { w: k.width, h: k.height, ...(k.says ? { says: k.says } : {}), ops: k.ops };
    const seen = o => { for (const a of o.args ?? []) if (a?.canvas) walk(a.canvas); for (const cp of o.copies ?? []) cp.forEach(seen); };
    k.ops.forEach(seen);
  };
  walk(c.__id ?? c);
  return { root: c.__id ?? c, canvases: out };
}
export const resetCanvases = () => { live.clear(); samples = []; };
export default { createCanvas, loadImage, GlobalFonts, Canvas, Image, CanvasRenderingContext2D };
