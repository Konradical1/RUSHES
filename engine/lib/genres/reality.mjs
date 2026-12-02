// L. Reality show: an upbeat "previously on". A bright announcer catches the viewer up on the week, in order, so the last scene makes
// sense. The show's title grows in over a blurred still of the cold open with a sting; each recap scene gets its day and hour in the
// corner (the item's own timestamp) or, once, a pink strap with the role of the person the story follows; a doubting text is a
// notification card the narrator reads out in full; "But then..." over the payoff's wind-up is cut off by the sting and the title again,
// then the payoff plays clean. Flat slabs, one hard shadow, Lilita One for the show's own type. Our own drawing, nobody's real show.
// Research: scratchpad genre-reality.md (concept, cards, sounds, punch list) and decisions.md (one story, reading time, one lead at a time).
import { VOICED } from '../looks.mjs';
import { text, plate, panel, createCanvas, loadImage, W, H, SAFE, FPS, OUT } from '../dress.mjs';
import { shareTime, clearOf, readTime, glanceable } from '../text.mjs';

const PINK = '#FF2D87', YELLOW = '#FFE14D', INK = '#14061F';
const SHOW = { font: 'Lilita One', weight: '400', color: '#ffffff' }; // the show's own type: the title, the text header, the strap
const SUB_BOTTOM = 1236, MID = 760; // subtitles sit on the bottom of the area the apps leave clear; titles centre on the middle band
const DAY = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const ANIMAL = /\b(?:dogs?|cats?|pupp(?:y|ies)|kittens?|birds?|horses?|rabbits?|hamsters?|pets?|animals?)\b/i;
const ENERGETIC = '802e3bc2b27e49c2995d23ef70e6ac89'; // Fish "Energetic Male": a generic American promo voice (decision 16)

// The day and hour an item was taken, the way the writer is told it (hourOf in ai.mjs: 9:51 pm is 10 PM): "MONDAY · 10 PM".
function whenTag(taken) {
  if (!taken) return '';
  const h = (Number(taken.slice(11, 13)) + (Number(taken.slice(14, 16)) >= 45)) % 24;
  return `${DAY[new Date(taken).getDay()]} · ${h === 0 ? 'MIDNIGHT' : h === 12 ? 'NOON' : `${h % 12} ${h < 12 ? 'AM' : 'PM'}`}`;
}

// The rows a canvas has ink on, so display type stacks by its letters and not by its line boxes.
function rows(c) {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, on = y => { for (let i = y * c.width * 4 + 3, e = i + c.width * 4; i < e; i += 4) if (d[i] > 8) return true; return false; };
  let a = 0, b = c.height - 1;
  while (a < b && !on(a)) a++;
  while (b > a && !on(b)) b--;
  return [a, b + 1];
}
const stack = (parts, gaps) => { // centred, each part's ink `gap` px under the one before
  let y = 0;
  const at = parts.map((p, k) => { const [a, b] = rows(p), top = y - a; y = top + b + (gaps[k] ?? 0); return top; });
  const c = createCanvas(Math.max(...parts.map(p => p.width)), y - (gaps[parts.length - 1] ?? 0)), x = c.getContext('2d');
  parts.forEach((p, k) => x.drawImage(p, Math.round((c.width - p.width) / 2), at[k]));
  return c;
};

// The show's display type: white, one ink outline, one hard pink shadow straight down, no blur (genre-reality.md 7.1).
const display = size => ({ ...SHOW, size, upper: true, outline: 0.09, outlineColor: INK, drop: { x: 0, y: Math.round(size * 0.07), blur: 0, color: PINK }, maxWidth: 720, maxLines: 1 }); // 720 + the outline stays in the safe 760
// The title: an optional kicker on a flat yellow slab, the owner's name, WEEK (150 and 200 on the type scale, inside the safe width).
function title(owner, kicker = '') {
  const k = kicker && plate(kicker, { size: 48, color: INK, tracking: 0.08, upper: true }, { fill: YELLOW });
  return stack([k, text(owner ? `${owner}'s` : 'this', display(150)), text('week', display(200))].filter(Boolean), k ? [16, 8] : [8]);
}
// Grows from 90 % to its size over 10 frames (OUT), whole from the first frame, so the reel's first frame (its thumbnail) has it.
const grow = img => Array.from({ length: 11 }, (_, k) => {
  const s = 0.9 + 0.1 * OUT(k / 10), c = createCanvas(img.width, img.height), x = c.getContext('2d');
  x.translate(img.width / 2, img.height / 2); x.scale(s, s); x.drawImage(img, -img.width / 2, -img.height / 2);
  return c;
});

// Shot s's picture near its second `at`, blurred and darkened, full frame: under the title and the text card, so no title ever sits on
// a face. Never a screenshot, a meme or a censored picture (flat ink instead). A selfie whose frames were flipped for the describer is
// flipped back, so it matches the reel.
async function backdrop(s, at) {
  const c = panel({ w: W, h: H, color: INK }), it = s?.item, fs = it?.frames;
  if (!fs?.length || ['screenshot', 'meme'].includes(it.desc?.kind) || it.desc?.censor?.length) return c;
  const f = fs.reduce((a, b) => (Math.abs(b.t - at) < Math.abs(a.t - at) ? b : a)), img = await loadImage(f.file), x = c.getContext('2d');
  const k = Math.max(W / img.width, H / img.height) * 1.12;
  x.filter = 'blur(28px) brightness(0.55)';
  if (it.mirrored) { x.translate(W, 0); x.scale(-1, 1); }
  x.drawImage(img, (W - img.width * k) / 2, (H - img.height * k) / 2, img.width * k, img.height * k);
  return c;
}

// The text that came in, as a phone notification of our own drawing, the safe area's width: a flat pink app square, "A FRIEND", the
// words in 64 px, left-aligned like a real one (text() centres its lines, so its lines, as it broke them, are drawn here one by one).
function notification(msg) {
  const w = SAFE.x1 - SAFE.x0, pad = 40, body = text(msg, { size: 64, color: INK, maxWidth: w - pad * 2, maxLines: 3 }), from = text('a friend', { size: 36, color: 'rgba(20,6,31,0.6)', tracking: 0.08, upper: true });
  const lh = Math.round(body.size * 1.2), c = createCanvas(w, 36 + 68 + 16 + lh * body.lines + 40), x = c.getContext('2d');
  x.fillStyle = '#ffffff'; x.beginPath(); x.roundRect(0, 0, w, c.height, 16); x.fill();
  x.fillStyle = PINK; x.beginPath(); x.roundRect(pad, 36, 68, 68, 15); x.fill();
  x.fillStyle = '#ffffff'; x.beginPath(); x.ellipse(pad + 34, 68, 21, 16, 0, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.moveTo(pad + 19, 76); x.lineTo(pad + 13, 92); x.lineTo(pad + 32, 81); x.fill();
  x.drawImage(from, pad + 90 - from.margin, 70 - from.height / 2);
  x.font = `700 ${body.size}px "TikTok Sans", "Helvetica Neue", Arial, sans-serif`; x.fillStyle = INK; x.textBaseline = 'middle';
  body.says.forEach((l, k) => x.fillText(l, pad, 36 + 68 + 16 + lh * k + lh / 2)); // says: one entry a line (text() draws each once)
  return c;
}

// The name strap: the role alone, Lilita One on a flat pink slab. Two parts: the slab wipes in, the word rises into it 3 frames later.
function strap(role) {
  const word = text(role, { ...SHOW, size: 64, upper: true, tracking: 0.03, maxWidth: 700, maxLines: 1 }), [a, b] = rows(word), px = 32, py = 24;
  return { slab: panel({ w: word.width - word.margin * 2 + px * 2, h: b - a + py * 2, color: PINK }), word, dx: px - word.margin, dy: py - a };
}

// A subtitle: 48 px on a plate that (the words plus 30 px) stays inside the safe width. Two lines break by meaning (design.md 2.3): at
// the first comma when each half fits a line, else with no short word left at the end of the first ("later, the / filter"). text()
// balances by width alone, so such a pair is drawn here line by line, the way text() lays out its own (its `says` holds its lines).
const SUB = { size: 48, maxWidth: SAFE.x1 - SAFE.x0 - 30, maxLines: 2, plate: 'rgba(20,6,31,0.72)', pad: 12 };
function subtitle(str) {
  const c = text(str, SUB);
  if (c.lines !== 2 || c.size !== SUB.size) return c;
  const comma = str.match(/^([^,]{10,},) (.+)$/), [a, b] = c.says, short = a.match(/^(.+) (a|an|the|to|of|in|on|at|for|with|and|or|my|our|their|his|her|its)$/i);
  for (const two of [comma && [comma[1], comma[2]], short && [short[1], `${short[2]} ${b}`]]) {
    const ls = two?.map(l => text(l, { size: SUB.size, maxWidth: 1e5, maxLines: 1 }));
    if (!ls || ls.some(l => l.width - l.margin * 2 > SUB.maxWidth)) continue;
    const w = Math.max(...ls.map(l => l.width - l.margin * 2)) + c.margin * 2, lh = Math.round(SUB.size * 1.2), out = createCanvas(w + (w % 2), c.height), x = out.getContext('2d');
    x.fillStyle = SUB.plate; x.beginPath(); x.roundRect(c.margin / 2, c.margin / 2, out.width - c.margin, out.height - c.margin, 22); x.fill();
    ls.forEach((l, k) => x.drawImage(l, Math.round((out.width - l.width) / 2), c.margin + lh * k - l.margin));
    return Object.assign(out, { size: c.size, margin: c.margin, lines: 2 });
  }
  return c;
}

// The corner tag: the scene's day and hour, white tracked capitals on an ink slab with a pink bar. Read as "MONDAY 10 PM" (the dot is
// punctuation), which is short enough to glance at.
const cornerTag = when => Object.assign(plate(when, { size: 36, tracking: 0.1, color: '#ffffff' }, { fill: 'rgba(20,6,31,0.88)', tab: PINK, tabW: 10 }), { says: [when.replace(' · ', ' ')] });

// Layers for the finished timeline (README, "Genre files").
async function dress({ total, shots, lines, owner, plan }) {
  const out = [], starts = [], last = shots.at(-1), hook = shots[0], n = last.b;
  // One lead at a time (decision 11): a graphic starts 6 frames or more after every unrelated entrance already placed, and none of
  // those starts while its own `len` frames of entrance still play.
  const free = (t, len = 6) => { let f = Math.round(t * FPS); while (starts.some(g => g > f - 6 && g < f + len)) f++; return f / FPS; };
  const take = t => starts.push(Math.round(t * FPS));
  const ends = b => Math.max(...shots.filter(s => s.b === b).map(s => s.t0 + s.dur));
  // The faces on screen from reel second a to b, as the band from the brows to the chin that no text may cross (design.md 2.1).
  const nogo = (a, b) => shots.filter(s => s.t0 < b && s.t0 + s.dur > a).flatMap(s => (s.faces ?? []).filter(f => f.t == null || (f.t >= s.start + a - s.t0 - 0.3 && f.t <= s.start + b - s.t0 + 0.3)).map(f => ({ ...f, y: f.y + f.h * 0.3, h: f.h * 0.7 })));
  const hits = (x, y, w, h, fs) => fs.some(f => x < f.x + f.w && x + w > f.x && y < f.y + f.h && y + h > f.y);
  // The payoff's line ("But then...") runs into the title coming in again with the sting, and the payoff plays clean for 2 s after it.
  // An ellipsis, not a dash: a dash makes voice.mjs clip the line's end, and two words in 0.4 s break the speed cap (T9).
  const payLine = n > 0 ? lines.findLast(l => l.b === n) : null;
  const sting = n > 0 ? Math.max(last.t0 + 0.3, Math.min(total - 2.8, payLine ? payLine.t1 - 0.04 : last.t0 + 0.6)) : null;

  // Subtitles: whole sentences, one or two lines, low; up a little only when they would cross a face. Not under the title (it says the
  // line) or a card (it shows the words).
  const subs = [];
  for (const l of lines) {
    if (l.b === 0 || shots.find(s => s.b === l.b)?.kind === 'card') continue;
    const t1 = l.b === n && sting != null ? Math.min(l.t1, sting) : l.t1;
    const said = shareTime(l.text.match(/[^.!?]+[.!?]*/g)?.map(p => p.trim()).filter(Boolean) ?? [], l.t0, t1 - l.t0, 1).map(p => ({ ...p, image: subtitle(p.text) }));
    if (!said.length) continue;
    const h = Math.max(...said.map(u => u.image.height)), top = clearOf(SUB_BOTTOM - h, h, nogo(l.t0, t1), { ...SAFE, y0: 470 });
    said.forEach((u, k) => {
      subs.push({ image: u.image, x: Math.round((W - u.image.width) / 2), y: top + h - u.image.height, t0: u.t0, t1: u.t1, enter: k ? 'cut' : 'fade', ...(k < said.length - 1 ? { exit: 'cut' } : {}), name: `subtitle "${u.text}"` });
      take(u.t0);
    });
  }

  // The text card: the scene we were in, blurred like a lock screen, and the notification drops in with a ding 3 frames after the cut.
  // The narrator reads it all out, so the card is up for the whole line (the timeline holds it). Its words are timed once, as the
  // card's own text, so the drawing does not count them again.
  const cards = [];
  for (const s of shots.filter(x => x.kind === 'card' && x.card?.kind && x.card.kind !== 'chat')) {
    const end = s.t0 + s.dur, group = `text card ${s.b}`, before = shots.findLast(x => x.t0 < s.t0 && x.kind !== 'card');
    const msg = s.card.text?.replace(/^["“]+|["”]+$/g, '').trim();
    cards.push({ image: await backdrop(before, before ? before.start + before.dur : 0), x: 0, y: 0, t0: s.t0, t1: end, group, name: 'text card' });
    if (msg) { const note = Object.assign(notification(msg), { says: [] }); cards.push({ image: note, x: Math.round((W - note.width) / 2), y: Math.round(MID - 60 - note.height / 2), t0: s.t0 + 3 / FPS, t1: end, enter: { kind: 'rise', from: 'top', dist: 48, frames: 8 }, sound: 'ding', soundAt: 5, group, name: 'notification' }); }
    take(s.t0);
  }
  if (sting != null) take(sting);

  // Each recap scene gets one thing besides its subtitle: the strap, once, where the person the story follows first appears (the
  // writer's label, the role alone), or else the day and hour it was taken in the corner. Never both with a subtitle: that is three
  // things to read over a voice. A montage, a card, the cold open and the payoff get neither.
  let strapped = false;
  for (let b = 1; b < n; b++) {
    const mine = shots.filter(s => s.b === b), s = mine[0];
    if (!s || s.kind === 'card' || s.beat?.role === 'montage' || new Set(mine.map(x => x.item?.id)).size > 1) continue;
    const end = ends(b), role = !strapped && s.beat?.label?.trim().toUpperCase();
    if (role && glanceable(role)) {
      const t0 = free(s.t0 + 0.25, 10), t1 = end - 0.2, st = strap(role), w = st.slab.width, h = st.slab.height; // slab 8 frames, word 3 + 7
      const under = subs.filter(u => u.t0 < t1 && u.t1 > t0), bottom = Math.min(SUB_BOTTOM, ...under.map(u => u.y)) - 24, fs = nogo(t0, t1);
      const y = clearOf(bottom - h, h, fs, { ...SAFE, y0: 470, y1: bottom });
      if (t1 - t0 - 3 / FPS >= readTime(role) && !hits(SAFE.x0, y, w, h, fs)) { // the word is up 3 frames less than its slab
        const leave = { kind: 'slide', from: 'left', dist: 12, frames: 6 };
        out.push({ image: st.slab, x: SAFE.x0, y, t0, t1, enter: 'wipe', exit: leave, sound: 'tick', group: `strap ${b}`, name: 'strap' },
          { image: st.word, x: SAFE.x0 + st.dx, y: y + st.dy, t0: t0 + 3 / FPS, t1, enter: 'rise', exit: leave, group: `strap ${b}`, name: `strap "${role}"` });
        take(t0); strapped = true; continue;
      }
    }
    const when = whenTag(s.item?.taken), tag = when && cornerTag(when);
    if (!tag || lines.some(l => l.b === b && l.text.toUpperCase().includes(when.split(' ')[0]))) continue; // the line already says the day
    const t0 = free(s.t0), fs = nogo(t0, end), x = [SAFE.x0, SAFE.x1 - tag.width].find(x => !hits(x, SAFE.y0, tag.width, tag.height, fs));
    if (x == null || end - t0 < readTime(tag.says[0])) continue;
    out.push({ image: tag, x, y: SAFE.y0, t0, t1: end, enter: { kind: 'wipe', frames: 6 }, sound: 'tick', name: `time tag "${when}"` }); // a chip: 6 frames, done before the next start
    take(t0);
  }

  // The cold open is the show's title over a blurred still of it, with the sting; it leaves growing a little as it fades, on the cut.
  // At the payoff the title comes in again, smaller words and no kicker, for 0.8 s (seen, not read: it was read at the top).
  const tonight = plan?.sub === 'tonight', open = title(owner, tonight ? 'tonight on' : 'previously on'), hookEnd = ends(0);
  const leave = { kind: 'zoom', scale: 1.04, frames: 6 };
  const top = [{ image: await backdrop(hook, hook.start + 0.2), x: 0, y: 0, t0: 0, t1: hookEnd, name: 'title backdrop' },
    { frames: grow(open), x: Math.round((W - open.width) / 2), y: Math.round(MID - open.height / 2), t0: 0, t1: hookEnd, exit: leave, sound: 'sting', name: 'title' }];
  const again = [];
  if (sting != null) {
    const t1 = Math.min(total, sting + 0.8), logo = title(owner);
    again.push({ image: await backdrop(last, last.start + sting - last.t0), x: 0, y: 0, t0: sting, t1, group: 'sting', name: 'sting backdrop' },
      { frames: grow(logo), x: Math.round((W - logo.width) / 2), y: Math.round(MID - logo.height / 2), t0: sting, t1, exit: leave, sound: 'sting', read: 'chrome', group: 'sting', name: 'sting title' });
  }
  return [...cards, ...out, ...subs, ...top, ...again];
}

// A recap needs a few moments, someone in them, and time passing between them (genre-reality.md 8). A roll that is one scene, has
// nobody in it or has too little gets the plainer "tonight" episode instead of a recap of a week that did not happen.
function fits(usable) {
  const cast = usable.filter(i => !['screenshot', 'meme'].includes(i.desc?.kind) && (i.desc?.people_count > 0 || ANIMAL.test(i.desc?.main_subject ?? '')));
  const hours = usable.filter(i => i.taken).map(i => Date.parse(i.taken) / 36e5), span = hours.length > 1 ? Math.max(...hours) - Math.min(...hours) : 0;
  const why = usable.length < 3 ? `${usable.length} usable items, and a recap needs 3`
    : !cast.length ? 'nobody is in it, and a recap needs someone doing something'
    : span < 2 ? 'it all happens within two hours, so there is no earlier to recap' : '';
  return why ? { ok: false, why, sub: 'tonight' } : { ok: true, why: `${cast.length} items with someone in them, over ${Math.round(span)} hours`, sub: 'previously' };
}

export default {
  name: 'Reality show',
  outline: `STYLE: REALITY SHOW

An upbeat teen-show "previously on": a bright announcer with a smile in his voice catches the viewer up on the week, like a friend who was there, in plain words. The hype is in the voice and the music, never in the words.

- The hook: say exactly: "Previously, on <Name>'s week..." with the name THE OWNER gives ("this week" without one), and nothing else.
- The recap: one or two beats from earlier in the week that lead to the last scene, in time order, one plain sentence each about what was done. Anything else goes in the montage or is left out. The first may open on its day; after that, how long after, or nothing: the show prints each scene's day and hour.
- Follow the payoff's person or thing and call them the same way each time ("the baker", "the canoe"). When the notes cannot tell whether a clip shows them, stay with what is done.
- A chat that doubts what the payoff shows is the drama: a card beat right before the payoff, card {kind: "text", text: the line copied exactly, in quotation marks}, shots []. Its say reads it all out: when and who, then the line in quotation marks.
- The payoff: say exactly: "But then..." over the wind-up; the show's sting cuts in. Start about two and a half seconds before the moment, no effects. The clip is the answer and the reel's one joke.
- One freeze at most, on a set-up face scored 3 or more.
- The tonight variant, for a roll that is one scene: "Tonight" in place of "Previously", that scene's beats in order, no days.

From other rolls, never reuse: "The pizza went into the oven an hour early." "Two hours later, the canoe was back on the roof of the car."`,
  label: `The name strap, on the beat where the person (or animal) the story follows first appears: their plain role from what they do there ("the baker"), two words and sixteen letters at most, no joke. One in the reel at most, never on the hook, the payoff or a card; "" on every other beat. Never a name, a look, clothes, a face or a filter.`,
  subs: [
    { id: 'previously', name: 'previously', shape: 'Previously on over the cold open, one or two plain recap beats that lead to the last scene, in time order, a doubting chat as a text card, and "But then..." over the payoff, cut off by the sting.' },
    // only when fits() says the roll is one scene, has nobody in it, or is too small (rushes.mjs asks for it): never picked by rotation
    { id: 'tonight', name: 'tonight', needs: { items: Infinity }, shape: 'For a roll that is one scene: "Tonight, on <Name>\'s week..." over the cold open, that scene in two or three plain beats in order with no days, and "But then..." over the payoff, cut off by the sting.' },
  ],
  fits,
  target: { thin: 18, short: 24, full: 30 }, beats: { thin: [3, 4], short: [4, 5], full: [4, 6] }, // room to read: 30 to 40 s beats a rushed 20
  words: { thin: 16, short: 24, full: 28 }, lineMax: 9,
  // Fish "Energetic Male" at 0.9 (about 2.4 words a second; at 1.0 it measured 2.7). Without a Fish key the free local voice stands in.
  voice: { voice: 'am_puck', speed: 1, fish: { id: ENERGETIC, speed: 0.9 }, safeFish: { id: ENERGETIC, speed: 0.9 } },
  bed: 'reality', captions: 'none', owner: true, // may say "Previously, on Sam's week"
  effects: ['freeze'], effectsMax: 1,
  cards: { text: 'a chat line (from said_in_chat) that doubts what the payoff shows, copied exactly inside quotation marks; the narrator reads all of it after a short lead-in. At most one.' }, cardMax: 1,
  drawCard: () => panel({ w: W, h: H, color: INK }), // dress lays the blurred scene, the header and the notification over it
  dress,
  // made once into assets/genres/reality/<name>-<hash>.wav by ffmpeg (genre-reality.md 5): a rising power-chord "da-DAH" with a kick and
  // a crash for the title, a quiet tick when a strap or tag lands, a soft two-note ding for the text
  sounds: {
    sting: { synth: "aevalsrc='0.2*(lt(t,0.13)*(2*(146.83*t-floor(146.83*t+0.5))+2*(220*t-floor(220*t+0.5))+2*(293.66*t-floor(293.66*t+0.5)))+gte(t,0.17)*exp(-1.4*(t-0.17))*(2*(164.81*t-floor(164.81*t+0.5))+2*(246.94*t-floor(246.94*t+0.5))+2*(329.63*t-floor(329.63*t+0.5))))+0.6*gte(t,0.17)*sin(2*PI*58*(t-0.17))*exp(-18*(t-0.17))':s=48000,asoftclip=type=tanh:threshold=0.6,lowpass=f=5000[g];anoisesrc=c=white:r=48000:a=0.5,highpass=f=4000,afade=t=in:st=0.165:d=0.005,afade=t=out:st=0.17:d=1.3:curve=exp[c];[g][c]amix=inputs=2:weights=1 0.35:normalize=0", secs: 1.6, vol: 0.55 },
    tick: { synth: "aevalsrc='0.5*sin(2*PI*1400*t)*exp(-60*t)+0.25*sin(2*PI*2800*t)*exp(-90*t)':s=48000", secs: 0.12, vol: 0.2 },
    ding: { synth: "aevalsrc='0.45*sin(2*PI*1318.5*t)*exp(-9*t)+0.4*gte(t,0.1)*sin(2*PI*1760*(t-0.1))*exp(-7*(t-0.1))':s=48000", secs: 0.7, vol: 0.55 },
  },
  look: {
    ...VOICED, lead: 0.55, gap: 0.45, outro: 3, subtitles: false, clipVol: 0.16, bedVol: 0.24, bedFade: 0.03, // outro: the payoff plays on after the sting
    freeze: { hold: 0.7, grey: false },
    chat: { bg: [INK, INK], bubble: '#ffffff', color: INK, label: 'rgba(255,255,255,0.6)' }, // a chat shown as a thread instead of a card
    // warm and a little punchy, no vignette
    grade: { saturation: 1.15, contrast: 1.04, brightness: 0.01, filter: 'colorbalance=rs=0.025:bs=-0.03:rm=0.025:gm=0.005:bm=-0.025:rh=0.015:bh=-0.015' },
  },
};
