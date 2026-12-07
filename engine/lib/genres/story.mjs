// D. A friend tells the story of the roll.
import { VOICED, one, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in story.json (the Studio edits them)

export default {
  name: 'Storytime',
  outline: k.outline,
  subs: one('friend', 'Hook on the wind-up, rewind, the spine in order, the payoff.'),
  target: k.target, beats: k.beats,
  words: k.words, lineMax: k.lineMax,
  voice: k.voice, // ElevenLabs "Liam"
  bed: k.bed, captions: k.captions,
  look: { ...VOICED, gap: k.look.gap, voVol: 2.4, bedVol: k.look.bedVol, outro: 2 }, // the payoff clip plays on for two seconds after the last word
};
