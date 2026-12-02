// L. Reality show: a dry, bored narrator recaps the roll as last week's episode, "previously on" and all.
// A plain voiced style for now: the confessional lower thirds and the narrator's own voice are still to come.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Reality show',
  outline: `STYLE: REALITY SHOW

A dry, bored reality-show narrator recaps this camera roll as last week's episode, completely deadpan, treating every small thing as a dramatic development. who is "". Everything is in say: text is "" and end_card is "".

- The hook, over the wind-up to the payoff: "Previously on" and whose week or day it is ("Previously on Seb's week.") when the brief names the owner, otherwise "Previously, on this camera roll."
- Middle beats: one development each, five to twelve words, flat and specific, said as if it were a scandal ("Someone brings a cat into the situation.", "Tensions rise at the drum kit."). Real times from the notes.
- Once, and only once, a sarcastic aside of two to five words ("Bold choice.", "Nobody saw that coming.").
- The payoff line: "Tonight." or "Next week." and what the clip is about to show, at most seven words, never how it ends.
- People are "someone", "one of them", "the cast". The owner's name only as the brief allows; no other name.
- effects: a freeze with the aside, a punch on the scandal word.`,
  subs: one('previously', 'Previously on the wind-up, one development per item in time order, one sarcastic aside, next week on the payoff.'),
  target: { thin: 11, short: 15, full: 19 }, beats: { thin: [3, 4], short: [4, 6], full: [6, 8] },
  wordsPerSecond: 2.3, secondsPerShot: 2.6, lineMax: 13,
  voice: { voice: 'am_adam', speed: 1, age: 0.95 },
  bed: 'oneline', captions: 'none', owner: true, // may say "Previously on Seb's week"
  effects: ['freeze', 'punch'],
  look: { ...VOICED, gap: 0.3, bedVol: 0.35 },
};
