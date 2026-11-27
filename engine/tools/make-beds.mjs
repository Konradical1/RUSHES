#!/usr/bin/env node
// MUSIC BEDS, MADE FROM MATHS.
//   node tools/make-beds.mjs     -> assets/music/<key>.wav (48 kHz, 16-bit, stereo) + beds.json, then a self-check table
//
// Nothing here is sampled, downloaded or borrowed: every sound is sine waves and noise worked out below.
// The harmony is plain chord tones and the one tune is a seeded random walk, so there is no licence to worry about.
// Each bed is a bar-aligned loop. Every note is written modulo the loop length and the reverb is run twice
// round it, so release and reverb tails wrap into the head and the file repeats without a seam.
// To change the music, edit nature() or funny(). Loudness and peaks are fixed up automatically at the end,
// and the run fails if a bed is not bar-aligned, is off -16 LUFS, peaks over -1 dBFS or jumps at the loop point.
// After a change, re-check the engine's mix by ear: styles.mjs look.bedVol / look.voVol set music against narrator.
import assert from 'node:assert/strict';
import { mkdirSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 48000, TAU = 2 * Math.PI;
const LUFS = -16;     // integrated loudness every bed is brought to
const CEIL_DB = -1.5; // sample-peak ceiling: half a dB under the -1 dBFS limit, room for peaks between samples
const hz = midi => 440 * 2 ** ((midi - 69) / 12);
const db = x => 20 * Math.log10(x);

// mulberry32: the same "random" numbers on every run, so the beds never change by accident.
function rng(seed) {
  return () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

// ---------- the loop ----------

const song = seconds => {
  const n = Math.round(seconds * SR);
  return { n, L: new Float64Array(n), R: new Float64Array(n), send: new Float64Array(n), voices: {} };
};

// Put one note into the loop at `t` seconds, wrapping past the end. x is mono, or [left, right].
// pan: -1 left .. 1 right. send: how much of it feeds the reverb. voice: a label for the mix read-out.
function place(s, t, x, { voice, gain = 1, pan = 0, send = 0 }) {
  const [xl, xr] = Array.isArray(x) ? x : [x, x];
  const a = (pan + 1) * Math.PI / 4, gl = gain * Math.cos(a) * Math.SQRT2, gr = gain * Math.sin(a) * Math.SQRT2;
  let i = ((Math.round(t * SR) % s.n) + s.n) % s.n, e = 0;
  for (let k = 0; k < xl.length; k++) {
    const l = xl[k] * gl, r = xr[k] * gr;
    s.L[i] += l; s.R[i] += r; s.send[i] += send * (l + r) / 2;
    e += l * l + r * r;
    if (++i === s.n) i = 0;
  }
  s.voices[voice] = (s.voices[voice] ?? 0) + e;
}

// ---------- instruments (all band-limited, all with soft starts and ends: nothing can click) ----------

const ease = (i, n) => 0.5 - 0.5 * Math.cos(Math.PI * i / n);
function shape(x, attack, release) { // fade a note in and out along half-cosines
  const a = Math.min(x.length, Math.round(attack * SR)), r = Math.min(x.length, Math.round(release * SR));
  for (let i = 0; i < a; i++) x[i] *= ease(i, a);
  for (let i = 0; i < r; i++) x[x.length - 1 - i] *= ease(i, r);
  return x;
}
const DECAY = -Math.log(1000); // a note's `ring` is the time it takes to fall 60 dB

// A plucked or struck note. partials: [frequency ratio, level, life]. life < 1 makes that partial die sooner,
// which is what makes a pluck sound plucked. Partials above `top` Hz are left out.
function pluck(f, { ring, partials, attack = 0.004, top = 6000 }) {
  const x = new Float64Array(Math.round(ring * 1.1 * SR));
  partials.forEach(([ratio, level, life], j) => {
    if (f * ratio > top) return;
    const w = TAU * f * ratio / SR, k = DECAY / (ring * life * SR), p0 = 2.4 * j; // each partial starts at a different angle, so they never all crest at once
    for (let i = 0; i < x.length; i++) x[i] += level * Math.exp(k * i) * Math.sin(w * i + p0);
  });
  return shape(x, attack, ring * 0.2);
}
const harmonics = (count, slope, life) => Array.from({ length: count }, (_, i) => [i + 1, (i + 1) ** -slope, (i + 1) ** -life]);

const HARP = { ring: 2.4, attack: 0.008, top: 5000, partials: harmonics(8, 1.5, 0.8) };
const PIZZ = { ring: 0.32, attack: 0.004, top: 4000, partials: harmonics(6, 1.1, 0.6) };
const MALLET = { ring: 0.9, attack: 0.003, top: 6000, partials: [[1, 1, 1], [4, 0.18, 0.3], [9.9, 0.04, 0.12]] }; // a marimba bar rings at about 1 : 4 : 10
const BASS = { ring: 0.6, attack: 0.005, top: 1200, partials: [[1, 1, 1], [2, 0.45, 0.7], [3, 0.2, 0.5], [4, 0.08, 0.4]] };
const TICK = { ring: 0.07, attack: 0.002, top: 6000, partials: [[1, 1, 1], [2.63, 0.4, 0.6]] }; // a small woodblock

// A bowed, string-section-like note, returned as [left, right]: three slightly detuned, slowly wavering copies
// of a soft sawtooth, slow in and slow out. `cutoff` rolls the partials off so the note stays dark and warm.
function pad(f, hold, { attack, release, cutoff, rand }) {
  const n = Math.round((hold + release) * SR), L = new Float64Array(n), R = new Float64Array(n), ph = new Float64Array(n);
  for (const [cents, pan, rate, share] of [[-6, -0.7, 4.6, 0.38], [0, 0, 5.1, 0.84], [6, 0.7, 5.6, 0.38]]) { // the middle copy leads, so the three can never cancel out
    const fc = f * 2 ** (cents / 1200), w = TAU * fc / SR, wobble = fc * 0.0017 / rate, v0 = rand() * TAU; // 3 cents of vibrato
    for (let i = 0; i < n; i++) ph[i] = w * i + wobble * Math.sin(TAU * rate * i / SR + v0);
    const a = (pan + 1) * Math.PI / 4, gl = Math.cos(a) * Math.SQRT2 * share, gr = Math.sin(a) * Math.SQRT2 * share;
    for (let h = 1; h * fc < 4000; h++) {
      const level = (1 / h) / (1 + (h * fc / cutoff) ** 2), p0 = rand() * TAU;
      if (level < 0.003) break;
      for (let i = 0; i < n; i++) { const v = level * Math.sin(h * ph[i] + p0); L[i] += v * gl; R[i] += v * gr; }
    }
  }
  return [shape(L, attack, release), shape(R, attack, release)];
}

// A short burst of band-passed noise: a shaker.
function hiss(rand, { f, q, ring }) {
  const x = new Float64Array(Math.round(ring * 1.1 * SR));
  const w = TAU * f / SR, alpha = Math.sin(w) / (2 * q), b0 = alpha / (1 + alpha), a1 = -2 * Math.cos(w) / (1 + alpha), a2 = (1 - alpha) / (1 + alpha);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = rand() * 2 - 1, y = b0 * (v - x2) - a1 * y1 - a2 * y2;
    x2 = x1; x1 = v; y2 = y1; y1 = y;
    x[i] = y * Math.exp(DECAY * i / (ring * SR));
  }
  return shape(x, 0.004, ring * 0.2);
}

// A soft kick drum: a sine that falls from `from` to `to` Hz in a few hundredths of a second.
function thump({ from = 125, to = 52, drop = 0.03, ring = 0.24 } = {}) {
  const x = new Float64Array(Math.round(ring * 1.1 * SR));
  let ph = 0;
  for (let i = 0; i < x.length; i++) {
    ph += TAU * (to + (from - to) * Math.exp(-i / (drop * SR))) / SR;
    x[i] = Math.sin(ph) * Math.exp(DECAY * i / (ring * SR));
  }
  return shape(x, 0.003, ring * 0.2);
}

// ---------- the two pieces ----------

// NATURE: 60 bpm, 8 bars of 4 = 32 s, D major. Low string pad, a slow bass swell, a few harp notes per bar.
// It sits under a narrator, so the pad is kept dark and nothing is busy. `sparse` thins the harp out (The Den).
function nature({ sparse = false } = {}) {
  const beat = 1, bar = 4 * beat, rand = rng(11);
  const BARS = [ // [bass note, pad chord (two when it moves halfway through the bar), harp notes] as MIDI numbers
    [38, [[50, 57, 64, 66]], [66, 69, 74]],                // D add9
    [47, [[54, 57, 62, 66]], [78, 74]],                    // B m7
    [43, [[55, 59, 62, 66]], [67, 71, 74]],                // G maj7
    [45, [[52, 57, 62, 64], [52, 57, 61, 64]], [76, 73]],  // A sus4 -> A
    [42, [[54, 57, 62, 69]], [69, 74, 78]],                // D over F sharp
    [43, [[55, 59, 62, 69]], [81, 74]],                    // G add9
    [40, [[52, 59, 62, 67]], [64, 67, 71]],                // E m7
    [45, [[52, 57, 62, 64], [52, 57, 61, 64]], [76, 69]],  // A sus4 -> A, which resolves home across the loop point
  ];
  const s = song(BARS.length * bar);
  BARS.forEach(([bass, chords, harp], b) => {
    const t0 = b * bar, span = bar / chords.length;
    place(s, t0, pad(hz(bass), bar - 1, { attack: 1.8, release: 2.4, cutoff: 200, rand }), { voice: 'bass swell', gain: 0.11 });
    chords.forEach((chord, c) => chord.forEach(m =>
      place(s, t0 + c * span, pad(hz(m), span, { attack: 1.2, release: 2.0, cutoff: 600, rand }), { voice: 'string pad', gain: 0.11, send: 0.6 })));
    // Harp answers the chord change instead of landing on it: three rising notes, then two falling ones the bar after.
    const when = harp.length === 3 ? [1, 2, 3] : [1.5, 3];
    harp.forEach((m, k) => {
      if (sparse && (harp.length === 2 || k === 1)) return;
      place(s, t0 + when[k] * beat, pluck(hz(m), HARP), { voice: 'harp', gain: 0.17, pan: [-0.3, 0.25, -0.1][k], send: 1 });
    });
  });
  return { s, bar, minSeconds: 32, room: 0.925, damp: 0.5, wetDb: -9 }; // a long, dark hall
}

// FUNNY: exactly 120 bpm, 16 bars of 4 = 32 s, C major, first downbeat at t = 0. Every beat (0.5 s) has a hit on it,
// because the engine snaps every cut to the beat. `drive` adds a kick on every beat and a running bass (Top Plays).
function funny({ drive = false } = {}) {
  const beat = 0.5, bar = 4 * beat, eighth = beat / 2, rand = rng(7);
  const CHORDS = { // bass root, three-note stab, and the five-note scale the tune may use over it
    C: { root: 48, stab: [60, 64, 67], scale: [0, 2, 4, 7, 9] },
    F: { root: 53, stab: [60, 65, 69], scale: [5, 7, 9, 0, 2] },
    G: { root: 43, stab: [59, 62, 67], scale: [7, 9, 11, 2, 4] },
    Am: { root: 45, stab: [60, 64, 69], scale: [0, 2, 4, 7, 9] },
    Dm: { root: 50, stab: [62, 65, 69], scale: [5, 7, 9, 0, 2] },
  };
  const FORM = 'C F C G  C F Dm G  Am F C G  F C Dm G'.split(/\s+/); // one chord per bar; ends on G so the loop falls back to C
  const RHYTHM = { a: [0, 2, 3, 4, 6], b: [0, 3, 4], c: [0, 2, 4, 5, 6], d: [0, 4] }; // where the tune plays, counted in eighth notes
  const TUNE = 'abadabcdbdbdabcd'; // which rhythm each bar uses: the "a" idea keeps coming back, the third line rests

  // The tune is not written by hand. It is a seeded random walk up and down the scale, one short shape per rhythm.
  // A shape is a list of steps on the scale, so the same shape follows the chords wherever it is played.
  // The walk mostly keeps going the way it was going, which gives runs and arches instead of a wobble.
  // Seed 11 gives: a = up, over the top and back down, b = a falling answer, c = a climbing run, d = two notes up.
  const walk = rng(11);
  let at = 3, dir = 1;
  const SHAPES = Object.fromEntries(Object.entries(RHYTHM).map(([k, slots]) => [k, slots.map(() => {
    if (walk() < 0.35) dir = -dir;
    const d = dir * (walk() < 0.25 ? 2 : 1);
    return (at = at + d < 0 || at + d > 6 ? (dir = -dir, at - d) : at + d);
  })]));

  const s = song(FORM.length * bar);
  FORM.forEach((name, b) => {
    const ch = CHORDS[name], t = k => b * bar + k * eighth;
    const fifth = ch.root + 7 > 55 ? ch.root - 5 : ch.root + 7;

    const bassLine = drive ? [0, 1, 2, 3, 4, 5, 6, 7].map(k => [k, k === 4 || k === 5 ? fifth : ch.root]) : [[0, ch.root], [4, fifth]];
    for (const [k, m] of bassLine) place(s, t(k), pluck(hz(m), drive ? { ...BASS, ring: 0.3 } : BASS), { voice: 'bass', gain: k % 2 ? 0.17 : 0.23 });

    const stabs = drive ? [[1, 1], [3, 1], [5, 1], [7, 1]] : [[2, 1], [3, 0.55], [6, 1], ...(b % 2 ? [[7, 0.55]] : [])];
    for (const [k, vel] of stabs) for (const m of ch.stab) place(s, t(k), pluck(hz(m), PIZZ), { voice: 'pizzicato', gain: 0.16 * vel, pan: -0.25, send: 0.6 });

    const pool = [];
    for (let m = 67; m <= 84; m++) if (ch.scale.includes(m % 12)) pool.push(m);
    RHYTHM[TUNE[b]].forEach((k, j) =>
      place(s, t(k), pluck(hz(pool[SHAPES[TUNE[b]][j]]), MALLET), { voice: 'marimba', gain: (k % 2 ? 0.19 : 0.25) * (0.9 + 0.2 * rand()), pan: 0.2, send: 1 }));

    for (const k of drive ? [0, 2, 4, 6] : [0, 4]) place(s, t(k), thump(), { voice: 'kick', gain: drive ? 0.25 : 0.2 });
    for (const k of [2, 6]) place(s, t(k), pluck(1100, TICK), { voice: 'woodblock', gain: 0.18, pan: 0.3, send: 0.8 });
    for (let k = 0; k < 8; k++) place(s, t(k), hiss(rand, { f: 7500, q: 1.4, ring: 0.06 }), { voice: 'shaker', gain: (k % 2 ? 0.29 : 0.16) * (drive ? 1.4 : 1), pan: -0.35, send: 0.3 });
  });
  return { s, bar, minSeconds: 16, room: 0.74, damp: 0.35, wetDb: -14 }; // a small, short room
}

// engine key (style.bed, or style.bed-variant) -> bpm and how to make it
const BEDS = {
  nature: { bpm: 60, make: () => nature() },
  'nature-den': { bpm: 60, make: () => nature({ sparse: true }) },
  funny: { bpm: 120, make: () => funny() },
  'funny-topplays': { bpm: 120, make: () => funny({ drive: true }) },
};

// ---------- reverb, loudness, limiter, file ----------

// Freeverb-style reverb: 8 damped comb filters into 4 all-pass filters per side. It is run twice round the loop
// and only the second lap is kept, so the tail of the last bar is already ringing under the first.
function reverb(x, room, damp) {
  const n = x.length, k = SR / 44100;
  return [0, 23].map(spread => {
    const line = d => ({ buf: new Float64Array(Math.round((d + spread) * k)), i: 0, lp: 0 });
    const combs = [1116, 1188, 1277, 1356, 1422, 1491, 1557, 1617].map(line), alls = [556, 441, 341, 225].map(line), y = new Float64Array(n);
    for (let lap = 0; lap < 2; lap++) for (let j = 0; j < n; j++) {
      let acc = 0;
      for (const c of combs) {
        const o = c.buf[c.i];
        c.lp = o * (1 - damp) + c.lp * damp;
        c.buf[c.i] = x[j] + c.lp * room;
        if (++c.i === c.buf.length) c.i = 0;
        acc += o;
      }
      for (const a of alls) {
        const o = a.buf[a.i];
        a.buf[a.i] = acc + o * 0.5;
        if (++a.i === a.buf.length) a.i = 0;
        acc = o - acc;
      }
      y[j] = acc;
    }
    return y;
  });
}

// Integrated loudness as in ITU-R BS.1770 / EBU R128: K-weighting, 400 ms blocks, absolute and relative gates.
// The filter numbers are the standard's own, for 48 kHz.
function loudness(L, R) {
  const biquad = (x, [b0, b1, b2, a1, a2]) => {
    const y = new Float64Array(x.length);
    let z1 = 0, z2 = 0;
    for (let i = 0; i < x.length; i++) { const v = b0 * x[i] + z1; z1 = b1 * x[i] - a1 * v + z2; z2 = b2 * x[i] - a2 * v; y[i] = v; }
    return y;
  };
  const weigh = x => biquad(biquad(x, [1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585]), [1, -2, 1, -1.99004745483398, 0.99007225036621]);
  const kl = weigh(L), kr = weigh(R), block = 0.4 * SR, hop = 0.1 * SR, powers = [];
  for (let at = 0; at + block <= L.length; at += hop) {
    let e = 0;
    for (let i = at; i < at + block; i++) e += kl[i] * kl[i] + kr[i] * kr[i];
    powers.push(e / block);
  }
  const lk = e => -0.691 + 10 * Math.log10(e), mean = a => a.reduce((p, v) => p + v, 0) / a.length;
  const heard = powers.filter(e => lk(e) > -70), gate = lk(mean(heard)) - 10;
  return lk(mean(heard.filter(e => lk(e) > gate)));
}

// Look-ahead peak limiter that works round the loop. For every sample over the ceiling, hold the gain it needs
// for 8 ms either side, then smooth that gain over 8 ms. Returns the most it turned anything down, in dB.
function limit(L, R, ceil) {
  const n = L.length, w = Math.round(0.008 * SR), h = w >> 1, low = new Float64Array(n).fill(1);
  let worst = 1;
  for (let i = 0; i < n; i++) {
    const need = ceil / Math.max(Math.abs(L[i]), Math.abs(R[i]), ceil);
    if (need === 1) continue;
    worst = Math.min(worst, need);
    for (let j = i - w; j <= i + w; j++) { const k = (j + n) % n; if (need < low[k]) low[k] = need; }
  }
  if (worst === 1) return 0;
  let sum = 0;
  for (let j = -h; j <= h; j++) sum += low[(j + n) % n];
  for (let i = 0; i < n; i++) {
    const g = sum / (2 * h + 1);
    L[i] *= g; R[i] *= g;
    sum += low[(i + h + 1) % n] - low[(i - h + n) % n];
  }
  return -db(worst);
}

// Add the reverb, then bring the loop to the target loudness without letting any peak past the ceiling.
function master(s, { room, damp, wetDb }) {
  const energy = (...xs) => xs.reduce((e, x) => e + x.reduce((p, v) => p + v * v, 0), 0);
  const wet = reverb(s.send, room, damp), g = 10 ** (wetDb / 20) * Math.sqrt(energy(s.L, s.R) / energy(...wet));
  for (let i = 0; i < s.n; i++) { s.L[i] += g * wet[0][i]; s.R[i] += g * wet[1][i]; }
  let shaved = 0;
  for (let pass = 0; pass < 4; pass++) {
    const up = 10 ** ((LUFS - loudness(s.L, s.R)) / 20);
    for (let i = 0; i < s.n; i++) { s.L[i] *= up; s.R[i] *= up; }
    shaved = Math.max(shaved, limit(s.L, s.R, 10 ** (CEIL_DB / 20)));
  }
  return shaved;
}

function writeWav(file, L, R) {
  const n = L.length, buf = Buffer.alloc(44 + n * 4), rand = rng(1);
  buf.write('RIFF', 0); buf.writeUInt32LE(36 + n * 4, 4); buf.write('WAVEfmt ', 8); buf.writeUInt32LE(16, 16);
  buf.writeUInt16LE(1, 20); buf.writeUInt16LE(2, 22); buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 4, 28);
  buf.writeUInt16LE(4, 32); buf.writeUInt16LE(16, 34); buf.write('data', 36); buf.writeUInt32LE(n * 4, 40);
  const pcm = x => Math.max(-32768, Math.min(32767, Math.round(x * 32767 + rand() - rand()))); // a whisper of dither hides 16-bit rounding
  for (let i = 0; i < n; i++) { buf.writeInt16LE(pcm(L[i]), 44 + i * 4); buf.writeInt16LE(pcm(R[i]), 46 + i * 4); }
  writeFileSync(file, buf);
}

// ---------- make them all, and refuse to pass a bed that breaks the rules ----------

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'music');
mkdirSync(dir, { recursive: true });
const index = {};
for (const [key, { bpm, make }] of Object.entries(BEDS)) {
  const { s, bar, minSeconds, ...space } = make();
  const shaved = master(s, space);
  let peak = 0, step = 0;
  for (let i = 0; i < s.n; i++) for (const x of [s.L, s.R]) {
    peak = Math.max(peak, Math.abs(x[i]));
    if (i) step = Math.max(step, Math.abs(x[i] - x[i - 1]));
  }
  const seam = Math.max(Math.abs(s.L[0] - s.L[s.n - 1]), Math.abs(s.R[0] - s.R[s.n - 1])); // the jump from the last sample back to the first
  const lufs = loudness(s.L, s.R), bars = s.n / (bar * SR), total = Object.values(s.voices).reduce((a, b) => a + b, 0);
  assert.ok(Number.isInteger(bars) && Math.abs(bar - 4 * 60 / bpm) < 1e-9, `${key}: not a whole number of bars at ${bpm} bpm`);
  assert.ok(s.n / SR >= minSeconds, `${key}: shorter than ${minSeconds} s`);
  assert.ok(Math.abs(lufs - LUFS) < 0.3, `${key}: ${lufs.toFixed(2)} LUFS, wanted ${LUFS}`);
  assert.ok(db(peak) <= -1, `${key}: peak ${db(peak).toFixed(2)} dBFS is over -1`);
  assert.ok(seam <= step, `${key}: the loop point jumps more than any other sample step`);
  writeWav(path.join(dir, `${key}.wav`), s.L, s.R);
  index[key] = { file: `${key}.wav`, bpm };
  console.log(`${key.padEnd(15)} ${s.n / SR} s  ${bars} bars  ${bpm} bpm  ${lufs.toFixed(1)} LUFS  peak ${db(peak).toFixed(1)} dBFS  limiter ${shaved.toFixed(1)} dB  seam step ${(seam / step).toFixed(2)} of largest`);
  console.log(`${''.padEnd(15)} mix (dB below the whole): ${Object.entries(s.voices).map(([v, e]) => `${v} ${(10 * Math.log10(e / total)).toFixed(0)}`).join(', ')}`);
}
writeFileSync(path.join(dir, 'beds.json'), JSON.stringify(index, null, 2) + '\n');
console.log(`ok: ${Object.keys(index).length} beds in ${dir}`);
