// L. Reality show: a dry, sarcastic narrator voices the roll as an episode. It opens on a title card, the show's own logo
// ("PREVIOUSLY ON SAM'S WEEK") slammed in big over the dimmed first frame with a sting, then stills of what is coming flash by; each scene
// gets its day and time as a corner tag ("MONDAY, 10 PM", from the line) and each new cast member a slanted name strap with a role tag and
// a joke (the writer's label, "baker: third attempt tonight"); a chat becomes a drawn "SOMEONE GOT A TEXT" card, a notification with a ding and a
// reply being typed; white flashes and whooshes between scenes; the last line, "Coming up: ...", is cut off by the logo and a two-note
// sting, then the payoff plays out clean. All drawn here, nobody's real show.
import { VOICED, one } from '../looks.mjs';
import { text, createCanvas, loadImage, W, H, SAFE } from '../dress.mjs';
import { shareTime, clearOf, readTime } from '../text.mjs';

const PINK = '#ff2d87', GOLD = '#ffd23f', NIGHT = '#1d0730';
const GLOSS = ['#ffffff', '#fff1c2', '#ffc93c', '#ff8a1f']; // each line of the logo: white shine on top, gold to orange below
const OPEN = 0.95; // the shortest time the logo is up, at the top and at the sting
const SUB_BOTTOM = 1236, SUB_TOP = SUB_BOTTOM - 190; // subtitles sit low in the area the apps leave clear; straps go above them
const TAG = { x: SAFE.x0, y: SAFE.y0 + 10, size: 54 }; // the corner tag: PREVIOUSLY, the time of a scene, COMING UP
const eyesOf = f => [f.y + f.h * 0.18, f.y + f.h * 0.5]; // the eyes in a face box (brow to chin, grown upward for hair), as nature.mjs guesses
// A sentence that is only a time ("Monday, 10 pm.") becomes the scene's time tag in the corner, the show's own chyron, not a subtitle.
const STAMP = /^(?:(?:mon|tues|wednes|thurs|fri|satur|sun)day|today|tonight|yesterday)?[ ,]*(?:\d{1,2}(?::\d\d)?\s*[ap]\.?m\.?|midnight|noon)?\.*$/i;
const stampOf = p => (/\d|day\b|night|noon/i.test(p) && STAMP.test(p.trim()) ? p.trim().replace(/\.+$/, '') : '');

// A slanted bar with words on it, and a tab on its left edge: the show's corner tags and name straps.
function strap(str, { size = TAG.size, fill = PINK, color = '#ffffff', upper = true, tab = GOLD } = {}) {
  const t = text(str, { size, color, upper, spacing: upper ? 3 : 0, maxLines: 1, maxWidth: 700 });
  const h = Math.round(size * 1.5), lean = Math.round(h * 0.3), tw = tab ? Math.round(size * 0.3) : 0, w = t.width - 12 + size + lean + tw;
  const c = createCanvas(w, h), x = c.getContext('2d');
  const slab = (x0, x1, col) => { x.fillStyle = col; x.beginPath(); x.moveTo(x0 + lean, 0); x.lineTo(x1 + lean, 0); x.lineTo(x1, h); x.lineTo(x0, h); x.fill(); };
  slab(0, w - lean, fill);
  if (tab) slab(0, tw, tab);
  x.drawImage(t, Math.round((w + tw - t.width) / 2), Math.round((h - t.height) / 2));
  return c;
}

// The lower third for a new cast member: the role in bold caps on pink, the joke under it on white, stepped to the right.
function nameStrap(role, joke) {
  const a = strap(`the ${role}`, { size: 66 }), b = joke ? strap(joke, { size: 48, fill: '#ffffff', color: NIGHT, upper: false, tab: false }) : null;
  const c = createCanvas(Math.max(a.width, b ? b.width + 52 : 0), a.height + (b ? b.height - 2 : 0)), x = c.getContext('2d');
  if (b) x.drawImage(b, 52, a.height - 2);
  x.drawImage(a, 0, 0);
  return c;
}

// The show's logo: two lines of poster type, glossy, in a pink neon outline that glows, with an optional strap above.
// Returns the logo at rest and its entrance: it slams down from 1.28 times its size (whole from the first frame, so a thumbnail has it),
// then a light sweeps across the letters. Every frame is one size; the logo sits in its middle. z scales the whole logo.
function lockup(top, big, kicker = '', z = 1) {
  const st = { font: 'League Gothic', weight: '400', color: GLOSS, stroke: Math.round(6 * z), strokeColor: PINK, maxLines: 1 };
  const k = kicker ? strap(kicker, { size: Math.round(46 * z) }) : null;
  const a = text(top, { ...st, size: Math.round(140 * z), spacing: Math.round(6 * z), maxWidth: Math.min(880, 680 * z) }), b = text(big, { ...st, size: Math.round(250 * z), spacing: Math.round(8 * z), maxWidth: Math.min(880, 720 * z) });
  const ay = k ? k.height - Math.round(24 * z) : 0, by = ay + a.height - Math.round(86 * z);
  const gw = Math.max(a.width, b.width, k?.width ?? 0), glyphs = createCanvas(gw, by + b.height), g = glyphs.getContext('2d');
  g.drawImage(a, (gw - a.width) / 2, ay); g.drawImage(b, (gw - b.width) / 2, by);
  const shine = p => { // a slanted band of light across the letters only
    const c = createCanvas(glyphs.width, glyphs.height), x = c.getContext('2d'), cx = -160 * z + p * (gw + 320 * z);
    x.drawImage(glyphs, 0, 0);
    x.globalCompositeOperation = 'source-atop';
    const band = x.createLinearGradient(cx - 90 * z, 60 * z, cx + 90 * z, -20 * z);
    band.addColorStop(0, 'rgba(255,255,255,0)'); band.addColorStop(0.5, 'rgba(255,255,255,0.95)'); band.addColorStop(1, 'rgba(255,255,255,0)');
    x.fillStyle = band; x.fillRect(0, 0, c.width, c.height);
    return c;
  };
  const P = Math.round(44 * z), rw = gw + P * 2, rh = glyphs.height + P * 2, fw = Math.ceil(rw * 1.28 / 2) * 2, fh = Math.ceil(rh * 1.28 / 2) * 2;
  const pose = (s, p = null) => {
    const c = createCanvas(fw, fh), x = c.getContext('2d');
    x.translate(fw / 2, fh / 2); x.scale(s, s); x.translate(-rw / 2, -rh / 2);
    x.shadowColor = 'rgba(20,0,30,0.85)'; x.shadowBlur = 30 * z; x.shadowOffsetY = 10 * z; x.drawImage(glyphs, P, P);
    x.shadowOffsetY = 0; x.shadowColor = PINK; x.shadowBlur = 28 * z; x.drawImage(glyphs, P, P);
    x.shadowColor = 'transparent';
    if (p !== null) x.drawImage(shine(p), P, P);
    if (k) x.drawImage(k, P + (gw - k.width) / 2, P);
    return c;
  };
  const frames = [...[1.28, 1.1, 0.97, 1].map(s => pose(s)), ...Array.from({ length: 14 }, (_, i) => pose(1, i / 13)), pose(1)];
  return { frames, rest: frames.at(-1), w: fw, h: fh, top: (fh - rh) / 2 + P, height: rh - P * 2 };
}
const showName = owner => (owner ? `${owner.toUpperCase()}'S` : 'THIS');

// A white flash for a cut: up to white on the cut's frame and gone 0.2 s later.
const WHITE = [0.5, 1, 0.75, 0.5, 0.28, 0.1, 0];
let whites;
const flash = (t, sound) => {
  whites ??= WHITE.map(a => { const c = createCanvas(W, H), x = c.getContext('2d'); x.fillStyle = `rgba(255,255,255,${a})`; x.fillRect(0, 0, W, H); return c; });
  return { frames: whites, x: 0, y: 0, t0: Math.max(0, t - 1 / 30), t1: t + 0.25, ...(sound ? { sound } : {}) };
};

// The set dimmed to the show's night purple, darker at top and bottom: under the logo at the top and at the sting.
let dim;
const dimmer = () => {
  if (dim) return dim;
  dim = createCanvas(W, H); const x = dim.getContext('2d'), g = x.createLinearGradient(0, 0, 0, H);
  g.addColorStop(0, 'rgba(29,7,48,0.85)'); g.addColorStop(0.5, 'rgba(29,7,48,0.5)'); g.addColorStop(1, 'rgba(29,7,48,0.85)');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  return dim;
};

// A still of a shot to come, graded like the show, for the "previously on" flashes. The frames ingest grabbed are used;
// a selfie clip whose frames were flipped for the describer is flipped back, so it matches the reel.
async function freezeFrame(s) {
  const it = s.item, want = s.start + Math.min(s.dur / 2, 1.2);
  const f = it.frames.reduce((a, b) => (Math.abs(b.t - want) < Math.abs(a.t - want) ? b : a));
  const img = await loadImage(f.file), c = createCanvas(W, H), x = c.getContext('2d');
  const k = Math.max(W / img.width, H / img.height) * 1.04;
  x.filter = 'saturate(1.45) contrast(1.12) sepia(0.12)';
  if (it.mirrored) { x.translate(W, 0); x.scale(-1, 1); }
  x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
  return c;
}

// The text that came in, as a phone notification of our own drawing: a gradient icon with a speech bubble, "A FRIEND", "now", the words.
function notification(msg) {
  const w = 760, body = text(msg, { size: 62, color: '#1b1b22', maxWidth: w - 80, maxLines: 3 }), h = 128 + body.height;
  const c = createCanvas(w, h), x = c.getContext('2d');
  x.fillStyle = 'rgba(255,255,255,0.97)'; x.beginPath(); x.roundRect(0, 0, w, h, 44); x.fill();
  const ig = x.createLinearGradient(36, 30, 108, 102); ig.addColorStop(0, GOLD); ig.addColorStop(1, PINK);
  x.fillStyle = ig; x.beginPath(); x.roundRect(36, 30, 72, 72, 18); x.fill();
  x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(72, 63, 23, 17, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.moveTo(57, 71); x.lineTo(50, 88); x.lineTo(70, 77); x.fill();
  x.drawImage(text('A FRIEND', { size: 38, color: '#1b1b22', spacing: 2 }), 124, 26);
  const now = text('now', { size: 32, color: '#8a8a96' });
  x.drawImage(now, w - 32 - now.width, 30);
  x.drawImage(body, 36, 114);
  return c;
}

// The reply being typed under the text: a pink bubble whose three dots light up in turn, 0.15 s each, over and over.
function typing() {
  const w = 200, h = 104;
  return [0, 1, 2].flatMap(on => {
    const c = createCanvas(w, h), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, w, h);
    g.addColorStop(0, PINK); g.addColorStop(1, '#c2187a');
    x.fillStyle = g; x.beginPath(); x.roundRect(0, 0, w, h, 52); x.fill();
    for (let d = 0; d < 3; d++) { x.fillStyle = d === on ? '#ffffff' : 'rgba(255,255,255,0.45)'; x.beginPath(); x.arc(56 + d * 44, h / 2 - (d === on ? 6 : 0), 15, 0, Math.PI * 2); x.fill(); }
    return Array(5).fill(c);
  });
}

// The card a chat becomes: the show's set, a purple glow with light rays. "SOMEONE GOT A TEXT" slams in over it from dress, in the logo's
// lettering, and the notification drops in with the ding.
function drawCard() {
  const c = createCanvas(W, H), x = c.getContext('2d');
  const g = x.createRadialGradient(W / 2, 820, 40, W / 2, 820, 1300);
  g.addColorStop(0, '#9a2290'); g.addColorStop(0.45, '#3d0d57'); g.addColorStop(1, '#0b0313');
  x.fillStyle = g; x.fillRect(0, 0, W, H);
  x.save(); x.translate(W / 2, 820);
  for (let k = 0; k < 18; k++) { x.rotate(Math.PI / 9); x.fillStyle = k % 2 ? 'rgba(255,255,255,0.05)' : 'rgba(255,45,135,0.08)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(-110, -1700); x.lineTo(110, -1700); x.fill(); }
  x.restore();
  return c;
}

// Layers for the finished timeline (README, "Genre files").
async function dress({ total, shots, lines, owner }) {
  const out = [], over = [];
  const ends = b => Math.max(...shots.filter(s => s.b === b).map(s => s.t0 + s.dur));
  const first = s => shots.find(x => x.b === s.b) === s;
  const last = shots.at(-1), hookEnd = ends(0);
  const payLine = last.b > 0 ? lines.find(l => l.b === last.b) : null;
  const sting = Math.max(hookEnd, Math.min(total - 1.2, payLine ? payLine.t1 - 0.04 : total - 1.6)); // the logo cuts the last line off
  const hook = shots[0];
  // The faces on screen from reel second a to b (a photo's are there all along; a clip's carry the second they were seen at).
  const facesAt = (a, b) => shots.filter(s => s.t0 < b && s.t0 + s.dur > a).flatMap(s => (s.faces ?? []).filter(f => f.t == null || (f.t >= s.start + a - s.t0 - 0.3 && f.t <= s.start + b - s.t0 + 0.3)));

  // Previously on: stills of two or three shots to come flash by at the end of the cold open, half a second each, each on a white flash
  // and a whoosh, and the episode starts on the next one (never the payoff, never a chat, never a picture with names in
  // it: these stills are the describer's frames, not the blurred cut).
  const seen = new Set([hook.item?.id, last.item?.id]);
  const pool = shots.filter(s => s.b > 0 && s.kind !== 'card' && s.item?.frames?.length && !['screenshot', 'meme'].includes(s.item.desc?.kind) && !s.item.desc?.said_in_chat?.length && !s.item.desc?.redact?.length && !seen.has(s.item.id) && seen.add(s.item.id));
  const n = Math.min(3, pool.length, Math.max(0, Math.floor((hookEnd - OPEN) / 0.4))), d = n ? Math.min(0.55, (hookEnd - OPEN) / n) : 0;
  for (let k = 0; k < n; k++) {
    const s = pool[n > 1 ? Math.round((k * (pool.length - 1)) / (n - 1)) : 0], t0 = hookEnd - (n - k) * d;
    out.push({ image: await freezeFrame(s), x: 0, y: 0, t0, t1: t0 + d }, flash(t0, 'whoosh'));
  }

  // The top is a title card: on the first frame the picture dims and the logo slams in big with the sting, for about a second and
  // a quarter (a selfie's face fills the frame, so there is no room beside it); then the cold open plays under the PREVIOUSLY tag.
  const logoEnd = Math.min(n ? hookEnd - n * d : hookEnd, Math.max(OPEN, 1.3));
  const logo = lockup(showName(owner), 'WEEK', 'previously on', 1.25);
  over.push({ image: dimmer(), x: 0, y: 0, t0: 0, t1: logoEnd, exit: 'fade' },
    { frames: logo.frames, x: (W - logo.w) / 2, y: (SAFE.y0 + SAFE.y1 - logo.height) / 2 - 60 - logo.top, t0: 0, t1: logoEnd, exit: 'fade', sound: 'sting' });
  if (hookEnd - logoEnd > 0.4) out.push({ image: strap('previously'), x: TAG.x, y: TAG.y, t0: logoEnd, t1: hookEnd, enter: 'slide', from: 'left' });

  // Every new scene comes in on a white flash and a whoosh. A text comes in on a ding instead: "SOMEONE GOT A TEXT" slams in, the
  // notification drops from the top, and once the narrator has read it a reply starts being typed under it.
  for (const s of shots.filter(x => x.b > 0 && first(x))) {
    out.push(flash(s.t0, s.kind === 'card' ? null : 'whoosh'));
    if (s.kind !== 'card') continue;
    const head = lockup('SOMEONE', 'GOT A TEXT', '', 1.1), end = s.t0 + s.dur; // never the owner's name: that would cast them as a person on screen
    out.push({ frames: head.frames, x: (W - head.w) / 2, y: 330 - head.top, t0: s.t0, t1: end });
    const msg = s.card?.text?.replace(/^["“]+|["”]+$/g, '').trim(); // the writer quotes the chat line
    if (!msg) continue;
    const note = notification(msg), ny = 330 + head.height + 110, dots = typing();
    out.push({ image: note, x: (W - note.width) / 2, y: ny, t0: s.t0 + 0.05, t1: end, enter: 'slide', from: 'top' },
      { image: createCanvas(2, 2), x: 0, y: 0, t0: s.t0 + 0.15, t1: s.t0 + 0.2, sound: 'ding' },
      { frames: dots, loop: true, x: SAFE.x1 - dots[0].width, y: ny + note.height + 44, t0: s.t0 + Math.min(1.8, s.dur * 0.6), t1: end });
  }

  // Subtitles, low: whole sentences, one or two lines, all of a line in one place, stepping above a face they would cover (and the mouth
  // under it) when there is room. Not for the title line or the text (both are on screen already). A time is the scene's corner tag instead.
  const subs = [];
  for (const l of lines) {
    if (l.b === 0 || shots.find(s => s.b === l.b)?.kind === 'card') continue;
    const said = [];
    for (const p of shareTime(l.text.match(/[^.!?]+[.!?]*/g)?.map(p => p.trim()).filter(Boolean) ?? [], l.t0, l.t1 - l.t0, 0.8)) {
      const s = shots.find(x => x.b === l.b), when = stampOf(p.text);
      if (when && l.b !== last.b && s) { out.push({ image: strap(when, { fill: GOLD, color: NIGHT, tab: PINK }), x: TAG.x, y: TAG.y, t0: s.t0 + 0.15, t1: Math.min(ends(l.b) - 0.05, sting), enter: 'slide', from: 'left', exit: 'fade' }); continue; }
      if (p.t0 < sting) said.push({ image: text(p.text, { size: 58, maxWidth: 780, maxLines: 2, plate: 'rgba(29,7,48,0.7)', pad: 12 }), t0: p.t0, t1: Math.min(p.t1, sting) });
    }
    if (!said.length) continue;
    const h = Math.max(...said.map(u => u.image.height));
    const top = clearOf(SUB_BOTTOM - h, h, facesAt(said[0].t0, said.at(-1).t1).map(f => ({ ...f, h: f.h * 1.15 })), { ...SAFE, y0: TAG.y + TAG.size * 1.5 + 24 });
    for (const u of said) subs.push({ ...u, x: Math.round((W - u.image.width) / 2), y: top + h - u.image.height, w: u.image.width, h: u.image.height });
  }
  over.push(...subs.map(({ w, h, ...l }) => l));

  // A name strap on the first shot of each new cast member the writer labelled ("baker: third attempt tonight"), just above the subtitles
  // (never on them); when that would cross a face's eyes it goes above the faces if there is room.
  for (const s of shots.filter(x => x.b > 0 && x.kind !== 'card' && x.beat?.label && first(x)).slice(0, 3)) {
    // Up for its reading time (readTime, pacing.md); with no room for the joke the role alone, with no room for that none.
    const [role, ...rest] = s.beat.label.split(':'), t0 = s.t0 + 0.5, room = Math.min(ends(s.b) - 0.1, sting) - t0; // after the time tag
    const joke = readTime(`THE ${role.trim().toUpperCase()} ${rest.join(':').trim()}`) <= room ? rest.join(':').trim() : '';
    const need = readTime(`THE ${role.trim().toUpperCase()} ${joke}`), t1 = t0 + Math.min(room, Math.max(need, 2.8));
    if (need > room) continue;
    const image = nameStrap(role.trim(), joke), ih = image.height;
    const near = subs.filter(u => u.t0 < t1 && u.t1 > t0), faces = facesAt(t0, t1);
    let y = clearOf(Math.min(SUB_TOP, ...near.filter(u => u.y > H / 2).map(u => u.y)) - 16 - ih, ih, near, { ...SAFE, y0: 420 });
    const up = Math.min(...faces.map(f => f.y)) - 24 - ih;
    if (faces.map(eyesOf).some(([a, b]) => y < b && y + ih > a) && up >= 420 && !near.some(u => up < u.y + u.h && up + ih > u.y)) y = up;
    out.push({ image, x: SAFE.x0, y, t0, t1, enter: 'slide', from: 'left', exit: 'fade' });
  }
  if (last.b > 0) out.push({ image: strap('coming up'), x: TAG.x, y: TAG.y, t0: last.t0 + 0.2, t1: sting, enter: 'slide', from: 'left' });

  // "Coming up: ..." is cut off by a white flash, the set dimming and the logo slamming in again on the sting, big, for under a second;
  // then the payoff plays out to the end with nothing over it (a face that lunges at the lens is the last thing seen).
  if (last.b > 0) {
    const end = lockup(showName(owner), 'WEEK', '', 1.4), t1 = Math.min(total, sting + OPEN);
    over.push(flash(sting), { image: dimmer(), x: 0, y: 0, t0: sting, t1, exit: 'fade' }, { frames: end.frames, x: (W - end.w) / 2, y: (SAFE.y0 + SAFE.y1 - end.height) / 2 - 60 - end.top, t0: sting, t1, exit: 'fade', sound: 'sting', read: 'chrome' }); // the logo again: seen, not read
  }
  return [...out, ...over.map(l => ({ ...l, over: true }))];
}

export default {
  name: 'Reality show',
  outline: `STYLE: REALITY SHOW

An upbeat teen-sitcom "previously on": a bright announcer with a smile in the voice catches the viewer up on this week so the last scene makes sense. The hype is in the voice and the music, not the words.

- The hook: say exactly "Previously, on <Name>'s week..." with the name THE OWNER gives, or "Previously, on This Week..." when none is named, and nothing else, over the payoff's wind-up.
- Then two or three recap beats from the spine, in time order, each one plain sentence of four to nine words that carries the one word the payoff will pick up. The first may open on its day and time ("Monday, 10 pm."), which becomes the scene's time tag; after that, the gap from the beat before.
- A chat that doubts what the payoff shows is the drama. It goes on a card beat right before the payoff: card {kind: "text", text: the doubting line copied exactly, in quotation marks}, shots [], and say reads it aloud: who wrote it and when, then the line itself in quotation marks ("The next morning, a friend writes: <the line>").
- The payoff: "Coming up:" and at most four more words, cut off by the show's sting, so it ends on a dash. It names what is coming, never how it ends. Start about two and a half seconds before the moment. No effects.
- The set-up's funniest face (scored 3 or more) may get a freeze at -1. One freeze and one punch at most.
- Often the payoff is the only joke. After a chat, the payoff answers it with a word from the chat.

From other rolls, never reuse: "The dog gets one bath a week." "Coming up: bath number two—"`,
  label: `The name strap, on the beat where the main character first appears: the plain role their action gives them ("the baker"), at most three words, no joke. One in the reel at most, never on the hook, the payoff or a card; "" on every other beat. Never a name, a look, clothes, a face or a filter.`,
  subs: one('previously', 'Previously on over the wind-up, two or three plain recap beats from the spine, the chat as a text card, and a turn cut off by the sting on the payoff.'),
  target: { thin: 13, short: 18, full: 21 }, beats: { thin: [3, 4], short: [4, 5], full: [5, 6] },
  words: { thin: 18, short: 22, full: 26 }, lineMax: 9,
  // Fish Audio: a dry Scottish narrator, and a plain generic one for --safe-voices. Without a Fish key the free local voice stands in.
  voice: { voice: 'bm_lewis', speed: 1, age: 0.97, fish: { id: 'ac9ca52238b042d9a2d4f17026b1c3a6', speed: 0.95 }, safeFish: { id: 'beb44e5fac1e4b33a15dfcdcc2a9421d', speed: 0.95 } },
  bed: 'oneline', captions: 'none', owner: true, // may say "Previously, on Sam's week"
  effects: ['freeze', 'punch'], effectsMax: 4,
  cards: { text: 'a chat line (from said_in_chat) that doubts what the payoff shows, copied exactly inside quotation marks; the narrator reads it after a short lead-in. At most one.' }, cardMax: 1,
  drawCard, dress,
  // made once into assets/genres/reality/<name>.wav by ffmpeg
  sounds: {
    whoosh: { synth: 'anoisesrc=c=pink:r=48000:a=1,highpass=f=500,lowpass=f=6000,volume=2.5,afade=t=in:d=0.13:curve=exp,afade=t=out:st=0.13:d=0.27:curve=exp', secs: 0.4, vol: 0.4 },
    ding: { synth: "aevalsrc='0.55*sin(2*PI*1760*t)*exp(-7*t)+0.25*sin(2*PI*3520*t)*exp(-11*t)+0.45*gte(t,0.12)*sin(2*PI*2349*(t-0.12))*exp(-6*(t-0.12))':s=48000", secs: 0.9, vol: 0.7 },
    sting: { synth: "aevalsrc='0.4*(lt(t,0.17)*exp(-5*t)*(sin(2*PI*98*t)+0.6*sin(2*PI*196*t)+0.35*sin(2*PI*294*t)+0.2*sin(2*PI*392*t))+gte(t,0.21)*exp(-2.4*(t-0.21))*(sin(2*PI*92.5*t)+0.6*sin(2*PI*185*t)+0.35*sin(2*PI*277.5*t)+0.2*sin(2*PI*370*t)+0.15*sin(2*PI*740*t)))':s=48000", secs: 1.4, vol: 0.6 },
  },
  look: {
    ...VOICED, lead: 0.55, gap: 0.36, outro: 2.6, subtitles: false, // outro: the payoff plays out after the sting clipVol: 0.16, bedVol: 0.3,
    freeze: { hold: 0.7, grey: false }, punch: { zoom: 0.22 },
    // warm, punchy, over-saturated, soft corners
    grade: { saturation: 1.4, contrast: 1.1, brightness: 0.01, vignette: 'PI/5', filter: 'colorbalance=rs=0.05:bs=-0.06:rm=0.05:gm=0.01:bm=-0.05:rh=0.03:bh=-0.03' },
  },
};
