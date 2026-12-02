// D. A friend tells the story of the roll.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Storytime',
  outline: `STYLE: STORYTIME

Someone their own age tells the story of this camera roll out loud, fast and casual, the way a person tells a story they have been waiting to tell. The words appear on screen as they are spoken. who is "".

- Everything is in say. text is "" on every beat and end_card is "".
- The hook line is over the wind-up to the payoff and starts mid-thought.
- Then it rewinds with "But first." and tells the spine in order, one sentence a beat, each one following from the last ("so", "but then", "that night"). People in the pictures are "someone", "they", "the one filming", never "you".
- At most twelve words a line. One shot per beat. Times the way they are said.
- The payoff line hands over to the clip and ends on a two-word flat verdict as its own sentence: "Great" and one true word for the dates after "The roll covers" in the brief ("night" or "day" for one or two days, "week" only when the first and last date are seven days apart or less, otherwise the month's name).

From other rolls, never reuse: "Okay so we need to talk about the ladder." "So that night they tried it again. Great night."`,
  subs: one('friend', 'Hook on the wind-up, rewind, the spine in order, the payoff.'),
  target: { thin: 9, short: 13, full: 18 }, beats: { thin: [2, 3], short: [4, 5], full: [5, 7] },
  words: { thin: 18, short: 26, full: 32 }, lineMax: 11,
  voice: { voice: 'am_michael', speed: 1.1, age: 1, eleven: { voiceId: 'TX3LPaxmHKxFdv7VOQHJ' } }, // ElevenLabs "Liam"
  bed: 'story', captions: 'none',
  look: { ...VOICED, gap: 0.3, voVol: 2.4, bedVol: 0.45, outro: 2 }, // the payoff clip plays on for two seconds after the last word
};
