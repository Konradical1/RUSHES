// Small helpers shared by every stage: run ffmpeg/ffprobe, limit concurrency, time a stage.
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { appendFileSync } from 'node:fs';

const exec = promisify(execFile);
export const FFMPEG = process.env.FFMPEG_PATH || 'ffmpeg';
export const FFPROBE = process.env.FFPROBE_PATH || 'ffprobe';

// ffmpeg reads files from other people's phones, so it never sees a key (the API keys, the database's service-role key, the
// storage keys) and never runs for ever. Every outside tool the engine runs gets this environment.
export const childEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/KEY|TOKEN|SECRET|PASSW|SUPABASE|^S3_|^AWS_|^R2_/i.test(k)));

// RUSHES_FF_LOG=<file>: one JSON line per ffmpeg run, { at (its start, ms since 1970), ms, ok, args }, so a slow machine shows which runs its time went to
// (deploy/bench-render.mjs reads it). Off when unset. The arguments hold file paths of the roll: a log stays on the machine that made it.
const logRun = (at, t0, ok, args) => { if (process.env.RUSHES_FF_LOG) try { appendFileSync(process.env.RUSHES_FF_LOG, `${JSON.stringify({ at, ms: Math.round(performance.now() - t0), ok, args })}\n`); } catch { /* a log never fails a reel */ } };

export async function ffmpeg(args, opts = {}) {
  const t0 = performance.now(), at = Date.now();
  try {
    const r = await exec(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y', ...args], { maxBuffer: 1 << 26, timeout: 120_000, env: childEnv(), ...opts });
    logRun(at, t0, true, args);
    return r;
  } catch (e) {
    logRun(at, t0, false, args);
    const tail = String(e.stderr || e.message).trim().split('\n').slice(-6).join('\n');
    throw new Error(`ffmpeg failed: ${tail}`);
  }
}

// How loud a sound file is: its average level in dB (0 is full scale), or its loudness in LUFS when lufs is set.
export async function loudness(file, lufs = false) {
  const { stderr } = await ffmpeg(['-loglevel', 'info', '-i', file, '-vn', '-af', lufs ? 'ebur128' : 'volumedetect', '-f', 'null', '-']);
  const found = [...stderr.matchAll(lufs ? /I:\s+(-?[\d.]+) LUFS/g : /mean_volume: (-?[\d.]+) dB/g)].pop();
  return found ? Number(found[1]) : NaN;
}

// more: extra ffprobe options (render.mjs asks for '-show_data_hash', 'MD5' to compare the parts of a reel's headers).
export async function probe(file, more = []) {
  const { stdout } = await exec(FFPROBE, ['-v', 'error', '-print_format', 'json', '-show_format', '-show_streams', ...more, file], { maxBuffer: 1 << 24, timeout: 15_000, env: childEnv() });
  return JSON.parse(stdout);
}

// One upright still out of an image file (for a GIF or animated WebP, its first frame).
// Transparent areas are flattened to black; without that, whatever colour is stored under them shows.
// iPhone HEIC photos (and some AVIF) are stored as a grid of tiles that only ffmpeg's stream-group input ([0:g:0]) puts back together.
export async function still(src, scale, out, q) {
  const vf = `${scale},format=gbrap,premultiply=inplace=1`;
  const tail = ['-frames:v', '1', '-q:v', String(q), out];
  if (/\.(hei[cf]|avif)$/i.test(src)) {
    try { return await ffmpeg(['-i', src, '-filter_complex', `[0:g:0]${vf}`, ...tail]); } catch { /* a small HEIC has no grid: read it like any other image */ }
  }
  return ffmpeg(['-i', src, '-vf', vf, ...tail]);
}

// Run fn over items with at most `limit` in flight. Results keep input order. The first failure starts nothing new and rejects once the calls in flight are back.
export async function pool(items, limit, fn) {
  const out = new Array(items.length);
  let next = 0, failed = false, error;
  const worker = async () => {
    while (next < items.length && !failed) {
      const k = next++;
      try { out[k] = await fn(items[k], k); } catch (e) { if (!failed) error = e; failed = true; } // one failure stops new work from starting
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(limit, items.length)) }, worker)); // the calls in flight finish first, so a retry never races them (lib/voice.mjs asks Fish again)
  if (failed) throw error;
  return out;
}

// Stage timer: const t = timer(); ... t.mark('ingest'); t.ms -> { ingest: 412, ... }
export function timer() {
  let last = performance.now();
  const ms = {};
  return {
    ms,
    mark(name) {
      const now = performance.now();
      ms[name] = (ms[name] || 0) + Math.round(now - last);
      last = now;
      return ms[name];
    },
    skip() { last = performance.now(); },
  };
}
