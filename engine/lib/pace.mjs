// PACING (research: pacing.md, which rules every time number). Fast eyes, slow words. Two checks, both in plain sentences:
//   planPace(plan, usable, limits)  the plan before any voice (P1 to P8). lint() in ai.mjs adds them, so the writer gets one rewrite.
//   pace(tl, look)                  the finished timeline (T1 to T10), and how long every text was up against how long it needed.
// timeline() in render.mjs builds each beat to these rules and repairs what it can (talk share, length) by laying the reel out again;
// pace() reports what is left. Nothing is fixed silently.
import { readTime, glanceable, reads, shown, saysOf, moveOf, exitOf, onFace, facesIn, FPS, SHOT_MIN, STILL_MIN, FLASH_MIN, PRE_PAYOFF, POST_PAYOFF } from './text.mjs';
import { chatNeed, quotes } from './dress.mjs';

export const REEL = { min: 12, max: 40 }; // seconds a finished reel may run; narrated genres usually land between 18 and 30
export const GAP_MAX = 0.9; // the most air between lines the talk-share repair adds
const WPS = 2.5; // ponytail: one narrator rate (documentary voice-over) for estimates before any voice; the timeline uses the real lines
const EVENTS_MAX = 4, WPS_MAX = 4.5; // things arriving in any one second; words a second of any line (a genre sets look.wpsMax lower)
const words = s => (shown(String(s ?? '')).match(/[\p{L}\p{N}][\p{L}\p{N}'’-]*/gu) ?? []).length;
const s2 = x => +x.toFixed(2);

// P1 more middle beats than the roll can carry (3 short, 4 full; never fewer than the brief's own beat count allows), P2 a label the genre
// holds its line to (look.labelRead: 'required', read before the voice; 'said', stamped as the line says it or left off under a subtitle)
// too long to glance at under a line that says something else (any other label is the genre's to time or leave off: fight's result comes
// after the line), P3 more shots than the line has time for (1.6 s each), P5 a middle beat that is neither set-up, turn nor montage. P4
// (the word budget) is lint()'s own check. A caption style is music-led: none of these apply.
export function planPace(plan, usable, { silent = false, maxBeats = 0, spineMax = 4, labelRead = '' } = {}) {
  if (silent) return [];
  const out = [], beats = plan.beats, where = i => (i === 0 ? 'the hook' : i === beats.length - 1 ? 'the payoff' : `beat ${i + 1}`);
  const middle = beats.slice(1, -1).filter(b => !b.card?.kind && b.role !== 'montage').length, most = Math.max(spineMax >= 4 ? 4 : 3, maxBeats - 4);
  if (middle > most) out.push(`${middle} beats between the hook and the payoff. Keep ${most}: the set-up, the turn and what leads to the payoff`);
  beats.forEach((b, i) => {
    if (labelRead && b.label && b.say && !reads(b.say, b.label) && !glanceable(b.label)) out.push(`${where(i)}: the label "${b.label}" is ${shown(b.label).length} characters under a line that says something else. Keep it to 3 words and 16 characters, or have the line say it`);
    const est = 0.6 + words(b.say) / WPS, fit = Math.max(1, Math.floor(est / SHOT_MIN));
    if (b.say && b.role !== 'montage' && (b.shots ?? []).length > fit) out.push(`${where(i)}: ${b.shots.length} shots under a line spoken in about ${est.toFixed(1)} s. Each shot needs 1.6 s: list ${fit}`);
    if (i && i < beats.length - 1 && b.role && !['setup', 'turn', 'montage'].includes(b.role)) out.push(`${where(i)}: is a ${b.role} in the middle of the reel. A middle beat is a setup, a turn or the montage; if it is none, cut it`);
  });
  // P8 lines in a row over one picture: a photo that sits while the voice talks on is a slideshow (one photo stayed under four lines for
  // 10 s, 2026-12-07), and a short clip under more talk than it has footage jumps back and repeats itself (five lines over a 6 s clip).
  // Short lines on one picture (a set-up, its reveal and a verdict) fit: a still holds about 7 s of them, a clip its length and 2 s. A chat
  // is drawn as a thread and timed for reading, so it is left out. A roll with no clip left out of the plan has no other picture to give.
  const spare = usable.some(u => u.kind === 'video' && !beats.some(b => b.shots?.some(s => s.item === u.id)));
  const oneOf = b => { const x = b?.say && b.shots?.length === 1 && usable.find(u => u.id === b.shots[0].item); return x && !x.desc?.said_in_chat?.length ? x : null; };
  for (let i = 0; spare && i < beats.length; i++) {
    const x = oneOf(beats[i]);
    if (!x) continue;
    let j = i, est = 0;
    while (j < beats.length && oneOf(beats[j])?.id === x.id) est += 0.6 + words(beats[j++].say) / WPS;
    const clip = x.kind === 'video', most = clip ? Math.max(7, x.dur + 2) : 7;
    if (j - i > 1 && est > most) out.push(`${where(i)} to ${where(j - 1)}: ${j - i} lines of about ${est.toFixed(1)} s over the ${clip ? `clip ${x.id}, which has ${x.dur.toFixed(1)} s` : `still ${x.id}`}. Give a line another spine item, or cut one`);
    i = j - 1;
  }
  // P6 the beat before the payoff plays the payoff's clip, which the timeline rolls into the payoff, but the payoff starts too early in
  // it for that beat to have footage of its own, so the clip would jump back. ponytail: 1 s of breaths over the line's estimate.
  const pay = beats.at(-1)?.shots?.[0], prev = beats.length > 2 && beats.at(-2), clip = usable.find(x => x.id === pay?.item);
  if (clip?.kind === 'video' && prev.shots?.some(s => s.item === pay.item) && pay.start < Math.max(SHOT_MIN, 0.6 + words(prev.say) / WPS) + 1) out.push(`${where(beats.length - 2)} and the payoff both play ${pay.item}, but the payoff starts ${pay.start} s into it, so the beat before has no footage of its own and the clip jumps back to its start. Show ${pay.item} only in the payoff, or give that beat another item`);
  const hookNeeds = replays(beats, usable);
  if (hookNeeds) out.push(`the payoff replays the hook's footage of ${pay.item}: the hook needs its first ${hookNeeds.toFixed(1)} s and the payoff starts inside them. Give the hook another item, or start the payoff after them if the clip is long enough`);
  return out;
}
// P7 the hook plays the payoff's clip and the payoff starts inside the footage the hook needs, or the clip is too short for both (the
// timeline pulls a payoff back to fit it): the seconds the hook needs, else 0.
export function replays(beats, usable) {
  const hook = beats[0]?.shots?.[0], pay = beats.at(-1)?.shots?.[0], clip = usable.find(x => x.id === pay?.item);
  if (beats.length < 2 || clip?.kind !== 'video' || hook?.item !== pay.item) return 0;
  const need = Math.max(SHOT_MIN, 0.6 + words(beats[0].say) / WPS), payDur = PRE_PAYOFF + 0.6 + words(beats.at(-1).say) / WPS + POST_PAYOFF;
  return Math.min(pay.start, clip.dur - payDur) < need ? need : 0;
}

// Every text on screen against its reading time, then T1 to T10. Text the voice reads out (75 % of its words in a line over it) needs no
// time of its own; a layer marked read: 'chrome' (HUD furniture that sits still or only counts) needs none either. A text is whole from
// its start (readTime's ENTER is its entrance) until its exit starts: `lost` is the time it is up but not whole, a layer's exit frames
// (render() plays them inside its window) and, on a card, how late the genre's layers bring in the card's words after the cut.
export function pace(tl, look = {}) {
  const out = [], lines = tl.vos.map(v => ({ t0: v.t0, t1: v.t0 + v.dur, text: v.text, b: v.b }));
  const says = kind => (kind === 'chat' ? quotes : reads); // a chat is read out only by two words or more of it
  const spoken = (kind, str, t0, t1) => lines.some(l => l.t0 < t1 && l.t1 > t0 && says(kind)(l.text, str));
  const texts = [];
  const add = (kind, text, t0, t1, need, more = {}) => texts.push({ kind, text, t0, t1, need: spoken(kind, text, t0, t1) ? null : need, ...more });
  // captions: one entry per line, its groups one after the other
  const byLine = new Map();
  for (const x of tl.texts) { const k = x.line ?? x; byLine.set(k, [...(byLine.get(k) ?? []), x]); }
  for (const gs of byLine.values()) add(gs[0].role, gs.map(g => g.text).join(' '), gs[0].t0, gs.at(-1).t1, gs[0].spoken ? null : readTime(gs.map(g => g.text).join(' ')));
  const drawn = l => (l.tint ? '' : saysOf(l.frames?.at(-1) ?? l.image)), cuts = tl.shots.map(s => s.t0);
  for (const s of tl.shots.filter(x => x.kind === 'card')) {
    if (s.card.kind === 'chat') add('chat', s.card.lines.join(' / '), s.t0, s.t0 + s.dur, chatNeed(s.card.lines), { required: true });
    else if (s.card.text) {
      // the card's words are the layers that stay to its cut (a subtitle of the line over it may say some of them too)
      const late = (tl.layers ?? []).filter(l => l.t0 > s.t0 && l.t0 < s.t0 + s.dur && l.t1 >= s.t0 + s.dur - 1e-3 && drawn(l) && reads(s.card.text, drawn(l))).map(l => l.t0 - s.t0);
      add('card', s.card.text, s.t0, s.t0 + s.dur, Math.max(1.5, readTime(s.card.text, { caps: true })), { required: true, lost: Math.max(0, ...late) });
    }
  }
  // a layer that draws a card's own words while the card is up is that card's text, timed above (drawn with or without its stop)
  const bare = str => str.trim().replace(/[.!?…]+$/, '').toLowerCase();
  const cards = tl.shots.filter(s => s.kind === 'card' && s.card.text), onCard = (says, t0, t1) => cards.some(s => t0 < s.t0 + s.dur && t1 > s.t0 && bare(s.card.text) === bare(says));
  for (const l of (tl.layers ?? []).filter(x => !x.tint && x.read !== 'chrome')) {
    const says = drawn(l), t1 = Math.min(l.t1, tl.total), exit = exitOf(l, { cuts, total: tl.total });
    const lost = exit ? (moveOf({ ...l, exit }, 'exit', l.frames?.at(-1) ?? l.image)?.n ?? 0) / FPS : 0;
    if (says && !onCard(says, l.t0, t1)) add('dress', says, l.t0, t1, readTime(says, { typed: (l.enter?.kind ?? l.enter) === 'type' }), { required: l.read === 'required', lost });
  }
  texts.sort((a, b) => a.t0 - b.t0);
  // T1 text whole for less than its reading time
  for (const x of texts) if (x.need != null && x.t1 - x.t0 - (x.lost ?? 0) < x.need - 0.02) out.push(`"${x.text}" is up ${(x.t1 - x.t0).toFixed(2)} s at ${x.t0.toFixed(1)} s${x.lost ? `, whole for ${(x.t1 - x.t0 - x.lost).toFixed(2)} s,` : ''} and needs ${x.need.toFixed(2)} s to be read`);
  // T2 a chat or a card read while a line says something else
  for (const x of texts.filter(y => y.required && y.need != null && !glanceable(y.text))) {
    const l = lines.find(y => y.t0 < x.t0 + x.need - 0.05 && y.t1 > x.t0 && !says(x.kind)(y.text, x.text));
    if (l) out.push(`"${l.text}" is spoken over "${x.text}" while it is being read (${x.t0.toFixed(1)} to ${(x.t0 + x.need).toFixed(1)} s)`);
  }
  // T3 a shot too short to take in: 1.6 s under a line or text, 1.2 s for anything (a music-led reel's plain photos may flash by)
  for (const s of tl.shots) {
    const talked = lines.some(l => l.t0 < s.t0 + s.dur - 0.1 && l.t1 > s.t0 + 0.1), min = talked ? SHOT_MIN : tl.musicLed && s.kind === 'photo' ? FLASH_MIN : STILL_MIN;
    if (s.dur < min - 0.02 && !s.short) out.push(`the shot at ${s.t0.toFixed(1)} s is ${s.dur.toFixed(2)} s; it needs ${min} s to be taken in`);
  }
  // T4 more than one text being read at once that is not glanceable, or more than three at all, while one of them needs reading. Text the
  // voice reads out counts as long as it is up (its words are read along with the line), text to read while it is being read. Every
  // crowded moment is reported, not only the first.
  const until = y => (y.need == null ? y.t1 : Math.min(y.t1, y.t0 + y.need));
  for (const x of texts) {
    const up = texts.filter(y => y.t0 <= x.t0 + 1e-3 && until(y) > x.t0 + 0.05);
    if (up.some(y => y.need != null) && (up.filter(y => !glanceable(y.text)).length > 1 || up.length > 3)) out.push(`${up.length} texts to read at once at ${x.t0.toFixed(1)} s: ${up.map(y => `"${y.text}"`).join(', ')}`);
  }
  // T5 the narrator talks for too much of the reel (the timeline has already raised the gaps up to 0.9 s)
  const talk = lines.reduce((s, l) => s + l.t1 - l.t0, 0) / tl.total, most = tl.talkMax ?? 1;
  if (talk > most + 0.005) out.push(`the narrator talks for ${Math.round(talk * 100)} % of the reel, more than ${Math.round(most * 100)} %. Fewer words`);
  // T6 the payoff's breath before its line and its hold after the last word
  const payB = tl.shots.at(-1)?.b, pay = lines.findLast(l => l.b === payB), before = lines[lines.indexOf(pay) - 1];
  if (pay && before && pay.t0 - before.t1 < PRE_PAYOFF - 0.02 && !/[—–-]\s*$/.test(before.text)) out.push(`only ${(pay.t0 - before.t1).toFixed(2)} s of quiet before the payoff's line; it needs ${PRE_PAYOFF} s`);
  if (pay && tl.total - pay.t1 < POST_PAYOFF - 0.02) out.push(`the reel ends ${(tl.total - pay.t1).toFixed(2)} s after the payoff's last word; it needs ${POST_PAYOFF} s`);
  // T7 more than four things arriving in one second: cuts, captions and layers (the parts of one graphic count once)
  const events = [...tl.shots.slice(1).map(s => s.t0), ...tl.texts.map(x => x.t0)], groups = new Set();
  for (const l of tl.layers ?? []) {
    if (l.tint || l.read === 'chrome' || l.t0 <= 0 || Math.min(l.t1, tl.total) - l.t0 < 0.1 || groups.has(l.group)) continue;
    if (l.group != null) groups.add(l.group);
    events.push(l.t0);
  }
  // what lands within 2 frames of something else (a word, its flash and its spark on one frame) is one impact
  const hits = events.sort((a, b) => a - b).filter((e, i, a) => !i || e - a[i - 1] > 2.5 / 30);
  const busy = hits.map(e => ({ at: e, k: hits.filter(x => x >= e && x < e + 1).length })).reduce((m, x) => (x.k > m.k ? x : m), { k: 0 });
  if (busy.k > EVENTS_MAX) out.push(`${busy.k} things arrive within one second at ${busy.at.toFixed(1)} s; ${EVENTS_MAX} at most`);
  // T8 length
  if (tl.total < REEL.min - 0.01 || tl.total > REEL.max + 0.01) out.push(`the reel is ${tl.total.toFixed(1)} s, outside ${REEL.min} to ${REEL.max} s`);
  // T9 a line spoken faster than the genre allows. Fish says a fragment of four words or fewer at about 4.7 words a second at any speed, so those pass.
  const cap = look.wpsMax ?? WPS_MAX;
  for (const l of lines) { const r = words(l.text) / (l.t1 - l.t0); if (r > cap && words(l.text) > 4) out.push(`"${l.text}" is spoken at ${r.toFixed(1)} words a second; ${cap} at most`); }
  // T10 a card or chat alone on screen far longer than it takes to read (slow text is re-read, and feels slow)
  for (const x of texts.filter(y => (y.kind === 'card' || y.kind === 'chat') && y.need != null)) if (x.t1 - x.t0 > x.need + 1.02 && !lines.some(l => l.t0 < x.t1 && l.t1 > x.t0)) out.push(`"${x.text}" stays ${(x.t1 - x.t0).toFixed(2)} s, ${(x.t1 - x.t0 - x.need).toFixed(1)} s longer than it takes to read`);
  return { breaks: [...new Set(out)], talk: s2(talk), texts: texts.map(x => ({ kind: x.kind, text: x.text, at: s2(x.t0), up: s2(x.t1 - x.t0), need: x.need == null ? 'spoken' : s2(x.need) })) };
}

// T11 a text or a graphic over a face (Konrad 2026-12-08), after render(): what it placed (tl.placed.texts: the captions and the genre's
// layers at rest, furniture left out) against the faces on screen (tl.placed.shots: punches included) while it is up. render() moves them
// off (placeOff in text.mjs), so this is what it could not: mostly a face that fills the frame, with nowhere left to go.
export function onFaces(tl) {
  const { shots = tl.shots, texts = [] } = tl.placed ?? {};
  return [...new Set(texts.filter(b => onFace(b, facesIn(shots, b.t0, b.t1))).map(b => `"${b.says}" covers a face at ${b.t0.toFixed(1)} s`))];
}
