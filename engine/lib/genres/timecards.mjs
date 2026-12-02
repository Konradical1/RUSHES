// K. French narrator with time cards: an old undersea-cartoon narrator, the day cut into chapters by "a few moments later" cards.
// A plain voiced style for now: the cards are the default plain card and the narrator is a stand-in voice until its own is chosen.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Time cards',
  outline: `STYLE: TIME CARDS

A cheerful French narrator from an old undersea cartoon introduces this camera roll like a documentary about a strange little town, and the day is cut into chapters by time cards. who is "". Everything else is in say: text is "" and end_card is "".

- The hook, over the wind-up to the payoff: "Ah," and what is about to begin, never how it ends.
- Then the roll in time order. Between two items taken apart, one beat is a card of kind "time": its text is the real gap the way the cartoon says it ("A few moments later", "Two hours later", "The next morning"), worked out from the two items' "when"; a gap under twenty minutes is "A few moments later". Its say is "" and its hold is 1.6. Two or three cards a reel.
- The narrator's lines are warm and a little grand, eight to fourteen words, third person, present tense ("Here we see one of them, at the drums, at seven in the evening.").
- The payoff line is his shortest: one plain fact about it, or "And that is that."
- effects: a freeze on the moment before the payoff, a punch on one line that lands.`,
  subs: one('chapters', 'Ah on the wind-up, the roll in time order cut by two or three time cards, the payoff.'),
  target: { thin: 12, short: 16, full: 21 }, beats: { thin: [3, 4], short: [5, 7], full: [7, 10] },
  wordsPerSecond: 2.1, secondsPerShot: 3, lineMax: 15,
  voice: { voice: 'bm_george', speed: 1, age: 1 },
  bed: 'story', captions: 'none',
  cards: { time: 'a time card between two items taken apart: the real gap, said the way the cartoon says it' }, cardMax: 3,
  effects: ['freeze', 'punch'],
  look: { ...VOICED, gap: 0.3, voVol: 2.4, bedVol: 0.45, outro: 1.6, grade: { saturation: 1.3 } },
};
