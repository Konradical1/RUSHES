// The 9 pm rush test: re-run ONLY the render stage of a finished reel, several at once.
//
//   node deploy/bench-render.mjs work/<name>-<style> [--n 1,2,4,8]
//   RUSHES_VENC=h264_nvenc node deploy/bench-render.mjs work/<name>-<style> --keep
//
// It rebuilds the timeline from what `rushes.mjs make` left in the work folder (plan.json, items.json,
// vo/, pieces/), so it makes no AI calls and costs nothing. Prints one JSON line per burst.
// Runs below normal priority so a burst cannot starve anything else on the server (ffmpeg inherits it),
// and kills its own ffmpeg children if a burst passes 110 seconds.
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { readFile, rm, access } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { probe } from '../lib/ff.mjs';
import { pad } from '../lib/ingest.mjs';
import { timeline, render } from '../lib/render.mjs';
import { styles } from '../lib/styles.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const [workArg, ...rest] = process.argv.slice(2);
if (!workArg) { console.error('usage: node deploy/bench-render.mjs work/<name>-<style> [--n 1,2,4,8]'); process.exit(1); }
const work = path.resolve(workArg);
const nAt = rest.indexOf('--n');
const levels = (nAt < 0 ? '1,2,4,8' : rest[nAt + 1]).split(',').map(Number);
const style = styles[path.basename(work).split('-').at(-1)];
if (!style) { console.error('the work folder name must end in -nature or -funny'); process.exit(1); }
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here: run at normal priority */ }

// The rest of this block repeats how rushes.mjs wires the stages together. If that changes, change this too.
const json = async f => JSON.parse(await readFile(f, 'utf8'));
const plan = await json(path.join(work, 'plan.json')), items = await json(path.join(work, 'items.json'));
const exists = f => access(f).then(() => true, () => false);

// Same shape voice.mjs returns: one entry per beat, null when the beat has no narration.
const vo = await Promise.all(plan.beats.map(async (b, i) => {
  if (!style.voice || !b.say) return null;
  const local = path.join(work, 'vo', `vo-${pad(i)}.wav`), cloud = local.replace(/wav$/, 'mp3'); // Kokoro or ElevenLabs
  const [file, age] = await exists(cloud) ? [cloud, style.voice.eleven?.age ?? 1] : [local, style.voice.age];
  const p = await probe(file);
  return { file, rate: Number(p.streams[0].sample_rate), age, dur: Number(p.format.duration) / age };
}));

const music = path.join(here, '..', 'assets', 'music');
const beds = await json(path.join(music, 'beds.json')).catch(() => ({})); // no music yet: no bed
const b = beds[`${style.bed}-${plan.sub}`] ?? beds[style.bed];
const bed = b ? { ...b, file: path.join(music, b.file) } : null;

const tl = timeline(plan, items, vo, style.look, bed);
// What cut() fills in, read back from the pieces it already made.
await Promise.all(tl.shots.map(async (s, i) => {
  const base = path.join(work, 'pieces', `p${pad(i)}`);
  if (s.kind === 'video' && !(await exists(`${base}.mp4`))) s.kind = 'photo'; // cut() fell back to a still
  s.piece = `${base}.${s.kind === 'video' ? 'mp4' : 'jpg'}`;
  const p = await probe(s.piece);
  const v = p.streams.find(x => x.codec_type === 'video');
  s.w = v.width; s.h = v.height;
  s.len = Number(v.duration) || Number(p.format.duration) || 0;
  s.hasAudio = p.streams.some(x => x.codec_type === 'audio');
}));

const bench = path.join(work, 'bench');
const encoder = process.env.RUSHES_VENC || (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libx264');
const stop = () => { // only this process and the ffmpeg runs it started
  console.error('burst passed 110 s, stopping');
  try {
    if (process.platform === 'win32') execFileSync('taskkill', ['/T', '/F', '/PID', String(process.pid)]);
    else execFileSync('pkill', ['-P', String(process.pid)]);
  } catch { /* already gone */ }
  process.exit(2);
};

for (const n of levels) {
  const guard = setTimeout(stop, 110_000);
  const t0 = performance.now();
  const errors = [];
  const each = (await Promise.all(Array.from({ length: n }, async (_, k) => {
    const s = performance.now();
    try {
      await render(structuredClone(tl), { dir: path.join(bench, `r${k}`), out: path.join(bench, `r${k}.mp4`), look: style.look, bed });
      return (performance.now() - s) / 1000;
    } catch (e) { errors.push(e.message.split('\n').at(-1)); return null; } // e.g. the graphics card refusing one more encode
  }))).filter(x => x !== null);
  clearTimeout(guard);
  const wall = (performance.now() - t0) / 1000;
  console.log(JSON.stringify({
    encoder, atOnce: n, reelSeconds: tl.total,
    secondsEach: +(each.reduce((a, b) => a + b, 0) / (each.length || 1)).toFixed(2), slowest: +Math.max(0, ...each).toFixed(2),
    reelsPerMinute: +((each.length / wall) * 60).toFixed(1),
    ...(errors.length ? { failed: errors.length, firstError: errors[0] } : {}),
  }));
}
if (!rest.includes('--keep')) await rm(bench, { recursive: true, force: true }); // --keep leaves the last burst's files for inspection
