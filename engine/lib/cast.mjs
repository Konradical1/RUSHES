// CAST LIST. Who is who across one roll, worked out on the phone by code, never by the AI, and only when asked for
// (`node rushes.mjs cast <folder>`, or `--cast cast.json`). In the real app this is opt-in and runs on the phone; the only thing
// that reaches the server is the first names a person typed into their own cast list.
//   castRoll()   each face big enough to read is turned upright, cropped tight and described by Apple Vision's image feature
//                print (tools/sense.swift prints). A face followed through a clip is one unit. Units are joined bottom-up (average
//                distance) while closer than JOIN, never two faces seen at once in one picture. People are p1, p2 ... by first appearance.
//                The prints are biometric data about minors: they live in local variables of castRoll and nowhere else (not on the
//                items, not in the notes, the report or any cache). What leaves it is `it.people` (['p1', 'p2']) and one crop per person.
//   names        the rule check (nameIssues) and the last safety net (bleepNames): a name nobody tagged is never said or shown.
import path from 'node:path';
import { mkdir, readdir, copyFile, writeFile, rm, access } from 'node:fs/promises';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { swiftTool, lines, faceTracks } from './ingest.mjs';

const exec = promisify(execFile);
// How far apart (1 - cosine of the two prints) two faces may be and still be one person. Measured on two real rolls (README, "Cast list"):
// the same person came out 0.10 to 0.55 apart and two different people as close as 0.15, so no number separates them. 0.15 is set so
// that nobody is merged with someone else (a name on the wrong face is the harm); the price is that one person is split into several.
// ponytail: a generic image print, not a face recogniser. Swap in an on-device face model and measure this knob again.
const JOIN = Number(process.env.RUSHES_CAST_JOIN) || 0.15;

const unit = v => { const n = Math.hypot(...v) || 1; return v.map(x => x / n); };
const mean = vs => unit(vs[0].map((_, j) => vs.reduce((s, v) => s + v[j], 0) / vs.length));
export const distance = (a, b) => 1 - a.reduce((s, x, j) => s + x * b[j], 0);

// Bottom-up clustering. units: [{ v (unit vector), apart: Set of unit indexes it can never join }]. Returns a list of index lists.
export function cluster(units, join = JOIN) {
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

// Sets it.people on every item and returns { people: [{ id, items, anchor, crop, crops }] } (crops: paths in the work folder), or null
// without the Mac tools. anchors ({ p1: 'c03#0' }, written by writeCast) keep the ids a human tagged: a person is the one whose group
// holds that face again. A group holding no anchor, or two (the faces came out grouped differently this time), gets an x id nobody tagged.
export async function castRoll(items, workDir, { join = JOIN, anchors = null } = {}) {
  for (const it of items) it.people = [];
  const tool = await swiftTool('sense');
  if (!tool) return null;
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
      for (const s of big) want.push({ it, file: path.join(frames, files[s.i]), key: `${it.id}#${n}`, t0: k[0].t, t1: k.at(-1).t, box: s.box });
    });
  }
  if (!want.length) return { people: [] };
  let seen;
  try {
    seen = lines(await exec(tool, ['prints', dir, ...want.map(w => w.file)], { timeout: 300_000, maxBuffer: 1 << 28 }));
  } catch { return null; }
  const units = new Map();
  want.forEach((w, i) => {
    const o = seen[i];
    if (!o?.prints.length) return;
    // A photo gives one unit per face; a clip's view gives the face nearest the box it was picked for.
    const ks = w.box ? [o.faces.map((b, k) => [k, Math.hypot(b[0] + b[2] / 2 - w.box[0] - w.box[2] / 2, b[1] + b[3] / 2 - w.box[1] - w.box[3] / 2)]).sort((a, b) => a[1] - b[1])[0]].filter(([, dd]) => dd < 0.1).map(([k]) => k) : o.faces.map((_, k) => k);
    for (const k of ks) {
      const key = w.key ?? `${w.it.id}@${k}`, u = units.get(key) ?? { key, it: w.it, t0: w.t0 ?? 0, t1: w.t1 ?? 0, prints: [], crops: [], size: 0 };
      u.prints.push(unit(o.prints[k]));
      if (o.faces[k][3] > u.size) { u.size = o.faces[k][3]; u.crops.unshift(o.crops[k]); } else u.crops.push(o.crops[k]);
      units.set(key, u);
    }
  });
  const list = [...units.values()].map(u => ({ ...u, v: mean(u.prints), apart: new Set() }));
  list.forEach((a, i) => list.forEach((b, j) => { if (i !== j && a.it === b.it && a.t0 <= b.t1 && b.t0 <= a.t1) a.apart.add(j); }));
  const order = new Map(items.map((it, i) => [it, i]));
  const first = g => Math.min(...g.map(i => order.get(list[i].it) * 10 - list[i].size));
  const people = cluster(list, join).sort((a, b) => first(a) - first(b)).map((g, n) => {
    const us = g.map(i => list[i]).sort((a, b) => b.size - a.size), hit = Object.keys(anchors ?? {}).filter(p => us.some(u => u.key === anchors[p]));
    const id = !anchors ? `p${n + 1}` : hit.length === 1 ? hit[0] : `x${n + 1}`;
    for (const u of us) if (!u.it.people.includes(id)) u.it.people.push(id);
    return { id, items: [...new Set(us.map(u => u.it.id))], anchor: us[0].key, crop: us[0].crops[0], crops: us.flatMap(u => u.crops) };
  });
  return { people };
}

// `node rushes.mjs cast <folder>`: one crop per person and a cast.json for a human to fill in ({"p1": "Sam"}), with anchors.json beside it
// (which face each id stands for: an item id and a face number, nothing biometric). A filled cast.json is never overwritten.
export async function writeCast(cast, workDir) {
  const dir = path.join(workDir, 'cast'), file = path.join(dir, 'cast.json');
  await mkdir(dir, { recursive: true });
  for (const p of cast.people) await copyFile(p.crop, path.join(dir, `${p.id}.jpg`));
  if (await access(file).then(() => true, () => false)) return file;
  await writeFile(file, `${JSON.stringify(Object.fromEntries(cast.people.map(p => [p.id, ''])), null, 2)}\n`);
  await writeFile(path.join(dir, 'anchors.json'), `${JSON.stringify(Object.fromEntries(cast.people.map(p => [p.id, p.anchor])), null, 2)}\n`);
  return file;
}

// A filled cast.json as { p1: 'Sam' }: first names only (letters, an apostrophe or a hyphen, at most 20), blanks dropped.
export const readTags = json => Object.fromEntries(Object.entries(json ?? {}).filter(([k, v]) => /^p\d+$/.test(k) && /^[\p{L}][\p{L}'-]{0,19}$/u.test(String(v).trim())).map(([k, v]) => [k, String(v).trim()]));

// ---------- names in lines

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const word = n => new RegExp(`(?<![\\p{L}\\p{N}])${esc(n)}(?![\\p{L}\\p{N}])`, 'iu');
// Every name the roll knows of that nobody tagged: said in a clip (heard_names), written in a picture (redact), and each word of those.
export function strayNames(usable, allowed = []) {
  const ok = new Set(allowed.map(n => n.toLowerCase()));
  return [...new Set(usable.flatMap(i => [...(i.desc?.heard_names ?? []), ...(i.desc?.redact ?? [])]).flatMap(n => [n, ...n.split(/[\s_.@]+/)]).map(n => n.trim()).filter(n => n.length >= 2 && /\p{L}/u.test(n) && !ok.has(n.toLowerCase())))];
}
const OWNED = String.raw`['’]s\s+(?:[\p{L}-]+\s+){0,2}(?:camera\s+roll|roll|days?|nights?|week(?:end)?|month|life|story|photos|pictures|phone)\b`;

// The rule check for names. tags: { p1: 'Sam' } from the cast file; owner: whose roll it is. A tagged name may only be said about an
// item that person is in (the owner's also as "Sam's week"); any other name the roll knows of may not be said at all, quoted or not.
export function nameIssues(plan, usable, { tags = null, owner = '' } = {}) {
  const byId = new Map(usable.map(i => [i.id, i])), out = [];
  const named = Object.entries(tags ?? {}), stray = strayNames(usable, [...named.map(([, n]) => n), owner].filter(Boolean));
  const check = (where, line, its) => {
    if (!line) return;
    const bad = stray.find(n => word(n).test(line));
    if (bad) out.push(`${where}: says the name "${bad}", which nobody tagged. Say "someone"; inside a quote write [bleep] in its place`);
    for (const n of new Set(named.map(([, x]) => x))) {
      const bare = n.toLowerCase() === owner.toLowerCase() ? line.replace(new RegExp(`${esc(n)}${OWNED}`, 'giu'), '') : line;
      if (word(n).test(bare) && !its.some(i => namedIn(i, tags).includes(n))) out.push(`${where}: calls someone ${n}, but ${n} is not in this shot. Use the name only on an item whose "named" lists it`);
    }
  };
  plan.beats.forEach((b, i) => {
    const where = i === 0 ? 'the hook' : i === plan.beats.length - 1 ? 'the payoff' : `beat ${i + 1}`;
    const shown = b.card?.kind ? plan.beats.slice(i + 1).find(x => !x.card?.kind) : b, its = (shown?.shots ?? []).map(s => byId.get(s.item)).filter(Boolean);
    for (const line of [b.say, b.text, b.label, b.card?.text]) check(where, line, its);
  });
  check('end card', plan.end_card, (plan.beats.at(-1)?.shots ?? []).map(s => byId.get(s.item)).filter(Boolean));
  return out;
}

// The last safety net, after the story: any name nobody tagged that is still in a line becomes [bleep] (spoken as a bleep, drawn as a black bar).
export function bleepNames(plan, usable, allowed = []) {
  const stray = strayNames(usable, allowed);
  const fix = s => stray.reduce((o, n) => o.replace(new RegExp(word(n).source, 'giu'), '[bleep]'), s ?? '');
  const was = JSON.stringify(plan);
  plan.beats = plan.beats.map(b => ({ ...b, say: fix(b.say), text: fix(b.text), ...(b.label != null ? { label: fix(b.label) } : {}), ...(b.card ? { card: { ...b.card, text: fix(b.card.text) } } : {}) }));
  plan.end_card = fix(plan.end_card);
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
