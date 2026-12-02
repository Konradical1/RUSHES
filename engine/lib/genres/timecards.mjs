// K. Time cards: a pompous French cartoon narrator presents the roll like rare sea creatures, and the day is cut into chapters by
// painted time cards he reads aloud. Our own art: a painted card with two-tone flowers and grain, wobbly cut-out capitals that bounce
// in with a bubble pop, a rising wall of drawn bubbles as the wipe out, a warm grade and a rounded cel frame on the footage.
import { VOICED, one } from '../looks.mjs';
import { text, createCanvas, W, H, SAFE } from '../dress.mjs';
import { shareTime, clearOf } from '../text.mjs';

const INK = '#24163f', CREAM = '#fff6e2';
const SUB_BOTTOM = 1236; // subtitles sit on the bottom of the area the apps leave clear (y 290-1250)
const MID = 770; // the card's words are centred here, in the middle of that area
// The three card paints: background, two flower tones, the letters' fill, and a drop shadow in a colour that fights the paint.
const PAINTS = [
  { bg: '#10aeb0', lo: '#08848d', hi: '#63ddd0', fill: '#ffe24a', drop: '#ff4f9d' }, // teal, pink shadow
  { bg: '#7a3cd0', lo: '#5a24a4', hi: '#a97cf2', fill: '#ffe24a', drop: '#ff8a1c' }, // purple, orange shadow
  { bg: '#ff8618', lo: '#dc5d08', hi: '#ffb75c', fill: '#fff3d1', drop: '#119fb4' }, // orange, teal shadow
];

const hash = s => [...String(s)].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7);
const rng = seed => () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 2 ** 32); // the same card draws the same every render
// Each card in a reel gets the next paint, starting from one the reel's title picks: no two cards in a row look alike.
const paintOf = (plan, b) => PAINTS[(hash(plan?.title) + (plan?.beats ?? []).slice(0, b).filter(x => x.card?.kind).length) % PAINTS.length];

let paper;
const grain = () => {
  if (paper) return paper;
  paper = createCanvas(W, H);
  const x = paper.getContext('2d'), d = x.createImageData(W, H), r = rng(1);
  for (let i = 0; i < d.data.length; i += 4) { const v = r() < 0.5 ? 0 : 255; d.data[i] = d.data[i + 1] = d.data[i + 2] = v; d.data[i + 3] = r() * 26; }
  x.putImageData(d, 0, 0);
  return paper;
};

// A big soft tropical flower: five broad petals twisted like a pinwheel, a throat of streaks in the other tone.
function flower(x, cx, cy, rad, rot, petals, col, mid) {
  x.save(); x.translate(cx, cy); x.rotate(rot); x.fillStyle = col;
  for (let k = 0; k < petals; k++) { x.save(); x.rotate((k * 2 * Math.PI) / petals); x.beginPath(); x.ellipse(rad * 0.5, rad * 0.16, rad * 0.54, rad * 0.33, 0.42, 0, 2 * Math.PI); x.fill(); x.restore(); }
  x.fillStyle = mid;
  for (let k = 0; k < petals; k++) { x.save(); x.rotate((k * 2 * Math.PI) / petals + 0.3); x.beginPath(); x.ellipse(rad * 0.2, 0, rad * 0.24, rad * 0.075, 0, 0, 2 * Math.PI); x.fill(); x.restore(); }
  x.beginPath(); x.arc(0, 0, rad * 0.1, 0, 2 * Math.PI); x.fill();
  x.restore();
}

// The card itself (the words come in as a dress layer so they can bounce): paint, soft washes, flowers scattered over a loose grid, grain.
function drawCard(card, { b, plan }) {
  const p = paintOf(plan, b), r = rng(hash(card.text) + b), c = createCanvas(W, H), x = c.getContext('2d');
  x.fillStyle = p.bg; x.fillRect(0, 0, W, H);
  x.filter = 'blur(70px)'; x.globalAlpha = 0.3;
  for (let i = 0; i < 8; i++) { x.fillStyle = i % 2 ? p.hi : p.lo; x.beginPath(); x.arc(r() * W, r() * H, 220 + r() * 260, 0, 2 * Math.PI); x.fill(); }
  x.filter = 'blur(1.5px)'; x.globalAlpha = 0.85;
  for (let row = 0; row < 4; row++) for (let col = 0; col < 3; col++) {
    if (r() < 0.4) continue;
    const light = (row + col) % 2 === 0;
    flower(x, (col - 0.1 + r() * 1.2) * (W / 3), (row + 0.1 + r() * 0.8) * (H / 4), 170 + r() * 190, r() * 6.3, 5, light ? p.hi : p.lo, light ? p.lo : p.hi);
  }
  x.filter = 'none'; x.globalAlpha = 1;
  x.drawImage(grain(), 0, 0);
  return c;
}

// Chunky cut-out capitals: every letter its own size, tilt and baseline, jostling its neighbours, a thick ink outline and a drop
// shadow in the card's contrasting colour. As big as fits: wrapped inside maxW, shrunk until it is four lines and maxH tall at most.
// A closing full stop or comma goes; an ellipsis stays ("AHH...").
function letters(str, p, seed, { start = 250, maxW = 760, maxH = 820 } = {}) {
  const words = str.toUpperCase().trim().replace(/([^.])[.,;:]$/, '$1').split(/\s+/).filter(Boolean), m = createCanvas(8, 8).getContext('2d');
  for (let size = start; ; size = Math.round(size * 0.93)) {
    const r = rng(seed), gap = -size * 0.015, space = size * 0.26;
    const glyphs = words.map(w => [...w].map(ch => { const s = size * (0.86 + r() * 0.3); m.font = `700 ${s}px "TikTok Sans"`; return { ch, s, w: m.measureText(ch).width, rot: (r() - 0.5) * 0.4, dy: (r() - 0.5) * 0.16 * size }; }));
    const wide = g => g.reduce((a, l) => a + l.w + gap, -gap);
    const lines = [[]];
    for (const g of glyphs) { const cur = lines.at(-1); if (cur.length && wide(cur.flat()) + space + wide(g) > maxW) lines.push([g]); else cur.push(g); }
    const widths = lines.map(l => l.reduce((a, g) => a + wide(g), space * (l.length - 1))), lh = size * 1.0;
    if ((lines.length > 4 || Math.max(...widths) > maxW || lh * lines.length > maxH) && size > 50) continue;
    const pad = size * 0.4, c = createCanvas(Math.ceil(Math.max(...widths) + pad * 2), Math.ceil(lh * lines.length + pad * 2)), x = c.getContext('2d');
    x.textAlign = 'center'; x.textBaseline = 'middle'; x.lineJoin = 'round';
    const each = fn => lines.forEach((l, i) => {
      let gx = (c.width - widths[i]) / 2;
      for (const g of l) { for (const ch of g) { x.save(); x.translate(gx + ch.w / 2, pad + lh * (i + 0.5) + ch.dy); x.rotate(ch.rot); x.font = `700 ${ch.s}px "TikTok Sans"`; fn(ch); x.restore(); gx += ch.w + gap; } gx += space - gap; }
    });
    const o = size * 0.22, d = size * 0.1;
    each(ch => { x.translate(d, d * 1.2); x.lineWidth = o; x.strokeStyle = x.fillStyle = p.drop; x.strokeText(ch.ch, 0, 0); x.fillText(ch.ch, 0, 0); });
    each(ch => { x.lineWidth = o; x.strokeStyle = INK; x.strokeText(ch.ch, 0, 0); });
    each(ch => { x.fillStyle = p.fill; x.fillText(ch.ch, 0, 0); });
    return c;
  }
}

// A tiny bounce on the cut: 0.78 -> 1.05 -> 1 in a third of a second, then the last frame holds.
function bounce(img) {
  const cw = Math.ceil(img.width * 0.54) * 2, ch = Math.ceil(img.height * 0.54) * 2;
  return Array.from({ length: 10 }, (_, f) => {
    const s = f === 9 ? 1 : 1 - 0.22 * Math.exp(-f * 0.45) * Math.cos(f * 0.9), c = createCanvas(cw, ch), x = c.getContext('2d');
    x.translate(cw / 2, ch / 2); x.scale(s, s); x.drawImage(img, -img.width / 2, -img.height / 2);
    return c;
  });
}

// The wipe out: a wall of drawn bubbles rises through the frame and covers all of it on the cut, so the card leaves behind it.
const WIPE = 22; // frames; the cut lands on the middle one
let wall;
function bubbles() {
  if (wall) return wall;
  const r = rng(99), mass = 2400, list = [];
  for (let i = 0; i < 230; i++) list.push({ x: r() * W, y: 250 + r() * (mass - 500), rad: 55 + r() ** 2 * 170, ph: r() * 6.3 });
  for (let i = 0; i < 40; i++) list.push({ x: r() * W, y: r() < 0.5 ? r() * 250 : mass - r() * 250, rad: 18 + r() * 45, ph: r() * 6.3 }); // stragglers at both ends
  list.sort((a, b) => a.rad - b.rad);
  wall = Array.from({ length: WIPE }, (_, f) => {
    const c = createCanvas(W, H), x = c.getContext('2d'), top = H - ((H + mass) * f) / (WIPE - 1);
    for (const b of list) {
      const cy = top + b.y, cx = b.x + Math.sin(f * 0.6 + b.ph) * 16;
      if (cy < -b.rad || cy > H + b.rad) continue;
      x.beginPath(); x.arc(cx, cy, b.rad, 0, 2 * Math.PI);
      x.fillStyle = 'rgba(214,246,255,0.96)'; x.fill();
      x.lineWidth = Math.max(3, b.rad * 0.06); x.strokeStyle = INK; x.stroke();
      x.beginPath(); x.arc(cx, cy, b.rad * 0.68, Math.PI * 1.1, Math.PI * 1.45); x.lineWidth = Math.max(3, b.rad * 0.1); x.lineCap = 'round'; x.strokeStyle = '#ffffff'; x.stroke();
    }
    return c;
  });
  return wall;
}

// The cel: a thin rounded off-white frame with an ink line inside it, over all the footage.
let celImg;
function cel() {
  if (celImg) return celImg;
  const c = createCanvas(W, H), x = c.getContext('2d'), m = 16;
  x.fillStyle = CREAM; x.fillRect(0, 0, W, H);
  x.globalCompositeOperation = 'destination-out'; x.beginPath(); x.roundRect(m, m, W - 2 * m, H - 2 * m, 46); x.fill();
  x.globalCompositeOperation = 'source-over'; x.lineWidth = 4; x.strokeStyle = INK; x.stroke();
  return (celImg = c);
}

// Subtitles: dark rounded type on a cream pill with an ink edge, like a cartoon's speech plate.
function subtitle(str) {
  const t = text(str, { size: 66, color: INK, maxWidth: 720, maxLines: 2 }), w = t.width + 50, h = t.height + 20;
  const c = createCanvas(w + 10, h + 16), x = c.getContext('2d');
  x.shadowColor = 'rgba(0,0,0,0.35)'; x.shadowOffsetY = 7; x.shadowBlur = 8;
  x.fillStyle = CREAM; x.beginPath(); x.roundRect(5, 3, w, h, Math.min(h / 2, 46)); x.fill();
  x.shadowColor = 'transparent'; x.lineWidth = 5; x.strokeStyle = INK; x.stroke();
  x.drawImage(t, 30, 13);
  return c;
}

// A line as he says it: sentences, each cut into groups of at most three words, so the words move on with his voice.
const groups = str => (str.match(/[^.!?…]+[.!?…]*/g) ?? []).flatMap(s => {
  const w = s.trim().split(/\s+/).filter(Boolean), n = Math.ceil(w.length / 3);
  return Array.from({ length: n }, (_, i) => w.slice(Math.round((i * w.length) / n), Math.round(((i + 1) * w.length) / n)).join(' '));
});
const onFace = (faces, y, h) => faces.some(f => f.x < SAFE.x1 && f.x + f.w > SAFE.x0 && y < f.y + f.h && y + h > f.y);
// The faces on screen in shot s from reel time a to b (a clip's box has the clip's own second as t; a photo's are there all along).
const facesIn = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - s.t0 - 0.3 && f.t <= s.start + b - s.t0 + 0.3));

function dress({ total, shots, lines, plan }) {
  const out = [], wipes = [];
  let run = null; // the cel frame over each run of footage
  for (const s of shots) {
    if (s.card?.kind === 'time') { run = null; continue; } // a chat thread (card kind 'chat') is part of the roll: it gets the frame too
    if (run) run.t1 = Math.min(total, s.t0 + s.dur);
    else out.push(run = { image: cel(), x: 0, y: 0, t0: s.t0, t1: Math.min(total, s.t0 + s.dur) });
  }
  for (const s of shots.filter(x => x.card?.kind === 'time')) {
    const frames = bounce(letters(s.card.text, paintOf(plan, s.b), hash(s.card.text))), end = s.t0 + s.dur;
    out.push({ frames, x: Math.round((W - frames[0].width) / 2), y: Math.round(MID - frames[0].height / 2), t0: s.t0, t1: end, sound: 'pop' });
    const t0 = Math.max(s.t0 + 0.4, end - Math.floor(WIPE / 2) / 30);
    wipes.push({ frames: bubbles(), x: 0, y: 0, t0, t1: Math.min(total, t0 + WIPE / 30), over: true, sound: 'bubbles' });
  }
  // The hook's opening words ("Ahh, ze drum kit.") in the cards' cut-out capitals, solid from the first frame, so the format reads
  // with the sound off before the first card arrives. Up high in the safe area, off faces; the rest of the line is subtitled.
  const first = shots[0]?.hook && lines.find(l => l.b === shots[0].b), opener = first?.text.match(/^[^.!?…]+[.!?…]*/)?.[0].trim();
  const titled = opener && opener.split(' ').length <= 6 ? opener : '';
  if (titled) {
    // As big as stays off the faces; when no size does (a selfie filling the frame), the smallest sits at the top, over the hair.
    const s = shots[0], faces = s.faces ?? [], band = { ...SAFE, y1: SUB_BOTTOM - 120 };
    let image, y;
    for (const start of [160, 135, 110]) {
      image = letters(titled, PAINTS[hash(plan?.title) % PAINTS.length], hash(titled), { start, maxH: 360 });
      y = clearOf(SAFE.y0 + 10, image.height, faces, band);
      if (!onFace(faces, y, image.height)) break;
    }
    out.push({ image, x: Math.round((W - image.width) / 2), y, t0: 0, t1: s.t0 + s.dur });
  }
  // He reads the cards and the chat aloud and their words are already on screen, so only the footage lines get subtitles: a few words
  // at a time, low, off faces. His give-up on the payoff comes up in the cards' capitals instead, bouncing in, the ending's button.
  const last = plan.beats.length - 1, after = PAINTS[(hash(plan?.title) + plan.beats.filter(x => x.card?.kind).length) % PAINTS.length];
  for (const l of lines) {
    const at = t => shots.find(x => t >= x.t0 - 1e-6 && t < x.t0 + x.dur);
    if (shots.some(x => x.b === l.b && x.card)) continue;
    const cut = l === first && titled ? titled.length : 0, from = l.t0 + ((l.t1 - l.t0) * cut) / l.text.length; // the rest comes up as he gets to it
    const payoff = l.b === last && last > 0, rest = l.text.slice(cut);
    const parts = payoff ? rest.match(/[^.!?…]+[.!?…]*/g)?.map(p => p.trim()).filter(Boolean) ?? [] : groups(rest);
    for (const p of shareTime(parts, from, l.t1 - from, payoff ? 0.6 : 0.5)) {
      const faces = facesIn(at(p.t0), p.t0, p.t1);
      if (payoff) {
        let frames, y;
        for (const start of [150, 120, 95]) {
          frames = bounce(letters(p.text, after, hash(p.text), { start, maxH: 330 }));
          y = clearOf(SUB_BOTTOM + 40 - frames[0].height, frames[0].height, faces, { ...SAFE, y0: SAFE.y0 + 30, y1: SUB_BOTTOM + 40 });
          if (!onFace(faces, y, frames[0].height)) break;
        }
        out.push({ frames, x: Math.round((W - frames[0].width) / 2), y, t0: p.t0, t1: p.t1, over: true });
        continue;
      }
      const image = subtitle(p.text), y = clearOf(SUB_BOTTOM - image.height, image.height, faces, { ...SAFE, y0: SAFE.y0 + 60 });
      out.push({ image, x: Math.round((W - image.width) / 2), y, t0: p.t0, t1: p.t1, over: true });
    }
  }
  return [...out, ...wipes];
}

export default {
  name: 'Time cards',
  outline: `STYLE: TIME CARDS

An old French narrator from an undersea cartoon presents this camera roll like a film about rare sea creatures he adores: theatrical, fond, pompous, much too proud of everyone. The day is cut into chapters by painted time cards, and he reads every card aloud. who is "". text is "" and end_card is "".

HIS VOICE
- English with the accent written in only lightly: "ze" for "the", "zis" for "this", "zey" for "they", an "Ahh," to open, "magnifique" at most once. Every other word is spelled normally: the voice does the accent.
- One fond, grand line per clip, five to nine words (he speaks slowly, with pauses), present tense, about what the notes say happens in it, as if it were a great event of the deep: "Ahh, ze gymnasium. Home of ze brave." The sea-life talk is only about places and doings (ze reef, ze lagoon, ze feeding hour, a rare migration), never about a person.
- People are "our little friend", "zis one", "two of zem". Never call a person a creature, an animal or a thing, and never a word about anyone's looks, face, filter, clothes, age or body, never he or she.
- He never reads out words that are written on the screen and never lists what the picture plainly shows. He says why it is magnificent.
- Never a line, a catchphrase or a name from any real cartoon.

THE CARDS (card kind "time", shots [], hold 1.8)
- The card text is plain English, two to five words, no accent spelling, no punctuation: "Three hours later". The say of that beat is the same words as he reads them out, with the accent: "Three hours later...", "Ze next morning...".
- Most cards state the REAL gap between the item before the card and the item after it, worked out from their "when", said grandly: "A few moments later" (same hour), "Three hours later", "Ze next morning", "Ze following evening".
- Right after the hook, the first card takes us back to where the roll begins: the real gap between the payoff item and the first item of the middle, said as "earlier": "Ze night before", "Two days earlier", "Earlier zat day".
- Exactly ONE card in the reel is absurdly, obviously wrong, measured in something that is not time and taken from this roll: "One eternity later", "Two drum solos later", "Eleven minutes, one regret later". Put it where the real gap matters least: before an item whose "when" is unknown, or between two items of the same hour. Never a real unit of time with a wrong number: that could be taken for fact.
- Three or four cards in a reel (two on a thin roll), two to five words each, never two in a row, never the first or last beat. The cards are the format: when the word budget is tight, shorten the clip lines, never drop a card or the wrong one.

THE HOOK AND THE PAYOFF
- The hook is the wind-up to the payoff and only sets the scene grandly in at most seven words, giving nothing away; its first sentence is printed big on screen, so make it at most five words: "Ahh, ze drum kit. Great danger." It may name the owner's week once: "Ahh, Sam's week. Let us begin."
- The payoff is the last beat. He starts to describe it and gives up: his shortest line, three to six words, "And zen... no. I have no words." or "Ahh... I cannot." Then the clip plays on with its own sound. No effect on the payoff.

THE ROLL'S OWN MATERIAL
- heard: he may repeat words someone said in a clip, exactly as written there, in quotation marks, said by "someone".
- A chat (said_in_chat) that doubts what a later clip shows is the set-up: he reads the doubt gravely, quoted exactly, on the beat right before that clip (the chat may be that beat), and the clip answers it.
- A face moment scored 4 or 5: freeze on it while he marvels at what the face does. Freeze at most twice and punch at most once in a reel, on the line that lands.

PACE
- A clip beat is one line over 2 to 3 seconds of it; a plain photo beat may show two or three photos as a fast run under one line.
- The cards must not crowd out the roll: when the roll has four or more items worth showing, at least four different items play between the hook and the payoff.
- The word budget in the brief is a hard limit, the card lines included.`,
  subs: one('chapters', 'Ahh on the wind-up, a card back to the start, the roll in time order cut by read-aloud time cards (one absurdly wrong), the payoff he cannot describe.'),
  // The cartoon narrator at speed 0.9 speaks about 1.75 words a second with his pauses; with the cards' gaps and the payoff's ring-out
  // that is about 1.5 words for each second of reel (measured: 34 words made 24.9 s, 32 made 22.7 s, 23 made 19.0 s).
  target: { thin: 12, short: 16, full: 19 }, beats: { thin: [3, 5], short: [5, 8], full: [7, 9] },
  wordsPerSecond: 1.6, secondsPerShot: 3.4, lineMax: 10,
  // Fish Audio: the cartoon narrator the owner chose, and a generic French-accented narrator for --safe-voices. Kokoro is the free stand-in.
  voice: { voice: 'bm_george', speed: 1, age: 1, fish: { id: '860d047f3cc5495da86326c86d04fafb', speed: 0.9 }, safeFish: { id: 'f94dea27d470451f964a7fdf722d6f86', speed: 0.95 } },
  bed: 'story', captions: 'none', owner: true,
  cards: { time: 'a painted time card he reads aloud: the real gap to the next item said grandly, the first one back to the start, exactly one absurdly wrong' }, cardMax: 4,
  effects: ['freeze', 'punch'], effectsMax: 3,
  sounds: {
    pop: { synth: "aevalsrc='0.9*sin(2*PI*(240*t+5200*t*t))*exp(-26*t)':s=48000", secs: 0.2, vol: 0.7 }, // a bubble pop: a rising blip
    bubbles: { synth: "aevalsrc='(0.55*sin(2*PI*((330+1300*t)*mod(t,0.075)+2600*mod(t,0.075)^2))*exp(-38*mod(t,0.075))+0.4*sin(2*PI*((520+1500*t)*mod(t+0.033,0.105)+3400*mod(t+0.033,0.105)^2))*exp(-44*mod(t+0.033,0.105)))*min(1,t*12)*max(0,1-t/0.85)':s=48000", secs: 0.85, vol: 0.35 }, // two streams of blips rising in pitch
  },
  drawCard, dress,
  look: {
    ...VOICED, subtitles: null, lead: 0.08, gap: 0.2, outro: 2.0, voVol: 2.4, bedVol: 0.4, clipVol: 0.2, freeze: { hold: 0.9 }, punch: { zoom: 0.22 },
    chat: { bg: ['#1b78b8', '#0c3f72'], bubble: CREAM, color: INK, label: 'rgba(255,246,226,0.85)', size: 84 }, // a chat is drawn as big cream bubbles under the sea
    // a warm, saturated cartoon picture
    grade: { saturation: 1.32, contrast: 1.06, brightness: 0.015, filter: 'colorbalance=rs=0.05:gs=0.01:bs=-0.06:rm=0.03:bm=-0.04:rh=0.02:bh=-0.03' },
  },
};
