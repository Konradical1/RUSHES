// Cut it, the rules. Today's clips run right to left past a playhead, each with one cut mark, and a tap judges the
// mark nearest the playhead. Pure, so `node --test src/components/game/` can play it, and every function is a worklet:
// the strip moves in a frame callback and a tap is judged on the UI thread, on the frame it lands.

/** Sizes in pt on the mockup's 360 pt wide phone, speeds in pt a second. cutGeo scales them to the screen. */
const MOCK = { w: 126, pitch: 132, h: 224, slow: 96, fast: 180, step: 7, clean: 9, near: 22, split: 6 };
/** At least this many clips in the ring: one cut off at each end and the screen between. */
const MIN_SLOTS = 5;

export const WORDS = ['clean', 'close', 'early', 'late'] as const;
export type Word = (typeof WORDS)[number];
/** How a clip was judged: not yet, cleanly (its mark goes and a seam is left), or close or late (its mark fades). */
export const NONE = 0;
export const CLEAN = 1;
export const FAINT = 2;

export type CutGeo = {
  k: number; // pt per mockup pt
  w: number; // a clip
  h: number;
  pitch: number; // a clip and the gap after it
  head: number; // the playhead, from the left edge
  slow: number;
  fast: number;
  step: number; // speed added per clean cut in the run
  clean: number; // a tap this close to a mark is clean
  near: number; // and this close is close
  split: number; // how far the strip parts at a clean cut
  slots: number;
  notch: number[]; // each slot's cut mark, from its left edge
};

/**
 * The strip is a ring of `slots` clips, a whole number of rounds of the day's `clips` pictures, so each slot keeps its
 * picture and its mark for good and only moves: nothing is redrawn while the game runs.
 */
export function cutGeo(width: number, clips: number): CutGeo {
  const k = width / 360;
  const slots = clips ? clips * Math.ceil(MIN_SLOTS / clips) : MIN_SLOTS;
  const w = MOCK.w * k;
  // Somewhere in the middle 60% of each clip, unevenly: a fixed hash, so the strip is the same every game.
  const notch = Array.from({ length: slots }, (_, i) => Math.round(w * (0.2 + 0.6 * (Math.abs(Math.sin(i * 12.9898 + 78.233) * 43758.5453) % 1))));
  return {
    k, w, h: MOCK.h * k, pitch: MOCK.pitch * k, head: width / 2, slow: MOCK.slow * k, fast: MOCK.fast * k, step: MOCK.step * k,
    clean: MOCK.clean * k, near: MOCK.near * k, split: MOCK.split * k, slots, notch,
  };
}

export type Cut = {
  clock: number; // s of play: frame time, so it stops while the game is paused
  pos: number; // how far the strip has run
  speed: number;
  run: number; // clean cuts in a row
  started: boolean; // the first tap has landed
  cutK: number; // the clip of the last clean cut (NaN: none yet), where on the strip it was, and when
  cutAt: number;
  cutT: number;
  say: number; // the word showing, an index into WORDS (-1: none), and when it was said
  sayT: number;
  ks: number[]; // per slot: the clip its judgment belongs to, the judgment, and when
  marks: number[];
  markT: number[];
};

export function newCut(geo: CutGeo): Cut {
  const each = (v: number) => Array.from({ length: geo.slots }, () => v);
  return {
    clock: 0, pos: 0, speed: geo.slow, run: 0, started: false, cutK: NaN, cutAt: 0, cutT: -9, say: -1, sayT: -9,
    ks: each(NaN), marks: each(NONE), markT: each(-9),
  };
}

const mod = (n: number, m: number) => {
  'worklet';
  return ((n % m) + m) % m;
};

/** The clip slot `i` holds now: the one of its round from just off the left edge onwards. */
export function slotClip(pos: number, i: number, geo: CutGeo) {
  'worklet';
  const first = Math.floor(pos / geo.pitch);
  return first + mod(i - first, geo.slots);
}

/** How clip `kk` was judged. */
export function markOf(s: Cut, kk: number, geo: CutGeo) {
  'worklet';
  const i = mod(kk, geo.slots);
  return s.ks[i] === kk ? s.marks[i] : NONE;
}

/** One frame. The speed climbs gently with the run and eases back after a miss. `hold`: wait for the first tap. */
export function stepCut(s: Cut, dt: number, geo: CutGeo, hold: boolean) {
  'worklet';
  s.clock += dt;
  if (hold && !s.started) return;
  s.speed += (Math.min(geo.fast, geo.slow + s.run * geo.step) - s.speed) * (1 - Math.exp(-dt * 1.4));
  s.pos += s.speed * dt;
}

/**
 * A tap: judges the unjudged mark nearest the playhead. Returns the word, or null for a first tap that only starts a
 * held strip (`hold`, with Reduce Motion: the strip waits still until then).
 */
export function cut(s: Cut, geo: CutGeo, hold: boolean): Word | null {
  'worklet';
  if (!s.started) {
    s.started = true;
    if (hold) return null;
  }
  const head = s.pos + geo.head;
  const kc = Math.floor(head / geo.pitch);
  let near = NaN;
  let d = Infinity; // the mark's distance past the playhead: below 0, it has gone by
  for (let kk = kc - 1; kk <= kc + 1; kk++) {
    if (markOf(s, kk, geo) !== NONE) continue;
    const at = kk * geo.pitch + geo.notch[mod(kk, geo.slots)] - head;
    if (Math.abs(at) < Math.abs(d)) {
      near = kk;
      d = at;
    }
  }
  const off = Math.abs(d);
  const word: Word = off <= geo.clean ? 'clean' : off <= geo.near ? 'close' : d < 0 ? 'late' : 'early';
  // An early tap leaves the mark to be cut; anything else uses it up.
  if (word !== 'early') {
    const i = mod(near, geo.slots);
    s.ks[i] = near;
    s.marks[i] = word === 'clean' ? CLEAN : FAINT;
    s.markT[i] = s.clock;
  }
  if (word === 'clean') {
    s.run++;
    s.cutK = near;
    s.cutAt = near * geo.pitch + geo.notch[mod(near, geo.slots)];
    s.cutT = s.clock;
  } else if (word !== 'close') s.run = 0;
  s.say = WORDS.indexOf(word);
  s.sayT = s.clock;
  return word;
}

/** How far each side moves away from a clean cut `t` s after it: opens fast, holds, snaps shut, 0.3 s in all. */
export function splitAt(t: number, geo: CutGeo) {
  'worklet';
  if (t < 0 || t > 0.3) return 0;
  return geo.split * (t < 0.06 ? 1 - (1 - t / 0.06) ** 2 : t < 0.14 ? 1 : 1 - ((t - 0.14) / 0.16) ** 3);
}

/**
 * Where slot `i` is drawn: its left edge on screen (the whole strip parted at a clean cut), how far its own two
 * halves part, and its mark: judged, and how far its fade has got (0 to 1 over 0.2 s).
 */
export function place(s: Cut, i: number, geo: CutGeo, still: boolean) {
  'worklet';
  const kk = slotClip(s.pos, i, geo);
  const sp = still ? 0 : splitAt(s.clock - s.cutT, geo);
  const here = kk === s.cutK;
  const mark = markOf(s, kk, geo);
  return {
    x: kk * geo.pitch - s.pos + (here ? 0 : kk * geo.pitch < s.cutAt ? -sp : sp),
    inner: here ? sp : 0,
    mark,
    fade: mark === NONE ? 0 : Math.min(1, (s.clock - s.markT[i]) / 0.2),
  };
}
