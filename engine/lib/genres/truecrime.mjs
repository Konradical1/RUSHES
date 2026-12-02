// M. True crime: a grave cold-case narrator lays the roll out as a case file about something completely harmless. The seriousness is the joke.
// Dressed with lib/dress.mjs: a cold, dark picture with a heavy vignette that lifts on the payoff (a layer, so the payoff alone plays in full
// colour), a camcorder corner (blinking REC dot, the real time typed out), photos as prints dropped on a desk with exhibit tags, a red ring
// that draws itself round a face, a case file card with a stamp that slams in, an evidence board with red string, black bars over names,
// witness lower thirds and subtitles. Its sounds are made by ffmpeg: a low drone, a deep hit, typewriter ticks, a camera shutter.
import path from 'node:path';
import { VOICED, one } from '../looks.mjs';
import { text, stamp, lowerThird, chatThread, createCanvas, loadImage, W, H, FPS, SAFE } from '../dress.mjs';
import { shareTime, clearOf } from '../text.mjs';
import { still } from '../ff.mjs';
import { blurRects } from '../ingest.mjs';
import { screenBoxes } from '../render.mjs';

const RED = '#d8231a', PAPER = '#f2eee4', INK = '#2b241c', MANILA = '#cdb27c';
const SUB_BOTTOM = 1236, SUB_TOP = 1090; // subtitles sit on the bottom of the area the apps leave clear; everything else stays above SUB_TOP
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const biggest = (a, b) => b.w * b.h - a.w * a.h;

// A typewriter look from the fonts on hand: TikTok Sans with every character centred in a cell of one width.
// `upto` letters are drawn on the whole line's canvas, so typing it out never moves it.
function mono(str, { size = 60, color = PAPER, upto = Infinity, shadow = 8 } = {}) {
  const cell = Math.round(size * 0.68), pad = 12;
  const c = createCanvas(cell * str.length + pad * 2, Math.round(size * 1.3) + pad * 2), x = c.getContext('2d');
  x.font = `700 ${size}px "TikTok Sans"`; x.textAlign = 'center'; x.textBaseline = 'alphabetic'; x.fillStyle = color;
  if (shadow) { x.shadowColor = 'rgba(0,0,0,0.9)'; x.shadowBlur = shadow; }
  const base = c.height / 2 + size * 0.36, cap = size * 0.72;
  [...str].slice(0, upto).forEach((ch, i) => {
    const cx = pad + cell * (i + 0.5), k = Math.min(1, (cell * 0.92) / x.measureText(ch).width); // a wide letter (M, W) is narrowed to its cell
    x.setTransform(k, 0, 0, 1, cx * (1 - k), 0); x.fillText(ch, cx, base); x.setTransform(1, 0, 0, 1, 0, 0);
    if (ch === 'I') { const bw = cell * 0.56, t = size * 0.12; x.fillRect(cx - bw / 2, base - cap, bw, t); x.fillRect(cx - bw / 2, base - t, bw, t); } // a typewriter I has slabs
  });
  return c;
}
const typed = (str, st, cps = 20) => [...str].flatMap((ch, i) => (ch === ' ' ? [] : Array(Math.round(FPS / cps)).fill(mono(str, { ...st, upto: i + 1 }))));

// The camcorder clock: the item's real day and minute, "TUE 7:01 PM".
const DAY = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];
const clock = taken => {
  if (!taken) return 'TIME UNKNOWN';
  const h = Number(taken.slice(11, 13));
  return `${DAY[new Date(taken).getDay()]} ${h % 12 || 12}:${taken.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`;
};

// REC with a red dot that blinks: half a second on, half off (a looping layer).
function rec() {
  const word = mono('REC', { size: 52, color: PAPER, shadow: 6 }), on = createCanvas(word.width + 54, word.height), off = createCanvas(on.width, on.height);
  for (const c of [on, off]) c.getContext('2d').drawImage(word, 54, 0);
  const x = on.getContext('2d');
  x.fillStyle = RED; x.shadowColor = 'rgba(0,0,0,0.8)'; x.shadowBlur = 6; x.beginPath(); x.arc(28, on.height / 2, 19, 0, Math.PI * 2); x.fill();
  return [...Array(15).fill(on), ...Array(15).fill(off)];
}

// The cold grade and its heavy vignette as one layer over every shot before the payoff: blue-grey in the middle, near black at the edges.
// ponytail: a layer can only mix a colour in, so the picture loses some contrast with its colour; a per-shot grade in render.mjs
// (look.grade on every shot but the payoff) would keep the contrast.
let cold;
function tint() {
  if (cold) return cold;
  cold = createCanvas(W, H);
  const x = cold.getContext('2d'), g = x.createRadialGradient(W / 2, H * 0.44, 100, W / 2, H * 0.44, 1150);
  g.addColorStop(0, 'rgba(52,66,80,0.5)'); g.addColorStop(0.5, 'rgba(26,36,46,0.64)'); g.addColorStop(1, 'rgba(0,0,0,0.95)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return cold;
}

// A dark wooden desk and a dark cork board, the same on every reel.
const surfaces = {};
function surface(kind) {
  if (surfaces[kind]) return surfaces[kind];
  const c = createCanvas(W, H), x = c.getContext('2d');
  let r = 11;
  const rnd = () => (r = (r * 16807) % 2147483647) / 2147483647;
  x.fillStyle = kind === 'desk' ? '#1c1510' : '#4a3420'; x.fillRect(0, 0, W, H);
  if (kind === 'desk') {
    for (let i = 0; i < 90; i++) {
      const y = rnd() * H, a = 4 + rnd() * 10, p = rnd() * 6;
      x.strokeStyle = `rgba(${rnd() < 0.5 ? '92,66,42' : '6,4,2'},${0.2 + rnd() * 0.3})`; x.lineWidth = 1 + rnd() * 4;
      x.beginPath(); for (let X = 0; X <= W; X += 40) x.lineTo(X, y + a * Math.sin(X / 260 + p)); x.stroke();
    }
  } else {
    for (let i = 0; i < 14000; i++) { x.fillStyle = `rgba(${rnd() < 0.5 ? '150,110,66' : '18,10,4'},${0.3 + rnd() * 0.4})`; x.fillRect(rnd() * W, rnd() * H, 2 + rnd() * 3, 2 + rnd() * 3); }
    const g = x.createRadialGradient(W / 2, H * 0.42, 200, W / 2, H * 0.42, 1200); // a lamp over the middle of the board
    g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, 'rgba(0,0,0,0.8)'); x.fillStyle = g; x.fillRect(0, 0, W, H);
  }
  return (surfaces[kind] = c);
}

// A manila evidence tag with a string hole: "EXHIBIT A".
function tag(letter, size = 68) {
  const t = text(`EXHIBIT ${letter}`, { font: 'League Gothic', weight: '400', size, color: INK, spacing: 3 });
  const w = t.width + size * 0.75, h = t.height + 4, c = createCanvas(Math.ceil(w) + 24, Math.ceil(h) + 24), x = c.getContext('2d');
  x.translate(12, 10); x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 12; x.shadowOffsetY = 5;
  x.fillStyle = MANILA; x.beginPath(); x.roundRect(0, 0, w, h, 10); x.fill(); x.shadowColor = 'transparent';
  x.fillStyle = '#3a2e20'; x.beginPath(); x.arc(size * 0.36, h / 2, size * 0.11, 0, Math.PI * 2); x.fill();
  x.drawImage(t, size * 0.62, 2);
  return c;
}

// A picture as a print: white border, shadow, turned by `angle`, with its exhibit tag on the corner and a red pin if asked.
// at(u, v) says where a point of the picture (0 to 1 across and down) lands on the returned canvas.
function print(img, { maxW, maxH, angle, letter = '', pin = false, filter = 'none' }) {
  const k = Math.min(maxW / img.width, maxH / img.height), iw = img.width * k, ih = img.height * k, b = Math.round(Math.max(16, Math.min(iw, ih) * 0.045));
  const pw = iw + 2 * b, ph = ih + 2 * b, cos = Math.cos(angle), sin = Math.sin(angle);
  const c = createCanvas(Math.ceil(Math.abs(pw * cos) + Math.abs(ph * sin)) + 120, Math.ceil(Math.abs(pw * sin) + Math.abs(ph * cos)) + 120), x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(angle);
  x.shadowColor = 'rgba(0,0,0,0.75)'; x.shadowBlur = 30; x.shadowOffsetY = 16; x.fillStyle = PAPER; x.fillRect(-pw / 2, -ph / 2, pw, ph);
  x.shadowColor = 'transparent'; x.filter = filter; x.drawImage(img, -iw / 2, -ih / 2, iw, ih); x.filter = 'none';
  if (letter) { const t = tag(letter, pin ? 44 : 60); x.rotate(0.07); x.drawImage(t, pw / 2 - t.width + 30, ph / 2 - t.height * 0.55); x.rotate(-0.07); }
  if (pin) { x.fillStyle = RED; x.shadowColor = 'rgba(0,0,0,0.7)'; x.shadowBlur = 8; x.shadowOffsetY = 4; x.beginPath(); x.arc(0, -ph / 2 + b, 15, 0, Math.PI * 2); x.fill(); }
  const at = (u, v) => { const X = (u - 0.5) * iw, Y = (v - 0.5) * ih; return { x: c.width / 2 + X * cos - Y * sin, y: c.height / 2 + X * sin + Y * cos }; };
  return { image: c, at, iw, ih, pin: at(0.5, -b / ih) };
}

// A chat as a printout for the board: its last lines in grey bubbles on a dark screen, the sender a black bar (never a pixel of the screenshot).
function chatPrint(said) {
  const bs = said.slice(-2).map(l => text(l, { size: 50, maxWidth: 400, maxLines: 3, plate: '#3a3b41', pad: 10 }));
  const c = createCanvas(460, Math.max(560, 110 + bs.reduce((n, b) => n + b.height + 10, 0))), x = c.getContext('2d');
  x.fillStyle = '#16181c'; x.fillRect(0, 0, c.width, c.height);
  x.fillStyle = '#000000'; x.fillRect(16, 30, 260, 50);
  let y = 100;
  for (const b of bs) { x.drawImage(b, 12, y); y += b.height + 10; }
  return c;
}

// The picture of an item: a chat as a printout; a photo upright as the cut makes it (never one with names in it: that stays footage,
// blurred by the cut, with bars on top); a clip as its frame nearest second t (img.t says which second that was).
async function picture(it, t = 0) {
  try {
    if (it.desc?.said_in_chat?.length) return chatPrint(it.desc.said_in_chat);
    if (it.kind === 'video') {
      const f = it.frames.reduce((a, g) => (Math.abs(g.t - t) < Math.abs(a.t - t) ? g : a)), img = await loadImage(f.file);
      if (!it.mirrored) { img.t = f.t; return img; }
      // ingest flipped this selfie clip's frames for the describer: flipped back, the print matches the reel and its face boxes
      const c = createCanvas(img.width, img.height), x = c.getContext('2d');
      x.translate(img.width, 0); x.scale(-1, 1); x.drawImage(img, 0, 0);
      c.t = f.t; return c;
    }
    if (blurRects(it)?.length !== 0) return null;
    const file = path.join(path.dirname(it.frames[0].file), `${it.id}-print.jpg`);
    await still(it.file, "scale='min(1400,iw)':'min(1400,ih)':force_original_aspect_ratio=decrease:force_divisible_by=2", file, 3);
    return await loadImage(file);
  } catch { return null; }
}
// The biggest face the phone found in a picture (0 to 1 of it): any for a photo, near second t for a clip's frame.
const faceIn = (it, t) => (it.faces ?? []).filter(g => t == null || g.t == null || Math.abs(g.t - t) <= 0.4).flatMap(g => g.boxes ?? []).map(([x, y, w, h]) => ({ x, y, w, h })).sort(biggest)[0];
// Where a print's ring goes and how big: round its face (eyes level), else its middle.
const ringOn = (p, f) => ({ o: f ? p.at(f.x + f.w / 2, f.y + f.h * 0.42) : p.at(0.5, 0.5), r: f ? Math.max(64, f.w * p.iw * 0.75, f.h * p.ih * 0.75) : Math.min(p.iw, p.ih) * 0.28 });

// A print dropped on the desk: from 12% larger to its place in five frames. m is how much larger the frames are on each side.
function drop(c) {
  const m = Math.ceil(Math.max(c.width, c.height) * 0.07), frames = [];
  for (let k = 0; k <= 5; k++) {
    const s = 1 + 0.12 * (1 - k / 5) ** 2, o = createCanvas(c.width + 2 * m, c.height + 2 * m), x = o.getContext('2d');
    x.globalAlpha = Math.min(1, 0.4 + k / 4); x.translate(o.width / 2, o.height / 2); x.scale(s, s); x.drawImage(c, -c.width / 2, -c.height / 2);
    frames.push(o);
  }
  return { frames, m };
}

// A red ring drawn by hand round a point, radius r: it draws itself in 9 frames and ends a little past where it began.
function ring(r) {
  const R = Math.ceil(r * 1.25 + 16), frames = [];
  for (let k = 1; k <= 9; k++) {
    const c = createCanvas(2 * R, 2 * R), x = c.getContext('2d');
    x.strokeStyle = RED; x.lineWidth = Math.max(8, r * 0.06); x.lineCap = 'round'; x.lineJoin = 'round'; x.shadowColor = 'rgba(0,0,0,0.5)'; x.shadowBlur = 6;
    x.beginPath();
    for (let i = 0; i <= Math.round((80 * k) / 9); i++) {
      const a = -2.3 + (i / 80) * (Math.PI * 2 + 0.55), rr = r * (1 + 0.05 * Math.sin(3 * a + 1) + 0.06 * (i / 80));
      x.lineTo(R + rr * 0.93 * Math.cos(a), R + rr * 1.07 * Math.sin(a));
    }
    x.stroke(); frames.push(c);
  }
  return { frames, R };
}

// Red string from a to b (screen points), sagging a little, drawn from a to b in 8 frames.
function string(a, b) {
  const x0 = Math.min(a.x, b.x) - 30, y0 = Math.min(a.y, b.y) - 30, w = Math.abs(a.x - b.x) + 60, h = Math.abs(a.y - b.y) + 90, frames = [];
  const at = p => ({ x: (1 - p) ** 2 * a.x + 2 * p * (1 - p) * ((a.x + b.x) / 2) + p * p * b.x - x0, y: (1 - p) ** 2 * a.y + 2 * p * (1 - p) * ((a.y + b.y) / 2 + 60) + p * p * b.y - y0 });
  for (let k = 1; k <= 8; k++) {
    const c = createCanvas(Math.ceil(w), Math.ceil(h)), x = c.getContext('2d');
    x.strokeStyle = '#c4161c'; x.lineWidth = 5; x.lineCap = 'round'; x.shadowColor = 'rgba(0,0,0,0.6)'; x.shadowBlur = 5; x.shadowOffsetY = 3;
    x.beginPath(); for (let i = 0; i <= 40 * (k / 8); i++) { const p = at(i / 40); x.lineTo(p.x, p.y); } x.stroke();
    frames.push(c);
  }
  return { frames, x: x0, y: y0 };
}

// A ruled index card, typed, with a red pin: lines of [text, colour].
function indexCard(lines) {
  const ts = lines.map(([s, color]) => mono(s, { size: 46, color, shadow: 0 })), w = Math.max(...ts.map(t => t.width)) + 50, h = ts.reduce((n, t) => n + t.height - 22, 0) + 64;
  const c = createCanvas(w + 50, h + 50), x = c.getContext('2d');
  x.translate(c.width / 2, c.height / 2); x.rotate(0.03);
  x.shadowColor = 'rgba(0,0,0,0.7)'; x.shadowBlur = 20; x.shadowOffsetY = 10; x.fillStyle = PAPER; x.fillRect(-w / 2, -h / 2, w, h); x.shadowColor = 'transparent';
  x.fillStyle = 'rgba(70,120,190,0.3)'; for (let y = -h / 2 + 80; y < h / 2 - 6; y += 34) x.fillRect(-w / 2, y, w, 2);
  x.fillStyle = 'rgba(200,40,40,0.55)'; x.fillRect(-w / 2, -h / 2 + 46, w, 3);
  let y = -h / 2 + 34;
  for (const t of ts) { x.drawImage(t, -t.width / 2, y); y += t.height - 22; }
  x.fillStyle = RED; x.shadowColor = 'rgba(0,0,0,0.7)'; x.shadowBlur = 8; x.shadowOffsetY = 4; x.beginPath(); x.arc(0, -h / 2 + 16, 13, 0, Math.PI * 2); x.fill();
  return c;
}

const block = (w, h) => { const c = createCanvas(Math.ceil(w), Math.ceil(h)), x = c.getContext('2d'); x.fillStyle = '#050505'; x.fillRect(0, 0, c.width, c.height); return c; };

// The faces seen between a and b seconds into a shot (as render.mjs facesAt), and where a box seen before any zoom is on screen
// tau seconds into the shot, after its punches (render.mjs finish(): every punch of a shot zooms toward one face).
const facesAt = (s, a, b) => s.faces.filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - 0.3 && f.t <= s.start + b + 0.3));
function onScreen(s, box, tau, look) {
  const ps = s.effects.filter(e => e.kind === 'punch');
  if (!ps.length) return box;
  const ease = e => (e.hard ? Number(tau >= e.at) : 1 - (1 - clamp((tau - e.at) / 0.16, 0, 1)) ** 3);
  const z = 1 + ps.reduce((a, e) => a + (e.zoom ?? (e.hard ? 0.12 : look.punch?.zoom ?? 0.25)) * ease(e), 0), pull = Math.min(1, ps.reduce((a, e) => a + ease(e), 0));
  const p0 = ps.find(e => !e.hard) ?? ps[0], seen = facesAt(s, p0.at, p0.at + 0.3), f = [...(seen.length ? seen : s.faces)].sort(biggest)[0];
  const px = f ? (f.x + f.w / 2) / W : 0.5, py = f ? (f.y + f.h / 2) / H : 0.5;
  const x0 = clamp((0.5 + (px - 0.5) * pull) * W - W / z / 2, 0, W - W / z), y0 = clamp((0.5 + (py - 0.5) * pull) * H - H / z / 2, 0, H - H / z);
  return { x: (box.x - x0) * z, y: (box.y - y0) * z, w: box.w * z, h: box.h * z };
}
// When a clip's face is the evidence: where the writer put a punch or freeze, else its first funny face in the seconds that play.
function faceMoment(s) {
  const e = s.effects.find(x => !x.hard && /punch|freeze/.test(x.kind));
  if (e) return e.at;
  const f = (s.item.desc?.faces ?? []).find(x => x.funny >= 3 && x.t1 > s.start + 0.4 && x.t0 <= s.start + s.dur - 0.8); // also one already under way at the cut
  return f ? Math.max(0.3, f.t0 - s.start + 0.15) : null;
}

// The board's words on one line (shrunk to fit the safe width), so the prints under them can be big.
const boardTitle = (str, size = 84) => {
  const t = text(str.toUpperCase(), { font: 'League Gothic', weight: '400', size, spacing: 3, color: PAPER, shadow: 10, maxWidth: 4000, maxLines: 1 });
  return t.width <= 770 || size < 40 ? t : boardTitle(str, Math.floor((size * 760) / t.width));
};
// The case file card (a manila folder on the desk with the case name on it) and the evidence board (dark cork, its words at the top).
// The stamp, the pinned items and the string are dress layers, so they can move.
function drawCard(card, { owner } = {}) {
  const c = createCanvas(W, H), x = c.getContext('2d');
  if (card.kind === 'board') {
    x.drawImage(surface('cork'), 0, 0);
    const t = boardTitle(card.text); // the pins start under it (dress)
    x.drawImage(t, Math.round((W - t.width) / 2), 296);
    return c;
  }
  x.drawImage(surface('desk'), 0, 0);
  x.translate(W / 2, 800); x.rotate(-0.035);
  x.shadowColor = 'rgba(0,0,0,0.75)'; x.shadowBlur = 40; x.shadowOffsetY = 20; x.fillStyle = MANILA;
  x.beginPath(); x.roundRect(-380, -330, 330, 100, 14); x.fill();
  x.beginPath(); x.roundRect(-390, -270, 780, 620, 16); x.fill();
  x.shadowColor = 'transparent';
  x.drawImage(mono('CASE FILE', { size: 46, color: INK, shadow: 0 }), -366, -330);
  // With an owner the file is always theirs (writers like to name it after the payoff instead).
  const name = (owner ? `${owner}'s week` : card.text.replace(/^\s*case\s*file\s*[:\-–—.]?\s*/i, '') || 'the week').toUpperCase();
  const t = text(name, { font: 'League Gothic', weight: '400', size: 150, spacing: 2, color: INK, maxWidth: 680, maxLines: 2 });
  x.drawImage(t, -t.width / 2, -210 + (t.height < 250 ? 90 : 0));
  x.fillStyle = INK; x.fillRect(-340, 180, 680, 4);
  x.drawImage(mono('STATUS:', { size: 40, color: INK, shadow: 0 }), -352, 214); // the stamp lands beside it (dress)
  return c;
}

// Layers for the finished timeline (README, "Genre files").
async function dress({ total, plan, shots, lines, look }) {
  const pics = [], marks = [], subs = [];
  const payT = shots.find(s => s.payoff)?.t0 ?? total;
  const endOf = s => Math.min(payT, s.t0 + s.dur);
  const letters = new Map();
  let clockWas = '';

  // The cold picture and the REC corner run over each stretch of footage before the payoff (cards draw their own look).
  const spans = [];
  for (const s of shots) {
    if (s.t0 >= payT) break;
    if (s.kind === 'card') continue;
    if (spans.at(-1)?.t1 >= s.t0 - 0.01) spans.at(-1).t1 = endOf(s); else spans.push({ t0: s.t0, t1: endOf(s) });
  }
  for (const sp of spans) marks.push({ frames: rec(), loop: true, x: 156, y: 290, ...sp });

  for (const s of shots) {
    if (s.t0 >= payT) break;
    const end = endOf(s), first = shots.find(x => x.b === s.b) === s;
    if (s.kind === 'card') {
      clockWas = '';
      if (s.card.kind === 'casefile') {
        const st = stamp('UNSOLVED', { color: RED, size: 140, angle: -0.15 });
        marks.push({ ...st, x: 410, y: 1048 - st.image.height / 2, t0: s.t0 + 0.45, t1: end, sound: 'hit' });
      } else if (s.card.kind === 'board') await board(s);
      else if (s.card.kind === 'chat') {
        // A chat the renderer draws as a message thread (no pixel of the screenshot): it is the next exhibit, and its sender is redacted.
        const letter = String.fromCharCode(65 + letters.size), t = tag(letter), [who] = chatThread(s.card.lines, { ...look.chat, t0: s.t0, dur: s.dur });
        letters.set(s.item.id, letter);
        marks.push({ image: block(Math.max(280, who.image.width + 60), who.image.height * 0.9), x: who.x - 8, y: who.y + who.image.height * 0.05, t0: who.t0, t1: end });
        marks.push({ image: t, enter: 'pop', x: 920 - t.width + 12, y: SUB_TOP - t.height - 20, t0: s.t0 + 0.3, t1: end, sound: 'hit' });
      }
      continue;
    }
    // The camcorder clock, typed out whenever the time changes.
    const c = clock(s.item.taken);
    if (s.hook || c === clockWas) marks.push({ image: mono(c), x: 160, y: 362, t0: s.t0, t1: end });
    else marks.push({ frames: typed(c), x: 160, y: 362, t0: s.t0, t1: end, sound: 'tick' });
    clockWas = c;
    if (s.hook && first) {
      // The cold open's disclaimer, as true-crime films open: on the first frame, so it is on the thumbnail too.
      const a = mono('THE FOLLOWING IS', { size: 50 }), b = mono('BASED ON TRUE EVENTS', { size: 50 }), d = createCanvas(b.width, a.height + b.height - 22);
      d.getContext('2d').drawImage(a, (b.width - a.width) / 2, 0); d.getContext('2d').drawImage(b, 0, a.height - 22);
      let t1 = Math.min(end - 0.2, 2.6), y = 560;
      const seen = s.faces.filter(f => f.t == null || f.t <= s.start + t1);
      y = clearOf(y, d.height, seen, { ...SAFE, y0: 440, y1: SUB_TOP - 20 });
      if (seen.some(f => f.x < SAFE.x1 && f.x + f.w > SAFE.x0 && y < f.y + f.h && y + d.height > f.y)) {
        // A close-up leaves no room off the face: the disclaimer comes first on black, the clip fades up under it.
        const black = createCanvas(W, H), g = black.getContext('2d');
        g.fillStyle = '#000'; g.fillRect(0, 0, W, H);
        t1 = Math.min(t1, 1.2); y = Math.round(760 - d.height / 2);
        pics.push({ image: black, x: 0, y: 0, t0: 0, t1, exit: 'fade' });
      }
      marks.push({ image: d, x: Math.round((W - d.width) / 2), y, t0: 0, t1, exit: 'fade' });
    }
    if (s.hook || !first) continue;

    // Evidence: every beat after the hook is the next exhibit.
    const letter = String.fromCharCode(65 + letters.size);
    letters.set(s.item.id, letter);
    // Every exhibit's tag pops in the top right corner.
    const t = tag(letter);
    marks.push({ image: t, enter: 'pop', x: 920 - t.width + 12, y: 292, t0: s.t0 + 0.15, t1: end, sound: 'hit' });
    // A print dropped on the desk from t0 with a red ring round its biggest face. A tall picture is cut to a 4:5 print round
    // that face, so it is big between the clock and the subtitles.
    const onDesk = (img, t0, f) => {
      const ch = Math.min(img.height, img.width * 1.25), y0 = clamp((f ? (f.y + f.h / 2) * img.height : img.height / 2) - ch / 2, 0, img.height - ch);
      const cut = createCanvas(img.width, Math.round(ch));
      cut.getContext('2d').drawImage(img, 0, -y0);
      if (f) f = { ...f, y: (f.y * img.height - y0) / ch, h: (f.h * img.height) / ch };
      const p = print(cut, { maxW: 680, maxH: 560, angle: s.b % 2 ? 0.035 : -0.04 }), d = drop(p.image);
      const px = Math.round(W / 2 - p.image.width / 2), py = Math.round(764 - p.image.height / 2); // under the clock, over the subtitles
      pics.push({ image: surface('desk'), x: 0, y: 0, t0, t1: end }, { frames: d.frames, x: px - d.m, y: py - d.m, t0, t1: end, sound: t0 > s.t0 ? 'hit' : '' }); // a photo's hit is its tag's
      const { o, r } = ringOn(p, f), rg = ring(r);
      if (end - t0 > 1.2) marks.push({ frames: rg.frames, x: px + o.x - rg.R, y: py + o.y - rg.R, t0: t0 + 0.6, t1: end });
    };
    const img = s.kind === 'photo' ? await picture(s.item) : null;
    if (img) { onDesk(img, s.t0, faceIn(s.item)); continue; }
    // A clip (or a photo with names in it): bars over any names, the source's lower third, and a ring round a face that does something.
    const names = s.kind === 'photo' ? blurRects(s.item) ?? [] : [];
    // the still slowly zooms about the middle (and punches in when held long), so each bar covers where its name starts and ends up
    const zMax = 1.16 + 0.12 * s.effects.filter(e => e.hard).length;
    for (const r of screenBoxes(names, (s.item.aspect ?? 1) * 1000, 1000)) {
      const xs = [r.x, r.x + r.w].flatMap(v => [v, W / 2 + (v - W / 2) * zMax]), ys = [r.y, r.y + r.h].flatMap(v => [v, H / 2 + (v - H / 2) * zMax]);
      const x0 = Math.min(...xs) - 6, y0 = Math.min(...ys) - 4;
      marks.push({ image: block(Math.max(...xs) + 6 - x0, Math.max(...ys) + 4 - y0), x: x0, y: y0, t0: s.t0, t1: end });
    }
    const tau = s.kind === 'video' ? faceMoment(s) : null;
    const box = tau == null || tau > s.dur - 0.5 ? null : s.faces.filter(f => f.t == null || Math.abs(f.t - (s.start + tau)) <= 0.35).sort(biggest)[0];
    // A face that fills the frame gets its middle circled, always under the clock and over the subtitles (too little room: no ring).
    const b = box && onScreen(s, box, tau + 0.2, look), cy = b && b.y + b.h / 2, r = b ? Math.min(320, Math.max(b.w, b.h) * 0.62, (cy - 420) / 1.22, (SUB_TOP - 10 - cy) / 1.22) : 0; // the drawn ring reaches 1.19 r up and down
    if (r >= 120) {
      const rg = ring(r), hold = s.effects.some(e => e.kind === 'freeze' && Math.abs(e.at - tau) < 0.3) ? (look.freeze?.hold ?? 0.8) + 0.4 : 1.3;
      marks.push({ frames: rg.frames, x: b.x + b.w / 2 - rg.R, y: cy - rg.R, t0: s.t0 + tau, t1: Math.min(end, s.t0 + tau + hold) });
    }
    const fz = s.kind === 'video' && r < 120 && s.effects.find(e => e.kind === 'freeze' && !e.hard);
    let printAt = Infinity;
    if (fz) {
      // The face is lost before the freeze (the camera swung into a sleeve, a wall): from there the shot is a blur, so the tape's
      // funniest face is printed and dropped on the desk instead. "Lost": the last face seen before a gap of 0.4 s.
      const ts = [...new Set(s.faces.map(f => f.t).filter(t => t != null && t >= s.start))].sort((a, b) => a - b);
      let lost = ts[0] ?? s.start;
      for (const t of ts) { if (t - lost > 0.4) break; lost = t; }
      const at = Math.max(s.t0 + 1.2, Math.min(s.t0 + fz.at, s.t0 + lost - s.start + 0.2));
      const m = (s.item.desc?.faces ?? []).filter(f => f.funny >= 3).sort((a, b) => b.funny - a.funny)[0];
      const frame = ts.length && lost < s.start + fz.at - 0.3 && end - at > 0.9 && m && await picture(s.item, (m.t0 + m.t1) / 2);
      if (frame) { printAt = at; onDesk(frame, at, faceIn(s.item, frame.t)); }
    }
    if (s.beat.label) { // the witness is named first; it leaves as the ring (or the print) comes
      const lt = lowerThird({ title: 'A WITNESS', sub: s.beat.label.toUpperCase(), color: RED, w: 560 }), t1 = Math.min(end - 0.1, s.t0 + 3, r >= 120 ? s.t0 + tau : Infinity, printAt);
      const y = clearOf(SUB_TOP - 24 - lt.image.height, lt.image.height, s.faces, { ...SAFE, y0: 440, y1: SUB_TOP - 10 });
      if (t1 - s.t0 > 1.3) marks.push({ ...lt, x: 160, y, t0: s.t0 + 0.4, t1, exit: 'fade' });
    }
  }

  // The evidence board: the items of the two footage beats right before it, pinned big and side by side, joined by red string,
  // then a ring round the first face on them (three things land in the first second, so the board never sits still).
  async function board(s) {
    const seen = [];
    for (const x of shots) if (x.t0 < s.t0 && x.item && !x.hook && (x.kind !== 'card' || x.card.kind === 'chat') && !seen.some(y => y.item.id === x.item.id)) seen.push(x);
    // The prints fill the board from under its title to just over the subtitles (y 1040), the right one a little lower.
    const top = 296 + boardTitle(s.card.text).height + 12, mid = (top + 1040) / 2, maxH = 1040 - top - 90;
    const two = seen.slice(-2), spots = two.length === 2 ? [{ x: 348, y: mid - 12, angle: -0.06 }, { x: 732, y: mid + 12, angle: 0.05 }] : [{ x: 540, y: mid, angle: -0.03 }];
    const pins = [], end = s.t0 + s.dur;
    let ringed = false;
    for (const [k, x] of two.entries()) {
      const img = await picture(x.item, x.start + x.dur / 2);
      if (!img) continue;
      const p = print(img, { maxW: two.length === 2 ? 340 : 640, maxH, angle: spots[k].angle, letter: letters.get(x.item.id) ?? '', pin: true, filter: 'saturate(0.45) brightness(0.85) contrast(1.1)' });
      const px = Math.round(spots[k].x - p.image.width / 2), py = Math.round(spots[k].y - p.image.height / 2), d = drop(p.image);
      marks.push({ frames: d.frames, x: px - d.m, y: py - d.m, t0: s.t0 + 0.25 * k, t1: end, sound: 'hit' });
      pins.push({ x: px + p.pin.x, y: py + p.pin.y });
      const f = !ringed && x.kind !== 'card' && faceIn(x.item, x.kind === 'video' ? img.t : null);
      const { o, r } = ringOn(p, f); // never round a face under the pin and the string
      if (f && end - s.t0 > 1.8 && Math.hypot(o.x - p.pin.x, o.y - p.pin.y) > r * 1.3 + 20) { const rg = ring(r); ringed = true; marks.push({ frames: rg.frames, x: px + o.x - rg.R, y: py + o.y - rg.R, t0: s.t0 + 1.0, t1: end }); }
    }
    if (pins.length === 2) { const st = string(pins[0], pins[1]); marks.push({ ...st, t0: s.t0 + 0.6, t1: end }); }
    // Last, an index card slams on with the time of the tape that comes next (the payoff's clock, the hour the cold open said).
    const pay = shots.find(x => x.payoff)?.item;
    if (pay?.taken && end - s.t0 > 2.6) { const c = indexCard([[clock(pay.taken), INK], ['???', RED]]); marks.push({ image: c, enter: 'slam', x: Math.round(W / 2 - c.width / 2), y: 1072 - c.height, t0: s.t0 + 1.8, t1: end, sound: 'hit' }); }
  }

  // Documentary subtitles: whole sentences, one or two lines, each up for its share of the spoken line.
  for (const l of lines) {
    const parts = l.text.match(/[^.!?]+[.!?]*["”]?/g)?.map(p => p.trim()).filter(Boolean) ?? [];
    for (const p of shareTime(parts, l.t0, l.t1 - l.t0, 0.8)) {
      const image = text(p.text, { size: 54, maxWidth: 820, maxLines: 2, plate: 'rgba(0,0,0,0.6)', pad: 12 });
      subs.push({ image, x: Math.round((W - image.width) / 2), y: SUB_BOTTOM - image.height, t0: p.t0, t1: p.t1, over: true });
    }
  }

  // The payoff snaps to colour with a camera flash and a shutter; the drone under the case ends there.
  const flash = createCanvas(W, H), fx = flash.getContext('2d');
  fx.fillStyle = 'rgba(255,255,255,0.85)'; fx.fillRect(0, 0, W, H);
  const cue = (sound, t) => ({ image: createCanvas(2, 2), x: 0, y: 0, t0: t, t1: t + 0.05, sound });
  return [
    ...pics,
    ...spans.map(sp => ({ image: tint(), x: 0, y: 0, ...sp })),
    ...marks,
    ...(payT < total ? [{ image: flash, x: 0, y: 0, t0: payT, t1: payT + 0.2, exit: 'fade', sound: 'shutter' }] : []),
    cue('drone', Math.max(0, payT - 12)),
    ...subs,
  ];
}

export default {
  name: 'True crime',
  outline: `STYLE: TRUE CRIME

A true-crime documentary about something completely harmless. The narrator is a cold-case narrator: grave, slow and low, short sentences, total restraint, never a joke word. He lays this camera roll out as a case file and treats every trivial thing in it as evidence. The seriousness is the joke, so the thing itself stays tiny and true: a keyboard, a cat, a Tuesday. who is "". text is "" on every beat. end_card is "".

NEVER: a crime, a victim, police, an arrest, a weapon, blood, an injury, a death, anything missing or stolen, drugs, or anything a viewer could believe about a real person. What happened is never named: "what happened" is enough. A person is only "a witness", "someone" or "the one filming". An animal or an object may be "the suspect". Never a word about what anyone wears or how big it is, even when a clip is all about a hoodie or socks: say what they do.

THE SHAPE, in this order
1. The hook, the first beat: the wind-up to the payoff. This line takes five seconds, so the hook shows the payoff clip from at least six seconds before the payoff beat's start (the payoff must not replay it), or, when the clip is too short for that, another clip from the same hour. Its line is this shape with the payoff item's real day and hour: "Tuesday. 7 pm. Nobody in this room knew what was about to happen." Say "in this room" only when the notes say it is a room; otherwise "Nobody here knew what was about to happen."
2. The case file card, the second beat: card {kind: "casefile", text: "Case file: Sam's week"} with the owner's name when the brief gives one, otherwise "Case file: the <thing> case" after the payoff's main object. say "", hold 2.
3. The investigation: two other items in time order (three only when the word budget allows), one beat each, each line one piece of evidence. Its real time from "when", then the one trivial detail a detective would write down, said with ominous restraint, as if it matters (like "At 4 pm, the kettle was still warm." or "Noon. A kitchen. The spoon had been moved."). Never describe what the picture plainly shows; say the detail that makes it evidence. Four to eight words.
   - Pick the items that make the funniest evidence, not the most: an animal (the best witness there is, and the only possible suspect), a face caught in the act, words someone said, a chat that doubts the payoff. Skip plain ones.
   - Words someone said: only from heard, exactly, in quotation marks: A voice on the recording: "get down here". Words in a chat (said_in_chat): A message recovered from the phone: "that is never going to work". Never quote a name, a swear, an insult or a threat: then write a different line. A chat that doubts what the payoff shows is the best evidence in the roll: put it on the last evidence beat.
   - Every reel has exactly one line of fake-serious expertise, on an evidence beat, after its time: Experts call this: <word>. The word is the plainest true name for what is going on in that clip (what someone is doing there, or the thing itself), said as if it were a diagnosis, so the anticlimax lands; the day of the week only when nothing else fits. It names an activity or an object, never a person or how anyone looks. ("Experts call this: practice.") ("Experts call this: a Tuesday.")
   - A face moment scored 3 or more in a middle clip is caught on film: put a punch and a freeze at -1 on that beat (they land on its last word) and point the shot's start so the moment arrives as the line ends: the moment's t0 minus about half a second a word of the line, not below 0. The film draws a red circle round the face. Words say what the face does, never how it looks.
4. The evidence board card, right before the payoff, when at least two evidence beats come before it: card {kind: "board", text: at most six words that link the two items of the two beats right before it with a fact from their notes (the hours between them, a place or a thing in both) ("Two days. One kettle."), never "same week"}. Its say is exactly "What happened next was caught on camera." With no board, that sentence is the whole say of the last beat before the payoff.
5. The payoff, the last beat: the clip that answers the case, in full colour with its own sound. When a message or a voice doubts that someone can or will do something, that doubt is the case: it goes on the last evidence beat, and the payoff is the clip of someone doing exactly that thing (playing it, finishing it, landing it). That beats any other payoff, an animal or a funny face included. Its say is exactly "The case remains open." Point its start about two seconds before the thing happens, so the line is said first and the thing happens right after it.

- Every hour and day is the real one from that item's "when", said like "7 pm".
- The word budget in the brief is a hard limit. The fixed lines take most of it, so evidence lines are short: a time alone can be a sentence ("10 pm.").`,
  label: `The lower third that names a source, printed under "A WITNESS": who or what saw it, one to three plain words, like "the cat", "the one filming", "a keyboard". On at most two evidence beats, the first time that source appears; "" on every other beat. Never a name, never a word about how anyone looks or what they wear.`,
  subs: one('case', 'The real day and hour and "nobody knew" on the wind-up, the case file card, the evidence in time order, the board and "caught on camera", and "the case remains open" on the payoff.'),
  target: { thin: 14, short: 19, full: 21 }, beats: { thin: [3, 5], short: [4, 7], full: [5, 7] },
  // Fish reads this at about 2.2 words a second but pauses between the short sentences: about 0.47 s a word in the reel. With the
  // silent case file card and the 2.4 s outro on top, 36 words make a 23 s reel (43 made 26.7 s).
  wordsPerSecond: 1.7, secondsPerShot: 3, lineMax: 15,
  // Fish Audio: a recognisable cold-case narrator, and a plain low-risk one for --safe-voices. The local voice stands in without a key.
  voice: { voice: 'am_onyx', speed: 0.9, age: 0.9, fish: { id: 'd8f13232599c4f60b5df3232ddededca', speed: 0.88 }, safeFish: { id: 'bf4a01bacf1b43b188c2c13ebdc77166', speed: 0.92 } },
  bed: 'truecrime', captions: 'none', owner: true,
  effects: ['punch', 'freeze'], effectsMax: 4,
  cards: {
    casefile: 'the case file title, always the second beat: "Case file: Sam\'s week" with the owner\'s name, otherwise "Case file: the <thing> case". say "", hold 2.',
    board: 'the evidence board, at most once, right before the payoff: the two items of the two beats before it are pinned on it and joined by red string; its text (at most six words) says what connects them. Its say is "What happened next was caught on camera."',
  },
  cardMax: 2,
  sounds: {
    drone: { synth: "aevalsrc='0.5*sin(2*PI*55*t)*(0.75+0.25*sin(2*PI*0.2*t))+0.3*sin(2*PI*82.5*t)+0.18*sin(2*PI*110.4*t)+0.06*sin(2*PI*165*t)':s=48000,lowpass=f=500,afade=t=in:d=2,afade=t=out:st=10.6:d=1.4", secs: 12, vol: 0.2 },
    hit: { synth: "aevalsrc='0.9*sin(2*PI*(42*t+60*(1-exp(-9*t))/9))*exp(-3.2*t)+0.5*(random(0)-0.5)*exp(-35*t)':s=48000,lowpass=f=1400", secs: 1.6, vol: 0.85 },
    tick: { synth: "aevalsrc='lt(mod(t,0.05),0.004)*(random(0)-0.5)*1.6*lt(t,0.6)':s=48000,highpass=f=1800,lowpass=f=7000", secs: 0.65, vol: 0.3 },
    shutter: { synth: "aevalsrc='(lt(t,0.012)*(1-t/0.012)+between(t,0.065,0.08)*0.8)*(random(0)-0.5)*2':s=48000,highpass=f=900,lowpass=f=7000", secs: 0.3, vol: 0.8 },
  },
  drawCard,
  dress,
  look: {
    ...VOICED, subtitles: null, gap: 0.3, voVol: 2.4, bedVol: 0.32, clipVol: 0.22, outro: 2.4, zoom: 0.1,
    punch: { zoom: 0.12 }, freeze: { hold: 0.9, grey: true },
    chat: { caption: 'MESSAGE RECOVERED', captionStyle: { font: 'League Gothic', weight: '400', size: 76, spacing: 6, color: PAPER }, bg: ['#1a2027', '#07090c'], bubble: '#323840' }, // the renderer's message thread, in the case's colours
    // the payoff's colour: punchy, with fine grain on everything (the cold look before it is the tint layer in dress)
    grade: { saturation: 1.06, contrast: 1.1, filter: 'noise=alls=7:allf=t' },
  },
};
