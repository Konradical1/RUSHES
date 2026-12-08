// WHAT CODE ADDS TO THE NOTES, after describe (notes v7), for the whole roll at once:
//   bleepHeard()   swear words said in a clip become [bleep] in heard (bleeped on the clip's sound and in quotes); names stay.
//   clipMusic()    whether a clip's own music stays (made in the scene) or goes (a song laid over a saved post).
//   funnyScores()  one funny score per item, 1 to 10, ranked within the roll: the describer's rubric plus the free signals the
//                  phone measured. `interest` (1 to 5) is derived from it, so everything that sorted by interest still works.
import { enforce } from './ai.mjs';
import { spoken } from './looks.mjs';

// Swear words said in a clip become [bleep] in heard, and a line that lost one is marked `bleeped`, so the clip's own sound is muted on that
// word with a bleep as long as it (lib/censor.mjs muteNames) and a quote shows it as the black bar. Names are never bleeped any more
// (2026-12-08, Konrad: "It should bleep out the cuss words to make it seem funnier... Don't bleep out names. That's stupid"). The strong
// ones only, so a bleep stays an occasion: "damn", "hell" and "crap" play as said; a transcript's own "f***" counts.
const SWEAR = /\b(?:(?:mother)?fuck\w*|shit\w*|bullshit|bitch\w*|ass(?:hole)?s?|dick(?:head)?s?|pussy|cunts?|bastards?)\b|\b\w\*{2,}\w*/gi;
export function bleepHeard(d) {
  if (!d.heard?.length) return d.heard;
  return d.heard.map(h => {
    const text = h.text.replace(SWEAR, '[bleep]');
    return text === h.text ? h : { ...h, text, bleeped: true };
  });
}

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
  return +(rubric + signals + energy(it)).toFixed(2);
}
// ENERGY: the rubric is judged from ten still frames at most, so a long clip of friends all talking at once, laughing and shouting, scored 2
// of 10 and got a 2 s sliver (2026-12-07). What the phone heard says it: talk over most of the clip (up to 1 at half of it talked over, words
// sung to a song not counted) and three people or more (0.5), both counted in full from 30 s on, since ten frames show a short clip well and
// a long one barely; and the laughs, shouts and cheers after the first one (0.15 each, up to 1: the first is in `signals` above). Up to 2.5,
// about two rubric lines at 2, so a long, talky, excited group clip lands in the roll's top half without outranking a real fail or a face
// that is the joke (on the test rolls a clip under 15 s gains 0 to 0.7, the 112 s one 2.5).
export function energy(it) {
  const d = it.desc;
  if (it.kind !== 'video' || !it.dur) return 0;
  const talk = spoken(it).reduce((n, h) => n + Math.max(0, Math.min(h.t1, it.dur) - Math.max(0, h.t0)), 0) / it.dur;
  const loud = (d.sounds ?? []).filter(s => LAUGH.test(s.label) || SHOUT.test(s.label)).length;
  return (Math.min(1, 2 * talk) + ((d.people_count ?? 0) >= 3 ? 0.5 : 0)) * Math.min(1, it.dur / 30) + Math.min(1, 0.15 * Math.max(0, loud - 1));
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
    it.desc.heard = bleepHeard(it.desc) ?? it.desc.heard;
    const m = clipMusic(it);
    it.desc.clip_music = m.music;
    if (m.music === 'soundtrack') muted.push({ item: it, why: m.why });
  }
  funnyScores(usable);
  return muted;
}
