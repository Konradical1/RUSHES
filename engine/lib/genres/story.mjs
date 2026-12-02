// D. A friend tells the story of the roll.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Storytime',
  outline: `STYLE: STORYTIME

Someone their own age tells the story of this camera roll out loud, fast and casual, the way a person tells a story they have been waiting to tell. The words appear on screen as they are spoken. who is "".

- Everything is in say. text is "" on every beat and end_card is "".
- The hook line is over the wind-up to the payoff and starts mid-thought: "Okay so we need to talk about what happened at one a.m."
- Then it rewinds: "But first." and the roll in order, one short sentence a beat. People in the pictures are "someone", "they", "everybody", "the one filming", never "you". Mix in fragments ("A kayak. At seven in the morning.").
- At most twelve words a line. One shot per beat. Times the way they are said.
- The payoff line hands over to the clip and ends on a two-word flat verdict as its own sentence: "Great" and one true word for the dates after "The roll covers" in the brief ("night" or "day" for one or two days, "week" only when the first and last date are seven days apart or less, otherwise the month's name). "And then this. Great night."
- The word budget in the brief is a hard limit.`,
  subs: one('friend', 'Hook on the wind-up, rewind, the roll in order, the payoff.'),
  target: { thin: 9, short: 13, full: 18 }, beats: { thin: [2, 3], short: [4, 5], full: [6, 8] },
  wordsPerSecond: 2.3, secondsPerShot: 2.6, lineMax: 13,
  voice: { voice: 'am_michael', speed: 1.1, age: 1, eleven: { voiceId: 'TX3LPaxmHKxFdv7VOQHJ' } }, // ElevenLabs "Liam"
  bed: 'story', captions: 'none',
  look: { ...VOICED, gap: 0.3, voVol: 2.4, bedVol: 0.45, outro: 2 }, // the payoff clip plays on for two seconds after the last word
};
