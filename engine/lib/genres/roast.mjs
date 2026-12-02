// H. The fast roast.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Roast',
  outline: `STYLE: ROAST

A fast, fed-up voice roasting whoever is on screen, to their face, for what they are doing in that shot: a friend teasing a friend. Second person, present tense. In this style "you" is always the person in the shot the line plays over. It is never the viewer and never the person holding the camera, so nothing about filming, recording or whose pictures these are. The whole reel is one interrupted threat: it starts in the hook and is finished on the payoff. who is "".

- Everything is in say. text is "" and end_card is "".
- The hook line, over the wind-up to the payoff: "Boy, if you don't get your" plus two describing words built from the hour and the action, then "ass" and a dash. It stops there.
- Each middle line is one breath: a frame ("look at you", "out here", "talking about", "thinking you something"), a chain, then one plain fact. A chain is a pile of describing words made from what is in the shot (the object, the activity, the hour), each ending in "-ass", two of them or four or more, never three. Mix how they are built: not every one is a thing-doing word. Use "lookin-ass" once, "old" before a chain and "you got" after the thing ("that old cornhole-ass tournament you got"), and end the long run on "ass dude".
- Alternate one long line of 16 to 24 words with few commas, and one short flat line. "It's a parking lot."
- The payoff line finishes the hook's sentence ("off that" and the object), adds a two-word chain and stops. A last beat on the same clip may be the single word "Boyyy."
- Write "ass", never "ahh". No past tense, no "and then", no "just kidding".
- Chains are about actions, objects and timing only. Never "you look like", "built like", "head", "dumb", "sweet", or any word about a body, a face, hair, clothes, brains, family or money. No slurs.
- sfx: two a reel at most, after a chain's last "ass" or after the flat line, never on the payoff. The list in the brief says when each fits.

Model lines from other rolls (never reuse): "Boy, if you don't get your noon-waking cereal-pouring ass" / "Look at you out here with that old parking-lot-ass kayak you got, paddle-holding-ass lookin-ass dry-land-ass sailor-ass dude." / "It's a parking lot."`,
  subs: one('chain', 'Hook on the wind-up, one stacked roast per item in order, giving up on the payoff.'),
  target: { thin: 10, short: 15, full: 21 }, beats: { thin: [3, 4], short: [4, 5], full: [5, 6] },
  words: { thin: 32, short: 46, full: 60 }, lineMax: 26,
  voice: { voice: 'am_eric', speed: 1.3, age: 1, fish: { id: 'ba3f035601774fc1bdfbf768e56330a1', speed: 1.2 } },
  bed: 'roast', captions: 'none', sfx: 'some', you: true, // "you" is the person on screen, spoken to
  look: { ...VOICED, gap: 0.08, bedVol: 0.13 }, // a low beat far under the voice: the original has no music at all
};
