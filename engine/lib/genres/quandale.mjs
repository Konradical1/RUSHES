// E. Quandale Dingle: a deep announcer reads out his own criminal record, buried in sound effects, dressed as a police booking gone wrong:
// his booking photo on the greeting (height chart behind, placard under it), a red rubber stamp slammed over each charge with a flash,
// a CHARGES counter that ticks up, police lights on the frame edges that speed up as the charges pile on, and the payoff under a
// WANTED poster with the escape time. Everything is drawn here; the character picture is a local file that is never committed.
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { VOICED, one } from '../looks.mjs';
import { text, panel, createCanvas, loadImage, W, H, FPS, SAFE } from '../dress.mjs';
import { shareTime, groupWords, fitter } from '../text.mjs';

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

// A rubber stamp in red ink on a pale label (red alone is lost on dark footage): poster type in a double box, turned, with specks
// and scratches where the ink did not take.
function rubber(str, { size = 130, angle = -0.1, width = 560 } = {}) {
  const t = text(str, { font: 'League Gothic', weight: '400', size, upper: true, color: RED, spacing: 4, maxWidth: width, maxLines: 2, lineHeight: 0.92 });
  const bw = t.width + 56, bh = t.height + 28, box = createCanvas(bw, bh), b = box.getContext('2d'), r = rnd(seedOf(str));
  b.fillStyle = 'rgba(255,246,236,0.78)'; b.fillRect(5, 5, bw - 10, bh - 10);
  b.strokeStyle = RED; b.lineWidth = 10; b.strokeRect(5, 5, bw - 10, bh - 10); b.lineWidth = 4; b.strokeRect(18, 18, bw - 36, bh - 36);
  b.drawImage(t, 28, 14);
  b.globalCompositeOperation = 'destination-out';
  for (let k = 0; k < (bw * bh) / 240; k++) { b.globalAlpha = 0.25 + r() * 0.75; b.beginPath(); b.arc(r() * bw, r() * bh, 0.7 + r() * 2.8, 0, 7); b.fill(); }
  b.globalAlpha = 0.7; b.lineWidth = 2;
  for (let k = 0; k < 5; k++) { const y = r() * bh; b.beginPath(); b.moveTo(0, y); b.lineTo(bw, y + (r() - 0.5) * 50); b.stroke(); }
  const a = Math.abs(angle), cw = Math.ceil(bw * Math.cos(a) + bh * Math.sin(a)), ch = Math.ceil(bw * Math.sin(a) + bh * Math.cos(a));
  const c = createCanvas(cw + (cw % 2), ch + (ch % 2)), x = c.getContext('2d');
  x.globalAlpha = 0.94; x.translate(c.width / 2, c.height / 2); x.rotate(angle); x.drawImage(box, -bw / 2, -bh / 2);
  return c;
}

// The booking photo: a height chart on the wall, the character in front of it, the placard under the chin.
async function mugshot(owner, taken, n) {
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
  const name = text('QUANDALE DINGLE', { font: 'League Gothic', weight: '400', size: 104, spacing: 5, color: '#f4f4f4', maxWidth: 600 });
  const sub = text(owner ? `${owner}'s week` : 'booking', { size: 40, upper: true, spacing: 4, color: '#f4f4f4', maxWidth: 600 });
  const no = text([date, `No. ${taken ? taken.slice(5, 7) + taken.slice(8, 10) : '0000'}-${String(n).padStart(2, '0')}`].filter(Boolean).join('   '), { size: 32, upper: true, spacing: 3, color: '#c8c8c8', maxWidth: 600 });
  const top = 868;
  x.drawImage(panel({ w: 660, h: 214, color: '#151515', radius: 6, border: 4, borderColor: '#e6e6e6' }), 210, top);
  x.drawImage(name, Math.round((W - name.width) / 2), top - 8);
  x.drawImage(sub, Math.round((W - sub.width) / 2), top + 104);
  x.drawImage(no, Math.round((W - no.width) / 2), top + 150);
  return c;
}

// The WANTED poster over the escape line: old paper round the edges and a banner (WANTED, what he escapes), the clip playing through
// the rest. The banner sits at the top of the clear area, or at its foot when the faces are up there: the payoff is never hidden.
function poster(label, top) {
  const c = createCanvas(W, H), x = c.getContext('2d'), r = rnd(seedOf(label || 'wanted'));
  x.fillStyle = '#e9d4a1'; x.fillRect(0, 0, W, H);
  for (let k = 0; k < 40; k++) { x.fillStyle = `rgba(120,80,30,${0.03 + r() * 0.05})`; x.beginPath(); x.arc(r() * W, r() * H, 20 + r() * 120, 0, 7); x.fill(); }
  const burn = x.createRadialGradient(W / 2, H / 2, 420, W / 2, H / 2, 1150);
  burn.addColorStop(0, 'rgba(80,40,10,0)'); burn.addColorStop(1, 'rgba(80,40,10,0.6)');
  x.fillStyle = burn; x.fillRect(0, 0, W, H);
  x.strokeStyle = INK; x.lineWidth = 5; x.strokeRect(24, 24, W - 48, H - 48);
  // by: where the banner's ink starts. WANTED's ink is 140/190 of its size tall, starting 24/190 down its canvas; the line under it the same.
  const win = top ? { x: 64, y: 540, w: W - 128, h: 1170 } : { x: 64, y: 64, w: W - 128, h: 936 }, by = top ? 292 : 1018;
  x.clearRect(win.x, win.y, win.w, win.h);
  const t = text('WANTED', { font: 'League Gothic', weight: '400', size: 220, color: INK, spacing: 18 });
  x.drawImage(t, Math.round((W - t.width) / 2), by - 28);
  const s = text(label ? `for escaping ${label}` : 'on the run', { font: 'League Gothic', weight: '400', size: 60, upper: true, color: INK, spacing: 5, maxWidth: 760, maxLines: 1 });
  x.drawImage(s, Math.round((W - s.width) / 2), by + 172);
  const d = text('do not approach', { font: 'League Gothic', weight: '400', size: 64, upper: true, color: INK, spacing: 10 });
  x.drawImage(d, Math.round((W - d.width) / 2), top ? win.y + win.h + 30 : by + 300);
  x.lineWidth = 10; x.strokeRect(win.x - 5, win.y - 5, win.w + 10, win.h + 10);
  return { image: c, win };
}

// The counter in the corner: CHARGES and the number in a red box.
function tally(n) {
  const a = text('CHARGES', { font: 'League Gothic', weight: '400', size: 92, spacing: 4 }), b = text(String(n), { font: 'League Gothic', weight: '400', size: 92 });
  const bx = a.width + 4, c = panel({ w: bx + b.width + 34, h: a.height - 12, color: 'rgba(0,0,0,0.8)', radius: 12 }), x = c.getContext('2d');
  x.drawImage(a, 10, -6);
  x.fillStyle = RED; x.beginPath(); x.roundRect(bx, 10, b.width + 24, c.height - 20, 8); x.fill();
  x.drawImage(b, bx + 12, -6);
  return c;
}

// A yellow evidence marker standing on the ground, lettered like the exhibits in court.
function marker(letter) {
  const c = createCanvas(176, 184), x = c.getContext('2d');
  x.scale(0.8, 0.8);
  x.fillStyle = 'rgba(0,0,0,0.45)'; x.beginPath(); x.ellipse(112, 214, 104, 14, 0, 0, 7); x.fill();
  x.beginPath(); x.moveTo(44, 12); x.lineTo(176, 12); x.lineTo(206, 208); x.lineTo(14, 208); x.closePath();
  x.fillStyle = '#f7cb16'; x.fill(); x.lineWidth = 6; x.strokeStyle = '#111111'; x.stroke();
  x.fillStyle = '#111111'; x.fillRect(42, 14, 136, 42);
  const e = text('EXHIBIT', { font: 'League Gothic', weight: '400', size: 40, color: '#f7cb16', spacing: 4 }), l = text(letter, { font: 'League Gothic', weight: '400', size: 160, color: '#111111' });
  x.drawImage(e, Math.round((220 - e.width) / 2), 5); x.drawImage(l, Math.round((220 - l.width) / 2), 28);
  return c;
}

// A white flash that dies in five frames.
let FLASH;
const flash = t0 => ({ frames: (FLASH ??= [0.85, 0.5, 0.25, 0.1, 0].map(a => panel({ w: W, h: H, color: `rgba(255,255,255,${a})` }))), x: 0, y: 0, t0, t1: t0 + 5 / FPS + 0.02, over: true });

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
function slam(str, boxes, band, { sizes = [180, 150, 120, 96], angle = -0.1, width = 660, prefY = 470 } = {}) {
  let s;
  for (const size of sizes) {
    const image = rubber(str, { size, angle, width });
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

  // The booking photo covers the greeting, and the camera goes off.
  if (hookEnd) {
    under.push({ image: await mugshot(owner, shots[0].item?.taken, facts.items), x: 0, y: 0, t0: 0, t1: hookEnd });
    over.push({ ...flash(0.3), sound: 'shutter' });
  }

  const shotAt = t => shots.find(s => t < s.t0 + s.dur - 1e-6) ?? shots.at(-1);
  // A face box is grown upward over the hair (22% of it): stamps and the poster's banner may cover that part, never the face itself.
  const core = (a, b) => faces(a, b).map(f => ({ ...f, y: f.y + f.h * 0.22, h: f.h * 0.78 }));
  const BAND = { ...SAFE, y0: 420 }; // the clear area under the counter
  // A stamp slams in with a thud and a flash; captions keep off it.
  const hit = l => { under.push({ ...l, enter: 'slam', sound: 'stamp' }); busy.push({ x: l.x, y: l.y, w: l.image.width, h: l.image.height, t0: l.t0, t1: l.t1 }); over.push(flash(l.t0)); };

  // Each charge is stamped big over its shot as the voice says it, off the faces. One said just after a cut lands on the cut (and the writer's shake).
  const charged = [...new Set(shots.filter(s => s.beat?.label && !s.payoff && !s.hook && s.kind !== 'card').map(s => s.b))];
  const marks = charged.map((b, k) => {
    const label = plan.beats[b].label, l = lines.find(x => x.b === b), t1 = end(b);
    let T = Math.max(of(b)[0].t0, Math.min(t1 - 0.4, l ? said(l, label) - 0.05 : of(b)[0].t0));
    if (T - shotAt(T).t0 < 0.3) T = shotAt(T).t0;
    hit({ ...slam(label, core(T, t1), BAND, { angle: [-0.13, 0.09, -0.06, 0.14, -0.1][k % 5] }), t0: T, t1 });
    return T;
  });
  // "Arrested" gets its own stamp, so the list opens with a hit; only a big one, with room left for the captions under it.
  const la = lines.find(x => x.b === charged[0] && /\barrested\b/i.test(x.text));
  if (la) {
    const T = said(la, 'arrested'), t1 = Math.min(marks[0], shotAt(T).t0 + shotAt(T).dur), s = slam('arrested', faces(T, t1), { ...BAND, y1: 1080 }, { sizes: [210, 170], angle: -0.07 });
    if (t1 - T > 0.4 && !s.cost) hit({ ...s, t0: T, t1 });
  }
  // ponytail: the renderer shows a layer's first frame one frame late, so what runs on across a change (counter, lights) overlaps the next by a frame instead of blinking out
  const ONE = 1 / FPS;
  marks.forEach((T, k) => over.push({ image: tally(k + 1), x: 170, y: 300, t0: T, t1: (marks[k + 1] ?? payoff?.t0 ?? total) + ONE, enter: 'pop' }));

  // The statements are evidence: a lettered marker stands on the floor of each shot (low, under the captions), and the camera clicks.
  shots.filter(s => !s.hook && !s.payoff && !s.beat?.label && s.kind !== 'card').forEach((s, k) => {
    const image = marker('ABCDEFGH'[k] ?? 'X'), t0 = s.t0 + 0.1, t1 = s.t0 + s.dur;
    const { x, y } = spot(image.width, image.height, faces(t0, t1), { ...BAND, y1: 1440 }, 1440 - image.height, [SAFE.x1 - image.width, SAFE.x0, Math.round((W - image.width) / 2)]);
    under.push({ image, x, y, t0, t1, enter: 'pop', sound: 'shutter' });
    busy.push({ x, y, w: image.width, h: image.height, t0, t1 });
  });

  // The escape line under a WANTED poster with a siren, the escape time stamped in its window as the voice says it. On the plan after
  // it the poster comes down, so the payoff ends full screen, and AT LARGE lands on the last words.
  let up = null; // the poster's time and the clear part of its window
  if (payoff) {
    const l = lines.find(x => x.b === payoff.b), cut = l ? l.text.search(/[.!?]\s+\S/) : -1;
    const down = cut > 0 ? Math.min(total - 0.8, said(l, l.text.slice(cut + 1))) : total, fs = core(payoff.t0, down);
    const top = overlap(fs, SAFE.x0, 290, SAFE.x1 - SAFE.x0, 250) <= overlap(fs, SAFE.x0, 1010, SAFE.x1 - SAFE.x0, 240);
    const { image, win } = poster(payoff.beat?.label ?? '', top);
    up = { t0: payoff.t0, t1: down, band: { ...SAFE, y0: Math.max(SAFE.y0, win.y) + 16, y1: Math.min(SAFE.y1, win.y + win.h) - 16 } };
    under.push({ image, x: 0, y: 0, t0: payoff.t0, t1: down, sound: 'siren' });
    over.push(flash(payoff.t0));
    const hour = hourOf(payoff.item?.taken), m = l && /\b\d{1,2}\s*[ap]\.?m\b|\bnoon\b|\bmidnight\b/i.exec(l.text);
    if (hour) {
      const T = Math.min(down - 0.5, m ? said(l, m[0]) : payoff.t0 + 1);
      hit({ ...slam(`escape ${hour}`, core(T, down), up.band, { sizes: [130, 110, 90], width: 340, angle: 0.12, prefY: up.band.y0 }), t0: T, t1: down });
    }
    if (down < total) {
      over.push(flash(down));
      const T = Math.max(down + 0.5, Math.min(total - 0.5, l.t1 - 0.3));
      hit({ ...slam(hour ? `at large since ${hour}` : 'at large', core(T, total), BAND, { sizes: [200, 165, 130, 100], angle: -0.12, prefY: 760 }), t0: T, t1: total });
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
    edge.push({ frames: left, loop: true, x: 0, y: 0, t0: turns[i], t1: turns[i + 1] + ONE, over: true }, { frames: right, loop: true, x: W - 150, y: 0, t0: turns[i], t1: turns[i + 1] + ONE, over: true });
  }
  return [...under, ...over.filter(o => o.image), ...caps, ...over.filter(o => o.frames), ...edge];
}

export default {
  name: 'Quandale Dingle',
  // The model lines leave out the fixed frames (the greeting, "I have been arrested...", "I will be escaping"): the rule check sends back
  // any line that repeats seven words of an example, and the frames are meant to repeat.
  outline: `STYLE: QUANDALE DINGLE

The meme: a deep, calm announcer reads out his own criminal record as an official statement, with total confidence and no pauses. He speaks in the first person as a character and is never anyone in the pictures. On screen it is a police booking gone wrong: his own booking photo while he greets, then the roll as the evidence, each charge stamped in red over its shot. He stays flat and formal; the stamps and the sound effects do the reacting. Overload is the joke. who is "".

- Everything is in say. text is "" and end_card is "".

THE SHAPE, beat by beat
1. The hook, exactly: "What's up guys, it's Quandale Dingle here." Its shot is the wind-up to the payoff, as usual (his booking photo covers it).
2. "I have been arrested for multiple crimes, including" and the first charge, ending on a comma. Two shots: a first item while he says the opening, then the item the charge is about.
3 to 5. One charge each, ending on a comma, one shot each, every one from its own item, in time order. The last one starts with "and" and ends on a full stop. A roll of three items or fewer has only one of these.
6. A statement (see THE STATEMENTS) over two shots of two different items. A roll of more than six items gets a second statement.
Last. The payoff: the escape plan (see THE PAYOFF) over the payoff clip, one shot.
When the roll has too few items for every shot, a second shot may be another moment of a clip already shown, never the payoff's moment.

THE CHARGES
- Every charge is new and comes from what its own shot shows: the object in it, what someone does, a sound in its sounds, words in its heard, a face moment, a line of a chat. Two to four words that sound like a real charge read out in court, about the exact object or act in that shot. Never about a person, never how anyone looks, and never what anyone wears or has on (a hoodie, a blanket, a filter are not charges).
- Each charge uses a different crime word, picked for this roll from: theft, possession, fraud, trespassing, loitering, smuggling, forgery, impersonating, conspiracy to, failure to, unlicensed, aggravated, reckless, in the first degree, without a permit. Never a war, a country, the world, or anything a viewer could believe about a real person.
- The funniest face in the roll (the faces moment with the highest funny score, 3 or more) gets a charge built from that moment's what, the act the face does: its clip starts at that moment's t0, and that beat has the punch.
- Words in heard may be a charge or the evidence, quoted exactly, with "someone" as the speaker.

THE STATEMENTS
- Flat facts of seven to nine words (long enough for two shots), every word carrying a fact from the roll: no day names, times or filler added to reach the length, and never a joke on top of a fact. Pick from: what his associates do in the shot (people in a picture are "my associates"), the evidence (an object in the shot, as "Exhibit A is" on the first statement and "Exhibit B is" on the next: the screen letters the statement shots A, B in order), or his lawyer. Never just when or where a picture was taken.
- His lawyer, at most once: "My lawyer is" an old-fashioned first name and a surname joined from two objects in this roll, then one flat fact about the lawyer from another item.
- A chat (said_in_chat) that doubts something is the case against him: "A friend says" and the friend's exact words in quotation marks, and the payoff answers it.

THE PAYOFF
- "I will be escaping" the place or thing in the payoff clip "at" its real time from its when. Then one flat sentence, "After that, I will" and a plan built from a different item of this roll. Never "take over the world".

LABEL AND EFFECTS
- The stamp prints each beat's label, so it is the charge word for word as said.
- effects: {kind: "shake", at: -1} on each one-shot charge beat, so each charge lands with a jolt on its cut. {kind: "punch", at: -1} on the funniest face's beat. Nothing else.

RULES
- The brief's word budget is the limit. Never: contractions after the greeting, "you", questions, reactions, a second list, relatives, names that play on anyone's ethnicity. No weapons, explosions, drugs, tobacco, vapes, alcohol or medicine (not even when an object in a picture looks like one), death, violence or anything sexual.
- sfx: two or three on every beat except the payoff, which gets one.

Model lines from other rolls, about other things. They show the shape only: never reuse their charges, crime words, names, objects or plans.
(a roll with a canoe, soup and a ladder) charges "parallel parking a canoe," / "soup loitering," / "reckless ladder use," / "and impersonating a ladle." / statement "My lawyer is Desmond Canoebucket, who also owns the ladder." / plan "After that, I will finish the soup."
(a roll with a goose, a trampoline and a toaster) charges "unlicensed bouncing," / "goose forgery," / "toast in the first degree," / "and failure to land." / statement "Exhibit A is a toaster that was never plugged in." / plan "After that, I will befriend the goose."`,
  label: `The words the red stamp prints over the shot. On each charge beat: the charge exactly as the line says it, without "and" (two to four words). On the payoff: what he escapes, exactly as the line says it ("the trampoline"). "" on every other beat, the hook included.`,
  subs: one('arrest', 'The greeting over his booking photo, one charge stamped per item, flat statements, the escape plan on the payoff.'),
  target: { thin: 11, short: 17, full: 20 }, beats: { thin: [4, 5], short: [6, 7], full: [7, 8] },
  wordsPerSecond: 3.0, secondsPerShot: 1.8, lineMax: 16,
  voice: { voice: 'am_onyx', speed: 1.25, age: 0.86, fish: { id: '6b5d8dab6de149a88eff4db5cadd3147', speed: 1.15 } },
  bed: 'quandale', captions: 'none', sfx: 'overload', owner: true,
  effects: ['punch', 'shake'], effectsMax: 6,
  sounds: {
    stamp: { synth: "aevalsrc='0.55*sin(2*PI*52*t)*exp(-10*t)+0.3*sin(2*PI*104*t)*exp(-16*t)+0.4*(2*random(0)-1)*exp(-55*t)':s=48000", secs: 0.6, vol: 1, when: 'never list this one: the stamp on screen fires it' },
    shutter: { synth: "aevalsrc='0.8*(2*random(0)-1)*(exp(-140*t)+gte(t,0.09)*exp(-140*(t-0.09)))':s=48000", secs: 0.35, vol: 0.8, when: 'never list this one: the booking photo fires it' },
    siren: { synth: "aevalsrc='0.4*sin(2*PI*760*t+85*sin(2*PI*1.7*t))*min(1,t*12)*min(1,(1.8-t)*5)':s=48000", secs: 1.8, vol: 0.55, when: 'never list this one: the wanted poster fires it' },
  },
  dress,
  look: { ...VOICED, clipVol: 0.25, voVol: 2.8, fxVol: 0.6, bedVol: 0.2, subtitles: false, punch: { zoom: 0.3 } }, // the voice stays on top of the effects; dress draws the captions
};
