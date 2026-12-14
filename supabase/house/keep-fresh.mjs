// Keeps the house players' pictures in step with the live shots table (Konrad edits the words in Studio). Run every
// hour on Konrad's Mac by launchd (the image tool is Codex on his ChatGPT login, so it only runs there):
//   - a coming day's words changed and stayed changed for an hour (or it is past 10 pm New York and the day is
//     tomorrow): the old pictures for that shot leave the server and the disk and new ones are made;
//   - pictures missing for the next AHEAD days are made;
//   - everything new is judged and filed by seed-house.mjs.
// Today is never touched: its entries are already on the board.
//   node --env-file=engine/.env supabase/house/keep-fresh.mjs [--plan]     --plan says what it would do, changes nothing
// Nobody looks at these pictures before they are filed: the prompt asks for no people and the contest judge refuses
// faces and unsafe pictures (docs/licensing/assets.md).
// ponytail: a picture the judge refuses stays on disk and is judged again every run (a seventh of a cent each);
// delete it by hand, or make the seeder drop refusals if it ever adds up.
import { readFileSync, writeFileSync, readdirSync, existsSync, rmSync, mkdtempSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { SHOTS as FILE } from '../../mobile/src/lib/shots-list.ts';

const AHEAD = 3; // days after today kept filled
const WAIT = 3600e3; // a change must hold this long, so an edit in progress is not drawn six times
const PLACEHOLDER = /^\s*$|idk|tbd|todo/i; // words still to be decided: nothing is made or thrown away for them
const here = import.meta.dirname;
const photos = join(here, 'photos');
const stateFile = join(photos, '.made.json');
const plan = process.argv.includes('--plan');
const { SUPABASE_URL: url, SUPABASE_SERVICE_ROLE_KEY: key } = process.env;
if (!url || !key) throw new Error('Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY.');
const api = async (method, path) => {
  const r = await fetch(`${url}/rest/v1/${path}`, { method, headers: { apikey: key, Authorization: `Bearer ${key}` } });
  if (!r.ok) throw new Error(`${method} ${path}: ${r.status} ${await r.text()}`);
  return method === 'GET' ? r.json() : null;
};

const live = await api('GET', 'shots?select=n,thing,place,moment&order=n');
const words = (n) => { const r = live.find((x) => x.n === n); return [r.thing, r.place, r.moment]; };
// The server's day and row: private.contest_day() and private.shot_n().
const ny = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/New_York' }));
const today = Math.round((Date.UTC(ny.getFullYear(), ny.getMonth(), ny.getDate()) - Date.UTC(2026, 0, 1)) / 864e5);
const rows = Array.from({ length: AHEAD }, (_, k) => (today + 1 + k) % live.length);

const onDisk = (n, slot) => (existsSync(photos) ? readdirSync(photos) : [])
  .filter((d) => !d.startsWith('.')).map((d) => join(photos, d, `${n}-${slot}.jpg`)).filter(existsSync);
// made: the words each row's pictures were drawn for. seen: a change waiting out its hour.
const state = existsSync(stateFile) ? JSON.parse(readFileSync(stateFile, 'utf8')) : { made: {}, seen: {} };
const now = Date.now();

for (const [k, n] of rows.entries()) {
  for (const [slot, w] of words(n).entries()) {
    const id = `${n}-${slot}`;
    if (PLACEHOLDER.test(w)) continue;
    // Pictures from before this file kept a record were drawn from the app's own list.
    state.made[id] ??= onDisk(n, slot).length ? FILE.find((d) => d.n === n)?.shots[slot].words ?? w : w;
    if (state.made[id] === w) { delete state.seen[id]; continue; }
    if (state.seen[id]?.words !== w) state.seen[id] = { words: w, at: now };
    const due = now - state.seen[id].at >= WAIT || (k === 0 && ny.getHours() >= 22);
    console.log(`row ${n} slot ${slot}: "${state.made[id]}" is now "${w}", ${due ? 'remaking' : 'waiting for it to hold an hour'}.`);
    if (!due || plan) continue;
    await api('DELETE', `house_photos?n=eq.${n}&slot=eq.${slot}`);
    for (const f of onDisk(n, slot)) rmSync(f);
    state.made[id] = w;
    delete state.seen[id];
  }
}
if (plan) process.exit(0);
writeFileSync(stateFile, JSON.stringify(state, null, 1));

// The live words, in the app list's shape; a placeholder goes in empty and make-pictures leaves it alone.
const list = join(mkdtempSync(join(tmpdir(), 'shots-')), 'shots.json');
writeFileSync(list, JSON.stringify(rows.map((n) => ({ n, shots: words(n).map((w) => ({ words: PLACEHOLDER.test(w) ? '' : w })) }))));
const run = (file, args = []) => spawnSync(process.execPath, [join(here, file), ...args], { stdio: 'inherit', env: { ...process.env, HOUSE_SHOTS: list } });
for (const n of rows) run('make-pictures.mjs', [String(n), String(n)]);
run('../seed-house.mjs');
