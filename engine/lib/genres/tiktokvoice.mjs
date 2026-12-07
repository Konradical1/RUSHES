// G. The flat TikTok voice with vine booms.
import { VOICED, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in tiktokvoice.json (the Studio edits them)

export default {
  name: 'TikTok voice',
  outline: k.outline,
  // Two threads over the same reveals, so --avoid can rotate them and the three frame lines are not the same every night.
  subs: [
    { id: 'why', name: 'why', fits: 'any roll', shape: 'The typist wants to know why the hook is happening and goes back through the camera roll for a reason. Rewind: a flat question naming what the hook showed ("Ok so why is bro in a shopping cart."). Verdict: "Not it." the first time, "Also not it." the second. Closing words: back to the hook\'s object ("Anyway. Back to the cart.").' },
    { id: 'how', name: 'how', fits: 'any roll', shape: 'The typist explains how the hook came about, and offers every picture as a step that explains nothing. Rewind: "Ok so here is how" and what the hook showed, in the hook\'s own words. Verdict: "Normal." the first time, "Still normal." the second. Closing words: the explanation is finished, "That is how."' },
  ],
  target: k.target, beats: k.beats, // the finished reel runs about 3 s over target: the pauses between beats and the 2 s the payoff clip plays on
  words: k.words, lineMax: k.lineMax,
  voice: k.voice,
  bed: k.bed, captions: k.captions, sfx: k.sfx,
  look: { ...VOICED, outro: 2, voVol: 2.2, fxVol: 0.8 }, // the payoff clip plays on for two seconds after the last word; the voice stays above the effects
};
