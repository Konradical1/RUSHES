// Reads the logo artwork (assets/brand/wordmark.svg and logo.svg, both 100 units tall: cap height = dot diameter)
// and writes src/components/brand-data.ts: the letters, and the point lists the launch animation morphs between.
// Run it after the artwork changes: node scripts/brand.mjs
import { readFileSync, writeFileSync } from 'node:fs';

const file = (p) => new URL(p, import.meta.url);
const word = readFileSync(file('../assets/brand/wordmark.svg'), 'utf8');
const logo = readFileSync(file('../assets/brand/logo.svg'), 'utf8');
const r1 = (v) => Math.round(v * 10) / 10;
const nums = (s) => (s.match(/-?[\d.]+/g) ?? []).map(Number);
const flat = (pts) => pts.flatMap(([x, y]) => [r1(x), r1(y)]);

/** Each subpath of a path (absolute M, C, L, Z) as a dense closed polyline. */
function outlines(d) {
  return d.split(/(?=M)/).filter(Boolean).map((sub) => {
    const pts = [];
    let at = [0, 0];
    for (const [, cmd, args] of sub.matchAll(/([MCL])([^MCLZ]*)/g)) {
      const n = nums(args);
      if (cmd === 'C') {
        for (let i = 0; i < n.length; i += 6) {
          const [x1, y1, x2, y2, x3, y3] = n.slice(i, i + 6);
          for (let k = 1; k <= 24; k++) {
            const t = k / 24, u = 1 - t;
            pts.push([
              u * u * u * at[0] + 3 * u * u * t * x1 + 3 * u * t * t * x2 + t * t * t * x3,
              u * u * u * at[1] + 3 * u * u * t * y1 + 3 * u * t * t * y2 + t * t * t * y3,
            ]);
          }
          at = [x3, y3];
        }
      } else {
        for (let i = 0; i < n.length; i += 2) pts.push((at = [n[i], n[i + 1]]));
      }
    }
    return pts;
  });
}

/** n points evenly spaced along a closed polyline. */
function resample(pts, n) {
  const ring = [...pts, pts[0]];
  const lengths = ring.slice(1).map((p, i) => Math.hypot(p[0] - ring[i][0], p[1] - ring[i][1]));
  const total = lengths.reduce((a, b) => a + b, 0);
  const out = [];
  let seg = 0, before = 0;
  for (let i = 0; i < n; i++) {
    const want = (total * i) / n;
    while (before + lengths[seg] < want) before += lengths[seg++];
    const t = lengths[seg] ? (want - before) / lengths[seg] : 0;
    out.push([ring[seg][0] + (ring[seg + 1][0] - ring[seg][0]) * t, ring[seg][1] + (ring[seg + 1][1] - ring[seg][1]) * t]);
  }
  return out;
}

const area = (pts) => pts.reduce((a, p, i) => a + p[0] * pts[(i + 1) % pts.length][1] - pts[(i + 1) % pts.length][0] * p[1], 0) / 2;
const centre = (pts) => [pts.reduce((a, p) => a + p[0], 0) / pts.length, pts.reduce((a, p) => a + p[1], 0) / pts.length];

/** `from` wound the same way as `to` and started at the point that makes its points travel least (shapes compared about their centres). */
function align(from, to) {
  const a = Math.sign(area(from)) === Math.sign(area(to)) ? from : [...from].reverse();
  const [ax, ay] = centre(a), [bx, by] = centre(to), n = a.length;
  let best = 0, least = Infinity;
  for (let k = 0; k < n; k++) {
    let sum = 0;
    for (let i = 0; i < n; i++) sum += (a[(i + k) % n][0] - ax - to[i][0] + bx) ** 2 + (a[(i + k) % n][1] - ay - to[i][1] + by) ** 2;
    if (sum < least) [least, best] = [sum, k];
  }
  return to.map((_, i) => a[(i + best) % n]);
}

const box = (pts, pad = 0.5) => {
  const xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
  const x = Math.min(...xs) - pad, y = Math.min(...ys) - pad;
  return { x: r1(x), y: r1(y), w: r1(Math.max(...xs) + pad - x), h: r1(Math.max(...ys) + pad - y) };
};

// ---------- the letters ----------

const WORD = { w: nums(word.match(/viewBox="([^"]+)"/)[1])[2], h: 100 };
const letters = [...word.matchAll(/<path[^>]* d="([^"]+)"/g)].map(([, d]) => ({ d, rings: outlines(d) }));
if (letters.length !== 6) throw new Error(`expected the six letters of RUSHES, found ${letters.length} paths`);
const LETTERS = letters.map(({ d, rings }) => ({ d, ...box(rings.flat()) }));

// ---------- the logo, centred in the wordmark's box ----------

const LOGO_W = nums(logo.match(/viewBox="([^"]+)"/)[1])[2];
const ox = (WORD.w - LOGO_W) / 2;
const winkD = logo.match(/<path[^>]* d="([^"]+)"/)[1];
const winkWidth = Number(logo.match(/stroke-width="([\d.]+)"/)[1]);
const [x0, y0, R, , , , , x1, y1] = nums(winkD);
// The centre of the wink's arc: below the middle of its chord.
const chord = Math.hypot(x1 - x0, y1 - y0);
const down = Math.sqrt(R * R - (chord / 2) ** 2);
const wx = (x0 + x1) / 2 + (down * -(y1 - y0)) / chord, wy = (y0 + y1) / 2 + (down * (x1 - x0)) / chord;
const a0 = Math.atan2(y0 - wy, x0 - wx), a1 = Math.atan2(y1 - wy, x1 - wx);
const arc = (cx, cy, r, from, to, steps = 48) =>
  Array.from({ length: steps + 1 }, (_, i) => {
    const a = from + ((to - from) * i) / steps;
    return [ox + cx + r * Math.cos(a), cy + r * Math.sin(a)];
  });
// Its outline: over the top, round the right cap, back underneath, round the left cap.
const winkRing = [
  ...arc(wx, wy, R + winkWidth / 2, a0, a1),
  ...arc(x1, y1, winkWidth / 2, a1, a1 + Math.PI, 16),
  ...arc(wx, wy, R - winkWidth / 2, a1, a0),
  ...arc(x0, y0, winkWidth / 2, a0 + Math.PI, a0 + 2 * Math.PI, 16),
];
const dotRing = arc(50, 50, 50, 0, 2 * Math.PI, 240).slice(0, -1);

// ---------- the morph: dot to R (its counter opens from a point), wink to the first S ----------

const N = 132, HOLE = 36;
const r = resample(letters[0].rings[0], N);
const hole = resample(letters[0].rings[1], HOLE);
const s = resample(letters[2].rings[0], N);
const [rcx, rcy] = centre(r), [hcx, hcy] = centre(hole);
const seed = [ox + 50 + (hcx - rcx) * 0.4, 50 + (hcy - rcy) * 0.4];
const MORPH = {
  dot: flat(align(resample(dotRing, N), r)),
  r: flat(r),
  holeFrom: flat(hole.map(() => seed)),
  hole: flat(hole),
  wink: flat(align(resample(winkRing, N), s)),
  s: flat(s),
};

// ---------- the E's arms: the rows where its ink reaches far right ----------

const e = letters[4].rings[0];
const rows = [];
for (let y = 1; y < 100; y += 0.5) {
  const xs = e.flatMap((p, i) => {
    const q = e[(i + 1) % e.length];
    return p[1] <= y !== q[1] <= y ? [p[0] + ((y - p[1]) / (q[1] - p[1])) * (q[0] - p[0])] : [];
  });
  if (xs.length) rows.push({ y, left: Math.min(...xs), right: Math.max(...xs) });
}
const far = (Math.min(...rows.map((row) => row.right)) + Math.max(...rows.map((row) => row.right))) / 2;
const ARMS = [];
for (const row of rows) {
  const last = ARMS.at(-1);
  if (row.right < far) continue;
  if (last && row.y - last.end <= 0.5) Object.assign(last, { end: row.y, rows: [...last.rows, row] });
  else ARMS.push({ start: row.y, end: row.y, rows: [row] });
}
if (ARMS.length !== 3) throw new Error(`expected the E to have three arms, found ${ARMS.length}`);
const arms = ARMS.map(({ start, end, rows: inArm }) => {
  const mid = inArm[Math.floor(inArm.length / 2)];
  return { y: r1(start), h: r1(end - start), left: r1(mid.left), right: r1(mid.right) };
});

const lines = (list) => `[\n${list.map((item) => `  ${JSON.stringify(item)},`).join('\n')}\n]`;
writeFileSync(
  file('../src/components/brand-data.ts'),
  `// Generated by scripts/brand.mjs from assets/brand/wordmark.svg and logo.svg. Do not edit: change the artwork and run it again.
// Units: the letters are 100 tall, and so is the logo's dot.

export const WORD = ${JSON.stringify(WORD)};

/** R, U, S, H, E, S: each outline and its box. */
export const LETTERS = ${lines(LETTERS)};

/** The logo: a dot of radius 50 at (50, 50), and the wink, a stroke with round caps. */
export const LOGO = ${JSON.stringify({ w: LOGO_W, h: 100, wink: winkD, winkWidth })};

/**
 * The launch morph, in the wordmark's box with the logo centred in it. Flat x, y lists; each pair (dot and r,
 * holeFrom and hole, wink and s) has the same number of points, in step.
 */
export const MORPH: Record<'dot' | 'r' | 'holeFrom' | 'hole' | 'wink' | 's', number[]> = {
${Object.entries(MORPH).map(([k, v]) => `  ${k}: ${JSON.stringify(v)},`).join('\n')}
};

/** The E's three arms: the speed lines it is drawn from. */
export const ARMS = ${lines(arms)};
`,
);
console.log(`brand-data.ts: word ${WORD.w} x 100, logo ${LOGO_W} x 100, ${N} morph points, arms`, arms);
