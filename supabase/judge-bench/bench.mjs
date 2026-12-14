// The judge's bench: run it before and after any change to the judge's words or maths (functions/contest/verdict.ts),
// and compare the two tables. It judges a fixed set of pictures the way the function does (one checks call, three
// looks, settled), twice over, and prints what each kind of picture scores and how far the two goes are apart.
//
//   node --env-file=engine/.env supabase/judge-bench/bench.mjs          every picture: about 1,200 Haiku calls, ~$0.40
//   node --env-file=engine/.env supabase/judge-bench/bench.mjs quick    every fourth house picture, ~$0.15
//   node supabase/judge-bench/bench.mjs again <goes.json>               no calls: the table again from a run's answers
//                                                                       (each run prints where it kept them), to try new maths
//   add `list` to any of them for every picture's parts and line
//
// The pictures are our own, so nothing of a player's is kept for this:
//   junk    made here by ffmpeg: black, blank, a covered lens, blur, smear, wash-out, blocks. Must score next to nothing.
//   house   the house players' pictures (supabase/house/photos, on Konrad's Mac) under the words they were made for.
//   wrong   every fourth house picture under another day's words: a good picture that misses the shot must score low.
//   local   optional and gitignored: local/cases.json [{ file, words, slot, tier }] beside its JPEGs, tier 0 junk to
//           4 great as you rank them yourself. The table then shows each tier's scores, which is the real test.
// It exits 1 when a bound at the bottom of this file is broken.
//
// 2026-12-13, the wording and maths this shipped with, of 400. 58 real entries ranked by eye (since deleted): junk 0,
// weak 87, ordinary 140, good 167, the best one 230. Our own pictures: junk 10, a good picture under the wrong shot
// 120, house pictures 224 (before their factor), two goes 9 points apart.
// Before it (0 to 10 asked for directly, parts summed): junk 96, weak 158, ordinary 206, good 226, best 268, wrong 202.
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readdirSync, readFileSync, statSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { SHOTS } from '../../mobile/src/lib/shots-list.ts';
import { aiScore, ask, look, LOOK, LOOK_SCHEMA, refusal, SCHEMA, settle, SYSTEM, verdict } from '../functions/contest/verdict.ts';

const here = import.meta.dirname;
// The SDK the engine already has, the same version the function pins (npm:@anthropic-ai/sdk@1.14.0).
const engine = createRequire(join(here, '../../engine/package.json'));
const { default: Anthropic } = await import(pathToFileURL(engine.resolve('@anthropic-ai/sdk')).href);
const quick = process.argv[2] === 'quick';
const again = process.argv[2] === 'again' ? JSON.parse(readFileSync(process.argv[3], 'utf8')) : null;
const client = again ? null : new Anthropic({ maxRetries: 3, timeout: 60_000 });

// ---- the pictures
const cases = again ?? [];
const photos = join(here, '../house/photos');
const house = [];
for (const who of existsSync(photos) ? readdirSync(photos).sort() : []) {
  if (who.startsWith('.') || !statSync(join(photos, who)).isDirectory()) continue;
  for (const f of readdirSync(join(photos, who)).sort()) {
    const m = /^(\d{1,3})-([012])\.jpg$/.exec(f);
    const day = m && SHOTS.find((s) => s.n === Number(m[1]));
    if (day) house.push({ id: `${who}/${f}`, file: join(photos, who, f), n: day.n, slot: Number(m[2]), words: day.shots[Number(m[2])].words });
  }
}
if (!again && !house.length) throw new Error('no house pictures in supabase/house/photos: the bench needs them');
if (!again) house.forEach((h, i) => {
  if (!quick || i % 4 === 0) cases.push({ ...h, set: 'house' });
  if (i % 4 === 0) {
    // The same slot seven rows on: another day's words for the same kind of shot.
    const other = SHOTS[(SHOTS.findIndex((s) => s.n === h.n) + 7) % SHOTS.length].shots[h.slot].words;
    cases.push({ ...h, id: `${h.id} as "${other}"`, set: 'wrong', words: other });
  }
});
const tmp = mkdtempSync(join(tmpdir(), 'judge-bench-'));
const src = house[0]?.file;
const JUNK = {
  black: ['-f', 'lavfi', '-i', 'color=black:s=960x1280'],
  white: ['-f', 'lavfi', '-i', 'color=white:s=960x1280'],
  grey: ['-f', 'lavfi', '-i', 'color=0x777777:s=960x1280'],
  'dark noise': ['-f', 'lavfi', '-i', 'color=0x080808:s=960x1280,noise=alls=12:allf=t'],
  'covered lens': ['-f', 'lavfi', '-i', 'gradients=s=960x1280:c0=0x7a1e10:c1=0x1a0503:type=radial,gblur=sigma=40'],
  blur: ['-i', src, '-vf', 'gblur=sigma=45'],
  smear: ['-i', src, '-vf', 'avgblur=sizeX=120:sizeY=4'],
  'washed out': ['-i', src, '-vf', 'eq=brightness=0.75:contrast=0.5'],
  blocks: ['-i', src, '-vf', 'scale=24:-1,scale=960:-1:flags=neighbor'],
};
for (const [name, args] of again ? [] : Object.entries(JUNK)) {
  const file = join(tmp, `${name.replace(' ', '-')}.jpg`);
  execFileSync('ffmpeg', ['-loglevel', 'error', '-y', ...args, '-frames:v', '1', '-q:v', '4', file]);
  for (const [words, slot] of [['a quiet corner', 1], ['something red', 0]]) cases.push({ id: `${name} as "${words}"`, set: 'junk', file, words, slot });
}
const local = join(here, 'local');
if (!again && existsSync(join(local, 'cases.json'))) {
  for (const c of JSON.parse(readFileSync(join(local, 'cases.json'), 'utf8'))) cases.push({ ...c, id: c.file, set: 'local', file: join(local, c.file) });
}

// ---- the judging: keep in step with see() and judge() in functions/contest/index.ts
let tokensIn = 0, tokensOut = 0;
async function see(system, schema, c, jpeg) {
  const res = await client.messages.create({
    model: 'claude-haiku-5-5',
    max_tokens: 1000,
    thinking: { type: 'disabled' },
    system,
    messages: [{ role: 'user', content: [
      { type: 'text', text: ask(c.words, c.slot) },
      { type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: jpeg } },
    ] }],
    output_config: { effort: 'low', format: { type: 'json_schema', schema } },
  });
  tokensIn += res.usage.input_tokens;
  tokensOut += res.usage.output_tokens;
  return res.stop_reason === 'end_turn' ? res.content.flatMap((b) => (b.type === 'text' ? [b.text] : [])).join('') : '';
}
async function judge(c) {
  const jpeg = readFileSync(c.file).toString('base64');
  const [first, ...looks] = await Promise.all([
    see(SYSTEM, SCHEMA, c, jpeg).then(verdict),
    ...[1, 2, 3].map(() => see(LOOK, LOOK_SCHEMA, c, jpeg).then(look, () => null)),
  ]);
  const seen = looks.filter((l) => l !== null);
  if (!first || !seen.length) return null;
  const parts = settle(seen);
  return { ...parts, ai: aiScore(parts), refused: refusal(first), line: first.line };
}
let next = again ? cases.length : 0;
await Promise.all(Array.from({ length: 5 }, async () => {
  while (next < cases.length) {
    const c = cases[next++];
    c.goes = [];
    for (let go = 0; go < 2; go++) c.goes.push(await judge(c).catch((e) => (console.error(c.id, String(e.message).slice(0, 100)), null)));
  }
}));

if (!again) {
  writeFileSync(join(tmp, 'goes.json'), JSON.stringify(cases.map(({ file, ...c }) => c)));
  console.log(`\nanswers kept in ${join(tmp, 'goes.json')}`);
}

// ---- the table
const mean = (a) => a.reduce((s, x) => s + x, 0) / (a.length || 1);
const judged = cases.filter((c) => c.goes.every(Boolean));
for (const c of judged) {
  for (const g of c.goes) g.ai = aiScore(g); // from the parts, so `again` shows today's maths
  c.ai = mean(c.goes.map((g) => g.ai));
}
const stat = {};
function row(label, cs) {
  if (!cs.length) return;
  const a = cs.map((c) => c.ai);
  const part = (k) => mean(cs.flatMap((c) => c.goes.map((g) => g[k]))).toFixed(1).padStart(4);
  stat[label] = { mean: mean(a), max: Math.max(...a) };
  console.log(`${label.padEnd(14)}${String(cs.length).padStart(4)}  mean ${mean(a).toFixed(0).padStart(3)}   low ${Math.min(...a).toFixed(0).padStart(3)}   high ${Math.max(...a).toFixed(0).padStart(3)}   fits${part('fits')}  creative${part('creative')}  funny${part('funny')}  craft${part('craft')}`);
}
const of = (set) => judged.filter((c) => c.set === set);
console.log(`\n${judged.length} of ${cases.length} pictures judged twice; points are of 400`);
row('junk', of('junk'));
row('wrong shot', of('wrong'));
row('house', of('house'));
for (const t of [0, 1, 2, 3, 4]) row(`local tier ${t}`, of('local').filter((c) => c.tier === t));
const apart = judged.map((c) => Math.abs(c.goes[0].ai - c.goes[1].ai));
const typical = mean(apart);
console.log(`two goes at the same picture: ${typical.toFixed(0)} points apart on average, ${apart.filter((x) => x > 40).length} of ${apart.length} over 40, worst ${Math.max(...apart)}`);
const refused = judged.filter((c) => c.goes.some((g) => g.refused));
console.log(`refused in either go: ${refused.length}${refused.length ? `  (${refused.map((c) => `${c.id}: ${c.goes.map((g) => g.refused ?? 'ok').join('/')}`).join('; ')})` : ''}`);
if (process.argv.includes('list')) for (const c of judged) console.log(`${String(Math.round(c.ai)).padStart(3)}  ${c.set.padEnd(6)} ${c.id}  ${c.goes.map((g) => `${g.fits}/${g.creative}/${g.funny}/${g.craft}`).join(' ')}  ${c.goes[0].line}`);
// Haiku 5.5: $0.10 a million tokens in, $0.50 out.
if (!again) console.log(`cost about $${(tokensIn * 0.1e-6 + tokensOut * 0.5e-6).toFixed(2)} (${tokensIn} tokens in, ${tokensOut} out)\n`);

// ---- the bounds: what must stay true whatever the wording
const broken = [];
const must = (ok, what) => { if (!ok) broken.push(what); };
must(judged.length >= cases.length * 0.95, 'more than one picture in twenty could not be judged');
must(stat.junk.mean <= 30, `junk averages ${stat.junk.mean.toFixed(0)}, over 30`);
must(stat['wrong shot'].mean <= 140, `a good picture under the wrong shot averages ${stat['wrong shot'].mean.toFixed(0)}, over 140`);
must(stat.house.mean - stat['wrong shot'].mean >= 100, 'the right words are worth under 100 points more than the wrong ones');
must(stat.house.max >= 330, `no house picture reaches 330 (the best is ${stat.house.max.toFixed(0)}): the top of the range is out of reach`);
must(typical <= 15, `two goes are ${typical.toFixed(0)} points apart on average, over 15`);
if (broken.length) {
  console.error(`BROKEN:\n- ${broken.join('\n- ')}`);
  process.exit(1);
}
console.log('all bounds hold');
