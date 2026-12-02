// I. Fight night: the roll as one bout on a TV fight-night broadcast, called by a ring announcer (research: genre-fight.md). Someone
// against one thing they keep at (a song a chat doubts, a pull-up bar, a trick); rounds only where the roll has real attempts; the
// result is what the payoff really shows. Everything on screen is a flat broadcast package in two typefaces: the red-corner strap on
// the walkout (left out when it would cross a face), the corners card naming the two sides, a round band per round call, the result
// band on the freeze. Each graphic is one entrance (its parts two frames apart), eases out, holds still and reads in time; the lines of
// a graphic are stacked by their ink, 16 px apart.
import { fileURLToPath } from 'node:url';
import { VOICED } from '../looks.mjs';
import { text, plate, createCanvas, stagger, tint, W, H, SAFE, FPS } from '../dress.mjs';
import { clearOf } from '../text.mjs';
import { soundFile } from '../sounds.mjs';
import { replays } from '../pace.mjs';

const INK = '#0B0C0E', PLATE = 'rgba(14,15,18,0.90)', TEXT = '#F3F0E8', MUTED = '#A7ABB1';
const RED = '#D7263D', BLUE = '#2F6FDE', BRASS = '#C9A54C'; // red: the owner's corner; blue: the opponent; brass: thin rules and small labels
const GOTHIC = { font: 'League Gothic', weight: '400', upper: true, color: TEXT, maxLines: 1 }; // names, numerals, the winner
const BARLOW = { font: 'Barlow Condensed', weight: '600', upper: true, maxLines: 1, spacing: 4 }; // labels (36 px, tracked 11 %; the 700 file does not draw)
const FROZEN = 6; // look.freeze.hold: the result frame holds to the end of the reel

const box = (w, h, fill) => { const c = createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, w, h); return c; };
// The faces on screen in shot s between reel times a and b (a clip's boxes carry the clip's own second).
const facesIn = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - s.t0 - 0.4 && f.t <= s.start + b - s.t0 + 0.4));
// How much of the band y..y+h covers faces from the brows down.
const covers = (y, h, faces) => faces.reduce((n, f) => n + Math.max(0, Math.min(y + h, f.y + f.h) - Math.max(y, f.y + 0.3 * f.h)), 0);
// The rows a text canvas has ink in, [top, bottom): capitals sit high in a text() canvas (League Gothic 20 px above its middle at 150 px).
const inkOf = c => {
  const d = c.getContext('2d').getImageData(0, 0, c.width, c.height).data, row = y => d.subarray(y * c.width * 4, (y + 1) * c.width * 4).some((v, i) => i % 4 === 3 && v > 40);
  let t = 0, b = c.height; while (t < b - 1 && !row(t)) t++; while (b > t + 1 && !row(b - 1)) b--; return [t, b];
};
// Where each canvas goes (its top) so their ink stacks `gap` px apart, the whole stack centred in top..top+h.
const stack = (top, h, cs, gap = 16) => {
  const ink = cs.map(inkOf); let y = top + (h - ink.reduce((n, [a, b]) => n + b - a, 0) - gap * (cs.length - 1)) / 2;
  return ink.map(([a, b]) => { const at = Math.round(y - a); y += b - a + gap; return at; });
};
const NUM = { one: 1, two: 2, three: 3, four: 4, five: 5 };
const roundOf = say => { const m = /^\W*(final round|round\s+(\w+))/i.exec(say ?? ''); return !m ? null : /final/i.test(m[1]) ? 'FINAL' : NUM[m[2].toLowerCase()] ?? (Number(m[2]) || 1); };

// The corners card (card kind "tape"): each corner a column, its small coloured label over its name, both centred on the column (x 330 and
// 750, inside the safe area); the names top-aligned 24 px under the labels (their ink tops 50 apart), the block centred on the safe area's
// middle. No stats: the only facts a roll has for both sides are times, and a row of them was one more thing to work out.
const TAPE = { gap: 50, cols: [330, 750] }, SIZES = [112, 84, 64]; // both names at one size on the scale: the largest both fit at
// The card's ground: each corner's colour washing in from its side over the walkout's footage, which the renderer lays under it blurred
// and darkened (look.cardUnder); the labels and names are dress layers, placed by the names' height.
function drawCard() {
  const c = createCanvas(W, H), x = c.getContext('2d');
  for (const [from, col] of [[0, RED], [W, BLUE]]) {
    const g = x.createLinearGradient(from, 0, W / 2, 0); g.addColorStop(0, `${col}2e`); g.addColorStop(1, `${col}00`);
    x.fillStyle = g; x.fillRect(Math.min(from, W / 2), 0, W / 2, H);
  }
  return c;
}

// A full-width band with brass rules on its edges.
function band(h, tab) {
  const c = box(W, h, PLATE), x = c.getContext('2d');
  x.fillStyle = BRASS; x.fillRect(0, 0, W, 3); x.fillRect(0, h - 3, W, 3);
  if (tab) { x.fillStyle = tab; x.fillRect(0, 3, 12, h - 6); }
  return c;
}

function dress({ total, shots, lines, plan }) {
  const out = [], beats = plan.beats, last = beats.length - 1;
  const team = 'Home team'; // never the owner's name: nothing says the person in the walkout is the owner
  const tape = shots.find(s => s.card?.kind === 'tape'), foe = (tape?.card.text ?? '').replace(/[.!?]+$/, '');
  const spanOf = b => { const mine = shots.filter(s => s.b === b); return mine.length ? [mine[0].t0, Math.max(...mine.map(s => s.t0 + s.dur))] : null; };
  const lineOf = b => lines.find(l => l.b === b);

  // E1. The walkout strap: RED CORNER over the team name, low on the hook, off the faces; it goes with the cut. A face that fills the
  // hook leaves no clear place, and then there is no strap: the corners card names the side a second later.
  const hook = shots[0];
  if (hook && !hook.card) {
    const [, end] = spanOf(hook.b), t0 = hook.t0 + 0.3, faces = facesIn(hook, t0, end), h = 132;
    // the label's words start where the name's do (x 194): its plate has a tab of its own colour for the strap's red edge and padding
    const name = text(team, { ...GOTHIC, size: 112, spacing: 2, maxWidth: 540 }), label = plate('Red corner', { ...BARLOW, size: 36, color: TEXT }, { fill: RED, tab: RED, tabW: 12 });
    const top = clearOf(1000, h + label.height, faces, { ...SAFE, y0: 880 }), y = top + label.height;
    if (!covers(top, h + label.height, faces)) {
      const slab = box(Math.max(label.width, name.width - 2 * name.margin + 58), h, PLATE), sx = slab.getContext('2d'); sx.fillStyle = RED; sx.fillRect(0, 0, 10, h);
      out.push(...stagger([
        { image: slab, x: 160, y, t0, t1: end, enter: 'wipe', name: 'strap', read: 'chrome' },
        { image: name, x: 194 - name.margin, y: stack(y, h, [name])[0], t0, t1: end, enter: { kind: 'rise', dist: 12, frames: 6 }, name: 'strap name' },
        { image: label, x: 160, y: y - label.height, t0, t1: end, enter: 'fade', name: 'strap label' },
      ]));
    }
  }

  // E2. The corners card: the labels are up with the card, the two names rise in under them, red first; the block's ink is centred on
  // the safe area's middle, however many lines a name takes.
  if (tape) {
    const t0 = tape.t0 + 3 / FPS, t1 = tape.t0 + tape.dur, st = { ...GOTHIC, size: 112, spacing: 2, maxWidth: 340, maxLines: 2, lineHeight: 1 };
    const names = SIZES.map(size => [team, foe || 'The opponent'].map(s => text(s, { ...st, size }))).find((ns, k) => k === SIZES.length - 1 || ns.every(c => c.size === SIZES[k])), tall = Math.max(...names.map(c => inkOf(c)[1] - inkOf(c)[0]));
    const top = Math.round((SAFE.y0 + SAFE.y1 - TAPE.gap - tall) / 2); // the labels' ink top
    const g = stagger(names.map((c, k) => ({ image: c, x: Math.round(TAPE.cols[k] - c.width / 2), y: top + TAPE.gap - inkOf(c)[0], t0, t1, enter: { kind: 'rise', dist: 16, frames: 6 }, name: k ? 'tape blue' : 'tape red' })));
    out.push(...[['Red corner', RED], ['Blue corner', BLUE]].map(([s, color], k) => { const l = text(s, { ...BARLOW, size: 36, color }); return { image: l, x: Math.round(TAPE.cols[k] - l.width / 2), y: top - inkOf(l)[0], t0: tape.t0, t1, read: 'chrome', group: g[0].group, name: 'tape label' }; }), ...g);
  }

  // E4. A round band on each beat whose call is a round ("Round one", "Final round"): low, off the faces, a bell as it opens; the
  // announcer reads it, so it holds just past his call and closes.
  beats.forEach((beat, b) => {
    const r = b > 0 && b < last && !beat.card?.kind && roundOf(lineOf(b)?.text), span = r && spanOf(b);
    if (!span) return;
    const s = shots.find(x => x.b === b), t0 = span[0] + 0.15, l = lineOf(b), t1 = Math.min(span[1], Math.max(t0 + 1.6, (l?.t1 ?? 0) + 0.5));
    const words = createCanvas(W, 220), wx = words.getContext('2d');
    const parts = r === 'FINAL' ? [text('Final round', { ...GOTHIC, size: 112, spacing: 2 })] : [text('Round', { ...BARLOW, size: 36, color: BRASS }), text(String(r), { ...GOTHIC, size: 150 })];
    stack(3, 214, parts).forEach((y, k) => wx.drawImage(parts[k], Math.round((W - parts[k].width) / 2), y)); // inside the band's 3 px rules
    const y = clearOf(1010, 220, facesIn(s, t0, t1), { ...SAFE, y0: 470 }), exit = t1 < span[1] - 0.05 ? 'band' : undefined;
    out.push(...stagger([
      { image: band(220), x: 0, y, t0, t1, enter: 'band', exit, sound: 'bell1', name: 'round band', read: 'chrome' },
      { image: words, x: 0, y, t0, t1: exit ? t1 - 3 / FPS : t1, enter: { kind: 'rise', dist: 12, frames: 6 }, exit: exit && 'fade', name: 'round words' }, // gone before the band shuts
    ]));
  });

  // E6. The result, on the freeze: a flash and a glove thump on the frame, four frames of stillness, then the band rises (three bell
  // strikes), the winner settles in (the crowd), and the label and the method follow. The writer's payoff label is "winner, how".
  const pay = shots.find(s => s.payoff) ?? shots.at(-1), pb = pay?.b ?? last;
  if (pay && !pay.card) {
    const fr = pay.effects?.find(e => e.kind === 'freeze'), l = lineOf(pb);
    const N = fr ? pay.t0 + fr.at : Math.max(pay.t0 + 0.5, (l?.t1 ?? pay.t0) - 0.35);
    const [who, ...how] = String(beats[pb]?.label || l?.text || '').replace(/[.!?]+$/, '').split(',').map(x => x.trim());
    const plain = /^(draw|no contest|split decision)$/i.test(who ?? ''), red = /red corner/i.test(who ?? '');
    const winner = red ? team : foe && who && foe.toLowerCase().includes(who.toLowerCase()) ? foe : who || 'Result', method = how.join(', '); // the opponent by the card's name
    const top = covers(930, 320, facesIn(pay, N, total)) > covers(SAFE.y0, 320, facesIn(pay, N, total)) ? SAFE.y0 : 930;
    const k = text(plain ? 'Result' : 'Winner', { ...BARLOW, size: 36, color: BRASS });
    const name = text(winner, { ...GOTHIC, size: 150, spacing: 2, maxWidth: 760 }), m = method && text(method, { ...BARLOW, size: 48, color: MUTED, maxWidth: 760 });
    const [ky, ny, my] = stack(top + 3, 314, [k, name, ...(m ? [m] : [])]); // inside the band's 3 px rules
    const g = stagger([{ image: band(320, plain ? null : red ? RED : BLUE), x: 0, y: top, t0: N + 4 / FPS, t1: total, enter: { kind: 'rise', dist: 60, frames: 8 }, soundAt: 0, sound: 'bell3', name: 'result band', read: 'chrome' }]);
    const group = g[0].group, cx = im => Math.round((W - im.width) / 2);
    out.push(
      { ...tint('flash', { t0: N, amount: 0.45, sound: 'glove' }), group },
      ...g,
      { image: name, x: cx(name), y: ny, t0: N + 6 / FPS, t1: total, enter: { kind: 'zoom', frames: 5, scale: 1.12 }, sound: 'roar', group, name: 'result winner' },
      { image: k, x: cx(k), y: ky, t0: N + 8 / FPS, t1: total, enter: { kind: 'rise', dist: 12, frames: 6 }, group, name: 'result label' },
      ...(m ? [{ image: m, x: cx(m), y: my, t0: N + 8 / FPS, t1: total, enter: { kind: 'rise', dist: 12, frames: 6 }, group, name: 'result method' }] : []),
    );
  }
  return out;
}

// The sound under the bout (genre-fight.md 4.3): the bed steps back under each round so the clip's own sound carries, unless the clip
// plays a song of its own (the engine has already turned that down to 0.1 under the bed); the round's clip comes up to full. The crowd
// murmurs under the walkout, strap or not. Three wooden knocks, the ten-second warning, 1.5 s before the result frame.
const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const fx = (name, t) => ({ ...SOUNDS[name], file: soundFile(ROOT, 'fight', name, SOUNDS[name]), name, t });
function mix(tl, plan) {
  const last = plan.beats.length - 1;
  for (const s of tl.shots) {
    if (!(s.b > 0 && s.b < last) || s.kind !== 'video' || !roundOf(plan.beats[s.b]?.say) || (s.vol ?? 1) <= 0.1) continue;
    s.vol = 1;
    tl.music.push({ t0: s.t0, t1: s.t0 + s.dur, gain: 0.35, fade: 0.3 });
  }
  if (tl.shots[0]?.kind !== 'card') tl.fx.push(fx('murmur', tl.shots[0].t0 + 0.4));
  const pay = tl.shots.at(-1), fr = pay?.effects?.find(e => e.kind === 'freeze');
  // The result frame is inside the clip's footage (the timeline keeps every freeze there). With no face found near it, it goes back to
  // the last face the phone found up to 0.6 s before (a clip too short to start earlier puts its face moment there, before the last word).
  if (fr && pay.kind === 'video' && pay.clip > 0) {
    const seen = Math.max(...(pay.boxes ?? []).map(f => f.t - pay.start).filter(t => t >= 0.05 && t <= fr.at));
    if (fr.at - seen > 0.2 && fr.at - seen <= 0.6) fr.at = seen;
  }
  const t = fr && pay.t0 + fr.at - 1.5;
  if (t > tl.shots[0].t0 + tl.shots[0].dur) tl.fx.push(fx('clapper', t));
}

// fits (genre-fight.md 8.1): a bout needs a clip where someone keeps at something hard (their own music or knocks through much of it),
// two moments of it (a second such clip, or one of 8 s or more with two things happening), and something readable in the last third
// of one (a face scored 3 or more, a laugh or a shout, or a moment). Otherwise the one-round exhibition.
const SPAN = 0.4; // the share of the clip its sound must fill
function fits(usable) {
  const no = why => ({ ok: false, why, sub: 'exhibition' });
  const busy = i => { const ss = (i.desc?.sounds ?? []).filter(s => /bang|thud|knock/i.test(s.label) || (s.label === 'music' && i.desc?.clip_music === 'live')); return ss.reduce((n, s) => n + s.t1 - s.t0, 0) >= SPAN * i.dur; };
  const bouts = usable.filter(i => i.kind === 'video' && i.dur > 0 && busy(i));
  if (!bouts.length) return no('no clip where someone keeps at something hard: nothing to call a bout');
  const twice = bouts.length >= 2 || bouts.some(i => i.dur >= 8 && (i.desc?.moments ?? []).filter(m => m.t0 >= 1).length >= 2);
  if (!twice) return no(`${bouts[0].id} is the only bout and it is ${bouts[0].dur.toFixed(1)} s with one moment, so there is no second round`);
  const late = i => { const d = i.desc ?? {}, at = (2 * i.dur) / 3; return (d.faces ?? []).some(f => f.funny >= 3 && f.t1 >= at) || (d.sounds ?? []).some(s => /laugh|shout|cheer|scream/i.test(s.label) && s.t1 >= at) || (d.moments ?? []).some(m => m.t0 >= at); };
  const end = bouts.filter(late).sort((a, b) => (b.desc?.funny_score ?? 0) - (a.desc?.funny_score ?? 0))[0];
  if (!end) return no('no bout ends on anything readable: no face, laugh or moment in its last third');
  const doubt = usable.find(i => i.desc?.said_in_chat?.length);
  return { ok: true, why: `${end.id} is a bout with a second moment and an ending${doubt ? `, and ${doubt.id} is a chat that can doubt it` : ''}`, sub: 'match' };
}

// The writer's plan, checked against what this genre draws.
function lint(plan, { usable = [] } = {}) {
  const out = [], bs = plan.beats ?? [], last = bs.length - 1;
  if (!bs.some(b => b.card?.kind === 'tape')) out.push('there is no tale-of-the-tape card: a card of kind "tape" right after the hook, its text the opponent');
  if (last > 0 && !bs[last].label) out.push('the payoff has no label: the result as the broadcast prints it, the winner, a comma, then how');
  const bout = bs[last]?.shots?.[0]?.item;
  bs.forEach((b, i) => {
    if (b.label && i !== last) out.push(`beat ${i + 1} has a label. Only the payoff has one, the result`);
    if (b.role === 'montage') out.push(`beat ${i + 1} is a montage. The reel shows only the bout and a chat that doubts it`);
    // An exhibition is one clip: a rewrite that pads it with other clips (to show more of the roll) now scores worse than the draft it rewrites.
    // A bout clip too short for the walkout and the result without showing the same seconds twice gives the walkout another item (P7).
    if (plan.sub === 'exhibition' && !(i === 0 && replays([{ ...b, shots: [{ item: bout, start: 0 }] }, ...bs.slice(1)], usable))) for (const s of b.shots ?? []) if (s.item !== bout) out.push(`beat ${i + 1} shows ${s.item}. An exhibition shows only the bout clip, ${bout}`);
  });
  return out;
}

const STRIKE = t => `(0.30*sin(2*PI*1285*${t})*exp(-2.2*${t})+0.28*sin(2*PI*2250*${t})*exp(-2.8*${t})+0.13*sin(2*PI*3325*${t})*exp(-3.5*${t})+0.38*sin(2*PI*4520*${t})*exp(-4.5*${t})+0.08*sin(2*PI*5825*${t})*exp(-6*${t}))*(1-exp(-600*${t}))+0.2*(2*random(0)-1)*exp(-150*${t})`;
const KNOCK = t => `(0.7*sin(2*PI*820*${t})*exp(-55*${t})+0.5*sin(2*PI*1930*${t})*exp(-70*${t})+0.6*(2*random(0)-1)*exp(-140*${t}))`;
const SOUNDS = {
  // A boxing bell (partials measured from a CC0 recording): one strike as a round opens, three on the result.
  bell1: { synth: `aevalsrc=exprs='${STRIKE('t')}':s=48000,highpass=f=300`, secs: 1.8, vol: 0.5 },
  bell3: { synth: `aevalsrc=exprs='${STRIKE('t')}+gte(t,0.26)*${STRIKE('(t-0.26)')}+gte(t,0.52)*${STRIKE('(t-0.52)')}':s=48000,highpass=f=300,volume=0.6`, secs: 2.4, vol: 0.5 },
  glove: { synth: "aevalsrc=exprs='0.9*tanh(2.5*sin(2*PI*(92*t+28*(1-exp(-40*t)))))*exp(-18*t)+0.5*(2*random(0)-1)*exp(-60*t)':s=48000,highpass=f=60,lowpass=f=4200", secs: 0.4, vol: 0.7 },
  clapper: { synth: `aevalsrc=exprs='${KNOCK('t')}+gte(t,0.17)*${KNOCK('(t-0.17)')}+gte(t,0.34)*${KNOCK('(t-0.34)')}':s=48000,highpass=f=400,lowpass=f=6000`, secs: 0.6, vol: 0.5 },
  // Recorded crowds (assets/sfx/fight/CREDITS.md): a low murmur under the walkout, the roar on the result.
  murmur: { file: 'crowd-murmur.m4a', vol: 0.18 },
  roar: { file: 'crowd-roar.m4a', vol: 0.45 },
};

export default {
  name: 'Fight night',
  outline: `STYLE: FIGHT NIGHT

The roll is one bout on a TV fight-night broadcast, called by a ring announcer: one person against what stands in their way. When a chat doubts them, the opponent is the doubt itself (A friend's doubt), never a name or the thing doubted; otherwise it is the one thing they keep at (a pull-up bar, a hill). The joke is a real broadcast taken seriously for something small, and an honest result.

The premise names the opponent and how the bout ends. The spine is the bout and nothing else: the clips where the person goes at the opponent, and a chat that doubts them. Leave every other item out, however funny.

The announcer says only his calls, one short line each, and never the owner's name.
- The hook is the walkout: the bout clip before the first real attempt, as the person squares up. Line: "In the red corner..."
- Then a card of kind "tape" with shots [], its text the opponent in one to three words. Line: "And in the blue corner... <the opponent>."
- A chat that doubts the person comes next, shown silent: the pre-fight talk.
- Then one round per real attempt, in time order, one shot each: a second clip of the bout, or a later moment of the same clip. When the opponent is a doubt, only what was filmed after the chat is an attempt: what came before it is not in the bout. A round's line is only its call: the word round and its number in words, or final round for the last of two or more. One attempt is an exhibition: no round call, the walkout goes to the result. The last round is the payoff clip a few seconds before its moment.
- The payoff is the moment the bout is decided, with effects [{"kind": "freeze", "at": -1}]. Its line calls the result in a few plain words and says the words of its label.

Start every clip after any heard words that hold a name or a swear.

From other rolls, never reuse: "A draw. The canoe stays on the car." "Winner by knockout, the red corner!"`,
  label: `Only on the payoff beat, "" on every other: the result the broadcast prints on the frozen frame. The winner, one comma, then two to four plain words for what the payoff shows. The winner is RED CORNER when the payoff shows the person doing what they went at, the opponent as on the card when it shows the opponent on top. Against a doubt that they never would, a payoff that shows them at it at all is RED CORNER, and the words after the comma say only what is seen. When it shows neither, DRAW, or NO CONTEST when something else stops it: never invent a winner.`,
  subs: [
    { id: 'match', name: 'match', shape: 'The walkout on the bout clip, the tale-of-the-tape card naming the opponent, the doubting chat shown silent if the roll has one, one round per real attempt in time order, and the result frozen on the payoff.' },
    // The plain fallback, written only when fits() says the roll has no second round (or --sub asks for it), never by the day's rotation.
    { id: 'exhibition', name: 'exhibition', fallback: true, shape: 'One short bout and no second attempt, so an exhibition with no round call: the walkout on the bout clip, the tale-of-the-tape card, then the honest result frozen on the bout\'s moment. The bout clip shows in the walkout and again in the result when it is long enough that the result shows none of the walkout\'s seconds; when it is not, the walkout is the picture of the person just before it. Nothing else is shown, even when the roll has other good clips.' },
  ],
  fits,
  // The announcer (am_onyx slowed) says about 2.2 words a second with breaths: a call of two words is a 2.5 s beat, the blue-corner line 3.5 s.
  target: { thin: 16, short: 22, full: 26 }, beats: { thin: [4, 5], short: [4, 6], full: [4, 7] },
  words: { thin: 18, short: 22, full: 24 }, lineMax: 8, owner: true,
  cards: { tape: 'the tale of the tape, right after the hook: its text is the opponent, one to three words; the announcer names it' }, cardMax: 1,
  // Fish Audio: an arcade announcer that reads as a ring announcer; safeFish is the plain low-risk pick for --safe-voices. The local stand-in is deep and slowed.
  voice: { voice: 'am_onyx', speed: 1.05, age: 0.86, fish: { id: '88872b3d83694d8490b55d75480205a0', speed: 1.0 }, safeFish: { id: '4c6a6762e4ac4bdebdb4fa8525d054a2', speed: 1.0 } },
  bed: 'fight', captions: 'none',
  effects: ['freeze'], effectsMax: 1,
  sounds: SOUNDS,
  drawCard, dress, mix, lint,
  // 0.7 s of breath round every call. The result frame holds to the end (FROZEN): gap/2 + outro <= 0.3 + freeze hold keeps a funny face at
  // the very end of the payoff clip on the freeze frame (test.mjs), and the result band gets about 3.5 s.
  look: { ...VOICED, lead: 0.8, gap: 1.4, outro: 2.6, subtitles: false, still: 4, clipVol: 0.5, voVol: 2.6, bedVol: 0.42, fxVol: 1, cardGrain: 0,
    freeze: { hold: FROZEN, grey: false }, grade: { saturation: 1.06, contrast: 1.06 },
    chat: { bg: ['#111216', INK], font: 'Barlow Condensed', weight: '600', caption: 'PRE-FIGHT', captionStyle: { font: 'Barlow Condensed', weight: '600', size: 36, spacing: 4, color: BRASS } } },
};
