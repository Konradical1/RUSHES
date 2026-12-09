// The global RushesEngine (build.mjs bundles this for JavaScriptCore): the engine's decision logic, unchanged, behind plain-data calls.
// What a host must provide is globalThis.RushesHost (README.md). Every call takes and returns JSON-shaped data.
// timeline() is rushes.mjs from the finished plan to render(), step for step (rushes.mjs lines 277-339, 2026-12-09); renderPlan() is what
// render() decides before it runs ffmpeg (grades, caption sprites and places, every layer, speaker and card drawing, each shot's picture, the mix).
import { timeline as cutTimeline, cut, levelFx, mixGraph, pictureGraph, framed, faceBoxes, frameCount, FPS, W, H } from '../../../engine/lib/render.mjs';
import { finishNotes } from '../../../engine/lib/score.mjs';
import { story, enforce, repair, lint, codeFix, fallbackPlan, facts, spend, brief } from '../../../engine/lib/ai.mjs';
import { bleepNames } from '../../../engine/lib/cast.mjs';
import { censorPieces, bleeps, muteNames, keepsPiece } from '../../../engine/lib/censor.mjs';
import { pickBed, arrange, chatPings, risers, soundFile, seeded, ARRANGEMENTS } from '../../../engine/lib/sounds.mjs';
import { place, knobOf, KINDS } from '../../../engine/lib/transitions.mjs';
import { pace, onFaces } from '../../../engine/lib/pace.mjs';
import { offFaces, chatThread, chatCard, plainCard, capFlashes } from '../../../engine/lib/dress.mjs';
import { styles } from '../../../engine/lib/styles.mjs';
import { plain } from '../../../engine/lib/dump.mjs';
import * as text from '../../../engine/lib/text.mjs';
import path from './shims/path.mjs';
import { env } from './shims/process.mjs';
import { root } from './shims/root.mjs';
import { mem } from './shims/fs.mjs';
import { drawList, resetCanvases, createCanvas, useTables } from './shims/canvas.mjs';

const styleOf = genre => { const s = styles[genre]; if (!s) throw new Error(`no genre "${genre}" (${Object.keys(styles).join(', ')})`); return s; };
const data = x => plain(x);

// ---------------------------------------------------------------- the switches and the genres

export const setEnv = vars => { for (const [k, v] of Object.entries(vars ?? {})) if (v == null) delete env[k]; else env[k] = String(v); return { ...env }; };
// Every genre as data: id, name, subs, look (functions listed, not sent), and what the host needs to pick its music and sounds.
export const genres = () => Object.entries(styles).map(([id, s]) => ({
  id, name: s.name, bed: s.bed ?? null, voice: s.voice ? data(s.voice) : null, sfx: s.sfx ?? null, owner: s.owner ?? null, cast: s.cast ? Object.keys(s.cast) : [],
  subs: (s.subs ?? []).map(x => ({ id: x.id, name: x.name ?? x.id })), look: data(s.look), functions: Object.keys(s).filter(k => typeof s[k] === 'function'),
  look_functions: Object.keys(s.look ?? {}).filter(k => typeof s.look[k] === 'function'),
}));

// ---------------------------------------------------------------- notes

// The roll's notes finished in code (lib/score.mjs): names bleeped out of what was heard, laid-over songs found, a funny score per item.
// Returns the items as changed and the muted list ({ item: id, why }).
export function notes(items) { const muted = finishNotes(items); return { items: data(items), muted: muted.map(m => ({ item: m.item.id, why: m.why })) }; }
export { enforce };

// ---------------------------------------------------------------- story

// The writer (lib/ai.mjs story), every model call made by the host: RushesHost.send(request, { kind }) -> Promise<response> (README.md).
// RUSHES_STORY_SKELETON (setEnv) picks the skeleton path. Returns { plan, spend } with the plan after bleepNames, as rushes.mjs keeps it.
export async function writeStory({ items, genre, sub = 'auto', seed = 0, owner = '', tags = null, used = [], avoid = [], sfx = [], model, effort = 'medium', writer }) {
  const style = styleOf(genre), h = globalThis.RushesHost;
  if (!h?.send) throw new Error('RushesHost.send is missing: the story has no writer');
  let n = 0;
  const send = (body, opts) => {
    const id = ++n, req = JSON.parse(JSON.stringify(body)); // the schema's parse function stays here: the host gets the JSON Schema
    return new Promise((res, rej) => {
      const sig = opts?.signal, stop = () => { h.cancel?.(id); rej(Object.assign(new Error('stopped'), { name: 'AbortError' })); };
      if (sig?.aborted) return stop();
      sig?.addEventListener?.('abort', stop);
      Promise.resolve(h.send(req, { id })).then(r => res(typeof r === 'string' ? JSON.parse(r) : r), rej);
    });
  };
  const before = spend.usd;
  const plan = await story(items, style, { sub, seed, owner, tags, used, avoid, sfx, effort, ...(model ? { model } : {}), ...(writer ? { writer } : {}), send });
  const usable = items.filter(i => i.desc && !i.desc.sensitive);
  bleepNames(plan, usable, { tags, owner, free: style.owner === 'on screen' });
  return { plan: data(plan), usd: +(spend.usd - before).toFixed(5) };
}
// The rule check story() runs (lint, and the genre's own): limits default to the brief's for this roll, as story() makes them.
export function checkPlan({ plan, items, genre, owner = '', tags = null, limits = null }) {
  const usable = items.filter(i => i.desc && !i.desc.sensitive), s = styleOf(genre);
  const l = limits ?? brief(usable, s, { sub: plan.sub ?? 'auto', owner, tags }).limits;
  return [...lint(plan, usable, l), ...(s.lint?.(plan, { owner: l.me || l.owner, usable }) ?? [])];
}
export const repairPlan = ({ plan, items, limits = {} }) => data(repair(plan, items.filter(i => i.desc && !i.desc.sensitive), limits));
export const fixPlan = plan => data(codeFix(plan));
export const planWithoutWriter = ({ items, genre }) => data(fallbackPlan(items.filter(i => i.desc && !i.desc.sensitive), styleOf(genre)));
export const bleepPlan = ({ plan, items, tags = null, owner = '', genre }) => { bleepNames(plan, items.filter(i => i.desc && !i.desc.sensitive), { tags, owner, free: styleOf(genre).owner === 'on screen' }); return data(plan); };

// ---------------------------------------------------------------- music and sounds

// The bed for this roll: beds is the genre's entry of assets/music/beds.json, has: the entries present on the device ([index]).
export const chooseBed = ({ beds, roll, have = null }) => data(pickBed(beds, roll, b => !have || have.includes([beds].flat().indexOf(b))) ?? null);
// The effects a genre may use, as rushes.mjs reads them (lines 69-105): catalog is assets/sfx-local/sfx.json, dir the folder it is in.
export function soundsFor({ genre, catalog = {}, dir = path.join(root(), 'assets', 'sfx-local') }) {
  const style = styleOf(genre), sfx = {}, own = {}, cast = {}, exists = f => !!globalThis.RushesHost?.exists?.(f);
  const pinned = (n, e) => (typeof style.outline === 'string' && style.outline.includes(`"${n}"`)) || /\b(only|once)\b/i.test(e.when ?? '');
  if (style.sfx) for (const [n, { vol, ...e }] of Object.entries(catalog)) if ((!e.only || e.only.includes(genre)) && exists(path.join(dir, e.file))) sfx[n] = { ...e, file: path.join(dir, e.file), pin: pinned(n, e) };
  for (const [n, e] of Object.entries(style.sounds ?? {})) {
    const file = soundFile(root(), genre, n, e);
    if (exists(file)) { own[n] = { ...e, file }; if (e.when) sfx[n] = { ...own[n], pin: pinned(n, e) }; }
  }
  for (const [who, c] of Object.entries(style.cast ?? {})) { const image = path.join(root(), 'assets', 'characters-local', `${who}.png`); cast[who] = { ...c, image: exists(image) ? image : null }; }
  return data({ sfx, own, cast, riser: risers(dir) });
}

// ---------------------------------------------------------------- the timeline

// rushes.mjs from the plan to render(). in: { genre, plan, items, vo, bed, roll (the roll seed), muted: [{ item }], work, owner,
// sfx, own, cast, riser (soundsFor), arrange (a forced arrangement name), stages (true: the timeline after every step, as stages.json) }.
// Media steps reach the host: ffprobe and ffmpeg through RushesHost.exec, file reads through readFile / exists / list.
export async function timeline(input) {
  const { genre, plan, items, vo = [], bed: given = null, roll, muted = [], work = '/work', owner = '', sfx = {}, own = {}, cast = {}, riser = [], arrange: forced, stages: keep = false } = input;
  const style = styleOf(genre), look = style.look, steps = [], stage = (name, tl) => { if (keep) steps.push({ stage: name, tl: plain({ ...tl, drawn: undefined, mixed: undefined }) }); };
  const bed = given && { ...given }, sfxDir = path.join(root(), 'assets', 'sfx-local'), mutedIds = new Set(muted.map(m => m.item ?? m));
  resetCanvases();
  for (const it of items) if (mutedIds.has(it.id)) it.hasAudio = false;
  const tlOpts = { cast, sfx, overload: style.sfx === 'overload', riser, seed: `${roll}|sfx` };
  const tl = cutTimeline(plan, items, vo, look, bed, tlOpts);
  stage('timeline', tl);
  const planCut = { ...plan, beats: tl.beats };
  for (const s of tl.shots) if (mutedIds.has(s.item)) s.vol = 0;
  style.mix?.(tl, planCut);
  stage('mix', tl);
  if (bed?.stems) bed.arrange = arrange(bed, tl, roll, forced);
  const byItem = new Map(items.map(i => [i.id, i]));
  await cut(tl, path.join(work, 'pieces'), s => keepsPiece(s, byItem.get(s.item)));
  stage('cut', tl);
  const censored = await censorPieces(tl, items);
  tl.fx.push(...await bleeps(censored, planCut), ...await muteNames(tl, items, planCut, look.clipVol));
  stage('censor', tl);
  if (style.dress) {
    try {
      tl.layers = (await style.dress({
        W, H, total: tl.total, plan: planCut, owner, look, facts: facts(items.filter(i => i.desc && !i.desc.sensitive)),
        shots: tl.shots.map(s => ({ t0: s.t0, dur: s.dur, kind: s.kind, b: s.b, beat: planCut.beats[s.b], item: byItem.get(s.item) ?? null, start: s.start ?? 0, hook: s.hook, payoff: s.payoff, faces: s.faces ?? [], effects: s.effects ?? [], card: s.card ?? null })),
        lines: tl.vos.map(v => ({ t0: v.t0, t1: v.t0 + v.dur, text: v.text, who: v.who, b: v.b })),
        captions: tl.texts.map(x => ({ ...x })),
      })) ?? [];
    } catch (e) { console.error(`the ${genre} dressing failed (${String(e?.message ?? e).split('\n')[0]}): the reel is made without it`); tl.layers = []; }
    tl.layers = tl.layers.filter(l => l.tint || ((l.image || l.frames?.length) && l.t1 > l.t0));
    for (const l of tl.layers) { const e = own[l.sound] ?? sfx[l.sound]; if (e) tl.fx.push({ ...e, name: l.sound, t: text.soundTime(l) }); }
  }
  stage('dress', tl);
  tl.fx.push(...await chatPings(tl, byItem, look.chat, sfxDir));
  stage('chatPings', tl);
  const knob = knobOf(genre);
  await place(tl, knob, { seed: items.map(i => i.hash).join('|'), dir: path.join(work, 'leaks') });
  stage('transitions', tl);
  await levelFx(tl, look).catch(e => console.log(`sound: effects left at their own levels (${String(e?.message ?? e).split('\n')[0]})`));
  stage('levelFx', tl);
  const paced = pace(tl, look);
  // A dress layer's picture is a recorded canvas: its drawing goes out as data beside the timeline (drawings, by canvas id).
  const drawings = Object.fromEntries((tl.layers ?? []).flatMap(l => [l.image, ...(l.frames ?? [])]).filter(c => c?.__id).map(c => [c.__id, drawList(c)]));
  return { tl: data(tl), plan: data(planCut), bed: data(bed), arrange: bed?.arrange ?? null, knob, pace: data(paced), drawings, ...(keep ? { stages: steps } : {}) };
}

// ---------------------------------------------------------------- what render() decides before ffmpeg

const captionOf = (x, look) => { const st = { ...(look[x.role] ?? look.caption), ...(x.color ? { color: x.color } : {}) }; return { st, pop: x.t0 > 0.01 ? text.POP : null }; };
// A sprite as the engine draws it (text.mjs captionSprite on recording canvases): its size and pads, and each frame's drawing.
async function sprite(base, str, st, pop, frames) {
  const sp = await text.captionSprite(base, str, st, pop), n = (sp.intro ?? 0) + 1 + (sp.exit ?? 0), digits = Math.max(2, String(n - 1).length);
  const out = { w: sp.w, h: sp.h, padX: sp.padX, padY: sp.padY, cw: sp.w + sp.padX * 2, ch: sp.h + sp.padY * 2, intro: sp.intro, exit: sp.exit, frames: n };
  if (frames) out.drawn = Array.from({ length: n }, (_, i) => drawList(JSON.parse(mem.get(`${base}_${String(i).padStart(digits, '0')}.png`)).canvas));
  for (let i = 0; i < n; i++) mem.delete(`${base}_${String(i).padStart(digits, '0')}.png`);
  return out;
}
// A sprite written by text.mjs (writeFrames) into the in-memory fs: how many frames, and (frames) each one's drawing. The files are removed.
function framesAt(base, frames) {
  const names = [...mem.keys()].filter(k => k.startsWith(`${base}_`) && k.endsWith('.png')).sort();
  const drawn = frames ? names.map(k => drawList(JSON.parse(mem.get(k)).canvas)) : null;
  for (const k of names) mem.delete(k);
  return { frames: names.length, ...(drawn ? { drawn } : {}) };
}
const ref = c => (c ? { w: c.width, h: c.height, ...(c.says ? { says: c.says } : {}) } : null);
const id2 = i => String(i).padStart(2, '0');

// Copies of render.mjs's private picture helpers (2026-12-09: fills/widen 731-734, facesAt 304, warpOf 753-758, aimOf/zoomOf 780-785, the
// photo zoom 1116-1117, finish 802-829, the card's ground 1286 and 1122). They only name what the engine's ffmpeg graph does; the dump
// (dump-renderplan.mjs) checks every value against the engine's own graph (pictureGraph), so a change in render.mjs shows there.
const fills = (w, h) => { const r = w / h, target = W / H; return r > target * 0.8 && r < target * 1.2; };
const widen = (w, h) => (w / h >= 2.5 ? 1 : 1.3);
const facesAt = (s, a, b) => (s?.faces ?? []).filter(f => s.kind !== 'video' || f.t == null || (f.t >= s.start + a - 0.3 && f.t <= s.start + b + 0.3));
function warpOf(s, look) {
  const w = s.effects?.find(e => e.kind === 'freeze' || e.kind === 'slowmo');
  if (!w) return null;
  return { kind: w.kind, a: +Math.max(0.05, Math.min(w.at, s.dur - 0.15)).toFixed(3), hold: +Math.min(w.hold ?? look.freeze?.hold ?? 0.8, s.dur).toFixed(3) };
}
function aimOf(s, ps) {
  const p0 = ps.find(e => !e.hard) ?? ps[0], seen = p0 ? facesAt(s, p0.at, p0.at + 0.3) : [];
  const face = [...(seen.length ? seen : s.faces ?? [])].sort((a, b) => b.w * b.h - a.w * a.h)[0], aim = ps.find(e => e.x != null);
  return aim ? [aim.x, aim.y] : face ? [(face.x + face.w / 2) / W, (face.y + face.h / 2) / H] : [0.5, 0.5];
}
const zoomOf = (e, look) => e.zoom ?? (e.hard ? 0.12 : look.punch?.zoom ?? 0.25);
const layoutOf = (w, h, ow, oh) => (fills(w, h) ? { fit: 'fill', out: [ow, oh] }
  : { fit: w / h >= 1.2 ? 'wide' : 'whole', out: [ow, oh], ...(w / h >= 1.2 ? { widen: widen(w, h) } : {}), bg: [Math.round(ow / 20) * 2, Math.round(oh / 20) * 2] });
// One shot's picture as data (docs: README "Contracts", RenderPlan.picture): what pictureGraph and finish() draw for it.
function pictureOf(s, i, tl, look, under) {
  const frames = frameCount(s.t0, s.dur), fx = s.effects ?? [], at = e => +Math.max(0, e.at).toFixed(3), out = { shot: i, kind: s.kind, frames };
  if (s.kind === 'photo') {
    const zm = +Math.min(0.16, look.zoom * Math.max(1, s.dur / 2.5)).toFixed(4);
    Object.assign(out, { layout: layoutOf(s.w, s.h, W * 2, H * 2), zoom: i % 2 ? { from: +(1 + zm).toFixed(4), to: 1, by: zm } : { from: 1, to: +(1 + zm).toFixed(4), by: zm } });
  } else if (s.kind === 'video') out.layout = layoutOf(s.w, s.h, W, H);
  else if (under != null) out.under = { shot: under, ...(tl.shots[under].kind === 'video' ? { slow: +Math.max(2, s.dur / Math.max(0.1, tl.shots[under].len)).toFixed(3) } : {}) };
  const warp = warpOf(s, look);
  if (warp) out.warp = warp;
  const ps = fx.filter(e => e.kind === 'punch'), sh = fx.filter(e => e.kind === 'shake'), fl = fx.filter(e => e.kind === 'flash');
  if (ps.length || sh.length) out.motion = { aim: aimOf(s, ps).map(v => +v.toFixed(3)), punches: ps.map(e => ({ at: at(e), zoom: zoomOf(e, look), hard: !!e.hard })), shakes: sh.map(at) };
  if (fl.length) out.flashes = fl.map(at);
  if (warp?.kind === 'freeze' && (look.freeze?.grey ?? true)) out.freezeGrey = { from: warp.a, to: +(warp.a + warp.hold).toFixed(3) };
  const grey = fx.filter(e => e.kind === 'grey').map(e => ({ at: at(e), amount: e.amount ?? 1, frames: e.in ?? 9 }));
  if (grey.length) out.grey = grey;
  if (s.kind === 'card' && (look.cardGrain ?? 4) > 0) out.grain = look.cardGrain ?? 4;
  return out;
}

// in: { genre, tl (timeline().tl), bed (timeline().bed), lift ([gain per voice line], the host's loudness of each line; 1 when unknown),
// frames (true: every sprite frame's drawing), owner, plan (a genre's own card drawing reads them), graph (true: the engine's ffmpeg
// picture graph too, for reference) }. out: { tl (with each shot's grade and effects), grades, captions, layers, speakers, cards, tints,
// order (every overlay as drawn), pictures (each shot's picture), reel, placed, breaks, mix, picture? }.
export async function renderPlan({ genre, tl, bed = null, lift = null, frames = false, owner = '', plan = null, graph = false }) {
  const style = styleOf(genre), look = style.look;
  resetCanvases();
  for (const s of tl.shots) {
    s.grade = look.gradeOf ? look.gradeOf(s, tl) ?? null : s.kind !== 'card' ? look.grade ?? null : null;
    if (s.grade?.effects?.length) s.effects = [...(s.effects ?? []), ...s.grade.effects];
  }
  const seen = tl.shots.map(s => ({ ...s, faces: framed(s, look) })), unfaced = offFaces(tl.layers ?? [], seen);
  tl.layers = unfaced.layers;
  const cards = [];
  for (const [i, x] of tl.texts.entries()) {
    const { st, pop } = captionOf(x, look), sp = await sprite(`/sprites/text${String(i).padStart(2, '0')}`, x.text, st, pop, frames);
    const top = st.anchor === 'top' ? H * st.y : st.anchor === 'bottom' ? H * st.y - sp.h : H * st.y - sp.h / 2;
    cards.push({ ...x, ...sp, x: Math.round((W - sp.w) / 2), y: Math.max(0, Math.min(H - sp.h, Math.round(top))), st, pop: !!pop });
  }
  text.placeOff(cards, seen, unfaced.boxes);
  tl.placed = { shots: seen, texts: [...unfaced.boxes.filter(b => !b.chrome), ...cards.map(c => ({ says: c.text, x: c.x, y: c.y, w: c.w, h: c.h, t0: c.t0, t1: c.t1 }))] };
  const tf = look.textFade ?? 0.18;
  const captions = cards.map(c => ({
    role: c.role, text: c.text, line: c.line ?? null, spoken: !!c.spoken, t0: c.t0, t1: c.t1, style: data(c.st), pop: c.pop ? text.POP : null,
    box: { x: c.x, y: c.y, w: c.w, h: c.h }, at: { x: c.x - c.padX, y: c.y - c.padY },
    fadeOut: cards.some(o => o !== c && Math.abs(o.t0 - c.t1) < 0.02) || c.t1 >= tl.total - 0.01 ? 0 : tf,
    sprite: { w: c.w, h: c.h, padX: c.padX, padY: c.padY, cw: c.cw, ch: c.ch, intro: c.intro, exit: c.exit, frames: c.frames, ...(c.drawn ? { drawn: c.drawn } : {}) },
  }));
  // Cards (drawAndRun 1284-1290): the ground under each (the footage before it, slowed, blurred, darkened) and its own drawing, if any.
  const cardShots = [], comps = {};
  for (const [i, s] of tl.shots.entries()) {
    if (s.kind === 'photo') comps[i] = `/render/still${id2(i)}.jpg`;
    if (s.kind !== 'card') continue;
    const u = look.cardUnder !== null && (tl.shots.slice(0, i).findLast(x => x.piece || x.direct) ?? tl.shots.slice(i + 1).find(x => x.piece || x.direct));
    let comp = null;
    if (!(s.card.kind === 'chat' && u)) {
      const c = s.card.kind === 'chat' ? chatCard(look.chat) : style.drawCard
        ? await Promise.resolve(style.drawCard(s.card, { W, H, dur: s.dur, b: s.b, owner, plan })).catch(e => { console.error(`the ${genre} card failed (${String(e?.message ?? e).split('\n')[0]}): a plain card instead`); return plainCard(s.card); })
        : plainCard(s.card);
      comp = drawList(c);
      comps[i] = `/render/card${id2(i)}.png`;
    }
    cardShots.push({ shot: i, kind: s.card.kind, under: u ? tl.shots.indexOf(u) : null, comp });
  }
  // Layers (drawAndRun dressed() 1299-1308): a chat's bubbles, then the genre's dress layers; tints go on the picture itself.
  const chats = tl.shots.flatMap(s => (s.card?.kind === 'chat' ? chatThread(s.card.lines, { ...look.chat, t0: s.t0, dur: s.dur }) : []));
  const all = [...chats, ...(tl.layers ?? [])], tints = capFlashes(all.filter(l => l.tint)), cuts = tl.shots.map(s => s.t0), layers = [];
  for (const [i, l] of all.filter(l => !l.tint).entries()) {
    const n0 = Math.round(l.t0 * FPS), win = Math.max(1, Math.round(Math.min(l.t1, tl.total) * FPS) - n0), base = `/render/layer${id2(i)}`;
    const sp = await text.layerSprite(base, l, { win, exit: text.exitOf(l, { cuts, total: tl.total }) });
    const { image, frames: own, ...rest } = l, got = framesAt(base, frames);
    layers.push({ ...data(rest), image: ref(image), ownFrames: own?.length ?? 0, over: !!l.over,
      sprite: { w: sp.w, h: sp.h, padX: sp.padX, padY: sp.padY, intro: sp.intro, exit: sp.exit, cycle: sp.cycle, ...got },
      at: { x: Math.round(l.x) - sp.padX, y: Math.round(l.y) - sp.padY, t0: l.t0, t1: (Math.round(Math.min(l.t1, tl.total) * FPS) - sp.exit) / FPS } });
  }
  // Speakers (drawAndRun 1328-1329): one sprite per picture file, on the side it first comes in from.
  const speakers = [], pic = new Map();
  for (const f of tl.faces ?? []) {
    if (pic.has(f.file)) continue;
    const base = `/render/face${speakers.length}`, sp = await text.faceSprite(base, f.file, f.side, look.face);
    pic.set(f.file, speakers.length);
    speakers.push({ file: f.file, side: f.side, sprite: { w: sp.w, h: sp.h, padX: 0, padY: 0, intro: sp.intro, exit: sp.exit, cycle: 0, ...framesAt(base, frames) } });
  }
  // Every overlay in the order pictureGraph lays them: layers under, speakers, captions, layers over. at: the sprite's top left and its window.
  const order = [];
  const put = over => layers.forEach((l, i) => { if (l.over === over) order.push({ id: `layer:${i}`, at: { ...l.at, fadeOut: 0 } }); });
  put(false);
  for (const f of tl.faces ?? []) { const k = pic.get(f.file), sp = speakers[k].sprite; order.push({ id: `speaker:${k}`, at: { x: f.side ? W - sp.w : 0, y: Math.max(0, H - (look.face?.feet ?? 300) - sp.h), t0: f.t0, t1: f.t1, fadeOut: 0 } }); }
  captions.forEach((c, i) => order.push({ id: `caption:${i}`, at: { x: c.at.x, y: c.at.y, t0: c.t0, t1: c.t1, fadeOut: c.fadeOut } }));
  put(true);
  const pictures = tl.shots.map((s, i) => pictureOf(s, i, tl, look, cardShots.find(c => c.shot === i)?.under ?? null));
  const reel = { total: tl.total, frames: Math.round(tl.total * FPS), fadeOut: look.fade ? { at: +Math.max(0, tl.total - 0.6).toFixed(3), dur: 0.6 } : null };
  const lifts = lift ?? tl.vos.map(() => 1);
  const out = { tl: data(tl), grades: tl.shots.map(s => data(s.grade ?? null)), captions, layers, speakers, cards: cardShots, tints: data(tints), order, pictures, reel,
    placed: data(tl.placed), breaks: data(onFaces(tl)), mix: mixPlan(tl, look, bed, lifts) };
  // The engine's own picture graph for this plan, for reference (as mix.ffmpeg): sprites and stills under /render, the names render() gives them.
  if (graph) {
    const g = JSON.parse(JSON.stringify(tl)), sp = (x, kind, i) => ({ ...x.sprite, pattern: `/render/${kind}${id2(i)}_%02d.png` });
    g.shots.forEach((s, i) => { if (comps[i]) s.comp = comps[i]; const c = cardShots.find(x => x.shot === i); if (c) s.under = c.under == null ? false : g.shots[c.under]; });
    const parts = { layers: layers.map((l, i) => ({ ...l, sp: sp(l, 'layer', i) })),
      pics: Object.fromEntries(speakers.map((s, k) => [s.file, { ...s.sprite, pattern: `/render/face${k}_%02d.png` }])),
      cards: captions.map((c, i) => ({ ...c, ...c.sprite, x: c.at.x, y: c.at.y, pattern: `/render/text${id2(i)}_%02d.png` })), tints };
    const p = pictureGraph(g, look, parts, { sound: false });
    out.picture = { ffmpeg: { inputs: p.inputs, graph: p.graph, last: p.last } };
  }
  resetCanvases();
  return out;
}

// What the host measures and the engine turns into gains (render.mjs levelsOf 904-911, sounds.mjs stemBed 63-64). VOICE_DB is render.mjs's
// private constant (line 19), copied: -22 dB mean for every spoken line.
const VOICE_DB = -22;
// A spoken line's gain from its mean level in dB (ffmpeg volumedetect's mean_volume): renderPlan's lift.
export const voiceLift = meanDB => (Number.isFinite(meanDB) ? 10 ** (Math.max(-12, Math.min(16, VOICE_DB - meanDB)) / 20) : 1);
// A stem stack's gain from the integrated loudness of all its stems mixed (amix normalize=0, ebur128 I): bed.gain.
export const stackGain = lufs => (Number.isFinite(lufs) ? +(10 ** ((-16 - lufs) / 20)).toFixed(4) : 1);

// Every sound in the mix as data (the same list lib/dump.mjs writes to mix.json), and the engine's ffmpeg graph for it.
function mixPlan(tl, look, bed, lift) {
  const sources = [], last = tl.shots.length - 1, hears = s => s.kind === 'video' && s.hasAudio && (s.vol ?? look.clipVol) > 0;
  tl.shots.forEach((s, i) => {
    if (!hears(s)) return;
    const w = (s.effects ?? []).find(e => e.kind === 'freeze' || e.kind === 'slowmo');
    sources.push({ kind: 'clip', shot: i, file: s.direct ? s.src : s.piece, from: s.direct ? s.start : 0, t0: s.t0, dur: s.dur, gain: s.vol ?? look.clipVol,
      ...(s.loudAt != null ? { gainRamp: { from: look.clipVol, to: s.vol ?? 1, at: s.t0 + s.loudAt, over: 0.25 } } : {}), fadeIn: 0.06, fadeOut: i === last ? 1.2 : 0.08,
      ...(w ? { warp: { kind: w.kind, at: w.at, hold: w.hold ?? look.freeze?.hold ?? 0.8 } } : {}) });
  });
  tl.vos.forEach((v, i) => sources.push({ kind: 'voice', b: v.b, text: v.text, file: v.file, t0: v.t0, dur: v.dur, rate: Math.round(v.rate * v.age), highpass: 70, gain: +((look.voVol ?? 1) * (lift[i] ?? 1)).toFixed(4), lift: lift[i] ?? null }));
  if (bed) sources.push({ kind: 'bed', ...(bed.stems ? { stems: bed.stems.map(s => ({ ...s, entry: bed.arrange?.entries?.[s.role] ?? 0 })), stackGain: bed.gain ?? 1, arrange: bed.arrange ?? null } : { file: bed.file, start: bed.start ?? 0, loudnorm: 'I=-16:TP=-2:LRA=11' }),
    bpm: bed.bpm ?? null, gain: look.bedVol, fadeIn: look.bedFade ?? 0.4, fadeOut: { at: Math.max(0, tl.total - 1.2), dur: 1.2 }, windows: tl.music ?? [], talk: tl.talk ?? [], talkRamp: 0.15,
    sidechain: tl.vos.length ? { key: 'voice', threshold: 0.06, ratio: 2, attack_ms: 20, release_ms: 800 } : null });
  if (tl.riser) sources.push({ kind: 'riser', file: tl.riser.file, skip: tl.riser.skip, t0: tl.riser.t1 - tl.riser.dur, peak: tl.riser.t1, gain: +((tl.riser.vol ?? 1) * (look.fxVol ?? 1)).toFixed(4), fadeIn: tl.riser.skip > 0 ? 0.25 : 0.02 });
  // ducked: steps back with the bed under the narrator, as mixGraph sends it to [under] (render.mjs stung: a dress layer's sting)
  const stung = e => (tl.layers ?? []).some(l => l.sound === e.name && Math.abs(text.soundTime(l) - e.t) < 1e-6);
  for (const e of tl.fx ?? []) sources.push({ kind: 'fx', name: e.name, file: e.file, t0: e.t, ...(e.dur ? { dur: e.dur } : {}), gain: +((e.vol ?? 1) * (look.fxVol ?? 1)).toFixed(4), duckAt: e.duckAt ?? null, fadeOutAt: Math.max(0, tl.total - 1.2), ...(tl.vos.length > 0 && stung(e) ? { ducked: true } : {}) });
  const { inputs, graph } = mixGraph(tl, look, bed, lift);
  return { total: tl.total, sources, limiter: 0.84, ffmpeg: { inputs, graph } };
}

// ---------------------------------------------------------------- small helpers as data

export const groupWords = (str, st = null) => text.groupWords(str, st ? text.fitter(st) : undefined);
export const shareTime = (groups, t0, dur, min) => text.shareTime(groups, t0, dur, min);
export const readTime = (str, o) => text.readTime(str, o);
const CURVES = { OUT: text.OUT, HIT: text.HIT, IN: text.IN, MOVE: text.MOVE, SETTLE: text.SETTLE, SPRING: text.SPRING };
// A curve sampled at n + 1 points from 0 to 1 (OUT, HIT, IN, MOVE, SETTLE, SPRING, or [x1, y1, x2, y2] for a cubic-bezier).
export const ease = (curve, n = 30) => { const f = Array.isArray(curve) ? text.bez(...curve) : CURVES[curve]; if (!f) throw new Error(`no curve ${curve}`); return Array.from({ length: n + 1 }, (_, i) => f(i / n)); };
// One caption's layout (text.mjs textCanvas): lines as drawn, size after shrinking, margin, w x h, and the drawing.
export function textLayout(str, st) {
  resetCanvases();
  const c = text.textCanvas(text.shown(str), st), d = drawList(c);
  resetCanvases();
  return { w: c.width, h: c.height, size: c.size, margin: c.margin, lines: c.lines, drawn: d };
}
// One caption's sprite (text.mjs captionSprite): pads, frame count, and with frames every frame's drawing (transforms, alpha, blur copies).
export async function captionFrames(str, st, pop = true, frames = true) { resetCanvases(); const s = await sprite('/sprites/one', str, st, pop ? text.POP : null, frames); resetCanvases(); return s; }
// One measure as the engine's text code makes it (a ctx.font string, letterSpacing), through the shim to the host.
export function measure({ family, size, spacing = 0, text: str, weight = '400', italic = false }) {
  const c = createCanvas(8, 8).getContext('2d');
  c.font = `${italic ? 'italic ' : ''}${weight} ${size}px "${family}", "Helvetica Neue", Arial, sans-serif`;
  if (spacing) c.letterSpacing = `${spacing}px`;
  const m = c.measureText(str);
  return { width: m.width, ascent: m.actualBoundingBoxAscent, descent: m.actualBoundingBoxDescent };
}
export const constants = () => ({ FPS, W, H, POP: text.POP, SLIDE: text.SLIDE, SHUTTER: text.SHUTTER, ARRANGEMENTS, TRANSITIONS: KINDS, ENTRANCES: Object.keys(text.ENTRANCES) });
export const random = (seed, n = 1) => { const r = seeded(seed); return Array.from({ length: n }, r); };
export const faceBoxesOf = faces => data(faceBoxes(faces));
// Width tables on (the default: Skia's widths for the faces Core Text differs on) or off (the host's widths for every face).
export const useMetrics = on => useTables(on);
