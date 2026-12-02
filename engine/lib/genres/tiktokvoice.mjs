// G. The flat TikTok voice with vine booms.
import { VOICED } from '../looks.mjs';

export default {
  name: 'TikTok voice',
  outline: `STYLE: TIKTOK VOICE

The flat text-to-speech voice, reading what a 17-year-old typed while scrolling back through a camera roll: unimpressed, specific, never knowing anything is funny. The sound effects react. who is "". Everything is in say: text is "" and end_card is "".

ONE SENTENCE A BEAT, one to eight words. A spine item usually takes two beats, same item and start: the normal version, then the reveal. A chat takes one beat only, its reveal.
- The reveal: the one true detail, visible in the picture, that makes it not normal, naming the object again (printed words, what it turns out to be, a count, the clock time). Never what a person holds or means.
- The callback, the best line: the hook's object turns up in another spine item; say what is going on there, then "Same" and the object.

THE THREAD, as the variant says: hook, rewind, the spine in time order with the verdict between reveals, the calm line, payoff.
- The hook: what is starting in the payoff clip, then its real clock time.
- The calm line, once, late, on a spine picture with nothing wrong in it: a flat approval, then something nice cut off by a dash.
- The payoff: "Anyway." and the variant's closing words, four at most.

TYPED: "bro" is one person, two to four times; else "someone", "they", "these two". Never "you", he or she, or slang. Full stops only, apart from the one dash. Never calls a thing weird or funny.

SOUND EFFECTS on every reveal, the callback, the hook and the payoff, never the same twice in a row; the rest stay bare. "vine-boom" on reveals of objects, "bass-drop" only on the payoff, "hells-kitchen" only on the hook, "undertaker-bell" only on the callback.

From other rolls, never reuse: "Then bro bought a kayak." "The kayak is in a parking lot."`,
  // Two threads over the same reveals, so --avoid can rotate them and the three frame lines are not the same every night.
  subs: [
    { id: 'why', name: 'why', fits: 'any roll', shape: 'The typist wants to know why the hook is happening and goes back through the camera roll for a reason. Rewind: a flat question naming what the hook showed ("Ok so why is bro in a shopping cart."). Verdict: "Not it." the first time, "Also not it." the second. Closing words: back to the hook\'s object ("Anyway. Back to the cart.").' },
    { id: 'how', name: 'how', fits: 'any roll', shape: 'The typist explains how the hook came about, and offers every picture as a step that explains nothing. Rewind: "Ok so here is how" and what the hook showed, in the hook\'s own words. Verdict: "Normal." the first time, "Still normal." the second. Closing words: the explanation is finished, "That is how."' },
  ],
  target: { thin: 9, short: 14, full: 18 }, beats: { thin: [3, 5], short: [6, 8], full: [8, 11] }, // the finished reel runs about 3 s over target: the pauses between beats and the 2 s the payoff clip plays on
  words: { thin: 24, short: 36, full: 44 }, lineMax: 12,
  voice: { voice: 'af_heart', speed: 1.1, age: 1, fish: { id: 'b3a3709cecf94bcf8a4747cca1c6fb4c', speed: 1.12 } },
  bed: 'tiktokvoice', captions: 'none', sfx: 'some',
  look: { ...VOICED, outro: 2, voVol: 2.2, fxVol: 0.8 }, // the payoff clip plays on for two seconds after the last word; the voice stays above the effects
};
