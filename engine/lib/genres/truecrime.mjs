// M. True crime: a calm documentary narrator tells one harmless thing from the roll as a case, completely straight. The seriousness is the joke.
// Dressed the way streaming documentaries are (research: genre-truecrime.md, sections 2 and 7), with fewer things than before: an archival
// grade on everything before the payoff and colour on the payoff; a typed super on each piece of evidence with its real day and minute;
// one title card on black ("CASE FILE", what the case is about, one red rule) with a low boom; the chat rebuilt
// as plain bubbles; subtitles on a flat plate; and 0.4 s of black with the music stopped before the payoff. Two faces: Courier Prime 400 and
// IBM Plex Sans Condensed 600 (the weights that draw). Sounds: a typewriter recording under each typed time, a camera shutter on a freeze,
// and the boom (made by ffmpeg).
import { fileURLToPath } from 'node:url';
import { VOICED, threadOf } from '../looks.mjs';
import { text, plate, panel, chatThread, stagger, W, H, FPS, SAFE } from '../dress.mjs';
import { shareTime, clearOf, readTime, sentences, glanceable } from '../text.mjs';

const INK = '#0B0B0C', PAPER = '#F2F2F2', MUTED = '#8E9399', RED = '#C62828';
const MONO = { font: 'Courier Prime', weight: '400' }, SANS = { font: 'IBM Plex Sans Condensed', weight: '600' };
const SHADOW = { drop: { x: 0, y: 2, blur: 10, color: 'rgba(0,0,0,0.8)' } }; // a soft shadow, so white type holds on a white wall
const SUB_BOTTOM = 1236, SUPER_Y = 300;
const SFX = f => fileURLToPath(new URL(`../../assets/sfx/truecrime/${f}`, import.meta.url));

// "TUESDAY 7:01 PM": the item's real day and minute (the narrator says only the day and the part of the day). It sits over the subtitle,
// so it must be glanceable (16 letters): when one day's name makes any super in the reel longer, every super has its day in three, "WED 7:01 PM".
const DAYS = ['SUNDAY', 'MONDAY', 'TUESDAY', 'WEDNESDAY', 'THURSDAY', 'FRIDAY', 'SATURDAY'];
const clockOf = (taken, short = false) => { const h = Number(taken.slice(11, 13)), d = DAYS[new Date(taken).getDay()]; return `${short ? d.slice(0, 3) : d} ${h % 12 || 12}:${taken.slice(14, 16)} ${h < 12 ? 'AM' : 'PM'}`; };
// One line, no "11 HOURS EARLIER" under it (removed 2026-12-02): the narrator already says the gap ("the night before"), so it was a third
// text with the subtitle, it said "2 DAYS EARLIER" under "Two days earlier", and its rounded hours disagreed with the two minutes on screen.

// The title card is black; its words are dress layers so they can come in one at a time.
const drawCard = () => panel({ w: W, h: H, color: INK });

// Layers for the finished timeline (README, "Genre files"). One thing enters at a time: every entrance is placed at least 6 frames from
// every other graphic's (crowded() in dress.mjs), the subtitles first since the voice sets their times.
async function dress({ total, shots, lines, look }) {
  const out = [], starts = [], F = t => Math.round(t * FPS);
  const free = t => { for (let k = 0; k < 90 && starts.some(s => s > 0 && Math.abs(F(s) - F(t)) < 6); k++) t += 1 / FPS; return t; };
  const payT = shots.find(s => s.payoff)?.t0 ?? total;
  starts.push(payT); // the black before the payoff

  // Subtitles: whole sentences on a flat plate, each up for its share of the spoken line. Never over a chat: its bubbles are the words.
  for (const l of lines) {
    if (shots.find(s => l.t0 >= s.t0 - 1e-3 && l.t0 < s.t0 + s.dur)?.card?.kind === 'chat') continue;
    const parts = sentences(l.text);
    for (const p of shareTime(parts, l.t0, l.t1 - l.t0, 0.8)) {
      const image = plate(p.text, { ...SANS, size: 48, color: PAPER, maxWidth: 712, maxLines: 2 }, { fill: 'rgba(11,11,12,0.62)' });
      out.push({ image, x: Math.round((W - image.width) / 2), y: SUB_BOTTOM - image.height, t0: p.t0, t1: p.t1, enter: { kind: 'fade', frames: 4 }, over: true, name: 'subtitle' });
      starts.push(p.t0);
    }
  }
  // A chat's bubbles land where the renderer puts them (chatThread, called the same way): the time super keeps clear of them.
  const threads = new Map(shots.filter(s => s.card?.kind === 'chat').map(s => [s, chatThread(s.card.lines, { ...look.chat, t0: s.t0, dur: s.dur })]));
  for (const th of threads.values()) starts.push(...th.map(l => l.t0));

  // The title card: "CASE FILE" and the doubted thing on the cut to black with a low boom, a red rule under them 4 frames later, as one
  // graphic. Their reading time is the card's own text, counted from the cut (the pacing check reads card.text and charges any words that
  // come in later), so the layers are chrome.
  for (const s of shots.filter(x => x.kind === 'card' && x.card.kind !== 'chat')) {
    const name = String(s.card.text ?? '').replace(/^\s*case\s*file\s*[:\-–—.]?\s*/i, '').trim();
    const parts = [
      s.card.kind === 'casefile' && text('CASE FILE', { ...MONO, size: 36, color: MUTED, tracking: 0.2 }),
      name && text(name.toUpperCase(), { ...SANS, size: 112, color: PAPER, tracking: 0.03, maxWidth: 760, maxLines: 2, lineHeight: 1.05 }),
      panel({ w: 96, h: 3, color: RED }),
    ].filter(Boolean);
    const gaps = [20, 30], height = parts.reduce((n, p, k) => n + p.height + (k ? gaps[k - 1] ?? 30 : 0), 0);
    let y = Math.round(820 - height / 2);
    const t0 = free(s.t0), moves = [{ kind: 'fade', frames: 8 }, { kind: 'drift', dist: 12 }, { kind: 'wipe', frames: 10 }].slice(-parts.length);
    const laid = parts.map((image, k) => { const l = { image, x: Math.round((W - image.width) / 2), y, t0, t1: s.t0 + s.dur, enter: moves[k], read: 'chrome', name: `card ${k}` }; y += image.height + (gaps[k] ?? 30); return l; });
    const st = stagger(laid, 0);
    st.at(-1).t0 += 4 / FPS; // the rule
    st[0].sound = 'boom'; st[0].soundAt = -F(t0 - s.t0); // on the cut
    out.push(...st);
    starts.push(st[0].t0);
  }

  // The time supers: on the first shot of each beat before the payoff that shows a timed item for the first time (the hook too, and a chat),
  // never on the montage. The day and minute type from the cut at 30 letters a second (about 0.5 s, the length of the recordings) and are
  // done before the narrator's first word (look.lead and look.gap / 2), so the super and the subtitle never move at once. Only when it stays
  // up its reading time.
  const seen = new Set(), short = shots.some(s => s.t0 < payT && s.item?.taken && !glanceable(clockOf(s.item.taken)));
  let typed = 0;
  for (const s of shots) {
    const beat = s.beat ?? {}, it = s.item, end = s.t0 + s.dur;
    if (s.t0 >= payT || !it?.taken || seen.has(it.id) || shots.find(x => x.b === s.b) !== s) continue;
    if (beat.role === 'montage' || (!beat.say && !s.card && (beat.shots?.length ?? 0) > 1)) continue;
    seen.add(it.id);
    const l1 = clockOf(it.taken, short), a = text(l1, { ...MONO, size: 48, color: PAPER, maxWidth: 4000, maxLines: 1, ...SHADOW });
    const t0 = free(s.t0); // on a chat, after its first bubble has risen
    if (end - t0 < readTime(l1, { typed: true })) continue;
    // On a chat the super is the thread's own time, 32 px over it on the bubbles' left edge, so the card is one block with one left edge.
    const ma = a.margin ?? 0, th = threads.get(s), y = th ? Math.min(...th.map(l => l.y)) - 32 - a.height + ma : clearOf(SUPER_Y - ma, a.height, s.faces, { ...SAFE, y1: 1080 });
    if (y + ma < SAFE.y0) continue; // a chat that fills the screen keeps it to itself
    if (!th && (s.faces ?? []).some(f => f.x < SAFE.x1 && f.x + f.w > SAFE.x0 && y < f.y + f.h && y + a.height > f.y)) continue; // no clear band above or below the faces: no super over them
    const typing = t0 > 0.01; // up on the first frame (the thumbnail): whole and silent, as a caption there is
    out.push({ image: a, enter: typing ? 'type' : 'cut', x: (th ? th.at(-1).x : SAFE.x0) - ma, y, t0, t1: end, ...(typing ? { sound: `type${(typed++ % 3) + 1}` } : {}), name: 'time' });
    starts.push(t0);
  }

  // Before the payoff: the music stops (look.musicStop) and the picture holds black for 0.4 s, then fades up on the clip in colour over
  // 6 frames, done by the payoff's first word (it starts look.gap / 2 = 0.6 s after the cut), so its subtitle lands on the picture.
  if (payT < total) out.push({ image: panel({ w: W, h: H, color: '#000000' }), x: 0, y: 0, t0: payT, t1: payT + 0.4 + 6 / FPS, exit: { kind: 'fade', frames: 6 }, read: 'chrome', name: 'black' });
  return out;
}

// Offer the case only when the roll can be one (research: genre-truecrime.md section 8): three pictures with a time to lay out as evidence,
// a clip where something happens to answer it, and nothing in the notes that a crime frame would make cruel. Otherwise the record.
const SORE = /\b(hospital|ambulance|funeral|cemetery|police|injur\w*|bandage\w*|wheelchair|crying)\b/i;
function fits(usable) {
  const no = why => ({ ok: false, why, sub: 'record' });
  const timed = usable.filter(i => i.taken);
  if (timed.length < 3) return no(`${timed.length} pictures with a time, too few to lay out as evidence`);
  if (!usable.some(i => i.kind === 'video' && i.desc?.moments?.length)) return no('no clip where something happens, so nothing answers the case');
  for (const i of usable) {
    const m = SORE.exec([i.desc?.summary, i.desc?.main_subject, i.desc?.setting, i.desc?.details].flat().join(' '));
    if (m) return no(`${i.id}'s notes mention "${m[1]}", and a crime frame over that is in poor taste`);
  }
  // The case is a question a later clip answers: a chat, or words said aloud that doubt, ask or claim (a place or a filter that comes back is not one).
  const thread = threadOf(usable);
  if (thread) return { ok: true, why: `${thread.desc.said_in_chat?.length ? 'a chat' : 'something said'} in ${thread.id} comes before a clip that can answer it`, sub: 'case' };
  return no('nothing in the roll doubts, asks or claims something that a later clip can answer');
}

// The archive before the payoff (cool, faded, grain, a soft vignette) and the payoff in colour.
const ARCHIVE = { saturation: 0.6, contrast: 1.06, brightness: -0.02, gamma: 0.97, vignette: 'PI/4.5', filter: 'colorbalance=rs=-0.03:bs=0.04:rm=-0.02:bm=0.03,noise=alls=6:allf=t' };
const COLOUR = { saturation: 1.05, contrast: 1.05, filter: 'noise=alls=4:allf=t' };

export default {
  name: 'True crime',
  outline: `STYLE: TRUE CRIME

A calm documentary narrator treats one small, harmless thing from this roll as a case, completely straight: unhurried, a little concerned, in whole plain sentences of six to ten words that follow from each other. The seriousness is the joke, so the thing stays small and true, and nobody did anything wrong.

THE CASE is one question the payoff answers: whether someone can do what a chat, or something said aloud, doubts or claims. Every line is about it.
1. The hook: the payoff clip well before the thing. One sentence with the day and the part of the day (the screen shows the minute) and what someone starts on, named plainly, its end left open.
2. The case file: card {kind: "casefile", text: "Case file:" and the doubted thing in one to three words, in the doubt's own word}, say "", hold 2.
3. The evidence: one or two spine items in time order that share that thing, activity or place. Each line opens with when, as a gap (that morning, the night before), and adds one fact the picture cannot show. A chat is quoted exactly, as what a friend wrote. Nothing comes between the doubt and the payoff. One freeze at most.
4. The payoff, over its wind-up: "<gap> later, this was recorded." The gap is the real one from the doubt, in words. Then the clip plays unexplained.

THE RECORD variant is the plain fallback: the same narrator, no card and no case, each line saying plainly what happens.

From other rolls, never reuse: "Two days earlier, someone carried a ladder into the hall." "By morning, the box was open."`,
  subs: [
    { id: 'case', name: 'case', shape: 'The hook on the payoff\'s wind-up with its day, the silent case file card, one or two pieces of evidence in time order, and the payoff line with the real gap from the doubt.' },
    // The plain fallback, written only when fits() says the roll is not a case (or --sub asks for it), never by the day's rotation.
    { id: 'record', name: 'record', fallback: true, shape: 'Not a case: no card. The hook on the payoff\'s wind-up says when and where, at most one earlier beat that belongs to it, then the payoff with one plain line about what happens.' },
  ],
  fits,
  target: { thin: 18, short: 24, full: 28 }, beats: { thin: [3, 4], short: [4, 5], full: [5, 6] },
  // The documentary voice measured 1.8 words a second at speed 0.8 (its commas pause long) and 1.93 to 2.08 at 0.92, under or at the foot
  // of pacing.md's 2.0 to 2.4; at 1.0 it measured 2.28 (K) and 2.09 (S), lines 1.86 to 2.41. Kokoro stands in at 0.7. 34 words are about
  // 16 s of voice: with the silent card, the chat read, the breaths and the clips playing on, a reel of 22 to 30 s.
  words: { thin: 26, short: 34, full: 36 }, lineMax: 10,
  // Fish Audio "documentary" (research rank 1: calm, serious, generic, low risk), and a plain narrator for --safe-voices.
  voice: { voice: 'am_onyx', speed: 0.7, age: 1, fish: { id: '55fbd2288d934d68b789b7263f5929e6', speed: 1 }, safeFish: { id: 'bf4a01bacf1b43b188c2c13ebdc77166', speed: 0.92 } },
  bed: 'truecrime', captions: 'none', owner: true,
  effects: ['punch', 'freeze'], effectsMax: 2,
  cards: { casefile: 'the case file title, always the second beat and silent: "Case file:" and the doubted thing in one to three words.' },
  cardMax: 1,
  sounds: {
    type1: { file: 'typewriter1.m4a', vol: 0.32 }, type2: { file: 'typewriter2.m4a', vol: 0.32 }, type3: { file: 'typewriter3.m4a', vol: 0.32 },
    // a low documentary hit for the title card: a falling 70 to 38 Hz sine, a short noise front, two dark echoes
    boom: { synth: "aevalsrc='0.9*sin(2*PI*(38*t+32*(1-exp(-6*t))/6))*exp(-1.6*t)+0.35*(random(0)-0.5)*exp(-28*t)':s=48000,lowpass=f=900,aecho=0.8:0.5:120|260:0.25|0.15", secs: 3.2, vol: 1.2 },
  },
  // A freeze is the film's still of a face: a camera shutter on its frame.
  mix(tl) {
    for (const s of tl.shots) for (const e of s.effects ?? []) if (e.kind === 'freeze') tl.fx.push({ file: SFX('camera-shutter.m4a'), vol: 0.45, name: 'shutter', t: s.t0 + e.at });
  },
  drawCard,
  dress,
  look: {
    // lead and gap / 2 (0.6 s) leave room for the time super to type before the narrator speaks: cut, the minute, then the words.
    ...VOICED, subtitles: null, lead: 0.65, gap: 1.2, voVol: 2.4, bedVol: 0.26, clipVol: 0.22, outro: 2.4, zoom: 0.06, still: 99, musicStop: true,
    punch: { zoom: 0.12 }, freeze: { hold: 1, grey: true },
    // the renderer's message thread as a plain rebuilt message: grey bubbles over the footage before it, blurred and dark, no caption
    chat: { bg: ['#0E1013', '#0E1013'], bubble: '#2A2E35', color: PAPER, label: MUTED, ...SANS, size: 64, caption: '' }, // 64 is on the type scale
    gradeOf: s => (s.kind === 'card' ? null : s.payoff ? COLOUR : ARCHIVE),
  },
};
