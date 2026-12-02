// C. The nature documentary, said plainly.
import { HOOK, END, one } from '../looks.mjs';

export default {
  name: 'Nature documentary',
  outline: `STYLE: NATURE DOCUMENTARY

An elderly British naturalist who has narrated wildlife films for sixty years is filming these people, with complete seriousness. He says plainly what they are doing, in the grammar of a wildlife film, and never notices that any of it is silly. He does not invent theories or rituals: the facts in his voice are enough.

- Third person, present tense. People are "the pack", "two of them", "one of them", "the other". Never a word for anyone's age. who is "".
- Everything is in say. text is "" on every beat and end_card is "".
- The hook line is over the wind-up to the payoff and promises it without giving it away: "At one in the morning, something happens that we have never filmed before."
- Whole spoken sentences, at most twelve words a line. A line may be two short sentences. Numbers and times spelled out: "seven in the morning".
- A shot with no people: he says what is there. One shot per beat.
- The payoff line is his shortest and flattest: "Nobody knows why."
- The word budget in the brief is a hard limit. He speaks slowly.`,
  subs: one('plain', 'Hook on the wind-up, then where they are, what they do, and the payoff with one flat line.'),
  target: { thin: 13, short: 17, full: 22 }, beats: { thin: [2, 3], short: [3, 4], full: [5, 6] },
  wordsPerSecond: 1.9, secondsPerShot: 3.8, lineMax: 13,
  voice: { voice: 'bm_george', speed: 0.95, age: 0.93 }, // ElevenLabs "George" speaks when a key is set
  bed: 'nature', captions: 'none',
  look: {
    lead: 0.5, gap: 0.9, tail: 0, outro: 1.6, titleFor: 3, fade: true, zoom: 0.08, clipVol: 0.16, bedVol: 0.5, voVol: 2.6, musicStop: false, riser: false,
    title: HOOK, hook: HOOK, end: END,
    caption: { font: 'Georgia', size: 52, italic: true, shadow: 14, y: 0.6, maxWidth: 760, plate: 'rgba(0,0,0,0.45)' },
  },
};
