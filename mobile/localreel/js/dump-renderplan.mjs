// node dump-renderplan.mjs [golden ...]: the renderer's fixtures. For every golden reel in engine/work/golden (or the ones named), runs
// soundsFor, timeline and renderPlan in the parity harness (parity.mjs: dist/engine.bundle.js in a vm with no Node globals, the Mac's fonts,
// recorded ffprobe answers from facts.json) and writes into the golden's folder (gitignored: captions, paths):
//   renderplan.json   RushesEngine.renderPlan with every sprite frame's drawing (frames: true) and the engine's own ffmpeg picture graph
//   hostcalls.json    every RushesHost call the three made, in order: { i, phase, fn, args, answer, kind? (exec: HostExec kind) }
//   renderplan-check.json  each shot's picture (renderPlan.pictures) checked against the engine's graph and ff.log: what matched, what not
// Exit 1 when a picture value is not found in the engine's own graph.
import { readFileSync, writeFileSync, readdirSync, existsSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { load, diskHost, goldenFiles } from './parity.mjs';

const here = path.dirname(fileURLToPath(import.meta.url)), goldenDir = path.resolve(here, '../../../engine/work/golden');
const json = f => JSON.parse(readFileSync(f, 'utf8'));
const sha1 = b => createHash('sha1').update(b).digest('hex');

// Which media job an exec call is (the same rules as ReelCore HostExec.kind; ReelCoreTests checks the two agree on every recorded call).
// a: the arguments without ff.mjs's head (-hide_banner -loglevel error -nostdin -y), as ff.log keeps them.
const HEAD = ['-hide_banner', '-loglevel', 'error', '-nostdin', '-y'];
export function execKind(cmd, raw) {
  const a = raw.slice(0, 5).every((x, i) => x === HEAD[i]) ? raw.slice(5) : raw;
  const has = x => a.includes(x), after = x => a[a.indexOf(x) + 1] ?? '', vf = after('-vf'), af = after('-af'), fc = after('-filter_complex'), out = a.at(-1);
  if (/ffprobe$/.test(cmd)) return 'probe';
  if (a[0] === '-f' && a[1] === 'lavfi') return /^sine=/.test(after('-i')) ? 'bleepTone' : 'synthSound';
  if (a[0] === '-f' && a[1] === 'concat') return 'mux';
  if (out === '-' && has('-f') && a[a.lastIndexOf('-f') + 1] === 'null') {
    if (/volumedetect/.test(af)) return 'meanVolume';
    if (/apad=whole_dur=0\.5,ebur128=peak=true/.test(af)) return 'fxLevel';
    if (/amix=inputs=\d+:normalize=0,ebur128/.test(fc)) return 'stackLevel';
    if (/ebur128/.test(af)) return 'loudness';
    return 'unknown';
  }
  if (/silenceremove/.test(af)) return 'trimSilence';
  if (has('-frames:v') && /format=gbrap,premultiply=inplace=1/.test(vf + fc)) return 'still';
  if (has('-frames:v') && /\[lays\]/.test(fc)) return 'renderStill';
  if (has('-c:v') && after('-c:v') === 'copy' && /^volume=0:enable=/.test(af)) return 'muteSpans';
  if (/^split\[c\d*z0\]/.test(vf)) return 'censorMosaic';
  if (has('-ss') && has('-t') && /scale='min\(1080,iw\)'/.test(vf) && /\.mp4$/.test(out)) return 'cutVideo';
  if (has('-vn') && /^afade=t=in:d=0\.03,afade=t=out/.test(af)) return 'leakSound';
  if (/alimiter/.test(af) && !has('-filter_complex')) return 'master';
  if (/concat=n=\d+:v=0:a=1\[out\]$/.test(fc)) return 'bleepVoice';
  if (has('-filter_complex') && a.includes('[aout]') && !a.some(x => /^\[(o|lo|fo|cat|v)\d*/.test(x) && x !== '[aout]')) return 'mixAudio';
  if (has('-filter_complex')) return 'renderPicture';
  return 'unknown';
}

// An answer as the hostcalls file keeps it: text in full when small, bytes as their size and sha1.
const kept = v => (v == null ? null : typeof v === 'string' ? (v.length <= 65536 ? v : { chars: v.length, sha1: sha1(v) }) : ArrayBuffer.isView(v) ? { bytes: v.length, sha1: sha1(v) } : v);

function recording(host, calls, phase) {
  const rec = (fn, f) => (...args) => {
    const answer = f(...args), entry = { i: calls.length, phase: phase.now, fn, args };
    calls.push(entry);
    const done = a => { entry.answer = fn === 'exec' ? { ...a, ...(a?.stdout ? { stdout: a.stdout } : {}) } : kept(a); if (fn === 'exec') entry.kind = execKind(args[0], args[1]); return a; };
    return answer && typeof answer.then === 'function' ? answer.then(done) : done(answer);
  };
  return { ...host, ...Object.fromEntries(['exec', 'readFile', 'measureText', 'imageSize', 'exists', 'list'].map(k => [k, rec(k, host[k])])) };
}

// Each shot's picture against the engine's graph (pictureGraph) and, for a photo's still (made before the graph), its ff.log command.
function checkPictures(P, fflog) {
  const graph = P.picture.ffmpeg.graph, res = [];
  const ok = (shot, what, needle, where) => res.push({ shot, what, ok: where.includes(needle), ...(where.includes(needle) ? {} : { needle }) });
  for (const p of P.pictures) {
    const i = p.shot, mine = graph.filter(g => g.includes(`[lay${i}]`) || g.includes(`[v${i}]`) || g.includes(`[u${i}]`) || g.includes(`[c${i}]`)).join(';');
    const lay = p.layout, sil = p.kind === 'photo' ? (fflog.find(a => a.some(x => x.endsWith(`/still${String(i).padStart(2, '0')}.jpg`))) ?? []).join(' ') : mine, [ow, oh] = lay?.out ?? [];
    if (lay?.fit === 'fill') ok(i, 'layout fill', `scale=${ow}:${oh}:force_original_aspect_ratio=increase,crop=${ow}:${oh}[lay`, sil);
    if (lay && lay.fit !== 'fill') ok(i, 'layout bg', `scale=${lay.bg[0]}:${lay.bg[1]}:force_original_aspect_ratio=increase,crop=${lay.bg[0]}:${lay.bg[1]},gblur=sigma=5,scale=${ow}:${oh},eq=brightness=-0.1`, sil);
    if (lay?.fit === 'wide') ok(i, 'layout wide', `scale=${Math.round((ow * lay.widen) / 2) * 2}:-2,crop=${ow}:ih`, sil);
    if (lay?.fit === 'whole') ok(i, 'layout whole', `scale=${ow}:${oh}:force_original_aspect_ratio=decrease:force_divisible_by=2[fg`, sil);
    if (p.kind === 'photo') ok(i, 'zoom', `zoompan=z='${i % 2 ? `${p.zoom.from.toFixed(4)}-${p.zoom.by}*on/${p.frames}` : `1+${p.zoom.by}*on/${p.frames}`}'`, mine);
    else ok(i, 'frames', `trim=end_frame=${p.frames}`, mine);
    if (p.warp) ok(i, 'warp', p.warp.kind === 'freeze' ? `if(lt(T,${p.warp.a}),T,T+${p.warp.hold})` : `if(lt(T,${p.warp.a}),${p.warp.a}+(T-${p.warp.a})*2)`, mine);
    if (p.motion) {
      ok(i, 'aim x', `(0.5+${(p.motion.aim[0] - 0.5).toFixed(3)}*`, mine);
      ok(i, 'aim y', `(0.5+${(p.motion.aim[1] - 0.5).toFixed(3)}*`, mine);
      for (const e of p.motion.punches) ok(i, 'punch', `${e.zoom}*${e.hard ? `gte(it,${e.at})` : `(1-pow(1-clip((it-${e.at})/0.16,0,1),3))`}`, mine);
      for (const at of p.motion.shakes) ok(i, 'shake', `0.06*clip(1-(it-${at})/0.45,0,1)*gte(it,${at})`, mine);
    }
    for (const at of p.flashes ?? []) ok(i, 'flash', `pow(clip(1-(t-${at})/0.3,0,1),2)*gte(t,${at})`, mine);
    if (p.freezeGrey) ok(i, 'freeze grey', `hue=s=0:enable='between(t,${p.freezeGrey.from},${p.freezeGrey.to.toFixed(3)})'`, mine);
    for (const g of p.grey ?? []) ok(i, 'grey', `eq=saturation='1-${g.amount}*`, mine);
    if (p.grain) ok(i, 'grain', `noise=alls=${p.grain}:allf=t`, mine);
    if (p.under?.slow) ok(i, 'under slow', `setpts=${p.under.slow.toFixed(3)}*PTS`, mine);
  }
  return res;
}

const only = process.argv.slice(2).filter(a => !a.startsWith('--'));
const names = readdirSync(goldenDir).filter(g => statSync(path.join(goldenDir, g)).isDirectory() && existsSync(path.join(goldenDir, g, 'tl.json')) && (!only.length || only.includes(g))).sort();
let bad = 0;
for (const g of names) {
  const dir = path.join(goldenDir, g), facts = { probe: {}, ...json(path.join(dir, 'facts.json')) }, calls = [], phase = { now: 'load' };
  const { call } = load(recording(diskHost(facts, false), calls, phase));
  const files = goldenFiles(dir), I = JSON.parse(files.inputs), T = JSON.parse(files.tl), M = JSON.parse(files.mix);
  await call('RushesEngine.setEnv', Object.fromEntries(Object.entries(I.env ?? {}).filter(([k]) => !['RUSHES_DUMP', 'RUSHES_FF_LOG'].includes(k))));
  phase.now = 'soundsFor';
  const sounds = await call('RushesEngine.soundsFor', { genre: I.genre, catalog: JSON.parse(files.catalog) });
  phase.now = 'timeline'; // the input check/run.js gives it (what rushes.mjs gave timeline() in the Mac's make)
  const R = await call('RushesEngine.timeline', { genre: I.genre, plan: I.plan, items: I.items, vo: I.vo.map(v => v && Object.fromEntries(Object.entries(v).filter(([k]) => k !== 'text'))),
    bed: I.bed, roll: I.seeds.roll, muted: I.muted, work: T.tl.pieces.replace(/\/pieces$/, ''), owner: I.owner, sfx: I.timeline_opts.sfx, cast: I.timeline_opts.cast, riser: I.timeline_opts.riser, own: sounds.own });
  phase.now = 'renderPlan';
  const t0 = performance.now();
  const P = await call('RushesEngine.renderPlan', { genre: I.genre, tl: R.tl, bed: R.bed, lift: M.sources.filter(s => s.kind === 'voice').map(s => s.lift ?? 1), frames: true, graph: true, owner: I.owner, plan: R.plan });
  const ms = performance.now() - t0;
  writeFileSync(path.join(dir, 'renderplan.json'), JSON.stringify(P));
  const kinds = {};
  for (const c of calls) { const k = c.fn === 'exec' ? `exec:${c.kind}` : c.fn; kinds[`${c.phase}/${k}`] = (kinds[`${c.phase}/${k}`] ?? 0) + 1; }
  const fflog = readFileSync(path.join(dir, 'ff.log'), 'utf8').trim().split('\n').map(l => JSON.parse(l).args);
  // fflog: the kind of every ffmpeg call of the engine's own make (ff.log), in order, for ReelCoreTests' classifier check.
  writeFileSync(path.join(dir, 'hostcalls.json'), JSON.stringify({ golden: g, root: path.resolve(here, '../../../engine'), counts: kinds, fflog: fflog.map(a => execKind('ffmpeg', a)), calls }, null, 1));
  const check = checkPictures(P, fflog), failed = check.filter(c => !c.ok);
  writeFileSync(path.join(dir, 'renderplan-check.json'), JSON.stringify({ checks: check.length, failed }, null, 1));
  const drawn = [...P.captions, ...P.layers, ...P.speakers].reduce((n, x) => n + (x.sprite.drawn?.length ?? 0), 0);
  console.log(`${g}: renderPlan ${ms.toFixed(0)} ms, ${(statSync(path.join(dir, 'renderplan.json')).size / 1024).toFixed(0)} KB (${P.captions.length} captions, ${P.layers.length} layers, ${P.speakers.length} speakers, ${P.cards.length} cards, ${drawn} frames drawn, ${P.order.length} overlays); ${calls.length} host calls ${JSON.stringify(kinds)}; pictures ${check.length - failed.length}/${check.length} found in the engine's graph`);
  for (const f of failed) console.log('  not found:', JSON.stringify(f));
  bad += failed.length;
}
process.exitCode = bad ? 1 : 0;
