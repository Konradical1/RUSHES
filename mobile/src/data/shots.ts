// The day's three shots on this phone: the list (the server's, the same for everyone, kept for offline), which of
// today's clips is which shot, and what the phone's judge saw in each clip. One copy for the whole app, outside React,
// so Home, the camera roll screen and the camera all see the same slots. The rules themselves are lib/shots.ts.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';

import type { RollItem } from '@/data/types';
import { setShotsFor } from '@/lib/make';
import { isoDate } from '@/lib/rules';
import { assign, countBits, dayIndex, fresh, hasBit, put, take, toBits, type Mine, type Rule, type Seen, type ShotDay } from '@/lib/shots';
import { SHOTS } from '@/lib/shots-list';
import { supabase } from '@/lib/supabase';
import Photos from '../../modules/photos';
import { useStore } from './store';

const LIST = 'rushes.shots.list.v1';
const MINE = 'rushes.shots.mine.v1';

/** `ready`: what the phone kept has been read, so nothing writes over it before then. */
type State = { ready: boolean; list: ShotDay[]; mine: Mine; seen: Record<string, Seen> };
let state: State = { ready: false, list: SHOTS, mine: fresh(''), seen: {} };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const get = () => state;
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
  if (patch.mine || patch.seen) AsyncStorage.setItem(MINE, JSON.stringify({ mine: state.mine, seen: state.seen })).catch(() => {});
}

// Read once per launch: what the phone kept, then the server's list (it may have been edited in Studio).
let started = false;
async function start() {
  if (started) return;
  started = true;
  try {
    const [list, mine] = await AsyncStorage.multiGet([LIST, MINE]);
    const kept = mine[1] ? (JSON.parse(mine[1]) as Pick<State, 'mine' | 'seen'>) : null;
    const had = list[1] ? (JSON.parse(list[1]) as ShotDay[]) : null;
    set({ ready: true, ...(had?.length ? { list: had } : {}), ...(kept?.mine ? kept : {}) });
  } catch {
    set({ ready: true }); // unreadable: start empty
  }
  const { data, error } = await supabase.from('shots').select('*').order('n');
  if (error || !data?.length) return; // offline, or a server without the list yet: what was kept stands
  const rows: ShotDay[] = data.map((r) => ({
    n: r.n,
    shots: [
      { words: r.thing, rule: r.thing_rule as Rule | null },
      // A place took "a person"'s slot; a server without the place column still has the person words.
      { words: r.place ?? r.person, rule: (r.place ? r.place_rule : r.person_rule) as Rule | null },
      { words: r.moment, rule: r.moment_rule as Rule | null },
    ],
  }));
  set({ list: rows });
  AsyncStorage.setItem(LIST, JSON.stringify(rows)).catch(() => {});
}

/** The three for a date (YYYY-MM-DD). Also for the week of morning notifications. */
export const shotsOn = (day: string, list = state.list): ShotDay => list[dayIndex(day, list.length)];

/** The list, current: a screen outside Home (the contest's Board) re-renders when the server's arrives. */
export function useShotList(): ShotDay[] {
  useEffect(() => void start(), []);
  return useSyncExternalStore(subscribe, () => state.list);
}

/** The list as the phone last had it, for code outside React (notify.ts): the server's when it was ever read, else the app's own. */
export async function keptList(): Promise<ShotDay[]> {
  if (state.list !== SHOTS) return state.list;
  try {
    const kept = JSON.parse((await AsyncStorage.getItem(LIST)) ?? 'null') as ShotDay[] | null;
    return kept?.length ? kept : SHOTS;
  } catch {
    return SHOTS;
  }
}

// "Film shot" opens the camera for one slot: the next clip taken goes in it.
let filming: { slot: number; since: number } | null = null;
const FILMING_MS = 10 * 60_000;
export const filmFor = (slot: number, since: number) => void (filming = { slot, since });
export const cancelFilming = (since: number) => { if (filming?.since === since) filming = null; };

const judging = new Set<string>(); // ids with the judge now, so two screens never ask twice

/**
 * Today's three and where you are with them. `clips`: the clip in each slot, or null. `got`: how many friends have
 * each. Calling it also keeps the slots up to date: new clips go to the phone's judge, and what fits is put in.
 */
export function useShots() {
  const { roll, friends } = useStore();
  const { ready, list, mine, seen } = useSyncExternalStore(subscribe, get, get);
  const day = roll.day;
  const today = useMemo(() => roll.items.filter((i) => isoDate(new Date(i.at)) === day), [roll.items, day]);
  const three = shotsOn(day, list);
  const ids = today.map((i) => i.id).join();

  useEffect(() => void start(), []);

  // A new day starts empty; what the phone kept for this same day stands.
  useEffect(() => {
    if (ready && get().mine.day !== day) set({ mine: fresh(day), seen: {} });
  }, [ready, day, mine.day]);

  // New clips go to the judge (on the phone; nothing is sent anywhere).
  useEffect(() => {
    if (mine.day !== day) return;
    const ask = today.filter((i) => !get().seen[i.id] && !judging.has(i.id)).map((i) => i.id);
    if (!ask.length || !Photos.score) return;
    ask.forEach((id) => judging.add(id));
    Photos.score(ask)
      .then((scores) => {
        const more: Record<string, Seen> = Object.fromEntries(scores.map((s) => [s.id, { labels: s.labels ?? [], faces: s.faces, colors: s.colors ?? [] }]));
        // One the judge gave nothing for (gone from Photos) is marked seen too, so it is not asked about again.
        for (const id of ask) more[id] ??= {};
        set({ seen: { ...get().seen, ...more } });
      })
      .catch(() => {})
      .finally(() => ask.forEach((id) => judging.delete(id)));
  }, [ids, mine.day, day]);

  // What was filmed for a slot goes in it; then the phone fills what else it can.
  useEffect(() => {
    if (get().mine.day !== day) return;
    // ponytail: no clips read yet looks the same as a day with none, and the first must not empty the kept shots (it
    // did at every launch). So a day whose every clip was deleted keeps its shots until one arrives; a loaded flag on the roll if that matters.
    if (!today.length && get().mine.slots.some(Boolean)) return;
    let next = get().mine;
    if (filming && Date.now() - filming.since > FILMING_MS) filming = null;
    const since = filming?.since ?? 0;
    const shot = filming && today.find((i) => i.at >= since && !next.slots.includes(i.id));
    if (filming && shot) {
      next = put(next, filming.slot, shot.id);
      filming = null;
    }
    next = assign(three.shots, today, get().seen, next);
    if (next !== get().mine) set({ mine: next });
  }, [three, ids, seen, day, mine]);

  // Friends' rings (days.shots) count contest entries now: the server writes them on enter, not the phone from the roll.
  const bits = mine.day === day ? toBits(mine.slots) : 0;

  const byId = useMemo(() => new Map(today.map((i) => [i.id, i])), [today]);
  const clips = mine.slots.map((id) => (id && byId.get(id)) || null) as (RollItem | null)[];
  return {
    three,
    today,
    clips,
    bits,
    done: countBits(bits),
    /** Friends who have shot `i` today. */
    got: (i: number) => friends.filter((f) => hasBit(f.shotsToday, i)).length,
    /** You say this clip is that shot. */
    put: useCallback((slot: number, id: string) => set({ mine: put(get().mine, slot, id) }), []),
    /** You say the clip in this slot is not that shot. */
    take: useCallback((slot: number) => set({ mine: take(get().mine, slot) }), []),
  };
}

/** The clips you have for today's three, for the reel's pick (store.tsx): a shot you got is always in your reel. */
export const useShotSlots = () => useSyncExternalStore(subscribe, () => state.mine.slots);

/** Which clip is which shot, for the engine: the three, each with the job item number it is (null: not got). */
export function jobShots(day: string, n: (id: string) => number | undefined) {
  const three = shotsOn(day);
  if (state.mine.day !== day) return null;
  return three.shots.map((s, i) => ({ words: s.words, n: (state.mine.slots[i] ? n(state.mine.slots[i]!) : undefined) ?? null }));
}
setShotsFor(jobShots);
