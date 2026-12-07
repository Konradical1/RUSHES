// "Edit in SharedCut" for the RUSHES Studio: a reel rebuilt as an editable SharedCut timeline, and the owner's edits read back
// as plain-English change lines for a session that improves the engine.
//
//   exportRun(run, ctx) -> { url, projectId, projectName, folderId, exportedAt, edit, baseline, private, media }
//   readBack(run)       -> { edits: ['voice line b3 moved +0.40 s (now 15.81 s)', ...], raw }
//
//   node studio/sharedcut.mjs export <timeline.json> [--name "project name"]
//   node studio/sharedcut.mjs read <projectId | baseline.json>
//   node studio/sharedcut.mjs check                       (offline self-check of the diff)
//
// Input: studio/server.mjs's run.json ({ id, genre, roll, files: { timeline } }, the .timeline.json a make writes with RUSHES_TIMELINE=1)
// and its ctx ({ runDir, roll: { label } }). Project name "RUSHES <genre> <roll label> <run id>". The baseline (the edit sent plus
// what each clip stands for) goes to ctx.runDir/sharedcut-baseline.json, else studio-local/sharedcut/<run id>/.
//
// SharedCut runs on another machine (SHAREDCUT_SSH, default "dell"): media are cut small here, copied there with scp, and
// studio/sharedcut-dell.mjs does the API work there (import-folder.mjs, build-timeline.mjs, the private "RUSHES reels" folder).
// If that machine has no agent session, one is minted for SHAREDCUT_EMAIL or studio-local/sharedcut.json {"email"} (never committed).
//
// Not carried over (the timeline does not say): the music's in-point in its song (starts at 0 here), the style's default
// clip/fx levels (a null vol is 0 dB), shot effects (punch, zoom...: listed in the clip name), card graphics (a text clip).
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { copyFile, mkdir, readFile, readdir, rm, writeFile } from 'node:fs/promises';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const run$ = promisify(execFile);
const here = path.dirname(fileURLToPath(import.meta.url));
const LOCAL = path.join(here, '..', 'studio-local');
const SSH = process.env.SHAREDCUT_SSH ?? 'dell';
const REMOTE = (process.env.SHAREDCUT_REMOTE_DIR ?? 'C:/Users/konra/rushes-sharedcut').replace(/\\/g, '/');
const SITE = process.env.SHAREDCUT_SITE ?? 'https://sharedcut.com';
const EPS = 0.02; // seconds: smaller differences are rounding, not edits

const safe = s => String(s ?? '').replace(/[^\w-]/g, '_').slice(0, 60);
const db = v => (v == null ? 0 : v <= 0.001 ? -60 : Math.max(-60, Math.min(12, +(20 * Math.log10(v)).toFixed(1))));
const s1 = n => String(+n.toFixed(2));
const sign = n => `${n >= 0 ? '+' : '-'}${s1(Math.abs(n))}`;
const clipText = c => { try { return JSON.parse(c.properties?.textDocument).runs.map(r => r.text).join(''); } catch { return null; } };
const short = (t, n = 60) => (t.length > n ? t.slice(0, n - 1) + '…' : t);

// ---- the edit -------------------------------------------------------------------------------------------------------------------
const TEXT = { hook: { y: 0.3, size: 110 }, caption: { y: 0.68, size: 78 }, end: { y: 0.42, size: 96 }, card: { y: 0.4, size: 84 } };
const textDoc = (text, role) => ({
  runs: [{ text, style: { fontFamily: 'Helvetica Neue', fontSize: TEXT[role].size, fontWeight: 800, italic: false, underline: false, letterSpacing: 0, color: '#ffffff' } }],
  x: 0.08, y: TEXT[role].y, width: 0.84, height: 0.2, align: 'center', lineHeight: 1.15, opacity: 100, outlineWidth: 10, outlineColor: '#000000',
});

/** The music's level as gain keys: the engine's rules (duck to `gain`, over `fade` s if given) on top of its base level. */
export function musicKeys(base, rules = []) {
  const keys = [[0, base, 'hold']];
  for (const r of [...rules].sort((a, b) => a.t0 - b.t0)) {
    const low = Math.max(-60, base + db(r.gain));
    if (r.fade) keys.push([r.t0, base, 'linear'], [r.t0 + r.fade, low, 'hold']); else keys.push([r.t0, low, 'hold']);
    keys.push([r.t1, base, 'hold']);
  }
  const out = [];
  for (const k of keys) { k[0] = +k[0].toFixed(3); if (out.length && k[0] <= out.at(-1)[0]) out[out.length - 1] = k; else out.push(k); }
  return out.length > 1 ? out : null;
}

/**
 * Pure: the build-timeline.mjs edit for a timeline, the files to stage (name -> how to make it) and what each clip stands for.
 * Media are named by position, never by the roll's file names.
 */
export function planEdit(tl, projectName) {
  const files = [], meta = {}, clips = [], text = [];
  const ext = f => path.extname(f).toLowerCase();
  const lineOf = b => tl.vos.find(v => v.b === b)?.text;
  tl.shots.forEach((s, i) => {
    const id = `s${i}`, label = [`b${s.b} ${s.item}`, lineOf(s.b) && `"${short(lineOf(s.b), 120)}"`, s.effects?.length && `[${s.effects.map(e => e.kind).join(', ')}]`].filter(Boolean).join(' · ');
    if (s.kind === 'video' && s.src) {
      const from = Math.max(0, s.start - 0.5), name = `${id}-b${s.b}-${safe(s.item)}.mp4`;
      files.push({ name, make: 'cut', src: s.src, from, length: s.start - from + s.dur + 0.5 });
      clips.push({ id, track: 'v1', media: name, name: label, start: s.t0, in: s.start - from, duration: s.dur, properties: { gain: db(s.vol) } });
      meta[id] = { what: 'shot', b: s.b, item: s.item, offset: from };
    } else if (s.kind === 'photo' && s.src) {
      const name = `${id}-b${s.b}-${safe(s.item)}.jpg`;
      files.push({ name, make: 'photo', src: s.src });
      clips.push({ id, track: 'v1', media: name, name: label, start: s.t0, in: 0, duration: s.dur });
      meta[id] = { what: 'shot', b: s.b, item: s.item, offset: 0 };
    } else {
      const words = s.card?.text || `[${s.card?.kind ?? 'card'} card ${s.item ?? ''}]`.replace(' ]', ']');
      text.push({ id, track: 'v2', name: label, start: s.t0, duration: s.dur, doc: textDoc(words, 'card') });
      meta[id] = { what: 'card', b: s.b, kind: s.card?.kind ?? 'card', text: words };
    }
  });
  tl.vos.forEach((v, i) => {
    const id = `vo${i}`, name = `${id}-b${v.b}${ext(v.file) || '.wav'}`;
    files.push({ name, make: 'copy', src: v.file });
    clips.push({ id, track: 'a1', media: name, name: `b${v.b}${v.who ? ` (${v.who})` : ''}: ${v.text}`.slice(0, 255), start: v.t0, in: 0, duration: v.dur });
    meta[id] = { what: 'vo', b: v.b, who: v.who, text: v.text };
  });
  tl.fx.filter(e => e.file).forEach((e, i) => {
    const id = `fx${i}`, name = `${id}-${safe(e.name)}${ext(e.file) || '.wav'}`;
    files.push({ name, make: 'copy', src: e.file });
    clips.push({ id, track: 'a2', media: name, name: `sfx ${e.name}`, start: e.t, in: 0, duration: null, properties: { gain: db(e.vol) } });
    meta[id] = { what: 'fx', name: e.name };
  });
  if (tl.music?.file) {
    const name = `music${ext(tl.music.file) || '.m4a'}`, base = db(tl.music.vol ?? 0.3), keys = musicKeys(base, tl.rules);
    files.push({ name, make: 'copy', src: tl.music.file });
    clips.push({ id: 'music', track: 'a3', media: name, name: 'music bed', start: 0, in: 0, duration: tl.total, properties: { gain: base }, ...(keys ? { gain: keys } : {}) });
    meta.music = { what: 'music' };
  }
  tl.texts.forEach((x, i) => {
    const id = `tx${i}`, role = TEXT[x.role] ? x.role : 'caption';
    text.push({ id, track: 'v3', name: `${x.role}${x.who ? ` (${x.who})` : ''}: ${x.text}`.slice(0, 255), start: x.t0, duration: Math.max(0.1, x.t1 - x.t0), doc: textDoc(x.text, role) });
    meta[id] = { what: 'text', role: x.role, who: x.who, text: x.text };
  });
  const edit = {
    project: projectName,
    tracks: [
      { id: 'v1', name: 'Shots', kind: 'video', number: 1, gain: 0 },
      { id: 'v2', name: 'Cards', kind: 'video', number: 2, gain: 0 },
      { id: 'v3', name: 'Captions', kind: 'video', number: 3, gain: 0 },
      { id: 'a1', name: 'Voice', kind: 'audio', number: 1, gain: 0 },
      { id: 'a2', name: 'SFX', kind: 'audio', number: 2, gain: 0 },
      { id: 'a3', name: 'Music', kind: 'audio', number: 3, gain: 0 },
    ],
    clips, text,
  };
  return { edit, files, meta };
}

// ---- media + transport ----------------------------------------------------------------------------------------------------------
const ssh = async (command, opts = {}) => (await run$('ssh', [SSH, command], { maxBuffer: 64 << 20, timeout: 15 * 60_000, ...opts })).stdout;
async function dell(...args) {
  let out;
  try { out = await ssh(`node ${REMOTE}/sharedcut-dell.mjs ${args.join(' ')}`); } catch (e) { out = e.stdout ?? ''; if (!out.trim()) throw new Error(`SharedCut helper failed: ${e.stderr?.slice(-500) || e.message}`); }
  const result = JSON.parse(out.trim().split('\n').at(-1));
  if (result.error) { const err = new Error(`SharedCut: ${result.error}`); err.code = result.error; throw err; }
  return result;
}
async function withSession(...args) {
  try { return await dell(...args); } catch (e) {
    if (e.code !== 'NO_SESSION') throw e;
    const email = process.env.SHAREDCUT_EMAIL ?? (existsSync(path.join(LOCAL, 'sharedcut.json')) && JSON.parse(await readFile(path.join(LOCAL, 'sharedcut.json'), 'utf8')).email);
    if (!email) throw new Error('SharedCut has no agent session: set SHAREDCUT_EMAIL or studio-local/sharedcut.json {"email"}.');
    await dell('mint', email);
    return dell(...args);
  }
}
const seconds = async f => Number((await run$('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', f])).stdout) || 1;
async function stage(file, dir) {
  const out = path.join(dir, file.name);
  if (file.make === 'copy') await copyFile(file.src, out);
  else if (file.make === 'photo') await run$('sips', ['-s', 'format', 'jpeg', '-Z', '1920', file.src, '--out', out]);
  else {
    // A small upright 1080-wide H.264 of the shot's window. HDR (HLG/PQ) stays 10-bit and tagged: SharedCut tone-maps it on import.
    const trc = (await run$('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=color_transfer', '-of', 'csv=p=0', file.src])).stdout.trim();
    const hdr = ['arib-std-b67', 'smpte2084'].includes(trc);
    await run$('ffmpeg', ['-v', 'error', '-y', '-ss', file.from.toFixed(3), '-i', file.src, '-t', file.length.toFixed(3),
      '-vf', `scale=1080:-2,format=${hdr ? 'yuv420p10le' : 'yuv420p'}`, '-r', '30', '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '21',
      ...(hdr ? ['-color_primaries', 'bt2020', '-color_trc', trc, '-colorspace', 'bt2020nc'] : []),
      '-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart', out], { timeout: 10 * 60_000 });
  }
  return out;
}

const timelineOf = run => run?.files?.timeline ?? run?.outputs?.timeline ?? run?.timeline;
const idOf = run => safe(run.runId ?? run.id ?? path.basename(timelineOf(run) ?? 'run', '.timeline.json'));
const dirOf = (run, ctx) => ctx?.runDir ?? path.join(LOCAL, 'sharedcut', idOf(run));

export async function exportRun(run, ctx = {}) {
  const t0 = Date.now(), file = timelineOf(run);
  if (!file || !existsSync(file)) throw new Error('This run has no .timeline.json (make it with RUSHES_TIMELINE=1).');
  const tl = JSON.parse(await readFile(file, 'utf8')), runId = idOf(run);
  const roll = ctx.roll?.label ?? run.roll ?? '';
  const projectName = ctx.name ?? ['RUSHES', run.genre ?? run.style, roll, runId].filter(Boolean).join(' ').replace(/\s+/g, ' ').slice(0, 80);
  const { edit, files, meta } = planEdit(tl, projectName);

  const dir = dirOf(run, ctx), media = path.join(dir, 'sharedcut-media');
  await rm(media, { recursive: true, force: true }); await mkdir(media, { recursive: true });
  const staged = await Promise.all(files.map(f => stage(f, media)));
  for (const c of edit.clips) { // a whole sfx; the bed no longer than its file
    if (c.duration == null) c.duration = +(await seconds(path.join(media, c.media))).toFixed(3);
    else if (c.id === 'music') c.duration = Math.min(c.duration, +(await seconds(path.join(media, c.media))).toFixed(3));
  }
  await writeFile(path.join(media, '..', 'sharedcut-edit.json'), JSON.stringify(edit, null, 1));

  const remote = `${REMOTE}/${runId}`;
  await ssh(`Remove-Item -Recurse -Force -ErrorAction SilentlyContinue ${remote}; New-Item -Force -ItemType Directory ${remote}/media | Out-Null`);
  await run$('scp', ['-q', path.join(here, 'sharedcut-dell.mjs'), `${SSH}:${REMOTE}/`]);
  await run$('scp', ['-q', path.join(dir, 'sharedcut-edit.json'), `${SSH}:${remote}/edit.json`]);
  await run$('scp', ['-q', ...staged, `${SSH}:${remote}/media/`], { timeout: 15 * 60_000 });
  const r = await withSession('export', remote);
  await rm(media, { recursive: true, force: true });

  const result = { url: `${SITE}/project/${encodeURIComponent(r.projectId)}`, projectId: r.projectId, projectName: r.projectName, folderId: r.folderId,
    exportedAt: new Date().toISOString(), private: r.private, media: r.media, seconds: Math.round((Date.now() - t0) / 1000), edit };
  const baseline = path.join(dir, 'sharedcut-baseline.json');
  await writeFile(baseline, JSON.stringify({ ...result, runId, timeline: file, meta }, null, 1));
  return { ...result, baseline };
}

// ---- read-back ------------------------------------------------------------------------------------------------------------------
const describe = m => !m ? 'clip' : m.what === 'shot' ? `shot b${m.b} (${m.item})` : m.what === 'card' ? `card b${m.b} (${m.kind})`
  : m.what === 'vo' ? `voice line b${m.b}${m.who ? ` (${m.who})` : ''}` : m.what === 'fx' ? `sfx ${m.name}` : m.what === 'music' ? 'music bed'
  : `${m.role === 'end' ? 'end text' : m.role} '${short(m.text)}'`;

/** Pure: plain-English change lines, by time, between the clips sent (edit + meta) and the timeline now (sharedcut-dell.mjs state). */
export function diff(base, now) {
  const sent = new Map([...base.edit.clips, ...base.edit.text].map(c => [c.id, c]));
  const trackName = Object.fromEntries(now.tracks.map(t => [t.id, t.name || `${t.kind} ${t.number}`]));
  const mediaName = Object.fromEntries(now.media.map(m => [m.id, m.name]));
  const lines = [];
  const say = (t, text) => lines.push({ t, text });
  const seen = new Set();
  for (const c of now.clips) {
    const was = c.base && sent.get(c.base);
    if (!was) {
      const words = clipText(c);
      say(c.start, words != null ? `added text '${short(words)}' at ${s1(c.start)} s for ${s1(c.duration)} s on ${trackName[c.trackId]}`
        : `added ${mediaName[c.mediaId] ?? c.name} on ${trackName[c.trackId]} at ${s1(c.start)} s (${s1(c.duration)} s from ${s1(c.sourceIn)} s)`);
      continue;
    }
    seen.add(c.base);
    const m = base.meta[c.base], what = describe(m), at = c.start;
    const wasIn = was.in ?? 0, shift = (c.start - was.start) - (c.sourceIn - wasIn); // a head trim moves start and in-point together
    if (Math.abs(shift) > EPS) say(at, `${what} moved ${sign(shift)} s (now at ${s1(c.start)} s)`);
    if (Math.abs(c.duration - was.duration) > EPS || Math.abs(c.sourceIn - wasIn) > EPS) {
      say(at, m?.what === 'shot' ? `${what} trimmed: now ${s1(c.duration)} s from ${s1(c.sourceIn + (m.offset ?? 0))} s (was ${s1(was.duration)} s from ${s1(wasIn + (m.offset ?? 0))} s)`
        : was.media ? `${what} trimmed: now ${s1(c.duration)} s from ${s1(c.sourceIn)} s (was ${s1(was.duration)} s from ${s1(wasIn)} s)`
        : `${what} now lasts ${s1(c.duration)} s (was ${s1(was.duration)} s)`);
    }
    const tr = base.trackIds?.[was.track];
    if (tr && tr !== c.trackId) say(at, `${what} moved to track ${trackName[c.trackId]}`);
    if (c.disabled) say(at, `${what} disabled`);
    const g0 = was.properties?.gain ?? 0, g1 = c.properties?.gain ?? 0;
    if (Math.abs(g1 - g0) > 0.05) say(at, `${what} gain ${s1(g0)} -> ${s1(g1)} dB`);
    for (const [k, v] of Object.entries(c.properties ?? {})) {
      if (['gain', 'textDocument', 'captionSet'].includes(k)) continue;
      const v0 = was.properties?.[k] ?? DEFAULTS[k];
      if (v0 !== undefined && v !== v0) say(at, `${what} ${k} ${v0} -> ${v}`);
    }
    const keysNow = JSON.stringify((c.keyframes?.['properties.gain'] ?? []).map(k => [+k.time.toFixed(2), +(+k.value).toFixed(1)]));
    const keysWas = JSON.stringify((was.gain ?? []).map(k => [+k[0].toFixed(2), +(+k[1]).toFixed(1)]));
    if (keysNow !== keysWas) say(at, `${what} level keys changed: ${keysNow === '[]' ? 'removed' : keysNow.replace(/\],\[/g, '] [')} (time s, dB)`);
    if (Object.keys(c.keyframes ?? {}).some(k => k !== 'properties.gain')) say(at, `${what} got keyframes: ${Object.keys(c.keyframes).filter(k => k !== 'properties.gain').join(', ')}`);
    if (c.effects) say(at, `${what} got ${c.effects} effect${c.effects > 1 ? 's' : ''}`);
    const words = clipText(c), words0 = was.doc ? was.doc.runs.map(r => r.text).join('') : null;
    if (words0 != null && words != null && words !== words0) say(at, `${m?.what === 'text' ? m.role : what} '${words0}' rewritten as '${words}'`);
    if (c.name !== was.name) say(at, `${what} label '${short(was.name, 80)}' renamed '${short(c.name, 80)}'`);
  }
  for (const [id, c] of sent) if (!seen.has(id)) say(c.start, `${describe(base.meta[id])} at ${s1(c.start)} s deleted`);
  return lines.sort((a, b) => a.t - b.t).map(l => l.text);
}
const DEFAULTS = { x: 0, y: 0, zoom: 100, scaleX: 100, scaleY: 100, rotation: 0, anchorX: 0, anchorY: 0, cropLeft: 0, cropRight: 0, cropTop: 0, cropBottom: 0, opacity: 100, blendMode: 'Normal', speed: 100, reverse: false, freeze: false, pan: 0 };

async function baselineOf(run, ctx) {
  const candidates = [run?.sharedcut?.baseline, run?.baseline, path.join(dirOf(run ?? {}, ctx), 'sharedcut-baseline.json')];
  const file = candidates.find(f => f && existsSync(f));
  if (!file) throw new Error('This run was not exported to SharedCut yet.');
  return JSON.parse(await readFile(file, 'utf8'));
}

export async function readBack(run, ctx) {
  const base = await baselineOf(run, ctx);
  const now = await withSession('state', base.projectId);
  // build-timeline.mjs keeps a matched track's id: map the edit's track names to the timeline's by kind and number.
  base.trackIds = Object.fromEntries(base.edit.tracks.map(t => [t.id, now.tracks.find(x => x.kind === t.kind && x.number === t.number)?.id]));
  return { edits: diff(base, now), raw: { projectId: base.projectId, url: base.url, exportedAt: base.exportedAt, sent: base.edit, meta: base.meta, now } };
}

// ---- CLI ------------------------------------------------------------------------------------------------------------------------
function check() {
  const tl = { total: 10, music: { file: '/m.m4a', vol: 0.3 }, rules: [{ t0: 6, t1: 10, gain: 0, fade: 1 }],
    shots: [{ b: 0, kind: 'video', item: 'c01', src: '/a.mp4', t0: 0, dur: 4, start: 3, vol: 0.1, effects: [] }, { b: 1, kind: 'card', item: 'c02', src: null, t0: 4, dur: 6, start: 0, card: { kind: 'chat', text: '' }, effects: [] }],
    vos: [{ b: 0, who: 'peter', text: 'hi', file: '/v.wav', t0: 1, dur: 1 }], fx: [{ name: 'boom', file: '/f.wav', t: 5, vol: 1 }], texts: [{ role: 'caption', text: 'old', t0: 1, t1: 2, who: '' }] };
  const { edit, meta } = planEdit(tl, 'p');
  const fx = edit.clips.find(c => c.id === 'fx0'); fx.duration = 1;
  const asNow = c => ({ id: 'bt-x-' + c.id, base: c.id, trackId: c.track, mediaId: c.media ?? 'frameline-title', name: c.name, start: c.start, duration: c.duration, sourceIn: c.in ?? 0, disabled: false,
    properties: { ...DEFAULTS, gain: c.properties?.gain ?? 0, ...(c.doc ? { textDocument: JSON.stringify(c.doc) } : {}) },
    keyframes: c.gain ? { 'properties.gain': c.gain.map(([time, value]) => ({ time, value })) } : null, effects: 0 });
  const now = { tracks: edit.tracks.map(t => ({ id: t.id, name: t.name, kind: t.kind, number: t.number })), media: [], clips: [...edit.clips, ...edit.text].map(asNow) };
  const base = { edit, meta, trackIds: Object.fromEntries(edit.tracks.map(t => [t.id, t.id])) };
  const eq = (a, b) => { if (JSON.stringify(a) !== JSON.stringify(b)) throw new Error(`expected ${JSON.stringify(b)}\n     got ${JSON.stringify(a)}`); };
  eq(diff(base, now), []);
  eq(edit.clips.find(c => c.id === 's0').in, 0.5); // the cut starts 0.5 s before the in-point
  eq(edit.clips.find(c => c.id === 'music').gain, [[0, -10.5, 'hold'], [6, -10.5, 'linear'], [7, -60, 'hold'], [10, -10.5, 'hold']]);
  const vo = now.clips.find(c => c.base === 'vo0'); vo.start += 0.4;
  const s0 = now.clips.find(c => c.base === 's0'); s0.start += 0.5; s0.sourceIn += 0.5; s0.duration -= 0.5; // head trim, not a move
  now.clips = now.clips.filter(c => c.base !== 'fx0');
  const tx = now.clips.find(c => c.base === 'tx0'); tx.properties.textDocument = JSON.stringify({ runs: [{ text: 'new' }] });
  now.clips.push({ id: 'clip-1', base: null, trackId: 'a2', mediaId: 'm1', name: 'x', start: 8, duration: 1, sourceIn: 0, properties: {}, effects: 0 });
  now.media.push({ id: 'm1', name: 'whoosh.wav' });
  eq(diff(base, now), ['shot b0 (c01) trimmed: now 3.5 s from 3.5 s (was 4 s from 3 s)', 'caption \'old\' rewritten as \'new\'', 'voice line b0 (peter) moved +0.4 s (now at 1.4 s)',
    'sfx boom at 5 s deleted', 'added whoosh.wav on SFX at 8 s (1 s from 0 s)']);
  console.log('sharedcut check: ok');
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const [cmd, arg] = process.argv.slice(2), opt = n => { const i = process.argv.indexOf(`--${n}`); return i > 0 ? process.argv[i + 1] : undefined; };
  if (cmd === 'check') check();
  else if (cmd === 'export' && arg) {
    const runId = `cli-${safe(path.basename(arg, '.timeline.json'))}`;
    console.log(JSON.stringify(await exportRun({ runId, timeline: path.resolve(arg) }, { name: opt('name') ?? `RUSHES ${runId}` }), (k, v) => (k === 'edit' ? undefined : v), 1));
  } else if (cmd === 'read' && arg) {
    let run;
    if (arg.endsWith('.json')) run = { baseline: path.resolve(arg) };
    else {
      const root = path.join(LOCAL, 'sharedcut');
      for (const d of existsSync(root) ? await readdir(root) : []) {
        const f = path.join(root, d, 'sharedcut-baseline.json');
        if (existsSync(f) && JSON.parse(await readFile(f, 'utf8')).projectId === arg) run = { baseline: f };
      }
      if (!run) throw new Error(`no baseline for ${arg} under studio-local/sharedcut/`);
    }
    const { edits } = await readBack(run);
    console.log(edits.length ? edits.join('\n') : '(no edits)');
  } else console.error('usage: node studio/sharedcut.mjs export <timeline.json> [--name x] | read <projectId|baseline.json> | check');
}
