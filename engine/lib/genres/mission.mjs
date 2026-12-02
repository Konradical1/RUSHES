// J. An open-world crime game from the PS2 days. The player's contact rings with a job that someone in the roll really set (a chat that
// doubts it, a dare said out loud); its name opens the reel, each step prints an order in the subtitle line, and it ends on "mission
// passed!" with the real time it took, or wasted or busted. A roll where nobody asked for anything gets the plain fallback, free roam:
// the contact on the phone and the day's real times, no job and no end screen. No real game's logo, lettering, map or money.
// Research: scratchpad/research/genre-mission.md (punch list section 7, sounds section 5, licence check at its end).
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { GlobalFonts } from '@napi-rs/canvas';
import { VOICED, ASK, threadOf } from '../looks.mjs';
import { text, panel, createCanvas, tint, W, SAFE, FPS } from '../dress.mjs';
import { readTime, shareTime, reads, shown, saysOf, sentences } from '../text.mjs';

// Of Passion One's two files only the one registered last draws as "Passion One" (README); the Black is wanted, under its own name.
GlobalFonts.registerFromPath(path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'fonts', 'PassionOne-Black.ttf'), 'Passion One Black');

// GTA V's HUD colours (FiveM hud-colors): white text, one keyword coloured by what it is; San Andreas' gold for "mission passed!".
const INK = '#F0F0F0', GREY = '#9B9B9B', GOLD = '#E3C066', RED = '#E03232';
const KEY = { place: '#F0C850', friend: '#5DB6E5', target: RED, pickup: '#72CC72' };
const JOST = { font: 'Jost', weight: '600' }, BLACK = { font: 'Passion One Black', weight: '900' };
const EDGE = { stroke: 4, strokeColor: '#000000', drop: { x: 0, y: 3, blur: 6, color: 'rgba(0,0,0,0.6)' } }; // the one outline, the one shadow
const LEAD = 3, RING = 1.3; // the first word comes LEAD s in: the title (or the day) is read first, the phone rings RING s before he talks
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
function when(taken) {
  const d = near(taken), day = text(weekday(taken), { font: 'Kaushan Script', weight: '400', size: 84, color: INK, ...EDGE }); // the edge: white script over a pale wall
  const hr = text(d.toLocaleString('en-US', { hour: 'numeric' }).toUpperCase(), { ...JOST, ...EDGE, size: 36, tracking: 0.12 });
  const c = createCanvas(Math.max(day.width, hr.width), day.height + hr.height - 34), x = c.getContext('2d');
  x.drawImage(day, c.width - day.width, 0);
  x.drawImage(hr, c.width - hr.width, day.height - 34);
  return c;
}

// How long the job took: from the item that set it to the payoff, the way the game's end screen gives the mission's time.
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

// ---------------------------------------------------------------- what the roll holds

// A job needs a task: something someone said or wrote that was then done or not done. A chat or a heard line that asks, dares or doubts,
// with a clip after it that shows how it went.
const asks = it => [...(it?.desc?.said_in_chat ?? []), ...(it?.desc?.heard ?? []).map(h => h.text)].some(s => ASK.test(s));
function fits(usable) {
  const clips = usable.filter(i => i.kind === 'video').length, task = threadOf(usable, asks);
  if (usable.length < 3 || !clips) return { ok: false, why: `${usable.length} items and ${clips} clips are too few for a job with steps`, sub: 'roam' };
  if (!task) return { ok: false, why: 'nobody in the roll asks, dares or doubts anything that a later clip can answer, in a chat or out loud, so there is no job to give', sub: 'roam' };
  return { ok: true, why: `${task.desc.said_in_chat?.length ? 'a chat' : 'something said'} in ${task.id} sets a job` };
}

// ---------------------------------------------------------------- the layers

// How much of the faces from the brows down a box covers (face boxes are grown up over the hair, which may be covered).
const onFaces = (b, faces) => faces.reduce((a, f) => a + Math.max(0, Math.min(b.x + b.w, f.x + f.w) - Math.max(b.x, f.x)) * Math.max(0, Math.min(b.y + b.h, f.y + f.h) - Math.max(b.y, f.y + 0.3 * f.h)), 0);

function dress({ total, shots, lines, plan }) {
  const out = [], roam = plan.sub === 'roam', first = shots[0], last = shots.at(-1), hookB = first.b, payB = last.b;
  // A beat folded into the one before (the same photo or chat twice in a row) has no shot of its own: it spans the shot still on screen.
  const span = b => { const ss = shots.filter(s => s.b === b); if (!ss.length) ss.push(shots.findLast(s => s.b < b)); return [ss[0].t0, ss.at(-1).t0 + ss.at(-1).dur]; };
  // The faces on screen between two reel times: the samples inside the window plus the nearest one on each side.
  const facesIn = (t0, t1) => shots.filter(s => s.t0 < t1 && s.t0 + s.dur > t0).flatMap(s => {
    const a = s.start + Math.max(0, t0 - s.t0), b = s.start + Math.min(s.dur, t1 - s.t0), ts = [...new Set(s.faces.map(f => f.t).filter(t => t != null))].sort((p, q) => p - q);
    const keep = new Set([...ts.filter(t => t >= a && t <= b), ts.findLast(t => t < a), ts.find(t => t > b)]);
    return s.faces.filter(f => f.t == null || keep.has(f.t));
  });
  const clear = (box, t0, t1) => onFaces(box, facesIn(t0, t1)) < 0.08 * box.w * box.h;
  // Where a centred block of h px sits off the faces: in the headline band (y 560 to 1000) if it can, else above it, else where it covers least.
  const spot = (w, h, t0, t1) => {
    const x = Math.round((W - w) / 2), f = facesIn(t0, t1), cost = y => onFaces({ x, y, w, h }, f), ys = [];
    for (let y = 560; y + h <= 1000; y += 20) ys.push(y);
    for (let y = 540; y >= SAFE.y0; y -= 20) ys.push(y);
    return ys.find(y => cost(y) < 0.08 * w * h) ?? ys.reduce((p, q) => (cost(q) < cost(p) ? q : p));
  };
  const labelOf = b => shown(plan.beats[b]?.label ?? '');
  const lineOf = b => lines.find(l => l.b === b), hookLine = lineOf(hookB), payLine = lineOf(payB);
  const footage = b => b !== hookB && b !== payB && shots.some(s => s.b === b && s.kind !== 'card');

  // 1. The opening, read before anyone talks: the mission's name (free roam has none). Whole on the first frame (the thumbnail), off the
  // faces; it has gone before the phone comes up, so the two never share the screen. It stays its reading time and then fades over 6 frames.
  const name = !roam && labelOf(hookB);
  const open = name ? text(name, { ...BLACK, size: 112, color: INK, stroke: 8, strokeColor: '#000000', maxWidth: 760, maxLines: 2 }) : null;
  const openUp = open ? readTime(name) + 6 / FPS : 0, phoneIn = Math.max(0.2, (hookLine?.t0 ?? LEAD) - RING, open ? openUp + 0.1 : 0);
  if (open) {
    const t1 = Math.min((hookLine?.t0 ?? LEAD) - 0.1, phoneIn - 0.05);
    out.push({ image: open, x: Math.round((W - open.width) / 2), y: spot(open.width, open.height, 0, t1), t0: 0, t1, exit: { kind: 'fade', frames: 6 }, name: 'opening' });
  }

  // 2. The call: the phone rises in the bottom corner that covers less face (the right on a tie) and rings; he talks; it drops away as he
  // hangs up.
  if (hookLine) {
    const ph = phone(), y = CORNER - ph.height, [, hookEnd] = span(hookB), t1 = Math.min(hookLine.t1 + 0.4, hookEnd - 0.05), f = facesIn(phoneIn, t1);
    const x = [SAFE.x1 - ph.width, SAFE.x0].reduce((p, q) => (onFaces({ x: q, y, w: ph.width, h: ph.height }, f) < onFaces({ x: p, y, w: ph.width, h: ph.height }, f) ? q : p));
    out.push({ image: ph, x, y, t0: phoneIn, t1, enter: { kind: 'rise', frames: 9, dist: 90 }, exit: { kind: 'rise', frames: 6, dist: 90 }, sound: 'ring', read: 'chrome', name: 'phone' });
  }

  // 3. When the day moves on: the weekday and the hour at the bottom right on a step whose picture is from another day or hours later
  // than the one before. Never on the call, a chat or the payoff, never on a face, never when his line already names the day (the same
  // fact twice on screen), and only when the step is long enough to read it.
  let told = first.item?.taken;
  for (const b of [...new Set(shots.map(s => s.b))].filter(footage)) {
    const s = shots.find(x => x.b === b && x.kind !== 'card'), taken = s.item?.taken, [t0, t1] = span(b);
    if (!taken || (told && Math.abs(new Date(taken) - new Date(told)) < 2 * 36e5 && near(taken).getDay() === near(told).getDay())) continue;
    if (new RegExp(`\\b${weekday(taken)}\\b`, 'i').test(lineOf(b)?.text ?? '')) { told = taken; continue; }
    const card = when(taken), box = { x: SAFE.x1 - card.width, y: CORNER - card.height, w: card.width, h: card.height }, up = Math.max(2, readTime(saysOf(card)) + 6 / FPS);
    if (t1 - t0 < up + 0.3 || !clear(box, t0, t0 + up)) continue;
    out.push({ image: card, x: box.x, y: box.y, t0: t0 + 0.15, t1: t0 + 0.15 + up, enter: { kind: 'slide', from: 'right', dist: 20, frames: 9 }, exit: { kind: 'fade', frames: 6 }, name: 'when' });
    told = taken;
  }

  // 4. The ending: when it lands and what it says. A pass waits until the payoff's moment has played after his last word and the screen
  // can still be read before the reel ends; a fail lands where the clip slows down.
  const verdict = roam ? null : /wasted|busted|passed/i.exec(labelOf(payB))?.[0].toLowerCase() ?? 'passed';
  const task = !roam && shots.find(s => asks(s.item))?.item, row = verdict === 'passed' && task?.taken && last.item?.taken ? took(task.taken, last.item.taken) : null;
  const passed = 'mission passed!', screen = row ? 0.47 + Math.max(readTime(passed), 0.27 + readTime(row)) : 0.2 + readTime(passed);
  const slow = last.effects.find(e => e.kind === 'slowmo' || e.kind === 'freeze'), said = payLine ? payLine.t1 + 0.4 : last.t0 + 0.6;
  const E = !verdict ? total : verdict !== 'passed' ? Math.min(total - 3, Math.max(said, slow ? last.t0 + slow.at + 0.3 : said)) : Math.max(said, total - screen - 0.15);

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
    const by = SLOT - image.height + (x.obj ? 12 : 8), bx = Math.round((W - image.width) / 2); // the bottom slot, unless it is on a face
    out.push({ image, x: bx, y: clear({ x: bx, y: by, w: image.width, h: image.height }, x.t0, x.t1) ? by : spot(image.width, image.height, x.t0, x.t1), t0: x.t0, t1: x.t1, enter: x.obj ? 'rise' : swap ? 'cut' : { kind: 'fade', frames: 5 },
      ...(cutAway ? { exit: 'cut' } : x.obj && x.t1 < x.cut - 0.05 ? { exit: { kind: 'fade', frames: 6 } } : {}), ...(x.obj && x.first ? { read: 'required' } : {}), name: x.obj ? 'objective' : 'subtitle' });
  });

  // 6. The end screen. Passed: the picture dims and greys a little, a soft band, "mission passed!" in gold, and under it the real time
  // the job took. Wasted: the picture drains to grey, a steel bar is struck and the word lands flat red with one flash. Busted: dark, white.
  if (!verdict) return out;
  const group = 'end';
  if (verdict === 'passed') {
    const head = text(passed, { ...BLACK, size: 84, color: GOLD, stroke: 6, strokeColor: '#000000', maxWidth: 760, maxLines: 1 });
    const r = row && total - (E + 0.47) >= readTime(row) && text(row, { ...JOST, ...EDGE, size: 48, tracking: 0.06 }), y = spot(head.width, head.height + (r ? r.height - 18 : 0), E, total);
    out.push(tint('dim', { t0: E, amount: 0.28 }), tint('grey', { t0: E, amount: 0.35 }));
    out.push({ image: band(340, 0.55), x: 0, y: y + Math.round((head.height + (r ? r.height - 18 : 0)) / 2) - 170, t0: E, t1: total, enter: { kind: 'fade', frames: 9 }, group, read: 'chrome', name: 'end band' });
    out.push({ image: head, x: Math.round((W - head.width) / 2), y, t0: E + 0.2, t1: total, enter: { kind: 'zoom', scale: 0.96, frames: 12 }, sound: 'passed', group, name: 'mission passed' });
    if (r) {
      out.push({ image: r, x: Math.round((W - r.width) / 2), y: y + head.height - 18, t0: E + 0.47, t1: total, enter: { kind: 'rise', frames: 9, dist: 10 }, group, name: 'time taken' });
    }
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

// A three-note ringtone played twice, like a marimba, with a fourth-harmonic tick and a short echo.
const note = (a, f) => `gte(t,${a})*(sin(2*PI*${f}*(t-${a}))*exp(-9*(t-${a}))+0.22*sin(2*PI*${f * 4}*(t-${a}))*exp(-28*(t-${a})))`;
const RINGTONE = `aevalsrc='0.32*(${[[0, 1318.5], [0.14, 987.8], [0.28, 1174.7], [0.56, 1318.5], [0.7, 987.8], [0.84, 1174.7]].map(([a, f]) => note(a, f)).join('+')})':s=48000,aecho=0.8:0.5:45:0.18,volume=15.0dB`;
// Brass stabs on B flat major 9 from detuned saws (two short, one held), a kick under each and a cymbal wash.
const saw = f => `2*(${f}*t-floor(0.5+${f}*t))`;
const stab = (a, b, d, fs) => fs.map(f => `gte(t,${a})*lt(t,${b})*(${saw(f)}+0.7*${saw(f * 1.006)}+0.5*${saw(f / 2)})*exp(-${d}*(t-${a}))*min(1,(t-${a})*70)*min(1,(${b}-t)*30)`);
const kick = a => `gte(t,${a})*sin(2*PI*(50*(t-${a})+5*(1-exp(-30*(t-${a})))))*exp(-7*(t-${a}))`;
const CHORD = [233.08, 293.66, 349.23, 440];
const STAB = `aevalsrc='0.10*(${[...stab(0, 0.14, 6, CHORD), ...stab(0.2, 0.34, 6, CHORD), ...stab(0.42, 2.35, 1.6, [...CHORD, 523.25])].join('+')})+0.9*(${[0, 0.2, 0.42].map(kick).join('+')})+0.22*(2*random(0)-1)*gte(t,0.42)*exp(-2.2*(t-0.42))':s=48000,lowpass=f=3200,aecho=0.8:0.55:90|160:0.25|0.15,volume=5.5dB`;

export default {
  name: 'Mission (open-world game job)',
  outline: `STYLE: MISSION

The roll is played as an open-world crime game from the PS2 days. Every line is the player's contact on the phone: an older man, tired and dry, giving orders he has given a hundred times. He calls the player "you" and never says who the player is. He talks about what you are doing, never about the picture: no shot, camera, clip, footage or frame. He talks in plain whole sentences, one or two short ones a line. The humour is his patience running out, never a joke about the picture.

The job variant. Someone in the roll asked for something, dared it or doubted it, in a chat or out loud. That is the job, and the story is whether it got done. The hook is his call over the payoff clip's wind-up: he gives the job as an order and says who doubts it, without quoting them. When a chat set the job, it comes right after the call, a beat with no line; what happened before it is left out. Each other spine beat is a step on the way or a detour from it: his line says what you are doing there and ends on an order, which is also its label. The payoff shows how it went; his last line, two to five words, agrees with it.

The roam variant is the plain fallback: no job, no mission name, no orders, no end screen. He calls to check in on the one thing you are doing in the payoff clip and says it plainly. His last line, two to four words, gives up, and the clip plays out after it.

Effects, two at most: a punch on a face scored 4 or 5, and on WASTED a slowmo at the second it goes wrong.

From other rolls, never reuse: "Somebody wrote that you won't lift the canoe. Lift the canoe." "That's a pizza. The canoe is outside."`,
  label: `The game's own text. Job variant: on the hook, the mission's name, one to three words for what was asked ("Canoe Day"); on each step or detour, the order his line ends on, at most four words and 20 letters ("Lift the canoe."); on the payoff, exactly PASSED when it got done, WASTED only when the clip plainly shows it going harmlessly wrong, BUSTED only when someone plainly catches the player at it. A chat beat has "". Roam variant: "" on every beat.`,
  subs: [
    { id: 'job', name: 'job', shape: 'The call over the payoff clip\'s wind-up passes on what someone in the roll asked, dared or doubted; the chat that set it, on its own; one or two steps or detours, each line ending on an order; the payoff shows whether it got done.' },
    // the plain fallback: written only when fits() names it (a roll with no task) or --sub asks for it, never by the day's rotation
    { id: 'roam', name: 'free roam', fallback: true, shape: 'The plain fallback: no job, no mission name, no orders, no end screen. The contact checks in on the one thing the player does in the payoff clip and says it plainly; the clip plays out after his last word.' },
  ],
  fits,
  lint,
  target: { thin: 20, short: 26, full: 30 }, beats: { thin: [3, 4], short: [4, 5], full: [4, 6] },
  words: { thin: 16, short: 22, full: 26 }, lineMax: 9, you: true, // the contact talks to the player (decision 17)
  // Fish "Frank" (Fish Official, an older New York voice) through a phone's band; "Beau" (Fish Official) for --safe-voices. Slowed: the
  // old voice ran 3.4 words a second against 1.8 to 2.6 (pacing notes).
  voice: { voice: 'am_fenrir', speed: 0.8, age: 0.92, fish: { id: 'ec9989569fe64051a09963b104dedb7f', speed: 0.9 }, safeFish: { id: '732ea755bd9e446eb31dc79966b50428', speed: 0.9 }, filter: 'phone' },
  bed: 'mission', captions: 'none', owner: true,
  effects: ['punch', 'slowmo'], effectsMax: 2,
  sounds: {
    ring: { synth: RINGTONE, secs: 1.2, vol: 0.6 },
    passed: { synth: STAB, secs: 2.4, vol: 0.85 },
    // a 0.35 s swell into a struck steel bar (196 / 540 / 1059 / 1751 Hz) and a low boom: the word lands on the strike
    wasted: { synth: "aevalsrc='0.4*(2*random(0)-1)*lt(t,0.35)*pow(t/0.35,4)+gte(t,0.35)*(0.55*sin(2*PI*196*(t-0.35))*exp(-1.6*(t-0.35))+0.4*sin(2*PI*540.2*(t-0.35))*exp(-2.6*(t-0.35))+0.25*sin(2*PI*1059.2*(t-0.35))*exp(-4*(t-0.35))+0.15*sin(2*PI*1750.9*(t-0.35))*exp(-6*(t-0.35))+0.9*sin(2*PI*(48*(t-0.35)-6*(t-0.35)*(t-0.35)))*exp(-2.2*(t-0.35))+0.3*(2*random(1)-1)*exp(-40*(t-0.35)))':s=48000,aecho=0.8:0.6:120|240:0.3|0.18,volume=0.0dB", secs: 2.6, vol: 0.85 },
    // a 0.22 s noise swell into a falling thud: busted lands on it
    thud: { synth: "aevalsrc='0.35*(2*random(0)-1)*lt(t,0.22)*pow(t/0.22,3)+gte(t,0.22)*(0.95*sin(2*PI*(62*(t-0.22)-16*(t-0.22)*(t-0.22)))*exp(-5.5*(t-0.22))+0.45*(2*random(1)-1)*exp(-30*(t-0.22)))':s=48000,lowpass=f=2600,aecho=0.7:0.4:70:0.22,volume=10.8dB", secs: 1.1, vol: 0.9 },
  },
  dress,
  look: {
    ...VOICED, subtitles: false, lead: LEAD, gap: 0.9, outro: 4, clipVol: 0.22, bedVol: 0.3, voVol: 2, fxVol: 1, still: 4,
    labelRead: 'required', // an order too long to glance at is read before he talks
    chat: { font: 'Jost', weight: '600', bg: ['#15171c', '#0b0c10'], bubble: '#2b2e36', label: 'rgba(240,240,240,0.55)' },
    grade: { saturation: 1.05, contrast: 1.05 },
  },
};

// The genre's own rule check: what the labels may be, per variant, an order his line does not say, and the picture named as such.
const PICTURE = /\b(?:the|this|that|on) (?:shot|camera|clip|footage|frame)\b/i;
export function lint(plan) {
  const out = [], beats = plan.beats ?? [], n = beats.length, roam = plan.sub === 'roam';
  beats.forEach((b, i) => {
    const label = shown(b.label ?? ''), where = i === 0 ? 'the hook' : i === n - 1 ? 'the payoff' : `beat ${i + 1}`, words = label.split(' ').filter(Boolean).length;
    const seen = PICTURE.exec(b.say ?? '');
    if (seen) out.push(`${where}: he talks about "${seen[0]}". He is on the phone, not watching a video: say what you are doing`);
    if (roam) { if (label) out.push(`${where}: free roam has no mission name, orders or end screen. Its label is ""`); return; }
    if (i === n - 1) { if (!/^(PASSED|WASTED|BUSTED)$/.test(label.toUpperCase())) out.push('the payoff\'s label is PASSED, WASTED or BUSTED, nothing else'); return; }
    if (i === 0) { if (!label || words > 3 || label.length > 16) out.push('the hook\'s label is the mission\'s name: one to three words, 16 letters at most'); return; }
    if (label && (words > 4 || label.length > 20)) out.push(`${where}: the order "${label}" is ${label.length} letters. Four words and 20 letters at most`);
    else if (label && b.say && !reads(b.say, label)) out.push(`${where}: his line does not give the order "${label}". End the line on it`);
  });
  return out;
}
