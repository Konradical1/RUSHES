// WHAT CODE ADDS TO THE NOTES, after describe (notes v7), for the whole roll at once:
//   bleepHeard()   names said in a clip (heard_names, and any name written in the picture) become [bleep] in heard, so no name
//                  reaches the writer, a caption or the narrator through a quote.
//   clipMusic()    whether a clip's own music stays (made in the scene) or goes (a song laid over a saved post).
//   funnyScores()  one funny score per item, 1 to 10, ranked within the roll: the describer's rubric plus the free signals the
//                  phone measured. `interest` (1 to 5) is derived from it, so everything that sorted by interest still works.
import { enforce } from './ai.mjs';
import { namesIn, nameRe } from './cast.mjs';

// The same names as the rule check (lib/cast.mjs), in any case: a name said in a clip is a name however the transcript spells it. A line
// that lost a name is marked `bleeped`, so the clip's own sound is muted there too (lib/censor.mjs muteNames).
export function bleepHeard(d) {
  const names = namesIn([...(d.heard_names ?? []), ...(d.redact ?? [])]).sort((a, b) => b.length - a.length);
  if (!names.length || !d.heard?.length) return d.heard;
  return d.heard.map(h => {
    const text = names.reduce((o, n) => o.replace(nameRe(n), '[bleep]'), h.text);
    return text === h.text ? h : { ...h, text, bleeped: true };
  });
}

// Notes made from other words than the phone heard now (or with no names analysis at all) know no names in them: every capitalised word
// but an everyday one ("Okay", "Don't", "I") counts as a name, so the line is bleeped and its sound muted rather than played unchecked.
// ponytail: a place or a brand is taken for a name too; that only quiets a line, and only until the item is described again.
const EVERYDAY = new Set("i i'm i'll i've i'd a an the and but or so oh ok okay yeah yes no nah hey hi hello yo wait stop look come go get got let let's what why how who where when this that these those there here it it's is are was we you your my me he she they them his her our their do don't did can can't just now well right alright please wow god dude bro guys man sorry thanks thank never bet dare must gotta cannot won't remember make try need have has".split(' '));
export const guessNames = heard => [...new Set((heard ?? []).flatMap(h => h.text.match(/\p{Lu}[\p{L}'’]*/gu) ?? []).map(w => w.replace(/['’]s$/, '')).filter(w => !EVERYDAY.has(w.toLowerCase())))];

// A song laid over a saved clip cannot be exported with the reel and fights the reel's own music: that clip is muted. Music made in
// the scene (someone at an instrument or singing, a band, a speaker in the room) is often the point and always stays.
// soundtrack needs three things: the describer saw the signs, the file was saved rather than recorded by this phone's camera (a camera
// original has no app music on it), and the sound labels hear music over most of the clip (or there are no labels to ask). Unsure is live.
export function clipMusic(it) {
  const d = it.desc;
  if (it.kind !== 'video' || !it.hasAudio) return { music: 'none', why: '' };
  const labels = it.sounds ?? (d.sounds?.length ? d.sounds : null);
  const cover = labels ? labels.filter(s => s.label === 'music').reduce((n, s) => n + Math.max(0, Math.min(s.t1, it.dur) - Math.max(0, s.t0)), 0) / it.dur : null;
  const why = enforce({ redact: d.redact ?? [], summary: d.clip_music_why ?? '' }).summary;
  if (d.clip_music === 'soundtrack' && it.origin !== 'camera' && (cover == null || cover >= 0.6)) {
    return { music: 'soundtrack', why: `${cover == null ? 'no sound labels' : `music over ${Math.round(cover * 100)}% of the clip`}; ${why || 'laid over the clip'}` };
  }
  return { music: d.clip_music === 'live' || d.clip_music === 'soundtrack' || cover >= 0.3 ? 'live' : 'none', why };
}

// The describer's rubric (0 to 3 each, anchored in the prompt) and what the phone measured for free.
const RUBRIC = { face: 1, action: 1, staged: 0.8, text: 0.8, sound: 0.5 };
const LAUGH = /laugh|giggl|chuckle|snicker/, SHOUT = /shout|yell|scream|battle cry|cheer/;
export function rawFunny(it) {
  const d = it.desc, f = d.funny ?? {};
  const rubric = Object.entries(RUBRIC).reduce((s, [k, w]) => s + w * Math.max(0, Math.min(3, Number(f[k]) || 0)), 0);
  const labels = (d.sounds ?? []).map(s => s.label);
  const signals = Math.min(1, Math.max(0, ((it.marks?.peak ?? 0) - 3) / 3)) // how hard a face changed, above what counts as a peak
    + Math.min(1.5, (labels.some(l => LAUGH.test(l)) ? 1 : 0) + (labels.some(l => SHOUT.test(l)) ? 0.5 : 0))
    + (it.marks?.loud?.length ? 0.5 : 0) // a sudden jump in loudness
    + (d.filter ? 1 : 0);
  return +(rubric + signals).toFixed(2);
}

// Ranked within the roll so the top item is always clearly the top: it gets 10 and nothing else gets more than 8. The rest spread
// over 1 to 8 by both their raw score and their place, so a roll where everything is middling still has a clear order.
export function funnyScores(usable) {
  const ranked = usable.map(it => ({ it, v: rawFunny(it) }))
    .sort((a, b) => b.v - a.v || (b.it.kind === 'video') - (a.it.kind === 'video') || (b.it.desc.people_count > 0) - (a.it.desc.people_count > 0) || a.it.epoch - b.it.epoch);
  const hi = ranked[0]?.v ?? 0, lo = ranked.at(-1)?.v ?? 0, n = ranked.length;
  ranked.forEach(({ it, v }, r) => {
    const score = r === 0 ? 10 : 1 + Math.round(7 * (0.5 * (hi > lo ? (v - lo) / (hi - lo) : 0) + 0.5 * (n > 1 ? (n - 1 - r) / (n - 1) : 0)));
    it.desc.funny_score = Math.min(r === 0 ? 10 : 8, score);
    it.desc.funny_raw = v;
    it.desc.interest = Math.max(1, Math.min(5, Math.round(it.desc.funny_score / 2)));
    it.desc.funny_why = enforce({ redact: it.desc.redact ?? [], summary: String(it.desc.funny_why ?? '') }).summary.split(/\s+/).slice(0, 6).join(' ');
  });
}

// All three, in memory (the cached notes keep what the describer wrote). Returns the clips whose music is muted, with why.
export function finishNotes(items) {
  const usable = items.filter(i => i.desc && !i.desc.sensitive);
  const muted = [];
  for (const it of usable) {
    // the guess only bleeps and mutes the clip's own words: it is never kept as heard_names, so the narrator's lines are not checked against it
    it.desc.heard = bleepHeard({ ...it.desc, heard_names: it.desc.heard_names ?? guessNames(it.desc.heard) }) ?? it.desc.heard;
    const m = clipMusic(it);
    it.desc.clip_music = m.music;
    if (m.music === 'soundtrack') muted.push({ item: it, why: m.why });
  }
  funnyScores(usable);
  return muted;
}
