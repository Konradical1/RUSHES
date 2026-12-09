// J. An open-world game job, reworked 2026-12-08 from Konrad's notes on five reels ("Why does it say 'pulling faces'? That doesn't make
// sense", "the call needs to go in quicker ... it should kind of go in instantly", "Doesn't seem like there's any mission here", "It says
// 'mission passed' but I'm not seeing anyone kick the actual field goal", "does not make sense at all"). Every reel has a job now: the one
// thing the person in the payoff clip plainly goes at, or what a chat in the roll doubted when a later clip shows it tried (the free-roam
// fallback, a reel with no job, is gone, as fight's exhibition went). The phone rings on the first frame and the contact, a loud friend
// from the block, gives the job as an order a second in, the mission's name sharing that second above the phone; one to three steps, each
// ending on an order printed in the subtitle line; then an honest end screen: "mission passed!" with the real time it took only when the
// payoff's notes show it done, else "mission failed", "to be continued...", wasted or busted. No real game's logo, lettering, map, money,
// lines or voice on the store build (docs/licensing).
// Research: scratchpad/research/genre-mission.md (punch list section 7, sounds section 5, licence check at its end).
import path from 'node:path';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { GlobalFonts } from '@napi-rs/canvas';
import { VOICED, ASK, spoken, knobs, one } from '../looks.mjs';
import { text, panel, createCanvas, tint, deal, onFace, W, SAFE, FPS } from '../dress.mjs';
import { readTime, shareTime, reads, shown, saysOf, sentences } from '../text.mjs';
import { soundFile } from '../sounds.mjs';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
// Of Passion One's two files only the one registered last draws as "Passion One" (README); the Black is wanted, under its own name.
GlobalFonts.registerFromPath(path.join(ROOT, 'assets', 'fonts', 'PassionOne-Black.ttf'), 'Passion One Black');

// GTA V's HUD colours (FiveM hud-colors): white text, one keyword coloured by what it is; San Andreas' gold for "mission passed!".
const INK = '#F0F0F0', GREY = '#9B9B9B', GOLD = '#E3C066', RED = '#E03232';
const KEY = { place: '#F0C850', friend: '#5DB6E5', target: RED, pickup: '#72CC72' };
const JOST = { font: 'Jost', weight: '600' }, BLACK = { font: 'Passion One Black', weight: '900' };
const EDGE = { stroke: 4, strokeColor: '#000000', drop: { x: 0, y: 3, blur: 6, color: 'rgba(0,0,0,0.6)' } }; // the one outline, the one shadow
// The call goes in at once (Konrad, 2026-12-08: "it should kind of go in instantly"): the phone comes up ringing PHONE s in and his first
// word lands LEAD s in, as the ring stops, so he has picked up. It was 3 s of title and a 1.3 s ring before anyone spoke.
const PHONE = 0.1, LEAD = 1.2;
const SLOT = 1250; // the bottom of the subtitle line, which the objective shares (one text at a time)
const CORNER = 1060; // the bottom of the corner pieces (the phone, the day): 64 px over a subtitle of two lines

// ---------------------------------------------------------------- the pieces

const subtitle = str => text(str, { ...JOST, ...EDGE, size: 48, maxWidth: 760, maxLines: 2 });
// Short sentences of one line share a subtitle (up to 44 letters, two lines) so the text does not flick; an order stands alone.
const pack = (ss, order) => ss.reduce((a, s) => { const p = a.at(-1); if (p && !(order && (reads(s, order) || reads(p, order))) && `${p} ${s}`.length <= 44) a[a.length - 1] = `${p} ${s}`; else a.push(s); return a; }, []);

// The objective: white, its last noun phrase in the colour of what it is (a place to go yellow, a person to meet blue, one to lose red,
// anything to get green; a pronoun stays white). It rises in whole, as the game's does: no typing (design.md 2.6).
const ROLES = [[/^(go|get|head|come|drive|walk|run)( back)? (to|over|home|in|out)\b|^(leave|return|get away)\b/i, KEY.place], [/^(follow|meet|help|call|wait for)\b/i, KEY.friend], [/^(lose|beat|escape|stop|take out)\b/i, KEY.target]];
function objective(str) {
  const line = shown(str), words = line.split(' ');
  const art = words.findLastIndex((w, i) => i < words.length - 1 && /^(the|a|an|some|that|this|those|your)$/i.test(w)), k = art >= 0 ? art + 1 : words.length - 1;
  const plain = /^(it|them|this|that|him|her|there|here|me|us)\W*$/i.test(words.slice(k).join(' ')); // "Get back to it." has nothing to colour
  const head = plain ? line : words.slice(0, k).join(' '), color = ROLES.find(([re]) => re.test(line))?.[1] ?? KEY.pickup;
  const m = createCanvas(8, 8).getContext('2d');
  let size = 64; // one step over the subtitle's 48 on the type scale; a long order shrinks to fit 760 px, never under 48
  for (m.font = `600 ${size}px "Jost"`; m.measureText(line).width > 760 && size > 48; m.font = `600 ${--size}px "Jost"`);
  const pad = 14, w = Math.ceil(m.measureText(line).width) + pad * 2, h = Math.round(size * 1.35) + pad * 2, split = head ? head.length + 1 : 0;
  const c = createCanvas(w + (w % 2), h + (h % 2)), x = c.getContext('2d');
  x.font = m.font; x.textBaseline = 'middle'; x.lineJoin = 'round';
  const parts = [[line.slice(0, split), pad, INK], [line.slice(split), pad + m.measureText(line.slice(0, split)).width, color]].filter(p => p[0].trim());
  x.shadowColor = EDGE.drop.color; x.shadowBlur = EDGE.drop.blur; x.shadowOffsetY = EDGE.drop.y; x.lineWidth = EDGE.stroke * 2; x.strokeStyle = '#000000';
  for (const [s, px] of parts) x.strokeText(s, px, h / 2);
  x.shadowColor = 'transparent';
  for (const [s, px, fill] of parts) { x.fillStyle = fill; x.fillText(s, px, h / 2); }
  return c;
}

// The game phone: a dark handset with an unknown caller's silhouette, the name and a red hang-up button. No rings, no waveform, no timer.
function phone() {
  const w = 240, h = 400, c = createCanvas(w, h), x = c.getContext('2d');
  x.drawImage(panel({ w, h, color: '#101114', radius: 34 }), 0, 0);
  x.drawImage(panel({ w: w - 24, h: h - 24, color: '#1B1D22', radius: 24 }), 12, 12);
  const cx = w / 2, cy = 124, r = 54;
  x.save(); x.beginPath(); x.arc(cx, cy, r, 0, Math.PI * 2); x.fillStyle = '#2b3038'; x.fill(); x.clip();
  x.fillStyle = '#6d7480'; x.beginPath(); x.arc(cx, cy - r * 0.18, r * 0.38, 0, Math.PI * 2); x.fill();
  x.beginPath(); x.ellipse(cx, cy + r * 0.78, r * 0.72, r * 0.55, 0, 0, Math.PI * 2); x.fill(); x.restore();
  const name = text('UNKNOWN', { ...JOST, size: 36, tracking: 0.06, color: GREY, maxWidth: 200 });
  x.drawImage(name, Math.round((w - name.width) / 2), 200);
  x.fillStyle = RED; x.beginPath(); x.arc(cx, h - 70, 32, 0, Math.PI * 2); x.fill();
  x.fillStyle = INK; x.beginPath(); x.roundRect(cx - 17, h - 75, 34, 10, 5); x.fill();
  return c;
}

// When: the weekday in brush script over the hour in small capitals, the hour rounded the way the voice says it (9:51 pm is "10 PM").
const near = taken => new Date(new Date(taken).getTime() + 15 * 60e3);
const weekday = taken => near(taken).toLocaleString('en-US', { weekday: 'long' });
// A line that says an hour ("Drums at nine?", "Keys at 10 pm", "Eight am"): the day card under it would say it twice, or say another.
const CLOCKS = String.raw`(?:\d{1,2}(?::\d\d)?|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve)`;
const HOUR = new RegExp(String.raw`\b(?:${CLOCKS}\s*(?:am|pm|a\.m\.|p\.m\.|o'?clock)|(?:at|around|by|past|till|until)\s+${CLOCKS}|noon|midnight)\b`, 'i');
function when(taken) {
  const d = near(taken), day = text(weekday(taken), { font: 'Kaushan Script', weight: '400', size: 84, color: INK, ...EDGE }); // the edge: white script over a pale wall
  const hr = text(d.toLocaleString('en-US', { hour: 'numeric' }).toUpperCase(), { ...JOST, ...EDGE, size: 36, tracking: 0.12 });
  const c = createCanvas(Math.max(day.width, hr.width), day.height + hr.height - 34), x = c.getContext('2d');
  x.drawImage(day, c.width - day.width, 0);
  x.drawImage(hr, c.width - hr.width, day.height - 34);
  return c;
}

// How long the job took: from the item that set it (a chat, a dare) or the first step to the payoff, as the game's end screen gives it.
function took(a, b) {
  const min = Math.round((new Date(b) - new Date(a)) / 60e3);
  if (!(min >= 1)) return null;
  const h = Math.floor(min / 60), m = min % 60;
  return `TIME TAKEN  ${min >= 2880 ? `${Math.round(min / 1440)} DAYS` : h ? `${h} HR${h > 1 ? 'S' : ''}${m ? ` ${m} MIN` : ''}` : `${m} MIN`}`;
}

// A soft dark band behind the end screen's words: transparent at its edges, `peak` in the middle.
function band(h, peak) {
  const c = createCanvas(W, h), x = c.getContext('2d'), g = x.createLinearGradient(0, 0, 0, h);
  g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(0.5, `rgba(0,0,0,${peak})`); g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g; x.fillRect(0, 0, W, h);
  return c;
}

// A chat or a heard line that asks, dares or doubts: the item that set the job, when one did.
const asks = it => [...(it?.desc?.said_in_chat ?? []), ...spoken(it ?? {}).map(h => h.text)].some(s => ASK.test(s));

// ---------------------------------------------------------------- the layers

// How much of the faces from the brows down a box covers (face boxes are grown up over the hair, which may be covered).
const onFaces = (b, faces) => faces.reduce((a, f) => a + Math.max(0, Math.min(b.x + b.w, f.x + f.w) - Math.max(b.x, f.x)) * Math.max(0, Math.min(b.y + b.h, f.y + f.h) - Math.max(b.y, f.y + 0.3 * f.h)), 0);
// The end screens: the words, their colour, and the layer's name.
const SCREEN = { passed: ['mission passed!', GOLD, 'mission passed'], failed: ['mission failed', RED, 'mission failed'], continued: ['to be continued...', INK, 'to be continued'] };

function dress({ total, shots, lines, plan, owner = '' }) {
  const out = [], first = shots[0], last = shots.at(-1), hookB = first.b, payB = last.b;
  // A beat folded into the one before (the same photo or chat twice in a row) has no shot of its own: it spans the shot still on screen.
  const span = b => { const ss = shots.filter(s => s.b === b); if (!ss.length) ss.push(shots.findLast(s => s.b < b)); return [ss[0].t0, ss.at(-1).t0 + ss.at(-1).dur]; };
  // The faces on screen between two reel times: the samples inside the window plus the nearest one on each side.
  const facesIn = (t0, t1) => shots.filter(s => s.t0 < t1 && s.t0 + s.dur > t0).flatMap(s => {
    const a = s.start + Math.max(0, t0 - s.t0), b = s.start + Math.min(s.dur, t1 - s.t0), ts = [...new Set(s.faces.map(f => f.t).filter(t => t != null))].sort((p, q) => p - q);
    const keep = new Set([...ts.filter(t => t >= a && t <= b), ts.findLast(t => t < a), ts.find(t => t > b)]);
    return s.faces.filter(f => f.t == null || keep.has(f.t));
  });
  const clear = (box, t0, t1) => onFaces(box, facesIn(t0, t1)) < 0.08 * box.w * box.h;
  // What is placed, and when: nothing placed later covers it while both are up (the name over the phone, a subtitle moved up off a face).
  const placed = [];
  const hits = (b, t0, t1) => placed.some(o => o.t0 < t1 && o.t1 > t0 && b.x < o.x + o.w && o.x < b.x + b.w && b.y < o.y + o.h && o.y < b.y + b.h);
  const put = l => { placed.push({ x: l.x, y: l.y, w: l.image.width, h: l.image.height, t0: l.t0, t1: l.t1 }); out.push(l); };
  // Where a centred block of h px sits off the faces and off what is placed: in the headline band (y 560 down to `floor`) if it can, else
  // above it, else where it covers least.
  const spot = (w, h, t0, t1, floor = 1000) => {
    const x = Math.round((W - w) / 2), f = facesIn(t0, t1), cost = y => onFaces({ x, y, w, h }, f), ys = [];
    for (let y = 560; y + h <= floor; y += 20) ys.push(y);
    for (let y = Math.min(540, floor - h); y >= SAFE.y0; y -= 20) ys.push(y);
    const free = ys.filter(y => !hits({ x, y, w, h }, t0, t1)), pool = free.length ? free : ys.length ? ys : [SAFE.y0];
    return pool.find(y => cost(y) < 0.08 * w * h) ?? pool.reduce((p, q) => (cost(q) < cost(p) ? q : p));
  };
  const labelOf = b => shown(plan.beats[b]?.label ?? '');
  const lineOf = b => lines.find(l => l.b === b), hookLine = lineOf(hookB), payLine = lineOf(payB);
  const footage = b => b !== hookB && b !== payB && shots.some(s => s.b === b && s.kind !== 'card');
  const [, hookEnd] = span(hookB);

  // 1. The call, on the first frames: the phone rises in the bottom corner that covers less face (the right on a tie) and rings at once,
  // one of the two recorded rings dealt per roll (the synth ring where they are not on the machine); he picks up as it stops and talks;
  // it drops away as he hangs up.
  if (hookLine) {
    const rings = ['ring1', 'ring2'].filter(n => existsSync(soundFile(ROOT, 'mission', n, SOUNDS[n])));
    const ring = rings.length ? rings[deal(`${shots.map(s => s.item?.hash ?? s.item?.id ?? '').join('|')}|ring`, rings.length)[0]] : 'ring';
    const ph = phone(), y = CORNER - ph.height, t1 = Math.min(hookLine.t1 + 0.4, hookEnd - 0.05), f = facesIn(PHONE, t1);
    const x = [SAFE.x1 - ph.width, SAFE.x0].reduce((p, q) => (onFaces({ x: q, y, w: ph.width, h: ph.height }, f) < onFaces({ x: p, y, w: ph.width, h: ph.height }, f) ? q : p));
    put({ image: ph, x, y, t0: PHONE, t1, enter: { kind: 'rise', frames: 9, dist: 90 }, exit: { kind: 'rise', frames: 6, dist: 90 }, sound: ring, soundAt: 0, read: 'chrome', name: 'phone' });
  }

  // 2. The mission's name, whole on the first frame (the thumbnail) and up its reading time, above the phone and off the faces: it shares
  // the ring and his first words instead of holding the reel (a glance of three words at most beside one subtitle). Fades over 6 frames.
  // With no place off the faces above the phone (a face fills the top) it is left out, as the call says the job anyway: the shared
  // off-the-faces pass dropped it under the subtitle line, out of the safe area (2026-12-08, Seb's reel).
  const name = labelOf(hookB);
  if (name) {
    const open = text(name, { ...BLACK, size: 112, color: INK, stroke: 8, strokeColor: '#000000', maxWidth: 760, maxLines: 2 }), t1 = Math.min(hookEnd - 0.05, readTime(name) + 6 / FPS);
    const box = { x: Math.round((W - open.width) / 2), y: spot(open.width, open.height, 0, t1, placed.length ? placed[0].y - 24 : 1000), w: open.width, h: open.height };
    if (!onFace(box, facesIn(0, t1))) put({ image: open, x: box.x, y: box.y, t0: 0, t1, exit: { kind: 'fade', frames: 6 }, name: 'opening' });
  }

  // 3. When the day moves on: the weekday and the hour at the bottom right on a step whose picture is from another day or hours later
  // than the one before. Never on the call, a chat or the payoff, never on a face, never when his line already names the day or an hour
  // (the same fact twice on screen), and only when the step is long enough to read it.
  let told = first.item?.taken;
  for (const b of [...new Set(shots.map(s => s.b))].filter(footage)) {
    const s = shots.find(x => x.b === b && x.kind !== 'card'), taken = s.item?.taken, [t0, t1] = span(b);
    if (!taken || (told && Math.abs(new Date(taken) - new Date(told)) < 2 * 36e5 && near(taken).getDay() === near(told).getDay())) continue;
    if (new RegExp(`\\b${weekday(taken)}\\b`, 'i').test(lineOf(b)?.text ?? '') || HOUR.test(lineOf(b)?.text ?? '')) { told = taken; continue; }
    const card = when(taken), box = { x: SAFE.x1 - card.width, y: CORNER - card.height, w: card.width, h: card.height }, up = Math.max(2, readTime(saysOf(card)) + 6 / FPS);
    // one lead at a time: the card lands 8 frames after his line comes in, not on the same frame (motion.md)
    const at = Math.max(t0 + 0.15, (lineOf(b)?.t0 ?? -Infinity) + 8 / FPS);
    if (t1 - at < up + 0.15 || !clear(box, at, at + up) || hits(box, at, at + up)) continue;
    put({ image: card, x: box.x, y: box.y, t0: at, t1: at + up, enter: { kind: 'slide', from: 'right', dist: 20, frames: 9 }, exit: { kind: 'fade', frames: 6 }, name: 'when' });
    told = taken;
  }

  // 4. The ending: what it says and when it lands. The writer's payoff label says how it went, read whole ("NOT PASSED" is no pass);
  // anything else is "to be continued", and so is a pass a draft kept that lint holds unproven (a still, a doubt, an order never seen
  // done). A pass waits until the payoff's moment has played after his last word and the screen can still be read before the reel ends;
  // any other lands where the clip slows down, or after his last word.
  const v = END.exec(labelOf(payB).toUpperCase().replace(/[.!…]+$/, ''))?.[0], items = [...new Set(shots.map(s => s.item).filter(Boolean))];
  const verdict = !v || v === 'TO BE CONTINUED' || (v === 'PASSED' && unproven(shots.filter(s => s.b === payB).map(s => s.item).filter(Boolean), plan.beats[hookB] ?? {}, items, owner)) ? 'continued' : v.toLowerCase();
  const set = shots.find(s => asks(s.item))?.item ?? shots.map(s => s.item).filter(it => it?.taken && it !== last.item).sort((a, b) => new Date(a.taken) - new Date(b.taken))[0];
  const row = verdict === 'passed' && set?.taken && last.item?.taken ? took(set.taken, last.item.taken) : null;
  const passed = SCREEN.passed[0], screen = row ? 0.47 + Math.max(readTime(passed), 0.27 + readTime(row)) : 0.2 + readTime(passed);
  const slow = last.effects.find(e => e.kind === 'slowmo' || e.kind === 'freeze'), said = payLine ? payLine.t1 + 0.4 : last.t0 + 0.6;
  const E = verdict !== 'passed' ? Math.min(total - 3, Math.max(said, slow ? last.t0 + slow.at + 0.3 : said)) : Math.max(said, total - screen - 0.15);

  // 5. The subtitle line, one text at a time: what he says, sentence by sentence, and in its place the order a step prints. An order he
  // says comes up as he says it and stays to the cut; one he does not say comes up first, and the voice carries what he says over it.
  const slot = [];
  for (const l of lines) {
    const b = l.b, order = footage(b) && labelOf(b), [, cut] = span(b), parts = shareTime(pack(sentences(l.text), order), l.t0, l.t1 - l.t0, 0.6);
    parts.forEach((p, k) => slot.push({ b, t0: p.t0, t1: k === parts.length - 1 ? l.t1 + 0.3 : p.t1, text: p.text, obj: order && reads(p.text, order) ? order : null, cut, end: k === parts.length - 1 }));
    if (order && !slot.some(x => x.b === b && x.obj)) {
      const [t0] = span(b), at = t0 + 0.5, up = readTime(order) + 6 / FPS; // and its 6-frame fade, when it ends before the cut
      slot.push({ b, t0: at, t1: Math.min(cut, at + up), text: order, obj: order, cut, first: true });
    }
  }
  for (const b of [...new Set(shots.map(s => s.b))].filter(footage)) { // a step with an order and no line at all
    const order = labelOf(b), [t0, cut] = span(b);
    if (order && !slot.some(x => x.b === b)) slot.push({ b, t0: t0 + 0.5, t1: cut, text: order, obj: order, cut, first: true });
  }
  // The order shown first has the line to itself: what he says under it is subtitled from when it goes, if enough of it is left.
  const kept = slot.filter(x => { const o = !x.obj && slot.find(o => o.first && o.b === x.b && x.t0 < o.t1 - 0.05); if (!o) return true; x.t0 = o.t1; return x.t1 - x.t0 >= 0.6; })
    .sort((p, q) => p.t0 - q.t0);
  kept.forEach((x, i) => {
    const next = kept[i + 1];
    if (x.obj && !x.first) x.t1 = next?.b === x.b ? next.t0 : x.cut; // a said order stays to the cut
    if (x.end && x.t1 > x.cut - 0.5 && x.t1 < x.cut + 0.5) x.t1 = x.cut; // no change of text just before or after a cut: on it
    if (x.b === payB) x.t1 = Math.min(x.t1, E - 0.05);
    if (next) x.t1 = Math.min(x.t1, next.t0);
  });
  kept.forEach((x, i) => {
    const prev = kept[i - 1], swap = prev && x.t0 - prev.t1 < 2 / 30; // sentences of one line swap on the frame; a new line fades in
    const image = x.obj ? objective(x.obj) : subtitle(x.text), next = kept[i + 1], cutAway = next && next.t0 - x.t1 < 2 / 30;
    const by = SLOT - image.height + (x.obj ? 12 : 8), bx = Math.round((W - image.width) / 2), at = { x: bx, y: by, w: image.width, h: image.height }; // the bottom slot, unless it is on a face
    out.push({ image, x: bx, y: clear(at, x.t0, x.t1) && !hits(at, x.t0, x.t1) ? by : spot(image.width, image.height, x.t0, x.t1), t0: x.t0, t1: x.t1, enter: x.obj ? 'rise' : swap ? 'cut' : { kind: 'fade', frames: 5 },
      ...(cutAway ? { exit: 'cut' } : x.obj && x.t1 < x.cut - 0.05 ? { exit: { kind: 'fade', frames: 6 } } : {}), ...(x.obj && x.first ? { read: 'required' } : {}), name: x.obj ? 'objective' : 'subtitle' });
  });

  // 6. The end screen. Passed: the picture dims and greys a little, a soft band, "mission passed!" in gold, and under it the real time
  // the job took. Failed: the same in red over a greyer picture, on a thud. To be continued: the same in white, quietly. Wasted: the
  // picture drains to grey, a steel bar is struck and the word lands flat red with one flash. Busted: dark, white.
  const group = 'end';
  if (SCREEN[verdict]) {
    const [word, color, called] = SCREEN[verdict], pass = verdict === 'passed', lands = pass ? E + 0.2 : E + 0.12;
    const head = text(word, { ...BLACK, size: 84, color, stroke: 6, strokeColor: '#000000', maxWidth: 760, maxLines: 1 });
    const r = row && total - (E + 0.47) >= readTime(row) && text(row, { ...JOST, ...EDGE, size: 48, tracking: 0.06 }), hh = head.height + (r ? r.height - 18 : 0), y = spot(head.width, hh, E, total);
    out.push(tint('dim', { t0: E, amount: pass ? 0.28 : 0.3 }), tint('grey', { t0: E, amount: pass ? 0.35 : 0.6, ...(verdict === 'failed' ? { sound: 'thud' } : {}) }));
    out.push({ image: band(340, 0.55), x: 0, y: y + Math.round(hh / 2) - 170, t0: E, t1: total, enter: { kind: 'fade', frames: 9 }, group, read: 'chrome', name: 'end band' });
    out.push({ image: head, x: Math.round((W - head.width) / 2), y, t0: lands, t1: total, enter: { kind: 'zoom', scale: pass ? 0.96 : 1.06, frames: pass ? 12 : 8 }, ...(pass ? { sound: 'passed' } : {}), group, name: called });
    if (r) out.push({ image: r, x: Math.round((W - r.width) / 2), y: y + head.height - 18, t0: E + 0.47, t1: total, enter: { kind: 'rise', frames: 9, dist: 10 }, group, name: 'time taken' });
    return out;
  }
  const wasted = verdict === 'wasted', word = text(verdict, { ...BLACK, size: 200, color: wasted ? RED : INK, maxWidth: 760, maxLines: 1 }), lands = E + (wasted ? 0.35 : 0.22);
  out.push(tint('grey', { t0: E, amount: wasted ? 1 : 0.5, sound: wasted ? 'wasted' : 'thud' }), tint('dim', { t0: E, amount: wasted ? 0.18 : 0.3 }));
  const wy = spot(word.width, word.height, E, total);
  out.push({ image: band(300, 0.62), x: 0, y: wy + Math.round(word.height / 2) - 150, t0: E, t1: total, enter: { kind: 'fade', frames: 9 }, group, read: 'chrome', name: 'end band' });
  out.push({ image: word, x: Math.round((W - word.width) / 2), y: wy, t0: lands - 0.1, t1: total, enter: { kind: 'zoom', scale: 1.06, frames: 8 }, group, name: verdict });
  if (wasted) out.push(tint('flash', { t0: lands, amount: 0.35 }));
  return out;
}

// ---------------------------------------------------------------- the sounds (research section 5: synthesised, rendered and checked)

// A three-note ringtone played twice, like a marimba, with a fourth-harmonic tick and a short echo: the ring where no recording is.
const note = (a, f) => `gte(t,${a})*(sin(2*PI*${f}*(t-${a}))*exp(-9*(t-${a}))+0.22*sin(2*PI*${f * 4}*(t-${a}))*exp(-28*(t-${a})))`;
const RINGTONE = `aevalsrc='0.32*(${[[0, 1318.5], [0.14, 987.8], [0.28, 1174.7], [0.56, 1318.5], [0.7, 987.8], [0.84, 1174.7]].map(([a, f]) => note(a, f)).join('+')})':s=48000,aecho=0.8:0.5:45:0.18,volume=15.0dB`;
// Brass stabs on B flat major 9 from detuned saws (two short, one held), a kick under each and a cymbal wash.
const saw = f => `2*(${f}*t-floor(0.5+${f}*t))`;
const stab = (a, b, d, fs) => fs.map(f => `gte(t,${a})*lt(t,${b})*(${saw(f)}+0.7*${saw(f * 1.006)}+0.5*${saw(f / 2)})*exp(-${d}*(t-${a}))*min(1,(t-${a})*70)*min(1,(${b}-t)*30)`);
const kick = a => `gte(t,${a})*sin(2*PI*(50*(t-${a})+5*(1-exp(-30*(t-${a})))))*exp(-7*(t-${a}))`;
const CHORD = [233.08, 293.66, 349.23, 440];
const STAB = `aevalsrc='0.10*(${[...stab(0, 0.14, 6, CHORD), ...stab(0.2, 0.34, 6, CHORD), ...stab(0.42, 2.35, 1.6, [...CHORD, 523.25])].join('+')})+0.9*(${[0, 0.2, 0.42].map(kick).join('+')})+0.22*(2*random(0)-1)*gte(t,0.42)*exp(-2.2*(t-0.42))':s=48000,lowpass=f=3200,aecho=0.8:0.55:90|160:0.25|0.15,volume=5.5dB`;

const SOUNDS = {
  // The two rings Konrad picked (2026-12-08; docs/licensing/assets.md): a house phone's two bursts (1.1 s of ring) and a digital trill cut
  // to stop where he picks up. They sit in the gitignored assets/sfx-local, reached from assets/sfx/mission/ where soundFile looks for a
  // genre's recordings; where they are missing (the Windows server) dress() fires the synth ring.
  ring1: { file: '../../sfx-local/ring-1.wav', vol: 0.6 },
  ring2: { file: '../../sfx-local/ring-2.wav', dur: LEAD - PHONE, vol: 0.6 },
  ring: { synth: RINGTONE, secs: 1.2, vol: 0.6 },
  passed: { synth: STAB, secs: 2.4, vol: 0.85 },
  // a 0.35 s swell into a struck steel bar (196 / 540 / 1059 / 1751 Hz) and a low boom: the word lands on the strike
  wasted: { synth: "aevalsrc='0.4*(2*random(0)-1)*lt(t,0.35)*pow(t/0.35,4)+gte(t,0.35)*(0.55*sin(2*PI*196*(t-0.35))*exp(-1.6*(t-0.35))+0.4*sin(2*PI*540.2*(t-0.35))*exp(-2.6*(t-0.35))+0.25*sin(2*PI*1059.2*(t-0.35))*exp(-4*(t-0.35))+0.15*sin(2*PI*1750.9*(t-0.35))*exp(-6*(t-0.35))+0.9*sin(2*PI*(48*(t-0.35)-6*(t-0.35)*(t-0.35)))*exp(-2.2*(t-0.35))+0.3*(2*random(1)-1)*exp(-40*(t-0.35)))':s=48000,aecho=0.8:0.6:120|240:0.3|0.18,volume=0.0dB", secs: 2.6, vol: 0.85 },
  // a 0.22 s noise swell into a falling thud: busted and mission failed land on it
  thud: { synth: "aevalsrc='0.35*(2*random(0)-1)*lt(t,0.22)*pow(t/0.22,3)+gte(t,0.22)*(0.95*sin(2*PI*(62*(t-0.22)-16*(t-0.22)*(t-0.22)))*exp(-5.5*(t-0.22))+0.45*(2*random(1)-1)*exp(-30*(t-0.22)))':s=48000,lowpass=f=2600,aecho=0.7:0.4:70:0.22,volume=10.8dB", secs: 1.1, vol: 0.9 },
};

// ---------------------------------------------------------------- the genre's own rule check

// Few and exact: each one that fires costs a paid call. Each is worded as one of the engine's word breaks (WORDING in lib/ai.mjs: ': says "',
// ': the label "', '" only says what is on screen'), so a patch of the lines fixes it instead of a whole new plan.
const PICTURE = /\b(?:the|this|that|on) (?:shot|camera|clip|footage|frame)\b/i;
// An order nobody can be seen to do or fail (2026-12-08: "Still pulling faces", "posing in a bathroom"): a pose, a face, the camera.
const NOT_A_JOB = /\b(?:pos(?:e|es|ing)|faces?|smil(?:e|es|ing)|selfies?|camera|lens|filter|stare|look(?:s|ing)? (?:at|into))\b/i;
// The words of a line or a note that say what it is about: three letters or more, the small and the everyday ones and his slang out.
const STOP = new Set(`the and but for with from into onto off out over under get got gets going its this that these those you your youre they them their theyre there here thats theres whats aint dont cant wont isnt who whose what which whether where when why how are was were been being does did not now then than very more most just still again some any all one two three someone something person people camera filming filmed phone clip video picture photo moment frame mission job aight ayo guy homie listen yeah okay huh cute nah trippin dawg fool bet say less cmon`.split(' '));
const wordsOf = s => String(s ?? '').toLowerCase().replace(/[’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(w => w.length >= 3 && !STOP.has(w));
// One word for one thing: the same first four letters ("shelf" and "shelves", "goal" and "goalposts"), or a short word that starts a longer.
const meet = (a, b) => (a.length >= 4 && b.length >= 4 ? a.slice(0, 4) === b.slice(0, 4) : a.startsWith(b) || b.startsWith(a));
const shares = (a, b) => { const B = wordsOf(b); return wordsOf(a).find(w => B.some(x => meet(w, x))); };
const notesOf = it => [it?.desc?.main_subject, it?.desc?.summary, it?.desc?.funny_why, ...(it?.desc?.details ?? []), ...(it?.desc?.moments ?? []).map(m => m.what), ...(it?.desc?.faces ?? []).map(f => f.what)].filter(Boolean).join(' ');
// A sentence that only reads the picture back: half its words or more are the beat's own notes. On a step, any sentence but its order,
// a statement, a question or a fragment alike ("Keys at 10 pm?", "Paintball first, huh?", "Crowd's masked up out there.": 6 of the 7
// latest scripts opened a step so, 2026-12-08). On the call and the payoff, whose order and result are the notes' own words by design,
// only one that opens on you, it or that and asks nothing ("You're posing in a bathroom now.", "It's a book.").
const OPENS = /^(?:(?:now|still|so|and|okay|ok|fine|yo|ayo|aight|look)\W+)*(?:you(?:['’]re| are| got)?|it['’]s|it is|that['’]s|that is|there['’]s|this is)\s+/i;
const readsBack = (s, notes, step, owner) => {
  if (!step && (/\?/.test(s) || !OPENS.test(s))) return false;
  const ws = wordsOf(step ? s : s.replace(OPENS, '')).filter(w => w !== owner), N = wordsOf(notes);
  return ws.length > 0 && ws.filter(w => N.some(x => meet(w, x))).length * 2 >= ws.length;
};
const END = /^(?:PASSED|FAILED|WASTED|BUSTED|TO BE CONTINUED)$/;
// A face read aloud: "Deadpan in a big hall", "Ceiling stare on a monday night?", "Aight, that stare's cold."
const FACE = /\b(?:deadpan|stare(?:s|'s|d)?|staring|grin(?:s|ning)?|smirk(?:s|ing)?|pout(?:s|ing)?|frown(?:s|ing)?|straight[- ]faced?|blank (?:look|face)|wide[- ]eyed)\b/i;
// No slur in his mouth, whatever a heard lyric in the roll says (docs/licensing rule 4): the persona talks street, never this.
const SLUR = /\bn[i1]gg?(?:a|er|uh|az?)s?\b/i;
// A job that reads as sex: "Rim Job", the title of a hoop roll's first paid plan (2026-12-08). The app shows the title with the reel.
const PUN = /\b(?:rim|blow|hand)[\s-]*jobs?\b/i;
// A chat that dares or doubts: the one that sets the job when it is in the reel.
const DOUBT = /\b(?:never|no way|can'?t|cannot|won'?t|bet|dare|not gonna|ain'?t gonna)\b/i;
// The order's doing words, one a sentence: the first word after his slang ("Yo, now kick it" -> kick), and after a verb any job could
// use (get, take, hit...) the thing it is done to ("Get that book down" -> book). Words of the pick-up ("Ayo, you there?") are not one.
const LEADS = new Set('yo ayo aight alright hey now cmon come on my guy homie dawg fool listen up look okay ok so and just bet then first you gotta go gonna gon wanna need to better'.split(' '));
const PLAIN = new Set('get put take make hit do give bring have hold keep try show prove finish land nail grab pull reach handle send pop knock let'.split(' '));
const doings = (say, owner) => sentences(say ?? '').flatMap(s => {
  const ws = s.toLowerCase().replace(/[’']/g, '').split(/[^\p{L}\p{N}]+/u).filter(w => w && w !== owner), k = ws.findIndex(w => !LEADS.has(w));
  const w = k < 0 ? null : PLAIN.has(ws[k]) ? wordsOf(ws.slice(k + 1).join(' '))[0] : ws[k];
  return w && wordsOf(w).length ? [w] : [];
});
// What a job may be named from: the payoff's notes, and the roll's chats and heard lines (the notes do not know a song's name: "you'll
// never learn caravan" over a drum solo).
const seenOf = (pay, items) => `${pay.map(notesOf).join(' ')} ${items.flatMap(i => [...(i.desc?.said_in_chat ?? []), ...spoken(i).map(h => h.text)]).join(' ')}`;
// The order's doing word the payoff never shows: "Kick that field goal" over a field with a goal post and nobody kicking.
const unseen = (say, seen, owner) => { const ws = doings(say, owner); return ws.length && !ws.some(w => shares(w, seen)) ? ws.at(-1) : null; };
// How a try comes out, in the describer's words for what it could not see.
const OUTCOME = /\b(?:go(?:es|ing)? (?:in|through|over)|went (?:in|through|over)|lands?|landed|makes? it|made it|hits?|touch(?:es|ed)?|catch(?:es)?|caught|reach(?:es|ed)?|succeed(?:s|ed)?|worked|finish(?:es|ed)|scor(?:es?|ed)|miss(?:es|ed)?|falls?|fell|comes? (?:down|off|out|loose)|came (?:down|off|out|loose)|dunk(?:s|ed)?|kick(?:s|ed)?|wins?|won)\b/i;
// What the payoff's notes doubt about how it went: "whether the ball goes through the hoop", or a "whether" about the job itself. "What the
// book is about" doubts nothing about getting it down, and "whether the singing is serious or a joke" asks what kind, not whether.
const doubtOf = (pay, hook) => pay.flatMap(it => it.desc?.cannot_tell ?? []).find(c => /^\W*(?:whether|if)\b/i.test(c) && (OUTCOME.test(c) || (!/\bor\b/i.test(c) && shares(`${shown(hook.label ?? '')} ${hook.say ?? ''}`, c))));
// Why "mission passed!" would claim more than the payoff shows, or null (the field goal nobody saw go over, 2026-12-08): a still, which
// cannot show a try come off; a doubt in its notes; an order they are never seen doing. lint() asks the writer to fix it; dress() prints
// "to be continued..." when a draft kept it.
function unproven(pay, hook, items, owner = '') {
  const me = String(owner).toLowerCase();
  if (!pay.length) return null;
  if (!pay.some(it => it.kind === 'video')) return 'still';
  return doubtOf(pay, hook) ?? unseen(hook.say, seenOf(pay, items), me);
}

export function lint(plan, { usable = [], owner = '' } = {}) {
  const out = [], beats = plan.beats ?? [], n = beats.length, byId = new Map(usable.map(i => [i.id, i])), me = String(owner).toLowerCase();
  const itemsOf = b => (b?.shots ?? []).map(s => byId.get(s.item)).filter(Boolean);
  const name = shown(beats[0]?.label ?? ''), pay = itemsOf(beats.at(-1));
  beats.forEach((b, i) => {
    const label = shown(b.label ?? ''), where = i === 0 ? 'the hook' : i === n - 1 ? 'the payoff' : `beat ${i + 1}`, words = label.split(' ').filter(Boolean).length;
    const seen = PICTURE.exec(b.say ?? '');
    if (seen) out.push(`${where}: says "${seen[0]}". He is on the phone, not watching a video: say what you are doing`);
    if (SLUR.test(`${b.say ?? ''} ${b.label ?? ''}`)) out.push(`${where}: says "n-word". No slurs, ever: say it another way`);
    const pun = PUN.exec(`${b.say ?? ''} ${b.label ?? ''}`);
    if (pun) out.push(`${where}: says "${pun[0]}", which reads as sex. Say it another way`);
    const step = i > 0 && i < n - 1, notes = itemsOf(b).map(notesOf).join(' '), back = notes && sentences(b.say ?? '').find(s => !(label && reads(s, label)) && readsBack(s, notes, step, me));
    if (back) out.push(`${where}: "${back}" only says what is on screen, as a statement, a question or a fragment. Say what it means for the job instead: hurry them along, clown the detour`);
    // the faces the engine's pose check lets by: a patch turned "Pulling faces" into "Deadpan in a big hall" (2026-12-08)
    const face = FACE.exec(b.say ?? '');
    if (face) out.push(`${where}: the line "${b.say}" describes a pose ("${face[0]}"), a face everyone can see. Say what they are up to or how it is going for the job`);
    if (i === n - 1) {
      const v = END.exec(label.toUpperCase().replace(/[.!…]+$/, ''))?.[0];
      if (!v) out.push(`the payoff: the label "${label}" is not an end screen. Print PASSED, FAILED, TO BE CONTINUED, WASTED or BUSTED`);
      if (v === 'PASSED' && pay.length && !pay.some(it => it.kind === 'video')) out.push('the payoff: the label "PASSED" is on a still, which cannot show it done. Print TO BE CONTINUED, or FAILED when it shows it missed, and make his last line agree');
      const open = v === 'PASSED' && doubtOf(pay, beats[0] ?? {});
      if (open) out.push(`the payoff: the label "PASSED" claims more than its notes show: they cannot tell "${open}". Print TO BE CONTINUED, or FAILED when the clip shows it missed, and make his last line agree`);
      return;
    }
    if (label && NOT_A_JOB.test(label)) out.push(`${where}: the label "${label}" is a pose, a face or the camera, which nobody can be seen to pass or fail. Make it something to do: get somewhere, grab something, try the thing`);
    else if (i === 0) { if (!label || words > 3 || label.length > 16) out.push(`the hook: the label "${label}" is not a mission's name. One to three words, 16 letters at most, for the thing they go at in the payoff clip`); }
    else if (label && (words > 4 || label.length > 20)) out.push(`${where}: the label "${label}" is ${label.length} letters. Four words and 20 letters at most`);
    else if (label && b.say && !reads(b.say, label)) out.push(`${where}: the label "${label}" is not in his line. End the line on it`);
  });
  if (PUN.test(plan.title ?? '')) out.push(`the title: says "${PUN.exec(plan.title)[0]}", which reads as sex. Make the title the mission's name`);
  // The mission is what the viewer sees tried in the payoff clip ("Doesn't seem like there's any mission here"), or what a chat or a heard
  // line in the roll doubted...
  const seen = seenOf(pay, usable);
  if (n > 1 && pay.length && wordsOf(name).length && !shares(name, seen)) out.push(`the hook: the label "${name}" names nothing the payoff's notes show them trying. Name the thing they go at in the payoff clip, in the notes' own words`);
  // ...and the order asks for what they do there, whatever the end screen says.
  const act = n > 1 && pay.length && unseen(beats[0]?.say, seen, me);
  if (act) out.push(`the hook: says "${act}", which the payoff's notes never show them doing. Give the job as what they plainly go at there, in the notes' own words`);
  // A doubting chat in the reel sets the job: shown after a call about something else, it reads as unrelated (2026-12-08, the caravan roll
  // came back as "Drum Fill" with the chat shown silent as beat 2).
  const chat = usable.find(i => (i.desc?.said_in_chat ?? []).some(s => DOUBT.test(s)) && beats.some(b => (b.shots ?? []).some(s => s.item === i.id)));
  if (chat && !shares(`${name} ${beats[0]?.say ?? ''}`, chat.desc.said_in_chat.join(' '))) out.push(`the hook: the label "${name}" leaves out what the chat in ${chat.id} doubts ("${chat.desc.said_in_chat.find(s => DOUBT.test(s))}"). Name the job for it and fold the doubt into his order`);
  return out;
}

const k = knobs(import.meta.url); // the quick knobs, in mission.json (the Studio edits them)

export default {
  name: 'Mission (open-world game job)',
  outline: k.outline,
  label: `The game's own text. On the hook, the mission's name: one to three words, 16 letters at most, for the thing they go at in the payoff clip, in its notes' words (Kickflip, Cup Flip). On each step or detour, the order his line ends on, two to four words and 20 letters at most (Grab the ball): something to do, never a pose, a face, a filter or the camera. On the payoff, exactly one of PASSED, FAILED, TO BE CONTINUED, WASTED or BUSTED, as THE END says: PASSED only when the payoff is a clip whose notes show it done. A chat beat has "".`,
  // One shape for every roll: any roll has a payoff clip, so any roll has a job (free roam had none, and no story).
  subs: one('job', 'The call over the payoff clip\'s wind-up gives the job; a chat that set it, on its own, right after; one to three steps or detours, each line ending on an order; the payoff shows how it went, and the end screen says so honestly.'),
  lint,
  target: k.target, beats: k.beats,
  // owner: 'on screen' (lib/ai.mjs brief): the player he calls is the person in the payoff clip, by the owner's first name with --owner.
  words: k.words, lineMax: k.lineMax, you: true, owner: 'on screen', frame: ['mission'], // the contact talks to the player (decision 17)
  // Fish: the voice Konrad picked (2026-12-08) at about 2.9 words a second, through a phone's band (whisper still reads every word);
  // safeFish "Beau" (Fish Official) for --safe-voices and store builds. The local stand-in is a young, quick voice.
  voice: k.voice,
  bed: k.bed, captions: k.captions,
  effects: ['punch', 'slowmo'], effectsMax: 2,
  sounds: SOUNDS,
  dress,
  look: {
    ...VOICED, subtitles: false, lead: LEAD, gap: k.look.gap, outro: 4, clipVol: 0.22, bedVol: k.look.bedVol, voVol: 2, fxVol: 1, still: 4,
    labelRead: 'required', // an order too long to glance at is read before he talks
    chat: { font: 'Jost', weight: '600', bg: ['#15171c', '#0b0c10'], bubble: '#2b2e36', label: 'rgba(240,240,240,0.55)' },
    grade: { saturation: 1.05, contrast: 1.05 },
  },
};
