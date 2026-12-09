// I. Fight night (reworked 2026-12-08, Konrad: "Pretty boring. And just corny and doesn't make sense"; "just say that person's name versus
// whatever the opponent is"). The roll is one fight card called by a ringside announcer who treats small moments as title fights with a
// straight face. The main event is the payoff clip: one fighter against the one thing they are visibly up against. Clips before it are the
// undercard, each a small bout of its own, so more of the roll gets in; a doubting chat is the pre-fight talk; one to three rounds; the
// honest result frozen on the payoff. Every call reads the moment (what they try, how it goes): the old reels were four empty calls
// ("In the red corner...", "Round one.") over one clip, 1.4 s of air between them.
// On screen, a flat broadcast package in two typefaces: the match-up on the hook (the fighter's tag, then the opponent's as "versus" is
// said), a small undercard label, a round band per round call, the result band on the freeze. Each graphic is one entrance (its parts two
// frames apart), eases out, holds still and reads in time; the lines of a graphic are stacked by their ink, 16 px apart.
import { fileURLToPath } from 'node:url';
import { VOICED, knobs, one } from '../looks.mjs';
import { text, createCanvas, stagger, tint, onFace, W, SAFE, FPS } from '../dress.mjs';
import { clearOf } from '../text.mjs';
import { soundFile } from '../sounds.mjs';

const PLATE = 'rgba(14,15,18,0.90)', TEXT = '#F3F0E8', MUTED = '#A7ABB1';
const RED = '#D7263D', BLUE = '#2F6FDE', BRASS = '#C9A54C'; // red: the fighter; blue: the opponent; brass: thin rules and small labels
const GOTHIC = { font: 'League Gothic', weight: '400', upper: true, color: TEXT, maxLines: 1 }; // names, numerals, the winner
const BARLOW = { font: 'Barlow Condensed', weight: '600', upper: true, maxLines: 1, spacing: 4 }; // labels (36 px, tracked 11 %; the 700 file does not draw)
const FROZEN = 6; // look.freeze.hold: the result frame holds to the end of the reel
const TAG = 132; // the height of a name tag in the match-up

const box = (w, h, fill) => { const c = createCanvas(w, h), x = c.getContext('2d'); x.fillStyle = fill; x.fillRect(0, 0, w, h); return c; };
// The faces on screen in shot s between reel times a and b (a clip's boxes carry the clip's own second).
const facesIn = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - s.t0 - 0.4 && f.t <= s.start + b - s.t0 + 0.4));
// How much of the band y..y+h covers faces from the brows down (the result band takes the top or the bottom, whichever covers less).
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
// The hook's match-up, "Main event. Sam versus the pull-up bar.": the two sides, and how far into the line (a share of its words) the
// fighter's name and "versus" are said, so each tag can come in as the announcer gets to it.
export const matchOf = say => {
  const m = /([^.,:;!?]+?)\s+(?:versus|vs\.?)\s+([^.!?]+)/i.exec(say ?? ''), ws = String(say ?? '').trim().split(/\s+/);
  if (!m) return null;
  const fighter = m[1].trim(), k = ws.findIndex(w => /^(?:versus|vs\.?)$/i.test(w));
  return { fighter, opponent: m[2].trim(), from: Math.max(0, k - fighter.split(/\s+/).length) / ws.length, vs: Math.max(0, k + 0.5) / ws.length };
};
// Two names for one side ("Sam" and "Sam", "the drummer" and "Drummer"), by whole words: "Al" is not in "the ball".
const same = (a, b) => { const [x, y] = [a, b].map(s => ` ${String(s ?? '').toLowerCase().replace(/^the\s+/, '').replace(/[^\p{L}\p{N}']+/gu, ' ').trim()} `); return x.trim() !== '' && y.trim() !== '' && (x.includes(y) || y.includes(x)); };
const said = (l, share) => l.t0 + (l.t1 - l.t0) * share; // when a share of a line's words has been said

// A full-width band with brass rules on its edges.
function band(h, tab) {
  const c = box(W, h, PLATE), x = c.getContext('2d');
  x.fillStyle = BRASS; x.fillRect(0, 0, W, 3); x.fillRect(0, h - 3, W, 3);
  if (tab) { x.fillStyle = tab; x.fillRect(0, 3, 12, h - 6); }
  return c;
}
// A name tag of the match-up: the plate wipes in with its corner's colour on its left edge, the name rises in two frames later, its words
// starting 34 px in (x 194, where the old strap's did).
const tagOf = (name, col, y, t0, t1, sound) => {
  const slab = box(name.width - 2 * name.margin + 58, TAG, PLATE), sx = slab.getContext('2d'); sx.fillStyle = col; sx.fillRect(0, 0, 10, TAG);
  return stagger([
    { image: slab, x: 160, y, t0, t1, enter: 'wipe', name: 'tag', read: 'chrome', ...(sound ? { sound } : {}) },
    { image: name, x: 194 - name.margin, y: stack(y, TAG, [name])[0], t0, t1, enter: { kind: 'rise', dist: 12, frames: 6 }, name: 'tag name' },
  ]);
};

function dress({ total, shots, lines, plan }) {
  const out = [], beats = plan.beats, last = beats.length - 1;
  const spanOf = b => { const mine = shots.filter(s => s.b === b); return mine.length ? [mine[0].t0, Math.max(...mine.map(s => s.t0 + s.dur))] : null; };
  const lineOf = b => lines.find(l => l.b === b);
  const match = matchOf(lineOf(0)?.text ?? beats[0]?.say), pay = shots.find(s => s.payoff) ?? shots.at(-1), pb = pay?.b ?? last;

  // E1. The match-up, low on the hook (as high as it must go to clear the faces): the fighter's tag (red edge) as their name is said,
  // then a small brass VS and the opponent's tag (blue edge) as the announcer says "versus", with a bell. All one graphic, so it moves
  // off a face as one. A face that leaves it no clear place (onFace, the house's test: a tenth of a face from the brows down) gets none:
  // the announcer says it anyway. It goes with the cut.
  const hook = shots[0], hl = lineOf(0);
  if (hook && !hook.card && match && hl) {
    const [, end] = spanOf(hook.b), st = { ...GOTHIC, size: 112, spacing: 2, maxWidth: 640 };
    // the VS on a small plate of its own: bare brass on bright footage did not read (2026-12-08, the first make)
    const red = text(match.fighter, st), blue = text(match.opponent, st), v = text('vs', { ...BARLOW, size: 36, color: BRASS }), vs = box(v.width - 2 * v.margin + 28, 48, PLATE);
    vs.getContext('2d').drawImage(v, 14 - v.margin, stack(0, 48, [v])[0]);
    const mid = 48 + 24, h = 2 * TAG + mid;
    const t0 = Math.max(hook.t0 + 0.3, said(hl, match.from)), tv = Math.max(t0 + 8 / FPS, Math.min(said(hl, match.vs), end - 1.2)), faces = facesIn(hook, t0, end);
    const top = clearOf(SAFE.y1 - h, h, faces);
    if (!onFace({ x: 160, y: top, w: Math.max(red.width, blue.width) - 2 * red.margin + 58, h }, faces)) {
      const first = tagOf(red, RED, top, t0, end), group = first[0].group;
      out.push(...first, ...[{ image: vs, x: 160, y: top + TAG + 12, t0: tv, t1: end, enter: 'fade', name: 'vs' }, ...tagOf(blue, BLUE, top + TAG + mid, tv + 2 / FPS, end, 'bell1')].map(l => ({ ...l, group })));
    }
  }

  // E2. Each undercard bout (a middle beat before the first round, on another item than the main event's, no chat): a small UNDERCARD
  // label between brass rules, low and off the faces, up from its line to the cut.
  const firstRound = beats.findIndex((b, i) => i > 0 && i < last && roundOf(lineOf(i)?.text));
  beats.forEach((beat, b) => {
    const s = shots.find(x => x.b === b), span = spanOf(b);
    if (!(b > 0 && b < last && (firstRound < 0 || b < firstRound)) || !span || !s || s.card || s.item?.id === pay?.item?.id || !lineOf(b)) return;
    const l = text('Undercard', { ...BARLOW, size: 36, color: TEXT }), c = box(l.width - 2 * l.margin + 48, 72, PLATE), x = c.getContext('2d');
    x.fillStyle = BRASS; x.fillRect(0, 0, c.width, 3); x.fillRect(0, 69, c.width, 3);
    x.drawImage(l, 24 - l.margin, stack(3, 66, [l])[0]);
    const t0 = Math.max(span[0] + 0.15, lineOf(b).t0 - 0.2), faces = facesIn(s, t0, span[1]), y = clearOf(SAFE.y1 - 72, 72, faces, { ...SAFE, y0: 470 });
    if (!onFace({ x: 160, y, w: c.width, h: 72 }, faces)) out.push({ image: c, x: 160, y, t0, t1: span[1], enter: 'wipe', name: 'undercard' });
  });

  // E3. A round band on each beat whose call is a round ("Round one", "Final round"): low, off the faces, a bell as it opens. It holds
  // just past the call (the line's first two words) and closes, so the call of what happens plays over clear footage. It opens with the
  // line, not the shot: a round on the clip the last line was still talking over starts seconds into its shot (2026-12-08, the hoop reel).
  beats.forEach((beat, b) => {
    const l = lineOf(b), r = b > 0 && b < last && !beat.card?.kind && roundOf(l?.text), span = r && spanOf(b);
    if (!span) return;
    const s = shots.find(x => x.b === b), t0 = Math.max(span[0] + 0.15, l.t0 - 0.2), t1 = Math.min(span[1], Math.max(t0 + 1.6, said(l, 2 / l.text.split(/\s+/).length) + 0.5));
    const words = createCanvas(W, 220), wx = words.getContext('2d');
    const parts = r === 'FINAL' ? [text('Final round', { ...GOTHIC, size: 112, spacing: 2 })] : [text('Round', { ...BARLOW, size: 36, color: BRASS }), text(String(r), { ...GOTHIC, size: 150 })];
    stack(3, 214, parts).forEach((y, k) => wx.drawImage(parts[k], Math.round((W - parts[k].width) / 2), y)); // inside the band's 3 px rules
    const y = clearOf(1010, 220, facesIn(s, t0, t1), { ...SAFE, y0: 470 }), exit = t1 < span[1] - 0.05 ? 'band' : undefined;
    out.push(...stagger([
      { image: band(220), x: 0, y, t0, t1, enter: 'band', exit, sound: 'bell1', name: 'round band', read: 'chrome' },
      { image: words, x: 0, y, t0, t1: exit ? t1 - 3 / FPS : t1, enter: { kind: 'rise', dist: 12, frames: 6 }, exit: exit && 'fade', name: 'round words' }, // gone before the band shuts
    ]));
  });

  // E4. The result, on the freeze: a flash and a glove thump on the frame, four frames of stillness, then the band rises (three bell
  // strikes), the winner settles in (the crowd), and the label and the method follow. The writer's payoff label is "winner, how"; the
  // band's edge is red when the fighter won, blue when the opponent did, none for a draw.
  const [who = '', ...how] = String(beats[pb]?.label ?? '').replace(/[.!?]+$/, '').split(',').map(x => x.trim());
  if (pay && !pay.card && who) {
    const fr = pay.effects?.find(e => e.kind === 'freeze'), l = lineOf(pb);
    const N = fr ? pay.t0 + fr.at : Math.max(pay.t0 + 0.5, (l?.t1 ?? pay.t0) - 0.35);
    const plain = /^(?:a\s+)?(?:draw|no contest|no decision|split decision)$/i.test(who), method = how.join(', ');
    const top = covers(930, 320, facesIn(pay, N, total)) > covers(SAFE.y0, 320, facesIn(pay, N, total)) ? SAFE.y0 : 930;
    const k = text(plain ? 'Result' : 'Winner', { ...BARLOW, size: 36, color: BRASS });
    const name = text(who, { ...GOTHIC, size: 150, spacing: 2, maxWidth: 760 }), m = method && text(method, { ...BARLOW, size: 48, color: MUTED, maxWidth: 760 });
    const [ky, ny, my] = stack(top + 3, 314, [k, name, ...(m ? [m] : [])]); // inside the band's 3 px rules
    const g = stagger([{ image: band(320, plain ? null : same(who, match?.fighter) || /^(?:the\s+)?challenger$/i.test(who) ? RED : BLUE), x: 0, y: top, t0: N + 4 / FPS, t1: total, enter: { kind: 'rise', dist: 60, frames: 8 }, soundAt: 0, sound: 'bell3', name: 'result band', read: 'chrome' }]);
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

// The sound under the card (genre-fight.md 4.3): the bed steps back under each round so the clip's own sound carries, unless the clip
// plays a song of its own (the engine has already turned that down to 0.1 under the bed); the round's clip comes up to full. The crowd
// murmurs under the hook. Three wooden knocks, the ten-second warning, 1.5 s before the result frame.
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

// The genre's own checks, few and exact: each one that fires costs a paid call. Each is worded as one of the engine's word breaks (WORDING
// in lib/ai.mjs: ': says "', ': the label "'), so a patch of the lines fixes it instead of a whole new plan. A label on another beat is
// not checked: dress() only draws the payoff's.
const CORNER = /\b(?:red|blue) corner\b/i, UNSEEN = /\b(?:camera|lens|filter|selfie|room|day|song|feelings?|mood)\b/i;
function lint(plan) {
  const out = [], bs = plan.beats ?? [], last = bs.length - 1, where = i => (i === 0 ? 'the hook' : i === last ? 'the payoff' : `beat ${i + 1}`);
  const hook = bs[0]?.say ?? '', m = matchOf(hook);
  if (!m) out.push(`the hook: says "${hook}", which is not the match-up. Say only the fighter, "versus" and the opponent`);
  else if (UNSEEN.test(m.opponent)) out.push(`the hook: says "${m.opponent}" for the opponent, which the fighter cannot be seen taking on. Name the thing they go at in the payoff clip`);
  bs.forEach((b, i) => {
    const c = CORNER.exec(`${b.say ?? ''} ${b.label ?? ''}`);
    if (c) out.push(`${where(i)}: says "${c[0]}". Call the fighter by name and the opponent by what it is`);
    if (i && i < last && roundOf(b.say) && b.say.replace(/^\W*(?:final round|round\s+\w+)\W*/i, '').split(/\s+/).filter(Boolean).length < 2) out.push(`${where(i)}: says "${b.say}" and nothing else. After the call, say what the fighter does in this moment and how the opponent takes it`);
  });
  if (last > 0 && !bs[last].label) out.push('the payoff: the label "" is empty. Print the result: the winner, a comma, then how');
  return out;
}

const STRIKE = t => `(0.30*sin(2*PI*1285*${t})*exp(-2.2*${t})+0.28*sin(2*PI*2250*${t})*exp(-2.8*${t})+0.13*sin(2*PI*3325*${t})*exp(-3.5*${t})+0.38*sin(2*PI*4520*${t})*exp(-4.5*${t})+0.08*sin(2*PI*5825*${t})*exp(-6*${t}))*(1-exp(-600*${t}))+0.2*(2*random(0)-1)*exp(-150*${t})`;
const KNOCK = t => `(0.7*sin(2*PI*820*${t})*exp(-55*${t})+0.5*sin(2*PI*1930*${t})*exp(-70*${t})+0.6*(2*random(0)-1)*exp(-140*${t}))`;
const SOUNDS = {
  // A boxing bell (partials measured from a CC0 recording): one strike as the match-up lands and as a round opens, three on the result.
  bell1: { synth: `aevalsrc=exprs='${STRIKE('t')}':s=48000,highpass=f=300`, secs: 1.8, vol: 0.5 },
  bell3: { synth: `aevalsrc=exprs='${STRIKE('t')}+gte(t,0.26)*${STRIKE('(t-0.26)')}+gte(t,0.52)*${STRIKE('(t-0.52)')}':s=48000,highpass=f=300,volume=0.6`, secs: 2.4, vol: 0.5 },
  glove: { synth: "aevalsrc=exprs='0.9*tanh(2.5*sin(2*PI*(92*t+28*(1-exp(-40*t)))))*exp(-18*t)+0.5*(2*random(0)-1)*exp(-60*t)':s=48000,highpass=f=60,lowpass=f=4200", secs: 0.4, vol: 0.7 },
  clapper: { synth: `aevalsrc=exprs='${KNOCK('t')}+gte(t,0.17)*${KNOCK('(t-0.17)')}+gte(t,0.34)*${KNOCK('(t-0.34)')}':s=48000,highpass=f=400,lowpass=f=6000`, secs: 0.6, vol: 0.5 },
  // Recorded crowds (assets/sfx/fight/CREDITS.md): a low murmur under the hook, the roar on the result.
  murmur: { file: 'crowd-murmur.m4a', vol: 0.18 },
  roar: { file: 'crowd-roar.m4a', vol: 0.45 },
};

const k = knobs(import.meta.url); // the quick knobs, in fight.json (the Studio edits them)

export default {
  name: 'Fight night',
  outline: k.outline,
  label: `Only on the payoff beat, "" on every other: the result printed on the frozen frame. The winner as the hook names them, one comma, then two to four words for how: by knockout, on points, or what the payoff shows. The fighter wins when the payoff shows them doing what they went at; against a doubt, a payoff that shows them at it at all is theirs. The opponent wins when the payoff shows it on top, or "still standing" when it truly is. When cannot_tell leaves it open, Draw, then what is true of both (both still standing, it goes the distance). Never invent a winner.`,
  // One shape for every roll: any roll has a payoff clip, so any roll has a main event (the "exhibition" fallback showed one clip and nothing else).
  subs: one('card', 'The match-up over the hook, up to two undercard bouts from the rest of the roll, a doubting chat shown silent if there is one, one to three rounds of the main event, and the honest result frozen on the payoff.'),
  // The announcer (Fish, about 2.2 words a second with breaths): lines of 5 to 11 words, 0.45 s of air round them, a reel of 16 to 26 s.
  target: k.target, beats: k.beats,
  // owner: 'on screen' (lib/ai.mjs brief): the fighter is called by the owner's first name, "Konrad versus a friend's doubt".
  words: k.words, lineMax: k.lineMax, owner: 'on screen', frame: ['round', 'against', 'versus', 'undercard', 'challenger'],
  // Fish Audio: an arcade announcer that reads as a ring announcer; safeFish is the plain low-risk pick for --safe-voices. The local stand-in is deep and slowed.
  voice: k.voice,
  bed: k.bed, captions: k.captions,
  effects: ['freeze'], effectsMax: 1,
  sounds: SOUNDS,
  dress, mix, lint,
  // The result frame holds to the end (FROZEN): gap/2 + outro <= 0.3 + freeze hold keeps a funny face at the very end of the payoff clip on
  // the freeze frame (test.mjs), and the result band gets about 3.5 s.
  look: { ...VOICED, lead: 0.5, gap: k.look.gap, outro: 2.6, subtitles: false, still: 4, clipVol: 0.5, voVol: 2.6, bedVol: k.look.bedVol, fxVol: 1,
    freeze: { hold: FROZEN, grey: false }, grade: { saturation: 1.06, contrast: 1.06 },
    chat: { bg: ['#111216', '#0B0C0E'], font: 'Barlow Condensed', weight: '600', caption: 'PRE-FIGHT', captionStyle: { font: 'Barlow Condensed', weight: '600', size: 36, spacing: 4, color: BRASS } } },
};
