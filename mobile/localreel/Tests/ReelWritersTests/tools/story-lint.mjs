// The engine's story() and lint, run in node for the ReelWriters proof (ReelWritersProofTests). The test spawns this and talks JSON
// lines over stdio; every model call story() makes is sent back to Swift, which answers with the writer under test.
//   Swift -> node: {type:"run", id, golden, items?}         run story() on a golden roll (items: notes to use instead of the golden's)
//                  {type:"answer", id, response | error}     the answer to a send
//                  {type:"check", id, plan}                  lint a plan of the current run (the chain's patch check)
//   node -> Swift: {type:"send", id, body}                    one model call
//                  {type:"checked", id, issues}
//                  {type:"done", id, plan, issues, check, path, ms, sends, payoff, golden_payoff}
// Reads the golden from LOCALREEL_GOLDEN (private: nothing of it is written anywhere). No network, no keys.
import { load, diskHost } from '../../../js/parity.mjs';
import { readFileSync } from 'node:fs';
import { createInterface } from 'node:readline';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const G = process.env.LOCALREEL_GOLDEN;
const engineRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../../../../engine');
const out = m => process.stdout.write(JSON.stringify(m) + '\n');
const waiting = new Map();
let next = 0, current = null;

const host = diskHost();
host.send = body => new Promise((res, rej) => { const id = `s${++next}`; waiting.set(id, { res, rej }); out({ type: 'send', id, body }); });
host.cancel = () => {};
const { call, ctx } = load(host);

const kindOf = t => t.startsWith('THIS STEP: THE STORY') ? 'pick' : /^THIS STEP: THE (?:LINES|CAPTIONS)/.test(t) ? 'lines' : t.startsWith('YOUR DRAFT') ? 'patch' : 'draft';

// The seed whose payoff is the golden's (the engine picks between two candidates by the seed's parity).
async function seedFor(items, genre, sub, owner, sfx, want) {
  const real = host.send;
  let got = null;
  host.send = async body => { const t = body.messages[0].content.at(-1).text; if (kindOf(t) === 'pick') got ??= /the item is (c\d+)/.exec(t)?.[1] ?? null; throw new Error('probe'); };
  for (const seed of [0, 1]) {
    got = null;
    try { await call('RushesEngine.writeStory', { items, genre, sub, owner, seed, sfx }); } catch {}
    if (got === want) { host.send = real; return seed; }
  }
  host.send = real;
  return 0;
}

async function run(m) {
  const I = JSON.parse(readFileSync(path.join(G, m.golden, 'inputs.json'), 'utf8'));
  const P = JSON.parse(readFileSync(path.join(G, m.golden, 'plan.json'), 'utf8'));
  const genre = I.genre, owner = I.owner ?? '', sub = I.sub ?? 'auto';
  let items = (m.items ?? I.items).map(({ frames, ...it }) => it);
  if (m.items) items = (await call('RushesEngine.notes', items)).items; // finishNotes: bleeps, clip_music, funny scores
  const catalog = JSON.parse(readFileSync(path.join(engineRoot, 'assets', 'sfx-local', 'sfx.json'), 'utf8'));
  const sounds = await call('RushesEngine.soundsFor', { genre, catalog, dir: path.join(engineRoot, 'assets', 'sfx-local') });
  const sfx = Object.entries(sounds.sfx).map(([name, e]) => ({ name, when: e.when ?? '' }));
  ctx.RushesEngine.setEnv({ RUSHES_STORY_SKELETON: genre });
  const want = P.beats.at(-1)?.shots?.[0]?.item;
  const seed = await seedFor(items, genre, sub, owner, sfx, want);
  current = { items, genre, owner, sub };
  const t0 = performance.now(), before = next;
  let plan, error;
  try { plan = (await call('RushesEngine.writeStory', { items, genre, sub, owner, seed, sfx })).plan; } catch (e) { error = String(e?.message ?? e); }
  const ms = Math.round(performance.now() - t0);
  const check = plan ? await call('RushesEngine.checkPlan', { plan, items, genre, owner }) : [];
  out({ type: 'done', id: m.id, plan, error, issues: plan?.issues ?? [], check, path: plan?.path ?? null, ms, sends: next - before, seed,
        payoff: plan?.beats?.at(-1)?.shots?.[0]?.item ?? null, golden_payoff: want });
}

const rl = createInterface({ input: process.stdin });
rl.on('line', async line => {
  if (!line.trim()) return;
  const m = JSON.parse(line);
  if (m.type === 'answer') {
    const w = waiting.get(m.id); waiting.delete(m.id);
    if (!w) return;
    if (m.error) w.rej(new Error(m.error)); else w.res(m.response);
  } else if (m.type === 'check') {
    const issues = current ? await call('RushesEngine.checkPlan', { plan: m.plan, items: current.items, genre: current.genre, owner: current.owner }) : [];
    out({ type: 'checked', id: m.id, issues });
  } else if (m.type === 'run') {
    run(m).catch(e => out({ type: 'done', id: m.id, error: String(e?.stack ?? e) }));
  } else if (m.type === 'quit') process.exit(0);
});
out({ type: 'ready' });
