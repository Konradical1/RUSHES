// node parity.mjs [golden ...] [--record]: dist/engine.bundle.js, in a vm context with no Node globals, against every golden reel in
// engine/work/golden/<name> (RUSHES_DUMP of a real make; mobile/localreel/docs/tl-schema.md). The checks are check/run.js (each step's
// timeline against stages.json, the last against tl.json; renderPlan against the render stage, overlays.json and mix.json), the same file
// jsc-check runs in JavaScriptCore.
// The host here: measureText by @napi-rs/canvas with the engine's own fonts (what the Mac used), files from disk, ffprobe answers from
// <golden>/facts.json (written on the first run, or with --record, by running ffprobe), ffmpeg a no-op (it only makes files).
// Writes <golden>/parity-node.json (private: it holds the roll's captions). Exit 1 when any diff is not zero.
import vm from 'node:vm';
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url)), engine = path.resolve(here, '../../../engine'), goldenDir = path.join(engine, 'work', 'golden');
const text = f => readFileSync(f, 'utf8'), json = f => JSON.parse(text(f));
const req = createRequire(path.join(engine, 'package.json'));
const { createCanvas, GlobalFonts } = req('@napi-rs/canvas');

// The fonts as lib/text.mjs registers them.
const FONTS = path.join(engine, 'assets', 'fonts');
GlobalFonts.registerFromPath(path.join(FONTS, 'TikTokSans-Bold.ttf'), 'TikTok Sans');
GlobalFonts.registerFromPath(path.join(FONTS, 'LeagueGothic-Regular.ttf'), 'League Gothic');
for (const f of readdirSync(FONTS)) if (f.endsWith('.ttf') && !['TikTokSans-Bold.ttf', 'LeagueGothic-Regular.ttf'].includes(f)) GlobalFonts.registerFromPath(path.join(FONTS, f));
GlobalFonts.registerFromPath(path.join(FONTS, 'PassionOne-Black.ttf'), 'Passion One Black'); // as lib/genres/mission.mjs does
const ctxs = new Map(), measured = new Map(); // every measure the logic asked for, kept for jsc-check (Core Text against these)
export function measureText(family, size, spacing, str, weight = '400', italic = false, file = null) { // file: the shim's alias (Skia knows it already)
  const key = `${italic}|${weight}|${size}|${family}|${spacing}`;
  let c = ctxs.get(key);
  if (!c) { c = createCanvas(8, 8).getContext('2d'); c.font = `${italic ? 'italic ' : ''}${weight} ${size}px "${family}", "Helvetica Neue", Arial, sans-serif`; if (spacing) c.letterSpacing = `${spacing}px`; ctxs.set(key, c); }
  const m = c.measureText(str), r = { width: m.width, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent, left: m.actualBoundingBoxLeft, right: m.actualBoundingBoxRight };
  measured.set(`${key}|${str}`, { family, size, spacing, text: str, weight, italic, ...r });
  return r;
}

const SCRIPTS = [path.join(here, 'dist', 'engine.bundle.js'), ...['diff.js', 'run.js', 'story.js'].map(f => path.join(here, 'check', f))].map(text);
// A context with nothing of Node's in it: the bundle, RUSHES_ROOT, and the host. call() passes JSON in and out, as Swift does.
export function load(host) {
  const ctx = vm.createContext({});
  ctx.RUSHES_ROOT = engine;
  ctx.RushesHost = host;
  const t0 = performance.now();
  vm.runInContext(SCRIPTS[0], ctx);
  const loadMs = performance.now() - t0;
  SCRIPTS.slice(1).forEach(s => vm.runInContext(s, ctx));
  const call = (fn, input) => vm.runInContext(`(async () => JSON.stringify(await ${fn}(JSON.parse(__in))))()`, Object.assign(ctx, { __in: JSON.stringify(input) })).then(JSON.parse);
  return { ctx, loadMs, call };
}
export function diskHost(facts = { probe: {} }, live = false) {
  return {
    measureText,
    now: () => performance.now(),
    readFile: (f, asText) => { try { return asText ? readFileSync(f, 'utf8') : readFileSync(f); } catch { return null; } },
    exists: f => existsSync(f),
    list: d => { try { return readdirSync(d); } catch { return null; } },
    imageSize: () => null,
    setTimeout: (fn, ms) => setTimeout(fn, ms).unref(), clearTimeout: id => clearTimeout(id),
    exec: (cmd, a) => {
      if (cmd.endsWith('ffprobe')) {
        const key = JSON.stringify(a);
        if (!(key in facts.probe)) {
          if (!live) return { error: `no recorded probe for ${a.at(-1)}` };
          try { facts.probe[key] = execFileSync('ffprobe', a, { encoding: 'utf8', maxBuffer: 1 << 24 }); } catch (e) { facts.probe[key] = { error: String(e.message).split('\n')[0] }; }
          facts.recorded = (facts.recorded ?? 0) + 1;
        } else facts.replayed = (facts.replayed ?? 0) + 1;
        const v = facts.probe[key];
        return typeof v === 'string' ? { stdout: v, stderr: '' } : v;
      }
      facts.ffmpeg = (facts.ffmpeg ?? 0) + 1;
      return { stdout: '', stderr: '' }; // it only makes files (pieces, the bleep tone, a leak's sound): nothing the logic reads back
    },
  };
}
export const goldenFiles = dir => ({
  ...Object.fromEntries(['inputs', 'stages', 'tl', 'mix', 'overlays'].map(k => [k, text(path.join(dir, `${k}.json`))])),
  catalog: existsSync(path.join(engine, 'assets/sfx-local/sfx.json')) ? text(path.join(engine, 'assets/sfx-local/sfx.json')) : '{}',
});

// --corpus: Skia's answers for every bundled face (and the system faces the genres name) on a fixed word list, at the sizes and spacings
// the genres use, for jsc-check measure (Core Text against Skia beyond the goldens' captions).
const FACES = [['TikTok Sans', '700'], ['League Gothic', '400'], ['Courier Prime', '400'], ['Courier Prime', '700'], ['IBM Plex Sans Condensed', '500'], ['IBM Plex Sans Condensed', '600'],
  ['Passion One', '700'], ['Passion One', '900'], ['Jost', '400'], ['Jost', '600'], ['Jost', '800'], ['Kaushan Script', '400'], ['Lilita One', '400'], ['Barlow Condensed', '600'], ['Barlow Condensed', '700'],
  ['Londrina Solid', '900'], ['Georgia', '400'], ['Passion One Black', '900']];
const WORDS = "Boy, if you don't get your Tuesday-night cymbal-hitting ass off the stage... office chairs at 11 pm! \"fine\" WAVE AVAVA To Ta fi fl ffi Ya Wo 2026 — it's 7:45 (no) [bleep] café naïve über déjà-vu 100% #1 @you THE END".split(' ');
if (process.argv.includes('--corpus')) {
  const out = [];
  for (const [family, weight] of FACES) for (const size of [38, 72, 92, 170]) for (const spacing of [0, 4]) for (let i = 0; i < WORDS.length; i++) {
    const str = WORDS.slice(i, i + 1 + (i % 4)).join(' ');
    out.push({ family, weight, size, spacing, italic: false, text: str, ...measureText(family, size, spacing, str, weight) });
  }
  writeFileSync(path.join(goldenDir, 'measures-fonts.json'), JSON.stringify(out));
  console.log(`${out.length} measures`);
  process.exit(0);
}
// --story: the skeleton story on a recap's and a roast's golden notes, the model a stand-in (check/story.js); writes <golden>/story-node.json.
if (process.argv.includes('--story')) {
  for (const [g, genre] of [['recap-dec1', 'recap'], ['roast-dec1', 'roast']]) {
    const { call } = load(diskHost());
    const r = await call('(i => rushesStoryCheck(i, ' + JSON.stringify(genre) + '))', text(path.join(goldenDir, g, 'inputs.json')));
    writeFileSync(path.join(goldenDir, g, 'story-node.json'), JSON.stringify(r, null, 1));
    console.log(`${g} ${genre}: path ${JSON.stringify(r.path)} calls ${r.calls.join(',')} issues ${JSON.stringify(r.issues)} beats ${r.beats.length} in ${r.ms} ms`);
  }
  process.exit(0);
}
if (import.meta.url === `file://${process.argv[1]}`) {
  const args = process.argv.slice(2), record = args.includes('--record'), only = args.filter(a => !a.startsWith('--'));
  const names = readdirSync(goldenDir).filter(g => statSync(path.join(goldenDir, g)).isDirectory() && existsSync(path.join(goldenDir, g, 'tl.json')) && (!only.length || only.includes(g))).sort();
  let bad = 0;
  const summary = [];
  for (const g of names) {
    const dir = path.join(goldenDir, g), factsFile = path.join(dir, 'facts.json');
    const facts = { probe: {}, ...(existsSync(factsFile) && !record ? json(factsFile) : {}) };
    const { call, loadMs } = load(diskHost(facts, true));
    const r = await call('rushesParity', goldenFiles(dir));
    if (facts.recorded) writeFileSync(factsFile, JSON.stringify({ probe: facts.probe, ...(facts.notes ? { notes: facts.notes } : {}) }, null, 1));
    const { tl, ...rep } = r;
    Object.assign(rep, { golden: g, loadMs: +loadMs.toFixed(1), probes: { replayed: facts.replayed ?? 0, recorded: facts.recorded ?? 0 }, ffmpeg_skipped: facts.ffmpeg ?? 0 });
    writeFileSync(path.join(dir, 'parity-node.json'), JSON.stringify({ ...rep, tl }, null, 1));
    summary.push(rep);
    bad += rep.failed.length;
    console.log(`${g}: ${rep.diffs} of ${rep.leaves} values differ (${Object.entries(rep.checks).map(([k, v]) => `${k} ${v.diffs}/${v.leaves}`).join(', ')}) | load ${rep.loadMs} ms, timeline ${rep.timelineMs} ms, renderPlan ${rep.renderPlanMs} ms, probes ${rep.probes.replayed} replayed + ${rep.probes.recorded} recorded`);
    for (const k of rep.failed) console.log(`  ${k}:`, JSON.stringify(rep.checks[k].first));
  }
  writeFileSync(path.join(goldenDir, 'parity-node.json'), JSON.stringify(summary, null, 1));
  if (!only.length) writeFileSync(path.join(goldenDir, 'measures.json'), JSON.stringify([...measured.values()])); // Skia's answers to every measure (private: caption words)
  console.log(bad ? `${bad} checks differ` : `all ${names.length} goldens equal`);
  process.exitCode = bad ? 1 : 0;
}
