// G. The flat TikTok voice with vine booms.
import { VOICED, knobs } from '../looks.mjs';

const k = knobs(import.meta.url); // the quick knobs, in tiktokvoice.json (the Studio edits them)

export default {
  name: 'TikTok voice',
  outline: k.outline,
  // Two ways into the same story, so --avoid can rotate them and two nights running do not open alike.
  subs: [
    { id: 'why', name: 'the question', fits: 'any roll', shape: 'The hook is a flat question about what the payoff clip shows at its start ({{"Ok so why is bro in a shopping cart."|"So what is bro doing in a shopping cart."|"Someone explain the shopping cart."}}). The middle is the answer, told in order from the beginning: each beat is the next thing that led there. The payoff line is the answer in full, and it is not a good reason.' },
    { id: 'how', name: 'the plan', fits: 'any roll', shape: 'The hook states what someone set out to do, naming the thing and the place, as a plan that sounds fine ({{"Bro said the cart would be faster."|"The plan was to take the cart."|"So bro had a plan for the cart."}}); when the roll shows no plan, what the day was meant to be ("Today was supposed to be about the cart."). The middle is that plan being carried out, each beat one step further from fine. The payoff line says what happens in the payoff clip as if that had been the plan all along ("So bro is in the cart now.").' },
  ],
  target: k.target, beats: k.beats, // the finished reel runs about 3 s over target: the pauses between beats and the 2 s the payoff clip plays on
  words: k.words, lineMax: k.lineMax,
  voice: k.voice,
  bed: k.bed, captions: k.captions, sfx: k.sfx,
  look: { ...VOICED, outro: 2, voVol: 2.2, fxVol: 0.8 }, // the payoff clip plays on for two seconds after the last word; the voice stays above the effects
};
