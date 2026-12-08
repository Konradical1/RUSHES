// Keep rolling, the rules. The dot rolls along a strip of today's clips and hops the cuts between them; miss one and
// it drops through, the wink pops up where it fell, and the dot is back within a second. Pure, so `node --test
// src/components/game/` can play it, and every function is a worklet: the game steps in a frame callback and a tap
// lands on the UI thread.

/** Lengths in pt on the mockup's 360 pt wide phone, speeds in pt a second, accelerations in pt a second squared. */
const MOCK = {
  x: 100, // the dot's middle, from the left edge
  rad: 17,
  hop: 560, // take-off speed
  grav: 2600,
  gravHeld: 1500, // while the finger stays down on the way up: a higher hop
  slow: 150,
  fast: 290,
  speedup: 4.5, // per clip cleared
  drop: 190, // the dot comes back from this high
  ahead: 560, // clips are laid this far ahead
  behind: 40, // and let go this far behind
  winkX: 43, // the wink's middle, right of the dot's middle
  pin: 44, // after a fall the wink rides the gap left, but stops this far in from the edge
  idleHop: 300,
  squash: 1900, // landing speed for a full squash
  stretch: 3800,
};
/** Clips and the cuts between them, in mockup pt: widths and gaps of each a base and a random extra. */
const CLIP = { w: 150, wMore: 170, gap: 40, gapMore: 24, gapLater: 30 };
/** The long first clip to start on, its place and width. */
const FIRST = { x: -160, w: 460 };
/** A clip is drawn as a filmstrip of 9:16 frames of its picture, this wide in mockup pt, as many as the widest needs. */
export const FRAME = 54;
export const FRAMES = Math.ceil(Math.max(FIRST.w, CLIP.w + CLIP.wMore) / FRAME);
/**
 * Views enough for every clip on the strip at once. A clip is laid when the last one ends under `ahead` and let go
 * when it ends `behind` the left edge, so at most (ahead + behind) / (narrowest clip and gap) + 1 = 4 are in use as
 * one is laid; 6 leaves room.
 */
const MAX_LIVE = 6;

export const IDLE = 0; // waiting for the first tap, with a small hop now and then
export const RUN = 1;
export const FALL = 2; // through a cut
export const WAIT = 3; // gone, until there is ground to land on
export const DROP = 4; // coming back down from above

export type RollGeo = {
  k: number;
  x: number; rad: number; hop: number; grav: number; gravHeld: number; slow: number; fast: number; speedup: number;
  drop: number; ahead: number; behind: number; winkX: number; pin: number; idleHop: number; squash: number; stretch: number;
  pool: number; // views for clips, a whole number of rounds of the day's pictures (see rollGeo)
};

/**
 * Clips are laid in turn into `pool` views. A whole number of rounds of the day's `clips` pictures, so view j always
 * shows picture j: a clip's place and width change, its picture never does, and nothing is redrawn while it runs.
 */
export function rollGeo(width: number, clips: number): RollGeo {
  const k = width / 360;
  const scaled = Object.fromEntries(Object.entries(MOCK).map(([key, v]) => [key, v * k])) as Record<keyof typeof MOCK, number>;
  return { ...scaled, k, pool: clips ? clips * Math.ceil(MAX_LIVE / clips) : MAX_LIVE };
}

export type Roll = {
  pos: number; // how far the strip has run
  v: number;
  state: number; // IDLE, RUN, FALL, WAIT, DROP
  y: number; // the dot's height above the strip, and its speed up
  vy: number;
  ground: boolean;
  held: boolean;
  buffer: number; // s left on a tap that came just before landing: it hops on landing
  edge: number; // s rolled past a clip's end (a moment's grace before it falls)
  angle: number; // the roll, radians
  sqA: number; // the last squash: how hard, and s since
  sqT: number;
  count: number; // clips cleared since the last fall
  hops: number; // every hop counts one, so the screen can give each its haptic
  idleT: number;
  blinkT: number; // s to the next time the wink opens
  blink: number; // s since it last opened (it takes 0.62 s)
  seed: number;
  fall: boolean;
  fFrom: number; // where on the strip it fell, the middle of that cut, and s since
  fMid: number;
  fT: number;
  fWinked: boolean;
  wx: number; // the wink, on a spring: where and how fast, from its place above the dot
  wy: number;
  wvx: number;
  wvy: number;
  xs: number[]; // per view: the clip's place on the strip, its width, whether it is in use, whether it is counted
  ws: number[];
  alive: number[];
  counted: number[];
  next: number; // the view the next clip goes in
};

export function newRoll(geo: RollGeo, seed = 7): Roll {
  const each = (v: number) => Array.from({ length: geo.pool }, () => v);
  const s: Roll = {
    pos: 0, v: geo.slow, state: IDLE, y: 0, vy: 0, ground: true, held: false, buffer: 0, edge: 0, angle: 0, sqA: 0, sqT: 9,
    count: 0, hops: 0, idleT: 0, blinkT: 2.5, blink: 9, seed, fall: false, fFrom: 0, fMid: 0, fT: 0, fWinked: false,
    wx: 0, wy: 0, wvx: 0, wvy: 0, xs: each(0), ws: each(0), alive: each(0), counted: each(0), next: 0,
  };
  add(s, geo, FIRST.x * geo.k, FIRST.w * geo.k, true); // a long first clip to start on
  fill(s, geo);
  return s;
}

const clamp = (n: number, lo: number, hi: number) => {
  'worklet';
  return Math.min(hi, Math.max(lo, n));
};

/** mulberry32: the same strip every game. */
function rnd(s: Roll) {
  'worklet';
  s.seed = (s.seed + 0x6d2b79f5) | 0;
  let t = Math.imul(s.seed ^ (s.seed >>> 15), 1 | s.seed);
  t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
  return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
}

function add(s: Roll, geo: RollGeo, x: number, w: number, counted = false) {
  'worklet';
  const j = s.next;
  s.xs[j] = x;
  s.ws[j] = w;
  s.alive[j] = 1; // its last clip is long gone by now (MAX_LIVE)
  s.counted[j] = counted ? 1 : 0;
  s.next = (j + 1) % geo.pool;
}

function fill(s: Roll, geo: RollGeo) {
  'worklet';
  for (;;) {
    const last = (s.next + geo.pool - 1) % geo.pool;
    const end = s.xs[last] + s.ws[last];
    if (end - s.pos >= geo.ahead) break;
    const gap = (CLIP.gap + rnd(s) * (CLIP.gapMore + CLIP.gapLater * Math.min(1, s.count / 30))) * geo.k;
    add(s, geo, end + gap, (CLIP.w + rnd(s) * CLIP.wMore) * geo.k);
  }
  for (let j = 0; j < geo.pool; j++) if (s.alive[j] && s.xs[j] + s.ws[j] - s.pos < -geo.behind) s.alive[j] = 0;
}

/** Ground under all of [from, to] on the strip; `give` stretches a clip's near edge. */
export function solid(s: Roll, geo: RollGeo, from: number, to = from, give = 0) {
  'worklet';
  for (let j = 0; j < geo.pool; j++) if (s.alive[j] && s.xs[j] - give <= from && s.xs[j] + s.ws[j] >= to) return true;
  return false;
}

function hop(s: Roll, geo: RollGeo) {
  'worklet';
  s.ground = false;
  s.vy = geo.hop;
  s.buffer = 0;
  s.edge = 0;
  s.sqA = 0.28;
  s.sqT = 0;
  s.hops++;
}

function land(s: Roll, geo: RollGeo) {
  'worklet';
  s.sqA = clamp(-s.vy / geo.squash, 0.14, 0.42);
  s.sqT = 0;
  s.y = 0;
  s.vy = 0;
  s.ground = true;
  s.edge = 0;
  if (s.state === DROP) s.state = RUN;
  if (s.buffer > 0) hop(s, geo);
}

function startFall(s: Roll, geo: RollGeo) {
  'worklet';
  const wx = s.pos + geo.x;
  let before = -Infinity; // the end of the clip it fell off, and the start of the next
  let after = Infinity;
  for (let j = 0; j < geo.pool; j++) {
    if (!s.alive[j]) continue;
    const end = s.xs[j] + s.ws[j];
    if (end <= wx && end > before) before = end;
    if (s.xs[j] >= wx && s.xs[j] < after) after = s.xs[j];
  }
  s.fall = true;
  s.fFrom = wx;
  s.fMid = Number.isFinite(before) && Number.isFinite(after) ? (before + after) / 2 : wx;
  s.fT = 0;
  s.fWinked = false;
  s.state = FALL;
  s.ground = false;
  s.held = false;
  // The clips it passes while it is away are not cleared.
  for (let j = 0; j < geo.pool; j++) if (s.alive[j] && s.xs[j] - s.pos < geo.x + 120 * geo.k) s.counted[j] = 1;
  s.count = 0;
}

/** Will there be ground under the dot when a drop from `drop` lands, and a little after? */
function safe(s: Roll, geo: RollGeo) {
  'worklet';
  const wx = s.pos + geo.x + s.v * Math.sqrt((2 * geo.drop) / geo.grav);
  return solid(s, geo, wx - 10 * geo.k, wx + s.v * 0.3);
}

/** The wink opens. */
function blink(s: Roll) {
  'worklet';
  s.blink = 0;
}

function physics(s: Roll, geo: RollGeo, dt: number) {
  'worklet';
  s.sqT += dt;
  if (s.buffer > 0) s.buffer -= dt;
  if (s.state !== IDLE) s.angle += (s.v * dt) / geo.rad;
  if (s.state === FALL || s.state === WAIT) {
    s.fT += dt;
    if (s.state === FALL) {
      s.vy -= geo.grav * dt;
      s.y += s.vy * dt;
      if (s.y < -340 * geo.k) s.state = WAIT;
    }
    if (s.fT > 0.16 && !s.fWinked) {
      s.fWinked = true;
      blink(s);
    }
    if (s.fT > 0.4 && safe(s, geo)) {
      s.state = DROP;
      s.fall = false;
      s.y = geo.drop;
      s.vy = 0;
      s.ground = false;
    }
    return;
  }
  if (s.ground) {
    if (solid(s, geo, s.pos + geo.x)) s.edge = 0;
    else {
      s.edge += dt;
      if (s.edge > 0.07) {
        s.ground = false;
        s.vy = 0;
      }
    }
    return;
  }
  s.vy -= (s.held && s.vy > 0 ? geo.gravHeld : geo.grav) * dt;
  s.y += s.vy * dt;
  // 8 pt of give on a clip's near edge; past its far end the edge grace above rolls it off.
  if (s.y <= 0) {
    if (solid(s, geo, s.pos + geo.x, s.pos + geo.x, 8 * geo.k)) land(s, geo);
    else startFall(s, geo);
  }
}

/** Where the wink is headed, from its place above the dot: after a fall it hangs over the cut, then waits for the dot. */
export function winkGoal(s: Roll, geo: RollGeo) {
  'worklet';
  const gx = s.fall ? s.fMid - s.pos : 0;
  const pinned = s.fall && gx < geo.pin; // it rides left with the cut but never leaves the screen
  return {
    tx: s.fall ? Math.max(gx, geo.pin) - geo.x - geo.winkX : 0,
    ty: s.fall ? -38 * geo.k : s.state === DROP ? 0 : -s.y,
    drift: s.fall && !pinned ? -s.v : 0,
  };
}

/** One frame. `still` (Reduce Motion): no idle hops; the screen also draws no squash and no wink. */
export function stepRoll(s: Roll, geo: RollGeo, dt: number, still: boolean) {
  'worklet';
  s.blinkT -= dt;
  s.blink += dt;
  if (s.blinkT <= 0 && !s.fall) {
    blink(s);
    s.blinkT = 3.5 + Math.random() * 3;
  }
  if (s.state === IDLE) {
    s.idleT += dt;
    if (!still && s.ground && s.idleT > 2.2) {
      s.idleT = 0;
      s.ground = false;
      s.vy = geo.idleHop;
      s.sqA = 0.2;
      s.sqT = 0;
    }
  } else {
    s.v += (Math.min(geo.fast, geo.slow + s.count * geo.speedup) - s.v) * (1 - Math.exp(-dt * 1.2));
    s.pos += s.v * dt;
    fill(s, geo);
    for (let j = 0; j < geo.pool; j++) {
      if (!s.alive[j] || s.counted[j] || s.xs[j] - s.pos >= geo.x - geo.rad) continue;
      s.counted[j] = 1;
      if (s.state === RUN) s.count++;
    }
  }
  physics(s, geo, dt);
  // The wink follows on a spring.
  const goal = winkGoal(s, geo);
  s.wvx += (240 * (goal.tx - s.wx) + 22 * (goal.drift - s.wvx)) * dt;
  s.wvy += (240 * (goal.ty - s.wy) - 22 * s.wvy) * dt;
  s.wx += s.wvx * dt;
  s.wy += s.wvy * dt;
}

/** A finger down: the first one starts the game; then a hop, or one saved for the landing if it is in the air. */
export function pressRoll(s: Roll, geo: RollGeo) {
  'worklet';
  s.held = true;
  if (s.state === IDLE) s.state = RUN;
  if (s.state !== RUN && s.state !== DROP) return;
  if (s.ground) hop(s, geo);
  else s.buffer = 0.12;
}

/** The finger up: the hop stops climbing as high. */
export function releaseRoll(s: Roll) {
  'worklet';
  s.held = false;
}

/** The dot as drawn: how far it is off its place, its squash and stretch, and how much of it shows. */
export function dotPose(s: Roll, geo: RollGeo) {
  'worklet';
  const dx = s.fall ? s.fMid + (s.fFrom - s.fMid) * Math.exp(-s.fT * 12) - s.pos - geo.x : 0;
  const e = s.sqA * Math.exp(-s.sqT * 11) * Math.cos(s.sqT * 19);
  const stretch = s.ground || s.state === WAIT ? 1 : 1 + Math.min(0.15, Math.abs(s.vy) / geo.stretch);
  const sy = (1 - e) * stretch;
  // It fades out inside the cut (never falls across the score) and fades back in at the top of its drop.
  const opacity =
    s.state === WAIT ? 0 : s.state === FALL ? clamp((s.y + 90 * geo.k) / (70 * geo.k), 0, 1) : s.state === DROP ? clamp((geo.drop - s.y) / (40 * geo.k), 0, 1) : 1;
  return { dx, sx: 1 + (1 - sy) * 0.7, sy, opacity };
}
