// The making screen's rig: the curves, the mascot's pose and each scene's choreography, ported from the reviewed mock
// (docs/mockups/home-making/src/making-dot.html, concept M1). Everything is in stage units, the mock's 320 x 380
// stage; the stage multiplies by its pt per unit. All worklets: the stage runs them every frame on the UI thread.
import type { Scene } from '@/lib/pace';

/** What the stage can show: the steps, ready, failed, and the hand-off from Home's countdown. */
export type Act = Scene | 'handoff';

// ---------- curves: the mock's --ease, --spring and an in-out, solved per frame ----------

export const clamp = (v: number, a = 0, b = 1) => {
  'worklet';
  return Math.min(b, Math.max(a, v));
};
export const lerp = (a: number, b: number, p: number) => {
  'worklet';
  return a + (b - a) * p;
};
/** How far t is from a to b, 0 to 1. */
export const seg = (t: number, a: number, b: number) => {
  'worklet';
  return b === a ? (t >= b ? 1 : 0) : clamp((t - a) / (b - a));
};
function cubic(x: number, x1: number, y1: number, x2: number, y2: number) {
  'worklet';
  if (x <= 0) return 0;
  if (x >= 1) return 1;
  let lo = 0;
  let hi = 1;
  let s = x;
  for (let i = 0; i < 20; i++) {
    if (3 * x1 * s * (1 - s) * (1 - s) + 3 * x2 * s * s * (1 - s) + s * s * s < x) lo = s;
    else hi = s;
    s = (lo + hi) / 2;
  }
  return 3 * y1 * s * (1 - s) * (1 - s) + 3 * y2 * s * s * (1 - s) + s * s * s;
}
/** motion.ease. */
export const EASE = (p: number) => {
  'worklet';
  return cubic(p, 0.22, 1, 0.36, 1);
};
/** Something landing: one small overshoot. */
export const SPRING = (p: number) => {
  'worklet';
  return cubic(p, 0.34, 1.56, 0.64, 1);
};
export const INOUT = (p: number) => {
  'worklet';
  return cubic(p, 0.65, 0, 0.35, 1);
};
export const IN = (p: number) => {
  'worklet';
  return p * p;
};
export const OUT = (p: number) => {
  'worklet';
  return 1 - (1 - p) * (1 - p);
};
const bump = (t: number, a: number, b: number) => {
  'worklet';
  return t <= a || t >= b ? 0 : Math.sin((Math.PI * (t - a)) / (b - a));
};
/** The dot keeps its mass when it squashes. */
export const vol = (sy: number) => {
  'worklet';
  return Math.pow(sy, -0.6);
};
export const wrap = (t: number, n: number) => {
  'worklet';
  return ((t % n) + n) % n;
};
const blinkAt = (t: number, t0: number) => {
  'worklet';
  return t < t0 || t > t0 + 0.11 ? 0 : t < t0 + 0.045 ? EASE((t - t0) / 0.045) : 1 - EASE((t - t0 - 0.045) / 0.065);
};

/** Each looping scene takes turns through its variations, VAR seconds each (of the scene's own time). */
export const VAR = 8;
const VHOP = 0.7; // the change: the dot hops from the last variation into the next
/** Which variation is on at t, the one before it, and how far the hop between them is (1: done). */
export function variant(t: number, n: number) {
  'worklet';
  const i = Math.max(0, Math.floor(t / VAR));
  return { v: i % n, was: (i + n - 1) % n, p: i === 0 ? 1 : seg(t - i * VAR, 0, VHOP) };
}

// ---------- the mascot: one dot, one wink ----------

export type DotPose = { x: number; y: number; d: number; sx: number; sy: number; r: number; o: number; play: number };
/** u: the wink's size (1 = the logo with a 100-unit dot). open: the wink opens into a round eye. flat: the arc straightens. */
export type WinkPose = { x: number; y: number; u: number; r: number; o: number; open: number; sweep: number; flat: number };
export type Pose = { dot: DotPose; wink: WinkPose };

const D = (x: number, y: number, d: number, more?: Partial<DotPose>): DotPose => {
  'worklet';
  return { x, y, d, sx: 1, sy: 1, r: 0, o: 1, play: 0, ...more };
};
const Wk = (x: number, y: number, u: number, more?: Partial<WinkPose>): WinkPose => {
  'worklet';
  return { x, y, u, r: 0, o: 1, open: 0, sweep: 1, flat: 0, ...more };
};
/** The logo with its dot d units wide, centred on cx, cy (in its 230 x 100 box the dot is at 50,50, the wink's middle at 176,45). */
const logo = (cx: number, cy: number, d: number): Pose => {
  'worklet';
  const x = cx - 0.65 * d;
  return { dot: D(x, cy, d), wink: Wk(x + 1.26 * d, cy - 0.05 * d, d / 100) };
};
/** The wink as a ring round the dot: the arc's own centre (176.7, 88.4) sits on the dot. r 0 is a headphone band, 180 a mic cradle. */
const ring = (x: number, y: number, u: number, r: number) => {
  'worklet';
  const a = (r * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const ox = 0.72 * u;
  const oy = 43.35 * u;
  return Wk(x - (ox * c - oy * s), y - (ox * s + oy * c), u, { r });
};
/** 42.7: the arc's inner radius in logo units. */
const ringU = (d: number, gap: number) => {
  'worklet';
  return (d / 2 + gap) / 42.7;
};

// Worklets are not hoisted on the UI thread: anything a worklet calls is defined above it in this file.
/** The hop from one pose to the next, p 0 to 1: squash, fly, land with one small overshoot. */
export function blend(F: Pose, G: Pose, p: number): Pose {
  'worklet';
  const f = F.dot;
  const g = G.dot;
  const play = g.play >= f.play ? lerp(f.play, g.play, seg(p, 0.75, 1)) : lerp(f.play, g.play, seg(p, 0, 0.25));
  let dot: DotPose;
  if (f.o < 0.05 || g.o < 0.05) { // appears at, or leaves from, its spot
    const inn = g.o >= 0.05;
    const a = inn ? seg(p, 0.3, 1) : 1 - seg(p, 0, 0.5);
    const src = inn ? g : f;
    dot = { ...src, d: src.d * (inn ? lerp(0.3, 1, SPRING(a)) : lerp(0.6, 1, a)), o: src.o * (inn ? clamp(a * 3) : a), play };
  } else if (p < 0.2) {
    const sy = f.sy * (1 - 0.22 * EASE(p / 0.2));
    dot = { ...f, sy, sx: vol(sy), y: f.y + (f.d * (f.sy - sy)) / 2, play };
  } else if (p < 0.78) {
    const a = seg(p, 0.2, 0.78);
    const e = INOUT(a);
    const s = Math.sin(Math.PI * a);
    const dist = Math.hypot(g.x - f.x, g.y - f.y);
    const sy = 1 + 0.14 * s;
    dot = { ...g, x: lerp(f.x, g.x, e), y: lerp(f.y, g.y, e) - (24 + 0.32 * dist) * s, d: lerp(f.d, g.d, e), r: lerp(f.r, g.r, e), sy, sx: vol(sy), play };
  } else {
    const sy = g.sy * lerp(0.8, 1, SPRING(seg(p, 0.78, 1)));
    dot = { ...g, sy, sx: g.sx * vol(sy), y: g.y + (g.d * (g.sy - sy)) / 2, play };
  }
  const a = F.wink;
  const b = G.wink;
  const e = INOUT(seg(p, 0.08, 0.92));
  const dr = wrap(b.r - a.r + 180, 360) - 180;
  return {
    dot,
    wink: {
      x: lerp(a.x, b.x, e), y: lerp(a.y, b.y, e), u: lerp(a.u, b.u, e), r: a.r + dr * e, o: lerp(a.o, b.o, e),
      open: a.open * (1 - e), sweep: lerp(a.sweep, b.sweep, e), flat: lerp(a.flat, b.flat, e),
    },
  };
}

// ---------- hand-off: Home's countdown folds into the dot, the wink draws in and winks ----------

export const HX = 105.4; // where the logo's dot will sit
export const HY = 166;
/** How long the hand-off plays before the first step. Keep equal to HANDOFF_MS in lib/pace.ts, which holds sending back by it. */
export const HANDOFF_PLAY = 2.45;

function handoffPose(t: number): Pose {
  'worklet';
  const L = logo(160, HY, 84);
  L.dot.d = 84 * lerp(0.2, 1, SPRING(seg(t, 1.3, 1.75)));
  L.dot.o = t < 1.3 ? 0 : 1;
  L.wink.sweep = EASE(seg(t, 1.55, 1.95));
  L.wink.o = t < 1.55 ? 0 : 1;
  L.wink.open = EASE(seg(t, 2.02, 2.12)) * (1 - EASE(seg(t, 2.22, 2.36)));
  return L;
}

// ---------- sending: each real upload, a card off the stack, headed up and away by the dot ----------

export const SP = 1.1; // one card's beat
/** A card leaves this often, round and round the stack, whatever the uploads do: a slow or stuck upload still moves. */
export const SEND_EVERY = 1.9;
const SG = 350; // the ground
const SX = 182; // the dot's spot
const SD = 52; // and its size
const HIT = 182; // where card meets dot
const JIT = [[0, -3], [4, 4], [-4, -6], [3, 3], [-2, -1]];
/** A launch time for a card that has not gone, and one for a card that went before the screen opened. */
export const NOT_YET = 1e9;
export const LONG_AGO = -1e9;

// A slow upload still looks alive: between cards the dot breathes and glances up at the next one. p: seconds into the idle.
const idleSy = (p: number) => {
  'worklet';
  return 1 - 0.05 * (0.5 - 0.5 * Math.cos((2 * Math.PI * p) / 1.8));
};
const idleR = (p: number) => {
  'worklet';
  return -8 * Math.sin((Math.PI * p) / 2.4) ** 2;
};
/** Seconds into the idle at T: since the stage's clock started when no card has gone yet, else since the last beat ended. */
export const idleAt = (T: number, last: number) => {
  'worklet';
  return last < LONG_AGO / 2 ? T : T - last - SP;
};

/**
 * last: when the latest card was sent off (stage seconds); from: how far into the idle the dot was then. Between
 * uploads it idles; each beat starts out of that idle, not from rest, so a card leaving never makes it jump.
 */
function sendingPose(T: number, last: number, from: number): Pose {
  'worklet';
  const u = T - last;
  const gy = SG - SD / 2;
  const top = HIT + 51.5;
  const apex = top + SD / 2;
  let y = gy;
  let sy = 1;
  let at = 0; // 0 on the ground, 1 in the air, 2 against the card
  let r = 0;
  if (u >= 0 && u < SP) {
    if (u >= 0.08 && u < 0.2) sy = 1 - 0.2 * EASE(seg(u, 0.08, 0.2)); // gets ready
    else if (u >= 0.2 && u < 0.34) {
      const a = seg(u, 0.2, 0.34);
      y = lerp(gy, apex, OUT(a));
      sy = lerp(1.15, 1, a);
      at = 1;
    } else if (u >= 0.34 && u < 0.42) {
      sy = 1 - 0.2 * bump(u, 0.34, 0.42); // heads the card
      at = 2;
    } else if (u >= 0.42 && u < 0.64) {
      const a = seg(u, 0.42, 0.64);
      y = lerp(apex, gy, IN(a));
      sy = 1 + 0.08 * a;
      at = 1;
    } else if (u >= 0.64 && u < 0.7) sy = lerp(1.08, 0.8, EASE(seg(u, 0.64, 0.7))); // lands
    else if (u >= 0.7) sy = lerp(0.8, 1, SPRING(seg(u, 0.7, 0.98)));
    r = -18 * Math.sin((Math.PI * u) / SP) ** 2;
    if (u < 0.2) { // out of the breath it was in (gets ready by 0.2, still on the ground)
      const a = EASE(seg(u, 0, 0.2));
      sy = lerp(idleSy(from), sy, a);
      r = lerp(idleR(from), r, a);
    }
  } else {
    const p = idleAt(T, last);
    sy = idleSy(p);
    r = idleR(p);
  }
  if (at === 0) y = SG - (SD * sy) / 2;
  if (at === 2) y = top + (SD * sy) / 2;
  return { dot: D(SX, y, SD, { sy, sx: vol(sy) }), wink: Wk(SX + 1.26 * SD, gy - 0.05 * SD, SD / 100, { r }) };
}

/** Card i of the uploads: on the stack at its level (0 on the ground), or on its way once launched at L. */
export function sendCard(i: number, T: number, L: number, level: number) {
  'worklet';
  const [jx, jr] = JIT[i % 5];
  const bx = 78 + jx;
  const by = SG - 51.5 - level * 3.5;
  const u = T - L;
  let x = bx;
  let y = by;
  let r = jr;
  let o = clamp((level + 1) * 3); // a card joining the bottom of the stack fades in behind the rest
  if (u >= 0 && u < 0.34) { // flips off the stack and drops toward the dot
    const a = seg(u, 0, 0.34);
    x = lerp(bx, SX, EASE(a));
    y = lerp(by, HIT, a) - 80 * Math.sin(Math.PI * a);
    r = lerp(jr, -10, a);
    o = 1;
  } else if (u >= 0.34 && u < 0.38) { // pressed against the dot's head
    x = SX;
    y = HIT - 3 * seg(u, 0.34, 0.38);
    r = -10;
    o = 1;
  } else if (u >= 0.38 && u < 1) { // headed up and away
    const a = seg(u, 0.38, 1);
    x = SX + 50 * EASE(a);
    y = HIT - 3 - 440 * OUT(a);
    r = -10 + 36 * a;
    o = clamp(y / 100); // gone before it leaves the stage
  } else if (u >= 1) o *= clamp((u - 1) / 0.5); // back under the stack, fading in for its next turn
  return { x, y, r, o };
}
/** How far the stack has moved up: one per card sent (n so far, the latest at `last`), springing in as each one leaves. */
export function sentShift(T: number, last: number, n: number) {
  'worklet';
  return n ? n - 1 + SPRING(seg(T, last + 0.3, last + 0.6)) : 0;
}
/** Card i's level on a stack of `count` going round: the top (the next to go) is min(count, 5) - 1, under 0 is hidden. */
export const stackLevel = (i: number, shift: number, count: number) => {
  'worklet';
  return Math.min(count, 5) - 1 - wrap(i - shift, count);
};

// ---------- looking: the day's clips pass by on a belt, the face follows each one ----------

const LV = 88 / 1.2; // the belt's speed
const LY = 262;
/** Where the face looks: 1 = the card 35 units right of centre, -1 = 35 left. Follows a card, then flicks to the next. */
function gaze(t: number, S: number) {
  'worklet';
  const tau = wrap(t, S / LV);
  if (tau < 0.96) return (35.2 - LV * tau) / 35.2;
  const next = Math.min(1.25, (35.2 + S - LV * tau) / 35.2); // a far one: look toward where it comes in
  return lerp(-1, next, EASE(seg(tau, 0.96, 1.2)));
}
/** The face per variation: 0 follows each card, 1 hops as it flicks to the next, 2 leans in close. */
const LOOK = [{ cy: 104, d: 60, tilt: 5, hop: 0, pull: 1 }, { cy: 104, d: 60, tilt: 5, hop: 16, pull: 1 }, { cy: 124, d: 72, tilt: 9, hop: 0, pull: 1.6 }];
/** n cards share the 440-unit belt (88 apart when there are five), so the loop is 6 s whatever n is. */
function lookingPose(t0: number, n: number, v: number): Pose {
  'worklet';
  const t = wrap(t0, 6);
  const S = 440 / n;
  const g = gaze(t, S);
  const V = LOOK[v];
  const a = (V.tilt * g * Math.PI) / 180;
  const c = Math.cos(a);
  const s = Math.sin(a);
  const cx = 160 + 9 * g;
  const cy = V.cy - V.hop * bump(wrap(t, S / LV), 0.96, Math.min(1.2, S / LV));
  const d = V.d;
  const x1 = cx - 0.65 * d * c;
  const y1 = cy - 0.65 * d * s;
  const x2 = cx + 0.61 * d * c + 0.05 * d * s;
  const y2 = cy + 0.61 * d * s - 0.05 * d * c;
  const b = Math.max(blinkAt(t, 1.5), blinkAt(t, 4.1));
  return { dot: D(x1, y1, d, { r: V.tilt * g, sy: 1 - 0.88 * b, sx: 1 + 0.12 * b }), wink: Wk(x2, y2, d / 100, { r: V.tilt * g }) };
}
function looking(t: number, n: number): Pose {
  'worklet';
  const c = variant(t, LOOK.length);
  const P = lookingPose(t, n, c.v);
  return c.p < 1 ? blend(lookingPose(t, n, c.was), P, c.p) : P;
}
export function lookCard(i: number, t0: number, n: number) {
  'worklet';
  const t = wrap(t0, 6);
  const S = 440 / n;
  const gx = 160 + 35.2 * gaze(t, S);
  const x = wrap(195.2 + (i - 2) * S - LV * t + 60, 440) - 60; // a ring of 440 that wraps out of sight
  const f0 = clamp(1 - Math.abs(x - gx) / 46);
  const f = f0 * f0 * (3 - 2 * f0);
  const c = variant(t0, LOOK.length); // leaning in, the card in front comes up closer
  const pull = lerp(LOOK[c.was].pull, LOOK[c.v].pull, c.p);
  return { x, y: LY - 12 * pull * f, s: 1 + 0.05 * pull * f, o: (0.42 + 0.58 * f) * clamp(x / 50) * clamp((320 - x) / 50) };
}

// ---------- listening: headphones on, nodding to the beat, a level meter each side ----------

export const BX = [-92, -106, -120, 92, 106, 120];
const BT = [1, 0.8, 0.62, 1, 0.8, 0.62];
const BD = [0, 0.07, 0.14, 0.03, 0.1, 0.17];
const BF = [1.25, 1.75, 0.75, 1.5, 1, 2];
const beatEnv = (t: number) => {
  'worklet';
  return Math.exp(-wrap(t, 0.5) / 0.26);
};
const nodOf = (t: number) => {
  'worklet';
  const b = wrap(t, 0.5) / 0.5;
  return b < 0.14 ? EASE(b / 0.14) : 1 - INOUT(seg(b, 0.14, 0.92));
};
/** 0 nods on the beat, 1 sways side to side at half time, 2 bounces on every beat. */
function listeningPose(t: number, v: number): Pose {
  'worklet';
  const d = 96;
  let x = 160;
  let y = 200;
  let sy = 1;
  let r = 0;
  if (v === 1) {
    const w = Math.sin(Math.PI * t);
    x = 160 + 12 * w;
    r = 10 * w;
    sy = 1 - 0.04 * nodOf(t);
    y = 200 + 4 * nodOf(t);
  } else if (v === 2) {
    const b = wrap(t, 0.5) / 0.5;
    sy = 1 - 0.12 * Math.exp(-Math.min(b, 1 - b) / 0.06) + 0.05 * Math.sin(Math.PI * b);
    y = 200 - 18 * Math.sin(Math.PI * b) + (d * (1 - sy)) / 2;
  } else {
    const n = nodOf(t);
    sy = 1 - 0.05 * n;
    y = 200 + 7 * n;
  }
  return { dot: D(x, y, d, { sy, sx: vol(sy), r }), wink: ring(x, y + (d * (1 - sy)) / 2, ringU(d, 5), r) };
}
function listening(t: number): Pose {
  'worklet';
  const c = variant(t, 3);
  const P = listeningPose(t, c.v);
  return c.p < 1 ? blend(listeningPose(t, c.was), P, c.p) : P;
}
function barOf(k: number, t: number, v: number) {
  'worklet';
  if (v === 1) return BT[k] * (0.3 + 0.6 * (0.5 + 0.5 * Math.sin(Math.PI * t - (k % 3) * 0.9 + (k < 3 ? 0 : Math.PI)))); // a slow wave out from the dot
  if (v === 2) return BT[k] * (0.25 + 0.75 * beatEnv(t - 0.4 * BD[k])); // all of them on the beat
  return BT[k] * (0.28 + 0.72 * beatEnv(t - BD[k]) * (0.6 + 0.4 * Math.sin(2 * Math.PI * BF[k] * t + k)));
}
/** Bar k's level: the inner bars reach higher. Each variation has its own; they cross over as the dot hops. */
export function barLevel(k: number, t: number) {
  'worklet';
  const c = variant(t, 3);
  const b = barOf(k, t, c.v);
  return c.p < 1 ? lerp(barOf(k, t, c.was), b, c.p) : b;
}

// ---------- writing: the dot is the pen ----------

export const PX = 16; // the paper's left edge
export const PY = 92; // and top
const PEN = 11;
type Key = { t: number; x: number; y: number; h: number; wr: boolean };
/** The pen's path and when each word, the crossing-out and each full stop happen. Built once the words are measured. */
export type Writing = { K: Key[]; words: number[]; stops: number[]; strikeAt: number; slide: [number, number]; loop: number; key: number };
/** Each line's baseline, its words' [left, right] and its full stop's centre, in stage units. */
export type WritingLine = { base: number; words: [number, number][]; stop: number };

/** The pen's keys: write each word, cross out the word before `strike` (line, word) and write it, hop onto each full stop, then the page scrolls. */
export function buildWriting(pos: WritingLine[], strike: [number, number]): Writing {
  const K: Key[] = [];
  const words: number[] = [];
  const stops: number[] = [];
  const key = (t: number, x: number, y: number, h = 0, wr = false) => K.push({ t, x, y, h, wr });
  const hold = (t: number) => {
    const k = K[K.length - 1];
    key(t, k.x, k.y);
  };
  const start = (l: number) => pos[l].words[0][0] - 2;
  const yAt = (l: number) => pos[l].base - PEN / 2;
  let t = 0.15;
  let strikeAt = 0;
  key(0, start(0), yAt(0));
  pos.forEach((L, l) => {
    L.words.forEach((w, j) => {
      if (l === strike[0] && j === strike[1]) { // strike out the word before, then write this one
        const b = L.words[j - 1];
        hold(t);
        key(t + 0.1, b[0] - 1, L.base - 6, 7);
        strikeAt = t + 0.12;
        hold(strikeAt);
        key(strikeAt + 0.22, b[1] + 1, L.base - 6);
        t += 0.46;
      }
      hold(t);
      words.push(t);
      key(t + 0.14, w[1] + 3, yAt(l), 1, true);
      t += 0.16;
    });
    hold(t + 0.04);
    key(t + 0.28, L.stop, yAt(l), 14); // hop onto the full stop
    stops.push(t + 0.28);
    t += 0.28;
    if (l < pos.length - 1) {
      hold(t + 0.12);
      key(t + 0.38, start(l + 1), yAt(l + 1), 16);
      t += 0.38;
    }
  });
  const slide: [number, number] = [t + 1.05, t + 1.55];
  hold(slide[0]);
  key(slide[1], start(0), yAt(0), 24);
  return { K, words, stops, strikeAt, slide, loop: slide[1] + 0.05, key: stops[stops.length - 1] + 0.5 };
}
/** Where the pen starts, before the words are measured: the first word of the first line. */
const PEN_START = { x: PX + 6 - 2, y: PY + 19 + 17 - PEN / 2 };

function penAt(t: number, wr: Writing) {
  'worklet';
  const K = wr.K;
  let i = 0;
  while (i < K.length - 2 && K[i + 1].t <= t) i++;
  const a = K[i];
  const b = K[i + 1];
  const p = seg(t, a.t, b.t);
  const e = b.wr ? INOUT(p) : EASE(p);
  const x = lerp(a.x, b.x, e);
  let y = lerp(a.y, b.y, e) - b.h * Math.sin(Math.PI * p) + (b.wr ? 1.6 * Math.sin(p * Math.PI * 4) : 0);
  let sy = 1;
  for (let k = 0; k < wr.stops.length; k++) {
    const s0 = wr.stops[k];
    if (t >= s0 && t < s0 + 0.3) {
      sy = lerp(0.55, 1, SPRING(seg(t, s0, s0 + 0.3)));
      y += (PEN * (1 - sy)) / 2;
    }
  }
  return { x, y, sy };
}
/** The scripts take turns, a page each: which is being written at t (round and round them all) and how far into it. */
export function pageAt(t: number, list: Writing[]) {
  'worklet';
  let total = 0;
  for (let i = 0; i < list.length; i++) total += list[i].loop;
  let u = wrap(t, total);
  let i = 0;
  while (i < list.length - 1 && u >= list[i].loop) u -= list[i++].loop;
  return { i, t: u };
}
function writingPose(t: number, wr: Writing[] | null): Pose {
  'worklet';
  const at = wr ? pageAt(t, wr) : null;
  const p = wr && at ? penAt(at.t, wr[at.i]) : { ...PEN_START, sy: 1 };
  return { dot: D(p.x, p.y, PEN, { sy: p.sy, sx: vol(p.sy) }), wink: Wk(266, 62, 0.42, { r: clamp((p.x - 280) * 0.07, -15, 0) }) };
}

// ---------- recording: the wink cradles the dot like a mic, which swells with each syllable ----------

const SYL = [[0.1, 0.9], [0.3, 0.6], [0.48, 1], [0.74, 0.5], [0.92, 0.8], [1.5, 0.7], [1.68, 1], [1.92, 0.55], [2.12, 0.85], [2.34, 0.6], [2.95, 1], [3.14, 0.7], [3.4, 0.9], [3.58, 0.5]];
/** How loud the voice is at t, 0 to 1; `fall` is how fast each syllable dies away. A 4 s phrase, round and round. */
export function voice(t: number, fall: number) {
  'worklet';
  let m = 0;
  for (let i = 0; i < SYL.length; i++) {
    const dt = wrap(t - SYL[i][0], 4);
    m = Math.max(m, SYL[i][1] * (dt < 0.05 ? dt / 0.05 : Math.exp(-(dt - 0.05) / fall)));
  }
  return m;
}
/** 0 still at the mic, 1 sways with it, 2 belts it out (bigger, rising on the loud parts). */
function recAt(t: number, v: number) {
  'worklet';
  const w = Math.sin(Math.PI * t);
  if (v === 1) return { x: 160 + 14 * w, y: 150, swell: 0.12, r: 180 + 8 * w };
  if (v === 2) return { x: 160, y: 150 - 8 * voice(t, 0.3), swell: 0.2, r: 180 };
  return { x: 160, y: 150, swell: 0.12, r: 180 };
}
/** Where the dot sings from, for the rings of sound too. */
export function recCentre(t: number) {
  'worklet';
  const c = variant(t, 3);
  const a = recAt(t, c.was);
  const b = recAt(t, c.v);
  return { x: lerp(a.x, b.x, c.p), y: lerp(a.y, b.y, c.p) };
}
function recordingPose(t: number, v: number): Pose {
  'worklet';
  const R = recAt(t, v);
  return { dot: D(R.x, R.y, 84 * (1 + R.swell * voice(t, 0.1))), wink: ring(R.x, R.y, ringU(84, 4), R.r) };
}
function recording(t: number): Pose {
  'worklet';
  const c = variant(t, 3);
  const P = recordingPose(t, c.v);
  return c.p < 1 ? blend(recordingPose(t, c.was), P, c.p) : P;
}

// ---------- cutting: a strip of the day's clips, the dot drops on each and the trimmed end falls away ----------

export const TRIM = [20, 15, 24, 14, 19];
export const CW = 58;
const CG = 2;
const CUT_TOP = 139;
const CS = (i: number) => {
  'worklet';
  return 0.25 + i * 0.95; // when cut i starts
};
/** The strip of m pieces, centred: 10 from the stage's edge when there are five. */
const cutX0 = (m: number) => {
  'worklet';
  return 10 + (5 - m) * 30;
};
const cutEnd = (m: number) => {
  'worklet';
  return CS(m - 1) + 1.1;
};
const cutLoop = (m: number) => {
  'worklet';
  return Math.max(cutEnd(m) + 0.85, 2.6);
};
function cutX(i: number, m: number) {
  'worklet';
  let trimmed = 0;
  for (let j = 0; j < i; j++) trimmed += TRIM[j];
  return cutX0(m) + i * (CW + CG) - trimmed + CW - TRIM[i];
}
export function headX(t: number, m: number) {
  'worklet';
  const end = cutEnd(m);
  if (t >= end) return lerp(cutX(m - 1, m), cutX0(m), INOUT(seg(t, end + 0.05, end + 0.75)));
  let x = cutX0(m);
  for (let i = 0; i < m && t >= CS(i); i++) x = lerp(i ? cutX(i - 1, m) : cutX0(m), cutX(i, m), EASE(seg(t, CS(i), CS(i) + 0.3)));
  return x;
}
/** 0 cuts and comes back up; 1 bounces higher off each cut and the wink cheers. */
function cuttingPose(t0: number, m: number, v: number): Pose {
  'worklet';
  const t = wrap(t0, cutLoop(m));
  const x = headX(t, m);
  const i = Math.floor((t - 0.25) / 0.95);
  const u = t - CS(i);
  let y = CUT_TOP;
  let sy = 1;
  if (i >= 0 && i < m && t < cutEnd(m)) {
    if (u >= 0.3 && u < 0.42) { // drops onto the clip
      y = lerp(CUT_TOP, 224, IN(seg(u, 0.3, 0.42)));
      sy = 1.15;
    } else if (u >= 0.42 && u < 0.5) { // and cuts it
      y = 224;
      sy = lerp(1, 0.5, EASE(seg(u, 0.42, 0.46)));
    } else if (u >= 0.5 && u < 0.72) {
      const a = seg(u, 0.5, 0.72);
      y = lerp(224, CUT_TOP, EASE(a)) - (v ? 34 * Math.sin(Math.PI * a) : 0);
      sy = lerp(0.5, 1, SPRING(a));
    }
  }
  const cheer = v && i >= 0 && i < m ? 14 * bump(u, 0.42, 0.95) : 0;
  return { dot: D(x, y, 22, { sy, sx: vol(sy) }), wink: Wk(268, 70 - cheer / 3, 0.42, { r: clamp((x - 268) * 0.07, -14, 0) - cheer }) };
}
function cutting(t: number, m: number): Pose {
  'worklet';
  const c = variant(t, 2);
  const P = cuttingPose(t, m, c.v);
  return c.p < 1 ? blend(cuttingPose(t, m, c.was), P, c.p) : P;
}
/** The cut strip moves off to the left and a fresh one slides in from the right, both fading, so neither crosses the edge. */
export function cutStrip(t0: number, m: number) {
  'worklet';
  const loop = cutLoop(m);
  const end = cutEnd(m);
  const t = wrap(t0, loop);
  if (t >= loop - 0.5) {
    const a = EASE(seg(t, loop - 0.5, loop));
    return { t, fresh: true, off: 20 * (1 - a), o: a };
  }
  if (t >= end) {
    const a = seg(t, end, end + 0.3);
    return { t, fresh: false, off: -40 * IN(a), o: 1 - a };
  }
  return { t, fresh: false, off: 0, o: 1 };
}
/** Piece i: where its kept part sits (the rest slide up and click in as each trim falls) and how its trim falls. */
export function cutPiece(i: number, t: number, fresh: boolean, m: number) {
  'worklet';
  let shift = 0;
  if (!fresh) for (let j = 0; j < i; j++) shift += TRIM[j] * SPRING(seg(t, CS(j) + 0.55, CS(j) + 0.85));
  const left = cutX0(m) + i * (CW + CG) - shift;
  const fa = fresh ? 0 : seg(t, CS(i) + 0.42, CS(i) + 0.9);
  return { left, fx: left + CW - TRIM[i] + 4 * fa, fy: 90 * IN(fa), fr: 16 * fa, fo: 1 - fa };
}

// ---------- almost, ready, failed ----------

/** 0: the wink circles the dot; 1: the other way round, the dot hopping as it goes. */
function almostPose(t0: number, v: number): Pose {
  'worklet';
  const t = wrap(t0, 2.8);
  const th = (v ? -360 : 360) * (Math.floor(t / 1.4) + INOUT(wrap(t, 1.4) / 1.4));
  const y = 190 - (v ? 14 * Math.abs(Math.sin((Math.PI * t) / 0.7)) : 0);
  return { dot: D(160, y, 80 * (1 + 0.03 * Math.sin((2 * Math.PI * t) / 1.4))), wink: ring(160, y, ringU(80, 8), th) };
}
function almost(t: number): Pose {
  'worklet';
  const c = variant(t, 2);
  const P = almostPose(t, c.v);
  return c.p < 1 ? blend(almostPose(t, c.was), P, c.p) : P;
}
/** The play button's dot once the reel is ready, in stage units: the making screen puts a button over it. */
export const READY_DOT = { x: 160 - 0.65 * 128, y: 186, d: 128 } as const;
function readyPose(t0: number): Pose {
  'worklet';
  const t = wrap(t0, 4);
  const L = logo(160, 186, 128);
  L.dot.play = 1;
  L.dot.d = 128 * (1 + 0.03 * Math.sin(Math.PI * t)); // breathing, asking to be pressed
  L.wink.open = EASE(seg(t, 0.55, 0.65)) * (1 - EASE(seg(t, 0.78, 0.9)));
  return L;
}
/** Still: the dot sat low and a little squashed, the wink gone flat and drooping beside it. */
function failedPose(t: number): Pose {
  'worklet';
  const L = logo(160, 252, 96);
  const sy = 0.9 + 0.02 * Math.sin((2 * Math.PI * t) / 3.2); // a slow sigh
  L.dot = { ...L.dot, sy, sx: vol(sy), y: L.dot.y + (96 * (1 - sy)) / 2 };
  L.wink = { ...L.wink, y: L.wink.y + 10, r: 8, flat: 1 };
  return L;
}

// ---------- every scene ----------

/** What a pose needs beyond its scene's own clock: the stage clock, the last send and the idle it left, the measured script, how many clips. */
export type Ctx = { T: number; last: number; idle: number; wr: Writing[] | null; clips: number };

export function poseOf(act: Act, t: number, x: Ctx): Pose {
  'worklet';
  switch (act) {
    case 'handoff': return handoffPose(t);
    case 'sending': return sendingPose(x.T, x.last, x.idle);
    case 'listening': return listening(t);
    case 'looking': return looking(t, x.clips);
    case 'writing': return writingPose(t, x.wr);
    case 'recording': return recording(t);
    case 'cutting': return cutting(t, x.clips);
    case 'almost': return almost(t);
    case 'ready': return readyPose(t);
    default: return failedPose(t);
  }
}

/** Reduce Motion: the moment each scene holds still at. */
export function keyOf(act: Act, x: Ctx) {
  'worklet';
  switch (act) {
    case 'handoff': return 2.6;
    case 'listening': return 0.06;
    case 'looking': return 0.5;
    case 'writing': return x.wr ? x.wr[0].key : 0;
    case 'recording': return 0.55;
    case 'cutting': return CS(Math.min(1, x.clips - 1)) + 0.4;
    case 'almost': return 0.5;
    case 'ready': return 2;
    default: return 0;
  }
}
