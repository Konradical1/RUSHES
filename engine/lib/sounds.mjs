// Where a reel's music and a genre's own sounds come from (rushes.mjs uses both).
import path from 'node:path';
import { createHash } from 'node:crypto';

// A style's bed in assets/music/beds.json is one track or a list. From a list each roll gets one track (the same roll keeps it),
// and a track marked rare comes up for about one roll in ten. A track whose file is missing is skipped: assets/music/local/
// is not in git (tools/get-music.sh fetches it). has(file) says whether a file is there.
export function pickBed(beds, roll, has = () => true) {
  const all = [beds ?? []].flat().filter(b => has(b.file));
  const h = createHash('sha1').update(roll).digest().readUInt32BE(0), usual = all.filter(x => !x.rare), rare = all.filter(x => x.rare);
  const k = Math.floor(h / 10); // the last digit says rare or not, the rest which track: from the same digits, rare rolls left some tracks short
  return rare.length && (h % 10 === 0 || !usual.length) ? rare[k % rare.length] : usual[k % usual.length];
}

// A genre's sound is a recording, { file } in assets/sfx/<genre id>/ (committed with its credits), or a lavfi recipe, { synth, secs },
// made on first use into assets/genres/<genre id>/<name>-<recipe hash>.wav (not committed; made again when the recipe changes).
export const soundFile = (root, genre, name, e) => (e.file
  ? path.join(root, 'assets', 'sfx', genre, e.file)
  : path.join(root, 'assets', 'genres', genre, `${name}-${createHash('sha1').update(`${e.synth}|${e.secs ?? 2}`).digest('hex').slice(0, 8)}.wav`));
