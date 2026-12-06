// THE SKELETON (RUSHES_STORY_SKELETON, lib/ai.mjs story()). The story stage without thinking, for a style with a layout below:
//   pick   one call: the story's choices only (premise, the running joke, the spine, the montage, the cutaway) around a payoff code chose
//   skeleton()   code lays the reel out from them so that every count the rule check makes holds: time order, the payoff's clip only where
//      allowed, the spine, the beat count, the seconds a line needs (lib/pace.mjs P6 and P7), speakers, swear slots, the cutaway, effects
//   lines  three calls at once write the words for that fixed cut; story() keeps the first with no break that asks for a second call
// Everything here is pure: story() makes the calls, and every plan goes through its repair(), lint(), the genre's lint and the patch.
// From work/speed2/code-plans-llm-jokes/skel.mjs (measured there: Family Guy 5.4 s against 40.8 s, the roast 4.5 s against 16.3 s).
import { z } from 'zod';
import { styles } from './styles.mjs';

// What each style's running joke is, for the pick, and the job of each kind of line, for the lines. From the style outlines, shortened.
const LAYOUTS = {
  familyguy: {
    angle: "peter's one loud, wrong theory of what is REALLY going on, which he keeps to the end",
    payCap: 4, hookCap: 10,
    job: ({ role, who, n, sub, chat, cutaway, last }) =>
      role === 'hook' ? "peter's theory over the payoff's wind-up, cut off with a dash at the very end"
      : role === 'payoff' ? (sub === 'rush' ? 'the payoff cuts this speaker off mid-theory: the line ends on a dash' : "peter refusing to admit stewie is right: a stunned swear or his hook's theory called back")
      : cutaway ? 'the cutaway: software says "This is worse than the time" here, no line to write'
      : who === 'stewie' ? `stewie despises both and blurts the real story (THE STORY above)${chat ? ", quoting the chat's words exactly, in quotation marks" : ' in plain words, never what is on screen'}`
      : chat ? "quotes the chat's words exactly, in quotation marks, as evidence in the fight"
      : who === 'peter' ? 'this shot is new evidence for the theory, and the theory gets bigger'
      : n === 2 ? "answers peter's theory with an equally wrong one of cleveland's own"
      : last ? 'cleveland loses it, once' : "attacks the last theory with one built on this shot's detail",
  },
  roast: {
    angle: 'the object the payoff names: the hook says "Boy, if you don\'t get your ... ass" and the payoff finishes "off that <object>"',
    payCap: 7, hookCap: 10,
    // code picks each chain's length (2, then 4, ...): the outline's "two, or four or more, never three" is a count.
    // A chat is the outline's short flat line, its words quoted whole: a line that reads the chat out plays over it, where any other line
    // waits for its bubbles to be read first (lib/render.mjs), which held one chat about 8 s.
    job: ({ role, k, chat }) =>
      role === 'hook' ? '"Boy, if you don\'t get your" plus two describing words built from the hour and the action, then "ass" and a dash: "Boy, if you don\'t get your <word> <word> ass—". Only the last word is ass, and nothing comes after it'
      : role === 'payoff' ? 'finishes the hook\'s sentence: "Off that" and the object (THE RUNNING JOKE), then exactly two describing words each ending in "-ass". Nothing after them'
      : chat ? 'the short flat line: one line of the chat quoted whole, word for word, in quotation marks, then at most three words of your own. No "-ass" words'
      : `one roast of this shot in one breath, no commas: it opens "${['Look at you', 'Out here', 'Talking about'][k % 3]}", then exactly ${k % 2 ? 4 : 2} describing words made from the object, the activity or the hour, each ending in "-ass", then one plain fact`,
  },
};

// The switch: "1" every style, "familyguy,roast" just those; unset or "0" none. The style's id when the switch asks for it (one with no
// layout too, so the report can say so), "" for a style from another pack, else null.
export function asked(style) {
  const v = process.env.RUSHES_STORY_SKELETON ?? '0', id = Object.keys(styles).find(k => styles[k] === style) ?? '';
  return v === '1' || (v !== '0' && v.split(',').includes(id)) ? id : null;
}
export const hasLayout = id => id in LAYOUTS;

// ---------- pick: the story's choices ----------
// The answers are plain JSON (no schema), so the pick, the lines and the patch share one cached prefix: a schema is part of the prompt and
// each one is a cache of its own.
export const pickSchema = style => z.object({
  payoff: z.object({ item: z.string(), start: z.number() }), premise: z.string(), angle: z.string(), spine: z.array(z.string()), montage: z.array(z.string()),
  ...(style.label ? { cutaway: z.string() } : {}),
});
export const linesSchema = z.object({ title: z.string(), beats: z.array(z.object({ n: z.number(), say: z.string(), sfx: z.array(z.string()).optional() })) });
export const JSON_P = label => `${label ? '\nA line that is only "This is worse than the time" is the cutaway: leave it as it is.' : ''}\nAnswer with the JSON only: {"beats": [{"n": 1, "say": "", "text": ""${label ? ', "label": ""' : ''}}], "title": "", "end_card": ""}`;

const funny = it => it.desc.funny_score ?? it.desc.interest ?? 3;
// The payoff: one of the two funniest items (FIND THE STORY FIRST), clips first on a tie, taken in turn by the day's seed. Left to choose
// without thinking, the pick took the same story in 6 of 6 runs on one roll. ponytail: every other day gets the second, however far behind
// it is; skip the rotation when its score is much lower if those reels come out weak.
export function payoffOf(usable, seed = 0) {
  const two = [...usable].sort((x, y) => funny(y) - funny(x) || (y.kind === 'video') - (x.kind === 'video')).slice(0, 2);
  return two[seed % two.length].id;
}
export function askPick({ style, limits, payoff }, id) {
  const m = limits.spineMax;
  return `THIS STEP: THE STORY ONLY. Software lays the reel out from your answer: the hook, the beats, which moment each one shows, the time order, the timing, the speakers and every count. A second step writes the lines. Here you only choose:
- payoff: {item, start}: the item is ${payoff} (software chose it from the funniest items); start is the second its wind-up starts, from its moments or faces (0 for a picture).
- premise: as in FIND THE STORY FIRST, at most 16 words, ending on ${payoff}. "They" for anyone, never he or she.
- angle: ${LAYOUTS[id].angle}, in at most 10 words.
- spine: the ${m === 2 ? '1 or 2' : `2 to ${m}`} items that tell the premise, the payoff first, then the others by importance. Never more than ${m}.
- montage: two or three items off the spine that flash by without words, or [] for none.${style.label ? '\n- cutaway: a spine item other than the payoff for the one cutaway, or "" for none.' : ''}
Answer with the JSON only: {"payoff": {"item": "${payoff}", "start": 0}, "premise": "", "angle": "", "spine": ["${payoff}"], "montage": []${style.label ? ', "cutaway": ""' : ''}}`;
}

// ---------- skeleton: code makes the pick obey the rules ----------
const lead = (it, s, slack) => { // repair()'s startOf: a start off every moment moves to the nearest one
  if (it.kind !== 'video') return 0;
  let start = Number(s) || 0;
  const ms = it.desc?.moments ?? [];
  if (ms.length && !ms.some(m => start >= m.t0 - slack && start <= m.t1)) start = ms.reduce((a, m) => (Math.abs(m.t0 - start) < Math.abs(a.t0 - start) ? m : a)).t0 - 0.5;
  return +Math.max(0, Math.min(start, it.dur - 1)).toFixed(1);
};
const at = (it, s) => (it.kind !== 'video' ? it.desc.main_subject : (it.desc.moments ?? []).find(m => s >= m.t0 - 1.5 && s <= m.t1)?.what ?? it.desc.main_subject);
const time = it => (it?.taken ? Date.parse(it.taken) : null);
// Seconds a beat needs for its line, as lint's P6/P7 count them (lib/pace.mjs, 2.5 words a second, 1.6 s a shot).
const need = w => Math.max(1.6, 0.6 + w / 2.5);
// The premise and the running joke go to the lines as they are: no he or she in them (the first one said "he" and the lines copied it).
const they = t => t.replace(/\b(he|she)'s\b/gi, "they're").replace(/\b(he|she)\b/gi, 'they').replace(/\bhim\b/gi, 'them').replace(/\b(his|her)\b/gi, 'their').replace(/\b(himself|herself)\b/gi, 'themself');

// roll: { usable, style, limits (brief()'s), payoff (payoffOf) }; id: the layout's style id. Returns the cut the lines are written for.
export function skeleton(a, { usable, style, limits, payoff }, id) {
  const S = LAYOUTS[id], byId = new Map(usable.map(i => [i.id, i])), clip = i => byId.get(i)?.kind === 'video';
  const minB = limits.minBeats, spineMax = limits.spineMax, notes = [];
  const still = it => ['meme', 'screenshot'].includes(it.desc.kind), chat = i => !!byId.get(i)?.desc.said_in_chat?.length;
  // 1. the payoff is code's; the pick gives its start (one off every moment moves to the nearest), else its wind-up, a second before its best moment
  const P = byId.get(payoff);
  const payStart = lead(P, a.payoff.item === payoff ? a.payoff.start : (P.desc.best_start ?? 0) - 1, 3);
  if (a.payoff.item !== payoff) notes.push(`the pick named ${a.payoff.item} for the payoff, not ${payoff}`);
  // 2. the spine: the pick's order, the payoff first, at most spineMax; at least one other item when the roll has one (the funniest clip left)
  let spine = [...new Set([P.id, ...a.spine.filter(i => byId.has(i))])];
  if (spine.length > spineMax) notes.push(`spine of ${spine.length} cut to ${spineMax}`);
  spine = spine.slice(0, spineMax);
  if (spine.length < 2) { const more = usable.filter(i => i.id !== P.id && i.kind === 'video').sort((x, y) => funny(y) - funny(x))[0]; if (more) { spine.push(more.id); notes.push(`spine had only the payoff: added ${more.id}`); } }
  // 3. word caps: the hook's and the payoff's from the style; the middle's are set below, once the number of lines is known
  const budget = limits.words || 60, lineMax = limits.lineMax ?? 13, payCap = S.payCap, hookCap = Math.min(S.hookCap, lineMax);
  const payDur = 0.5 + 0.6 + payCap / 2.5 + 1.2, room = P.kind === 'video' ? Math.min(payStart, P.dur - payDur) : 0;
  // 4. the hook (THE BEATS): the payoff's clip from 5 s or more before the payoff, when it has the seconds (P7), else the liveliest spine clip
  // with a person in it, on its funniest face (a picture with a person when the roll has no other clip)
  const momentsOf = it => [...new Set([...(it.desc.faces ?? []).filter(f => f.funny >= 2).sort((x, y) => y.funny - x.funny).map(f => f.t0), it.desc.best_start ?? 0, ...(it.desc.moments ?? []).map(m => m.t0)])];
  let hook;
  if (P.kind === 'video' && payStart >= 5 && room >= need(hookCap)) hook = { item: P.id, start: lead(P, Math.max(0, ...(P.desc.moments ?? []).map(m => m.t0).filter(t => t <= payStart - 5), 0), 1.5) };
  else {
    const lively = list => list.filter(i => i.id !== P.id && (i.desc.people_count ?? 0) > 0).sort((x, y) => funny(y) - funny(x))[0]?.id;
    const alt = lively(spine.map(i => byId.get(i)).filter(i => i.kind === 'video')) ?? lively(usable.filter(i => i.kind === 'video')) ?? lively(usable.filter(i => !still(i)));
    if (alt && !spine.includes(alt)) { if (spine.length >= spineMax) spine.pop(); spine.push(alt); notes.push(`hook needed a clip: ${alt} on the spine`); }
    hook = alt ? { item: alt, start: lead(byId.get(alt), momentsOf(byId.get(alt))[0], 1.5) } : { item: P.id, start: 0 };
  }
  // A reel of stills is a slideshow (lint): with three good clips or more in the roll two beats show a clip, so a spine of stills gets the
  // funniest clip left in place of its last still.
  const good = usable.filter(i => i.kind === 'video' && (i.desc.interest ?? 3) >= 3).length;
  if (good >= 3 && new Set([...spine, hook.item].filter(clip)).size < 2) {
    const more = usable.filter(i => i.kind === 'video' && !spine.includes(i.id) && i.id !== hook.item).sort((x, y) => funny(y) - funny(x))[0];
    const out = spine.findLast(i => i !== P.id && i !== hook.item && !clip(i));
    if (more && (spine.length < spineMax || out)) { if (spine.length >= spineMax) spine.splice(spine.indexOf(out), 1); spine.push(more.id); notes.push(`${more.id} on the spine: a reel of stills is a slideshow`); }
  }
  // 6. the middle: every spine item but the payoff, in time order (an item with no time first), one line each at least; the beats the brief
  // asks for are reached with more lines over the clips with the most moments (lines argued over one picture), at most 2 on a still.
  // The wind-up (a line on the payoff's clip right before it) goes in when the clip has the seconds for it and the hook (P6, P7).
  const byTime = ids => ids.sort((x, y) => (time(byId.get(x)) ?? -Infinity) - (time(byId.get(y)) ?? -Infinity));
  const items = byTime(spine.filter(i => i !== P.id));
  // 5. the montage (decided before the count, since one that fits nowhere is a beat fewer): the pick's items off the spine, 2 or 3, placed by
  // time among the middle where it keeps the middle in time order (not first: lint wants it between lines)
  const place = m => {
    const ok = k => { let latest = -Infinity; for (const its of [...items.slice(0, k).map(i => [i]), m, ...items.slice(k).map(i => [i])]) { for (const i of its) { const t = time(byId.get(i)); if (t != null && t < latest) return false; } for (const i of its) { const t = time(byId.get(i)); if (t != null) latest = Math.max(latest, t); } } return true; };
    return [...Array(items.length + 1).keys()].filter(i => i > 0 || !items.length).find(ok); // k = how many middle items come before it
  };
  let montage = byTime([...new Set(a.montage)].filter(i => byId.has(i) && !spine.includes(i) && i !== hook.item).slice(0, 3));
  if (montage.length < 2) montage = [];
  if (montage.length && place(montage) == null) { notes.push('montage dropped: no place keeps time order'); montage = []; }
  const most = Math.max(spineMax >= 4 ? 4 : 3, limits.maxBeats - 4);
  const capFor = lines => Math.max(4, Math.min(lineMax, Math.floor((budget * 0.85 - payCap - hookCap) / Math.max(1, lines))));
  // the most words the wind-up has seconds for: its line and 1 s, after the hook's when the hook is on the clip too (P6, P7)
  const windMax = Math.floor((room - (hook.item === P.id ? need(hookCap) : 0) - 1 - 0.6) * 2.5);
  let windup = P.kind === 'video' && items.length > 0;
  // the roast's chat line is short (the quote and three words), so a roll with one gets a middle line more: one live roast came out 11.9 s
  const lines = () => Math.min(most, Math.max(items.length, minB - 2 - (montage.length ? 1 : 0)) + (id === 'roast' && items.some(chat) ? 1 : 0) - (windup ? 1 : 0));
  if (windup && windMax < 4) { windup = false; notes.push('no wind-up: the payoff clip has too few seconds before its start'); }
  // two or more repeated lines needed and no montage: a wordless montage of spare items takes one of them (fewer lines over one clip)
  if (!montage.length && lines() - items.length >= 2) {
    const m = byTime(usable.filter(i => !spine.includes(i.id) && !still(i) && i.id !== hook.item).sort((x, y) => funny(y) - funny(x)).slice(0, 2).map(i => i.id));
    if (m.length === 2 && place(m) != null) { montage = m; notes.push('montage added instead of a repeated line'); }
  }
  // each item's seconds for a line: its moments, the funniest faces first, `gap` s apart and off the hook's second; a still takes 2 lines.
  // rolling: lines in a row over one clip pointed at the same second roll on from the frame the last stopped (lib/render.mjs), so a clip
  // takes a line for every 4 s it has after its first moment, and a still a third line.
  const slots = (i, gap, rolling = false) => {
    if (!clip(i)) return rolling ? [0, 0, 0] : [0, 0];
    const it = byId.get(i), picked = [];
    for (const t of momentsOf(it)) if ([...picked, ...(hook.item === i ? [hook.start] : [])].every(u => Math.abs(u - t) >= gap)) picked.push(t);
    const more = rolling && picked.length ? Math.floor((it.dur - Math.min(...picked)) / 4) - picked.length : 0;
    return more > 0 ? [...picked, ...Array(more).fill(Math.min(...picked))] : picked;
  };
  // Short of seconds for the count: 2 s apart instead of 3, then a spare item onto the spine (time order holds: items are sorted, and the
  // montage is placed again), then lines that roll on. ponytail: a roll with too few moments and items still ends a beat short; story()
  // then writes it the old way.
  let per, gap = 3, rolling = false;
  for (;;) {
    // one line an item, but none on the hook's item when the hook took its every moment (the hook is its beat)
    per = Object.fromEntries(items.map(i => [i, Math.min(1, slots(i, gap, rolling).length)]));
    let n = Object.values(per).reduce((s, x) => s + x, 0);
    for (; n < lines(); n++) {
      const free = i => slots(i, gap, rolling).length - per[i];
      const i = items.filter(x => free(x) > 0).sort((x, y) => (per[x] && !clip(x)) - (per[y] && !clip(y)) || per[x] - per[y] || free(y) - free(x))[0]; // a still's second line last: it holds the picture (a chat 7 s)
      if (!i) break;
      per[i]++;
    }
    if (n >= lines()) break;
    if (gap === 3) { gap = 2; continue; }
    const spare = !rolling && spine.length < spineMax && usable.filter(i => !spine.includes(i.id) && !montage.includes(i.id) && i.id !== hook.item).sort((x, y) => funny(y) - funny(x))[0];
    if (!spare && !rolling) { rolling = true; notes.push('lines roll on over a clip for the beat count'); continue; }
    if (!spare) { notes.push(`only ${n} middle lines: too few moments`); break; }
    spine.push(spare.id); items.push(spare.id); byTime(items); notes.push(`${spare.id} added for the beat count`);
    if (montage.length && place(montage) == null) { notes.push('montage dropped: no place keeps time order'); montage = []; }
  }
  const mid = items.flatMap(i => {
    const it = byId.get(i);
    if (!clip(i)) return Array.from({ length: per[i] }, () => ({ item: i, start: 0 }));
    return slots(i, gap, rolling).slice(0, per[i]).sort((x, y) => x - y).map(t => ({ item: i, start: lead(it, t, 1.5) }));
  });
  const midCap = capFor(mid.length + (windup ? 1 : 0)), windCap = Math.min(midCap, windMax);
  // 7. the montage in its place
  const seq = mid.map(m => ({ kind: 'line', ...m }));
  if (montage.length) { const k = place(montage), i = seq.findIndex(b => items.indexOf(b.item) >= k); seq.splice(i < 0 ? seq.length : i, 0, { kind: 'montage', shots: montage }); }
  // the wind-up plays the seconds right before the payoff's start (timeline() moves it there whatever start it has)
  if (windup) seq.push({ kind: 'line', item: P.id, start: +Math.max(0, payStart - need(windCap) - 1).toFixed(1), windup: true });
  // 10. beats, speakers, swear slots, the cutaway, effects
  const cast = limits.cast ?? [];
  const beats = [{ kind: 'line', role: 'hook', ...hook }, ...seq, { kind: 'line', role: 'payoff', item: P.id, start: payStart }];
  beats.forEach((b, i) => { if (!b.role) b.role = b.kind === 'montage' ? 'montage' : i <= Math.floor(beats.length / 2) ? 'setup' : 'turn'; });
  const spoken = beats.filter(b => b.kind === 'line');
  // Family Guy: peter, cleveland, peter, cleveland ... stewie late (the real story), peter last; never one speaker twice in a row.
  // ponytail: one fixed order; the thinking writer varied who answers whom.
  if (id === 'familyguy') spoken.forEach((b, k) => { b.who = k === spoken.length - 1 ? 'peter' : k === spoken.length - 2 ? 'stewie' : k % 2 ? 'cleveland' : 'peter'; });
  else spoken.forEach((b, k) => { b.who = cast.length ? cast[k % cast.length] : ''; });
  beats.forEach((b, i) => { if (b.kind === 'montage') b.who = cast.find(c => c !== beats[i - 1]?.who && c !== beats[i + 1]?.who) ?? cast[0] ?? ''; });
  if (style.label && a.cutaway) {
    const k = beats.findIndex((b, i) => i >= 2 && i <= beats.length - 3 && b.kind === 'line' && b.item === a.cutaway && !b.windup && !chat(b.item));
    if (k >= 0) beats[k].cutaway = true;
  }
  spoken.forEach(b => {
    b.cap = b.cutaway ? 6 : b.role === 'hook' ? hookCap : b.role === 'payoff' ? payCap : b.windup ? windCap : midCap;
    if (id === 'roast' && chat(b.item) && b.role !== 'hook' && b.role !== 'payoff') { b.cap = 3; b.quote = true; } // the flat line: the chat quoted, 3 words more
  });
  if (limits.swears) {
    // lint wants a swear in ceil(beats / 3) lines: the payoff, cleveland losing it, then peter's lines from the latest back
    const needN = Math.ceil(beats.length / 3), order = [spoken.at(-1), spoken.findLast(b => b.who === 'cleveland'), ...spoken.filter(b => b.who === 'peter').reverse(), ...spoken.filter(b => b.who === 'cleveland').reverse()];
    for (const b of [...new Set(order.filter(Boolean))].filter(b => !b.cutaway).slice(0, needN)) b.swear = true;
    const loses = spoken.findLast(b => b.who === 'cleveland' && b.swear); if (loses) loses.fuck = true;
  }
  const fx = style.effects ?? [];
  if (fx.includes('punch')) beats.at(-1).effects = [{ kind: 'punch', at: -1 }];
  if (fx.includes('freeze')) {
    const face = b => Math.max(0, ...(byId.get(b.item)?.desc.faces ?? []).filter(f => f.t0 >= b.start - 0.5 && f.t0 <= b.start + 2.5).map(f => f.funny));
    const best = beats.slice(1, -1).filter(b => b.kind === 'line').sort((x, y) => face(y) - face(x))[0];
    if (best && face(best) >= 3) best.effects = [{ kind: 'freeze', at: -1 }];
  }
  return { id, premise: they(a.premise), angle: they(a.angle), spine: [...new Set(beats.filter(b => b.kind === 'line').map(b => b.item))], beats, notes, caps: { hookCap, midCap, payCap, budget } };
}

// ---------- lines: the words for the fixed cut ----------
export function askLines({ usable, limits }, sk) {
  const S = LAYOUTS[sk.id], byId = new Map(usable.map(i => [i.id, i])), spoken = sk.beats.filter(x => x.kind === 'line');
  const rows = sk.beats.map((b, i) => {
    const n = i + 1;
    if (b.kind === 'montage') return `${n}. montage: ${b.shots.join(', ')} flash by. No words: not listed in your answer.`;
    const it = byId.get(b.item), chat = it.desc.said_in_chat?.length ? it.desc.said_in_chat : null;
    const shows = chat ? `${b.item}, a chat: ${chat.map(l => `"${l}"`).join(' / ')}` : `${b.item}${it.kind === 'video' ? ` from ${b.start} s` : ''}: ${at(it, b.start)}`;
    const job = S.job({ role: b.role, who: b.who, n, k: spoken.filter(x => x.role !== 'hook' && x.role !== 'payoff').indexOf(b), sub: limits.subs[0], chat, cutaway: b.cutaway, last: b === sk.beats.filter(x => x.who === 'cleveland').at(-1) });
    // who the line is said to: the speaker before it, the hook to the one who answers it
    const k = spoken.indexOf(b), to = limits.cast.length ? (k ? spoken[k - 1].who : spoken[1]?.who) : '';
    return `${n}. ${b.role}${b.who ? `, ${b.who}${to && to !== b.who ? ` to ${to}` : ''}` : ''} | shows ${shows} | at most ${b.cap} words${b.quote ? ' besides the quote' : ''} | ${job}${b.swear ? ` | SWEAR${b.fuck ? ': this is the reel\'s one "fuck"' : ''}` : ''}`;
  });
  return `THIS STEP: THE LINES ONLY. Software chose the story and the cut below from this roll and plays each line over its own shot. Write the words for it. Everything above still holds: TRUE, KIND, the style and its voice.

THE STORY: ${sk.premise}
THE RUNNING JOKE: ${sk.angle}

THE CUT (n. role, speaker | what is on screen | the most words | what the line does)
${rows.join('\n')}

EVERY LINE
- About its own shot: that item's main_subject, summary, details and the moment shown; never anything its cannot_tell lists.
- At most the words given, a quote included. One sentence.${limits.cast.length ? '\n- It starts with the name of the one it is said to ("Peter, ..."), then at most one more comma. Only the three speakers\' names.' : ''}
- Never he, she, his, her, him: "they", "someone", "this one".
- Never what anyone wears or how anyone looks (face, hair, filter): say what they do.${limits.swears ? '\n- A line marked SWEAR has one of damn, hell, crap, shit, ass (jackass, dumbass, asshole) or fuck in it, thrown at another speaker. Others may have one too.' : ''}
- No "like a", no "as if", no "nobody" or "everyone", no list of three, no dash except a cut-off at the very end.
Return title (two or three plain words) and, for every n above except the montage, say${limits.sfxNames.length ? ' and sfx ([] or one name from SOUND EFFECTS, on few beats)' : ''}.
Answer with the JSON only: {"title": "", "beats": [{"n": 1, "say": ""${limits.sfxNames.length ? ', "sfx": []' : ''}}]}`;
}

// The plan in the writer's own form (planSchema), so repair() and lint() treat it like any draft. A montage clip starts on its best moment;
// the roast has at most two sound effects, never on the payoff.
export function assemble({ usable, style, limits }, sk, got) {
  const by = new Map(got.beats.map(x => [x.n, x])), byId = new Map(usable.map(i => [i.id, i]));
  let effects = 0;
  return {
    premise: sk.premise, spine: sk.spine, sub: limits.subs[0], title: got.title,
    beats: sk.beats.map((x, i) => {
      const line = by.get(i + 1), last = i === sk.beats.length - 1;
      // the cutaway's line is the outline's own words, so it carries no made-up "time" (the first one written without thinking was sexual)
      let say = x.kind === 'montage' ? '' : x.cutaway ? 'This is worse than the time' : line?.say ?? '';
      if (x.role === 'hook' && say && !/[—–-]\s*$/.test(say)) say = `${say.replace(/[.!?,;:\s]+$/, '')}—`; // the hook is cut off
      let sfx = (line?.sfx ?? []).filter(s => s !== 'bass-drop' || last).slice(0, 1);
      if (sk.id === 'roast' && sfx.length && (last || ++effects > 2)) sfx = [];
      const start = it => (it.kind === 'video' ? Math.max(0, Math.min(it.desc.best_start ?? 0, it.dur - 2)) : 0);
      return {
        role: x.role, link: x.kind === 'montage' || i < 2 ? '' : x.role === 'turn' ? 'but' : 'therefore', who: x.who ?? '', sfx, say, text: '', hold: x.kind === 'montage' ? 2.5 : 2,
        shots: x.kind === 'montage' ? x.shots.map(item => ({ item, start: start(byId.get(item)) })) : [{ item: x.item, start: x.start }],
        ...(style.effects?.length ? { effects: x.effects ?? [] } : {}),
        ...(Object.keys(style.cards ?? {}).length ? { card: { kind: '', text: '' } } : {}),
        ...(style.label ? { label: x.cutaway ? 'cutaway' : '' } : {}),
      };
    }),
    end_card: '',
  };
}

// Stand-in lines at every word cap (a swear where one is asked for): what the layout's counts come to before any line is paid for.
const FILL = 'that secret keyboard plays notes for the boss upstairs again tonight and then some more after that one'.split(' ');
export const filler = sk => ({ title: 'Keys', beats: sk.beats.map((x, i) => ({ n: i + 1, say: x.kind === 'montage' ? '' : `${[...(sk.id === 'familyguy' ? [x.who === 'peter' ? 'Cleveland,' : 'Peter,'] : []), ...(x.swear ? ['damn'] : []), ...FILL].slice(0, x.cap).join(' ')}.` })) });

// The style's own counts that lint does not make: only to choose between answers, and reported.
export function slips(id, plan) {
  if (id !== 'roast') return [];
  const out = [], n = plan.beats.length, chain = say => (say.match(/-ass\b/gi) ?? []).length;
  plan.beats.forEach((b, i) => {
    if (!b.say) return;
    if (i === 0 && !/^boy, if you don'?t get your \S+ \S+ ass\s*[—–-]$/i.test(b.say.trim())) out.push(`the hook is not "Boy, if you don't get your <word> <word> ass—"`);
    else if (i === n - 1 && !(/^off that\b/i.test(b.say.trim()) && chain(b.say) === 2)) out.push('the payoff is not "Off that <object>" and a two-word chain');
    else if (i && i < n - 1 && !/["“]/.test(b.say) && (chain(b.say) === 3 || chain(b.say) < 2)) out.push(`beat ${i + 1}: a chain of ${chain(b.say)}`); // a quoted chat is the flat line
  });
  return out;
}
