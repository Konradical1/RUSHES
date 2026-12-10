#!/usr/bin/env node
// RUSHES Studio: a local page to judge every genre on a few fixed rolls, write feedback on each reel, change a genre's knobs and make it
// again, then hand all of it to a new Claude Code session that fixes the engine.
//
//   node studio/server.mjs        (from engine/), then open http://127.0.0.1:4747
//
// Its data stays on this Mac in studio-local/ (never committed): rolls.json (made from rolls.seed.json the first time), one
// runs/<genre>/<roll>/<run>/run.json per make, and handoffs/. A make is the plain engine (`node rushes.mjs make ...`), so its reel, report,
// plan and timeline land in out/ and its work folder in work/, as for any make. Each make is paid for: the page shows an estimate first.
import http from 'node:http';
import path from 'node:path';
import readline from 'node:readline';
import { spawn, execFile, execFileSync } from 'node:child_process';
import { createReadStream, existsSync, readFileSync, statSync } from 'node:fs';
import { mkdir, readFile, writeFile, readdir, rm } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import * as testers from './testers.mjs';
import { rowOf } from './speed.mjs';
import * as growth from './growth.mjs';

const ENGINE = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// STUDIO_LOCAL: another data folder, to try the page's writes on a copy of the runs while the real Studio keeps running on 4747.
const LOCAL = process.env.STUDIO_LOCAL ? path.resolve(process.env.STUDIO_LOCAL) : path.join(ENGINE, 'studio-local'), RUNS = path.join(LOCAL, 'runs'), HANDOFFS = path.join(LOCAL, 'handoffs');
const ROLLS = path.join(LOCAL, 'rolls.json'), SEED = path.join(LOCAL, 'rolls.seed.json'), LAST = path.join(HANDOFFS, 'last.json');
const TESTERS = path.join(LOCAL, 'testers'), KEPT = path.join(LOCAL, 'kept');
const OUT = path.join(ENGINE, 'out'), GENRES = path.join(ENGINE, 'lib', 'genres'), SC = path.join(ENGINE, 'studio', 'sharedcut.mjs');
const PORT = Number(process.env.STUDIO_PORT) || 4747, AT_ONCE = 2, CONFIRM_OVER = 2; // two makes at a time; a regenerate estimated over $2 needs a confirm

// ---- the pure parts (studio/test.mjs) ----

// The contest's day, YYYY-MM-DD: New York's date, as the server's private.contest_day and the phone's lib/contest.ts contestDay.
export const contestDay = (now = new Date()) => now.toLocaleDateString('en-CA', { timeZone: 'America/New_York' });
// Which of `count` days of shots the contest day is: the server's private.shot_n (mobile/src/lib/shots.ts dayIndex). Today's is live and locked.
// ponytail: New York's day only; a phone's reel shots may follow its own date a few hours either side, so lock that row too if it ever matters.
export const shotToday = (count, now = new Date()) => { const [y, m, d] = contestDay(now).split('-').map(Number), n = Math.round((Date.UTC(y, m - 1, d) - Date.UTC(2026, 0, 1)) / 864e5); return ((n % count) + count) % count; };
// The three columns of public.shots, in slot order. `person` stays on the table for build 7; Studio no longer shows it.
const SHOT_KINDS = ['thing', 'place', 'moment'];
// The list on the server, else (no `shots` table yet) the one the app ships with, shown but not changeable.
async function shotRows(db) {
  try { return { live: true, rows: await db('shots', 'select=*&order=n') }; } catch (e) {
    if (!/\b404\b/.test(e.message)) throw e;
    const { SHOTS } = await import(pathToFileURL(path.join(ENGINE, '..', 'mobile', 'src', 'lib', 'shots-list.ts')).href);
    return { live: false, rows: SHOTS.map(d => ({ n: d.n, ...Object.fromEntries(SHOT_KINDS.flatMap((k, i) => [[k, d.shots[i].words], [`${k}_rule`, d.shots[i].rule]])) })) };
  }
}

// The engine's files for one make: out/<name>-<genre>-<sub>.mp4 beside its .json report, .plan.json and .timeline.json.
export function matchOutputs(files, prefix) {
  const pick = re => files.find(f => f.startsWith(prefix) && re.test(f.slice(prefix.length))) ?? null;
  return { mp4: pick(/^[\w-]+\.mp4$/), report: pick(/^[\w-]+\.json$/), plan: pick(/^[\w-]+\.plan\.json$/), timeline: pick(/^[\w-]+\.timeline\.json$/) };
}

// What changed between two snapshots of every genre's knobs ({ genre: knobs }), key by key ("voice.fish.id"). Arrays compare whole.
const flat = (o, pre) => o && typeof o === 'object' && !Array.isArray(o) ? Object.entries(o).flatMap(([k, v]) => flat(v, pre ? `${pre}.${k}` : k)) : [[pre, o]];
export function diffKnobs(before, after) {
  const out = [], keys = o => Object.keys(o ?? {});
  for (const genre of new Set([...keys(before), ...keys(after)])) {
    const a = Object.fromEntries(flat(before[genre] ?? {}, '')), b = Object.fromEntries(flat(after[genre] ?? {}, ''));
    for (const key of new Set([...keys(a), ...keys(b)])) if (JSON.stringify(a[key]) !== JSON.stringify(b[key])) out.push({ genre, key, before: a[key], after: b[key] });
  }
  return out;
}

// What n makes of a genre will cost: the average of its past paid reports, or 12 cents a make when it has none.
export function estimate(usds, n = 1) {
  const each = usds.length ? usds.reduce((a, b) => a + b, 0) / usds.length : 0.12;
  return { each: +each.toFixed(4), total: +(each * n).toFixed(4), from: usds.length };
}

// Same keys and the same kind of value as the file has now, so the page can never hand the engine a string where it reads a number.
export const sameShape = (a, b) => Array.isArray(a) ? Array.isArray(b) && a.length === b.length && a.every((x, i) => sameShape(x, b[i]))
  : a && typeof a === 'object' ? !!b && typeof b === 'object' && !Array.isArray(b) && Object.keys(a).length === Object.keys(b).length && Object.keys(a).every(k => Object.hasOwn(b, k) && sameShape(a[k], b[k]))
  : typeof a === typeof b && (a === null) === (b === null);

// Every run.json under runs/<genre>/<roll>/<run>/.
export async function findRuns(root) {
  const dirs = async d => (await readdir(d, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => path.join(d, e.name));
  const found = [];
  for (const g of await dirs(root)) for (const r of await dirs(g)) for (const run of await dirs(r)) {
    try { found.push(JSON.parse(await readFile(path.join(run, 'run.json'), 'utf8'))); } catch { /* a folder without a whole run.json is not a run */ }
  }
  return found;
}

// 2026-12-08, Konrad: "highlight the reels that have been regenerated after feedback ... to see if it actually did improve it".
// What a new make of one genre on one roll answers: the feedback on the cell's newest done reel, else the feedback Claude marked handled
// on it, else, when that reel itself answers a note and he has neither watched it nor written on it, the same note (Claude's next round
// of remakes). A failed or unfinished make is skipped: it has no reel to leave feedback on.
export function answersTo(cell) {
  const last = [...cell].sort((a, b) => b.created.localeCompare(a.created)).find(r => r.status === 'done');
  const f = last?.feedback?.text?.trim() || last?.feedback?.rating ? last.feedback : last?.handled;
  // No note at all: a remake is still marked, with nothing to quote (Konrad 2026-12-08: "they should be highlighted regardless").
  if (!f) return last?.after?.text || last?.after?.rating ? (last.watched ? { run: last.id, text: '', rating: null, at: null } : last.after) : last ? { run: last.id, text: '', rating: null, at: null } : null;
  return { run: last.id, text: f.text?.trim() ?? '', rating: f.rating ?? null, at: f.updated ?? null };
}

// Spoken by the free local voice although the knobs it was made with name a Fish voice: Fish failed or had no key (2026-12-08, a roast
// reel in the wrong voice confused Konrad).
export const fellBack = (knobs, narrator) => /^kokoro\b/.test(narrator ?? '') && !!knobs?.voice?.fish?.id;

// ---- the server ----

const runs = new Map(); // id -> run, as in its run.json
let styles = {}, beds = {}, rolls = [];
const now = () => new Date().toISOString();
const knobsOf = id => { try { return JSON.parse(readFileSync(path.join(GENRES, `${id}.json`), 'utf8')); } catch { return {}; } };
const dirOf = run => path.join(RUNS, run.genre, run.roll, run.id);
const rollOf = run => rolls.find(r => r.id === run.roll) ?? null;

// One write at a time per run, so a stage line and the end of the make never interleave in its run.json.
const writes = new Map();
const save = run => {
  const p = (writes.get(run.id) ?? Promise.resolve()).then(() => mkdir(dirOf(run), { recursive: true }))
    .then(() => writeFile(path.join(dirOf(run), 'run.json'), JSON.stringify(run, null, 2))).catch(e => console.error(`studio: could not save run ${run.id}: ${e.message}`));
  writes.set(run.id, p);
  return p;
};

// Reads the engine's files for a run into it: paths, cost, length, script.
async function collect(run) {
  const files = matchOutputs(await readdir(OUT).catch(() => []), `${run.name}-${run.genre}-`);
  run.files = Object.fromEntries(Object.entries(files).map(([k, f]) => [k, f && path.join(OUT, f)]));
  if (!run.files.report) return;
  const r = JSON.parse(await readFile(run.files.report, 'utf8'));
  Object.assign(run, { usd: r.usd ?? null, seconds: r.seconds ?? null, make_s: r.ms?.total ? +(r.ms.total / 1000).toFixed(1) : null,
    title: r.title ?? '', script: r.script ?? [], rule_breaks_left: r.rule_breaks_left ?? [], narrator: r.narrator ?? null });
  spent = null; // the averages change
}

async function make(run) {
  Object.assign(run, { status: 'running', stage: null, started: now(), knobs: knobsOf(run.genre) }); // the knobs the engine is about to read
  await save(run);
  const roll = rollOf(run);
  if (!roll || !existsSync(roll.folder)) return finish(run, `no folder for the roll "${run.roll}"`);
  const args = ['rushes.mjs', 'make', roll.folder, '--style', run.genre, ...(roll.owner ? ['--owner', roll.owner] : []), '--name', run.name];
  const child = spawn(process.execPath, args, { cwd: ENGINE, env: { ...process.env, RUSHES_TIMELINE: '1' } });
  let tail = '';
  const keep = s => { tail = (tail + s).slice(-3000); };
  child.stderr.on('data', keep);
  readline.createInterface({ input: child.stdout }).on('line', line => {
    keep(line + '\n');
    const stage = /^@stage (\w+)/.exec(line)?.[1];
    if (stage) { run.stage = stage; save(run); }
  });
  const code = await new Promise(ok => { child.on('error', e => { keep(e.message); ok(-1); }); child.on('close', ok); });
  await collect(run).catch(e => keep(`\nstudio: ${e.message}`));
  return finish(run, code === 0 && run.files?.mp4 ? null : tail.trim().split('\n').slice(-12).join('\n') || `the engine exited with ${code}`);
}
function finish(run, error) {
  Object.assign(run, { status: error ? 'failed' : 'done', error, finished: now() });
  return save(run);
}

const queue = [];
let active = 0;
function pump() {
  while (active < AT_ONCE && queue.length) {
    active++;
    make(queue.shift()).catch(e => console.error(`studio: ${e.message}`)).finally(() => { active--; pump(); });
  }
}

// The usd of every paid make per genre: the engine's reports in out/ (studio makes included) and studio runs whose report is gone.
// A re-render of a saved plan pays nothing and is left out. Read again after a make, or a minute after the last read.
let spent = null, spentAt = 0;
async function spending() {
  if (spent && Date.now() - spentAt < 60_000) return spent;
  const byFile = new Map();
  for (const f of (await readdir(OUT).catch(() => [])).filter(f => /^[\w-]+\.json$/.test(f) && !/\.(plan|timeline)\.json$/.test(f))) {
    try { const r = JSON.parse(await readFile(path.join(OUT, f), 'utf8')); if (r.style && r.usd > 0) byFile.set(path.join(OUT, f), [r.style, r.usd]); } catch { /* not a report */ }
  }
  for (const r of runs.values()) if (r.files?.report && r.usd > 0 && !byFile.has(r.files.report)) byFile.set(r.files.report, [r.genre, r.usd]);
  spent = {};
  for (const [g, usd] of byFile.values()) (spent[g] ??= []).push(usd);
  spentAt = Date.now();
  return spent;
}

// The genre files as they are in git's last commit: what the first handoff compares the knobs with.
const committed = id => { try { return JSON.parse(execFileSync('git', ['show', `HEAD:./lib/genres/${id}.json`], { cwd: ENGINE, stdio: ['ignore', 'pipe', 'ignore'] })); } catch { return {}; } };

const sharedcut = async () => existsSync(SC) ? import(pathToFileURL(SC).href) : null;
const ctxOf = run => ({ engine: ENGINE, out: OUT, runDir: dirOf(run), roll: rollOf(run), genre: { id: run.genre, name: styles[run.genre]?.name ?? run.genre } });

const show = v => typeof v === 'string' ? v : JSON.stringify(v);
const knobLines = (changes, was = 'before', is = 'after') => changes.flatMap(c => typeof c.before === 'string' && typeof c.after === 'string' && (c.before + c.after).length > 160
  ? [`- \`${c.key}\`, ${was}:`, '', '```text', c.before, '```', '', `  ${is}:`, '', '```text', c.after, '```', '']
  : [`- \`${c.key}\`: ${was} ${show(c.before)}, ${is} ${show(c.after)}`]);

async function handoff() {
  const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => 'null'));
  const at = now(), since = last?.at ?? '', ids = Object.keys(styles);
  const knobs = Object.fromEntries(ids.map(id => [id, knobsOf(id)]));
  const sc = await sharedcut().catch(() => null);
  const edits = { ...last?.edits }, md = [
    `# RUSHES Studio handoff, ${at}`, '',
    since ? `Feedback and SharedCut edits since the handoff of ${since}.` : 'The first handoff: all feedback so far.',
    'Each run is one make by `node rushes.mjs make <roll> --style <genre>`; its files are on this Mac. A rating is 1 (bad) to 5 (good).', '',
  ];
  let n = 0;
  const handed = {}; // what each listed run's feedback was, so "handled" can tell words Claude saw from newer ones
  for (const run of [...runs.values()].sort((a, b) => a.created.localeCompare(b.created))) {
    let lines = null;
    if (run.sharedcut && sc?.readBack) {
      try { lines = (await sc.readBack(structuredClone(run), ctxOf(run)))?.edits ?? []; } catch (e) { lines = [`(could not read the SharedCut edits back: ${e.message})`]; }
    }
    const newEdits = lines?.length && edits[run.id] !== JSON.stringify(lines);
    if (lines?.length) edits[run.id] = JSON.stringify(lines);
    const said = run.feedback?.text?.trim() || run.feedback?.rating;
    if (!(said && (run.feedback.updated ?? '') > since) && !newEdits) continue;
    n++;
    handed[run.id] = { text: run.feedback?.text ?? '', rating: run.feedback?.rating ?? null };
    const used = diffKnobs({ [run.genre]: run.knobs ?? {} }, { [run.genre]: knobs[run.genre] });
    md.push(`## ${styles[run.genre]?.name ?? run.genre} (${run.genre}) on ${rollOf(run)?.label ?? run.roll}, run ${run.id}`, '',
      `- Status: ${run.status}${run.error ? ` (${run.error.split('\n').at(-1)})` : ''}`,
      `- Rating: ${run.feedback?.rating ? `${run.feedback.rating}/5` : 'none'}`,
      `- Title: ${run.title || '(none)'}`, '',
      'Feedback:', '', ...(run.feedback?.text?.trim() ? run.feedback.text.trim().split('\n').map(l => `> ${l}`) : ['> (none)']), '',
      'Script:', '', ...(run.script?.length ? run.script.map((l, i) => `${i + 1}. ${l}`) : ['(none)']), '',
      `Rule breaks left: ${run.rule_breaks_left?.length ? '' : 'none'}`, ...(run.rule_breaks_left ?? []).map(b => `- ${show(b)}`), '',
      `Knobs used: ${used.length ? `lib/genres/${run.genre}.json has changed since, these were:` : `the same as lib/genres/${run.genre}.json now.`}`,
      ...knobLines(used, 'used', 'now'), '',
      'Files:', ...['mp4', 'plan', 'report', 'timeline'].map(k => `- ${k}: ${run.files?.[k] ?? '(none)'}`), '');
    if (lines?.length) md.push('SharedCut edits Konrad made by hand:', '', ...lines.map(l => `- ${l}`), '');
  }
  if (!n) md.push('No run has new feedback or SharedCut edits.', '');
  const t = await testerList().then(({ reels, errors }) => ({ ...testers.testersSection(reels, since, testerCtx()), errors }), e => ({ md: [], n: 0, errors: [e.message] }));
  md.push('# Testers', '', 'What beta testers said in the app about their own reels (rating 1 to 5, chips, text, and notes pinned to a second of the reel).', '',
    ...t.md, ...(t.n ? [] : ['No tester card or note is new.', '']), ...(t.errors.length ? [`(could not read all tester data: ${t.errors.join('; ')})`, ''] : []));
  const changed = diffKnobs(last?.knobs ?? Object.fromEntries(ids.map(id => [id, committed(id)])), knobs);
  md.push('# Genre knobs changed', '', since ? `Since the handoff of ${since}, in lib/genres/<id>.json:` : 'Since the last commit, in lib/genres/<id>.json:', '');
  for (const g of new Set(changed.map(c => c.genre))) md.push(`## ${g}`, '', ...knobLines(changed.filter(c => c.genre === g)), '');
  if (!changed.length) md.push('None.', '');

  const file = `${at.replace(/[:.]/g, '-')}.md`;
  await mkdir(HANDOFFS, { recursive: true });
  await writeFile(path.join(HANDOFFS, file), md.join('\n'));
  await writeFile(LAST, JSON.stringify({ at, file, knobs, edits, handed }, null, 2));
  const prompt = `Read engine/studio-local/handoffs/${file} and improve the RUSHES engine so these problems stop happening in every reel, not just these ones: find the patterns across Konrad's feedback and edits and what testers said, fix them at the root (genre prompts, shared rules in lib/, pacing), re-run the affected genres in the Studio, and report what changed.`;
  const copied = await new Promise(ok => { const p = execFile('pbcopy', e => ok(!e)); p.stdin.on('error', () => {}); p.stdin.end(prompt); });
  return { file: path.join(HANDOFFS, file), prompt, copied, runs: n, testers: t.n, knobs: changed.length };
}

// ---- http ----

const send = (res, code, body, type = 'application/json') => {
  res.writeHead(code, { 'Content-Type': type, 'Cache-Control': 'no-store' });
  res.end(type === 'application/json' ? JSON.stringify(body) : body);
};
const bodyOf = req => new Promise((ok, no) => {
  let s = '';
  req.on('data', d => { s += d; if (s.length > 2e6) req.destroy(new Error('too big')); });
  req.on('end', () => { try { ok(JSON.parse(s || 'null')); } catch (e) { no(e); } });
  req.on('error', no);
});

// A reel, in pieces as the <video> asks for them (HTTP Range), so it can seek.
function sendVideo(req, res, file) {
  const size = statSync(file).size, m = /^bytes=(\d*)-(\d*)$/.exec(req.headers.range ?? '');
  const head = { 'Content-Type': 'video/mp4', 'Accept-Ranges': 'bytes', 'Cache-Control': 'no-store' };
  if (!m) { res.writeHead(200, { ...head, 'Content-Length': size }); return createReadStream(file).pipe(res); }
  const start = m[1] ? +m[1] : Math.max(0, size - +m[2]), end = m[1] && m[2] ? Math.min(+m[2], size - 1) : size - 1;
  if (!(m[1] || m[2]) || start > end) { res.writeHead(416, { 'Content-Range': `bytes */${size}` }); return res.end(); }
  res.writeHead(206, { ...head, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': end - start + 1 });
  createReadStream(file, { start, end }).pipe(res);
}

const ROLL_ID = /^[a-z0-9][a-z0-9-]{0,23}$/i;
async function setRolls(list) {
  const ok = Array.isArray(list) && list.every(r => ROLL_ID.test(r?.id) && ['label', 'folder', 'owner'].every(k => typeof r[k] === 'string')) && new Set(list.map(r => r.id)).size === list.length;
  if (!ok) return [400, { error: 'each roll needs an id (letters, digits, -; at most 24), a label, a folder and an owner (may be empty)' }];
  rolls = list.map(({ id, label, folder, owner }) => ({ id, label, folder, owner }));
  await writeFile(ROLLS, JSON.stringify(rolls, null, 2) + '\n');
  return [200, rolls];
}

// ---- testers (studio/testers.mjs): Supabase and R2 with engine/.env, read once at start ----
let tc = null, testerReels = new Map(); // reel id -> the last list's reel, for its video and its kept clips
// Kept clips no longer shared: the folder (testers.purgeKept), its roll and every run made on it, since those reels are her clips too.
async function purgeKept() {
  for (const id of await testers.purgeKept({ db: tc.db, dir: KEPT })) {
    const folder = path.join(KEPT, id), mine = rolls.filter(r => path.resolve(r.folder) === folder).map(r => r.id);
    if (!rolls.some(r => r.id === id.slice(0, 8))) mine.push(id.slice(0, 8)); // its roll was taken off the grid, its runs may still be here
    if (rolls.some(r => mine.includes(r.id))) await setRolls(rolls.filter(r => !mine.includes(r.id)));
    for (const g of await readdir(RUNS).catch(() => [])) for (const r of mine) await rm(path.join(RUNS, g, r), { recursive: true, force: true });
    for (const [k, run] of runs) if (mine.includes(run.roll)) runs.delete(k);
    console.log(`studio: removed the kept clips of job ${id} and their roll and runs: no longer shared`);
  }
}
const testerList = async () => {
  await purgeKept().catch(e => console.error(`studio: could not clear unshared kept clips: ${e.message}`));
  const got = await testers.load(tc);
  testerReels = new Map(got.reels.map(r => [r.id, r]));
  return got;
};
const testerVideo = r => { const f = path.join(TESTERS, `${r.id}.mp4`); return existsSync(f) ? f : null; };
const testerCtx = () => ({ names: Object.fromEntries(Object.entries(styles).map(([id, s]) => [id, s.name])), rolls, video: testerVideo });
const fetching = new Map(); // reel id -> its download, so the video's range requests share one
async function testerFile(id) {
  const file = path.join(TESTERS, `${id}.mp4`), r = testerReels.get(id);
  if (existsSync(file)) return file;
  if (!r?.video_key) return null;
  if (!fetching.has(id)) fetching.set(id, mkdir(TESTERS, { recursive: true }).then(() => tc.s3.get(r.video_key, file)).finally(() => fetching.delete(id)));
  await fetching.get(id);
  return file;
}
async function makeRoll(jobId) {
  const r = [...testerReels.values()].find(x => x.job?.id === jobId);
  if (!r) return [404, { error: 'no such job in the list: reload the testers tab' }];
  if (!r.job.kept_at) return [409, { error: 'this tester did not share the clips' }];
  const roll = testers.rollFor(r, await testers.keepRoll({ s3: tc.s3, dir: KEPT, job: { id: r.job.id, user_id: r.user_id } }));
  if (rolls.some(x => x.id === roll.id)) return [200, rolls.find(x => x.id === roll.id)];
  const [code, body] = await setRolls([...rolls, roll]);
  return code === 200 ? [200, roll] : [code, body];
}
async function regenerate({ genre, roll, confirm }) {
  if (!Object.hasOwn(styles, genre)) return [404, { error: `no genre "${genre}"` }];
  const which = roll ? rolls.filter(r => r.id === roll) : rolls;
  if (!which.length) return [404, { error: 'no such roll' }];
  const est = estimate((await spending())[genre] ?? [], which.length);
  if (est.total > CONFIRM_OVER && !confirm) return [409, { error: `about $${est.total.toFixed(2)}: confirm first`, estimate: est }];
  const made = which.map(r => {
    const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 5);
    const after = answersTo([...runs.values()].filter(x => x.genre === genre && x.roll === r.id));
    const run = { id, genre, roll: r.id, name: `studio-${r.id}-${id}`, created: now(), status: 'queued', stage: null, error: null, started: null, finished: null,
      knobs: null, files: null, usd: null, seconds: null, make_s: null, title: '', script: [], rule_breaks_left: [], narrator: null,
      feedback: { text: '', rating: null, updated: null }, sharedcut: null, after, watched: null, handled: null };
    runs.set(id, run); save(run); queue.push(run);
    return id;
  });
  pump();
  return [200, { runs: made, estimate: est }];
}

async function route(req, res) {
  // Only this page, on this Mac: another site in the browser can neither reach it by a DNS trick (Host) nor post to it (a JSON
  // content type makes the browser ask first, and nothing here answers that).
  if (!/^(127\.0\.0\.1|localhost):\d+$/.test(req.headers.host ?? '')) return send(res, 403, { error: 'local only' });
  if (req.method !== 'GET' && !String(req.headers['content-type']).startsWith('application/json')) return send(res, 415, { error: 'send JSON' });
  const url = new URL(req.url, 'http://x'), p = url.pathname;
  let m;
  if (req.method === 'GET' && p === '/') return send(res, 200, await readFile(path.join(ENGINE, 'studio', 'index.html')), 'text/html; charset=utf-8');
  if (req.method === 'GET' && p === '/api/state') {
    const spend = await spending(), last = JSON.parse(await readFile(LAST, 'utf8').catch(() => 'null'));
    return send(res, 200, {
      genres: Object.entries(styles).map(([id, s]) => ({ id, name: s.name, knobs: knobsOf(id), estimate: estimate(spend[id] ?? []) })),
      rolls, beds: Object.keys(beds), confirmOver: CONFIRM_OVER, lastHandoff: last?.at ?? null, sharedcut: existsSync(SC),
      runs: [...runs.values()].map(({ knobs, sharedcut, ...r }) => ({ ...r, sharedcut: sharedcut && { url: sharedcut.url, projectId: sharedcut.projectId, at: sharedcut.at }, // the page needs no knobs or edit
        narrator: r.narrator ?? null, fellBack: fellBack(knobs, r.narrator), after: r.after ?? null, watched: r.watched ?? null, handled: r.handled ?? null })), // older run.json files have none of these
    });
  }
  if (req.method === 'GET' && (m = /^\/media\/(\w+)\.mp4$/.exec(p))) {
    const file = runs.get(m[1])?.files?.mp4;
    return file && existsSync(file) ? sendVideo(req, res, file) : send(res, 404, { error: 'no reel' });
  }
  if (req.method === 'GET' && p === '/speed') return send(res, 200, await readFile(path.join(ENGINE, 'studio', 'speed.html')), 'text/html; charset=utf-8');
  if (req.method === 'GET' && p === '/api/speed') { // every make's phase times (studio/speed.mjs); ponytail: the last 2000 jobs, page by created_at past that
    const jobs = await tc.db('jobs', 'select=id,status,genre,user_id,created_at,finished_at,phone,stages:report->stages,wclaimed:report->>claimed_at&order=created_at.desc&limit=2000');
    return send(res, 200, { rows: jobs.map(rowOf) });
  }
  // The day's three shots (public.shots): read them all, change one day's words. A shot whose words change loses its rule, so the
  // phone no longer ticks it off by itself (the person picks the clip) until a new rule is written for it.
  if (req.method === 'GET' && p === '/shots') return send(res, 200, await readFile(path.join(ENGINE, 'studio', 'shots.html')), 'text/html; charset=utf-8');
  if (req.method === 'GET' && p === '/api/shots') { const s = await shotRows(tc.db), now = new Date(); return send(res, 200, { ...s, today: shotToday(s.rows.length, now), day: contestDay(now) }); }
  if (req.method === 'POST' && p === '/api/shots') {
    const b = await bodyOf(req) ?? {};
    const words = Object.fromEntries(SHOT_KINDS.map(k => [k, String(b[k] ?? '').replace(/\s+/g, ' ').trim()]));
    if (!Number.isInteger(b.n) || SHOT_KINDS.some(k => !words[k] || words[k].length > 40)) return send(res, 400, { error: 'each shot needs 1 to 40 characters' });
    const rows = await tc.db('shots', 'select=*&order=n'), was = rows.find(r => r.n === b.n);
    if (!was) return send(res, 404, { error: 'no such day' });
    if (b.n === shotToday(rows.length)) return send(res, 409, { error: 'today is live: it can no longer be changed' });
    const [row] = await tc.db('shots', `n=eq.${b.n}`, Object.fromEntries(SHOT_KINDS.flatMap(k => words[k] === was[k] ? [] : [[k, words[k]], [`${k}_rule`, null]])));
    return send(res, 200, { row: row ?? was });
  }
  if (req.method === 'GET' && p === '/growth') return send(res, 200, await readFile(path.join(ENGINE, 'studio', 'growth.html')), 'text/html; charset=utf-8');
  if (req.method === 'GET' && p === '/api/growth') return send(res, 200, await growth.load(tc)); // sign-ups, active people, makes (studio/growth.mjs)
  if (req.method === 'PUT' && p === '/api/rolls') {
    return send(res, ...await setRolls(await bodyOf(req)));
  }
  if (req.method === 'GET' && p === '/api/testers') {
    const { reels, errors } = await testerList();
    return send(res, 200, { reels: reels.map(({ video_key, ...r }) => ({ ...r, cached: !!testerVideo(r), roll: r.job && rolls.find(x => x.id === r.job.id.slice(0, 8))?.id || null })), errors });
  }
  if (req.method === 'GET' && (m = /^\/testers\/([0-9a-f-]{36})\.mp4$/.exec(p))) {
    const file = await testerFile(m[1]).catch(e => { console.error(`studio: tester reel ${m[1]}: ${e.message}`); return null; });
    return file ? sendVideo(req, res, file) : send(res, 404, { error: 'no reel' });
  }
  if (req.method === 'POST' && (m = /^\/api\/testers\/([0-9a-f-]{36})\/roll$/.exec(p))) return send(res, ...await makeRoll(m[1]));
  if (req.method === 'PUT' && (m = /^\/api\/genres\/(\w+)$/.exec(p))) {
    if (!Object.hasOwn(styles, m[1])) return send(res, 404, { error: 'no such genre' });
    const knobs = await bodyOf(req);
    if (!sameShape(knobsOf(m[1]), knobs)) return send(res, 400, { error: 'the knobs must keep the same keys and kinds of value' });
    await writeFile(path.join(GENRES, `${m[1]}.json`), JSON.stringify(knobs, null, 2) + '\n'); // the file's own key order, so git shows only the values
    return send(res, 200, knobs);
  }
  if (req.method === 'POST' && p === '/api/regenerate') return send(res, ...await regenerate(await bodyOf(req) ?? {}));
  if (req.method === 'PUT' && (m = /^\/api\/runs\/(\w+)\/feedback$/.exec(p))) {
    const run = runs.get(m[1]), b = await bodyOf(req);
    if (!run) return send(res, 404, { error: 'no such run' });
    if (typeof b?.text !== 'string' || !(b.rating === null || [1, 2, 3, 4, 5].includes(b.rating))) return send(res, 400, { error: 'text, and a rating of 1 to 5 or null' });
    run.feedback = { text: b.text.slice(0, 20000), rating: b.rating, updated: now() };
    await save(run);
    return send(res, 200, run.feedback);
  }
  // He watched a reel made after his feedback to its end, or pressed Mark watched (false puts the highlight back).
  if (req.method === 'PUT' && (m = /^\/api\/runs\/(\w+)\/watched$/.exec(p))) {
    const run = runs.get(m[1]), b = await bodyOf(req);
    if (!run) return send(res, 404, { error: 'no such run' });
    if (typeof b?.watched !== 'boolean') return send(res, 400, { error: 'watched: true or false' });
    run.watched = b.watched ? now() : null;
    await save(run);
    return send(res, 200, { watched: run.watched });
  }
  // Claude dealt with a run's feedback: it moves to run.handled, so the box is empty for new words and the next make still knows what it answers.
  // The handoff lists only feedback, so a handled run is never listed again. A second handle replaces the first (the handoffs keep both).
  if (req.method === 'POST' && (m = /^\/api\/runs\/(\w+)\/handled$/.exec(p))) {
    const run = runs.get(m[1]);
    if (!run) return send(res, 404, { error: 'no such run' });
    const { text = '', rating = null, updated = null } = run.feedback ?? {};
    if (!text.trim() && !rating) return send(res, 409, { error: 'no feedback on this run' });
    // Words written after the last handoff were never in one: handling them would drop them unread (an autosave just before counts too).
    const last = JSON.parse(await readFile(LAST, 'utf8').catch(() => 'null'));
    // (A save that lands just after the handoff with the same words is in it: the handoff file is the proof.)
    // Since 2026-12-08 the handoff records each run's words (last.handed); for the one written before that, the handoff file is the proof.
    const h = last?.handed?.[run.id], file = !last?.handed && last?.file ? await readFile(path.join(HANDOFFS, last.file), 'utf8').catch(() => '') : '';
    const seen = h ? h.text.trim() === text.trim() && h.rating === rating : !!text.trim() && file.includes(`${run.id}`) && file.replace(/\n> ?/g, '\n').replace(/\s+/g, ' ').includes(text.trim().replace(/\s+/g, ' '));
    if ((updated ?? '') > (last?.at ?? '') && !seen) return send(res, 409, { error: 'this feedback changed after the last handoff: hand it to Claude first' });
    run.handled = { text, rating, updated, at: now() };
    run.feedback = { text: '', rating: null, updated: null };
    await save(run);
    return send(res, 200, run.handled);
  }
  if (req.method === 'POST' && (m = /^\/api\/runs\/(\w+)\/sharedcut$/.exec(p))) {
    const run = runs.get(m[1]);
    if (!run) return send(res, 404, { error: 'no such run' });
    const sc = await sharedcut();
    if (!sc?.exportRun) return send(res, 501, { error: 'SharedCut export not built yet' });
    if (run.status !== 'done') return send(res, 409, { error: 'only a finished reel can go to SharedCut' });
    run.sharedcut = { ...await sc.exportRun(structuredClone(run), ctxOf(run)), at: now() };
    await save(run);
    return send(res, 200, run.sharedcut);
  }
  if (req.method === 'POST' && p === '/api/handoff') return send(res, 200, await handoff());
  send(res, 404, { error: 'not found' });
}

async function main() {
  await mkdir(RUNS, { recursive: true });
  if (!existsSync(ROLLS)) await writeFile(ROLLS, existsSync(SEED) ? await readFile(SEED, 'utf8') : '[]\n'); // the seed is local too: no roll is in git
  rolls = JSON.parse(await readFile(ROLLS, 'utf8'));
  tc = testers.clients(await testers.loadEnv(ENGINE));
  await purgeKept().catch(e => console.error(`studio: could not clear unshared kept clips: ${e.message}`)); // before any make can use them
  beds = JSON.parse(await readFile(path.join(ENGINE, 'assets', 'music', 'beds.json'), 'utf8'));
  ({ styles } = await import(pathToFileURL(path.join(ENGINE, 'lib', 'styles.mjs')).href)); // a new genre file shows after a restart
  for (const run of await findRuns(RUNS)) {
    runs.set(run.id, run);
    // Made before the Studio kept the narrator: read it from the report, so an older reel in the stand-in voice is marked too.
    if (run.narrator === undefined && run.files?.report) run.narrator = await readFile(run.files.report, 'utf8').then(s => JSON.parse(s).narrator ?? null).catch(() => null);
    if (run.status !== 'queued' && run.status !== 'running') continue;
    await collect(run).catch(() => {}); // the Studio stopped while this one was queued or making: done if the engine got that far
    await finish(run, run.files?.mp4 && run.files?.report ? null : 'abandoned: the Studio stopped before this make finished');
  }
  http.createServer((req, res) => route(req, res).catch(e => { console.error(`studio: ${e.stack ?? e}`); if (!res.headersSent) send(res, 500, { error: String(e.message ?? e) }); }))
    .listen(PORT, '127.0.0.1', () => console.log(`RUSHES Studio on http://127.0.0.1:${PORT}  (${Object.keys(styles).length} genres, ${rolls.length} rolls, ${runs.size} runs)`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) await main();
