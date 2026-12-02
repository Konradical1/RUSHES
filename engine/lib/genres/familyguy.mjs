// F. Family Guy: three cartoon idiots argue about what is REALLY going on in the roll, each wrong in his own way, until the payoff shuts them up.
// Dressed with our own drawings: three original cartoon speakers (none of them the show's), big at the bottom corners. A speaker pops in with
// squash and stretch, flaps while talking and shakes on a swear; the one they argue with stays across from them. One cutaway, framed and tagged.
import { VOICED } from '../looks.mjs';
import { text, createCanvas, W, H, FPS } from '../dress.mjs';
import { clearOf } from '../text.mjs';

const INK = '#141414';
const SKIN = { peter: '#ffc94d', cleveland: '#c4a6ff', stewie: '#7fe8a8' }; // each speaker's colour, also their caption colour
const FW = 620, FH = 940, HOME = 228; // a speaker's canvas, room for the stretch; their feet stand this far in from the side, so the two frame the footage from the corners
const K = { peter: 1, cleveland: 1, stewie: 1.1 }; // drawn size: the baby is drawn small, so he is scaled up to stay over 40% of the frame
const TALL = { peter: 820, cleveland: 860, stewie: 800 }; // how far each one's head reaches above their feet
// Captions: big, in the speaker's colour, with a heavy black edge so they read on any footage. Their bottom edge sits at CAP_Y.
const CAPTION = { ...VOICED.caption, size: 96, stroke: 9, shadow: 8, anchor: 'bottom', y: 1040 / H };
const CAP_Y = 1040, CAP_H = text('Peter,', CAPTION).height, SINK = 300; // the captions' bottom edge and height; how far a speaker may sink to clear a face or a caption

// One speaker facing right, standing on (0, 0). Only flat shapes with a thick outline, drawn here.
function figure(x, who, open) {
  x.lineWidth = 9; x.lineJoin = 'round'; x.lineCap = 'round'; x.strokeStyle = INK;
  const shape = (fill, draw) => { x.beginPath(); draw(); x.fillStyle = fill; x.fill(); x.stroke(); };
  const ell = (cx, cy, rx, ry, fill) => shape(fill, () => x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2));
  const line = (pts, w = 9) => { x.lineWidth = w; x.beginPath(); x.moveTo(...pts[0]); pts.slice(1).forEach(p => (p.length === 4 ? x.quadraticCurveTo(...p) : x.lineTo(...p))); x.stroke(); x.lineWidth = 9; };
  const eye = (cx, cy, r, lid) => {
    ell(cx, cy, r, r * 1.1, '#ffffff');
    x.fillStyle = INK; x.beginPath(); x.arc(cx + r * 0.35, cy + 3, r * 0.4, 0, Math.PI * 2); x.fill();
    if (lid) shape(lid, () => { x.ellipse(cx, cy, r, r * 1.1, 0, Math.PI, 0); x.closePath(); });
  };
  const body = (w, top, fill) => shape(fill, () => { x.moveTo(-w, 0); x.lineTo(-w + 25, top + 80); x.quadraticCurveTo(-w + 45, top + 10, -w + 120, top); x.lineTo(w - 120, top); x.quadraticCurveTo(w - 45, top + 10, w - 25, top + 80); x.lineTo(w, 0); x.closePath(); });
  const c = SKIN[who];
  if (who === 'cleveland') { // tall and calm: a cardigan, a bow tie, half-shut eyes
    body(215, -310, '#e7a93a');
    shape('#ffffff', () => { x.moveTo(-62, -312); x.lineTo(0, -170); x.lineTo(62, -312); x.closePath(); });
    for (const y of [-120, -60]) ell(0, y, 9, 9, INK);
    shape(c, () => x.rect(-45, -390, 90, 90));
    ell(-122, -585, 26, 40, c);
    shape(c, () => x.roundRect(-125, -820, 262, 460, 120));
    shape('#46308c', () => x.roundRect(-132, -850, 276, 92, 40));
    eye(28, -652, 30, c); eye(98, -652, 30, c);
    line([[2, -702], [52, -700]], 11); line([[76, -700], [126, -702]], 11);
    line([[132, -640], [156, -592, 126, -586]]);
    if (open) shape('#4a1030', () => x.roundRect(52, -548, 86, 56, 24)); else line([[58, -522], [96, -500, 128, -526]]);
    shape('#14a39b', () => { x.moveTo(0, -312); x.lineTo(-58, -340); x.lineTo(-58, -284); x.closePath(); });
    shape('#14a39b', () => { x.moveTo(0, -312); x.lineTo(58, -340); x.lineTo(58, -284); x.closePath(); });
    ell(0, -312, 14, 14, '#14a39b');
  } else if (who === 'stewie') { // a small, very cross baby: a bib, one curl, a monocle
    body(175, -250, '#ffffff');
    ell(0, -205, 92, 62, '#ff6f9a');
    ell(-190, -470, 28, 40, c);
    ell(0, -470, 205, 192, c);
    line([[0, -660], [-30, -700, 10, -715], [45, -712, 30, -680]], 8);
    eye(62, -505, 30, c); eye(138, -505, 30, c);
    line([[34, -548], [86, -546]], 11); line([[112, -568], [166, -586]], 11); // one brow up: contempt
    x.strokeStyle = '#d29a10'; line([[178, -505], [190, -420]], 5); x.beginPath(); x.arc(138, -505, 44, 0, Math.PI * 2); x.lineWidth = 6; x.stroke(); x.strokeStyle = INK; x.lineWidth = 9;
    if (open) shape('#6a1028', () => x.ellipse(108, -385, 36, 28, 0, 0, Math.PI * 2)); else line([[80, -380], [134, -386]]);
  } else { // big and sure of himself: a red shirt, a backwards cap, a grin
    body(235, -340, '#e8452c');
    ell(-168, -570, 32, 46, c);
    ell(10, -560, 182, 210, c);
    shape('#ffffff', () => { x.moveTo(-72, -346); x.lineTo(0, -268); x.lineTo(72, -346); x.closePath(); });
    shape('#2f7df6', () => { x.ellipse(0, -705, 178, 108, 0, Math.PI, 0); x.closePath(); });
    ell(-195, -708, 82, 22, '#2f7df6');
    eye(52, -622, 34); eye(128, -622, 34);
    line([[18, -680], [76, -698]], 12); line([[102, -698], [156, -682]], 12);
    ell(182, -566, 30, 24, '#ffaa2e');
    if (open) {
      shape('#7a1424', () => { x.moveTo(36, -500); x.quadraticCurveTo(110, -508, 170, -500); x.quadraticCurveTo(162, -402, 100, -398); x.quadraticCurveTo(42, -404, 36, -500); });
      x.fillStyle = '#ff7a8a'; x.beginPath(); x.ellipse(100, -420, 34, 14, 0, 0, Math.PI * 2); x.fill();
    } else line([[46, -492], [112, -450, 170, -500]]);
  }
}

// A speaker as a frame: squashed or stretched from the feet, nudged, tilted, mirrored on the right. (Never darkened: that reads as a skin colour.)
const drawn = new Map();
function pose(who, side, { sx = 1, sy = 1, dx = 0, rot = 0, open = false } = {}) {
  const key = [who, side, sx, sy, dx, rot, open].join();
  if (drawn.has(key)) return drawn.get(key);
  const c = createCanvas(FW, FH), x = c.getContext('2d');
  x.translate(FW / 2 + dx, FH); x.rotate(rot); x.scale((side ? -sx : sx) * K[who], sy * K[who]);
  figure(x, who, open);
  drawn.set(key, c);
  return c;
}
const POP = [[1.2, 0.8], [0.88, 1.13], [1.06, 0.95], [0.97, 1.03], [1.01, 0.99]]; // squash, stretch, settle: 5 frames
const SHAKE = 8; // frames a swear shakes for
const SWEAR = /damn|\bhell\b|\bcrap|shit|\b(jack|dumb)?ass(hole)?\b|fuck/i; // the same words the rule check counts

// The cutaway's frame: the rest of the picture darkened, a thin white border, and our own tag: a tilted yellow slab with a hard
// shadow breaking the window's top left corner, or (low, when a caption needs the top) a shorter window's bottom left corner.
const WIN = [56, 316, 1024, 1660], TAG_H = 150; // the window; the tag's rough height on screen
function cutawayFrame(low) {
  const c = createCanvas(W, H), x = c.getContext('2d'), [x0, y0, x1] = WIN, y1 = low ? 1230 : WIN[3];
  x.fillStyle = 'rgba(8,8,12,0.82)'; x.fillRect(0, 0, W, H); x.clearRect(x0, y0, x1 - x0, y1 - y0);
  x.strokeStyle = '#ffffff'; x.lineWidth = 8; x.strokeRect(x0, y0, x1 - x0, y1 - y0);
  const t = text('CUTAWAY', { font: 'League Gothic', weight: '400', size: 118, spacing: 7, color: INK, stroke: 0, shadow: 0 });
  const w = t.width + 36, h = t.height - 30, tag = createCanvas(w + 14, h + 14), g = tag.getContext('2d');
  g.lineWidth = 6; g.strokeStyle = INK;
  g.fillStyle = INK; g.fillRect(14, 14, w - 6, h - 6); // the hard shadow
  g.fillStyle = '#ffe14d'; g.fillRect(3, 3, w - 6, h - 6); g.strokeRect(3, 3, w - 6, h - 6);
  g.drawImage(t, 18, -12);
  x.save(); x.translate(x0 + 50, (low ? y1 : y0) - h / 2); x.rotate(-0.05); x.drawImage(tag, 0, 0); x.restore();
  return c;
}
const flash = Array.from({ length: 5 }, (_, k) => { const c = createCanvas(W, H), x = c.getContext('2d'); x.fillStyle = `rgba(255,255,255,${(1 - k / 5) ** 1.5})`; x.fillRect(0, 0, W, H); return c; });

// Layers for the finished timeline (README, "Genre files").
function dress({ total, shots, lines, plan, captions = [] }) {
  const out = [], f = 1 / FPS;
  const cutShots = shots.filter(s => s.b === plan.beats.findIndex(b => b.label) && s.kind !== 'card'), cut = cutShots[0]?.b ?? -1; // only footage can be a cutaway
  const end = lines.length ? Math.min(total, lines.at(-1).t1 + 0.35) : 0;
  // the bottom of the frame darkened so the speakers read on any footage
  const shade = createCanvas(W, 900), sx = shade.getContext('2d'), gr = sx.createLinearGradient(0, 0, 0, 900);
  gr.addColorStop(0, 'rgba(0,0,0,0)'); gr.addColorStop(0.5, 'rgba(0,0,0,0.3)'); gr.addColorStop(1, 'rgba(0,0,0,0.78)'); sx.fillStyle = gr; sx.fillRect(0, 0, W, 900);
  if (end) out.push({ image: shade, x: 0, y: H - 900, t0: 0, t1: end, exit: 'fade' });
  // Where render.mjs will put a caption's bottom edge: off the faces on screen while it is up (its facesAt), with the same clearOf,
  // which sometimes moves it down onto the speakers.
  const facesIn = (s, t0, t1) => (s?.faces ?? []).filter(b => s.kind !== 'video' || b.t == null || (b.t >= s.start + t0 - s.t0 - 0.3 && b.t <= s.start + t1 - s.t0 + 0.3));
  const capBottom = c => clearOf(CAP_Y - CAP_H, CAP_H, facesIn(shots.find(x => c.t0 >= x.t0 - 1e-6 && c.t0 < x.t0 + x.dur), c.t0, c.t1)) + CAP_H;
  // A speaker on a line sinks until their head clears the faces on screen while they talk and the line's captions.
  const at = (who, side, l) => {
    const faces = shots.filter(s => s.t0 < l.t1 && s.t0 + s.dur > l.t0).flatMap(s => facesIn(s, l.t0, l.t1)), x0 = (side ? W - HOME : HOME) - 230;
    const low = Math.max(0, ...faces.filter(b => b.x < x0 + 460 && b.x + b.w > x0).map(b => b.y + b.h));
    const cap = Math.max(CAP_Y, ...captions.filter(c => c.t0 < l.t1 && c.t1 > l.t0).map(capBottom)), top = H - TALL[who];
    return { x: x0 + 230 - FW / 2, y: H - FH + Math.min(SINK, Math.max(0, low + 10 - top, cap + 24 - top)) };
  };
  lines.forEach((l, i) => {
    if (l.b === cut) return; // the cutaway is footage alone; its line is heard over it
    const side = i % 2, next = lines[i + 1], stop = next ? next.t0 : end, talk = Math.min(l.t1, stop), p = at(l.who, side, l);
    // Pieces are snapped to whole frames so one ends on the frame the next starts: the renderer rounds each end, and a time on a half frame
    // rounded one way for the end and the other for the start, showing two speakers for a frame or two.
    // All of a line's pieces (pop, flap, shake, the one across) are one speaker on screen, so the pacing check counts one arrival. A piece
    // leaves on a cut, never the default 4-frame fade: faded, it ghosted under the next piece at another size (two caps for 4 frames).
    const put = (layer, t0, t1) => {
      const a = Math.round(t0 / f) * f, b = Math.round(t1 / f) * f;
      if (b > a) out.push({ ...p, exit: 'cut', ...layer, t0: a, t1: b, group: `line ${i}` });
    };
    // The hook's speaker stands there from the first frame, mouth open, so the thumbnail already shows the format; later lines pop in.
    if (i) put({ frames: POP.map(([a, b]) => pose(l.who, side, { sx: a, sy: b, open: true })) }, l.t0, l.t0 + POP.length * f);
    else put({ image: pose(l.who, side, { open: true }) }, 0, l.t0);
    // mouth flapping, broken by one shake where the first swear falls in the line
    const m = SWEAR.exec(l.text), ts = m ? Math.max(l.t0 + 0.2, l.t0 + (m.index / l.text.length) * (l.t1 - l.t0)) : null;
    const flap = { frames: [1, 1, 1, 0, 0].map(o => pose(l.who, side, { open: !!o })), loop: true };
    const from = i ? l.t0 + POP.length * f : l.t0;
    if (ts && ts + SHAKE * f < talk) {
      put(flap, from, ts);
      put({ frames: Array.from({ length: SHAKE }, (_, k) => pose(l.who, side, { dx: (k % 2 ? -18 : 18) * (1 - k / SHAKE), rot: (k % 2 ? 0.035 : -0.035) * (1 - k / SHAKE), open: true })) }, ts, ts + SHAKE * f);
      put(flap, ts + SHAKE * f, talk);
    } else put(flap, from, talk);
    put({ image: pose(l.who, side), ...(next ? {} : { exit: 'fade' }) }, talk, stop);
    // the one they are arguing with stays across from them, quiet and a little smaller: the last speaker, or on the hook the one who answers it
    const other = i ? lines[i - 1] : next;
    if (other && other.who !== l.who) put({ image: pose(other.who, 1 - side, { sx: 0.9, sy: 0.9 }), ...at(other.who, 1 - side, l), ...(next ? {} : { exit: 'fade' }) }, i ? l.t0 : 0, stop);
  });
  if (cutShots.length) {
    const c0 = cutShots[0].t0, c1 = cutShots.at(-1).t0 + cutShots.at(-1).dur;
    const high = captions.some(c => c.t0 < c1 && c.t1 > c0 && capBottom(c) - CAP_H < WIN[1] + TAG_H / 2 + 20); // a caption up where the tag goes
    out.push({ image: cutawayFrame(high), x: 0, y: 0, t0: c0, t1: c1 });
    out.push({ frames: flash, x: 0, y: 0, t0: c0, t1: c0 + flash.length * f, over: true, sound: 'cutaway' });
    out.push({ frames: flash, x: 0, y: 0, t0: c1, t1: c1 + flash.length * f, over: true });
  }
  return out;
}

// The rule check this style adds to the engine's: every line is a theory or a reaction to one, never a description of the shot.
// ponytail: word patterns, not understanding; it catches the plain "they're at the piano" kind and lets one blurted truth through.
const DESCRIBES = /\b(it starts|starts (in|at|with)|not there yet|go back|skip (to|ahead)|next stop|first stop)\b|^(look|see|watch)\b|\blook(,| at (them|that|this|it)\b)|\b(now|then|and) (they|someone|this one|these two)\b|\b(they|someone|this one|these two|the one|there)\b[^,.!?—"]{0,22}?\s(are|is|has|have|keeps?)\b|\b(they|there|it)'(re|s)\b|\bsomeone's\b/i;
const THEORY = /\b(because|cause|so (that|they)|which means|means|clearly|obviously|actually|really|secret\w*|train\w*|practi[cs]\w*|ritual\w*|summon\w*|plot\w*|scheme\w*|prepar\w*|audition\w*|hypnoti\w*|spell|attack|war|séance|record|getting ready|trying to|in order|pretend\w*|disguis\w*|code|signal\w*|that'?s (not|why|how|a|an|the)|it'?s (not|a|an|the|obviously|clearly)|not \w+ing|instead|theory|proof|proves?|evidence|wrong|idiot|moron|shut)\b/i;
// What anyone wears is checked for every style by the engine's lint (lib/ai.mjs CLOTHES).
export function lint(plan, { owner = '' } = {}) {
  const out = [], says = plan.beats.map(b => String(b.say ?? '').replace(/^((peter|cleveland|stewie), )+/i, '').replace(/"[^"]*"|“[^”]*”/g, '""'));
  const flat = says.map((s, i) => [s, i]).filter(([s]) => DESCRIBES.test(s) && !THEORY.test(s));
  if (flat.length > 1) for (const [, i] of flat) out.push(`beat ${i + 1}: "${plan.beats[i].say}" only says what is on screen. Make it a theory of what they are really up to, built on a detail from the notes, or an attack on the last theory`);
  if (owner) {
    const n = plan.beats.filter(b => new RegExp(`\\b${owner}\\b`, 'i').test(b.say)).length;
    if (n === 0) out.push(`nobody says whose roll it is. Say it once, as a weapon in the fight`);
    if (n > 2) out.push(`"${owner}" comes up ${n} times. Once or twice`);
  }
  const cuts = plan.beats.map((b, i) => (b.label ? i : -1)).filter(i => i >= 0);
  if (cuts.length > 1) out.push(`${cuts.length} beats are cutaways. One at most`);
  if (cuts.some(i => i < 2 || i > plan.beats.length - 3)) out.push('the cutaway is in the first two or last two beats. Put it in the middle');
  return out;
}

export default {
  name: 'Family Guy',
  outline: `STYLE: FAMILY GUY

Three cartoon idiots watch this camera roll and argue about what its people are REALLY up to. Nobody describes the pictures: every line is a wrong theory or an attack on one, built on a true detail of a spine item, so the real story still comes through.

THE THREE ("who" is "peter", "cleveland" or "stewie")
- peter leaps to one loud, idiotic theory in the hook and keeps it: every spine item is new evidence for it, and corrected, he makes it bigger. Drops his g's.
- cleveland argues calmly, just as wrong, and loses it once.
- stewie, a baby with a cold British vocabulary, despises both and late on blurts the real story, the premise, never what is on screen. The next line ignores him.

SHAPE (never the same speaker twice in a row)
1. The hook: peter's theory over the payoff's wind-up, cut off with a dash.
2. With an owner named, the next line throws it at him: Peter, this is <Name>'s camera roll, not a <his theory>.
3. The spine in time order. A chat that doubts something is peter's best evidence, and the fight turns on its words: one beat on the chat, whose line quotes it.
4. At most one cutaway: "This is worse than the time" over the next spine clip, label "cutaway".
5. The payoff, unless the variant says otherwise: one to four words, a stunned swear or peter's hook called back.

HOW THEY TALK
- One sentence a line, at most 12 words, naming who it hits ("Peter, ..."); two end cut off on a dash.
- A swear in one line in three, climbing to one "fuck" late, at each other, never at anyone in the pictures.
- "you" is only cartoon to cartoon. Never a believable lie about a real person.

From other rolls, never reuse: "Cleveland, that one's shakin' the vending machine to free a hostage!" "Peter, it's a sack race, you absolute walnut."`,
  // Two fights over one theory, so two nights in a row do not get the same reel: pass the last one's id in --avoid. (A third, "sides",
  // argued three unrelated theories and lost the story; it is gone.)
  subs: [
    { id: 'wrong', name: 'wrong', fits: 'any roll', shape: 'peter\'s one theory swallows every spine item and grows; stewie says the real story and is ignored; the payoff proves stewie right and the last line is peter refusing to admit it.' },
    { id: 'rush', name: 'rush', fits: 'any roll', shape: 'peter\'s one theory grows faster than anyone can answer it; the payoff itself cuts somebody off mid-theory, so the last line ends on a dash.' },
  ],
  target: { thin: 14, short: 18, full: 22 }, beats: { thin: [5, 7], short: [7, 8], full: [7, 9] },
  words: { thin: 45, short: 55, full: 65 }, lineMax: 12, swears: true, // the rule check wants a swear in a third of the lines
  voice: { voice: 'am_michael', speed: 1.15, age: 1 },
  // Each speaker: the Fish Audio voice and a caption colour (the colour they are drawn in).
  cast: {
    peter: { fish: { id: '6a7ffdb16f624ba49b8aa17ff46bcfaf', speed: 1.2 }, kokoro: 'am_michael', color: SKIN.peter },
    cleveland: { fish: { id: 'c0fd550bae2c4cc49deec3cd99ab1067', speed: 1.2 }, kokoro: 'am_fenrir', color: SKIN.cleveland },
    // stewie says the real story, so he must be followed: at 1.15 his cached lines ran 3.8 to 6.4 words a second (peter's median 3.6,
    // cleveland's 3.3); the one line voiced at 1.0 so far ran 2.4, so a few more are needed before this is settled.
    stewie: { fish: { id: '8848a5c41d4341adbb4021686e5d8256', speed: 1 }, kokoro: 'bm_lewis', color: SKIN.stewie },
  },
  bed: 'familyguy', captions: 'none', sfx: 'some', you: true, owner: true, // "you" is one cartoon talking to another; with --owner they may say "Sam's week"
  effects: ['punch', 'freeze'], effectsMax: 3,
  label: 'The cutaway tag: the one word "cutaway" on the one beat that is the cutaway (see SHAPE), "" on every other beat.',
  sounds: { cutaway: { synth: 'anoisesrc=d=0.5:c=pink:r=48000:a=0.8,highpass=f=500,lowpass=f=7000,volume=3,afade=t=in:d=0.22:curve=exp,afade=t=out:st=0.22:d=0.28', secs: 0.5, vol: 0.7 } }, // the cutaway plays it by itself
  lint,
  dress,
  // The payoff clip plays on alone after the last line (outro). A cut-off line overlaps the next by `overlap` seconds. Captions sit low,
  // their bottom just above the speakers' heads. The speakers are drawn by dress, so a local picture the engine finds is parked off the frame.
  look: { ...VOICED, gap: 0.06, overlap: 0.04, outro: 2.6, caption: CAPTION, face: { height: 4, feet: -4000 } },
};

// node lib/genres/familyguy.mjs: the description check catches the old script and lets theories through.
if (import.meta.url === `file://${process.argv[1]}`) {
  const { deepEqual } = await import('node:assert/strict');
  const plan = says => ({ beats: says.map(say => ({ say, label: '' })) });
  deepEqual(lint(plan(['Peter, it starts in a kitchen.', 'Stewie, someone at the pool has a towel and—', 'Cleveland, look, they are up the ladder!'])).length, 3);
  deepEqual(lint(plan(['Cleveland, they\'re trainin\' to fight a lawnmower!', 'Peter, that is clearly a hostage negotiation.', 'They are mowing the lawn, you cretins.', 'Sam\'s camera roll, Peter, not yours!']), { owner: 'Sam' }), []);
  deepEqual(lint(plan(['Peter, it is a big coat, you ass.', 'Peter, they open a fridge to summon rain.'])).length, 0, 'clothes are the engine\'s check now');
  console.log('familyguy lint ok');
}
