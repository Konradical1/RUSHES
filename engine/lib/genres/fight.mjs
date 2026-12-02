// I. Fighting game: the camera roll is one match of an arcade fighting game, and the announcer only shouts.
// Everything on screen is drawn here and belongs to no real game: a VS screen split on a lightning line, a HUD (two bevelled health
// bars, a round timer, name plates), calls slammed in with a flash and a shake, hit sparks and a combo counter on the cuts, a dark
// pulsing FINISH THEM over a heartbeat, and a K.O. that freezes and punches in on the face. Sounds are made with ffmpeg (sounds).
import { VOICED, one } from '../looks.mjs';
import { text, shear, createCanvas, chatThread, W, H, FPS, SAFE } from '../dress.mjs';
import { clearOf, shareTime } from '../text.mjs';

const GOLD = '#ffcc33', INK = '#1a0700';
const HOT = ['#fffbe0', '#ffe14d', '#ff9a00', '#e3260c']; // the calls: white-hot at the top to red at the bottom
const RED = ['#ffe6dc', '#ff5233', '#b00d00']; // FINISH THEM and K.O.
const ICE = ['#ffffff', '#c9f4ff', '#3cc8ff', '#1a5cff']; // PERFECT
const SPLIT = 1.0; // seconds the VS screen holds before it breaks apart; look.lead starts the announcer just after
const BAND = { ...SAFE, y0: 500 }; // words, sparks and the combo counter: the safe area under the HUD, with air between them
const M = 49; // the margin words() leaves round its letters (rim stroke + shadow)
const ease = p => 1 - (1 - Math.max(0, Math.min(1, p))) ** 3;
const rnd = k => { const v = Math.sin(k * 127.1 + 311.7) * 43758.5453; return v - Math.floor(v); }; // the same "random" number for the same k

// Arcade lettering: a gold rim round a dark outline round a hot gradient, leaning forward.
function words(str, { size = 150, fill = HOT, rim = GOLD, lean = 0.2, maxWidth = 620, maxLines = 2 } = {}) {
  const st = { size, maxWidth, maxLines, upper: true, lineHeight: 1.0 };
  const back = text(str, { ...st, color: rim, stroke: 15, strokeColor: rim, shadow: 14, shadowColor: 'rgba(0,0,0,0.8)' });
  const front = text(str, { ...st, color: fill, stroke: 8, strokeColor: INK });
  const c = createCanvas(back.width, back.height), x = c.getContext('2d');
  x.drawImage(back, 0, 0);
  x.drawImage(front, Math.round((back.width - front.width) / 2), Math.round((back.height - front.height) / 2));
  return shear(c, lean);
}

// A word that lands from 1.5 times its size in four frames, shakes for seven and holds. Frames are centred on the word.
function slam(img, shake = 16) {
  const S = 1.5, w = Math.ceil(img.width * S + shake * 2), h = Math.ceil(img.height * S + shake * 2);
  const at = (s, dx, dy, a = 1) => { const c = createCanvas(w, h), x = c.getContext('2d'); x.globalAlpha = a; x.setTransform(s, 0, 0, s, w / 2 + dx, h / 2 + dy); x.drawImage(img, -img.width / 2, -img.height / 2); return c; };
  const frames = [[1.5, 0.5], [1.28, 0.8], [1.08, 1], [0.97, 1]].map(([s, a]) => at(s, 0, 0, a));
  for (let k = 0; k < 7; k++) { const m = shake * (1 - k / 7); frames.push(at(1, m * Math.sin(k * 2.4 + 1), m * 0.6 * Math.cos(k * 3.1))); }
  frames.push(at(1, 0, 0));
  return { frames, w, h };
}
// The same word beating with the heart (lub at 0.04 s, dub at 0.3 s of every 0.8 s, like the heartbeat sound): loop these.
function pulse(img) {
  const w = Math.ceil(img.width * 1.14), h = Math.ceil(img.height * 1.14), bump = (p, c) => Math.exp(-(((p - c) / 0.05) ** 2));
  return Array.from({ length: 24 }, (_, k) => {
    const s = 1 + 0.1 * bump(k / 24, 0.04) + 0.06 * bump(k / 24, 0.3), c = createCanvas(w, h), x = c.getContext('2d');
    x.setTransform(s, 0, 0, s, w / 2, h / 2); x.drawImage(img, -img.width / 2, -img.height / 2);
    return c;
  });
}

let FLASH; // three frames of white over the whole picture, fading
const flash = () => (FLASH ??= [0.6, 0.3, 0.1].map(a => { const c = createCanvas(W, H), x = c.getContext('2d'); x.fillStyle = `rgba(255,248,230,${a})`; x.fillRect(0, 0, W, H); return c; }));

// A hit spark: a jagged starburst, white at the core to orange at the tips, three frames growing and fading.
function spark(r, k) {
  const S = Math.ceil(r * 2.7);
  return [[0.55, 1], [1, 1], [1.2, 0.4]].map(([s, a]) => {
    const c = createCanvas(S, S), x = c.getContext('2d');
    x.translate(S / 2, S / 2); x.rotate(rnd(k) * Math.PI); x.scale(s, s); x.globalAlpha = a;
    x.beginPath();
    for (let i = 0; i < 24; i++) { const rr = i % 2 ? r * 0.28 : r * (0.6 + 0.4 * rnd(k * 31 + i)), an = (i / 24) * Math.PI * 2; x.lineTo(Math.cos(an) * rr, Math.sin(an) * rr); }
    x.closePath();
    const g = x.createRadialGradient(0, 0, 0, 0, 0, r);
    [[0, '#ffffff'], [0.3, '#fff6a8'], [0.65, '#ffb000'], [1, '#ff3c00']].forEach(([o, col]) => g.addColorStop(o, col));
    x.shadowColor = 'rgba(255,170,0,0.9)'; x.shadowBlur = 28; x.fillStyle = g; x.fill();
    x.shadowBlur = 0; x.lineJoin = 'miter'; x.lineWidth = 7; x.strokeStyle = '#7a0d00'; x.stroke(); // a dark rim so it reads on a bright sky or wall
    return c;
  });
}

// A parallelogram; lean > 0 leans it like "/", lean < 0 like "\". Its box is X..X+w.
function para(x, X, Y, w, h, lean) {
  const a = Math.max(0, lean), b = Math.max(0, -lean);
  x.beginPath(); x.moveTo(X + a, Y); x.lineTo(X + w - b, Y); x.lineTo(X + w - a, Y + h); x.lineTo(X + b, Y + h); x.closePath();
}
const metal = (x, y0, y1) => { const g = x.createLinearGradient(0, y0, 0, y1); [[0, '#fffbea'], [0.35, '#d8cfb4'], [0.5, '#8a7f66'], [1, '#2a2318']].forEach(([o, c]) => g.addColorStop(o, c)); return g; };

// A name on a dark slanted plate with a coloured stripe at its outer end.
function namePlate(name, accent, side, size = 60) {
  const t = text(name, { font: 'League Gothic', weight: '400', size, upper: true, spacing: 2, maxWidth: 260, maxLines: 1, stroke: 4, strokeColor: INK });
  const w = Math.min(310, t.width + 24), h = size + 14, c = createCanvas(w, h), x = c.getContext('2d');
  para(x, 1, 1, w - 2, h - 2, side ? -14 : 14); x.fillStyle = 'rgba(12,10,24,0.88)'; x.fill();
  x.lineWidth = 3; x.strokeStyle = GOLD; x.stroke();
  x.fillStyle = accent; x.fillRect(side ? w - 26 : 10, 6, 10, h - 12);
  x.drawImage(t, Math.round((w - t.width) / 2) + (side ? -8 : 8), Math.round((h - t.height) / 2));
  return c;
}

// THE HUD: two health bars that drain toward the outer edges, the timer between them, the name plates under them.
const HUD = { x: 150, y: 290, w: 780, h: 156 }, BAR = { y: 14, w: 300, h: 56, lean: 20 };
const P1 = '#ff4a1c', P2 = '#27a8ff';
function hudBase(p1, foe) {
  const c = createCanvas(HUD.w, HUD.h), x = c.getContext('2d');
  for (const side of [0, 1]) { const X = side ? HUD.w - 16 - BAR.w : 16; para(x, X - 9, BAR.y - 9, BAR.w + 18, BAR.h + 18, side ? -BAR.lean : BAR.lean); x.fillStyle = metal(x, BAR.y - 9, BAR.y + BAR.h + 9); x.fill(); x.lineWidth = 4; x.strokeStyle = '#0d0905'; x.stroke(); }
  const cx = HUD.w / 2, bw = 132, bh = 104, k = 20, oct = (X, Y, w, h, k) => { x.beginPath(); [[X + k, Y], [X + w - k, Y], [X + w, Y + k], [X + w, Y + h - k], [X + w - k, Y + h], [X + k, Y + h], [X, Y + h - k], [X, Y + k]].forEach(([a, b], i) => (i ? x.lineTo(a, b) : x.moveTo(a, b))); x.closePath(); };
  oct(cx - bw / 2, 2, bw, bh, k); x.fillStyle = metal(x, 2, 2 + bh); x.fill(); x.lineWidth = 3; x.strokeStyle = '#0d0905'; x.stroke();
  oct(cx - bw / 2 + 7, 9, bw - 14, bh - 14, k - 4); x.fillStyle = '#160d06'; x.fill();
  const a = namePlate(p1, P1, 0), b = namePlate(foe, P2, 1);
  x.drawImage(a, 10, HUD.h - a.height); x.drawImage(b, HUD.w - 10 - b.width, HUD.h - b.height);
  return c;
}
function drawBar(x, side, v, trail, white, blink) {
  const X = side ? HUD.w - 16 - BAR.w : 16, { y: Y, w, h } = BAR;
  para(x, X, Y, w, h, side ? -BAR.lean : BAR.lean); x.save(); x.clip();
  x.fillStyle = '#240707'; x.fillRect(X, Y, w, h);
  const span = (a, b) => (side ? [X + w - b * w, (b - a) * w] : [X + a * w, (b - a) * w]);
  if (trail > v) { const [sx, sw] = span(v, trail); x.fillStyle = '#ff2d12'; x.fillRect(sx, Y, sw, h); }
  const g = x.createLinearGradient(side ? X + w : X, 0, side ? X : X + w, 0); // yellow-to-red: red at the outer end, yellow toward the timer
  [[0, '#ff2a10'], [0.55, '#ff9d00'], [1, '#ffec3d']].forEach(([o, c]) => g.addColorStop(o, c));
  const [hx, hw] = span(0, v); x.fillStyle = white ? '#ffffff' : g; x.fillRect(hx, Y, hw, h);
  if (blink && v < 0.3 && !white) { x.fillStyle = 'rgba(255,255,255,0.5)'; x.fillRect(hx, Y, hw, h); }
  x.fillStyle = 'rgba(255,255,255,0.32)'; x.fillRect(X, Y + 3, w, h * 0.28); // the glass
  x.restore();
}
// One frame a reel frame from t0 to t1. hits: [{t, side, to}] where a bar drops to `to`. The bars fill up at the start of the round,
// a hit drops the bar at once with a white flash, and a red strip of what was lost catches up after a moment. The timer stops at tStop.
// While ghost(t) (a face under the HUD) it fades to a third, so it never hides a face.
function hudFrames({ t0, t1, p1, foe, hits, tStop, ghost }) {
  const base = hudBase(p1, foe), digits = new Map(), cache = new Map(), out = [];
  const bars = [0, 1].map(side => ({ v: 0, trail: 0, to: 1, hold: 0, white: 0, hits: hits.filter(h => h.side === side) }));
  const n0 = Math.round(t0 * FPS), n1 = Math.round(t1 * FPS), q = v => Math.round(v * 200) / 200;
  let alpha = 1;
  for (let n = n0; n < n1; n++) {
    alpha += ((ghost(n / FPS) ? 0.22 : 1) - alpha) * 0.3;
    for (const b of bars) {
      for (const h of b.hits) if (Math.round(h.t * FPS) === n) { b.to = h.to; b.hold = 9; b.white = 2; }
      b.v += (b.to - b.v) * (b.to > b.v ? 0.22 : 0.6);
      if (b.v >= b.trail) b.trail = b.v; else if (b.hold > 0) b.hold--; else b.trail += (b.v - b.trail) * 0.25;
    }
    const timer = Math.max(0, 99 - Math.floor(Math.min(n / FPS, tStop) - t0)), blink = Math.floor(n / 4) % 2;
    const a = Math.round(alpha * 20) / 20, key = [timer, blink, a, ...bars.flatMap(b => [q(b.v), q(b.trail), b.white > 0])].join();
    if (!cache.has(key)) {
      const c = createCanvas(HUD.w, HUD.h), x = c.getContext('2d'), full = createCanvas(HUD.w, HUD.h), y = full.getContext('2d');
      y.drawImage(base, 0, 0);
      bars.forEach((b, side) => drawBar(y, side, q(b.v), q(b.trail), b.white > 0, blink));
      if (!digits.has(timer)) digits.set(timer, text(String(timer).padStart(2, '0'), { font: 'League Gothic', weight: '400', size: 98, color: ['#fffbe0', '#ffd23a', '#ff8a00'], stroke: 4, strokeColor: INK, maxLines: 1 }));
      const d = digits.get(timer); y.drawImage(d, Math.round(HUD.w / 2 - d.width / 2), Math.round(54 - d.height / 2));
      x.globalAlpha = a; x.drawImage(full, 0, 0);
      cache.set(key, c);
    }
    out.push(cache.get(key));
    for (const b of bars) if (b.white > 0) b.white--;
  }
  return out;
}

// THE VS SCREEN: the owner's team on a hot half, the opponent on a cold half, split on a lightning line, VS in the middle.
const ya = 1090, yb = 750; // the split runs from (0, ya) up to (W, yb)
function half(x, top) {
  x.beginPath();
  if (top) { x.moveTo(0, 0); x.lineTo(W, 0); x.lineTo(W, yb); x.lineTo(0, ya); } else { x.moveTo(0, ya); x.lineTo(W, yb); x.lineTo(W, H); x.lineTo(0, H); }
  x.closePath();
}
function bigPlate(name, tag, accent, side) {
  const t = text(name, { font: 'League Gothic', weight: '400', size: 150, upper: true, spacing: 3, maxWidth: 640, maxLines: 1, stroke: 6, strokeColor: INK });
  const s = text(tag, { size: 40, upper: true, spacing: 8, color: '#ffffff', maxLines: 1, shadow: 6 });
  const w = t.width + 60, h = t.height - 4, c = createCanvas(Math.max(w + 20, s.width + 20), h + s.height), x = c.getContext('2d');
  const X = side ? 20 : 0, Y = s.height - 6;
  x.drawImage(s, side ? c.width - s.width - 10 : 10, 0);
  if (side) x.translate(c.width - w - 20, 0);
  para(x, X, Y, w, h, side ? -30 : 30); x.fillStyle = 'rgba(10,8,22,0.9)'; x.fill(); x.lineWidth = 6; x.strokeStyle = GOLD; x.stroke();
  x.fillStyle = accent; x.fillRect(side ? X + w - 40 : X + 22, Y + 12, 14, h - 24);
  x.drawImage(t, X + Math.round((w - t.width) / 2) + (side ? -10 : 10), Y + Math.round((h - t.height) / 2));
  return c;
}
function vsCard(p1, foe) {
  const c = createCanvas(W, H), x = c.getContext('2d');
  for (const [top, stops, cx, cy] of [[true, [[0, '#ff8a3a'], [0.45, '#d4141d'], [1, '#3a0010']], 320, 380], [false, [[0, '#5fd8ff'], [0.45, '#1c55e0'], [1, '#0a0b3a']], 760, 1450]]) {
    x.save(); half(x, top); x.clip();
    const g = x.createRadialGradient(cx, cy, 40, cx, cy, 1300); stops.forEach(([o, col]) => g.addColorStop(o, col)); x.fillStyle = g; x.fillRect(0, 0, W, H);
    x.strokeStyle = 'rgba(255,255,255,0.09)'; // speed lines out of the middle
    for (let i = 0; i < 44; i++) { const a = (i / 44) * Math.PI * 2 + rnd(i) * 0.08; x.lineWidth = 4 + 16 * rnd(i + 99); x.beginPath(); x.moveTo(540 + Math.cos(a) * 240, 920 + Math.sin(a) * 240); x.lineTo(540 + Math.cos(a) * 1900, 920 + Math.sin(a) * 1900); x.stroke(); }
    x.fillStyle = 'rgba(0,0,0,0.25)'; // halftone dots, bigger toward the split
    for (let gy = 0; gy < H; gy += 26) for (let gx = (gy / 26) % 2 ? 13 : 0; gx < W; gx += 26) { const r = 10 - Math.abs(gy - (ya + ((yb - ya) * gx) / W)) / 36; if (r > 0.8) { x.beginPath(); x.arc(gx, gy, r, 0, 7); x.fill(); } }
    x.restore();
  }
  const pts = Array.from({ length: 15 }, (_, i) => [(i / 14) * W, ya + ((yb - ya) * i) / 14 + (i % 2 ? -1 : 1) * (12 + 26 * rnd(i + 7))]);
  for (const [lw, col, blur] of [[28, 'rgba(255,240,120,0.5)', 44], [12, '#fffbe6', 22], [4, '#ffffff', 0]]) {
    x.save(); x.shadowColor = '#fff27a'; x.shadowBlur = blur; x.strokeStyle = col; x.lineWidth = lw; x.lineJoin = 'miter';
    x.beginPath(); pts.forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py))); x.stroke(); x.restore();
  }
  const a = bigPlate(p1, 'player 1', P1, 0), b = bigPlate(foe, 'challenger', P2, 1);
  const vs = words('VS', { size: 330, fill: ['#ffffff', '#ffe98a', '#ffb000', '#ff5a00'], maxWidth: 600, maxLines: 1 });
  x.drawImage(vs, Math.round(540 - vs.width / 2), Math.round(900 - vs.height / 2));
  x.drawImage(a, 160, 400); x.drawImage(b, 920 - b.width, 1245 - b.height);
  return c;
}
// The VS screen breaking apart along its split: the hot half flies up and left, the cold half down and right.
function vsBreak(card) {
  return Array.from({ length: 8 }, (_, k) => {
    const d = ((k + 1) / 8) ** 2 * 1500, c = createCanvas(W, H), x = c.getContext('2d');
    for (const [top, s] of [[true, -1], [false, 1]]) { x.save(); x.translate(s * d * 0.45, s * d); half(x, top); x.clip(); x.drawImage(card, 0, 0); x.restore(); }
    return c;
  });
}

// The combo counter: the count over "HITS", narrow enough to sit beside a face.
function combo(n) {
  const a = words(String(n), { size: 150, maxLines: 1, maxWidth: 300 }), b = words('hits', { size: 60, fill: ['#ffffff', '#ffe066', '#ffb300'], maxLines: 1, maxWidth: 300 });
  const c = createCanvas(Math.max(a.width, b.width), a.height + b.height - 2 * M), x = c.getContext('2d');
  x.drawImage(a, Math.round((c.width - a.width) / 2), 0); x.drawImage(b, Math.round((c.width - b.width) / 2) - 8, a.height - 2 * M);
  return c;
}

// Where things are on screen at time t: the shot, the faces in it then, and a face after a punch has zoomed in on it.
const shotAt = (shots, t) => shots.find(s => t >= s.t0 - 1e-6 && t < s.t0 + s.dur) ?? shots.at(-1);
// A chat is drawn by render.mjs as a thread of bubbles (chatThread) centred above y 1080: its bubbles are kept clear like a face, so the
// set-up can be read and a call still has the room above or under them.
const CHATBOX = new WeakMap();
const chatBox = (s, look) => {
  if (!CHATBOX.has(s)) { const ls = chatThread(s.card.lines ?? [], { ...look.chat }), y0 = Math.min(...ls.map(l => l.y)), y1 = Math.max(...ls.map(l => l.y + l.image.height)); CHATBOX.set(s, { x: SAFE.x0, y: y0 - 24, w: SAFE.x1 - SAFE.x0, h: y1 - y0 + 48, chat: true }); }
  return CHATBOX.get(s);
};
const isChat = s => s?.card?.kind === 'chat';
const HOLD = 2; // look.freeze.hold: the K.O. frame holds to the last frame of the reel
const clipTime = (s, t) => { // the second of the clip on screen at reel time t, through a freeze (holds HOLD s) or a slowmo (half speed)
  const w = s.effects?.find(e => /freeze|slowmo/.test(e.kind)), d = t - s.t0;
  return s.start + (!w || d <= w.at ? d : w.kind === 'freeze' ? Math.max(w.at, d - HOLD) : w.at + (d - w.at) / 2);
};
const facesAt = (s, t) => (isChat(s) ? [CHATBOX.get(s)] : (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || Math.abs(f.t - clipTime(s, t)) < 0.7));
function punched(f, z) { // render.mjs aims a punch at the face's middle and zooms by 1 + z, kept inside the picture
  const k = 1 + z, ox = Math.max(0, Math.min(W - W / k, f.x + f.w / 2 - W / k / 2)), oy = Math.max(0, Math.min(H - H / k, f.y + f.h / 2 - H / k / 2));
  return { x: (f.x - ox) * k, y: (f.y - oy) * k, w: f.w * k, h: f.h * k };
}
// How much of a band covers what matters in a face: from the brows down (a box is grown upward over the hair); all of a chat.
const overlap = (y, h, faces) => faces.reduce((a, f) => { const top = f.chat ? f.y : f.y + 0.3 * f.h; return a + Math.max(0, Math.min(y + h, f.y + f.h) - Math.max(y, top)); }, 0);
// The top of a band h tall near `want`, off the faces: clear of them if it can be, otherwise wherever it covers least.
function place(want, h, faces) {
  const at = [clearOf(want, h, faces, BAND), BAND.y0, BAND.y1 - h];
  return at.reduce((a, b) => (overlap(b, h, faces) < overlap(a, h, faces) ? b : a));
}
const SPOTS = [[300, 640], [790, 700], [320, 1020], [770, 1080], [540, 540], [530, 1170], [240, 840], [860, 880]];
function spot(faces, k, r) {
  for (let j = 0; j < SPOTS.length; j++) {
    const [cx, cy] = SPOTS[(k * 3 + j) % SPOTS.length];
    if (!faces.some(f => cx + r > f.x && cx - r < f.x + f.w && cy + r > f.y && cy - r < f.y + f.h)) return [cx, cy];
  }
  return SPOTS[k % SPOTS.length];
}

// Layers for the finished timeline (README, "Genre files").
function dress({ total, shots, lines, plan, owner, look }) {
  const out = [], n = plan.beats.length, last = n - 1;
  shots.filter(isChat).forEach(s => chatBox(s, look));
  const firstOf = b => shots.find(s => s.b === b);
  const finish = n > 2 ? [...plan.beats.keys()].find(b => b > 0 && b < last && /finish/i.test(plan.beats[b].say)) ?? last - 1 : -1;
  const p1 = owner ? `${owner}'s week` : 'player 1'; // the owner's name only as whose roll it is, never as a fighter
  const foe = (plan.beats.find(b => b.label)?.label || 'CPU').replace(/[.!?]+$/, '');
  const perfect = /perfect/i.test(plan.beats[last]?.say ?? '');
  const pay = shots.find(s => s.payoff) ?? shots.at(-1), freeze = pay.effects?.find(e => e.kind === 'freeze');
  const ko = freeze ? pay.t0 + freeze.at : (lines.find(l => l.b === last)?.t0 ?? pay.t0) + 0.15;
  const finishT = finish > 0 ? firstOf(finish)?.t0 ?? ko : ko;

  // The VS screen, then it breaks apart onto the first shot.
  const card = vsCard(p1, foe);
  out.push({ image: card, x: 0, y: 0, t0: 0, t1: SPLIT, sound: 'crowd' }, { frames: vsBreak(card), x: 0, y: 0, t0: SPLIT, t1: SPLIT + 8 / FPS, sound: 'whoosh' });

  // Hits: every cut and every shouted call between FIGHT and FINISH THEM, each with a spark and a thud; the opponent's bar drops a step each.
  const hits = [];
  for (let b = 1; b < (finish > 0 ? finish : last); b++) {
    for (const s of shots.filter(x => x.b === b)) hits.push(s.t0);
    const l = lines.find(x => x.b === b); if (l) hits.push(l.t0 + 0.04);
  }
  hits.sort((a, b) => a - b);
  const hitT = hits.filter((t, i) => i === 0 || t - hits[i - 1] > 0.3);
  const steps = hitT.map((_, i) => 0.7 + 0.6 * rnd(i + 3)), sum = steps.reduce((a, b) => a + b, 0) || 1;
  let health = 1;
  const barHits = hitT.map((t, i) => ({ t, side: 1, to: +(health -= (0.88 * steps[i]) / sum).toFixed(3) }));
  if (!perfect && hitT.length > 2) barHits.push({ t: hitT[Math.floor(hitT.length / 2)] + 0.12, side: 0, to: 0.64 }); // the team takes one hit back, unless it is a perfect
  barHits.push({ t: ko, side: 1, to: 0 });
  // The calls. A line with "..." is two calls ("Round one... fight!"); each slams in where it is said, off the faces under it,
  // and is placed again at every cut it runs over, so it never sits on the next shot's face.
  const calls = [], boxes = [];
  for (const l of lines) {
    const parts = l.text.split(/(?<=\.\.\.|…)\s*/).map(p => p.trim()).filter(Boolean);
    const timed = shareTime(parts, l.t0, l.t1 - l.t0, 0.3), nextLine = lines.find(x => x.t0 > l.t0)?.t0 ?? total;
    timed.forEach((p, k) => {
      const end = l.b === last, fin = l.b === finish, fight = l.b === 0 && k === parts.length - 1 && parts.length > 1; // FIGHT! rings the bell
      const said = p.text.replace(/\s*(\.\.\.|…)$/, '').replace(/\bround one\b/i, 'round 1'), say = end ? said.replace(/!+$/, '') : said; // K.O. and PERFECT stand without "!"
      const t0 = end ? ko : Math.max(p.t0, SPLIT), t1 = end ? total : timed[k + 1]?.t0 ?? (fin ? pay.t0 : Math.min(l.t1 + 0.45, nextLine - 0.05));
      const cuts = [t0, ...shots.map(s => s.t0).filter(c => c > t0 + 0.1 && c < t1 - 0.1), t1];
      cuts.slice(0, -1).forEach((a, j) => {
        const b = cuts[j + 1], s = shotAt(shots, a + 0.01), chat = isChat(s); // under a chat's bubbles there is only a strip: one smaller line
        // A ladder of sizes: the middle shouts, then FINISH THEM, then FIGHT!, then the K.O. as big as the safe area allows.
        const st = end ? { size: perfect ? 250 : 360, fill: perfect ? ICE : RED, maxWidth: 760, maxLines: 1 }
          : chat ? { size: 130, maxWidth: 720 } : fight ? { size: 230, maxWidth: 760, maxLines: 1 } : fin ? { size: 190, fill: RED, maxWidth: 720 }
          : { size: 160, maxWidth: l.b ? 680 : 760, maxLines: l.b ? 2 : 1 };
        let faces = facesAt(s, a);
        if (end && pay.effects?.some(e => e.kind === 'punch')) faces = faces.sort((u, v) => v.w * v.h - u.w * u.h).slice(0, 1).map(f => punched(f, look.punch?.zoom ?? 0.25));
        // Full size where it clears the faces; otherwise a size smaller, and then wherever it covers least (hair before a mouth). FINISH THEM and the K.O. never shrink.
        const fits = (end || fin ? [1] : [1, 0.82, 0.68]).map(k => { const im = words(say, { ...st, size: Math.round(st.size * k) }), v = im.height - 2 * M, y = place(end ? 560 : 640, v, faces); return { im, v, y, o: overlap(y, v, faces) }; });
        const { im: img, v: vis, y: top } = fits.find(f => !f.o) ?? fits.reduce((p, q) => (q.o < p.o ? q : p));
        const cy = top + vis / 2, sl = slam(img, end ? 22 : 16), lands = j === 0 ? sl.frames.length / FPS : 0;
        boxes.push({ x: 540 - (img.width - 2 * M) / 2, y: cy - vis / 2, w: img.width - 2 * M, h: vis, t0: a, t1: b });
        if (lands) calls.push({ frames: sl.frames, x: Math.round(540 - sl.w / 2), y: Math.round(cy - sl.h / 2), t0: a, t1: fin ? Math.min(b, a + lands) : b, ...(end ? { sound: 'crowd' } : {}) });
        else if (!fin) calls.push({ image: img, x: Math.round(540 - img.width / 2), y: Math.round(cy - img.height / 2), t0: a, t1: b });
        if (fin && b - a > lands) { const pf = pulse(img); calls.push({ frames: pf, loop: true, x: Math.round(540 - pf[0].width / 2), y: Math.round(cy - pf[0].height / 2), t0: a + lands, t1: b }); } // then beats with the heart
        if (j) return;
        if (end || fight || (l.b > 0 && !fin)) calls.push({ frames: flash(), x: 0, y: 0, t0: a, t1: a + 3 / FPS, ...(end || fight ? { sound: 'bell' } : {}) });
        if (end) { const f = spark(300, 99); calls.push({ frames: f, x: 540 - Math.round(f[0].width / 2), y: Math.round(cy - f[0].height / 2), t0: a, t1: a + 3 / FPS, sound: 'ko' }); }
      });
    });
  }

  let slot, shown = 1; // the counter keeps its place from hit to hit while that place stays clear, like a game's, and counts up one at a time
  hitT.forEach((t, i) => {
    const s = shotAt(shots, t), faces = facesAt(s, t), [cx, cy] = spot(faces, i, 200), f = spark(200, i);
    out.push({ frames: f, x: Math.round(cx - f[0].width / 2), y: Math.round(cy - f[0].height / 2), t0: t, t1: t + 3 / FPS, sound: 'hit' });
    if (i < 1) return;
    // the count: down the left edge from under the HUD, then the right, wherever no face and no call is
    const next = hitT[i + 1], t1 = Math.min(finishT, next != null && next - t < 2.5 ? next : t + 1.2), img = combo(shown + 1), w = img.width - 2 * M, h = img.height - 2 * M;
    const busy = [...faces, ...boxes.filter(o => o.t0 < t1 && o.t1 > t)], ys = [HUD.y + HUD.h + 14, 680, 900, SAFE.y1 - h - 10];
    const free = ([X, Y]) => !busy.some(o => X < o.x + o.w && X + w > o.x && Y < o.y + o.h && Y + h > o.y);
    const at = slot && free(slot) ? slot : [...ys.map(Y => [165, Y]), ...ys.map(Y => [915 - w, Y])].find(free);
    if (at) { slot = at; shown++; }
    if (at) out.push({ image: img, x: at[0] - M, y: at[1] - M, t0: t, t1, enter: 'pop' }); // nowhere clear: the count waits for the next hit
  });

  // The HUD, from the moment the VS screen breaks: the bars fill up, then take the hits. A face under it (from the brows down,
  // not the hair the boxes are grown by, and where the K.O. punch has moved it) turns it to a ghost.
  const punch = pay.effects?.find(e => e.kind === 'punch'), zoom = look.punch?.zoom ?? 0.25;
  const ghost = t => {
    const s = shotAt(shots, t);
    let faces = isChat(s) ? [] : facesAt(s, t);
    if (s === pay && punch && t >= pay.t0 + punch.at) faces = faces.sort((u, v) => v.w * v.h - u.w * u.h).slice(0, 1).map(f => punched(f, zoom));
    return faces.some(f => f.x < HUD.x + HUD.w && f.x + f.w > HUD.x && f.y + (0.3 * f.h) / 1.35 < HUD.y + HUD.h - 10 && f.y + f.h > HUD.y);
  };
  // FINISH THEM: the picture goes dark at the edges and a heartbeat starts, until the payoff (under the HUD: its empty bar stays bright).
  if (finish > 0) out.push({ image: vignette(), x: 0, y: 0, t0: finishT, t1: pay.t0 + 0.15, enter: 'fade', exit: 'fade', sound: 'heartbeat' });
  out.push({ frames: hudFrames({ t0: SPLIT, t1: total, p1, foe, hits: barHits, tStop: ko, ghost }), x: HUD.x, y: HUD.y, t0: SPLIT, t1: total });
  return [...out, ...calls];
}
function vignette() {
  const c = createCanvas(W, H), x = c.getContext('2d'), g = x.createRadialGradient(W / 2, H * 0.45, 180, W / 2, H * 0.45, 1150);
  [[0, 'rgba(70,0,0,0.35)'], [0.45, 'rgba(45,0,0,0.72)'], [1, 'rgba(0,0,0,0.96)']].forEach(([o, col]) => g.addColorStop(o, col));
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return c;
}

export default {
  name: 'Fighting game',
  outline: `STYLE: FIGHTING GAME

The camera roll is one match of an arcade fighting game. The software draws the whole game around the footage: a VS screen with the two name plates, health bars and a round timer, a hit spark and a combo count on every cut, the shouted words slammed on screen, a dark screen for the finish and the K.O. freeze. A huge arcade announcer shouts two to four words at a time and nothing else. The clips' own sound, the crowd and the hits fill the rest. who is "". text is "" and end_card is "".

EVERY BEAT IS ONE SHOUT. The whole reel is under 16 spoken words. In order:
1. The hook: say is always exactly "Round one... fight!", word for word, on every reel: the game's own call, never with another word in place of "fight". Here the hook is NOT the payoff clip (its wind-up is the "Finish them!" beat): it is the liveliest other clip with a person in it, started on its best moment (a shout, a laugh, a face scored 3 or more). Its label is the opponent (see LABEL).
2. Two to four middle beats in time order, each one shout of one to three words ending in "!":
   - "Combo!" on a clip where someone does one thing fast and over and over (drumming, hitting a bag, typing, jumping).
   - "A new challenger!" once, on the first beat where a new person, an animal or a big object comes in.
   - Otherwise the move as a game would name it, built from what the people or the object really do in this item, in two or three words. From other rolls, never reuse them or their words: "Double drum combo!", "Cat counter!", "Stair dash special!". A move is an action or an object, never a person, a face, a body, a filter or anything someone wears (no hoodie, fleece, hat, glasses, shirt).
   - A shout is the game's call, never a caption: it never says what is plainly on screen ("Drumming!" over drumming is dead).
   - Each middle beat lists two shots (two items, or two moments of one clip) so the picture cuts under the shout: the software draws every cut as a hit.
   - A chat (said_in_chat) that doubts what a later item shows is the opponent's taunt: show the chat as a middle beat with "A new challenger!", make the doubted thing the opponent, and let the payoff answer it. Never quote it.
   - Start a middle clip on a shout or laugh in its sounds, or on a face scored 3 or more.
3. "Finish them!": the beat right before the payoff, on the payoff clip, started a second or two before its moment. Its effects are [{"kind": "slowmo", "at": -1}]: the picture slows, goes dark and a heartbeat plays.
4. The payoff: the payoff clip at its moment (start at the t0 of its funniest face, its laugh, or the moment it goes wrong). say "K.O.!" when it goes wrong, someone pulls a face or gives up; "Perfect!" when it goes right (the song is played, the trick lands). Its effects are [{"kind": "freeze", "at": -1}, {"kind": "punch", "at": -1}]: the picture stops on the face as the word lands.

RULES
- Only shouts: no sentences, no names, no "you", no times, no numbers that are not real counts.
- Nobody gets hurt: no blood, injury, weapons, "kill", "fatality", "die", "destroy". "fight", "hit", "combo", "counter" and "K.O." are the fighting words.
- Effects: the slowmo and the payoff's freeze and punch above, and a shake on one or two middle shouts. Nothing else.
- The software prints whose week it is on player one's name plate. Never say the owner's name.
- Two different rolls must never get the same middle shouts: build the moves from this roll's own actions and objects.`,
  label: `The opponent this match is against, printed on the VS screen and under the right health bar, on the hook beat only ("" on every other beat). Two or three words, like an arcade boss name: the thing, task or day the people in this roll are up against, "THE DRUMS", "THE SONG", "THE PIANO", "THE BAG", "MONDAY" (a weekday only if the hook's own item was taken that day). What a chat doubts makes the best opponent. Never a person, a face, a body, a filter or anything someone wears ("THE HOODIE", "THE FLEECE" are about how someone looks: never).`,
  subs: one('match', 'VS screen and "Round one... fight!" on the wind-up, one shout per middle beat with two shots each, "Finish them!" on the payoff\'s wind-up, the K.O. frozen on the payoff.'),
  target: { thin: 10, short: 13, full: 16 }, beats: { thin: [3, 4], short: [4, 5], full: [5, 6] },
  wordsPerSecond: 0.85, secondsPerShot: 1.8, lineMax: 4, owner: true,
  // Fish Audio: an arcade announcer; safeFish is the plain low-risk pick for --safe-voices. The local stand-in is deep and slowed.
  voice: { voice: 'am_onyx', speed: 1.05, age: 0.86, fish: { id: '88872b3d83694d8490b55d75480205a0', speed: 1.0 }, safeFish: { id: '4c6a6762e4ac4bdebdb4fa8525d054a2', speed: 1.0 } },
  bed: 'fight', captions: 'none',
  effects: ['punch', 'shake', 'flash', 'freeze', 'slowmo'], effectsMax: 6,
  sounds: {
    // the low sounds are saturated (tanh) so their harmonics carry on a phone speaker, which plays nothing under about 150 Hz
    ko: { synth: "aevalsrc=exprs='0.9*tanh(5*sin(2*PI*(42*t+14*(1-exp(-18*t)))))*exp(-3.2*t)+0.6*(2*random(0)-1)*exp(-26*t)':s=48000,lowpass=f=4500", secs: 1.3, vol: 1 },
    hit: { synth: "aevalsrc=exprs='0.8*tanh(3*sin(2*PI*(55*t+7.5*(1-exp(-40*t)))))*exp(-11*t)+0.4*(2*random(0)-1)*exp(-70*t)':s=48000,lowpass=f=3000", secs: 0.45, vol: 0.7 },
    whoosh: { synth: "anoisesrc=d=0.5:c=pink:a=0.9:r=48000,highpass=f=500,lowpass=f=5000,volume='3*pow(sin(PI*t/0.5),3)':eval=frame", secs: 0.5, vol: 0.6 },
    crowd: { synth: "anoisesrc=d=2.4:c=pink:a=0.8:r=48000,bandpass=f=1000:width_type=o:w=2.2,chorus=0.6:0.9:40|55|70:0.45|0.4|0.35:0.3|0.45|0.35:1.6|2.1|1.3,tremolo=f=6:d=0.35,volume='4.5*min(1,t/0.7)*min(1,(2.4-t)/1.1)':eval=frame", secs: 2.4, vol: 0.5 },
    bell: { synth: "aevalsrc=exprs='0.45*sin(2*PI*1180*t)*exp(-2.4*t)+0.3*sin(2*PI*2960*t)*exp(-4*t)+0.25*sin(2*PI*1945*t)*exp(-3*t)+0.2*sin(2*PI*640*t)*exp(-1.6*t)':s=48000", secs: 2, vol: 0.5 },
    heartbeat: { synth: "aevalsrc=exprs='0.8*tanh(4*sin(2*PI*58*t))*(exp(-pow((mod(t,0.8)-0.04)/0.03,2))+0.7*exp(-pow((mod(t,0.8)-0.3)/0.03,2)))':s=48000,lowpass=f=700", secs: 3.2, vol: 0.8 },
  },
  dress,
  // 0.7 s of breath round every shout, so the clips play and are heard. The announcer starts under the VS screen, which breaks on "round".
  // gap/2 + outro <= 0.3 + freeze hold keeps a funny face at the very end of the payoff clip on the freeze frame (test.mjs).
  look: { ...VOICED, lead: 0.45, gap: 1.4, outro: 0.9, subtitles: false, still: 4, clipVol: 1, voVol: 2.6, bedVol: 0.36, fxVol: 1,
    freeze: { hold: HOLD, grey: false }, punch: { zoom: 0.3 }, grade: { saturation: 1.22, contrast: 1.1, vignette: 'PI/5' } },
};
