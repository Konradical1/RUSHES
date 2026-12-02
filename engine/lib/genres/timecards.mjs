// K. Time cards: an old French cartoon narrator watches one small effort unfold over hours or days, cut into chapters by painted time
// cards he reads aloud, each the real gap (one at most absurd, counted in the effort's own unit). Our own art after the show's cards
// (research: genre-timecards.md): a hand-painted tapa-tile ground in one hue family, flat single-ink capitals (Londrina Solid) that cut
// in on a steel-guitar sting from the reel's own 78s and hold still while the ground pushes in slowly under them; one bubble wipe a reel;
// the narrator's lines as plain cream subtitles; a warm grade.
import { VOICED } from '../looks.mjs';
import { text, plate, createCanvas, seeded, IN, W, H, SAFE, FPS } from '../dress.mjs';
import { clearOf } from '../text.mjs';

const INK = '#24163f', CREAM = '#fff6e2', SEA = '#0d3550';
const SUB_BOTTOM = 1236; // subtitles sit on the bottom of the area the apps leave clear (y 290-1250)
const MID = 770; // the card's words are centred here, in the middle of that area
// Five grounds measured from the real cards (approximate): the gutter and three tile tones, the motif paint, and the one ink, which
// passes 4.5:1 on every tone that can sit behind it. A light ground gets its calm patch from its lightest tone, a dark one from its darkest.
const PAINTS = [
  { tiles: ['#160a3c', '#22104f', '#2b1662', '#36207a'], line: '#4b3f92', ink: '#67e2d2' }, // purple, teal ink
  { tiles: ['#b89f12', '#dcbd22', '#e8cf2e', '#f4e53c'], line: '#9c9a14', ink: '#0c1c3a', light: true }, // yellow, navy ink
  { tiles: ['#4a0a02', '#5a0d03', '#691002', '#7a0d05'], line: '#97222a', ink: '#ef86e0' }, // red, pink ink
  { tiles: ['#5e3601', '#6f4002', '#7d4703', '#8c4e02'], line: '#a27e1d', ink: '#b6ef5c' }, // ochre, lime ink
  { tiles: ['#1f8a6a', '#279974', '#29babc', '#33c6c9'], line: '#1b7d66', ink: '#0c1c1a', light: true }, // teal, near-black ink
];
const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
// Each card in a reel gets the next paint, starting from one the reel's title picks: no two cards in a row look alike.
const paintOf = (plan, b) => PAINTS[(hash(plan?.title) + (plan?.beats ?? []).slice(0, b).filter(x => x.card?.kind).length) % PAINTS.length];

// One motif a tile, painted in a few broad strokes: zigzag rows, an X, nested squares, a star, waves, chevrons, dots, a diamond.
function motif(x, r, cx, cy, w, h) {
  const k = Math.floor(r() * 8), s = Math.min(w, h);
  x.beginPath();
  if (k === 0) for (let j = -2; j <= 2; j++) { x.moveTo(cx - w * 0.38, cy + j * h * 0.15); for (let i = 1; i <= 6; i++) x.lineTo(cx - w * 0.38 + (i * w * 0.76) / 6, cy + j * h * 0.15 + (i % 2 ? -1 : 1) * s * 0.05); }
  if (k === 1) { x.moveTo(cx - s * 0.32, cy - s * 0.32); x.lineTo(cx + s * 0.32, cy + s * 0.32); x.moveTo(cx + s * 0.32, cy - s * 0.32); x.lineTo(cx - s * 0.32, cy + s * 0.32); }
  if (k === 2) for (let j = 1; j <= 3; j++) x.rect(cx - w * 0.13 * j, cy - h * 0.13 * j, w * 0.26 * j, h * 0.26 * j);
  if (k === 3) for (let j = 0; j < 8; j++) { const a = (j * Math.PI) / 4; x.moveTo(cx + Math.cos(a) * s * 0.08, cy + Math.sin(a) * s * 0.08); x.lineTo(cx + Math.cos(a) * s * 0.34, cy + Math.sin(a) * s * 0.34); }
  if (k === 4) for (let j = -1; j <= 1; j++) { const y = cy + j * h * 0.24; x.moveTo(cx - w * 0.4, y); x.bezierCurveTo(cx - w * 0.15, y - s * 0.14, cx + w * 0.15, y + s * 0.14, cx + w * 0.4, y); }
  if (k === 5) for (let j = -1; j <= 1; j++) { const y = cy + j * h * 0.22; x.moveTo(cx - w * 0.36, y - s * 0.1); x.lineTo(cx, y + s * 0.1); x.lineTo(cx + w * 0.36, y - s * 0.1); }
  if (k === 6) for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) { x.moveTo(cx + i * w * 0.27 + s * 0.045, cy + j * h * 0.27); x.arc(cx + i * w * 0.27, cy + j * h * 0.27, s * 0.045, 0, 2 * Math.PI); }
  if (k === 7) { for (const f of [0.36, 0.2]) { x.moveTo(cx, cy - h * f); x.lineTo(cx + w * f, cy); x.lineTo(cx, cy + h * f); x.lineTo(cx - w * f, cy); x.closePath(); } }
  x.stroke();
}

// The card's ground (its words come in as a dress layer, so they hold still while this pushes in): three columns of hand-painted tiles of
// uneven height, a few split in two, each a little crooked with one motif; dry-brush streaks, grain, a dark edge, and a calm patch behind
// the words. Seeded on the card's words, so the same card paints the same every render and two cards never repeat.
function drawCard(card, { b, plan }) {
  const p = paintOf(plan, b), r = seeded(`${card.text}|${b}`), c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = p.tiles[0]; x.fillRect(0, 0, W, H);
  x.lineCap = x.lineJoin = 'round';
  for (let col = 0; col < 3; col++) for (let y = -60 - r() * 160; y < H;) {
    const h = 220 + r() * 240, parts = r() < 0.25 ? 2 : 1, w = (346 - (parts - 1) * 14) / parts;
    for (let k = 0; k < parts; k++) {
      const x0 = col * 360 + 7 + k * (w + 14);
      x.save(); x.translate(x0 + w / 2, y + h / 2); x.rotate((r() - 0.5) * 0.03);
      x.fillStyle = p.tiles[1 + Math.floor(r() * 3)];
      x.beginPath(); x.moveTo(-w / 2 + r() * 8, -h / 2 + r() * 8); x.lineTo(w / 2 - r() * 8, -h / 2 + r() * 8); x.lineTo(w / 2 - r() * 8, h / 2 - r() * 8); x.lineTo(-w / 2 + r() * 8, h / 2 - r() * 8); x.closePath(); x.fill();
      x.strokeStyle = p.line; x.lineWidth = 10 + r() * 7; x.globalAlpha = 0.7;
      motif(x, r, 0, 0, w, h);
      x.globalAlpha = 1; x.restore();
    }
    y += h + 14;
  }
  for (let i = 0; i < 800; i++) { // dry brush: long faint strokes across the paint
    const sx = r() * W, sy = r() * H, a = (r() - 0.5) * 0.5;
    x.strokeStyle = r() < 0.5 ? 'rgba(0,0,0,0.05)' : 'rgba(255,255,255,0.04)'; x.lineWidth = 2 + r() * 10;
    x.beginPath(); x.moveTo(sx, sy); x.lineTo(sx + Math.cos(a) * 260, sy + Math.sin(a) * 260); x.stroke();
  }
  const d = x.getImageData(0, 0, W, H);
  for (let i = 0; i < d.data.length; i += 4) { const n = (r() - 0.5) * 22; d.data[i] += n; d.data[i + 1] += n; d.data[i + 2] += n; }
  x.putImageData(d, 0, 0);
  const v = x.createRadialGradient(W / 2, H / 2, H * 0.25, W / 2, H / 2, H * 0.62);
  v.addColorStop(0, 'rgba(0,0,0,0)'); v.addColorStop(1, 'rgba(0,0,0,0.38)'); x.fillStyle = v; x.fillRect(0, 0, W, H);
  const calm = p.light ? p.tiles[3] : p.tiles[0], g = x.createRadialGradient(W / 2, MID, 80, W / 2, MID, 560);
  g.addColorStop(0, `${calm}e6`); g.addColorStop(0.55, `${calm}b3`); g.addColorStop(1, `${calm}00`); x.fillStyle = g; x.fillRect(0, MID - 560, W, 1120);
  return c;
}

// The card's words: Londrina Solid Black in the paint's one ink, no outline, no shadow, each letter a touch off in size, tilt and
// baseline (seeded). Every card at the type scale's headline size, 150 px (design.md 2.3), in the fewest lines (three at most) that fit
// 760 px, the most even of those; one that cannot drops to 112. A number said in words ("twenty one", "six hundred") is never split.
const NUMBER = /^(ONE|TWO|THREE|FOUR|FIVE|SIX|SEVEN|EIGHT|NINE|TEN|ELEVEN|TWELVE|\w+TEEN|TWENTY|THIRTY|FORTY|FIFTY|SIXTY|SEVENTY|EIGHTY|NINETY|HUNDRED|THOUSAND)$/;
function letters(str, p) {
  const words = str.toUpperCase().replace(/[^\p{L}\p{N}' ]/gu, ' ').split(/\s+/).filter(Boolean).slice(0, 8);
  const tokens = words.reduce((a, w) => (NUMBER.test(w) && NUMBER.test(a.at(-1)?.split(' ').at(-1)) ? [...a.slice(0, -1), `${a.at(-1)} ${w}`] : [...a, w]), []);
  const m = createCanvas(8, 8).getContext('2d'), font = s => `900 ${s}px "Londrina Solid"`;
  m.font = font(100);
  const em = l => m.measureText(l).width / 100;
  const layouts = [];
  const split = (rest, n, acc) => { if (n === 1) return void layouts.push([...acc, rest.join(' ')]); for (let i = 1; i <= rest.length - n + 1; i++) split(rest.slice(i), n - 1, [...acc, rest.slice(0, i).join(' ')]); };
  for (let n = 1; n <= Math.min(3, tokens.length); n++) split(tokens, n, []);
  const sized = layouts.map(lines => { const fit = 760 / Math.max(...lines.map(em)); return { lines, fit, size: [150, 112].find(s => s <= fit) ?? Math.floor(fit / 2) * 2 }; });
  const { lines, size } = sized.sort((a, b) => b.size - a.size || a.lines.length - b.lines.length || b.fit - a.fit)[0];
  const lh = Math.round(size * 0.98), pad = Math.round(size * 0.25), r = seeded(str);
  m.font = font(size);
  const c = createCanvas(760 + pad * 2, lh * lines.length + pad * 2), x = c.getContext('2d');
  x.fillStyle = p.ink; x.textAlign = 'center'; x.textBaseline = 'middle';
  lines.forEach((line, i) => {
    let gx = (c.width - m.measureText(line).width) / 2;
    [...line].forEach((ch, k) => {
      const adv = m.measureText(ch).width;
      x.save(); x.translate(gx + adv / 2, pad + lh * (i + 0.5) + (r() - 0.5) * 0.06 * size); x.rotate((k % 2 ? 1 : -1) * (0.015 + r() * 0.035));
      x.font = font(Math.round(size * (0.95 + r() * 0.1))); x.fillText(ch, 0, 0); x.restore();
      gx += adv;
    });
  });
  return Object.assign(c, { says: [words.join(' ')] }); // drawn a letter at a time: what it says, with its spaces, for pace()
}

// The bubble reveal, once a reel: the card cuts out onto a wall of pale translucent bubbles that covers the frame, and the wall rises away
// (eased in: buoyant, gathering speed) to show the next shot, gone in WIPE frames. It sits wholly after the card, so the card loses none of
// its reading time. Small bubbles rise faster than big ones; each is drawn stretched by its own speed.
const WIPE = 12, MASS = 2600;
let wall;
function bubbles() {
  if (wall) return wall;
  const r = seeded('bubbles'), list = [];
  const add = (n, y0, y1, r0, r1, a) => { for (let i = 0; i < n; i++) { const rad = r0 + r() ** 2 * (r1 - r0); list.push({ x: r() * W, y: y0 + r() * (y1 - y0), rad, a, k: 1 + 0.4 * (1 - (rad - 18) / 182), ph: r() * 6.3 }); } };
  add(250, 200, MASS - 340, 70, 200, 0.88); // the dense middle: it covers the whole frame on the first frame
  add(45, 60, 380, 18, 70, 0.35); // stragglers leading and trailing
  add(45, MASS - 380, MASS - 60, 18, 70, 0.35);
  list.sort((p, q) => p.rad - q.rad);
  const at = f => 0.45 + 0.58 * IN(Math.max(0, Math.min(1, f / (WIPE - 1)))); // from full cover (0.45 of its way: the top edge closed too) to gone
  wall = Array.from({ length: WIPE }, (_, f) => {
    const c = createCanvas(W, H), x = c.getContext('2d'), p = at(f), speed = (H + MASS) * (at(Math.min(WIPE - 1, f + 0.5)) - at(Math.max(0, f - 0.5)));
    for (const b of list) {
      const cy = H + b.y - (H + MASS) * p * b.k, cx = b.x + Math.sin(f * 0.8 + b.ph) * b.rad * 0.08, ry = b.rad + speed * b.k * 0.15;
      if (cy + ry < 0 || cy - ry > H) continue;
      x.beginPath(); x.ellipse(cx, cy, b.rad, ry, 0, 0, 2 * Math.PI);
      x.fillStyle = `rgba(214,246,255,${b.a})`; x.fill();
      x.lineWidth = 3; x.strokeStyle = '#7cc6e4'; x.stroke();
      x.beginPath(); x.ellipse(cx, cy, b.rad * 0.66, ry * 0.66, 0, Math.PI * 1.1, Math.PI * 1.45); x.lineWidth = Math.max(3, b.rad * 0.08); x.lineCap = 'round'; x.strokeStyle = 'rgba(255,255,255,0.9)'; x.stroke();
    }
    return c;
  });
  return wall;
}

// A line he says, as dark type on a flat cream plate: the whole line at once (two lines of 48 px at most, the type scale's subtitle
// size, else one plate a sentence). The text is 712 px at most, so the plate with its 24 px sides stays inside the safe area's 760.
const SUB = { size: 48, color: INK, maxWidth: 712, maxLines: 2 };
const parts = str => (text(str, SUB).size >= SUB.size ? [str] : str.match(/[^.!?…]+[.!?…]*/g)?.map(s => s.trim()).filter(Boolean) ?? [str]);
// The faces on screen in shot s from reel time a to b (a clip's box has the clip's own second as t; a photo's are there all along).
const facesIn = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - s.t0 - 0.3 && f.t <= s.start + b - s.t0 + 0.3));

function dress({ total, shots, lines, plan }) {
  const out = [], cards = shots.filter(s => s.card?.kind === 'time'), turn = hash(plan?.title);
  // Each card's words cut in with the card on a steel-guitar sting, as the show's cards do, and hold to its end. They are the card's
  // own text, whose reading time pace() already counts from the card, so the layer is not counted again (chrome).
  cards.forEach((s, k) => {
    const image = letters(s.card.text, paintOf(plan, s.b));
    out.push({ image, x: Math.round((W - image.width) / 2), y: Math.round(MID - image.height / 2), t0: s.t0, t1: s.t0 + s.dur, sound: ['honolulu', 'hula'][(turn + k) % 2], read: 'chrome', name: 'card words' });
  });
  // The bubble reveal out of the first card that leads back into footage: never into a chat or the payoff.
  const end = s => s.t0 + s.dur, after = s => shots.find(x => x.t0 >= end(s) - 1e-3);
  const wiped = cards.find(s => after(s) && !after(s).payoff && after(s).card?.kind !== 'chat');
  if (wiped) out.push({ frames: bubbles(), x: 0, y: 0, t0: end(wiped), t1: Math.min(total, end(wiped) + WIPE / FPS), over: true, sound: 'bubbles', name: 'bubble reveal' });
  // He reads the cards and the chat aloud and their words are already on screen, so only the footage lines get subtitles: the line
  // whole, low, off every face it would cover while it is up, from his first word to just after his last, never past its beat's cut.
  // Ending less than half a second before that cut it holds to the cut and leaves with the picture, instead of blinking off just before.
  for (const l of lines) {
    const mine = shots.filter(x => x.b === l.b);
    if (!mine.length || mine.some(x => x.card)) continue;
    const cut = Math.max(...mine.map(end)), stop = cut - (l.t1 + 0.3) < 0.5 ? cut : l.t1 + 0.3;
    const pieces = parts(l.text), t = l.t0 < 0.1 ? 0 : l.t0; // the reel's first line is up on frame 0: the thumbnail
    pieces.forEach((str, i) => {
      const t0 = t + ((stop - t) * i) / pieces.length, t1 = t + ((stop - t) * (i + 1)) / pieces.length;
      const image = plate(str, SUB, { fill: CREAM, radius: 20 }), faces = mine.flatMap(s => facesIn(s, Math.max(t0, s.t0), Math.min(t1, end(s))));
      const y = clearOf(SUB_BOTTOM - image.height, image.height, faces, { ...SAFE, y0: 470 });
      out.push({ image, x: Math.round((W - image.width) / 2), y, t0, t1, ...(t0 ? { enter: { kind: 'rise', frames: 6, dist: 12 } } : {}), over: true, name: 'subtitle' });
    });
  }
  return out;
}

// Offer the chapters only when time is the story (research: genre-timecards.md section 8): three items or more, a clip, hours between the
// first and the last, and a thread to time: a chat that a later clip can answer, or a place that comes back hours apart.
function fits(usable) {
  const no = why => ({ ok: false, why, sub: 'scene' });
  const timed = usable.filter(i => i.taken).sort((a, b) => Date.parse(a.taken) - Date.parse(b.taken));
  const hours = (a, b) => Math.abs(Date.parse(b.taken) - Date.parse(a.taken)) / 36e5, spot = i => i.place?.split(',')[0];
  if (usable.length < 3) return no(`${usable.length} usable items, too few to cut into chapters`);
  if (!usable.some(i => i.kind === 'video')) return no('no clips, so nothing in the roll takes time');
  if (timed.length < 2 || hours(timed[0], timed.at(-1)) < 2) return no('it all happened within two hours, so every card would say "a few moments later"');
  const chat = timed.find(i => i.desc?.said_in_chat?.length && timed.some(j => j.kind === 'video' && j.taken > i.taken));
  if (chat) return { ok: true, why: `a chat (${chat.id}) doubts something and a clip after it can answer`, sub: 'chapters' };
  const back = timed.find(i => spot(i) && timed.some(j => spot(j) === spot(i) && hours(i, j) >= 2));
  if (back) return { ok: true, why: `${spot(back)} comes back hours apart, so what happens there can be timed`, sub: 'chapters' };
  return no('no thread to time: no chat that a later clip answers, and no place that comes back hours later');
}

const GRADE = { saturation: 1.15, contrast: 1.06, brightness: 0.015, filter: 'colorbalance=rs=0.03:gs=0.01:bs=-0.06:rm=0.03:bm=-0.04:rh=0.02:bh=-0.03' };
// A time card's ground pushes in from 1 to 1.025 at an even speed while it holds (motion.md: the one linear move), about the words'
// centre so they stay put; drawn at twice the size so it moves in half-pixel steps.
const push = dur => `scale=${W * 2}:${H * 2},zoompan=z='1+0.025*on/${Math.max(1, Math.round(dur * FPS))}':x='(iw-iw/zoom)/2':y='(ih-ih/zoom)*${(MID / H).toFixed(4)}':d=1:s=${W}x${H}:fps=${FPS}`;

export default {
  name: 'Time cards',
  outline: `STYLE: TIME CARDS

An old French narrator from an undersea cartoon watches one small effort like a rare fish: fond, grand, much too proud. Painted time cards he reads aloud say how long it took. The joke is his big voice on a small real thing.

He speaks plain English with the accent written in lightly: "ze", "zis", "zey", "Ahh" to open a line, "magnifique" once at most. People are "our little friend" or "zis one". Each line is one or two short sentences in the present tense.

The story is one effort over time: something someone practises, tries again or waits for, or something a chat says they will never manage. Every beat stays on it.
- The hook is the payoff's wind-up. He says who is trying what, and leaves how it ends open.
- If the effort starts hours before the payoff, a card goes back to that start with the real gap.
- Each middle beat says plainly where the effort stands. A chat line that doubts it, he reads aloud gravely, word for word.
- Between two attempts, a card gives the real gap.
- The last card, right before the payoff, may be the one absurd card: it counts something the viewer has just seen repeated, in the effort's own unit.
- On the payoff he says three to five words, marvels or gives up, and lets the clip play.

Cards are card kind "time" with shots []: two to five words, no punctuation, and say reads them word for word, without the accent. As many as the variant says, never first or last or two in a row.

The scene variant is the plain fallback, for a roll that is not one effort: one scene told plainly, one real gap card at most.

From other rolls, never reuse: "Ahh. Our little friend wants to reach ze roof." "Six cold pizzas later"`,
  subs: [
    { id: 'chapters', name: 'chapters', shape: 'One effort timed: the payoff\'s wind-up and who is trying what, a card back to where it starts, the attempts in time order with the real gaps on cards (two or three cards in all), at most one absurd card counted in the effort\'s own unit, then the payoff he marvels at or gives up on.' },
    // The plainest fallback, written only when fits() says time is not this roll's story (needs nothing a roll has, so the day's rotation never offers it).
    { id: 'scene', name: 'scene', needs: { items: Infinity }, shape: 'Time is not the story of this roll, so no chapters: the payoff\'s one scene told plainly. The hook is the payoff\'s wind-up, then one or two earlier beats that belong with it, in time order, then the payoff. One card at most, read aloud: the real gap into the payoff\'s scene. No montage and no absurd card.' },
  ],
  fits,
  // At speed 0.9 the cartoon narrator says about 1.6 to 1.9 words a second (measured on his cached lines), so eight words is a 4 to 5 s beat.
  target: { thin: 18, short: 24, full: 28 }, beats: { thin: [4, 5], short: [5, 7], full: [6, 8] },
  words: { thin: 20, short: 28, full: 32 }, lineMax: 8,
  // Fish Audio: the cartoon narrator the owner chose, and a generic French-accented narrator for --safe-voices. Kokoro is the free stand-in,
  // slowed to about the real voice's pace so free renders time out like the real ones.
  voice: { voice: 'bm_george', speed: 0.85, age: 1, fish: { id: '860d047f3cc5495da86326c86d04fafb', speed: 0.9 }, safeFish: { id: 'f94dea27d470451f964a7fdf722d6f86', speed: 0.95 } },
  bed: 'timecards', captions: 'none', owner: true,
  cards: { time: 'a painted time card he reads aloud: the real gap from the beat before (or back to where the effort starts); the one absurd card counts something seen repeated' }, cardMax: 3,
  sounds: {
    // The card stings are the last bars of two of the beds' own steel-guitar records (assets/sfx/timecards/CREDITS.md); they play whole,
    // about 2.3 s loud then the chord dies away. Measured, not heard.
    honolulu: { file: 'sting-honolulu-march-end.m4a', vol: 0.5 },
    hula: { file: 'sting-hula-medley-end.m4a', vol: 0.5 },
    // The reveal: four uneven streams of blips rising in pitch over a brown-noise swoosh, loudest on the cut and gone with the bubbles.
    bubbles: { synth: "aevalsrc='(0.5*sin(2*PI*((520+900*t)*mod(t,0.061)+5200*mod(t,0.061)^2))*exp(-55*mod(t,0.061))+0.45*sin(2*PI*((760+1100*t)*mod(t+0.02,0.083)+6400*mod(t+0.02,0.083)^2))*exp(-60*mod(t+0.02,0.083))+0.4*sin(2*PI*((980+700*t)*mod(t+0.047,0.097)+7600*mod(t+0.047,0.097)^2))*exp(-70*mod(t+0.047,0.097))+0.35*sin(2*PI*((1350+500*t)*mod(t+0.011,0.131)+9000*mod(t+0.011,0.131)^2))*exp(-80*mod(t+0.011,0.131)))*min(1,t/0.02)*max(0,1-t/0.5)':s=48000[b];anoisesrc=c=brown:a=0.6:r=48000,bandpass=f=900:width_type=o:w=2.5,afade=t=in:d=0.02,afade=t=out:st=0.05:d=0.45,volume=0.7[n];[b][n]amix=inputs=2:normalize=0,volume=0.6[out0]", secs: 0.5, vol: 0.35 },
  },
  drawCard, dress,
  // The bed steps back 6 dB under each card so its sting is heard, and comes back on the cut out of it.
  mix(tl) { for (const s of tl.shots) if (s.card?.kind === 'time') tl.music.push({ t0: s.t0, t1: s.t0 + s.dur, gain: 0.5, fade: 0.1 }); },
  look: {
    // gap 0.8: he starts 0.4 s after each cut and leaves 0.4 s after his last word, so a card he reads stays up its line plus 0.8 s.
    ...VOICED, subtitles: null, lead: 0.08, gap: 0.8, outro: 2.6, still: 6, voVol: 2.4, bedVol: 0.32, clipVol: 0.2,
    chat: { bg: [SEA, SEA], bubble: CREAM, color: INK, label: 'rgba(255,246,226,0.85)', size: 84 }, // a chat is drawn as cream bubbles under the sea
    gradeOf: s => (s.kind !== 'card' ? GRADE : s.card?.kind === 'time' ? { filter: push(s.dur) } : null), // footage warm; a time card pushes in
  },
};
