#!/usr/bin/env node
// RUSHES engine: one command turns a folder of photos and clips into a finished reel.
//
//   node rushes.mjs make <folder> --style <genre id from lib/styles.mjs>
//                                 [--music song.mp3|none [--bpm 120]] [--sub id] [--caps pill] [--no-riser] [--model sonnet|haiku|opus]
//                                 [--effort low|medium|high] [--avoid id,id] [--used "title|word|line"] [--owner Name]
//                                 [--fresh] [--clean] [--name x] [--pack file.mjs] [--plan saved.plan.json]
//                                 [--bed track.m4a|Stack] [--arrange plain|drums-late|build|drop-in] [--voice <Fish Audio id>]
//   node rushes.mjs plan <folder> ...   same, but stops after the story and prints the plan (no video)
//   --bed / --voice: render with another track from assets/music/beds.json or another Fish voice (out/audition.html lists them).
//   --plan file: render a saved plan (every run saves one next to its report) with no story call. Spoken lines come from cache/tts.
//   --owner Name: whose roll it is. A genre that opts in (owner: true) may say "Name's week"; never for a person in a picture.
//   node rushes.mjs notes <folder> [--clean]   ingest and describe only, as a make does them (shortlist included), then one JSON line:
//                                      { notes (items with notes now), cached (of those, read from the cache), usd, skipped }
//   node rushes.mjs cast <folder>      finds who is who (on this Mac only) and writes one face crop per person and a cast.json to fill in
//   --cast cast.json: the filled cast list. A tagged person may be called by that first name in lines about the items they are in.
//   node rushes.mjs script <words.json> --style recap|roast --out story.json [--avoid] [--used] [--shots]   the words way: the phone's notes
//                                      (jobs.notes) in, the plan out as { plan, usd, engine, writer, calls }. Text only, no file, no picture.
//                                      A story that fails writes only { usd } (what its calls cost) and exits 1.
//
// Stages, and where each one runs in the real app:
//   ingest (phone) -> describe (server, AI) -> story (server, AI) -> voice (server) -> cut (phone) -> render (server)
import path from 'node:path';
import { mkdir, writeFile, readFile, rm, access, rename } from 'node:fs/promises';
import { existsSync, readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { timer, ffmpeg } from './lib/ff.mjs';
import { ingest } from './lib/ingest.mjs';
import { describe, shortlist, SHORTLIST, SHORTLIST_OVER, notesWanted, story, spend, facts, MODELS, noteFile, warmDescribe, WARM, describeCalls, scriptOf } from './lib/ai.mjs';
import { beatOf } from './lib/beat.mjs';
import { loadVoice, speak, unloadVoice, cloudVoice, fishVoice, fishOf, voiceUse, voiceUsd } from './lib/voice.mjs';
import { timeline, cut, render, levelFx } from './lib/render.mjs';
import { plainCard } from './lib/dress.mjs';
import { castRoll, writeCast, readTags, bleepNames } from './lib/cast.mjs';
import { finishNotes } from './lib/score.mjs';
import { findHands, censorPieces, bleeps, muteNames, speakWithBleeps } from './lib/censor.mjs';
import { pickBed, stemBed, arrange, soundFile, soundCredit, chatPings, risers } from './lib/sounds.mjs';
import { place, knobOf } from './lib/transitions.mjs';
import { pace, onFaces } from './lib/pace.mjs';
import * as dump from './lib/dump.mjs'; // RUSHES_DUMP=<dir>: what the decision logic took in and gave out (off unless set)

const here = path.dirname(fileURLToPath(import.meta.url));
try { process.loadEnvFile(path.join(here, '.env')); } catch { /* the key may already be in the environment */ }

// Whatever goes wrong, say it in one line and exit 1 (set RUSHES_DEBUG=1 for the full error).
// Without this the narrator library's own crash handler prints a page of minified code,
// and process.exit() aborts while its threads are running, so let Node exit by itself.
process.setUncaughtExceptionCaptureCallback(async e => {
  console.error(process.env.RUSHES_DEBUG ? e : `rushes: could not make this reel: ${String(e?.message ?? e).split('\n')[0]}`);
  process.exitCode = 1;
  await unloadVoice();
});

const [cmd, folderArg, ...rest] = process.argv.slice(2);
const flag = (name, dflt) => { const i = rest.indexOf(`--${name}`); return i < 0 ? dflt : rest[i + 1]; };
const has = name => rest.includes(`--${name}`);
if (!['make', 'plan', 'cast', 'notes', 'script'].includes(cmd) || !folderArg || (cmd === 'script' && !flag('out'))) {
  console.error('usage: node rushes.mjs make|plan|cast|notes <folder> --style <id> [--owner Name] [--cast cast.json] [--plan saved.plan.json] [--music song.mp3] [--caps pill] [--no-riser] [--fresh]\n       node rushes.mjs script <words.json> --style recap|roast --out story.json [--avoid a,b] [--used "x|y"] [--shots json]');
  process.exit(1);
}
// Which engine this is, for the reel's row (reels.engine): the commit engine/deploy/ship-dell.sh wrote into shipped.txt beside this file, or
// on a Mac the checkout's commit (uncommitted edits are not in it). null when neither says.
const engineSha = () => {
  try { return /\b([0-9a-f]{7,40})\b/.exec(readFileSync(path.join(here, 'shipped.txt'), 'utf8').replace(/\0/g, ''))?.[1] ?? null; } catch { /* not shipped: a checkout */ }
  try { return execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: here, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim() || null; } catch { return null; }
};

const folder = path.resolve(folderArg);
const styleId = flag('style', 'recap');
const packFile = path.resolve(flag('pack', path.join(here, 'lib', 'styles.mjs')));
const pack = await import(pathToFileURL(packFile).href);
const style = pack.styles[styleId];
if (!style) { console.error(`no style "${styleId}" in ${packFile}. Styles: ${Object.keys(pack.styles).join(', ')}`); process.exit(1); }
const subFlag = flag('sub', 'auto');
if (subFlag !== 'auto' && !style.subs.some(s => s.id === subFlag)) { console.error(`no variant "${subFlag}" in style "${styleId}". Variants: ${style.subs.map(s => s.id).join(', ')}`); process.exit(1); }
if (flag('caps') === 'pill') for (const role of ['hook', 'caption', 'end']) style.look[role] = pack.pill(style.look[role]);

// THE WORDS WAY (lib/ai.mjs scriptOf): the phone's notes in, the plan out, and nothing else: no media, no work folder, no sound files made.
// The sound effects are told to the writer by what this server's catalog says each is for (as below, without the files: the phone has them).
if (cmd === 'script') {
  const t0 = Date.now(), when = {};
  if (style.sfx) {
    try { for (const [n, e] of Object.entries(JSON.parse(await readFile(path.join(here, 'assets', 'sfx-local', 'sfx.json'), 'utf8')))) if (!e.only || e.only.includes(styleId)) when[n] = e.when ?? ''; } catch { /* no catalog here */ }
  }
  for (const [n, e] of Object.entries(style.sounds ?? {})) if (e.when) when[n] = e.when;
  const model = MODELS[flag('model', 'sonnet')] ?? flag('model');
  const { plan, usd } = await scriptOf(JSON.parse(await readFile(folder, 'utf8')), style, {
    when, model, effort: flag('effort', 'medium'),
    avoid: flag('avoid', '').split(',').filter(Boolean), used: flag('used', '').split('|').filter(Boolean),
    shots: (() => { try { return JSON.parse(flag('shots', 'null')); } catch { return null; } })(),
  }).catch(async e => { // a story that fails has still paid for its calls: the out file says how much (no plan), for the worker's jobs.usd
    await writeFile(path.resolve(flag('out')), JSON.stringify({ usd: +spend.usd.toFixed(5) })).catch(() => {});
    throw e;
  });
  await writeFile(path.resolve(flag('out')), JSON.stringify({ plan, usd, engine: engineSha(), writer: model, calls: plan.calls ?? [] }));
  console.log(JSON.stringify({ usd, ms: Date.now() - t0, beats: plan.beats.length, drafts: plan.drafts, rule_breaks_left: plan.issues?.length ?? 0 })); // numbers only
  process.exit(0);
}

// Your own sound effects and speaker pictures live in folders that are never committed (see .gitignore).
//   assets/sfx-local/sfx.json   { "vine-boom": { "file": "vine-boom.mp3", "when": "something lands", "only": ["quandale"] } }
//   assets/characters-local/<who>.png   shown while that speaker talks
const exists = f => access(f).then(() => true, () => false);
const sfxDir = path.join(here, 'assets', 'sfx-local');
const sfx = {};
// An effect the genre's outline names (in quotes) or whose `when` says only or once is pinned to its role: the timeline never swaps it for
// another or deals it into the overload (cuePicker in lib/render.mjs).
const pinned = (n, e) => (typeof style.outline === 'string' && style.outline.includes(`"${n}"`)) || /\b(only|once)\b/i.test(e.when ?? '');
if (style.sfx) {
  try {
    for (const [n, { vol, ...e }] of Object.entries(JSON.parse(await readFile(path.join(sfxDir, 'sfx.json'), 'utf8')))) {
      // a vol written there is left out: it only made up for how loud the file was, which is measured now (levelFx in lib/render.mjs)
      if ((!e.only || e.only.includes(styleId)) && await exists(path.join(sfxDir, e.file))) sfx[n] = { ...e, file: path.join(sfxDir, e.file), pin: pinned(n, e) };
    }
  } catch { /* no effects folder yet: the style runs without them */ }
}
// A genre's own sounds: a recording in assets/sfx/<id>/, or assets/genres/<id>/<name>-<recipe hash>.wav, made with ffmpeg from the recipe
// in its genre file the first time (and again whenever the recipe changes), then kept. Written under another name first, so a reel made at
// the same time never reads half a file.
// Dress layers fire them by name; one that says `when` it fits is also offered to the writer and to the overload rotation.
const own = {};
for (const [n, e] of Object.entries(style.sounds ?? {})) {
  const file = soundFile(here, styleId, n, e); // a recording ({ file } in assets/sfx/<id>/) or a recipe ({ synth }): lib/sounds.mjs
  if (!await exists(file) && e.synth) {
    await mkdir(path.dirname(file), { recursive: true });
    const part = file.replace(/\.wav$/, `.${process.pid}.wav`);
    await ffmpeg(['-f', 'lavfi', '-i', e.synth, '-t', String(e.secs ?? 2), '-ar', '48000', '-ac', '2', part]);
    await rename(part, file);
  }
  if (await exists(file)) { own[n] = { ...e, file }; if (e.when) sfx[n] = { ...own[n], pin: pinned(n, e) }; }
}
const cast = {};
for (const [who, c] of Object.entries(style.cast ?? {})) {
  const image = path.join(here, 'assets', 'characters-local', `${who}.png`);
  cast[who] = { ...c, image: await exists(image) ? image : null };
}
const modelFlag = flag('model', 'sonnet');
const model = MODELS[modelFlag] ?? modelFlag;
const name = flag('name', path.basename(folder)).replace(/[^\w-]/g, '_').slice(0, 64); // used in file names
// A first name, letters only: it goes into the writer's brief and onto the screen, so both get the same one (or, when it is no name, neither).
const owner = [(flag('owner') ?? '').replace(/[^\p{L}'-]/gu, '').slice(0, 20)].find(o => /^[\p{L}][\p{L}'-]{0,19}$/u.test(o)) ?? '';
const work = path.join(here, 'work', `${name}-${cmd === 'cast' || cmd === 'notes' ? cmd : styleId}`);
await mkdir(work, { recursive: true });
// The cast list (lib/cast.mjs): first names a person typed for p1, p2 ..., and anchors.json beside it, which says which face each id is
// (for `cast` run again: the one it wrote last time, so the people keep their numbers). A name counts only for an id anchors.json has.
const castFile = flag('cast') && path.resolve(flag('cast'));
const anchorFile = path.join(castFile ? path.dirname(castFile) : path.join(work, 'cast'), 'anchors.json');
const anchors = castFile || cmd === 'cast' ? await readFile(anchorFile, 'utf8').then(JSON.parse, () => null) : null;
if (castFile && !anchors) { console.error(`rushes: no anchors.json beside ${castFile}, so nothing says which face p1 is. Run node rushes.mjs cast <folder> and fill in the cast.json it writes`); process.exit(1); }
const tags = castFile ? Object.fromEntries(Object.entries(readTags(JSON.parse(await readFile(castFile, 'utf8')))).filter(([p]) => p in anchors)) : null;

// Music: your own song with --music (tempo found by listening, or given with --bpm), none with --music none, any track in beds.json
// with --bed <file> (to try one in a reel), otherwise the style's track: one of its list per roll (pickBed in lib/sounds.mjs, after ingest).
// Chosen before anything is paid for, so a wrong --bed costs nothing.
let bed = null;
const beds = JSON.parse(await readFile(path.join(here, 'assets', 'music', 'beds.json'), 'utf8')), music = f => path.join(here, 'assets', 'music', f);
const bedAt = b => (b.stems ? path.join(here, 'assets', 'music-local', b.stems) : music(b.file)); // a stem stack's folder (gitignored) or a track
if (flag('music') === 'none') { /* no music */ } else if (flag('music')) {
  const file = path.resolve(flag('music'));
  const beat = flag('bpm') ? { bpm: Number(flag('bpm')), first: 0 } : await beatOf(file);
  bed = { file, bpm: beat.bpm, start: Number(flag('music-start', beat.first)), credit: path.basename(file) };
} else if (flag('bed')) {
  const b = Object.values(beds).flat().find(x => (x.stems ? [x.stems] : [x.file, path.basename(x.file)]).includes(flag('bed')));
  if (!(b && existsSync(bedAt(b)))) throw new Error(!b ? `no track "${flag('bed')}" in assets/music/beds.json` : b.stems ? `the ${b.stems} stems are not on this machine (assets/music-local/ is not in git)` : `${b.file} is not on this machine: sh tools/get-music.sh fetches the local tracks`);
  bed = { ...b, file: bedAt(b) };
}

// --voice <Fish Audio id>: the narrator speaks with that Fish voice at speed 1 instead (a cast keeps its own voices), even with --safe-voices.
// For trying a voice from out/audition.html on a saved plan: only the lines are paid for, about half a cent.
if (flag('voice')) {
  if (!/^[0-9a-f]{32}$/.test(flag('voice'))) throw new Error(`--voice takes a Fish Audio voice id (32 letters and digits), not "${flag('voice')}"`);
  if (!style.voice) throw new Error(`the ${styleId} style has no narrator`);
  style.voice = { ...style.voice, fish: { id: flag('voice'), speed: 1 }, safeFish: { id: flag('voice'), speed: 1 } };
}

// THE PIPELINE (RUSHES_PIPELINE, on unless 0, and only with RUSHES_DESCRIBE_WARM): describe does not wait for the whole roll. Once ingest has
// read every file, an item that will need notes starts the describe warm-up (lib/ai.mjs notesWanted), and each clip is described the moment its own ingest
// ends (lib/ingest.mjs takes the longest first). A note is made from its item alone, so the requests are the ones sent after ingest.
// Only where nothing can drop or outrank the clip any more: never a photo (a burst copy is known once its neighbours are in), never a roll of
// over 60 items (thinned below) or over SHORTLIST_OVER without a saved plan (ranked first: there only the warm-up starts early). The thinning,
// the shortlist, findHands and finishNotes still wait for every item. Off: ingest, then describe, as before.
const notes = { cacheDir: process.env.RUSHES_NOTES || path.join(here, 'cache', 'desc'), fresh: has('fresh') };
const early = new Map(); // clip -> its describe(), started during ingest
let soon = false;
const pipe = process.env.RUSHES_PIPELINE !== '0' && WARM() && cmd !== 'cast' ? {
  probed: all => {
    soon = all.length <= 60 && (!!flag('plan') || all.length <= SHORTLIST_OVER);
    Promise.all(all.map(it => notes.fresh || access(noteFile(notes.cacheDir, it)).then(() => false, () => true))).then(need => { if (notesWanted(need.filter(Boolean).length, need.filter(x => !x).length, !flag('plan') && all.length > SHORTLIST_OVER)) warmDescribe(); });
  },
  clip: it => { if (soon) early.set(it, describe([it], notes).catch(e => { console.log(`describe: ${it.id} is described after ingest instead (${String(e?.message ?? e).split('\n')[0]})`); return null; })); },
} : undefined;

const t = timer();
console.log('@stage ingest'); // one line as each stage starts: the worker shows it as the job's progress
// The ingest cache (RUSHES_INGEST_CACHE, lib/ingest.mjs) sits in the person's notes folder on the worker, so it goes with their notes.
let { items, skipped, cached: ingestCached } = await ingest(folder, work, { ...pipe, cache: process.env.RUSHES_NOTES || path.join(here, 'cache', 'ingest'), fresh: notes.fresh });
// Who is who: only when asked for (opt-in), on the phone. The face numbers never leave castRoll; items get `people` (['p1']).
const roster = cmd === 'cast' || tags ? await castRoll(items, work, { anchors }) : null;
t.mark('ingest');
if (cmd === 'cast') {
  if (!roster) { console.error('rushes: the cast list needs Apple Vision (a Mac with tools/sense.swift)'); process.exit(1); }
  const file = await writeCast(roster, work);
  for (const p of roster.people) console.log(`${p.id}  in ${p.items.join(', ')}  ${path.join(path.dirname(file), `${p.id}.jpg`)}`);
  if (roster.by !== 'sface') console.log('No face model (assets/models/sface.mlmodelc; run tools/get-face-model.sh): faces were told apart by Apple\'s generic feature print, so one person may be split into several');
  console.log(`\n${roster.people.length} people. Write first names into ${file} ({"p1": "Sam"}; leave a blank for anyone not to be named), then make a reel with --cast ${file}`);
  process.exit(0);
}
if (!items.length) {
  const why = skipped.slice(0, 5).map(s => `${s.name}: ${s.why}`).join('; ') + (skipped.length > 5 ? `; and ${skipped.length - 5} more` : '');
  console.error(`no usable photos or videos in ${folder}${why ? ` (${why})` : ''}`);
  process.exit(1);
}
console.log('@stage describe');

// ponytail: a huge roll is thinned to 60 items spread evenly over its time span before any AI sees it.
// Once the app exists the phone sends its own pick and describes items through the day.
const inRoll = items.length;
if (inRoll > 60) items = Array.from({ length: 60 }, (_, k) => items[Math.round((k * (inRoll - 1)) / 59)]);
// The style's own track, when nothing above chose one: picked by the name and the roll itself (its item count and newest item), so another
// roll, or the same person's next day under the same name, gets another track, and this roll rendered again keeps its own.
const rollSeed = `${name}|${items.length}|${items.at(-1).hash}`;
if (!bed && !flag('music')) { const b = pickBed(beds[style.bed], rollSeed, x => existsSync(bedAt(x))); if (b) bed = { ...b, file: bedAt(b) }; }
if (bed?.stems) bed = await stemBed(bed, bed.file); // its stems and their level; how they come in waits for the timeline (arrange, below)

// Only the best items of a big roll are studied (THE SHORTLIST in lib/ai.mjs); the others are listed in skipped as outranked.
// A saved plan names its items, so nothing is left out for one.
const short = flag('plan') ? { keep: items, rest: [] } : await shortlist(items, notes);
let { cached } = await describe(short.keep.filter(it => !early.has(it)), notes); // while the clips begun during ingest go on
for (const [it, p] of early) cached += ((await p) ?? await describe([it], notes)).cached; // one whose early call broke is described now
// Where some turned out sensitive or could not be described, the next best are studied until SHORTLIST are usable (a remake finds
// those notes too, so it studies nothing).
const more = short.rest.splice(0, Math.max(0, SHORTLIST - short.keep.filter(i => i.desc && !i.desc.sensitive).length));
if (more.length) cached += (await describe(more, notes)).cached;
for (const it of short.rest) skipped.push({ name: it.name, why: 'outranked: the roll has better items' });
items = items.filter(it => !short.rest.includes(it));
if (cmd === 'notes') { // the notes (and the ingest cache) written ahead of a make, which then reads them for free
  console.log(JSON.stringify({ notes: items.filter(i => i.desc).length, cached, usd: +spend.usd.toFixed(5), skipped }));
  if (has('clean')) await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); // the line above is the answer: a file Windows still holds must not turn it into a failure (the worker deletes the folder too)
  process.exit(0);
}
// A rude gesture is censored, not dropped, when the phone can find the hand (lib/censor.mjs); then the roll's notes are finished in code:
// names bleeped out of what was heard, songs laid over saved clips found, and one funny score per item (lib/score.mjs).
await findHands(items, work);
const muted = finishNotes(items);
t.mark('describe');
console.log('@stage story');
const undescribed = items.filter(i => !i.desc);
const sensitive = items.filter(i => i.desc?.sensitive);
if (undescribed.length + sensitive.length === items.length) {
  throw new Error(`nothing usable in this roll: ${sensitive.length} left out as sensitive, ${undescribed.length} could not be described${undescribed.length ? ` (${undescribed[0].descError})` : ''} (${items.map(i => `${i.name}: ${i.desc ? 'sensitive' : 'undescribed'}`).join('; ')})`); // the worker's skip log reads each item's reason from this line
}

// A real server loads the local narrator once at start and keeps it in memory, so loading is timed apart.
// With the cloud narrator (ElevenLabs) there is nothing to load; the local one then loads only if the cloud fails.
// It starts here, while the story is being written: started earlier, its half second was counted as describe time.
const loadStart = performance.now();
if (has('safe-voices')) process.env.RUSHES_SAFE_VOICES = '1'; // safeFish voices instead of the community clones (lib/voice.mjs)
const usesFish = fishVoice() && (fishOf(style.voice) || style.cast);
const warm = style.voice && cmd === 'make' && !usesFish && (!cloudVoice() || fishOf(style.voice) || style.cast) ? loadVoice().then(() => Math.round(performance.now() - loadStart)) : null;
warm?.catch(() => {});

// A saved plan skips the writer entirely: free, so the look of a reel can be worked on by rendering the same plan again.
const planFile = flag('plan');
// A genre may say whether its framing maps onto this roll: fits(usable) gives { ok, why, sub }. When it does not fit, the variant it names
// (its plainest fallback) is written instead, unless --sub asks for one. The report carries the answer.
const fit = style.fits?.(items.filter(i => i.desc && !i.desc.sensitive)) ?? null;
if (fit && !fit.ok) console.log(`${style.name}: this roll does not fit (${fit.why})${fit.sub ? `, so the "${fit.sub}" variant is used` : ''}`);
const plan = planFile ? JSON.parse(await readFile(path.resolve(planFile), 'utf8')) : await story(items, style, {
  sub: subFlag === 'auto' && fit && !fit.ok && fit.sub ? fit.sub : subFlag, model, effort: flag('effort', 'medium'),
  seed: Math.floor(Date.now() / 864e5), // a style with several variants moves to the next one each day
  used: flag('used', '').split('|').filter(Boolean),
  sfx: Object.entries(sfx).map(([name, e]) => ({ name, when: e.when ?? '' })),
  avoid: flag('avoid', '').split(',').filter(Boolean),
  shots: (() => { try { return JSON.parse(flag('shots', 'null')); } catch { return null; } })(), // the day's three (worker: jobs.shots)
  owner, tags,
  ...(pack.WRITER ? { writer: pack.WRITER } : {}),
});
if (planFile) { // a saved plan may come from another roll or be edited by hand: only usable items of this roll are shown
  // Ids are positions in the roll (c01, c02...), so a plan saved with its items' file hashes is matched by hash: another roll's plan, or this
  // roll's from before a picture was added, never puts a line written about one picture over another.
  const usable = items.filter(i => i.desc && !i.desc.sensitive), byHash = new Map(usable.map(i => [i.hash, i.id])), ok = new Set(usable.map(i => i.id));
  const idOf = id => (plan.items ? byHash.get(plan.items[id]) : ok.has(id) ? id : undefined);
  plan.beats = plan.beats.filter(b => (b.shots = (b.shots ?? []).flatMap(s => (idOf(s.item) ? [{ ...s, item: idOf(s.item) }] : []))).length || b.card?.kind);
  if (!plan.beats.some(b => b.shots.length)) throw new Error(`${planFile} shows nothing from ${folder}`);
}
// The last safety net for names, on a saved plan too: one the roll knows of (said in a clip, written in a picture) that nobody tagged
// becomes [bleep]; a tagged name, or the owner's, over a shot that person is not in becomes "someone".
const bleeped = bleepNames(plan, items.filter(i => i.desc && !i.desc.sensitive), { tags, owner, free: style.owner === 'on screen' });
t.mark('story');
await writeFile(path.join(work, 'plan.json'), JSON.stringify(plan, null, 2));
await writeFile(path.join(work, 'items.json'), JSON.stringify(items.map(({ frames, file, ...keep }) => keep), null, 2));

const cost = () => `AI cost $${spend.usd.toFixed(4)} (${Object.entries(spend.stages).map(([k, s]) => `${k}: ${s.calls} calls, ${s.in} in / ${s.out} out tokens, $${s.usd.toFixed(4)}`).join('; ') || 'all cached'})`;

if (cmd === 'plan') {
  console.log(JSON.stringify({ plan, ms: t.ms, usd: +spend.usd.toFixed(5), model, effort: plan.effort, spend: spend.stages }, null, 2));
  process.exit(0);
}

let vo = [], voiceLoadMs = 0;
if (style.voice) {
  voiceLoadMs = (await warm) ?? 0;
  t.skip();
  console.log('@stage voice');
  vo = await speakWithBleeps(speak, plan.beats.map(b => b.say), { ...style.voice, dir: path.join(work, 'vo') }, plan.beats.map(b => b.who), cast); // [bleep] is spoken as a bleep
  t.mark('voice');
}

// A song laid over a saved clip is muted: the timeline treats the clip as silent (no ducking, no music stop for it), the mix leaves it out.
const { renderSteps, drawEarly } = await import('./lib/render.mjs'); // where the cut and the render spent their time, for the report
console.log('@stage cut');
for (const m of muted) m.item.hasAudio = false;
const tlOpts = { cast, sfx, overload: style.sfx === 'overload', riser: has('no-riser') ? [] : risers(sfxDir), seed: `${rollSeed}|sfx` };
dump.inputs({ genre: styleId, name: style.name, sub: plan.sub, owner, plan, items, vo: vo.map((v, i) => v && { ...v, text: plan.beats[i].say }), look: style.look,
  look_functions: Object.keys(style.look).filter(k => typeof style.look[k] === 'function'), style_functions: Object.keys(style).filter(k => typeof style[k] === 'function'),
  bed, timeline_opts: tlOpts, muted: muted.map(m => ({ item: m.item.id, why: m.why })), seeds: { roll: rollSeed, sfx: tlOpts.seed, arrange: `${rollSeed}|arrange`, transitions: items.map(i => i.hash).join('|') },
  env: Object.fromEntries(Object.entries(process.env).filter(([k]) => k.startsWith('RUSHES_'))) });
const tl = timeline(plan, items, vo, style.look, bed, tlOpts); // the seed picks the effects (cuePicker)
dump.stage('timeline', tl);
const planCut = { ...plan, beats: tl.beats }; // the beats as the timeline cut them (a chat that shared a beat is a beat of its own): tl's b indexes these
for (const s of tl.shots) if (muted.some(m => m.item.id === s.item)) s.vol = 0;
style.mix?.(tl, planCut); // a genre's own say on the sound (README, "Pacing")
dump.stage('mix', tl);
if (bed?.stems) bed.arrange = arrange(bed, tl, rollSeed, flag('arrange')); // --arrange <name> forces one (README, "Stem beds")
const sprites = process.env.RUSHES_EARLY_SPRITES !== '0' ? drawEarly(tl, style.look, path.join(work, 'sprites')) : null; // the captions' and speakers' sprites, drawn from now on beside the cut (lib/render.mjs)
// A shot censor.mjs works on keeps its piece (RUSHES_NOCUT in lib/render.mjs): every shot of an item with a hand to pixelate, or a name said in it to mute.
const { keepsPiece } = await import('./lib/censor.mjs'), byItem = new Map(items.map(i => [i.id, i]));
const worked = s => keepsPiece(s, byItem.get(s.item));
const uploadBytes = await cut(tl, path.join(work, 'pieces'), worked);
dump.stage('cut', tl);
// A rude gesture: its hand turns to a mosaic on the piece itself (still the phone), and a bleep plays as it comes up.
// A name said in a clip: the clip's sound goes quiet over that line, with a bleep.
const censorAt = performance.now();
const censored = await censorPieces(tl, items);
tl.fx.push(...await bleeps(censored, planCut), ...await muteNames(tl, items, planCut, style.look.clipVol));
renderSteps.censor_ms = Math.round(performance.now() - censorAt);
dump.stage('censor', tl);
t.mark('cut');
console.log('@stage render');

// The genre's dressing: layers over the footage, drawn from the finished timeline (README, "Genre files").
if (style.dress) {
  const byId = new Map(items.map(i => [i.id, i]));
  try {
    tl.layers = (await style.dress({
      W: 1080, H: 1920, total: tl.total, plan: planCut, owner, look: style.look, facts: facts(items.filter(i => i.desc && !i.desc.sensitive)),
      shots: tl.shots.map(s => ({ t0: s.t0, dur: s.dur, kind: s.kind, b: s.b, beat: planCut.beats[s.b], item: byId.get(s.item) ?? null, start: s.start ?? 0, hook: s.hook, payoff: s.payoff, faces: s.faces ?? [], effects: s.effects ?? [], card: s.card ?? null })),
      lines: tl.vos.map(v => ({ t0: v.t0, t1: v.t0 + v.dur, text: v.text, who: v.who, b: v.b })),
      captions: tl.texts.map(x => ({ ...x })),
    })) ?? [];
  } catch (e) { // the story and the voice are paid for: a bug in a genre's dressing costs its dressing, not the reel
    console.error(`the ${styleId} dressing failed (${String(e?.message ?? e).split('\n')[0]}): the reel is made without it`);
    tl.layers = [];
  }
  tl.layers = tl.layers.filter(l => l.tint || ((l.image || l.frames?.length) && l.t1 > l.t0)); // a layer with nothing to show, or no time on screen, is dropped (a tint shows the footage itself)
  { const { soundTime } = await import('./lib/text.mjs'); for (const l of tl.layers) { const e = own[l.sound] ?? sfx[l.sound]; if (e) tl.fx.push({ ...e, name: l.sound, t: soundTime(l) }); } } // a layer's sound fires on the frame it lands (its entrance's contact frame)
}
dump.stage('dress', tl);

// Each chat bubble comes in with an iOS message sound (lib/sounds.mjs), and a genre that opts in gets transitions at some cuts between
// beats (lib/transitions.mjs; a leak's own sound joins the effects). Both before the render: its sound is mixed as it starts.
tl.fx.push(...await chatPings(tl, new Map(items.map(i => [i.id, i])), style.look.chat, sfxDir));
dump.stage('chatPings', tl);
await place(tl, knobOf(styleId), { seed: items.map(i => i.hash).join('|'), dir: path.join(work, 'leaks') });
dump.stage('transitions', tl);
// Every effect (and the riser) at one measured level against the narrator or the bed, its vol a trim on top (levelFx in lib/render.mjs).
await levelFx(tl, style.look).catch(e => console.log(`sound: effects left at their own levels (${String(e?.message ?? e).split('\n')[0]})`));
dump.stage('levelFx', tl); // the timeline as render() gets it (tl.json)

// Every text against its reading time, and the pacing rules the reel still breaks (lib/pace.mjs).
const paced = pace(tl, style.look);

await mkdir(path.join(here, 'out'), { recursive: true });
const out = path.join(here, 'out', `${name}-${styleId}-${plan.sub}.mp4`);
await render(tl, { dir: path.join(work, 'render'), out, look: style.look, bed, early: sprites, ...(style.drawCard ? { drawCard: async (card, c) => { try { return await style.drawCard(card, { ...c, owner, plan: planCut }); } catch (e) { console.error(`the ${styleId} card failed (${String(e?.message ?? e).split('\n')[0]}): a plain card instead`); return plainCard(card); } } } : {}) });
paced.breaks.push(...onFaces(tl)); // T11, once the render has placed every text
dump.stage('render', tl); // what the render added: each shot's grade, still and card files, where every text was placed
await dump.write(tl, { look: style.look, bed, out, extra: { arrange: bed?.arrange ?? null, transitions_knob: knobOf(styleId) } });
t.mark('render');

const WHERE = { ingest: 'phone', describe: 'server, AI', story: 'server, AI', voice: 'server', cut: 'phone', render: 'server' };
const total = Object.values(t.ms).reduce((a, b) => a + b, 0);
const report = {
  out, style: styleId, sub: plan.sub, title: plan.title, premise: plan.premise, spine: plan.spine ?? null, seconds: tl.total, model, engine: engineSha(), // the worker stamps the reel with both
  fits: fit, // null when the genre has no fits(); else { ok, why, sub }
  items: items.length, items_in_roll: inRoll, ingested_from_cache: ingestCached, described_from_cache: cached, skipped, undescribed: undescribed.map(i => i.name), left_out_as_sensitive: sensitive.map(i => i.name),
  shown: [...new Set(tl.shots.map(s => items.find(i => i.id === s.item)?.name).filter(Boolean))], // the files on screen: the worker's skip log marks them used
  ms: { ...t.ms, total }, render_steps: renderSteps, voice_model_load_ms_once: voiceLoadMs, upload_mb: +(uploadBytes / 1e6).toFixed(2),
  describe_calls: describeCalls, // { n, warm_ms, wall_ms, slowest_ms, cache_reads, cache_writes, out_tokens } of this run's note calls (lib/ai.mjs)
  usd: +(spend.usd + voiceUsd()).toFixed(5), voice_usd: +voiceUsd().toFixed(5), spend: spend.stages, // usd is all the reel paid for, so a daily cap sees the voice too
  music: bed ? path.basename(bed.file) : null, music_credit: bed?.credit ?? null, music_bpm: bed?.bpm ?? null, music_stems: bed?.arrange ?? null, fallback: !!plan.fallback,
  sound_credits: [...new Set(tl.fx.filter(e => e.t < tl.total).map(e => soundCredit(e.file)).filter(Boolean))], // a CC BY recording the reel played, shown with the music's
  narrator: voiceUse.by || null, narrator_credits: voiceUse.credits, narrator_fell: voiceUse.fell, // why the style's own voice did not speak it (lib/voice.mjs), else null
  story_drafts: plan.drafts, story_effort: plan.effort ?? null, story_thought: plan.thought ?? null, rule_breaks_left: plan.issues ?? [], rule_breaks_first: plan.firstIssues ?? null, rewrite_dropped_with: plan.rewrite ?? null,
  story_calls: plan.calls ?? null, rule_breaks_first_n: plan.firstIssues?.length ?? null, rule_breaks_left_n: plan.issues?.length ?? null, // { kind: draft|rewrite|patch|aborted (a stream given up on after it began, paid in spend)|skeleton-pick|skeleton-lines|skeleton-patch, ms, first_token_ms, out_tokens, thinking_tokens, hedged } per writer call (lib/ai.mjs story)
  story_path: plan.path ?? null, // RUSHES_STORY_SKELETON set: { used: skeleton|writer, why (the writer ran though asked for), ms, notes (the layout's), lines (which of the three line calls won) }
  script: plan.beats.map(b => `${b.who ? b.who + ': ' : ''}${b.say || b.text}`).filter(Boolean), end_card: plan.end_card,
  sound_effects: tl.fx.map(e => `${e.t.toFixed(1)}s ${e.name}`), riser: !!tl.riser, music_stop: tl.music.some(m => m.gain === 0),
  shot_effects: tl.shots.flatMap(s => (s.effects ?? []).map(e => `${(s.t0 + e.at).toFixed(1)}s ${e.kind}${e.hard ? ' (pace)' : ''}`)),
  transitions: tl.transitions ?? [], // [{ t (the cut), kind, from, to, dir, leak }]
  cards: tl.shots.filter(s => s.kind === 'card').map(s => `${s.t0.toFixed(1)}s ${s.card.kind}: ${s.card.text}`), dress_layers: (tl.layers ?? []).length, owner: owner || null,
  pace_breaks: paced.breaks, talk_share: paced.talk, texts: paced.texts, // texts: when each was up (at, up) and how long it needed to be read (need, or 'spoken')
  // notes v7: what code did with them (no face numbers, no names but the ones typed into the cast list)
  funny: items.filter(i => i.desc?.funny_score).sort((a, b) => b.desc.funny_score - a.desc.funny_score).map(i => `${i.id} ${i.desc.funny_score} (${i.desc.funny_raw}) ${i.desc.funny_why ?? ''}`.trim()),
  filters: items.filter(i => i.desc?.filter).map(i => i.id),
  muted_music: muted.map(m => `${m.item.name}: ${m.why}`),
  censored: [...new Set(censored.map(c => c.item.name))], names_bleeped_after_story: bleeped,
  cast: roster ? { people: roster.people.length, by: roster.by === 'sface' ? 'sface' : 'feature print (no face model, so people may be split: tools/get-face-model.sh)', tagged: Object.keys(tags ?? {}).length, per_item: Object.fromEntries(items.filter(i => i.people?.length).map(i => [i.id, i.people])) } : null,
};
await writeFile(out.replace(/\.mp4$/, '.json'), JSON.stringify(report, null, 2));
await writeFile(out.replace(/\.mp4$/, '.plan.json'), JSON.stringify({ ...plan, items: Object.fromEntries(items.map(i => [i.id, i.hash])) }, null, 2)); // render it again with --plan
// RUSHES_TIMELINE=1 (the Studio): what was placed where, in seconds, for its SharedCut copy of the reel (studio/sharedcut.mjs). Off by
// default: the worker takes the first <job>-*.json that is not .plan.json as the report. Paths are this machine's; files stay in work/.
if (process.env.RUSHES_TIMELINE === '1') await writeFile(out.replace(/\.mp4$/, '.timeline.json'), JSON.stringify({
  total: tl.total, music: bed ? (bed.arrange ? { ...bed.arrange, vol: style.look.bedVol ?? null } : { file: bed.file, vol: style.look.bedVol ?? null }) : null, rules: tl.music, // stems: no one file, so SharedCut leaves the music out
  shots: tl.shots.map(s => ({ b: s.b, kind: s.kind, item: s.item, src: s.src ?? null, t0: s.t0, dur: s.dur, start: s.start ?? 0, vol: s.vol ?? null, card: s.card ? { kind: s.card.kind, text: s.card.text ?? '' } : null, effects: s.effects ?? [] })),
  vos: tl.vos.map(v => ({ b: v.b, who: v.who, text: v.text, file: v.file, t0: v.t0, dur: v.dur })),
  fx: tl.fx.map(e => ({ name: e.name, file: e.file ?? null, t: e.t, vol: e.vol ?? 1 })),
  transitions: tl.transitions ?? [],
  texts: tl.texts.map(x => ({ role: x.role, text: x.text, t0: x.t0, t1: x.t1, who: x.who ?? '' })),
}, null, 2));

console.log(`\nRUSHES  ${style.name} / ${plan.sub}  "${plan.title}"  ${tl.total.toFixed(1)} s`);
console.log(`premise: ${plan.premise}`);
for (const b of plan.beats) console.log(`  ${b.hold}s ${b.who ? b.who + ': ' : ''}${b.say ? '\u{1F399} ' + b.say : ''}${b.say && b.text ? '  ' : ''}${b.text ? '[' + b.text + ']' : ''}${b.sfx?.length ? '  {' + b.sfx.join(', ') + '}' : ''}${b.effects?.length ? '  <' + b.effects.map(e => e.at >= 0 ? `${e.kind}@${e.at}` : e.kind).join(', ') + '>' : ''}  <- ${b.card?.kind ? `card ${b.card.kind}: "${b.card.text}"` : b.shots.map(s => `${s.item}@${s.start}`).join(', ')}`);
if (plan.end_card) console.log(`  end card: ${plan.end_card}`);
console.log('\nstage       ms  where');
for (const [k, v] of Object.entries(t.ms)) console.log(`${k.padEnd(9)}${String(v).padStart(6)}  ${WHERE[k]}${k === 'describe' ? ` (${items.length - cached} new, ${cached} cached)` : ''}`);
console.log(`${'total'.padEnd(9)}${String(total).padStart(6)}`);
if (voiceLoadMs) console.log(`(narrator model load, once per server start: ${voiceLoadMs} ms)`);
console.log(`upload from phone: ${(uploadBytes / 1e6).toFixed(1)} MB   music: ${bed ? bed.credit : 'none'}`);
console.log(`${cost()}${voiceUsd() ? `; voice $${voiceUsd().toFixed(4)}` : ''}`);
console.log(paced.breaks.length ? `pacing breaks:\n${paced.breaks.map(x => `  ${x}`).join('\n')}` : 'pacing: clean');
if (plan.drafts > 1 || plan.issues?.length) console.log(`story drafts: ${plan.drafts}${plan.issues?.length ? `, still breaks: ${plan.issues.join(' | ')}` : ', rule check clean'}`);
if (voiceUse.by) console.log(`narrator: ${voiceUse.by}${voiceUse.credits ? `, ${voiceUse.credits} ${voiceUse.by.startsWith('fish') ? 'Fish Audio bytes' : 'ElevenLabs credits'}` : ''}`);
if (skipped.length) console.log('skipped files:', skipped.map(s => `${s.name} (${s.why})`).join(', '));
if (sensitive.length) console.log('left out as sensitive:', sensitive.map(i => `${i.name} (${i.desc.sensitive_why})`).join(', '));
if (muted.length) console.log('music muted (a song laid over the clip):', muted.map(m => `${m.item.name} (${m.why})`).join(', '));
if (censored.length) console.log('censored (hand pixelated, bleep):', [...new Set(censored.map(c => c.item.name))].join(', '));
console.log(`\n${out}`);
if (has('clean')) await rm(work, { recursive: true, force: true, maxRetries: 3 }).catch(() => {}); // a server passes --clean so nothing of the roll stays behind (the worker deletes the folder too: a reel made is never failed by its clean-up)
await unloadVoice(); // then Node exits by itself. Calling process.exit() here crashes the voice library's threads.
