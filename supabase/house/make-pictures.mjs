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
    if (process.env.HOUSE_ONLY && !process.env.HOUSE_ONLY.split(',').includes(p.username)) return;
    const slots = [0, 1, 2].filter((s) => (day.n === LAUNCH || s !== (i + day.n) % 3) && !existsSync(file(p, day.n, s)) && day.shots[s].words);
    if (slots.length) jobs.push({ p, n: day.n, shots: slots.map((slot) => ({ slot, words: day.shots[slot].words })) });
  });
}
const wanted = jobs.reduce((sum, j) => sum + j.shots.length, 0);
for (const j of jobs) console.log(`${j.p.username} ${j.n}: ${j.shots.map((s) => `${s.slot} "${s.words}"`).join(', ')}`);
console.log(`${wanted} pictures missing.`);
if (process.argv.includes('--plan') || !wanted) process.exit(0);

// Konrad, 2026-12-17: the pictures "look way too AI", they should look "shot on an iPhone", less "wildly creative",
// more "simple and basic". Real entries that day were the first literal thing near the player, shot carelessly in
// whatever light there was (a ceiling fan, the sky through a windshield, a closet); ours were staged gags in pretty
// light (four squirrels carrying bagels). So the prompt asks for the dull obvious answer and a forgettable snapshot.
// Each thread answers alone: what keeps twelve players apart is where each one is (look in players.json), and
// HOUSE_AVOID names ideas already taken. HOUSE_ONLY=name,name makes only those players' pictures.
const ask = (p, shots) => `Generate images with your image generation tool (no code, no files): make exactly ${shots.length} separate image${shots.length > 1 ? 's' : ''}, one image generation call each, in exactly this order (never a grid or collage).

Each is an ordinary photo from a real person's iPhone camera roll, taken today for a daily photo game: everyone gets the same few words and takes a quick picture of whatever near them fits. This person is not a photographer and did not try: they looked around, saw the first plain thing that fits the words, held up the phone and tapped once.

What it shows: the obvious, literal answer, found where this person already is. One ordinary thing or view, exactly as it was. Nothing arranged, posed or set up for the picture: no props, no visual joke, no lucky coincidence, no little story, no animal doing something. If the idea would make anyone say "clever" or "cute", pick a duller one. The place is lived in and not tidied: cables, bags, a jacket on a chair, cups, clutter at the edges.

How it looks: straight out of the iPhone's main wide camera, handheld, untouched. Everything in focus from front to back: no blurred background, no macro, no depth-of-field effect. Only the light that is there: flat grey daylight from a window, ceiling lights, a lamp, a screen. Never golden hour, sunbeams, long pretty shadows, rim light or glow. The framing is careless: a little tilted, the subject off-centre, small or partly cut off, too much ceiling, floor or dashboard. The small faults phones make: a blown-out window or bulb, noise in a dim room, a little motion blur, a smudge of lens flare. Dull, true colours; no grading, no vignette, no film look. It should be a forgettable snapshot: a beautiful, striking or well-composed picture is a miss.

Where: an ordinary US suburb in December: bedrooms, living rooms, kitchens, basements, cars, school classrooms and hallways, parking lots, driveways, strip-mall food places; bare trees, grey sky, old snow or none.${process.env.HOUSE_AVOID ? ` Already taken, do none of these: ${process.env.HOUSE_AVOID}.` : ''}

Strictly NO people anywhere: no faces, no hands, no feet, no bodies, no silhouettes or reflections of people, no photos, posters or screens showing people, no faces on objects (no dolls, figurines, masks, smiley faces). A pet may be in the picture only if it is just lying or sitting there; no wild animals. No readable text, letters or numbers, no logos or brand names.

Portrait 2:3 (1024x1536).

Where this person is and how they hold the phone, the same for all of them: ${p.look}.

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
