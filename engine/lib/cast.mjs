// CAST LIST. Who is who across one roll, worked out on the phone by code, never by the AI, and only when asked for
// (`node rushes.mjs cast <folder>`, or `--cast cast.json`). In the real app this is opt-in and runs on the phone; the only thing
// that reaches the server is the first names a person typed into their own cast list.
//   castRoll()   each face big enough to read is described by the SFace face recogniser (tools/sense.swift sface: the face aligned
//                by its eyes, nose and mouth, 128 numbers), or, without the model (tools/get-face-model.sh), by Apple Vision's generic
//                image feature print on an upright tight crop (sense prints), which splits one person into several. A face followed
//                through a clip is one unit. Units are joined bottom-up (average distance) while closer than JOIN, never two faces seen
//                at once in one picture. People are p1, p2 ... by first appearance, or by anchors.json (idsOf) once someone has tagged them.
//                The prints are biometric data about minors: they live in local variables of castRoll and nowhere else (not on the
//                items, not in the notes, the report or any cache). What leaves it is `it.people` (['p1', 'p2']) and one crop per person.
//   names        the rule check (nameIssues) and the last safety net (bleepNames): a name nobody tagged is never said or shown, and a
//                tagged one is never said over a shot that person is not in.
import path from 'node:path';
import { mkdir, readdir, copyFile, writeFile, readFile, rm, stat } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { fileURLToPath } from 'node:url';
import { swiftTool, lines, faceTracks, nameParts } from './ingest.mjs';
import { childEnv } from './ff.mjs';

const run = promisify(execFile), exec = (cmd, args, o) => run(cmd, args, { env: childEnv(), ...o }); // the Swift tool reads other people's photos: no keys
// How far apart (1 - cosine of the two prints) two faces may be and still be one person. Measured on two real rolls (README, "Cast list"),
// where a name on the wrong face is the harm and a person split in two only means tagging them twice:
//   SFace: the same person 0.21 to 0.53 apart, different people 0.705 and more, but two faces under the same face-replacing lens 0.515
//          apart. 0.45 sits between the last same-person join that counts (0.42) and that, rounded down. RUSHES_CAST_JOIN tunes it.
//   feature print: the same person 0.10 to 0.55, different people from 0.15, so nothing separates them; 0.15 merges nobody and splits
//          people often. Fixed: a knob tuned for SFace would merge everyone here.
export const JOIN = { sface: Number(process.env.RUSHES_CAST_JOIN) || 0.45, 'feature print': 0.15 };
const MODEL = () => process.env.RUSHES_FACE_MODEL || path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'models', 'sface.mlmodelc');
// Which print tells faces apart here: 'sface', or 'feature print' when the model is missing (tools/get-face-model.sh makes it).
export const printsBy = () => stat(MODEL()).then(() => 'sface', () => 'feature print');

const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
const mean = vs => unit(vs[0].map((_, j) => vs.reduce((s, v) => s + v[j], 0) / vs.length));
export const distance = (a, b) => 1 - a.reduce((s, x, j) => s + x * b[j], 0);

// Bottom-up clustering. units: [{ v (unit vector), apart: Set of unit indexes it can never join }]. Returns a list of index lists.
export function cluster(units, join = JOIN.sface) {
  let groups = units.map((_, i) => [i]);
  const d = units.map(a => units.map(b => distance(a.v, b.v)));
  for (;;) {
    let best = null;
    for (let i = 0; i < groups.length; i++) {
      for (let j = i + 1; j < groups.length; j++) {
        if (groups[i].some(a => groups[j].some(b => units[a].apart.has(b)))) continue;
        const avg = groups[i].reduce((s, a) => s + groups[j].reduce((t, b) => t + d[a][b], 0), 0) / (groups[i].length * groups[j].length);
        if (avg < join && (!best || avg < best.avg)) best = { i, j, avg };
      }
    }
    if (!best) return groups;
    groups[best.i] = [...groups[best.i], ...groups[best.j]];
    groups.splice(best.j, 1);
  }
}

// The ids. anchors ({ p1: '3f2a…@0' }, written by writeCast) name a face by its file's fingerprint (it.hash, the same whatever the file
// is called or where it sorts) and its number in that file, so a person keeps their id when the roll changes: the group that holds that
// face again. A group holding no anchor, or two (the faces came out grouped differently this time), gets a new number nobody tagged.
export function idsOf(groups, anchors = null) {
  const held = Object.keys(anchors ?? {});
  let next = Math.max(0, ...held.map(p => Number(p.slice(1)) || 0));
  return groups.map(us => { const hit = held.filter(p => us.some(u => u.anchor === anchors[p])); return hit.length === 1 ? hit[0] : `p${++next}`; });
}

// Sets it.people on every item and returns { people: [{ id, items, anchor, crop, crops }], by } (crops: paths in the work folder; by: printsBy),
// or null without the Mac tools.
export async function castRoll(items, workDir, { join = null, anchors = null } = {}) {
  for (const it of items) it.people = [];
  const tool = await swiftTool('sense');
  if (!tool) return null;
  const model = MODEL(), by = await printsBy();
  join ??= JOIN[by];
  const dir = path.join(workDir, 'cast', 'faces');
  await rm(dir, { recursive: true, force: true });
  await mkdir(dir, { recursive: true });
  // What to look at: a photo's own frame (every face in it), and for a clip the two biggest views, a second apart, of each face it follows.
  const want = [];
  for (const it of items) {
    if (it.kind === 'photo' && it.faces?.[0]?.boxes.length) want.push({ it, file: it.frames[0].file });
    if (it.kind !== 'video' || !it.faces?.length) continue;
    const frames = path.join(workDir, 'frames', `${it.id}-6fps`), files = (await readdir(frames)).sort();
    faceTracks(it.faces.map(s => ({ t: s.t, f: s.boxes }))).filter(k => k.length >= 2).forEach((k, n) => {
      const big = [...k].sort((a, b) => b.box[3] - a.box[3]).filter((s, j, all) => all.slice(0, j).every(o => Math.abs(o.t - s.t) >= 1)).slice(0, 2);
      for (const s of big) want.push({ it, file: path.join(frames, files[s.i]), key: `${it.id}#${n}`, anchor: `${it.hash}#${n}`, t0: k[0].t, t1: k.at(-1).t, box: s.box });
    });
  }
  if (!want.length) return { people: [], by };
  let seen;
  try {
    seen = lines(await exec(tool, [...(by === 'sface' ? ['sface', model] : ['prints']), dir, ...want.map(w => w.file)], { timeout: 300_000, maxBuffer: 1 << 28 }));
  } catch { return null; }
  const units = new Map();
  want.forEach((w, i) => {
    const o = seen[i];
    if (!o?.prints.length) return;
    // A photo gives one unit per face; a clip's view gives the face nearest the box it was picked for.
    const ks = w.box ? [o.faces.map((b, k) => [k, Math.hypot(b[0] + b[2] / 2 - w.box[0] - w.box[2] / 2, b[1] + b[3] / 2 - w.box[1] - w.box[3] / 2)]).sort((a, b) => a[1] - b[1])[0]].filter(([, dd]) => dd < 0.1).map(([k]) => k) : o.faces.map((_, k) => k);
    for (const k of ks) {
      const key = w.key ?? `${w.it.id}@${k}`, u = units.get(key) ?? { key, anchor: w.anchor ?? `${w.it.hash}@${k}`, it: w.it, t0: w.t0 ?? 0, t1: w.t1 ?? 0, prints: [], crops: [], size: 0 };
      u.prints.push(unit(o.prints[k]));
      if (o.faces[k][3] > u.size) { u.size = o.faces[k][3]; u.crops.unshift(o.crops[k]); } else u.crops.push(o.crops[k]);
      units.set(key, u);
    }
  });
  const list = [...units.values()].map(u => ({ ...u, v: mean(u.prints), apart: new Set() }));
  list.forEach((a, i) => list.forEach((b, j) => { if (i !== j && a.it === b.it && a.t0 <= b.t1 && b.t0 <= a.t1) a.apart.add(j); }));
  const order = new Map(items.map((it, i) => [it, i]));
  const first = g => Math.min(...g.map(i => order.get(list[i].it) * 10 - list[i].size));
  const groups = cluster(list, join).sort((a, b) => first(a) - first(b)).map(g => g.map(i => list[i]).sort((a, b) => b.size - a.size));
  const ids = idsOf(groups, anchors);
  const people = groups.map((us, n) => {
    for (const u of us) if (!u.it.people.includes(ids[n])) u.it.people.push(ids[n]);
    return { id: ids[n], items: [...new Set(us.map(u => u.it.id))], anchor: us[0].anchor, crop: us[0].crops[0], crops: us.flatMap(u => u.crops) };
  });
  return { people, by };
}

// `node rushes.mjs cast <folder>`: one crop per person and a cast.json for a human to fill in ({"p1": "Sam"}), with anchors.json beside it
// (which face each id stands for: a file fingerprint and a face number, nothing biometric). Run again on a changed roll (rushes.mjs passes
// the anchors back in), the people keep their ids and typed names, new people are added blank, and the crops are all of this run.
// A cast.json with no anchors.json beside it says nothing about who is who, so it starts again blank.
export async function writeCast(cast, workDir) {
  const dir = path.join(workDir, 'cast'), file = path.join(dir, 'cast.json'), anchorFile = path.join(dir, 'anchors.json');
  await mkdir(dir, { recursive: true });
  for (const f of await readdir(dir)) if (/^[px]\d+\.jpg$/.test(f)) await rm(path.join(dir, f));
  for (const p of cast.people) await copyFile(p.crop, path.join(dir, `${p.id}.jpg`));
  const old = f => readFile(f, 'utf8').then(JSON.parse, () => ({}));
  const anchors = await old(anchorFile), names = Object.keys(anchors).length ? await old(file) : {};
  for (const p of cast.people) { names[p.id] ??= ''; anchors[p.id] ??= p.anchor; }
  await writeFile(file, `${JSON.stringify(names, null, 2)}\n`);
  await writeFile(anchorFile, `${JSON.stringify(anchors, null, 2)}\n`);
  return file;
}

// A filled cast.json as { p1: 'Sam' }: first names only (letters, an apostrophe or a hyphen, at most 20), blanks dropped. Only strings:
// {"p1": null} leaves p1 unnamed, it does not name them "null".
export const readTags = json => Object.fromEntries(Object.entries(json ?? {}).filter(([k, v]) => /^p\d+$/.test(k) && typeof v === 'string' && /^[\p{L}][\p{L}'-]{0,19}$/u.test(v.trim())).map(([k, v]) => [k, v.trim()]));

// ---------- names in lines

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
// The names in a list (heard_names, redact): each entry, and each word of a name of several that is not an everyday one (nameParts), the
// same pieces enforce() hides in the notes: a chat called "The Boys" must not make "The" a name. A handle is not cut at _ . or @:
// "@its.me_on_drums" would make "its", "me", "on" and "drums" names. "a friend" is what older notes wrote in place of a name.
export const namesIn = list => [...new Set((list ?? []).filter(n => !/^a friend$/i.test(n)).flatMap(n => [n, ...nameParts(n)]).map(n => n.trim()).filter(n => n.length >= 2 && /\p{L}/u.test(n)))];
// A name counts where it is written as one: with a capital letter ("Will", not "they will"), exactly as listed when it is a handle
// ("riley_k"), or anywhere in a line with no capitals at all (a silent style's captions are lowercased). `not`: what may follow it.
// ponytail: an all-lowercase caption still loses an ordinary word that is also a name in the roll ("they will", with a Will in it).
export const nameRe = (n, not = '') => new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])${not ? `(?!${not})` : ''}`, 'giu');
const asName = (m, n, line) => /^\P{L}*\p{Lu}/u.test(m) || (m === n && /[^\p{L}'’ -]/u.test(n)) || !/\p{Lu}/u.test(line);
export const says = (n, line, not = '') => [...String(line ?? '').matchAll(nameRe(n, not))].some(([m]) => asName(m, n, line));
export const swapName = (line, n, to, not = '') => String(line ?? '').replace(nameRe(n, not), m => (asName(m, n, line) ? to : m));
// Every name the roll knows of that nobody tagged: said in a clip (heard_names) or written in a picture (redact).
export function strayNames(usable, allowed = []) {
  const ok = new Set(allowed.map(n => n.toLowerCase()));
  return namesIn(usable.flatMap(i => [...(i.desc?.heard_names ?? []), ...(i.desc?.redact ?? [])])).filter(n => !ok.has(n.toLowerCase()));
}
const OWNED = String.raw`['’]s\s+(?:[\p{L}-]+\s+){0,2}(?:camera\s+roll|roll|days?|nights?|week(?:end)?|month|life|story|photos|pictures|phone)\b`;

// Every line of a plan with the items on screen while it plays (a card's are those of the footage after it), and a way to change it.
function linesOf(plan, usable) {
  const byId = new Map(usable.map(i => [i.id, i])), out = [];
  const its = b => (b?.shots ?? []).map(s => byId.get(s.item)).filter(Boolean);
  plan.beats.forEach((b, i) => {
    const where = i === 0 ? 'the hook' : i === plan.beats.length - 1 ? 'the payoff' : `beat ${i + 1}`;
    const shown = its(b.card?.kind ? plan.beats.slice(i + 1).find(x => !x.card?.kind) : b);
    for (const k of ['say', 'text', 'label']) if (b[k]) out.push({ where, line: b[k], its: shown, set: v => { b[k] = v; } });
    if (b.card?.text) out.push({ where, line: b.card.text, its: shown, set: v => { b.card = { ...b.card, text: v }; } });
  });
  if (plan.end_card) out.push({ where: 'end card', line: plan.end_card, its: its(plan.beats.at(-1)), set: v => { plan.end_card = v; } });
  if (plan.title) out.push({ where: 'the title', line: plan.title, its: usable, set: v => { plan.title = v; } }); // the app shows it with the reel
  return out;
}
// The names in a line that are said over a shot they do not belong to: a tagged name whose person is not in it, or the owner's name
// other than as "Sam's week" when the owner is not tagged there.
// free: the style calls the person its reel is about by the owner's name (a genre with owner: 'on screen', Fight night's "Sam versus the
// hoop", Konrad 2026-12-08), so the owner's name is never misplaced.
const misplaced = (line, its, names, tags, owner, free = false) => names.filter(n => !(free && n.toLowerCase() === owner.toLowerCase() && !its.some(i => namedIn(i, tags).length)) && says(n, line, n.toLowerCase() === owner.toLowerCase() ? OWNED : '') && !its.some(i => namedIn(i, tags).includes(n)));

// The rule check for names. tags: { p1: 'Sam' } from the cast file; owner: whose roll it is. A tagged name may only be said about an
// item that person is in (the owner's also as "Sam's week"); any other name the roll knows of may not be said at all, quoted or not.
// Both are hard breaks in story() (lib/ai.mjs), and bleepNames() fixes whatever is left.
export function nameIssues(plan, usable, { tags = null, owner = '', free = false } = {}) {
  const named = [...new Set(Object.values(tags ?? {}))], stray = strayNames(usable, [...named, owner].filter(Boolean)), out = [];
  for (const { where, line, its } of linesOf(plan, usable)) {
    const bad = stray.find(n => says(n, line));
    if (bad) out.push(`${where}: says the name "${bad}", which nobody tagged. Say "someone"; quote around it`);
    for (const n of misplaced(line, its, named, tags, owner, free)) out.push(`${where}: calls someone ${n}, but ${n} is not in this shot. Use the name only on an item whose "named" lists it`);
  }
  return out;
}

// The last safety net, on every plan before the voice and the cut (a saved or hand-edited one too): a name nobody tagged, or a tagged name
// or the owner's over a shot that person is not in, becomes "someone" (never a bleep since 2026-12-08: Konrad, "don't bleep out names").
export function bleepNames(plan, usable, { tags = null, owner = '', free = false } = {}) {
  const named = [...new Set([...Object.values(tags ?? {}), owner].filter(Boolean))], stray = strayNames(usable, named);
  const was = JSON.stringify(plan);
  for (const i of usable) if (i.desc?.said_in_chat?.length) i.desc.said_in_chat = i.desc.said_in_chat.map(l => stray.reduce((o, n) => swapName(o, n, 'a friend'), l)); // a chat is drawn from its lines: a stray name in them goes too
  for (const { line, its, set } of linesOf(plan, usable)) {
    let v = stray.reduce((o, n) => swapName(o, n, 'someone'), line);
    for (const n of misplaced(v, its, named, tags, owner, free)) v = swapName(v, n, 'someone', n.toLowerCase() === owner.toLowerCase() ? OWNED : '');
    if (v !== line) set(/\p{Lu}/u.test(line) ? v.replace(/(^|[.!?]\s+)someone\b/g, '$1Someone') : v);
  }
  return JSON.stringify(plan) !== was;
}

// What the writer is told: on each item, the tagged people in it; and one section saying who may be named and how.
export const namedIn = (it, tags) => (it.people ?? []).map(p => tags?.[p]).filter(Boolean);
export function castBrief(usable, tags, owner = '') {
  // One person split into several (p2, p5) and tagged with one name twice is one entry.
  const names = [...new Set(usable.flatMap(i => namedIn(i, tags)))];
  if (!names.length) return '';
  const mine = names.find(n => n.toLowerCase() === owner.toLowerCase());
  return `NAMES (tagged by the owner; the only names allowed)
${names.map(n => `- ${n}: in ${usable.filter(i => namedIn(i, tags).includes(n)).map(i => i.id).join(', ')}`).join('\n')}
The owner tagged these people so the reel calls them by name: in a line about an item whose "named" lists a person, use that first name instead of "someone" (always in the hook and the payoff when a named person is in that shot). Everyone else, and anyone in an item that does not list them, stays "someone", "they", "the one filming". Never any other name.${mine ? `\n${mine} is the owner: the person tagged ${mine} is whose camera roll this is.` : ''}`;
}
