import { Image } from 'expo-image';

import { call, supabase } from '@/lib/supabase';
import { contestDay, finalDay } from '@/lib/contest';
import { KINDS, type Slot } from './contest';
import * as dev from './contest-dev';
import { shotsOn } from './shots';

export type ReplayShot = {
  id: string; slot: Slot; prompt: string; score: number; rank: number; entrants: number;
  line: string | null; face: boolean; uri: string;
  note?: { title: string; body: string; x?: number; y?: number } | null;
};
/** `shots` empty: you had no ranked photo that day (the rest is missing then, but `older` and `newer`). */
export type Replay = {
  day: string; older?: string | null; newer?: string | null;
  rank: number; players: number; total: number; shots: ReplayShot[];
};

export const dateLabel = (day: string) => new Date(day + 'T12:00:00').toLocaleDateString('en-US', {
  month: 'short', day: 'numeric', year: 'numeric',
});

/** The day the Board's button opens: the latest final board. The pretend contest has only today's. */
export const latestDay = (pretend: boolean) => (pretend ? contestDay : finalDay)(Date.now());

// Only the existing pretend contest uses this branch. Missing RPCs must never fabricate a result.
async function pretendDay(c: dev.Ctx): Promise<Replay> {
  const board = await dev.rpc('board', {}, c) as { is_me: boolean; rank: number; score: number }[];
  const me = board.find((r) => r.is_me);
  if (!me) return { day: c.day, rank: 0, players: board.length, total: 0, shots: [] };
  const entries = await dev.rpc('my_day', {}, c) as (ReplayShot & { entry_id: string })[];
  return {
    day: c.day, rank: me.rank, players: board.length, total: me.score,
    shots: entries.filter(e => e.rank).map(e => ({ ...e, id: e.entry_id, prompt: c.words[e.slot] })),
  };
}

// What each day's replay last was, with its photos fetched onto the phone ahead, so the replay opens on it at once.
// The links are signed for 10 minutes (media/entry-urls); fetched, the photos show from the phone after that.
const LINK_AGE = 8 * 60_000;
const WARM_MS = 5 * 60_000;
type Kept = { replay: Replay; at: number; stored: boolean };
const kept = new Map<string, Kept>();
const asking = new Map<string, Promise<Replay>>();
const keyOf = (day: string, who: string, pretend: boolean) => `${who}|${day}|${pretend}`;
const usable = (k?: Kept) => !!k && (k.stored || Date.now() - k.at < LINK_AGE);
const same = (a: Replay, b: Replay) => JSON.stringify(a, (k, v) => (k === 'uri' ? undefined : v)) === JSON.stringify(b, (k, v) => (k === 'uri' ? undefined : v));

/** The day's replay as last loaded, when its photos can still be shown. */
export const keptReplay = (day: string, who: string, pretend: boolean) => {
  const k = kept.get(keyOf(day, who, pretend));
  return usable(k) ? k!.replay : undefined;
};
/** Try again: the next load starts over, new links and all. */
export const forgetReplay = (day: string, who: string, pretend: boolean) => void kept.delete(keyOf(day, who, pretend));

/** A day's replay from the server; one ask at a time per day. Throws 'pending' before that board is final. */
export function loadReplay(day: string, who: string, name: string, pretend: boolean): Promise<Replay> {
  const key = keyOf(day, who, pretend);
  let p = asking.get(key);
  if (!p) {
    p = ask(day, who, name, pretend).finally(() => asking.delete(key));
    asking.set(key, p);
  }
  return p;
}

/** The Board tab, shown: its button's replay (and, on a day you had no photo in, the one before) loaded ahead. */
export function warmReplay(who: string, name: string, pretend: boolean) {
  const day = latestDay(pretend);
  const k = kept.get(keyOf(day, who, pretend));
  if (!who || (usable(k) && Date.now() - k!.at < WARM_MS)) return;
  loadReplay(day, who, name, pretend)
    .then((r) => { if (!r.shots.length && r.older) return loadReplay(r.older, who, name, pretend); })
    .catch(() => {});
}

async function ask(day: string, who: string, name: string, pretend: boolean): Promise<Replay> {
  const today = contestDay(Date.now());
  const ctx = { day: today, name, me: who, color: '', words: shotsOn(today).shots.map(s => s.words) };
  let result: Replay;
  if (pretend) {
    result = day === today ? await pretendDay(ctx) : { day, rank: 0, players: 0, total: 0, shots: [] };
  } else {
    const { data, error } = await supabase.rpc('daily_replay', { requested: day });
    if (error) throw error;
    if (data?.pending) throw new Error('pending');
    result = { day, ...data, shots: data?.shots ?? [] };
  }
  const key = keyOf(day, who, pretend);
  if (!result.shots.length) {
    kept.set(key, { replay: result, at: Date.now(), stored: true });
    return result;
  }
  const args = { entry_ids: result.shots.map(s => s.id) };
  const urls = pretend ? await dev.route('media/entry-urls', args, ctx) as Record<string, string>
    : await call<Record<string, string>>('media/entry-urls', args);
  const shots = result.shots.map(s => {
    if (!urls[s.id]) throw new Error('missing_photo');
    return { ...s, prompt: s.prompt || KINDS[s.slot], uri: urls[s.id] };
  });
  const replay = { ...result, shots };
  // The same results as kept: keep those, links and all, so the photos already on the phone are what shows.
  const was = kept.get(key);
  if (usable(was) && same(was!.replay, replay)) {
    if (was!.stored) was!.at = Date.now();
    return was!.replay;
  }
  const entry: Kept = { replay, at: Date.now(), stored: false };
  kept.set(key, entry);
  Image.prefetch(shots.map(s => s.uri), 'memory-disk').then(ok => { entry.stored = ok; }, () => {});
  return replay;
}
