// Where a reel's voice, cut and render time goes on this machine, with each speed switch on and off.
//
//   node deploy/bench-render.mjs <roll folder> <saved .plan.json> [--style id] [--owner Name] [--bed track.m4a] [--runs 2] [--n 2] [--keep]
//   RUSHES_VENC=h264_nvenc node deploy/bench-render.mjs ...     (the Dell's GPU encoder; libx264 for its second job)
//
// Every run is the real thing: `node rushes.mjs make <roll> --plan <plan>` (ingest runs too, but only voice, cut and render are timed),
// with every API key set to none, so nothing is paid. The roll's notes must already be in cache/desc (make one reel of it first) and a
// line missing from cache/tts is spoken by the free local voice. Settings tried: every switch at its default (all on), each switch off on
// its own, each trial (off by default) turned on alone, and all off (the code before any of them). Prints one JSON line per run, then the medians: voice, cut and render, the steps
// inside them (pieces, censor, stills, cards, sprites, levels, graph, loudness, ...), the encoder the render used, how many pieces the
// hardware encoder refused (x264_fallbacks), the number of ffmpeg runs and their summed time, and the slowest three.
// --n 2: then 2 reels at once (all on, then all off), each one's cut + render: the 9 pm rush on one machine.
// Runs below normal priority so it cannot starve anything else on the server (ffmpeg inherits it); a run past 5 minutes is stopped.
import os from 'node:os';
import path from 'node:path';
import { spawn, execFileSync } from 'node:child_process';
import { readFile, rm, mkdtemp } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { styles } from '../lib/styles.mjs';

const here = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const [rollArg, planArg, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => { const i = rest.indexOf(`--${name}`); return i < 0 ? dflt : rest[i + 1]; };
if (!rollArg || !planArg) { console.error('usage: node deploy/bench-render.mjs <roll folder> <saved .plan.json> [--style id] [--owner Name] [--bed track.m4a] [--runs 2] [--n 2]'); process.exit(1); }
const roll = path.resolve(rollArg), planFile = path.resolve(planArg);
const style = flag('style') ?? Object.keys(styles).find(id => path.basename(planFile).includes(`-${id}-`));
if (!styles[style]) { console.error(`no style found: pass --style (one of ${Object.keys(styles).join(', ')})`); process.exit(1); }
const runs = Math.max(1, Number(flag('runs', 2))), burst = Number(flag('n', 0));
// Every run gets the same track: rushes.mjs picks one by --name, which differs per run, so without this each setting would time a reel of
// another length with other music. The track the saved reel had (its report beside the plan), or --bed.
const bed = flag('bed') ?? JSON.parse(await readFile(planFile.replace(/\.plan\.json$/, '.json'), 'utf8').catch(() => '{}')).music ?? null;
try { os.setPriority(os.constants.priority.PRIORITY_BELOW_NORMAL); } catch { /* not allowed here: run at normal priority */ }

// Each speed switch of the voice, cut and render stages, with the value that turns it off (README, "Speed switches").
const SWITCHES = { RUSHES_NOCUT: '0', RUSHES_AUDIO_PASS: '0', RUSHES_CHUNKS: '1', RUSHES_EARLY_SPRITES: '0', RUSHES_VOICE_POOL: '0' };
// A trial that is off by default, with the value that turns it on: tried on its own, never in "all off".
const TRIALS = { RUSHES_FAST_GRADE: '1' };
const settings = [['all on', {}], ...Object.entries({ ...SWITCHES, ...TRIALS }).map(([k, v]) => [`${k}=${v}`, { [k]: v }]), ...(Object.keys(SWITCHES).length > 1 ? [['all off', SWITCHES]] : [])];

const tmp = await mkdtemp(path.join(os.tmpdir(), 'rushes-bench-'));
const median = xs => { const v = xs.filter(Number.isFinite).sort((a, b) => a - b); return v.length ? v[Math.floor((v.length - 1) / 2)] : null; };
// A run's ffmpeg calls by what they made (the output's name with its numbers taken out, or the measuring filter), never a roll's file name.
const labelOf = args => { const o = args.at(-1), ext = path.extname(o); return o === '-' ? args[args.indexOf('-af') + 1]?.split(/[=,]/)[0] ?? 'null' : path.basename(o).startsWith('bench-') ? `reel${ext}` : path.basename(o, ext).replace(/\d+/g, '#') + ext; };

let k = 0;
async function make(env) {
  const name = `bench-${process.pid}-${k++}`, log = path.join(tmp, `${name}.jsonl`);
  const child = spawn(process.execPath, [path.join(here, 'rushes.mjs'), 'make', roll, '--style', style, '--plan', planFile, '--name', name, '--clean', ...(flag('owner') ? ['--owner', flag('owner')] : []), ...(bed ? ['--bed', bed] : [])], {
    cwd: here, env: { ...process.env, ANTHROPIC_API_KEY: 'none', FISH_API_KEY: 'none', ELEVENLABS_API_KEY: 'none', ...env, RUSHES_FF_LOG: log }, stdio: ['ignore', 'pipe', 'pipe'],
  });
  let text = '', from = Infinity; // when voice (or the cut, for a reel with no narrator) began: ffmpeg runs before it are ingest's
  child.stdout.on('data', d => { text += d; if (from === Infinity && /@stage (voice|cut)/.test(text)) from = Date.now(); });
  child.stderr.on('data', d => { text += d; });
  const guard = setTimeout(() => child.kill(), 300_000);
  const code = await new Promise(res => child.on('close', res));
  clearTimeout(guard);
  const out = text.trim().split('\n').at(-1);
  if (code !== 0 || !out.endsWith('.mp4')) return { failed: (text.match(/rushes: .*/) ?? [`exit ${code}`])[0].slice(0, 200) };
  const report = JSON.parse(await readFile(out.replace(/\.mp4$/, '.json'), 'utf8'));
  const calls = (await readFile(log, 'utf8').catch(() => '')).split('\n').filter(Boolean).map(l => JSON.parse(l)).filter(c => c.at >= from - 50);
  if (!rest.includes('--keep')) for (const ext of ['.mp4', '.json', '.plan.json']) await rm(out.replace(/\.mp4$/, ext), { force: true });
  const { voice = 0, cut = 0, render = 0 } = report.ms;
  return {
    voice, cut, render, cut_render: cut + render, ...report.render_steps,
    ffmpeg_runs: calls.length, ffmpeg_ms: calls.reduce((a, c) => a + c.ms, 0),
    slowest: calls.sort((a, b) => b.ms - a.ms).slice(0, 3).map(c => `${labelOf(c.args)} ${c.ms}`),
  };
}

const encoder = process.env.RUSHES_VENC || (process.platform === 'darwin' ? 'h264_videotoolbox' : 'libx264');
let ffv = '';
try { ffv = execFileSync(process.env.FFMPEG_PATH || 'ffmpeg', ['-version']).toString().split('\n')[0]; } catch { /* printed as unknown */ }
console.log(JSON.stringify({ machine: os.cpus()[0]?.model, cores: os.cpus().length, platform: process.platform, load: os.loadavg().map(x => +x.toFixed(1)), ffmpeg: ffv || 'unknown', venc: encoder, style, runs, bed: bed ?? 'not pinned: each run picks its own track' }));

const table = [];
for (const [label, env] of settings) {
  const rows = [];
  for (let r = 0; r < runs; r++) {
    const row = await make(env);
    console.log(JSON.stringify({ setting: label, run: r + 1, ...row }));
    if (!row.failed) rows.push(row);
  }
  const keys = [...new Set(rows.flatMap(Object.keys))].filter(key => rows.some(x => typeof x[key] === 'number'));
  table.push({ setting: label, ...Object.fromEntries(keys.map(key => [key, median(rows.map(x => x[key]))])), encoder: rows[0]?.encoder ?? null });
}
console.log('\nmedians, ms:');
console.table(table);

// The rush: n reels at once on this machine, each one's cut + render.
for (const [label, env] of burst > 1 ? settings.filter(([l]) => l === 'all on' || l === 'all off') : []) {
  const t0 = performance.now();
  const each = await Promise.all(Array.from({ length: burst }, () => make(env)));
  console.log(JSON.stringify({ setting: label, atOnce: burst, wall_ms: Math.round(performance.now() - t0), cut_render_each: each.map(x => x.cut_render ?? x.failed) }));
}
await rm(tmp, { recursive: true, force: true });
