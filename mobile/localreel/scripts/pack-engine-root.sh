#!/bin/sh
# Packs the folder the phone's engine treats as engine/ (EngineRoot, README.md "Contracts"): assets-local/engine-root (gitignored: licensed
# music, effects and leaks). Mac only: it uses node and the engine's own code, which runs ffmpeg to make the sounds the phone cannot make.
#
#   assets/music/          beds.json + the committed single-file beds (.m4a) and their CREDITS.md   (engine tree)
#   assets/sfx/            the genres' committed recordings + CREDITS.md                              (engine tree)
#   assets/music-local/    the licensed stem stacks (<Stack>/<role>.wav)                              (main checkout, licensed)
#   assets/sfx-local/      the licensed effects, sfx.json, message sounds, rings, risers              (main checkout, licensed)
#   assets/leaks-local/    the licensed light leaks + manifest.json                                   (main checkout, licensed)
#   assets/genres/<g>/     every genre's synth sounds, rendered from their lavfi recipes (rushes.mjs) (made here)
#   cache/bleep-3.wav      the 1 kHz bleep (censor.mjs bleepFile)                                    (made here)
#   cache/sfx-levels.json  every effect's {lufs, peak} by sha1 of its bytes (sounds.mjs fxLevels)     (measured here)
#   cache/stack-levels.json  every stem stack's {gain, lufs} (sounds.mjs stemBed)                     (measured here)
#
# Left out: characters-local (cast genres; no licence row yet), fonts (ReelSprites bundles them), models, sfx-local/_source.mp4, leaks backups.
set -eu
here=$(cd "$(dirname "$0")/.." && pwd)
engine=$(cd "$here/../../engine" && pwd)
licensed=${RUSHES_ASSETS:-$HOME/Desktop/RUSHES/engine/assets}
out="$here/assets-local/engine-root"
mkdir -p "$out/assets" "$out/cache"

rsync -a --delete "$engine/assets/music/" "$out/assets/music/"
rsync -a --delete "$engine/assets/sfx/" "$out/assets/sfx/"
for d in music-local sfx-local leaks-local; do
  [ -d "$licensed/$d" ] || { echo "missing $licensed/$d (licensed assets): skipped"; continue; }
  rsync -aL --delete --exclude '_*' --exclude 'backups' "$licensed/$d/" "$out/assets/$d/"
done
[ -f "$engine/cache/sfx-levels.json" ] && cp "$engine/cache/sfx-levels.json" "$out/cache/sfx-levels.json"

PACK_ROOT="$out" ENGINE="$engine" node --input-type=module <<'EOF'
import path from 'node:path';
import { existsSync, readdirSync, mkdirSync, renameSync, writeFileSync } from 'node:fs';
const { PACK_ROOT: out, ENGINE: engine } = process.env;
const lib = f => import(path.join(engine, 'lib', f));
const { styles } = await lib('styles.mjs');
const { soundFile, fxLevels, stemBed } = await lib('sounds.mjs');
const { ffmpeg } = await lib('ff.mjs');
const made = [];

// The bleep, as censor.mjs bleepFile makes it.
const bleep = path.join(out, 'cache', 'bleep-3.wav');
if (!existsSync(bleep)) await ffmpeg(['-f', 'lavfi', '-i', 'sine=frequency=1000:sample_rate=48000:duration=2,volume=1.4,afade=t=in:d=0.01,afade=t=out:st=1.980:d=0.02', '-ac', '2', bleep]);
made.push('cache/bleep-3.wav');

// Every genre's synth sounds, as rushes.mjs makes them on first use.
const synth = [];
for (const [id, style] of Object.entries(styles)) for (const [n, e] of Object.entries(style.sounds ?? {})) {
  if (!e.synth) continue;
  const file = soundFile(out, id, n, e);
  if (!existsSync(file)) { mkdirSync(path.dirname(file), { recursive: true }); const part = file.replace(/\.wav$/, '.part.wav'); await ffmpeg(['-f', 'lavfi', '-i', e.synth, '-t', String(e.secs ?? 2), '-ar', '48000', '-ac', '2', part]); renameSync(part, file); }
  synth.push(file); made.push(path.relative(out, file));
}

// Each stem stack's gain to -16 LUFS (stemBed), so the phone never measures a whole stack.
const stacks = {}, ml = path.join(out, 'assets', 'music-local');
for (const s of existsSync(ml) ? readdirSync(ml, { withFileTypes: true }).filter(d => d.isDirectory()).map(d => d.name).sort() : []) {
  const { gain } = await stemBed({ stems: s }, path.join(ml, s));
  stacks[s] = { gain, lufs: +(-16 - 20 * Math.log10(gain)).toFixed(2) };
}
writeFileSync(path.join(out, 'cache', 'stack-levels.json'), JSON.stringify(stacks, null, 1));
made.push(`cache/stack-levels.json (${Object.keys(stacks).length} stacks)`);

// Every effect's level (fxLevels), so the phone measures only the leak sounds it cuts.
const sounds = dir => (existsSync(dir) ? readdirSync(dir, { recursive: true }).filter(f => /\.(wav|mp3|m4a)$/i.test(f)).map(f => path.join(dir, f)) : []);
const fx = [...sounds(path.join(out, 'assets', 'sfx-local')), ...sounds(path.join(out, 'assets', 'sfx')), ...synth, bleep];
const levels = await fxLevels(fx, path.join(out, 'cache', 'sfx-levels.json'));
made.push(`cache/sfx-levels.json (${[...levels.values()].filter(Boolean).length}/${fx.length} effects measured)`);
console.log('made:\n  ' + made.join('\n  '));
EOF
du -sh "$out" "$out"/assets/* "$out/cache" | sed "s|$out/||"
