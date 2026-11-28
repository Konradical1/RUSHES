// Find the tempo of a song and where its first beat falls, so cuts can land on the beat.
//   node lib/beat.mjs song.mp3   prints { bpm, first }
import { ffmpeg } from './ff.mjs';

const RATE = 11025, HOP = 128, FPS = RATE / HOP; // about 86 loudness readings a second

// ponytail: a plain "how regular are the loud hits" search over the first minute. It can pick half or double
// the real tempo on unusual songs; pass --bpm to overrule it, or swap in a real beat tracker if that keeps happening.
export async function beatOf(file) {
  const { stdout } = await ffmpeg(['-t', '60', '-i', file, '-ac', '1', '-ar', String(RATE), '-f', 's16le', '-'], { encoding: 'buffer' });
  const pcm = new Int16Array(stdout.buffer, stdout.byteOffset, stdout.length >> 1);
  const n = Math.floor(pcm.length / HOP);
  if (n < FPS * 8) return { bpm: 0, first: 0 }; // too short to tell
  // How much louder each instant is than the one before: the hits.
  const hit = new Float32Array(n);
  let prev = 0;
  for (let i = 0; i < n; i++) {
    let e = 0;
    for (let k = i * HOP; k < (i + 1) * HOP; k++) e += pcm[k] * pcm[k];
    const level = Math.log1p(e / HOP);
    hit[i] = Math.max(0, level - prev);
    prev = level;
  }
  const at = x => { const i = Math.floor(x), f = x - i; return i + 1 < n ? hit[i] * (1 - f) + hit[i + 1] * f : 0; };
  let best = { score: 0, bpm: 0, first: 0 };
  for (let bpm = 80; bpm <= 160; bpm += 0.1) {
    const period = (60 / bpm) * FPS;
    for (let phase = 0; phase < period; phase++) {
      let sum = 0, count = 0;
      for (let x = phase; x < n; x += period) { sum += at(x); count++; }
      if (sum / count > best.score) best = { score: sum / count, bpm: +bpm.toFixed(1), first: +(phase / FPS).toFixed(3) };
    }
  }
  return { bpm: best.bpm, first: best.first };
}

if (import.meta.url === `file://${process.argv[1]}`) console.log(JSON.stringify(await beatOf(process.argv[2])));
