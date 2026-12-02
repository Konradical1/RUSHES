// C. The nature documentary, said plainly. Also the reference for dressing a genre with lib/dress.mjs: a film grade with letterbox
// bars (look.grade), a species lower third on each new subject (the writer's per-beat `label`), a corner channel mark, and subtitles.
import { HOOK, END, one } from '../looks.mjs';
import { text, createCanvas, W, SAFE } from '../dress.mjs';
import { shareTime, clearOf } from '../text.mjs';

const AMBER = '#e4b968';
const SUB_BOTTOM = 1236; // subtitles sit on the bottom of the area the apps leave clear (y 290-1250); the lower third goes above them

// The channel's corner mark, drawn here and nobody's real logo: a ring with a half sun on the horizon, and the name in poster type.
function mark() {
  const c = createCanvas(300, 84), x = c.getContext('2d');
  x.strokeStyle = 'rgba(255,255,255,0.8)'; x.lineWidth = 3;
  x.beginPath(); x.arc(40, 42, 33, 0, Math.PI * 2); x.stroke();
  x.fillStyle = AMBER; x.beginPath(); x.arc(40, 50, 15, Math.PI, 0); x.fill();
  x.beginPath(); x.moveTo(15, 50); x.lineTo(65, 50); x.stroke();
  x.globalAlpha = 0.85;
  x.drawImage(text('RUSHES', { font: 'League Gothic', weight: '400', size: 50, spacing: 7, shadow: 6 }), 80, -6);
  x.drawImage(text('NATURAL HISTORY', { size: 15, spacing: 4, shadow: 4 }), 82, 46);
  return c;
}

// The species card: the made-up Latin name in italic serif over a small line of true facts, with an amber rule at its left.
function species(latin, sub) {
  const t = text(latin, { font: 'Georgia', weight: '400', italic: true, size: 62, shadow: 12, maxWidth: 720, maxLines: 1 });
  const s = text(sub.toUpperCase(), { size: 24, spacing: 5, shadow: 8, color: 'rgba(255,255,255,0.9)' });
  const c = createCanvas(Math.max(t.width, s.width) + 24, t.height + s.height - 22), x = c.getContext('2d');
  x.fillStyle = AMBER; x.fillRect(8, 20, 5, c.height - 38);
  x.drawImage(t, 2, 0); // both texts' letters start 32 px in (each canvas has its own margin for the shadow)
  x.drawImage(s, 10, t.height - 22);
  return c;
}

// The hour as the narrator says it (hourOf in ai.mjs): 9:51 pm is "10 PM". ai.mjs cannot be imported here (styles.mjs -> genres -> ai.mjs is a cycle).
const at = (taken, o, late = 0) => new Date(new Date(taken).getTime() + late).toLocaleString('en-US', o);
export const observed = taken => (taken ? `observed ${at(taken, { weekday: 'long' })}, ${at(taken, { hour: 'numeric' }, 15 * 60e3)}` : 'observed in the wild'); // "observed Wednesday, 7 PM"

// Layers for the finished timeline (README, "Genre files"): the mark all along, a lower third on each beat the writer labelled, subtitles over everything.
function dress({ total, shots, lines }) {
  const out = [{ image: mark(), x: 170, y: 300, t0: 0, t1: total }];
  const firsts = shots.filter(s => s.kind !== 'card' && s.beat?.label && shots.find(x => x.b === s.b) === s).slice(0, 3);
  for (const s of firsts) {
    const end = Math.min(total - 0.2, s.t0 + 3.6, ...shots.filter(x => x.b === s.b).map(x => x.t0 + x.dur - 0.15));
    if (end - s.t0 < 1.5) continue;
    const image = species(s.beat.label, observed(s.item?.taken));
    // off the faces in the shot when there is a clear band above the subtitles (s.faces are screen boxes); a face that fills the frame leaves it where it is
    const y = clearOf(SUB_BOTTOM - 175 - image.height, image.height, s.faces, { ...SAFE, y0: 400, y1: SUB_BOTTOM - 160 });
    out.push({ image, x: 160, y, t0: s.t0 + 0.3, t1: end, enter: 'fade', exit: 'fade' });
  }
  // Documentary subtitles: whole sentences, one or two lines, each up for its share of the spoken line.
  for (const l of lines) {
    const parts = l.text.match(/[^.!?]+[.!?]*/g)?.map(p => p.trim()).filter(Boolean) ?? [];
    for (const p of shareTime(parts, l.t0, l.t1 - l.t0, 0.8)) {
      const image = text(p.text, { size: 42, maxWidth: 760, maxLines: 2, plate: 'rgba(0,0,0,0.5)', pad: 10 });
      out.push({ image, x: Math.round((W - image.width) / 2), y: SUB_BOTTOM - image.height, t0: p.t0, t1: p.t1, over: true });
    }
  }
  return out;
}

export default {
  name: 'Nature documentary',
  outline: `STYLE: NATURE DOCUMENTARY

An elderly British naturalist who has narrated wildlife films for sixty years is filming these people, with complete seriousness. He says plainly what they are doing, in the grammar of a wildlife film, and never notices that any of it is silly. He does not invent theories or rituals: the facts in his voice are enough.

- Third person, present tense. People are "the pack", "two of them", "one of them", "the other". Never a word for anyone's age. who is "".
- Everything is in say. text is "" on every beat and end_card is "".
- The hook line is over the wind-up to the payoff and promises it without giving it away: "At one in the morning, something happens that we have never filmed before."
- Whole spoken sentences, at most twelve words a line. A line may be two short sentences. Numbers and times spelled out: "seven in the morning".
- A shot with no people: he says what is there. One shot per beat.
- A face moment scored 4 or 5 is a rare behaviour caught on film: he notes it in the same flat voice ("The display lasts two seconds.").
- The payoff line is his shortest and flattest: "Nobody knows why."
- The word budget in the brief is a hard limit. He speaks slowly.`,
  label: `The film names each new species. On the first beat that shows a subject (a person, a group, an animal) give the made-up Latin species name the film would print: two or three words of obviously fake Latin built only from what they are doing in this item ("Homo percussor", "Felis supervisor domesticus", "Homo pianissimus nocturnus"). Never from a face, a nose, hair, a body, a filter or effect on the picture, clothes or age: only from the action. "" on every other beat, and at most three in a reel.`,
  subs: one('plain', 'Hook on the wind-up, then where they are, what they do, and the payoff with one flat line.'),
  target: { thin: 13, short: 17, full: 22 }, beats: { thin: [2, 3], short: [3, 4], full: [5, 6] },
  wordsPerSecond: 1.9, secondsPerShot: 3.8, lineMax: 13,
  voice: { voice: 'bm_george', speed: 0.95, age: 0.93 }, // ElevenLabs "George" speaks when a key is set
  bed: 'nature', captions: 'none',
  dress,
  look: {
    lead: 0.5, gap: 0.9, tail: 0, outro: 1.6, titleFor: 3, fade: true, zoom: 0.08, clipVol: 0.16, bedVol: 0.5, voVol: 2.6, musicStop: false, riser: false,
    title: HOOK, hook: HOOK, end: END,
    caption: { font: 'Georgia', size: 52, italic: true, shadow: 14, y: 0.6, maxWidth: 760, plate: 'rgba(0,0,0,0.45)' },
    // a film print: a touch less colour, warm highlights, soft corners, fine grain, and letterbox bars under the apps' own top and bottom bars
    grade: { saturation: 0.86, contrast: 1.05, gamma: 1.04, vignette: 'PI/5', bars: 150, filter: 'colorbalance=rh=0.04:bh=-0.04:rs=0.02:bs=-0.02,noise=alls=6:allf=t' },
  },
};
