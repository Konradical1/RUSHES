// node build.mjs: the engine's decision logic (engine/lib, unchanged) as ONE classic script for JavaScriptCore, dist/engine.bundle.js,
// which defines the global RushesEngine (entry.mjs; README.md). Node built-ins and native packages are swapped for shims/ (shims/README in
// README.md); three things are rewritten as the files are read, never on disk:
//   import.meta.url        -> __rushes_url('lib/<file>'), a file: URL under globalThis.RUSHES_ROOT (shims/root.mjs)
//   styles.mjs's genre list -> static imports of every lib/genres/*.mjs (it reads the folder and awaits import() at the top)
//   ingest.mjs's SOURCE     -> '' (a top-level await hashing ingest's own source files for its cache tag; ingest never runs on the phone)
// The genres' knobs (lib/genres/*.json) and the fonts folder's file names are embedded (shims/fs.mjs reads them).
import { build } from 'esbuild';
import { readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = path.dirname(fileURLToPath(import.meta.url));
const engine = path.resolve(here, '../../../engine'), lib = path.join(engine, 'lib'), shim = f => path.join(here, 'shims', f);
const ALIAS = {
  'node:path': 'path.mjs', path: 'path.mjs', 'node:url': 'url.mjs', 'node:fs': 'fs.mjs', fs: 'fs.mjs', 'node:fs/promises': 'fs-promises.mjs',
  'node:crypto': 'crypto.mjs', 'node:child_process': 'child_process.mjs', 'node:worker_threads': 'worker_threads.mjs', 'node:util': 'util.mjs',
  'node:os': 'os.mjs', '@napi-rs/canvas': 'canvas.mjs', '@anthropic-ai/sdk': 'stub.mjs', exifr: 'stub.mjs', 'kokoro-js': 'stub.mjs',
};
const GENRES = readdirSync(path.join(lib, 'genres')).filter(f => f.endsWith('.mjs')).map(f => f.slice(0, -4)).sort();
const embedded = {
  files: Object.fromEntries(readdirSync(path.join(lib, 'genres')).filter(f => f.endsWith('.json')).map(f => [`lib/genres/${f}`, readFileSync(path.join(lib, 'genres', f), 'utf8')])),
  dirs: { 'assets/fonts': readdirSync(path.join(engine, 'assets/fonts')).sort(), 'lib/genres': readdirSync(path.join(lib, 'genres')).sort() },
  exists: readdirSync(path.join(engine, 'assets/fonts')).map(f => `assets/fonts/${f}`),
};

// Width tables (README, "Fonts"): the faces whose widths Core Text does not give as Skia did on the Mac (jsc-check measure, 2026-12-09:
// Londrina Solid's kerning up to 1.5 %, Jost's 600 instance up to 0.7 px). Skia's own advances and pair kerning at 1000 px, for printable
// ASCII and Latin-1 and the usual quotes and dashes; the canvas shim measures these faces from them (within 0.005 px of Skia).
const METRIC_FACES = [['Londrina Solid', '900'], ['Jost', '600']];
const CHARS = [...new Set([...Array.from({ length: 95 }, (_, i) => String.fromCharCode(32 + i)), ...Array.from({ length: 96 }, (_, i) => String.fromCharCode(0xa0 + i)), ...'‘’“”—–…€•'])];
{
  const { createCanvas, GlobalFonts } = createRequire(path.join(engine, 'package.json'))('@napi-rs/canvas');
  const dir = path.join(engine, 'assets/fonts');
  for (const f of readdirSync(dir).sort()) if (f.endsWith('.ttf')) GlobalFonts.registerFromPath(path.join(dir, f)); // as lib/text.mjs: the family's last file draws
  embedded.metrics = Object.fromEntries(METRIC_FACES.map(([family, weight]) => {
    const c = createCanvas(8, 8).getContext('2d');
    c.font = `${weight} 1000px "${family}", "Helvetica Neue", Arial, sans-serif`;
    const m = s => c.measureText(s).width, adv = Object.fromEntries(CHARS.map(ch => [ch, +m(ch).toFixed(4)])), kern = {};
    for (const a of CHARS) for (const b of CHARS) { const k = m(a + b) - m(a) - m(b); if (Math.abs(k) > 0.0005) kern[a + b] = +k.toFixed(4); }
    return [`${family}|${weight}`, { adv, kern }];
  }));
}

const rewrite = (file, src) => {
  const rel = path.relative(engine, file);
  if (rel === 'lib/styles.mjs') {
    const from = src.indexOf('const found = readdirSync(');
    if (from < 0) throw new Error('styles.mjs changed: build.mjs no longer finds its genre list');
    src = `${GENRES.map((id, i) => `import __genre${i} from './genres/${id}.mjs';`).join('\n')}\n${src.slice(0, from)}`
      + `const found = ${JSON.stringify(GENRES)};\nconst GENRES = [...ORDER.filter(id => found.includes(id)), ...found.filter(id => !ORDER.includes(id))];\n`
      + `const __genres = { ${GENRES.map((id, i) => `${JSON.stringify(id)}: __genre${i}`).join(', ')} };\nexport const styles = Object.fromEntries(GENRES.map(id => [id, __genres[id]]));\n`;
  }
  if (rel === 'lib/ingest.mjs') {
    const re = /^const SOURCE = .*$/m;
    if (!re.test(src)) throw new Error('ingest.mjs changed: build.mjs no longer finds SOURCE');
    src = src.replace(re, "const SOURCE = ''; // build.mjs: ingest's cache tag is the Mac's");
  }
  return src.replaceAll('import.meta.url', `__rushes_url(${JSON.stringify(rel)})`);
};

const plugin = {
  name: 'rushes',
  setup(b) {
    b.onResolve({ filter: /.*/ }, a => (ALIAS[a.path] ? { path: shim(ALIAS[a.path]) } : a.path === 'rushes:embedded' ? { path: 'embedded', namespace: 'rushes' } : undefined));
    b.onLoad({ filter: /.*/, namespace: 'rushes' }, () => ({ contents: `export default ${JSON.stringify(embedded)};`, loader: 'js' }));
    b.onLoad({ filter: /[\\/]engine[\\/]lib[\\/].*\.mjs$/ }, a => ({ contents: rewrite(a.path, readFileSync(a.path, 'utf8')), loader: 'js', resolveDir: path.dirname(a.path) }));
  },
};

const t0 = performance.now();
const out = path.join(here, 'dist', 'engine.bundle.js');
const r = await build({
  entryPoints: [path.join(here, 'entry.mjs')], bundle: true, format: 'iife', globalName: 'RushesEngine', platform: 'neutral', target: 'es2022',
  mainFields: ['module', 'main'], conditions: ['import', 'default'], nodePaths: [path.join(engine, 'node_modules')],
  inject: [shim('inject.mjs')], banner: { js: readFileSync(shim('globals.js'), 'utf8') }, plugins: [plugin], outfile: out,
  legalComments: 'none', tsconfigRaw: {}, metafile: true, logLevel: 'warning', charset: 'utf8',
});
const inputs = Object.keys(r.metafile.inputs);
writeFileSync(path.join(here, 'dist', 'files.json'), JSON.stringify({ engine: inputs.filter(f => f.includes('engine/lib/')).map(f => f.slice(f.indexOf('engine/lib/'))).sort(), packages: [...new Set(inputs.filter(f => f.includes('node_modules/')).map(f => f.split('node_modules/').pop().split('/').slice(0, f.includes('node_modules/@') ? 2 : 1).join('/')))].sort() }, null, 2));
console.log(`${path.relative(process.cwd(), out)}: ${(statSync(out).size / 1024).toFixed(0)} KB from ${inputs.filter(f => f.includes('engine/lib/')).length} engine files in ${Math.round(performance.now() - t0)} ms`);
