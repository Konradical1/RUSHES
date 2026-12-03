// The style wheel's dot, stepped a frame at a time (no React, so `node --test` can run it). It is two springs: one
// carries it to the centred line, one is its hop over that line. Nothing is ever restarted, so however fast the centred
// line changes, the dot's place and speed carry on from where they were: a quick swipe is one smooth chase, not a
// stutter of hops cut short.

/** The wheel's measures, in pt: the centre's height, a line, how far lines make room, the dot's nudge and its hop. */
export type Geo = { C: number; P: number; push: number; up: number; nudge: number; lift: number };

/** How far a line `d` lines off the centre is moved off its place: the ones under it make room for the style's line. */
export function shift(d: number, g: Geo) {
  'worklet';
  return d > 0 ? g.push * Math.min(d, 1) : -g.up * Math.min(-d, 1);
}

export type Dot = {
  y: number; sx: number; sy: number; // as drawn: its centre's height in the wheel, and its squash
  p: number; i: number; vel: number; // the wheel a frame ago: its scroll, its centred line, its speed in lines a second
  f: number; v: number; // the follower: the height it has reached on its way to the line, and its speed
  h: number; hv: number; // the hop: height over the follower and speed, up positive. Under 0 it is squashed into the line
  st: number; // how stretched it is by its own speed, 0 to 1
};

// Tuned against the mock's hop: 200 ms in the air, 0.52 em high, a landing squashed by a third that is round again
// well inside half a second.
const FOLLOW = { k: 700, d: 44 }; // to the line in about 200 ms, no overshoot
const AIR = { k: 256, d: 6.4 }; // the hop while it is up: a loose spring, so it comes back down in 200 ms
const GROUND = { k: 1600, d: 56 }; // and once it is down: stiff and damped, one squash and no second bounce
const KICK = 25; // a hop's take-off speed, in hop heights a second
const SQUASH = 0.32; // hop heights into the line for a full (0.4) squash
const STRETCH_AT = 20; // hop heights a second at which it is fully stretched
const FAST = 12; // lines a second at which a hop is half its height: past this it stops hopping and chases
const LEAN = 0.4; // lines it is swept along by a fling, at most
const STEP = 0.008; // the springs are stepped this finely, so 60 and 120 Hz phones move alike and a hitch cannot blow up

/** The dot at rest on the centred line with the wheel at `p`. */
export function rest(p: number, g: Geo, count: number): Dot {
  'worklet';
  const i = Math.min(count - 1, Math.max(0, Math.round(p)));
  const f = g.C + (i - p) * g.P + shift(i - p, g) + g.nudge;
  return { y: f, sx: 1, sy: 1, p, i, vel: 0, f, v: 0, h: 0, hv: 0, st: 0 };
}

/**
 * The dot `dt` seconds on, with the wheel now at `p`. Returns `s` itself while nothing moves, so a still wheel costs
 * no redraw. A new centred line kicks a hop: full height at a walk, less the faster the wheel turns, until in a fling
 * the dot only chases, stretched and swept a little the way the names are going, and hops again as the wheel slows.
 */
export function step(s: Dot, p: number, dt: number, g: Geo, count: number, reduced: boolean): Dot {
  'worklet';
  if (reduced) return p === s.p ? s : rest(p, g, count); // on its line, no hop
  if (dt <= 0) return s;
  const i = Math.min(count - 1, Math.max(0, Math.round(p)));
  const d = i - p;
  const line = g.C + d * g.P + shift(d, g) + g.nudge;
  if (
    p === s.p && i === s.i && Math.abs(s.vel) < 0.01 && Math.abs(line - s.f) < 0.05 && Math.abs(s.v) < 1 &&
    Math.abs(s.h) < 0.05 && Math.abs(s.hv) < 1 && s.st < 0.005
  ) return s;

  const vel = s.vel + ((p - s.p) / dt - s.vel) * Math.min(1, dt * 30);
  const slow = 1 / (1 + (vel / FAST) ** 4); // 1 at a walk, towards 0 in a fling
  // At a walk it is after the centred line itself. In a fling the lines go by faster than frames can show them, so
  // it lets go of them and holds the centre, swept a little the way they are going, until the wheel slows.
  const target = g.C + g.nudge + slow * (line - g.C - g.nudge) - (1 - slow) * Math.max(-LEAN, Math.min(LEAN, vel * 0.02)) * g.P;
  // Damped against the line's own speed at a walk, so it stays on a line being dragged, and against standing still in a fling.
  const drift = -slow * vel * g.P;

  let { f, v, h, hv } = s;
  if (i !== s.i) hv = Math.max(hv, KICK * g.lift * slow * Math.max(0, 1 - h / g.lift)); // less from higher up: no stacking
  const n = Math.ceil(dt / STEP);
  const t = dt / n;
  for (let j = 0; j < n; j++) {
    v += (FOLLOW.k * (target - f) - FOLLOW.d * (v - drift)) * t;
    f += v * t;
    const spring = h < 0 ? GROUND : AIR;
    hv += (-spring.k * h - spring.d * hv) * t;
    h += hv * t;
  }
  const want = Math.min(1, Math.max(Math.abs(v - hv) / (STRETCH_AT * g.lift), 1 - slow));
  const st = s.st + (want - s.st) * Math.min(1, dt * 25);
  const k = Math.min(0.4, Math.max(0, -h) / (SQUASH * g.lift));
  return { y: f - Math.max(0, h), sx: (1 - 0.1 * st) * (1 + 0.8 * k), sy: (1 + 0.16 * st) * (1 - k), p, i, vel, f, v, h, hv, st };
}
