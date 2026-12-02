#!/usr/bin/env node
// RUSHES engine: one command turns a folder of photos and clips into a finished reel.
//
//   node rushes.mjs make <folder> --style recap|oneline|nature|story|quandale|familyguy|tiktokvoice|roast
//                                 [--music song.mp3|none [--bpm 120]] [--sub id] [--caps pill] [--no-riser] [--model sonnet|haiku|opus]
//                                 [--effort low|medium|high] [--avoid id,id] [--used "title|word|line"]
//                                 [--fresh] [--clean] [--name x] [--pack file.mjs] [--plan saved.plan.json]
//   node rushes.mjs plan <folder> ...   same, but stops after the story and prints the plan (no video)
//   --plan file: render a saved plan (every run saves one next to its report) with no story call. Spoken lines come from cache/tts.
//
// Stages, and where each one runs in the real app:
//   ingest (phone) -> describe (server, AI) -> story (server, AI) -> voice (server) -> cut (phone) -> render (server)
import path from 'node:path';
import { mkdir, writeFile, readFile, rm, access } from 'node:fs/promises';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { timer } from './lib/ff.mjs';
import { ingest } from './lib/ingest.mjs';
import { describe, story, spend, MODELS } from './lib/ai.mjs';
import { beatOf } from './lib/beat.mjs';
import { loadVoice, speak, unloadVoice, cloudVoice, fishVoice, voiceUse } from './lib/voice.mjs';
import { timeline, cut, render } from './lib/render.mjs';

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
if (!['make', 'plan'].includes(cmd) || !folderArg) {
  console.error('usage: node rushes.mjs make|plan <folder> --style recap|oneline|nature|story|quandale|familyguy|tiktokvoice|roast [--music song.mp3] [--caps pill] [--no-riser] [--fresh]');
  process.exit(1);
}

const folder = path.resolve(folderArg);
const styleId = flag('style', 'recap');
const packFile = path.resolve(flag('pack', path.join(here, 'lib', 'styles.mjs')));
const pack = await import(pathToFileURL(packFile).href);
const style = pack.styles[styleId];
if (!style) { console.error(`no style "${styleId}" in ${packFile}. Styles: ${Object.keys(pack.styles).join(', ')}`); process.exit(1); }
const subFlag = flag('sub', 'auto');
if (subFlag !== 'auto' && !style.subs.some(s => s.id === subFlag)) { console.error(`no variant "${subFlag}" in style "${styleId}". Variants: ${style.subs.map(s => s.id).join(', ')}`); process.exit(1); }
if (flag('caps') === 'pill') for (const role of ['hook', 'caption', 'end']) style.look[role] = pack.pill(style.look[role]);

// Your own sound effects and speaker pictures live in folders that are never committed (see .gitignore).
//   assets/sfx-local/sfx.json   { "vine-boom": { "file": "vine-boom.mp3", "when": "something lands", "only": ["quandale"], "vol": 0.8 } }
//   assets/characters-local/<who>.png   shown while that speaker talks
const exists = f => access(f).then(() => true, () => false);
const sfxDir = path.join(here, 'assets', 'sfx-local');
const sfx = {};
if (style.sfx) {
  try {
    for (const [n, e] of Object.entries(JSON.parse(await readFile(path.join(sfxDir, 'sfx.json'), 'utf8')))) {
      if ((!e.only || e.only.includes(styleId)) && await exists(path.join(sfxDir, e.file))) sfx[n] = { ...e, file: path.join(sfxDir, e.file) };
    }
  } catch { /* no effects folder yet: the style runs without them */ }
}
const cast = {};
for (const [who, c] of Object.entries(style.cast ?? {})) {
  const image = path.join(here, 'assets', 'characters-local', `${who}.png`);
  cast[who] = { ...c, image: await exists(image) ? image : null };
}
const modelFlag = flag('model', 'sonnet');
const model = MODELS[modelFlag] ?? modelFlag;
const name = flag('name', path.basename(folder)).replace(/[^\w-]/g, '_').slice(0, 64); // used in file names
const work = path.join(here, 'work', `${name}-${styleId}`);
await mkdir(work, { recursive: true });

const t = timer();
let { items, skipped } = await ingest(folder, work);
t.mark('ingest');
if (!items.length) {
  const why = skipped.slice(0, 5).map(s => `${s.name}: ${s.why}`).join('; ') + (skipped.length > 5 ? `; and ${skipped.length - 5} more` : '');
  console.error(`no usable photos or videos in ${folder}${why ? ` (${why})` : ''}`);
  process.exit(1);
}

// ponytail: a huge roll is thinned to 60 items spread evenly over its time span before any AI sees it.
// Once the app exists the phone sends its own pick and describes items through the day.
const inRoll = items.length;
if (inRoll > 60) items = Array.from({ length: 60 }, (_, k) => items[Math.round((k * (inRoll - 1)) / 59)]);

const { cached } = await describe(items, { cacheDir: path.join(here, 'cache', 'desc'), fresh: has('fresh') });
t.mark('describe');
const undescribed = items.filter(i => !i.desc);
const sensitive = items.filter(i => i.desc?.sensitive);
if (undescribed.length + sensitive.length === items.length) {
  throw new Error(`nothing usable in this roll: ${sensitive.length} left out as sensitive, ${undescribed.length} could not be described${undescribed.length ? ` (${undescribed[0].descError})` : ''}`);
}

// A real server loads the local narrator once at start and keeps it in memory, so loading is timed apart.
// With the cloud narrator (ElevenLabs) there is nothing to load; the local one then loads only if the cloud fails.
// It starts here, while the story is being written: started earlier, its half second was counted as describe time.
const loadStart = performance.now();
const usesFish = fishVoice() && (style.voice?.fish || style.cast);
const warm = style.voice && cmd === 'make' && !usesFish && (!cloudVoice() || style.voice.fish || style.cast) ? loadVoice().then(() => Math.round(performance.now() - loadStart)) : null;
warm?.catch(() => {});

// A saved plan skips the writer entirely: free, so the look of a reel can be worked on by rendering the same plan again.
const planFile = flag('plan');
const plan = planFile ? JSON.parse(await readFile(path.resolve(planFile), 'utf8')) : await story(items, style, {
  sub: subFlag, model, effort: flag('effort', 'high'),
  seed: Math.floor(Date.now() / 864e5), // a style with several variants moves to the next one each day
  used: flag('used', '').split('|').filter(Boolean),
  sfx: Object.entries(sfx).map(([name, e]) => ({ name, when: e.when ?? '' })),
  avoid: flag('avoid', '').split(',').filter(Boolean),
  ...(pack.WRITER ? { writer: pack.WRITER } : {}),
});
if (planFile) { // a saved plan may come from another roll or be edited by hand: only usable items of this roll are shown
  const ok = new Set(items.filter(i => i.desc && !i.desc.sensitive).map(i => i.id));
  plan.beats = plan.beats.filter(b => (b.shots = (b.shots ?? []).filter(s => ok.has(s.item))).length || b.card?.kind);
  if (!plan.beats.length) throw new Error(`${planFile} shows nothing from ${folder}`);
}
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
  vo = await speak(plan.beats.map(b => b.say), { ...style.voice, dir: path.join(work, 'vo') }, plan.beats.map(b => b.who), cast);
  t.mark('voice');
}

// Music: your own song with --music (tempo found by listening, or given with --bpm), none with --music none, otherwise the style's track.
let bed = null;
if (flag('music') === 'none') { /* no music */ } else if (flag('music')) {
  const file = path.resolve(flag('music'));
  const beat = flag('bpm') ? { bpm: Number(flag('bpm')), first: 0 } : await beatOf(file);
  bed = { file, bpm: beat.bpm, start: Number(flag('music-start', beat.first)), credit: path.basename(file) };
} else {
  try {
    // A bed is one track or a list. From a list each roll gets one track (the same roll keeps it), and a track marked rare comes up for about one roll in ten.
    const all = [JSON.parse(await readFile(path.join(here, 'assets', 'music', 'beds.json'), 'utf8'))[style.bed] ?? []].flat();
    const h = [...name].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7), usual = all.filter(x => !x.rare), rare = all.filter(x => x.rare);
    const b = rare.length && (h % 10 === 0 || !usual.length) ? rare[h % rare.length] : usual[h % usual.length];
    if (b) bed = { ...b, file: path.join(here, 'assets', 'music', b.file) };
  } catch { /* no music file: the reel is made without a bed */ }
}

const tl = timeline(plan, items, vo, style.look, bed, { cast, sfx, overload: style.sfx === 'overload', riser: !has('no-riser') });
const uploadBytes = await cut(tl, path.join(work, 'pieces'));
t.mark('cut');

await mkdir(path.join(here, 'out'), { recursive: true });
const out = path.join(here, 'out', `${name}-${styleId}-${plan.sub}.mp4`);
await render(tl, { dir: path.join(work, 'render'), out, look: style.look, bed });
t.mark('render');

const WHERE = { ingest: 'phone', describe: 'server, AI', story: 'server, AI', voice: 'server', cut: 'phone', render: 'server' };
const total = Object.values(t.ms).reduce((a, b) => a + b, 0);
const report = {
  out, style: styleId, sub: plan.sub, title: plan.title, premise: plan.premise, seconds: tl.total, model,
  items: items.length, items_in_roll: inRoll, described_from_cache: cached, skipped, undescribed: undescribed.map(i => i.name), left_out_as_sensitive: sensitive.map(i => i.name),
  ms: { ...t.ms, total }, voice_model_load_ms_once: voiceLoadMs, upload_mb: +(uploadBytes / 1e6).toFixed(2),
  usd: +spend.usd.toFixed(5), spend: spend.stages, music: bed ? path.basename(bed.file) : null, music_credit: bed?.credit ?? null, music_bpm: bed?.bpm ?? null, fallback: !!plan.fallback,
  narrator: voiceUse.by || null, narrator_credits: voiceUse.credits,
  story_drafts: plan.drafts, story_effort: plan.effort ?? null, story_thought: plan.thought ?? null, rule_breaks_left: plan.issues ?? [],
  script: plan.beats.map(b => `${b.who ? b.who + ': ' : ''}${b.say || b.text}`).filter(Boolean), end_card: plan.end_card,
  sound_effects: tl.fx.map(e => `${e.t.toFixed(1)}s ${e.name}`), riser: !!tl.riser, music_stop: tl.music.some(m => m.gain === 0),
};
await writeFile(out.replace(/\.mp4$/, '.json'), JSON.stringify(report, null, 2));
await writeFile(out.replace(/\.mp4$/, '.plan.json'), JSON.stringify(plan, null, 2)); // render it again with --plan

console.log(`\nRUSHES  ${style.name} / ${plan.sub}  "${plan.title}"  ${tl.total.toFixed(1)} s`);
console.log(`premise: ${plan.premise}`);
for (const b of plan.beats) console.log(`  ${b.hold}s ${b.who ? b.who + ': ' : ''}${b.say ? '\u{1F399} ' + b.say : ''}${b.say && b.text ? '  ' : ''}${b.text ? '[' + b.text + ']' : ''}${b.sfx?.length ? '  {' + b.sfx.join(', ') + '}' : ''}  <- ${b.shots.map(s => `${s.item}@${s.start}`).join(', ')}`);
if (plan.end_card) console.log(`  end card: ${plan.end_card}`);
console.log('\nstage       ms  where');
for (const [k, v] of Object.entries(t.ms)) console.log(`${k.padEnd(9)}${String(v).padStart(6)}  ${WHERE[k]}${k === 'describe' ? ` (${items.length - cached} new, ${cached} cached)` : ''}`);
console.log(`${'total'.padEnd(9)}${String(total).padStart(6)}`);
if (voiceLoadMs) console.log(`(narrator model load, once per server start: ${voiceLoadMs} ms)`);
console.log(`upload from phone: ${(uploadBytes / 1e6).toFixed(1)} MB   music: ${bed ? bed.credit : 'none'}`);
console.log(cost());
if (plan.drafts > 1 || plan.issues?.length) console.log(`story drafts: ${plan.drafts}${plan.issues?.length ? `, still breaks: ${plan.issues.join(' | ')}` : ', rule check clean'}`);
if (voiceUse.by) console.log(`narrator: ${voiceUse.by}${voiceUse.credits ? `, ${voiceUse.credits} ${voiceUse.by.startsWith('fish') ? 'Fish Audio bytes' : 'ElevenLabs credits'}` : ''}`);
if (skipped.length) console.log('skipped files:', skipped.map(s => `${s.name} (${s.why})`).join(', '));
if (sensitive.length) console.log('left out as sensitive:', sensitive.map(i => `${i.name} (${i.desc.sensitive_why})`).join(', '));
console.log(`\n${out}`);
if (has('clean')) await rm(work, { recursive: true, force: true }); // a server passes --clean so nothing of the roll stays behind
await unloadVoice(); // then Node exits by itself. Calling process.exit() here crashes the voice library's threads.
