// Dev tools: the photo contest with no server. A believable day of made-up players, the labelled house players among
// them, answering in the server's own shapes (the my_day, board and next_votes rows, the media and contest routes), so
// data/contest.ts reads it exactly as it reads the server. On with Profile > dev > pretend contest, or by itself when
// the server has no contest yet. Kept in memory only: a relaunch starts the day again, and nothing is sent anywhere.
// Their photos are the onboarding's four pictures (no people in them); yours are the JPEGs you enter.
import { Image } from 'react-native';

import { aiScore, bonus, MAX_SWAPS, photoAvg, voteScore, type AiParts, type CastVote } from '@/lib/contest';
import { channel, defaultChannel } from '@/theme';

/** What the pretend server needs to know about now and you. */
export type Ctx = { day: string; me: string; name: string; color: string; words: string[] };

/** Your lifetime points while pretending. */
export const POINTS = 4_180;

const PLAYERS: [name: string, house: boolean][] = [
  ['toast.ghost', true], ['captain.crumb', true], ['lamp.wizard', true], ['sir.mopsalot', true],
  ['juno.k', false], ['marbles', false], ['tess.films', false], ['okra', false],
  ['pip.pip', false], ['wren', false], ['nobu.n', false], ['sunny.side', false],
];
/** Badges a few pretend players wear, so the board shows each one. */
const BADGES: Record<string, string[]> = { 'juno.k': ['beta'], marbles: ['invite'], 'tess.films': ['beta', 'crew'], okra: ['crew'], wren: ['beta', 'invite'], 'pip.pip': ['dev', 'beta'] };
const COLORS = [...Object.values(channel), defaultChannel];
const WHO = new Map(PLAYERS.map(([name, house], k) => [`pretend.${name}`, { name, house, color: COLORS[k % COLORS.length] }]));

// The onboarding's pictures, each with the judge's lines for it.
const PICTURES: [picture: number, lines: string[]][] = [
  [require('../../assets/clips/clip1.jpg'), ['this dog has never had a bad day.', 'nap level: expert.', 'the couch won. the couch always wins.']],
  [require('../../assets/clips/clip2.jpg'), ['a very confident stack.', 'breakfast with a plot twist on top.', 'the burnt ones are the brave ones.']],
  [require('../../assets/clips/clip3.jpg'), ['socks on, worries off.', 'two feet, one sunset, zero plans.', "the screen's view is nice. yours is better."]],
  [require('../../assets/clips/clip4.jpg'), ['the floor is a storyboard.', 'quiet room, loud sunlight.', 'the light found every sock.']],
];
const YOURS = ['the judge leaned in for this one.', 'simple, clean, and it works.', 'more going on here than it lets on.', 'that one earns its spot.', 'the light did you a favour.'];

/** A number from 0 to 1, always the same for the same words, so the day looks the same all day. */
function roll(key: string): number {
  let h = 2166136261;
  for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
  return (h >>> 0) / 2 ** 32;
}
const int = (key: string, lo: number, hi: number) => lo + Math.floor(roll(key) * (hi - lo + 1));

type E = {
  id: string; user: string; slot: number; status: 'scoring' | 'scored'; parts: AiParts | null; line: string | null;
  sum: number; n: number; bonus: number; at: number; pic: number | null; uri: string | null; swaps: number;
};
type Vote = { entry: string; against: string | null; stars: number; lookMs: number };
type World = { day: string; me: string; entries: E[]; votes: Vote[] };
let world: World | null = null;
let made = 0;

function today(c: Ctx): World {
  if (world?.day === c.day && world.me === c.me) return world;
  const entries: E[] = [];
  PLAYERS.forEach(([name, house], k) => {
    const giver = 20 + int(`${c.day}:${name}:bonus`, 0, 70);
    for (let slot = 0; slot < 3; slot++) {
      const key = `${c.day}:${name}:${slot}`;
      if (!house && roll(`${key}:in`) < 0.25) continue; // not everyone gets all three; house players always do
      const n = int(`${key}:n`, 0, 14);
      const pic = int(`${key}:pic`, 0, PICTURES.length - 1);
      entries.push({
        id: `pretend.${c.day}.${name}.${slot}`, user: `pretend.${name}`, slot, status: 'scored',
        parts: { fits: int(`${key}:f`, 4, 10), creative: int(`${key}:c`, 3, 10), funny: int(`${key}:u`, 2, 9), craft: int(`${key}:k`, 4, 10) },
        line: PICTURES[pic][1][int(`${key}:l`, 0, 2)],
        sum: Math.min(5 * n, Math.max(n, Math.round((2.2 + roll(`${key}:avg`) * 2.4) * n))), n,
        bonus: house ? 0 : giver, at: k * 3 + slot, pic, uri: null, swaps: 0,
      });
    }
  });
  world = { day: c.day, me: c.me, entries, votes: [] };
  return world;
}

const live = (e: E) => e.status === 'scored';
// The votes' head start follows the judge's points, as on the server.
const votesOf = (e: E) => voteScore(e.sum, e.n, e.parts ? aiScore(e.parts) : undefined);
const scoreOf = (e: E) => (live(e) && e.parts ? aiScore(e.parts) + e.bonus + votesOf(e) : 0);
const unlocked = (w: World) => w.entries.some((e) => e.user === w.me && live(e));
const rankOf = (w: World, e: E) => 1 + w.entries.filter((o) => live(o) && o.slot === e.slot && scoreOf(o) > scoreOf(e)).length;

/** Your votes as the bonus sees them (lib/contest.ts): a duel counts once, by its winner's row. */
function cast(w: World): CastVote[] {
  const byId = new Map(w.entries.map((e) => [e.id, e]));
  return w.votes.flatMap((v): CastVote[] => {
    const e = byId.get(v.entry);
    const o = v.against ? byId.get(v.against) : undefined;
    if (!e || (v.against && !o)) return [];
    if (!o) return [{ stars: v.stars, lookMs: v.lookMs, avg: photoAvg(e.sum, e.n) }];
    return v.stars === 5 ? [{ duel: true, lookMs: v.lookMs, agreed: photoAvg(e.sum, e.n) >= photoAvg(o.sum, o.n) }] : [];
  });
}
function rebonus(w: World) {
  const b = bonus(cast(w));
  for (const e of w.entries) if (e.user === w.me) e.bonus = b;
}

/** The crowd votes on yours as the day goes on: a vote every 15 s or so, a dozen at most. */
function crowd(w: World) {
  for (const e of w.entries) {
    if (e.user !== w.me || !live(e)) continue;
    const due = Math.min(12, Math.floor((Date.now() - e.at) / 15_000));
    while (e.n < due) e.sum += int(`${e.id}:${++e.n}`, 2, 5);
  }
}

/** The vote checks, in the server's order. */
function votable(w: World, id: string): E {
  if (!unlocked(w)) throw new Error('locked');
  const e = w.entries.find((x) => x.id === id && live(x));
  if (!e) throw new Error('not_found');
  if (e.user === w.me) throw new Error('own');
  if (w.votes.some((v) => v.entry === id)) throw new Error('voted');
  return e;
}

/** A server function (supabase.rpc) by name. Refusals throw their code, as the server's do. */
export async function rpc(name: string, args: Record<string, any>, c: Ctx): Promise<unknown> {
  const w = today(c);
  crowd(w);
  if (name === 'my_day') {
    return w.entries
      .filter((e) => e.user === w.me)
      .map((e) => ({
        day: w.day, slot: e.slot, entry_id: e.id, status: e.status, refused: null,
        fits: e.parts?.fits ?? null, creative: e.parts?.creative ?? null, funny: e.parts?.funny ?? null, craft: e.parts?.craft ?? null,
        ai: e.parts ? aiScore(e.parts) : 0, votes: votesOf(e), bonus: e.bonus, score: scoreOf(e), line: e.line,
        swaps_left: MAX_SWAPS - e.swaps, rank: live(e) ? rankOf(w, e) : null, hidden: false,
        entrants: w.entries.filter((o) => live(o) && o.slot === e.slot).length,
      }));
  }
  if (name === 'board') {
    const slot: number | null = args.slot ?? null;
    const people = new Map<string, { score: number; best: E }>();
    for (const e of w.entries) {
      if (!live(e) || (slot !== null && e.slot !== slot)) continue;
      const p = people.get(e.user);
      if (!p) people.set(e.user, { score: scoreOf(e), best: e });
      else {
        p.score += scoreOf(e);
        if (scoreOf(e) > scoreOf(p.best)) p.best = e;
      }
    }
    const open = unlocked(w);
    const sorted = [...people].sort(([, a], [, b]) => b.score - a.score || a.best.at - b.best.at);
    return sorted.map(([user, p]) => {
      const me = user === w.me;
      const who = WHO.get(user);
      return {
        rank: 1 + sorted.filter(([, q]) => q.score > p.score).length, user_id: user, username: me ? c.name : who?.name,
        color: me ? c.color : who?.color, score: p.score, entry_id: open || me ? p.best.id : null, line: p.best.line,
        house: !!who?.house, is_me: me, badges: me ? ['dev', 'beta', 'crew'] : BADGES[who?.name ?? ''],
      };
    });
  }
  if (name === 'next_votes') {
    if (!unlocked(w)) throw new Error('locked');
    const lim = Math.min(30, Math.max(1, args.lim ?? 10));
    const done = new Set(w.votes.map((v) => v.entry));
    const salt = w.votes.length;
    const pool = w.entries
      .filter((e) => live(e) && e.user !== w.me && !done.has(e.id))
      .sort((a, b) => a.n - b.n || roll(`${a.id}:${salt}`) - roll(`${b.id}:${salt}`));
    if (args.mode !== 'duel') return pool.slice(0, lim).map((e) => ({ slot: e.slot, words: c.words[e.slot], a: e.id, b: null }));
    const pairs: { slot: number; words: string; a: string; b: string }[] = [];
    const waiting = new Map<number, E>();
    for (const e of pool) {
      const other = waiting.get(e.slot);
      if (!other) waiting.set(e.slot, e);
      else {
        waiting.delete(e.slot);
        pairs.push({ slot: e.slot, words: c.words[e.slot], a: other.id, b: e.id });
        if (pairs.length >= lim) break;
      }
    }
    return pairs;
  }
  if (name === 'vote_stars') {
    if (!unlocked(w)) throw new Error('locked');
    if (!(args.stars >= 1 && args.stars <= 5)) throw new Error('bad_vote');
    const e = votable(w, args.entry);
    w.votes.push({ entry: e.id, against: null, stars: args.stars, lookMs: args.look_ms });
    e.sum += args.stars;
    e.n += 1;
    rebonus(w);
    return null;
  }
  if (name === 'vote_duel') {
    if (!unlocked(w)) throw new Error('locked');
    if (args.winner === args.loser) throw new Error('bad_vote');
    const win = votable(w, args.winner);
    const lose = votable(w, args.loser);
    if (win.slot !== lose.slot) throw new Error('bad_vote');
    w.votes.push({ entry: win.id, against: lose.id, stars: 5, lookMs: args.look_ms }, { entry: lose.id, against: win.id, stars: 1, lookMs: args.look_ms });
    win.sum += 5;
    win.n += 1;
    lose.sum += 1;
    lose.n += 1;
    rebonus(w);
    return null;
  }
  if (name === 'report') return null; // hidden on the phone already; nobody else to tell
  throw new Error('not_found');
}

/** An Edge Function route (call()) by name. Your entry is never uploaded: its uri is kept here instead. */
export async function route(name: string, body: Record<string, any>, c: Ctx): Promise<unknown> {
  const w = today(c);
  if (name === 'media/entry-upload') {
    if (![0, 1, 2].includes(body.slot)) throw new Error('bad_slot');
    const old = w.entries.find((e) => e.user === w.me && e.slot === body.slot);
    if (old && old.swaps >= MAX_SWAPS) throw new Error('no_swaps');
    const e: E = {
      id: `pretend.${w.day}.you.${++made}`, user: w.me, slot: body.slot, status: 'scoring', parts: null, line: null, sum: 0, n: 0,
      bonus: bonus(cast(w)), at: Date.now(), pic: null, uri: body.uri ?? null, swaps: old ? old.swaps + 1 : 0,
    };
    w.entries = [...w.entries.filter((x) => x !== old), e]; // a swap starts from zero votes
    return { entry_id: e.id, url: '', headers: {}, swaps_left: MAX_SWAPS - e.swaps };
  }
  if (name === 'media/entry-urls') {
    const open = unlocked(w);
    const ids = new Set<string>(body.entry_ids ?? []);
    return Object.fromEntries(
      w.entries
        .filter((e) => ids.has(e.id) && (e.user === w.me || (open && live(e))))
        .flatMap((e) => {
          const uri = e.uri ?? (e.pic === null ? null : Image.resolveAssetSource(PICTURES[e.pic][0])?.uri);
          return uri ? [[e.id, uri]] : [];
        }),
    );
  }
  if (name === 'contest/score') {
    await new Promise((done) => setTimeout(done, 1200)); // the judge takes a moment
    const e = world?.entries.find((x) => x.id === body.entry_id && x.user === w.me);
    if (!e) throw new Error('not_found');
    if (!e.parts) {
      const key = e.uri ?? e.id;
      e.parts = { fits: int(`${key}:f`, 5, 10), creative: int(`${key}:c`, 3, 10), funny: int(`${key}:u`, 2, 9), craft: int(`${key}:k`, 4, 10) };
      e.line = YOURS[int(`${key}:l`, 0, YOURS.length - 1)];
      e.status = 'scored';
      e.at = Date.now(); // the crowd starts now
    }
    return { status: e.status, refused: null, ai: aiScore(e.parts), ...e.parts, line: e.line };
  }
  throw new Error('not_found');
}
