// I. Fighting-game announcer: every item is a round, every action a move.
// A plain voiced style for now: the arcade look (health bars, round cards, K.O. screen) and the announcer's Fish Audio voice are still to come.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Fight announcer',
  outline: `STYLE: FIGHT ANNOUNCER

The camera roll is a fighting game. A huge arcade announcer calls it out loud: each item is a round, the people in it are the fighters, and what they are really doing is the move. He shouts short calls, never a full sentence and never anything quiet. who is "". Everything is in say. text is "" and end_card is "".

- The hook, over the wind-up to the payoff: "Round one." and the two to four words of what is about to start ("Round one. Drums."), never how it ends.
- Each middle beat is one call of two to eight words: a round ("Round two!") or the move as a game would name it, built from what someone is doing ("Double dribble combo!", "Cat attack, from above!"). A move is an action or an object, never a person.
- Numbers are rounds or hit counts taken from real counts in the notes.
- The payoff: the clip plays and he calls the finish in one to three words a game would use: "K.O.!", "Perfect!", "Flawless victory!", "Finish it!".
- Nobody gets hurt: moves are what the people are really doing. No blood, no injury, no weapons; "fight", "combo", "K.O." are the only fighting words.
- effects: a punch on a move's name, a shake or a flash on a shouted round, a freeze on the payoff just before the finish call.`,
  subs: one('rounds', 'Round one on the wind-up, one round or move per item in time order, the finish call on the payoff.'),
  target: { thin: 9, short: 13, full: 17 }, beats: { thin: [3, 4], short: [5, 7], full: [8, 10] },
  wordsPerSecond: 2.2, secondsPerShot: 1.8, lineMax: 10,
  voice: { voice: 'am_onyx', speed: 1.05, age: 0.86 },
  bed: 'fight', captions: 'none',
  effects: ['punch', 'shake', 'flash', 'freeze', 'slowmo'], effectsMax: 8,
  look: { ...VOICED, clipVol: 0.25, voVol: 2.6, bedVol: 0.3, grade: { saturation: 1.25, contrast: 1.12 } },
};
