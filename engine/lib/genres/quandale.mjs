// E. Quandale Dingle: a pitched voice announcing absurd crimes, buried in sound effects.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Quandale Dingle',
  outline: `STYLE: QUANDALE DINGLE

The meme: a deep, calm announcer reads out his own criminal record as an official statement, with total confidence and no pauses. He speaks in the first person as a character and is never anyone in the pictures. He stays flat and formal; the sound effects do the reacting. Overload is the joke. who is "".

- Everything is in say. text is "" and end_card is "".
- The hook line, over the wind-up to the payoff, is exactly: "What's up guys, it's Quandale Dingle here."
- Then ONE list, split over four beats, each item built from a real item in the roll. Beat one: "I have been arrested for multiple crimes, including" and a charge of two to five words that sounds like a real charge but is about an object ("grand theft donut"). Beat two: a second charge the same way. Beat three, always: "declaring war on Italy,". Beat four: "and" a tiny literal act in two or three words ("and public texting.").
- After the list, one or two flat facts of five to nine words. People in a picture are "my associates". He may name his lawyer: an old-fashioned first name, an object and a silly surname ("Bartholomew Chalkbucket Fingernoodle").
- The payoff line is his plan: "I will be escaping" something in the clip "at" its real time. "After that, I will take over the world."
- About 50 words in the whole reel. Never: contractions after the greeting, "you", questions, adjectives, "then", "so", reactions, a second list, relatives, names that play on anyone's ethnicity. Charges are about objects and are impossible or tiny. No weapons, explosions, drugs, death, violence or anything sexual, and nothing a viewer could believe about a real person.
- sfx: two or three on every beat except the payoff, which gets one. The list in the brief says when each fits.

Model lines from other rolls (never reuse): "I have been arrested for multiple crimes, including parallel parking a canoe," / "and loitering near soup." / "My associates were paid in gravel."`,
  subs: one('arrest', 'Greeting and charge on the wind-up, one absurd charge per item, the final charge on the payoff.'),
  target: { thin: 10, short: 14, full: 17 }, beats: { thin: [3, 4], short: [5, 6], full: [7, 8] },
  wordsPerSecond: 3.0, secondsPerShot: 2.2, lineMax: 16,
  voice: { voice: 'am_onyx', speed: 1.25, age: 0.86, fish: { id: '6b5d8dab6de149a88eff4db5cadd3147', speed: 1.15 } },
  bed: 'quandale', captions: 'none', sfx: 'overload',
  look: { ...VOICED, clipVol: 0.25, voVol: 2.8, fxVol: 0.6, bedVol: 0.2 }, // the voice has to stay on top of the effects
};
