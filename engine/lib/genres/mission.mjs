// J. Open-world crime game mission. A gruff contact rings with a job made of the day's real facts, every clip is the next objective
// on a game screen of our own drawing (a radar disc, cash, five stars, yellow objective text), and it ends on MISSION PASSED with a
// tally of real counts, or, on a harmless fail, the picture drains and one word lands. No real game's logo, lettering or map.
import { VOICED, one } from '../looks.mjs';
import { text, shear, panel, createCanvas, W, H, FPS, SAFE } from '../dress.mjs';
import { clearOf, shareTime } from '../text.mjs';

const YELLOW = '#f6c84a', CASH = '#7bdc6c', GLASS = 'rgba(12,14,19,0.84)';
const GOLD = ['#fff3b0', '#f8cb3a', '#d68f0c'], BLOOD = ['#ff5a45', '#c4170f', '#4a0404'];
const SANS = '"TikTok Sans", "Helvetica Neue", Arial, sans-serif';
const POSTER = { font: 'League Gothic', weight: '400' };
const R = 132, RB = 11, MAP_D = 2 * (R + RB) + 28, MAP_H = MAP_D + 6; // radar disc radius, rim, sprite size: bottom-left, above the objective line
const ease = p => 1 - (1 - Math.min(1, Math.max(0, p))) ** 3;
const pad2 = n => String(n).padStart(2, '0');
// A deterministic dice from a string, so a roll keeps its own city map from render to render and two rolls get different ones.
const dice = str => { let s = [...str].reduce((a, c) => (Math.imul(a, 31) + c.charCodeAt(0)) >>> 0, 7); return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32); };
// A canvas cut down to the rows that hold any ink, so poster type (tall line boxes) is placed by what shows.
const trim = c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, rows = [];
  for (let y = 0; y < c.height; y++) for (let x = 3; x < c.width * 4; x += 16) if (d[y * c.width * 4 + x] > 8) { rows.push(y); break; }
  const y0 = Math.max(0, rows[0] - 4), h = Math.min(c.height, rows.at(-1) + 6) - y0, o = createCanvas(c.width, h + (h % 2));
  o.getContext('2d').drawImage(c, 0, -y0);
  return o;
};
// n frames drawn at 15 a second (each canvas shown twice): half the memory for the long animated pieces.
const at15 = (n, draw) => { const out = []; for (let f = 0; f < n; f += 2) { const c = draw(f / FPS); out.push(c); if (f + 1 < n) out.push(c); } return out; };

// ---------------------------------------------------------------- the HUD

// The objective line: warm yellow with a black outline, the key noun in white (everything after the last article, else the last word),
// typed on a letter a frame. Wraps at 740 px.
function objective(str) {
  const words = str.split(' ').filter(Boolean), size = 68, stroke = 7;
  const art = words.map(w => /^(the|a|an|some)$/i.test(w)).lastIndexOf(true), key = art >= 0 && art < words.length - 1 ? art + 1 : words.length - 1;
  const m = createCanvas(8, 8).getContext('2d');
  m.font = `700 ${size}px ${SANS}`;
  const sp = m.measureText(' ').width, lh = Math.round(size * 1.2), pad = stroke + 8, placed = [];
  let x = 0, row = 0;
  words.forEach((word, i) => { const w = m.measureText(word).width; if (x && x + w > 760) { x = 0; row++; } placed.push({ word, i, x: pad + x, y: pad + row * lh + lh / 2 }); x += w + sp; });
  const cw = Math.ceil(Math.max(...placed.map(p => p.x + m.measureText(p.word).width)) + pad), ch = (row + 1) * lh + pad * 2;
  const frame = n => { // the first n letters
    const c = createCanvas(cw + (cw % 2), ch + (ch % 2)), ctx = c.getContext('2d');
    ctx.font = m.font; ctx.textBaseline = 'middle'; ctx.lineJoin = 'round';
    let left = n;
    const parts = placed.map(p => { const s = p.word.slice(0, Math.max(0, left)); left -= p.word.length; return { ...p, s }; }).filter(p => p.s);
    ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 8; ctx.lineWidth = stroke * 2; ctx.strokeStyle = '#050505';
    for (const p of parts) ctx.strokeText(p.s, p.x, p.y);
    ctx.shadowColor = 'transparent';
    for (const p of parts) { ctx.fillStyle = p.i >= key ? '#ffffff' : YELLOW; ctx.fillText(p.s, p.x, p.y); }
    return c;
  };
  const total = words.join('').length;
  return Array.from({ length: total }, (_, k) => frame(k + 1));
}

// An abstract city for the radar: roads that run the whole height (so it scrolls without a seam), cross streets, parks and water.
function city(rand) {
  const S = 640, c = createCanvas(S, S), x = c.getContext('2d');
  x.fillStyle = '#1d2726'; x.fillRect(0, 0, S, S);
  x.fillStyle = '#2c4f69'; x.fillRect(rand() < 0.5 ? 0 : S - 130, 70 + rand() * 260, 130, 150 + rand() * 140);
  x.fillStyle = '#2d5a39';
  for (let k = 0; k < 4; k++) x.fillRect(rand() * (S - 120), 30 + rand() * (S - 170), 50 + rand() * 80, 40 + rand() * 80);
  const road = (a, b, c2, d) => { x.lineWidth = rand() < 0.3 ? 11 : 5; x.beginPath(); x.moveTo(a, b); x.lineTo(c2, d); x.stroke(); };
  x.strokeStyle = '#8f9a9c';
  for (let px = 20 + rand() * 40; px < S; px += 60 + rand() * 80) road(px, 0, px, S);
  for (let py = 25 + rand() * 30; py < S - 15; py += 55 + rand() * 75) road(0, py, S, py);
  return c;
}
// One frame of the radar: the map scrolling south under a player arrow, a GPS route to the yellow destination blip (pinned to the rim
// while it is far), a north badge, a thick rim.
function radar(tile, scroll, dest) {
  const B = RB, D = MAP_D, cx = D / 2, cy = D / 2 + 6, c = createCanvas(D, MAP_H), x = c.getContext('2d');
  x.save(); x.beginPath(); x.arc(cx, cy, R, 0, Math.PI * 2); x.clip();
  x.globalAlpha = 0.92;
  const oy = cy - R - tile.height + (scroll % tile.height);
  for (const k of [0, 1]) x.drawImage(tile, cx - tile.width / 2, oy + k * tile.height);
  x.globalAlpha = 1;
  if (dest) {
    const d = Math.hypot(dest.x, dest.y), k = Math.min(1, (R - 14) / d), bx = cx + dest.x * k, by = cy + dest.y * k;
    x.strokeStyle = YELLOW; x.lineWidth = 7; x.lineJoin = 'round';
    x.beginPath(); x.moveTo(cx, cy); x.lineTo(cx, cy + dest.y); x.lineTo(cx + dest.x, cy + dest.y); x.stroke();
    x.fillStyle = YELLOW; x.strokeStyle = '#000'; x.lineWidth = 3;
    x.beginPath(); x.arc(bx, by, 11, 0, Math.PI * 2); x.fill(); x.stroke();
  }
  x.restore();
  x.lineWidth = B; x.strokeStyle = '#0b0c0c'; x.beginPath(); x.arc(cx, cy, R + B / 2, 0, Math.PI * 2); x.stroke();
  x.lineWidth = 2.5; x.strokeStyle = 'rgba(255,255,255,0.55)'; x.beginPath(); x.arc(cx, cy, R + B + 1, 0, Math.PI * 2); x.stroke();
  // the player: a white arrow pointing north
  x.fillStyle = '#ffffff'; x.strokeStyle = '#000'; x.lineWidth = 3; x.lineJoin = 'round';
  x.beginPath(); x.moveTo(cx, cy - 16); x.lineTo(cx + 12, cy + 12); x.lineTo(cx, cy + 5); x.lineTo(cx - 12, cy + 12); x.closePath(); x.stroke(); x.fill();
  // north: a small badge on the rim
  x.fillStyle = '#0b0c0c'; x.beginPath(); x.arc(cx, cy - R - B / 2, 17, 0, Math.PI * 2); x.fill();
  x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineWidth = 2; x.stroke();
  x.fillStyle = '#ffffff'; x.font = `700 22px ${SANS}`; x.textAlign = 'center'; x.textBaseline = 'middle'; x.fillText('N', cx, cy - R - B / 2 + 1);
  return c;
}

// Five small stars, `lit` of them white; `blink` (a star's index) is drawn off, for the flashing as one lights.
const STARS = { w: 310, h: 68 };
function stars(lit, blink = -1) {
  const c = createCanvas(STARS.w, STARS.h), x = c.getContext('2d');
  for (let k = 0; k < 5; k++) {
    const cx = 32 + k * 61.5, cy = 34, on = k < lit && k !== blink;
    x.beginPath();
    for (let i = 0; i < 10; i++) { const r = i % 2 ? 12.5 : 29, a = -Math.PI / 2 + (i * Math.PI) / 5; x.lineTo(cx + r * Math.cos(a), cy + r * Math.sin(a)); }
    x.closePath(); x.lineJoin = 'round';
    x.lineWidth = 6; x.strokeStyle = on ? '#000' : 'rgba(0,0,0,0.7)'; x.stroke();
    x.fillStyle = on ? '#ffffff' : 'rgba(255,255,255,0.38)'; x.fill();
  }
  return c;
}
const cash = n => `$${Math.round(n).toLocaleString('en-US')}`;
const MONEY = { size: 84, color: CASH, stroke: 7, strokeColor: '#060806', shadow: 6, maxLines: 1, maxWidth: 700 };
// A cash figure counting from a to b, right-aligned on one canvas width so the $ never jumps. It starts on a, so it can sit two frames
// over the counter before it (a sprite can start a frame or two late; without the overlap the cash winks out at the change).
function money(a, b, wide) {
  const n = a === b ? 1 : 15;
  return Array.from({ length: n }, (_, k) => {
    const t = text(cash(a + (b - a) * ease(k / Math.max(1, n - 1))), MONEY), c = createCanvas(wide, t.height);
    c.getContext('2d').drawImage(t, wide - t.width, 0);
    return c;
  });
}

// ---------------------------------------------------------------- the phone

// The contact's avatar: an unknown caller's grey silhouette in a disc.
function avatar(x, cx, cy, r) {
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = '#2b3038'; x.fill(); x.clip();
  x.fillStyle = '#6d7480';
  x.beginPath(); x.arc(cx, cy - r * 0.18, r * 0.38, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(cx, cy + r * 0.78, r * 0.72, r * 0.55, 0, 0, Math.PI * 2); x.fill();
  x.restore();
}
// Waveform bars that move while the contact talks and lie flat otherwise.
function wave(x, x0, x1, cy, maxH, t, level, color = '#ffffff') {
  x.fillStyle = color;
  for (let i = 0, n = Math.floor((x1 - x0) / 20); i < n; i++) {
    const h = 6 + level * maxH * Math.abs(Math.sin(t * 13 + i * 1.7) * Math.sin(t * 7.3 + i * 0.9) + 0.25 * Math.sin(t * 29 + i));
    x.beginPath(); x.roundRect(x0 + i * 20, cy - h / 2, 10, h, 5); x.fill();
  }
}
// The incoming call, the hero of the opening: a wide dark-glass card with the unknown caller, two rings pulsing out of the avatar
// until it is answered, then a call timer, a waveform while they talk and what they say in big type underneath. Whole on frame one.
const CARD = { w: 700, h: 356 };
function callCard(t, line, subs) {
  const c = createCanvas(CARD.w, CARD.h), x = c.getContext('2d'), live = line && t >= line.t0, talking = live && t <= line.t1;
  x.drawImage(panel({ w: CARD.w, h: CARD.h, color: GLASS, radius: 42, border: 3, borderColor: 'rgba(255,255,255,0.2)' }), 0, 0);
  if (!live) for (const k of [0, 0.5]) { // ringing
    const p = (t * 1.4 + k) % 1;
    x.strokeStyle = `rgba(118,226,124,${(0.8 * (1 - p)).toFixed(3)})`; x.lineWidth = 6;
    x.beginPath(); x.arc(106, 108, 64 + p * 32, 0, Math.PI * 2); x.stroke();
  }
  avatar(x, 106, 108, 62);
  x.textBaseline = 'middle'; x.fillStyle = '#ffffff'; x.font = `700 66px ${SANS}`; x.letterSpacing = '5px'; x.fillText('UNKNOWN', 200, 84);
  x.font = `700 32px ${SANS}`; x.letterSpacing = '4px'; x.fillStyle = live ? 'rgba(118,226,124,0.95)' : 'rgba(255,255,255,0.65)';
  x.fillText(live ? `00:${pad2(Math.floor(t - line.t0))}` : 'MOBILE', 203, 144);
  wave(x, 44, 670, 224, 44, t, talking ? 1 : 0, live ? '#ffffff' : 'rgba(255,255,255,0.35)');
  if (!live) { // ringing: the big line says so, pulsing with the rings
    x.font = `700 54px ${SANS}`; x.letterSpacing = '7px'; x.textAlign = 'center'; x.fillStyle = `rgba(255,255,255,${(0.6 + 0.4 * Math.abs(Math.cos(t * Math.PI * 1.4))).toFixed(3)})`;
    x.fillText('INCOMING CALL', CARD.w / 2 + 4, 306); x.textAlign = 'left';
  }
  x.letterSpacing = '0px';
  const s = subs.find(p => t >= p.t0 && t < p.t1);
  if (s) x.drawImage(s.img, Math.round((CARD.w - s.img.width) / 2), 262 + Math.round((84 - s.img.height) / 2));
  return c;
}
// The call kept going mid-mission: a small glass pill with the caller and a waveform.
const PILL = { w: 440, h: 104 };
function pill(t, talking) {
  const c = createCanvas(PILL.w, PILL.h), x = c.getContext('2d');
  x.drawImage(panel({ w: PILL.w, h: PILL.h, color: GLASS, radius: 52, border: 3, borderColor: 'rgba(255,255,255,0.2)' }), 0, 0);
  avatar(x, 52, 52, 36);
  x.textBaseline = 'middle'; x.fillStyle = '#ffffff'; x.font = `700 36px ${SANS}`; x.letterSpacing = '4px'; x.fillText('UNKNOWN', 104, 34); x.letterSpacing = '0px';
  wave(x, 106, 420, 72, 24, t, talking ? 1 : 0.05);
  return c;
}
const SUB = { size: 50, maxWidth: 430, maxLines: 2, plate: 'rgba(0,0,0,0.62)', pad: 12 };
const sentences = l => shareTime(l.text.match(/[^.!?]+[.!?]*/g)?.map(p => p.trim()).filter(Boolean) ?? [l.text], l.t0, l.t1 - l.t0, 0.7);

// ---------------------------------------------------------------- the ending

// MISSION PASSED: a gold band wipes across, the sheared title slams onto it, and real counts tick up on a panel under it.
const BAND = 236, ROW = 80, BOX = 760;
function banner() {
  const h = BAND, band = createCanvas(W, h), x = band.getContext('2d');
  x.drawImage(panel({ w: W, h, color: GOLD }), 0, 0);
  x.fillStyle = 'rgba(0,0,0,0.85)'; x.fillRect(0, 0, W, 9); x.fillRect(0, h - 9, W, 9);
  x.fillStyle = 'rgba(255,255,255,0.4)'; x.fillRect(0, 16, W, 4);
  return band;
}
// One row of the tally: the label left, the value counting up on the right. RESPECT + is one phrase across the row.
function statRow(label, value, n = 1) {
  const w = BOX - 80;
  if (value === '+') { const t = text(`${label} +`, { size: 58, spacing: 5, color: YELLOW, shadow: 0 }), c = createCanvas(w, t.height); c.getContext('2d').drawImage(t, Math.round((w - t.width) / 2), 0); return [c]; }
  const l = text(label, { size: 52, spacing: 4, shadow: 0 });
  return Array.from({ length: n }, (_, k) => {
    const v = text(typeof value === 'number' ? String(Math.round(value * ease((k + 1) / n))) : value, { size: 60, color: YELLOW, shadow: 0 });
    const c = createCanvas(w, Math.max(l.height, v.height)), x = c.getContext('2d');
    x.drawImage(l, 0, Math.round((c.height - l.height) / 2)); x.drawImage(v, c.width - v.width, Math.round((c.height - v.height) / 2));
    return c;
  });
}
// A full-frame veil: the picture dims (passed) or drains to grey with a dark red floor (failed).
function veil(p, fail) {
  const c = createCanvas(W, H), x = c.getContext('2d');
  if (!fail) { x.fillStyle = `rgba(0,0,0,${(0.42 * p).toFixed(3)})`; x.fillRect(0, 0, W, H); return c; }
  x.fillStyle = `rgba(78,78,78,${(0.6 * p).toFixed(3)})`; x.fillRect(0, 0, W, H);
  const g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, `rgba(0,0,0,${(0.35 * p).toFixed(3)})`); g.addColorStop(0.5, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(60,0,0,${(0.55 * p).toFixed(3)})`);
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return c;
}
const flash = () => [0.5, 0.3, 0.14, 0.05].map(a => { const c = createCanvas(W, H), x = c.getContext('2d'); x.fillStyle = `rgba(255,250,225,${a})`; x.fillRect(0, 0, W, H); return c; });

// ---------------------------------------------------------------- the layers

// How much of the faces a box covers from the eyes down (face boxes are grown up over the hair and forehead, which may be covered).
const onFaces = (b, faces) => faces.reduce((a, f) => a + Math.max(0, Math.min(b.x + b.w, f.x + f.w) - Math.max(b.x, f.x)) * Math.max(0, Math.min(b.y + b.h, f.y + f.h) - Math.max(b.y, f.y + 0.35 * f.h)), 0);

function dress({ total, shots, lines, owner, facts, plan }) {
  const out = [], beats = new Map();
  for (const s of shots) (beats.get(s.b) ?? beats.set(s.b, []).get(s.b)).push(s);
  const span = b => { const ss = beats.get(b); return [ss[0].t0, ss.at(-1).t0 + ss.at(-1).dur]; };
  const shotAt = t => shots.find(s => t >= s.t0 && t < s.t0 + s.dur) ?? shots.at(-1);
  // The faces on screen between two reel times: a shot's boxes carry their clip time t (sampled now and then) and a shot plays its clip
  // from s.start, so it is the samples inside the window plus the nearest one on each side.
  const facesIn = (t0, t1) => shots.filter(s => s.t0 < t1 && s.t0 + s.dur > t0).flatMap(s => {
    const a = s.start + Math.max(0, t0 - s.t0), b = s.start + Math.min(s.dur, t1 - s.t0), ts = [...new Set(s.faces.map(f => f.t).filter(t => t != null))].sort((p, q) => p - q);
    const keep = new Set([...ts.filter(t => t >= a && t <= b), ts.findLast(t => t < a), ts.find(t => t > b)]);
    return s.faces.filter(f => f.t == null || keep.has(f.t));
  });
  const hookB = shots[0].b, last = shots.at(-1), payB = last.b, [payT0] = span(payB), hookEnd = span(hookB)[1];
  const lineOf = b => lines.find(l => l.b === b), payLine = lineOf(payB);
  const verdict = /wasted|busted/i.exec(last.beat?.label ?? '')?.[0].toUpperCase();
  // When the ending lands: a fail where the clip slows down; a pass as late as its tally can still count up and be read, so the payoff plays out first.
  const slow = last.effects.find(e => e.kind === 'slowmo' || e.kind === 'freeze');
  const end = verdict && slow ? Math.min(total - 1.6, last.t0 + slow.at) : Math.min(total - 1.8, Math.max(total - 2.4, (payLine?.t1 ?? payT0) + 0.15));
  const objs = [...beats.keys()].filter(b => b !== hookB && b !== payB && beats.get(b)[0].beat?.label).map((b, k) => {
    const [t0, t1] = span(b), label = beats.get(b)[0].beat.label;
    return { b, k, label, frames: objective(label), t0: t0 + (k ? 0.12 : 0.45), t1: Math.max(t0 + 0.9, t1 - 0.22) };
  });
  // The bottom-left stack: the radar right above the tallest objective, hidden where it would sit on a face from the eyes down; each
  // objective on the bottom line, climbing (over the radar only when that is hidden) when a face is there.
  const mapY = SAFE.y1 + 10 - Math.max(110, ...objs.map(o => o.frames[0].height)) - 8 - MAP_H, mapBox = { x: SAFE.x0 - 14, y: mapY, w: MAP_D, h: MAP_H };
  const mapHit = faces => onFaces(mapBox, faces) > 0.08 * mapBox.w * mapBox.h;
  for (const o of objs) {
    const h = o.frames[0].height, w = o.frames.at(-1).width, faces = facesIn(o.t0, o.t1), map = !mapHit(faces);
    const at = y => onFaces({ x: SAFE.x0 - 14, y, w, h }, faces) + (map && y < mapY + MAP_H && y + h > mapY ? 0.5 * w * h : 0);
    o.y = SAFE.y1 + 10 - h;
    for (let y = o.y; y >= 560; y -= 8) if (at(y) < at(o.y) - 0.05 * w * h) o.y = y;
  }
  const moneyH = text(cash(0), MONEY).height, starsY = SAFE.y0 + moneyH - 34, hudBottom = starsY + STARS.h + 10;

  // 1. The call: the card over the hook, ringing until the contact speaks, then his words in it. It goes where it covers the least of
  // a face below the forehead, the lowest such place (a phone comes up from below).
  const hookLine = lineOf(hookB), callEnd = hookLine ? Math.min(hookEnd, hookLine.t1 + 0.3) : hookEnd;
  const subs = hookLine ? sentences(hookLine).map(p => ({ ...p, img: text(p.text, { size: 60, maxWidth: 640, maxLines: 1, shadow: 0 }) })) : [];
  const hookFaces = facesIn(0, callEnd), first = facesIn(0, 1.5), cardX = Math.round((W - CARD.w) / 2); // the first second and a half counts twice
  const cost = y => onFaces({ x: cardX, y, w: CARD.w, h: CARD.h }, hookFaces) + onFaces({ x: cardX, y, w: CARD.w, h: CARD.h }, first);
  let cardY = SAFE.y1 - CARD.h;
  for (let y = cardY; y >= hudBottom; y -= 8) if (cost(y) < cost(cardY)) cardY = y;
  out.push({ frames: at15(Math.round(callEnd * FPS), t => callCard(t, hookLine, subs)), x: cardX, y: cardY, t0: 0, t1: callEnd, exit: 'fade', sound: 'ring' });
  // The mission's name slams in big as the call ends: as high as it can go (under the contact's words) on the least of a face, never
  // on the first objective.
  const name = plan.beats[hookB]?.label && objs.length ? trim(shear(text(plan.beats[hookB].label.toUpperCase(), { ...POSTER, size: 196, color: GOLD, stroke: 8, shadow: 16, spacing: 6, maxWidth: 700, maxLines: 2 }), 0.12)) : null;
  const title = name && { image: name, x: Math.round((W - name.width) / 2), y: hudBottom, t0: callEnd - 0.1, t1: Math.min(callEnd + 1.6, objs[0].t1 - 0.1), enter: 'slam', exit: 'fade', sound: 'hit' };
  if (title) { // (when the only clear place is the first objective's, the name leaves as that starts typing)
    const faces = facesIn(title.t0, title.t1), o = objs[0], oh = o.frames[0].height;
    const at = (y, both = true) => onFaces({ ...title, y, w: name.width, h: name.height }, faces) + (both && y < o.y + oh + 10 && y + name.height > o.y - 10 ? 1e9 : 0);
    const both = (() => { for (let y = hudBottom; y <= SAFE.y1 + 10 - name.height; y += 8) if (at(y) < at(title.y)) title.y = y; return at(title.y) < 1e9; })();
    if (!both) { title.t1 = o.t0 + 0.1; for (let y = hudBottom; y <= SAFE.y1 + 10 - name.height; y += 8) if (at(y, false) < at(title.y, false)) title.y = y; }
  }

  // 2. The HUD, all along until the ending: cash and stars top right; the radar bottom left once the call is over.
  const start = 1000 + 250 * facts.items, pay = objs.map((_, k) => 250 * (k + 1)), reward = 500 * (objs.length + 2);
  const steps = [start, ...pay.map((p, k) => start + pay.slice(0, k + 1).reduce((a, b) => a + b, 0))];
  const wide = text(cash(steps.at(-1) + reward), MONEY).width + 30;
  const times = [0, ...objs.map(o => o.t1)];
  times.forEach((t, k) => out.push({ frames: money(steps[Math.max(0, k - 1)], steps[k], wide), x: SAFE.x1 - wide, y: SAFE.y0, t0: t, t1: (times[k + 1] ?? (verdict ? total : end + 0.6)) + 2 / FPS })); // on a pass the reward counter takes over
  // a star lights at each objective done, the last one when the ending lands; each blinks as it comes on
  const lights = [...objs.map(o => o.t1), ...(objs.length < 5 ? [end] : [])].slice(0, 5), starsX = SAFE.x1 - STARS.w;
  // (each row of stars stays two frames into the next, which can start a frame or two late: otherwise they all wink out at the change)
  out.push({ image: stars(0), x: starsX, y: starsY, t0: 0, t1: (lights[0] ?? total) + 2 / FPS });
  lights.forEach((t, k) => out.push({ frames: [0, 1, 0, 1, 0, 1, 0].flatMap(off => Array(3).fill(stars(k + 1, off ? k : -1))), x: starsX, y: starsY, t0: t, t1: lights[k + 1] ? lights[k + 1] + 2 / FPS : total }));
  // the radar: hidden on a drawn card, on a face, under the mission's name and under an objective that had to climb onto it
  const rand = dice(plan.title || plan.premise || 'mission'), tile = city(rand), onMap = (y, h) => y < mapY + MAP_H && y + h > mapY;
  const covers = t => shotAt(t).kind === 'card' || mapHit(facesIn(t - 0.2, t + 0.2)) || objs.some(o => t > o.t0 - 0.15 && t < o.t1 + 0.15 && onMap(o.y, o.frames[0].height)) || (title && t < title.t1 + 0.15 && onMap(title.y, name.height));
  const heading = objs.map(() => rand() * Math.PI * 2), blank = createCanvas(mapBox.w, mapBox.h);
  const destAt = t => {
    const o = objs.find(q => t < q.t1 + 0.1) ?? null;
    if (!o) return null;
    const p = t < o.t0 ? 0 : ease((t - o.t0) / (o.t1 - o.t0)), d = R * (1.7 - 1.55 * p);
    return { x: d * Math.cos(heading[o.k]), y: d * Math.sin(heading[o.k]) };
  };
  // it bows out as the payoff starts: that picture stays clean (a face the phone missed, side-on, is often in it)
  out.push({ frames: at15(Math.round((payT0 - callEnd) * FPS), t => (covers(t + callEnd) ? blank : radar(tile, (t + callEnd) * 46, destAt(t + callEnd)))), x: mapBox.x, y: mapY, t0: callEnd, t1: payT0, exit: 'fade' });

  // 3. The mission's name, then one objective per clip, typed on bottom left; a flash and a tick as each clip ends.
  if (title) out.push(title);
  for (const o of objs) {
    out.push({ frames: o.frames, x: SAFE.x0 - 14, y: o.y, t0: o.t0, t1: o.t1, exit: 'fade', over: true });
    out.push({ frames: flash(), x: 0, y: 0, t0: o.t1, t1: o.t1 + 4 / FPS, sound: 'tick' });
    const plus = text(`+${cash(pay[o.k])}`, { ...MONEY, size: 58 });
    out.push({ image: plus, x: SAFE.x1 - plus.width, y: hudBottom, t0: o.t1, t1: o.t1 + 0.9, enter: 'pop', exit: 'fade' });
  }

  // 4. Every line after the call: the pill top left with the words under it, kept off faces.
  for (const l of lines.filter(x => x.b !== hookB && x.t0 < end)) {
    const parts = sentences(l), t1 = Math.min(end, l.t1 + 0.35);
    const imgs = parts.map(p => text(p.text, SUB)), hgt = PILL.h + 12 + Math.max(...imgs.map(i => i.height));
    const y = clearOf(SAFE.y0, hgt, facesIn(l.t0 - 0.2, t1).filter(f => f.x < SAFE.x0 + 470), { ...SAFE, y1: mapY - 10 });
    out.push({ frames: at15(Math.round((t1 - l.t0 + 0.2) * FPS), t => pill(t, t + l.t0 - 0.2 <= l.t1)), x: SAFE.x0, y, t0: l.t0 - 0.2, t1, exit: 'fade', over: true });
    parts.forEach((p, k) => out.push({ image: imgs[k], x: SAFE.x0 - 6, y: y + PILL.h + 8, t0: p.t0, t1: k === parts.length - 1 ? t1 : p.t1, over: true }));
  }

  // 5. The ending.
  const faces = facesIn(end, total);
  if (verdict) {
    const drain = Array.from({ length: 14 }, (_, k) => veil(ease((k + 1) / 14), true)).flatMap(c => [c, c]);
    out.push({ frames: drain, x: 0, y: 0, t0: end, t1: total, over: true });
    const word = shear(text(verdict, { ...POSTER, size: 270, color: BLOOD, stroke: 8, shadow: 18, spacing: 8, maxWidth: 760, maxLines: 1 }), 0.1);
    const sub = text('MISSION FAILED', { size: 54, spacing: 9, shadow: 10, stroke: 4 }), y = clearOf(640, word.height + sub.height, faces, SAFE);
    const at = Math.min(end + 0.6, total - 1.3);
    out.push({ image: word, x: Math.round((W - word.width) / 2), y, t0: at, t1: total, enter: 'slam', over: true, sound: 'wasted' });
    out.push({ image: sub, x: Math.round((W - sub.width) / 2), y: y + word.height - 18, t0: at + 0.35, t1: total, enter: 'fade', over: true });
    return out;
  }
  out.push({ frames: Array.from({ length: 8 }, (_, k) => veil((k + 1) / 8, false)), x: 0, y: 0, t0: end, t1: total, over: true });
  const passed = shear(text('MISSION PASSED', { ...POSTER, size: 196, color: '#1a1206', shadow: 0, spacing: 5, maxWidth: 820, maxLines: 1 }), 0.14);
  const hours = (() => { const ts = shots.map(s => s.item?.taken).filter(Boolean).map(t => new Date(t).getTime()); return ts.length > 1 ? (Math.max(...ts) - Math.min(...ts)) / 36e5 : 0; })();
  const rows = [['OBJECTIVES', `${objs.length}/${objs.length}`], ['CLIPS', facts.clips], ...(hours >= 48 ? [['DAYS', Math.round(hours / 24)]] : hours >= 1 ? [['HOURS', Math.round(hours)]] : []), ['RESPECT', '+']];
  const head = owner ? text(`${owner}'s camera roll`.toUpperCase(), { size: 36, spacing: 7, shadow: 0, color: 'rgba(255,255,255,0.75)', maxWidth: 660 }) : null;
  const box = panel({ w: BOX, h: rows.length * ROW + 44 + (head ? head.height : 0), color: 'rgba(8,10,14,0.82)', radius: 24 });
  const top = clearOf(hudBottom + 16, BAND + 24 + box.height, faces, { ...SAFE, y0: hudBottom + 16 });
  out.push({ image: banner(), x: 0, y: top, t0: end + 0.05, t1: total, enter: 'slide', from: 'left', over: true });
  out.push({ image: passed, x: Math.round((W - passed.width) / 2), y: top + Math.round((BAND - passed.height) / 2), t0: end + 0.2, t1: total, enter: 'slam', over: true, sound: 'fanfare' });
  out.push({ image: box, x: Math.round((W - box.width) / 2), y: top + BAND + 24, t0: end + 0.45, t1: total, enter: 'fade', over: true });
  let y = top + BAND + 44;
  if (head) { out.push({ image: head, x: Math.round((W - head.width) / 2), y: y - 6, t0: end + 0.5, t1: total, enter: 'fade', over: true }); y += head.height; }
  rows.forEach(([l, v], k) => out.push({ frames: statRow(l, v, typeof v === 'number' ? 16 : 1), x: Math.round((W - BOX) / 2) + 40, y: y + k * ROW, t0: end + 0.45 + k * 0.18, t1: total, over: true }));
  // the reward lands on the cash counter
  out.push({ frames: money(steps.at(-1), steps.at(-1) + reward, wide), x: SAFE.x1 - wide, y: SAFE.y0, t0: end + 0.6, t1: total, over: true });
  return out;
}

// Sounds, made by ffmpeg from sine tones: a phone trill, an objective tick, a short brass-ish fanfare, and the low drop of a fail.
const tone = (f, a, b, decay = 3) => `gte(t,${a})*lt(t,${b})*(sin(2*PI*${f}*t)+0.5*sin(4*PI*${f}*t)+0.25*sin(6*PI*${f}*t))*exp(-${decay}*(t-${a}))*min(1,(t-${a})*60)`;
const FANFARE = [[392, 0, 0.13], [523, 0.13, 0.26], [659, 0.26, 0.39], [523, 0.39, 0.5], [784, 0.5, 1.9, 1.6], [988, 0.5, 1.9, 1.6], [1175, 0.5, 1.9, 1.8]];

export default {
  name: 'Mission',
  outline: `STYLE: MISSION

The camera roll is a mission in an open-world crime game. A gruff contact rings and hands out a job like a crime boss ordering a hit, except the job is something tiny and real from this roll. Then the game takes over: every clip is the next objective, printed on screen in the game's flat orders. The contact mutters down the phone now and then, bored and dry, never excited, never impressed. The software draws the phone, the objectives, the map and the result screen from your words and labels.

Every beat: who is "", text is "", end_card is "". say is the contact on the phone. label is what the game prints.

Every example below is from someone else's roll (a canoe, a laundry room, a dog). Never reuse one of their lines, names or phrasings: build every word from this roll.

THE CALL (the hook, first beat, over the wind-up to the payoff)
- say: the job, in four to six clipped sentences of one to four words, the way a boss gives orders on a burner phone. Built from the payoff's real facts: the thing, its real time of day, one more true detail that only this roll has. When a chat in said_in_chat doubts what the payoff shows, the doubt is why the job exists. It never says how it ends. Nine to fourteen words. Example: "Yeah. It's me. Got a job. The laundry. Midnight. Come alone."
- label: the mission's name, one to three words, the way a game names a mission, from the payoff's action or object (other rolls: "Spin Cycle", "Wet Paint"). Never a person.

OBJECTIVES (the middle beats, one clip each, in time order)
- label: the objective, two to five words, a flat order in the game's voice that ends on its key noun, which the game draws in white. Plain and literal about what really happens in that item; the joke is that it is an order (other rolls: "Carry the canoe." "Lose the dog.").
- say: the contact, two to five words down the phone, NEVER the objective's words or a description of the picture. Something only the phone line knows, and specific to this item: its real hour, a count, a word someone said in heard, or a boss order about the tiny thing in it (other rolls: "Nobody touches the dog." "It's 6 am. Move."). Never a filler like "keep moving" or "good", and never what anyone wears.
- Exactly one objective beat, near the middle, gets the dry aside instead: six to eleven words, the funniest line in the reel, the contact's flat opinion of this job or this crew, about something real in that item (other roll: "I don't ask questions. I'm asking about the canoe."). It may quote someone from heard or a friend from said_in_chat, exactly, in quotation marks.
- A chat in said_in_chat that doubts what another item shows is the best objective in the roll: use it ("Read the message." or an order about what it says), with the contact's reply to it, placed just before the item that answers it. Never first or last.

THE PAYOFF (last beat)
- label: exactly "PASSED" when the job gets done or the doubt is answered. "WASTED" only when the payoff clip plainly shows the attempt going harmlessly wrong (a miss, a slip, a flop). "BUSTED" only when someone is plainly caught in the act.
- say: the contact's last word before the result screen, two to five words, flat (other rolls: "Unbelievable." "Fine. Lose my number."). It never says passed, failed or wasted: the screen does.
- PASSED: start the clip on its best moment. WASTED or BUSTED: put a slowmo at the second it goes wrong (at = seconds after the payoff beat starts) so the picture drains on it.

EFFECTS: a punch on a face moment scored 4 or 5, a shake on a shout the phone heard, a slowmo only on a WASTED or BUSTED payoff. At most three in the reel.

The result screen prints the counts by itself (objectives, clips, hours): never say them as a tally. The contact is a man of few words: the word budget is a hard limit. Never quote a name or a swear. The contact never says "you": he gives orders ("Don't be late."). Nothing he says or the game prints is about what anyone wears or how they look (no socks, sleeves, hoodies, hair, faces): only what they do and the things around them.`,
  label: `The game's on-screen text. The hook: the mission's name, one to three words. Each objective beat: the objective, a flat order of two to five words ending on its key noun ("Go to the gym."). The payoff: exactly PASSED, WASTED or BUSTED. Only the action or the object, never a person, a face, hair, a body, clothes or a filter.`,
  subs: one('job', 'The call over the wind-up gives the job, one objective per clip in time order with the contact muttering, one dry aside, then passed or wasted on the payoff.'),
  target: { thin: 12, short: 16, full: 18 }, beats: { thin: [3, 4], short: [4, 5], full: [5, 6] },
  words: { thin: 20, short: 26, full: 28 }, lineMax: 10,
  voice: { voice: 'am_fenrir', speed: 0.95, age: 0.92, fish: { id: '190b68fcfc3d4ea6b34cf23051159b44', speed: 1.05 }, safeFish: { id: 'f8dfe9c83081432386f143e2fe9767ef', speed: 1.1 } },
  bed: 'mission', captions: 'none', owner: true,
  effects: ['punch', 'shake', 'slowmo'], effectsMax: 3,
  sounds: {
    ring: { synth: "aevalsrc='0.22*(sin(2*PI*1180*t)+sin(2*PI*1480*t))*gt(sin(2*PI*17*t),0)*(lt(t,0.32)+gte(t,0.42)*lt(t,0.74))':s=48000", secs: 0.8, vol: 0.75 },
    hit: { synth: "aevalsrc='0.9*sin(2*PI*(96*t-46*t*t))*exp(-4.5*t)+0.3*sin(2*PI*(192*t-60*t*t))*exp(-7*t)':s=48000", secs: 0.9, vol: 0.9 },
    tick: { synth: "aevalsrc='0.6*sin(2*PI*1568*t)*exp(-22*t)+0.5*gte(t,0.06)*sin(2*PI*2349*t)*exp(-16*(t-0.06))':s=48000", secs: 0.4, vol: 0.7 },
    fanfare: { synth: `aevalsrc='0.16*(${FANFARE.map(([f, a, b, d]) => tone(f, a, b, d)).join('+')})*min(1,(1.9-t)*4)':s=48000`, secs: 1.9, vol: 1 },
    wasted: { synth: "aevalsrc='0.9*sin(2*PI*(70*t-12*t*t))*exp(-1.6*t)+0.35*sin(2*PI*(520*t-140*t*t))*exp(-2.2*t)':s=48000", secs: 2, vol: 0.8 },
  },
  dress,
  look: {
    ...VOICED, subtitles: false, lead: 0.7, gap: 0.9, outro: 2.8, clipVol: 0.22, bedVol: 0.3, voVol: 2, fxVol: 1,
    // game footage: sharper, a little more contrast and colour, cooler shadows
    grade: { saturation: 1.12, contrast: 1.1, gamma: 0.97, filter: 'colorbalance=rs=-0.03:bs=0.05:rm=-0.02:bm=0.03,unsharp=5:5:0.8:5:5:0' },
  },
};
