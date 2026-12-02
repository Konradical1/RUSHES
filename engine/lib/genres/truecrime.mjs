// M. True crime: a serious documentary narrator lays out the roll as a case file. Nothing illegal happened; the seriousness is the joke.
// A plain voiced style for now: the evidence-board look and the narrator's own voice are still to come.
import { VOICED, one } from '../looks.mjs';

export default {
  name: 'True crime',
  outline: `STYLE: TRUE CRIME

A serious true-crime documentary narrator lays out this camera roll as a case: the times, the places and what was found, in a low, even voice, as if every ordinary thing were evidence. Nothing illegal happened and he never says it did: the case is about something small and true, and the seriousness is the joke. who is "". Everything is in say: text is "" and end_card is "".

- The hook, over the wind-up to the payoff: the day and time, then that something happened, never what ("Monday, seven p.m. Something happened in this room.").
- Middle beats: the timeline, one item each, six to fourteen words: when, where (only as the notes allow) and what was seen, read like evidence ("Eleven a.m. A gym. One of them is holding a basketball.").
- The case has a name, said once: built from the owner's roll when the brief names the owner ("The case of Seb's week"), otherwise from the payoff's object ("The drum kit case").
- A suspect may only be an animal or an object. Never a crime, a victim, police, a weapon, blood, or anything a viewer could believe about a real person.
- The payoff line is one quiet sentence of at most seven words.
- effects: a freeze on a piece of evidence, slowmo on the payoff.`,
  subs: one('case', 'The time and something happened on the wind-up, the timeline as evidence, the case name once, a quiet payoff.'),
  target: { thin: 12, short: 16, full: 21 }, beats: { thin: [3, 4], short: [4, 6], full: [6, 8] },
  wordsPerSecond: 2.1, secondsPerShot: 3, lineMax: 15,
  voice: { voice: 'am_onyx', speed: 0.95, age: 0.9 },
  bed: 'truecrime', captions: 'none', owner: true, // may say "The case of Seb's week"
  effects: ['freeze', 'punch', 'slowmo'],
  look: { ...VOICED, gap: 0.4, voVol: 2.4, bedVol: 0.4, outro: 1.6, grade: { saturation: 0.55, contrast: 1.1, vignette: true } },
};
