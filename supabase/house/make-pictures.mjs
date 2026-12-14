// Makes the house players' pictures with Codex's image tool (Konrad's ChatGPT plan, no API cost) and saves them as
// 1280 px JPEGs in photos/{username}/{n}-{slot}.jpg for seed-house.mjs. Only missing ones are made, so a run picks
// up where the last one stopped. The prompt below is the licensing record (docs/licensing/assets.md): no people, no
// text, no logos, nobody's style. Look at every new picture before seeding, and delete any that misses; it is made
// again next run.
//   node supabase/house/make-pictures.mjs [first] [last] [--plan]   rows of the shot list, default 13 19 (the first
//   week out); --plan lists what is missing and makes nothing
// ponytail: on launch day (row 13) every player enters all three shots, after that each sits a different one out,
// so a day is 12 pictures, not 18: the plan's image limit ran out after about 35 on 2026-12-09. All three for
// everyone if the boards look thin.
import { readFileSync, readdirSync, statSync, existsSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { spawn, execFileSync } from 'node:child_process';
import { join } from 'node:path';
import { homedir, tmpdir } from 'node:os';
import { SHOTS as LIST } from '../../mobile/src/lib/shots-list.ts';

// keep-fresh.mjs hands over the live words (HOUSE_SHOTS, a JSON file in the list's shape); empty words are skipped.
const SHOTS = process.env.HOUSE_SHOTS ? JSON.parse(readFileSync(process.env.HOUSE_SHOTS, 'utf8')) : LIST;

const LAUNCH = 13;
const KINDS = ['a thing', 'a place', 'a moment'];
const here = import.meta.dirname;
const players = JSON.parse(readFileSync(join(here, 'players.json'), 'utf8'));
const [first = 13, last = 19] = process.argv.slice(2).filter((a) => !a.startsWith('--')).map(Number);
const file = (p, n, slot) => join(here, 'photos', p.username, `${n}-${slot}.jpg`);

// One Codex thread per player and row, first rows first.
const jobs = [];
for (const day of SHOTS.filter((d) => d.n >= first && d.n <= last)) {
  players.forEach((p, i) => {
    const slots = [0, 1, 2].filter((s) => (day.n === LAUNCH || s !== (i + day.n) % 3) && !existsSync(file(p, day.n, s)) && day.shots[s].words);
    if (slots.length) jobs.push({ p, n: day.n, shots: slots.map((slot) => ({ slot, words: day.shots[slot].words })) });
  });
}
const wanted = jobs.reduce((sum, j) => sum + j.shots.length, 0);
for (const j of jobs) console.log(`${j.p.username} ${j.n}: ${j.shots.map((s) => `${s.slot} "${s.words}"`).join(', ')}`);
console.log(`${wanted} pictures missing.`);
if (process.argv.includes('--plan') || !wanted) process.exit(0);

// Each thread answers alone, so twelve players landed on the same two ideas (paw prints, a mailbox, 2026-12-13):
// the player's number pushes each past the first ideas, and HOUSE_AVOID names ideas already taken.
const ask = (p, shots) => `Generate images with your image generation tool (no code, no files): make exactly ${shots.length} separate image${shots.length > 1 ? 's' : ''}, one image generation call each, in exactly this order (never a grid or collage).

Each is a photo someone took today on their iPhone for a daily photo game: everyone gets the same few words and shoots their own answer. It must look like a real camera-roll photo, not stock photography and not a render: natural light, true colours, normal phone sharpness and a little imperfection, an ordinary US home, street, office or school in December. Answer the words in a fresh, specific, slightly funny or clever way, the way a creative friend would, not the most obvious literal picture. ${players.length} friends answer the same words and you are number ${players.indexOf(p) + 1}: skip the first ${players.indexOf(p) + 2} ideas that come to mind, the others took them, and shoot the next one.${process.env.HOUSE_AVOID ? ` Already taken, do none of these: ${process.env.HOUSE_AVOID}.` : ''}

Strictly NO people anywhere: no faces, no hands, no feet, no bodies, no silhouettes or reflections of people, no photos, posters or screens showing people, no faces on objects (no dolls, figurines, masks, smiley faces). Animals are fine. No readable text, letters or numbers, no logos or brand names.

Portrait 2:3 (1024x1536). Each one in a different setting from the others.

The photographer's eye, the same for all of them: ${p.look}.

${shots.map((s, i) => `${i + 1}. ${KINDS[s.slot]}: "${s.words}"`).join('\n')}
Then reply with one short line.`;

let made = 0;
let spent = false; // the plan's image limit: stop starting threads
function make({ p, n, shots }) {
  return new Promise((done) => {
    const cwd = mkdtempSync(join(tmpdir(), 'house-'));
    const c = spawn('codex', ['exec', '--skip-git-repo-check', '-s', 'read-only', '--json', '--', ask(p, shots)], { cwd, stdio: ['ignore', 'pipe', 'pipe'] }); // codex exec waits on an open stdin
    let out = '';
    c.stdout.on('data', (d) => (out += d));
    c.on('close', () => {
      rmSync(cwd, { recursive: true, force: true });
      if (/usage limit/i.test(out)) spent = true;
      const tid = /"thread_id":"([^"]+)"/.exec(out)?.[1];
      const dir = join(homedir(), '.codex/generated_images', tid ?? '-');
      const pngs = existsSync(dir)
        ? readdirSync(dir).filter((f) => f.endsWith('.png')).map((f) => join(dir, f)).sort((a, b) => statSync(a).mtimeMs - statSync(b).mtimeMs)
        : [];
      // The tool runs one call after another, so the files come in the order asked; a thread cut short keeps the
      // ones it finished.
      mkdirSync(join(here, 'photos', p.username), { recursive: true });
      pngs.slice(0, shots.length).forEach((png, i) => {
        execFileSync('sips', ['-s', 'format', 'jpeg', '-s', 'formatOptions', '82', '-Z', '1280', png, '--out', file(p, n, shots[i].slot)], { stdio: 'ignore' });
        made += 1;
        console.log(`made ${p.username}/${n}-${shots[i].slot}.jpg  ${shots[i].words}`);
      });
      if (pngs.length < shots.length) console.error(`${p.username} ${n}: ${pngs.length} of ${shots.length} (thread ${tid ?? 'none'})`);
      done();
    });
  });
}

let next = 0;
const worker = async () => { while (next < jobs.length && !spent) await make(jobs[next++]); };
await Promise.all(Array.from({ length: 6 }, worker));
console.log(`made ${made} of ${wanted}.${spent ? ' The ChatGPT plan hit its usage limit: run again once it resets.' : ''}`);
