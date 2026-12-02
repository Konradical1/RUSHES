// J. Open-world crime game mission: the camera roll as a list of objectives, then mission passed (or failed).
// A plain voiced style for now: the game's on-screen objective text and result screen, and its voice, are still to come.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'Mission',
  outline: `STYLE: MISSION

The camera roll is a mission in an open-world crime game. A calm mission giver on the phone gives the player the objectives one at a time, as if this roll were the mission: each item is the next objective, said plainly as an order. who is "". Everything is in say. text is "" and end_card is "".

- The hook, over the wind-up to the payoff: the mission's name the way a game prints it, three to five words ("Mission: The Drum Kit."), and nothing about how it ends.
- Middle beats: one objective each, an order of three to nine words about what really happens in that item ("Get to the gym.", "Find the cat.", "Be at the drum kit by 7 pm."). Orders have no "you" in them and never point at a person in a picture.
- The payoff: the clip plays and the line is the result, "Mission passed." or, when it plainly goes wrong, "Mission failed.", and at most four more words.
- Nothing illegal, no weapons, no cars being taken, no police: the missions are the ordinary things in the roll.
- effects: a punch when an objective lands, a freeze just before something goes wrong, slowmo on the payoff.`,
  subs: one('objectives', 'The mission name on the wind-up, one objective per item in time order, passed or failed on the payoff.'),
  target: { thin: 10, short: 14, full: 18 }, beats: { thin: [3, 4], short: [5, 6], full: [7, 9] },
  wordsPerSecond: 2.2, secondsPerShot: 2.2, lineMax: 11,
  voice: { voice: 'am_eric', speed: 1, age: 0.95 },
  bed: 'mission', captions: 'none',
  effects: ['punch', 'freeze', 'slowmo', 'flash'],
  look: { ...VOICED, gap: 0.25, bedVol: 0.35, grade: { saturation: 1.3, contrast: 1.06 } },
};
