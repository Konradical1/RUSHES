// The photo contest on this phone: your three entries today, the boards, the photos to vote on. One copy outside
// React, as data/shots.ts, so Home, the Board tab and voting all see the same entries. The rules and the scores are the
// server's (supabase/migrations/20261210000200_contest.sql, read only through its functions); lib/contest.ts is the
// same maths, for a number to show before the server's arrives. With Profile > dev > pretend contest on, or a server
// without the contest, everything runs on made-up players (contest-dev.ts) in the same shapes, so every screen works
// in the simulator. A release build never pretends: a server without the contest says "the contest opens soon.".
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { closesAt, contestDay, isOpen, voteScore, type AiParts } from '@/lib/contest';
import { mergePage, PAGE_SIZE, type PageInfo } from '@/lib/boardPages';
import { call, configured, supabase } from '@/lib/supabase';
import { defaultChannel } from '@/theme';
import * as dev from './contest-dev';
import { shotsOn, useShotList } from './shots';
import { DEV_TOOLS, useStore } from './store';
import { toBadges, type BadgeId, type User } from './types';

export type Slot = 0 | 1 | 2;
export const KINDS = ['a thing', 'a place', 'a moment'] as const;
export type Refusal = 'face' | 'unsafe' | 'not_a_photo';
/** One of your entries today. `uri`: a signed link, or the JPEG on this phone you just entered, or a pretend picture. */
export type Entry = {
  id: string; slot: Slot; status: 'scoring' | 'scored' | 'refused'; refused: Refusal | null;
  parts: AiParts | null; ai: number; votes: number; bonus: number; score: number; line: string | null;
  swapsLeft: number; rank: number | null; hidden: boolean; uri: string | null;
  /** The judge saw a face in it: only your friends see this one. */
  face: boolean;
  /** How many photos are in this shot today (judged and showing); null until the server says. */
  entrants: number | null;
  /** Still 'scoring', and this phone has given up asking the judge (no photo arrived, or it kept failing): Swap it. */
  stalled: boolean;
};
export type Contest = {
  day: string; open: boolean; closesAt: number; words: [string, string, string];
  mine: [Entry | null, Entry | null, Entry | null]; total: number; points: number;
  pretend: boolean; loading: boolean; refresh: () => Promise<void>;
  /** my_day failed (offline, a 500, no contest on the server): its code, for troubleWords; null when it answered. */
  failed: string | null;
};
export type EnterResult = { ok: true; entry: Entry } | { ok: false; code: string; words: string };
export type BoardRow = {
  incognito?: boolean;
  position: number;
  rank: number; userId: string; username: string; color: string; score: number;
  entryId: string | null; uri: string | null; line: string | null; house: boolean; isMe: boolean;
  /** They have a photo in that you may not see: a face in it, and you are not friends. */
  friendsOnly: boolean;
  badges?: BadgeId[]; // worn by their name; they arrive a moment after the rows (badges_of)
};
export type VotingStyle = 'stars' | 'duel';
export type VoteCard = { key: string; slot: Slot; words: string; a: { id: string; uri: string | null }; b: { id: string; uri: string | null } | null };

const WORDS: Record<string, string> = {
  face: 'No faces in this one, try another.',
  unsafe: "We can't take that one. Try another.",
  not_a_photo: 'That looks like a screenshot. One you took, please.',
  not_today: "That one's not from today.",
  no_swaps: 'Three swaps is the limit. This one stays.',
  closed: "Today's closed. New three at midnight, New York time.",
  no_consent: 'Say yes to the AI judge first.',
  voted: 'You voted on that one.',
  own: "That one's yours.",
  not_found: "That photo's gone.",
  judge_failed: 'The judge blinked. Try again.',
  no_photo: "The upload didn't finish. Try again.",
  not_open: 'The contest opens soon.',
};
/** A server refusal (or a judge's) in the app's words. */
export const codeWords = (code: string): string => WORDS[code] ?? "That didn't work. Try again.";
/** A load that failed, in place of an empty state that would say something untrue ("nobody yet", "all caught up"). */
export const troubleWords = (code: string): string => (code === 'not_open' ? WORDS.not_open : "Can't reach RUSHES. Pull to try again.");
/** A refused entry's card. With no swap left, nothing to try: just what happened. */
export const refusedWords = (code: string, canSwap: boolean): string =>
  canSwap ? codeWords(code) : `${{ face: 'No faces in this one.', unsafe: "We can't take that one.", not_a_photo: 'That looks like a screenshot.' }[code] ?? "That one didn't go in."} That was the last swap for today.`;
const codeOf = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e)).trim();

// ---------- the rows the server's functions return ----------

type DayRow = {
  day: string; slot: Slot; entry_id: string; status: Entry['status']; refused: Refusal | null;
  fits: number | null; creative: number | null; funny: number | null; craft: number | null;
  ai: number; votes: number; bonus: number; score: number; line: string | null; swaps_left: number; rank: number | null; hidden: boolean; entrants?: number; face?: boolean;
};
type BoardRpcRow = { position_no: number; visible_count: number; my_position: number | null; contest_date: string; rank: number; user_id: string; username: string; color: string | null; score: number; entry_id: string | null; line: string | null; house: boolean; is_me: boolean; badges?: string[]; friends_only?: boolean };
type QueueRow = { slot: Slot; words: string; a: string; b: string | null };
type Upload = { entry_id: string; url: string; headers: Record<string, string>; swaps_left: number };
type Scored = { status: Entry['status']; refused: Refusal | null; ai: number; fits: number; creative: number; funny: number; craft: number; line: string | null };

// ---------- the one copy ----------

type Three = [Entry | null, Entry | null, Entry | null];
type Votes = { style: VotingStyle; cards: VoteCard[]; loaded: boolean; blocked: 'closed' | null };
type State = {
  who: string; // the signed-in user all this is of; '' signed out
  pretend: boolean;
  late: boolean; // settings.contest_late: everyone may enter and vote after 21:00 (contest_late(), asked with my_day)
  now: number; // the clock, moved at 21:00 and midnight New York and on return to the front, not every second
  front: number; // bumped with it: everything loads again
  day: string; // the day `mine` is of; '' until my_day first answers
  mine: Three;
  pages: Record<string, PageInfo>;
  stories: { day: string; list: StoryShot[]; fallback: boolean } | null;
  boards: Record<string, BoardRow[]>; // 'all', '0', '1', '2'
  deep: { at: string; rows: Record<string, BoardRow | null> }; // useDeepRows' finds by `slot:id` (null: not on it), for deepAt
  votes: Votes;
  busy: Record<string, boolean>; // 'mine', 'votes' and the board keys, while a load is out
  failed: Record<string, string>; // the same keys, when their last load threw: the code
};
const NONE: Three = [null, null, null];
const NO_ROWS: BoardRow[] = [];
const blank = () => ({ stories: null, day: '', mine: NONE, boards: {}, pages: {}, deep: { at: '', rows: {} }, votes: { style: 'stars', cards: [], loaded: false, blocked: null } as Votes, busy: {}, failed: {} });
let state: State = { who: '', pretend: !configured, late: false, now: Date.now(), front: 0, ...blank() };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const get = () => state;
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
function busy(key: string, on: boolean) {
  const busy = { ...state.busy };
  if (on) busy[key] = true;
  else delete busy[key];
  set({ busy });
}
/** A load's outcome: `code` when it threw, null when it answered. */
const failed = (key: string, code: string | null) => {
  if ((state.failed[key] ?? null) === code) return;
  const { [key]: _, ...rest } = state.failed;
  set({ failed: code === null ? rest : { ...rest, [key]: code } });
};

let gen = 0; // bumped at every switch of account or of pretend: an answer for an older one is dropped
let missing = false; // dev builds: this server has no contest (PGRST202, or the media routes 404): pretend from then on
const me = { name: '', color: defaultChannel, dev: false }; // for the pretend board: your row looks like you

function switchTo(who: string, devOn: boolean) {
  gen++;
  me.dev = devOn;
  local.clear();
  links.clear();
  loads.clear();
  set({ who, pretend: !configured || missing || devOn, front: state.front + 1, ...blank() });
}

// Loads by key ('mine', a board, the vote queue), one at a time: a second ask while one is out gets that one. A
// switch forgets them all, so an answer for the old account (dropped by `gen`) never holds up the new one's.
const loads = new Map<string, Promise<void>>();
function once(key: string, run: (g: number) => Promise<void>): Promise<void> {
  const out = loads.get(key);
  if (out) return out;
  const g = gen;
  busy(key, true);
  const p = run(g).finally(() => {
    if (loads.get(key) === p) loads.delete(key);
    if (g === gen) busy(key, false);
  });
  loads.set(key, p);
  return p;
}
// When a load ('mine', a board) last answered, and for which front. A screen that opens soon after, on the same front,
// is shown that answer instead of asking again: every answer redraws every screen, a story opening over Home included.
// The front moves on return to the app, at 21:00 and midnight, after an entry and after voting, and everything loads
// again then; Home and the Board tab, mounted once, never ask more often than that.
const FRESH_MS = 5 * 60_000;
const answered = new Map<string, { front: number; at: number }>();
const fresh = (key: string) => {
  const a = answered.get(key);
  return !!a && a.front === state.front && Date.now() - a.at < FRESH_MS;
};
/** Dev builds only. A release build is never shown made-up players as real people: it says the contest opens soon. */
function goPretend() {
  if (!DEV_TOOLS) throw new Error('not_open');
  if (missing) return;
  missing = true;
  switchTo(state.who, me.dev);
}

const wordsOn = (day: string) => shotsOn(day).shots.map((s) => s.words);
const fake = (): dev.Ctx => {
  const day = contestDay(Date.now());
  return { day, me: state.who, name: me.name, color: me.color, words: wordsOn(day) };
};

/** A contest function on the server, or the pretend one. Refusals throw their code. */
async function rpc<T>(name: string, args: Record<string, unknown> = {}): Promise<T> {
  if (state.pretend) return (await dev.rpc(name, args, fake())) as T;
  const { data, error } = await supabase.rpc(name, args);
  if (error?.code === 'PGRST202') {
    goPretend(); // no such function: a server without the contest (throws not_open in a release build)
    return (await dev.rpc(name, args, fake())) as T;
  }
  if (error) throw new Error(error.message);
  return data as T;
}
/** A media or contest route, or the pretend one. */
async function route<T>(name: string, body: Record<string, unknown>): Promise<T> {
  if (state.pretend) return (await dev.route(name, body, fake())) as T;
  try {
    return await call<T>(name, body);
  } catch (e) {
    if (!name.startsWith('media/entry-') || codeOf(e) !== 'not_found') throw e;
    goPretend(); // a media function without the contest's routes
    return (await dev.route(name, body, fake())) as T;
  }
}

// ---------- photo links ----------

const LINK_AGE = 8 * 60_000; // signed links last 10 minutes (media/entry-urls); ask again two minutes early
const links = new Map<string, { url: string; at: number }>();
const local = new Map<string, string>(); // entry id -> the JPEG on this phone it was entered from: shown over any link
const uriOf = (id: string | null) => (id ? (local.get(id) ?? links.get(id)?.url ?? null) : null);

/** Links for these entries, then every row and card shows them. Ones you may not see (locked) come back without. */
async function loadLinks(ids: (string | null)[]) {
  const want = [...new Set(ids)].filter((id): id is string => !!id && !local.has(id) && !(Date.now() - (links.get(id)?.at ?? 0) < LINK_AGE));
  if (!want.length) return; // every row was made with its link already: nothing has changed
  for (let i = 0; i < want.length; i += 100) {
    const got = await route<Record<string, string>>('media/entry-urls', { entry_ids: want.slice(i, i + 100) }).catch(() => ({}) as Record<string, string>);
    for (const [id, url] of Object.entries(got ?? {})) links.set(id, { url, at: Date.now() });
  }
  const pic = (x: { id: string; uri: string | null }) => ({ id: x.id, uri: uriOf(x.id) });
  // A board whose links are all as they were stays the same rows, so nothing drawn from it draws again.
  const relink = (rows: BoardRow[]) => (rows.some((r) => r.uri !== uriOf(r.entryId)) ? rows.map((r) => ({ ...r, uri: uriOf(r.entryId) })) : rows);
  set({
    mine: state.mine.map((e) => e && { ...e, uri: uriOf(e.id) }) as Three,
    boards: Object.fromEntries(Object.entries(state.boards).map(([k, rows]) => [k, relink(rows)])),
    votes: { ...state.votes, cards: state.votes.cards.map((c) => ({ ...c, a: pic(c.a), b: c.b && pic(c.b) })) },
  });
}

// ---------- reported photos: gone for you at once, whatever the server decides ----------

const REPORTED = 'rushes.contest.reported.v1';
const reported = new Set<string>();
function hide(id: string) {
  reported.add(id);
  AsyncStorage.setItem(REPORTED, JSON.stringify([...reported].slice(-200))).catch(() => {});
  const gone = (r: BoardRow) => (r.entryId === id ? { ...r, entryId: null, uri: null, line: null } : r);
  set({
    stories: state.stories && { ...state.stories, list: state.stories.list.filter(x => x.row.entryId !== id) },
    boards: Object.fromEntries(Object.entries(state.boards).map(([k, rows]) => [k, rows.map(gone)])),
    votes: { ...state.votes, cards: state.votes.cards.filter((c) => c.a.id !== id && c.b?.id !== id) },
  });
}

// ---------- the clock and the front ----------

let listening = false;
let clock: ReturnType<typeof setTimeout> | undefined;
/** Wakes at 21:00 New York (the board goes final) and at midnight there (a new day), and loads everything again. */
function arm() {
  clearTimeout(clock);
  const now = Date.now();
  const close = closesAt(contestDay(now));
  const next = now < close ? close : close + 3 * 3_600_000; // clocks change at 2 am, so midnight is always 3 h after 21:00
  clock = setTimeout(() => {
    set({ now: Date.now(), front: state.front + 1 });
    arm();
  }, Math.min(next - now + 1000, 2 ** 31 - 1));
}
function listen() {
  if (listening) return;
  listening = true;
  let last = AppState.currentState;
  AppState.addEventListener('change', (next) => {
    if (last === 'background' && next === 'active') {
      set({ now: Date.now(), front: state.front + 1 });
      arm();
    }
    last = next;
  });
  arm();
  AsyncStorage.getItem(REPORTED)
    .then((raw) => (JSON.parse(raw ?? '[]') as string[]).forEach((id) => reported.add(id)))
    .catch(() => {});
}
let later: ReturnType<typeof setTimeout> | undefined;
/** Everything again once voting pauses for 3 s, not after every vote: your bonus moves the boards too. */
function soon() {
  clearTimeout(later);
  later = setTimeout(() => set({ front: state.front + 1 }), 3000);
}

/** Every hook here: keeps this copy on who is signed in and on the dev switch. */
function useLive() {
  const { me: you, user } = useStore();
  const s = useSyncExternalStore(subscribe, get, get);
  const self = user(you.id);
  const devOn = DEV_TOOLS && !!you.devContest;
  useEffect(() => {
    listen();
    me.name = self?.username ?? you.username;
    me.color = self?.color ?? defaultChannel;
    if (you.id !== state.who || devOn !== me.dev) switchTo(you.id, devOn);
  }, [you.id, you.username, self?.username, self?.color, devOn]);
  return { s, self };
}

/** Open for entries and votes. A dev build is held open after 21:00 as the server holds a dev account (Konrad tests in
 * the SF evening); anyone else on a dev build gets "today's closed." from the server then. */
const openAt = (s: State) => s.pretend || DEV_TOOLS || s.late || isOpen(s.now);

// ---------- your entries ----------

const toEntry = (r: DayRow): Entry => ({
  id: r.entry_id, slot: r.slot, status: r.status, refused: r.refused,
  parts: r.fits == null ? null : { fits: r.fits, creative: r.creative ?? 0, funny: r.funny ?? 0, craft: r.craft ?? 0 },
  ai: r.ai ?? 0, votes: r.votes ?? 0, bonus: r.bonus ?? 0, score: r.score ?? 0, line: r.line, swapsLeft: r.swaps_left,
  rank: r.rank, entrants: r.entrants ?? null, hidden: !!r.hidden, face: !!r.face, uri: uriOf(r.entry_id), stalled: stalled(r.entry_id, r.status),
});
function putMine(e: Entry) {
  const mine = [...state.mine] as Three;
  mine[e.slot] = e;
  set({ mine, day: state.day || contestDay(Date.now()) });
}

let retryMine: ReturnType<typeof setTimeout> | undefined;
/** my_day: your 0 to 3 entries today. */
function loadMine(): Promise<void> {
  if (!state.who) return Promise.resolve();
  return once('mine', async (g) => {
    const front = state.front;
    try {
      const [rows0, late] = await Promise.all([rpc<DayRow[]>('my_day'), rpc<boolean>('contest_late').catch(() => state.late)]);
      const rows = rows0 ?? [];
      if (g !== gen) return;
      const mine = [...NONE] as Three;
      for (const r of rows) mine[r.slot] = toEntry(r);
      set({ day: rows[0]?.day ?? contestDay(Date.now()), mine, late: !!late });
      failed('mine', null);
      answered.set('mine', { front, at: Date.now() });
      await loadLinks(mine.map((e) => e?.id ?? null));
    } catch (e) {
      if (__DEV__) console.warn('contest my_day', e);
      if (g !== gen) return;
      failed('mine', codeOf(e));
      // Home goes by this to keep you from entering over entries it can't see: asked again soon, not only on return.
      clearTimeout(retryMine);
      if (codeOf(e) !== 'not_open') retryMine = setTimeout(() => g === gen && void loadMine(), 10_000);
    } finally {
      if (g === gen) watch();
    }
  });
}

// While an entry is with the judge: my_day every 5 s, and the judge asked again when its last answer failed (a 502, offline).
// An entry still scoring at launch is sent to the judge again; the server's claim_judge answers 'busy' at no cost
// while a first call is still out. TRIES failures and the phone gives up: the card says so and offers Swap.
const TRIES = 4;
const judging = new Map<string, number>(); // entry id -> failed judge calls from this phone
const asking = new Set<string>(); // entry ids with the judge right now
// Asking again won't help: no photo arrived, swapped out, or Photos to AI turned off.
const HOPELESS = ['no_photo', 'not_found', 'bad_entry', 'no_consent'];
const stalled = (id: string, status: Entry['status']) => status === 'scoring' && (judging.get(id) ?? 0) >= TRIES;
let ticking: ReturnType<typeof setTimeout> | undefined;
function watch() {
  if (ticking || !state.mine.some((e) => e?.status === 'scoring' && !e.stalled)) return;
  ticking = setTimeout(() => {
    ticking = undefined;
    for (const e of state.mine) {
      if (e?.status === 'scoring' && !asking.has(e.id) && (judging.get(e.id) ?? 0) < TRIES) judge(e.id).then(scored, () => {});
    }
    void loadMine(); // which watches again
  }, 5000);
}
async function judge(id: string): Promise<{ id: string; r: Scored }> {
  asking.add(id);
  try {
    return { id, r: await route<Scored>('contest/score', { entry_id: id }) };
  } catch (e) {
    judging.set(id, HOPELESS.includes(codeOf(e)) ? TRIES : (judging.get(id) ?? 0) + 1);
    throw e;
  } finally {
    asking.delete(id);
  }
}
/** The judge's answer into the entry at once; my_day brings the rank after. */
function scored({ id, r }: { id: string; r: Scored }): Entry | null {
  const e = state.mine.find((x) => x?.id === id);
  if (!e) return null;
  const ok = r.status === 'scored';
  // Just judged, so no votes yet: the votes' head start follows the judge's points (my_day brings the server's number).
  const votes = ok && e.status === 'scoring' ? voteScore(0, 0, r.ai) : e.votes;
  const next: Entry = {
    ...e, status: r.status, refused: r.refused, ai: ok ? r.ai : 0, line: r.line, votes,
    parts: ok ? { fits: r.fits, creative: r.creative, funny: r.funny, craft: r.craft } : null,
    score: ok && !e.hidden ? r.ai + e.bonus + votes : 0, stalled: stalled(id, r.status),
  };
  putMine(next);
  return next;
}

// A row the server made whose photo never arrived, by shot: the same photo sent again goes to that row (media's
// reupload), so a failed upload costs no swap and leaves no photo-less entry behind.
const unsent = new Map<Slot, { id: string; uri: string }>();

/** `uri`: a 1280 px JPEG file already face-checked by the caller. Uploads, then scores. */
export async function enter(slot: Slot, photo: { uri: string; takenAt: number }): Promise<EnterResult> {
  const failed = (code: string): EnterResult => ({ ok: false, code, words: codeWords(code) });
  const who = state.who;
  if (!who) return failed('not_signed_in');
  try {
    const pretend = state.pretend;
    const bytes = pretend ? 1 : new File(photo.uri).size;
    const again = (id: string) => route<Upload>('media/entry-upload', { entry_id: id, bytes }).catch(() => null);
    const put = async (u: Upload) => {
      if (pretend) return true;
      const res = await new File(photo.uri).upload(u.url, { httpMethod: 'PUT', headers: u.headers, sessionType: 'foreground' }).catch(() => null);
      return !!res && res.status >= 200 && res.status < 300;
    };
    const was = unsent.get(slot);
    const up = (was && was.uri === photo.uri && !pretend ? await again(was.id) : null) ?? await route<Upload>('media/entry-upload', {
      slot, bytes, taken_at: new Date(photo.takenAt).toISOString(), ...(pretend ? { uri: photo.uri } : {}),
    });
    // Once more on a fresh link before giving up: a dropped connection, or the 60 s link ran out.
    if (!(await put(up))) {
      const next = await again(up.entry_id);
      if (!next || !(await put(next))) {
        unsent.set(slot, { id: up.entry_id, uri: photo.uri });
        return failed('no_photo');
      }
    }
    unsent.delete(slot);
    if (state.who !== who) return failed('not_signed_in'); // signed out meanwhile
    local.set(up.entry_id, photo.uri);
    const votes = voteScore(0, 0); // not judged yet: the server shows the same 250 till it is
    const entry: Entry = {
      id: up.entry_id, slot, status: 'scoring', refused: null, parts: null, ai: 0, votes, bonus: state.mine.find(Boolean)?.bonus ?? 0,
      score: 0, line: null, swapsLeft: up.swaps_left, rank: null, entrants: null, hidden: false, face: false, uri: photo.uri, stalled: false,
    };
    putMine(entry);
    let done: Entry | null;
    try {
      done = scored(await judge(up.entry_id));
    } catch (e) {
      const code = codeOf(e);
      if (code === 'no_photo' || code === 'not_found') return failed(code);
      watch(); // the judge blinked, or the phone went offline: asked again in 5 s, and the entry is in meanwhile
      return { ok: true, entry: state.mine[slot] ?? entry };
    }
    set({ front: state.front + 1 }); // my_day for the rank, and the boards
    if (done?.status === 'refused') return failed(done.refused ?? 'unsafe');
    return { ok: true, entry: done ?? entry };
  } catch (e) {
    return failed(codeOf(e));
  }
}

/** Your day: the three words, your entries, your total and lifetime points. */
export function useContest(): Contest {
  const { s, self } = useLive();
  const list = useShotList();
  useEffect(() => {
    if (s.who && !fresh('mine')) void loadMine();
  }, [s.who, s.front]);
  const day = contestDay(s.now);
  const mine = s.day === day ? s.mine : NONE;
  return {
    day,
    open: openAt(s),
    closesAt: closesAt(day),
    words: shotsOn(day, list).shots.map((x) => x.words) as [string, string, string],
    mine,
    total: mine.reduce((t, e) => t + (e?.score ?? 0), 0),
    points: s.pretend ? dev.POINTS : (self?.points ?? 0),
    pretend: s.pretend,
    loading: !s.day && !s.failed.mine,
    refresh: loadMine,
    failed: s.failed.mine ?? null,
  };
}

// ---------- boards ----------

const boardKey = (slot: Slot | null) => (slot === null ? 'all' : String(slot));
const toRow = (r: BoardRpcRow): BoardRow => {
  const gone = !!r.entry_id && reported.has(r.entry_id);
  return {
    incognito: r.username === 'Incognito' && r.user_id.startsWith('00000000-'),
    position: r.position_no, rank: r.rank, userId: r.user_id, username: r.username, color: r.color ?? defaultChannel, score: r.score ?? 0,
    entryId: gone ? null : r.entry_id, uri: gone ? null : uriOf(r.entry_id), line: gone ? null : r.line, house: !!r.house, isMe: !!r.is_me, friendsOnly: !gone && !!r.friends_only,
    badges: toBadges(r.badges),
  };
};
/**
 * The badges of everyone on a board, asked for once the rows are up. Not through rpc(): a server without badges_of
 * must not turn the contest to pretend; its rows just go without.
 */
async function wear(key: string, g: number, rows: BoardRow[]) {
  if (state.pretend) return; // the pretend rows carry their own
  const ids = rows.filter((r) => !r.incognito).map((r) => r.userId);
  if (!ids.length) return;
  const { data } = await supabase.rpc('badges_of', { ids });
  if (g !== gen || !data?.length) return;
  const by = new Map<string, BadgeId[]>(data.map((b: { id: string; badges: string[] }) => [b.id, toBadges(b.badges)]));
  const rows0 = state.boards[key] ?? [];
  if (rows0.every((r) => (by.get(r.userId) ?? r.badges)?.join() === r.badges?.join())) return; // as they were: nothing to redraw
  set({ boards: { ...state.boards, [key]: (state.boards[key] ?? []).map((r) => ({ ...r, badges: by.get(r.userId) ?? r.badges })) } });
}
function loadBoard(slot: Slot | null, start = 0): Promise<void> {
  const key = boardKey(slot);
  const info = state.pages[key];
  const day = contestDay(Date.now());
  if (!state.who || (start && (!info || info.loaded.includes(start)))) return Promise.resolve();
  const request = start ? `${key}:${info.version}:${start}` : key;
  return once(request, async (g) => {
    const front = state.front;
    try {
      // Old servers only support board(). Keep that rollout fallback separate from real pagination.
      const result = state.pretend ? null : await supabase.rpc('board_page', { slot, start_at: start });
      let data: BoardRpcRow[];
      if (!result || result.error?.code === 'PGRST202') {
        const all = await rpc<BoardRpcRow[]>('board', { slot });
        const mine = all.findIndex(r => r.is_me) + 1;
        data = all.slice(start, start + PAGE_SIZE).map((r, i) => ({
          ...r, position_no: start + i + 1, visible_count: all.length, my_position: mine || null, contest_date: day,
        }));
      } else if (result.error) throw result.error;
      else data = result.data ?? [];
      const current = state.pages[key];
      if (g !== gen || (start && current?.version !== info.version) || contestDay(Date.now()) !== day) return;
      if (start && data[0] && data[0].contest_date !== day) return;
      const old = state.boards[key] ?? [];
      const badges = new Map(old.map(r => [r.userId, r.badges]));
      const incoming = data.map(toRow).map(r => r.badges?.length ? r : { ...r, badges: badges.get(r.userId) });
      const total = data[0]?.visible_count ?? start;
      const { rows, loaded } = mergePage(start ? old : [], incoming, start, total, start ? current.loaded : []);
      const page = { total, loaded, mine: data[0]?.my_position ?? null, version: (current?.version ?? 0) + (start ? 0 : 1) };
      set({ boards: { ...state.boards, [key]: rows }, pages: { ...state.pages, [key]: page } });
      failed(request, null);
      if (!start) answered.set(key, { front, at: Date.now() });
      void wear(key, g, incoming);
      await loadLinks(incoming.map(r => r.entryId));
    } catch (e) {
      if (__DEV__) console.warn('contest board', e);
      if (g === gen) failed(request, codeOf(e));
    }
  });
}

/** Today's board: overall (null) or one shot's. */
export function useBoard(slot: Slot | null, enabled = true) {
  const { s } = useLive();
  const key = boardKey(slot);
  useEffect(() => {
    if (enabled && s.who && !fresh(key)) void loadBoard(slot);
  }, [s.who, s.front, slot, enabled]);
  const rows = s.boards[key] ?? NO_ROWS;
  return {
    rows,
    pages: s.pages[key],
    loadPage: (start: number) => loadBoard(slot, start),
    pageFailed: (start: number) => !!s.failed[`${key}:${s.pages[key]?.version}:${start}`],
    mine: rows.find((r) => r.isMe) ?? null,
    final: !s.pretend && !isOpen(s.now),
    loading: !s.boards[key] && !s.failed[key],
    refresh: () => loadBoard(slot),
    /** The board didn't load: its code, for troubleWords. */
    failed: (s.boards[key] ? null : s.failed[key]) ?? null,
  };
}

/**
 * The shot boards' rows for people the pager has not loaded: a board holds 50 places at a time, and a friend or a
 * profile can be anywhere on it. `ids[slot]`: who to look for on that shot's board.
 * What is found is kept in the one copy, so every screen shares it: a story opened from Home starts on the rows Home's
 * circles found, rather than asking again and settling on the right friend only once they come back.
 * ponytail: one board_page(only_user) call per person per shot, again whenever a board reloads. A day_shots(ids)
 * function if friends lists get long.
 */
function useDeepRows(ids: string[][], enabled = true) {
  const { s } = useLive();
  const boards = [useBoard(0, enabled), useBoard(1, enabled), useBoard(2, enabled)];
  const at = deepAt(s);
  const found = s.deep.at === at ? s.deep.rows : {};
  const ask = boards
    .flatMap((b, slot) => (!b.pages || b.pages.total <= PAGE_SIZE ? [] : ids[slot].filter((id) => !b.rows.some((r) => r.userId === id)).map((id) => `${slot}:${id}`)))
    .filter((k) => !(k in found))
    .join(',');
  useEffect(() => {
    if (enabled && !s.pretend && s.who && ask) void lookDeep(at, ask.split(','));
  }, [at, ask, s.pretend, enabled]);
  return {
    boards,
    row: (slot: number, id: string) => boards[slot].rows.find((r) => r.userId === id) ?? found[`${slot}:${id}`] ?? undefined,
  };
}
/** The boards a deep row was looked for on: when one reloads, they are looked for again. */
const deepAt = (st: State) => `${st.who}|${st.front}|${[0, 1, 2].map((k) => st.pages[k]?.version ?? 0).join(',')}`;
const deepOut = new Set<string>(); // `at|slot:id` out now, so two screens wanting the same row ask once
async function lookDeep(at: string, keys: string[]) {
  const want = keys.filter((k) => !deepOut.has(`${at}|${k}`));
  if (!want.length) return;
  want.forEach((k) => deepOut.add(`${at}|${k}`));
  try {
    const got = await Promise.all(want.map(async (k) => {
      const [slot, id] = k.split(':');
      const { data, error } = await supabase.rpc('board_page', { slot: +slot, only_user: id });
      if (error) throw error;
      return [k, (data as BoardRpcRow[] | null)?.[0] ?? null] as const;
    }));
    await loadLinks(got.map(([, r]) => r?.entry_id ?? null)); // before the rows: they carry their photos' links
    if (deepAt(state) !== at) return; // a board reloaded meanwhile: these are asked for again
    const rows = state.deep.at === at ? state.deep.rows : {};
    set({ deep: { at, rows: { ...rows, ...Object.fromEntries(got.map(([k, r]) => [k, r && toRow(r)])) } } });
  } catch {
    // offline, or the server said no: nothing kept, so the next screen to want them asks again
  } finally {
    want.forEach((k) => deepOut.delete(`${at}|${k}`));
  }
}

/**
 * Someone's three today, by shot: 'none' (not shot yet), 'hidden' (in, but not for you: a face in it and you are not
 * friends, or you reported it) or the photo.
 */
export type DayShot = 'none' | 'hidden' | { uri: string | null; row: BoardRow };
export function useDayShots(userId: string): DayShot[] {
  const deep = useDeepRows([[userId], [userId], [userId]]);
  return deep.boards.map((_, slot) => {
    const row = deep.row(slot, userId);
    return !row ? 'none' : row.entryId ? { uri: row.uri, row } : 'hidden';
  });
}

/** One page of someone's story: a photo of theirs today that you can see, and the shot it is for. */
export type StoryShot = { slot: Slot; row: BoardRow };
/** What Home's row and a story need of a friend. */
export type StoryFriend = Pick<User, 'id' | 'username' | 'color' | 'shotsToday' | 'house' | 'badges'>;
/**
 * Whose photos of today you can see, for the stories Home's circles open: `of(id)` is theirs in shot order, none when
 * they have shot nothing (or nothing for your eyes). Read once for every friend, with the boards as fallback. `pretend`: with the
 * pretend contest on (dev tools), its made-up players to stand in Home's row for your friends, so the stories have
 * someone in them in the simulator; null otherwise.
 */
export function useStoryShots() {
  const { s } = useLive();
  const { friends } = useStore();
  const fallback = s.pretend || !!s.stories?.fallback;
  const day = contestDay(s.now);
  useEffect(() => {
    if (!s.who || fallback || (s.stories?.day === day && fresh('stories'))) return;
    const front = s.front;
    void once('stories', async g => {
      try {
        const { data, error } = await supabase.rpc('rushes_friend_shots_v1');
        if (error || !Array.isArray(data)) throw new Error();
        if (gen !== g) return;
        const rows = data as (BoardRpcRow & { slot: Slot })[];
        await loadLinks(rows.map(r => r.entry_id));
        if (gen !== g) return;
        answered.set('stories', { front, at: Date.now() });
        set({ stories: { day, fallback: false, list: rows.map(r => ({ slot: r.slot, row: toRow(r) })) } });
      } catch {
        if (gen === g && !state.stories) set({ stories: { day, fallback: true, list: [] } });
      }
    });
  }, [s.who, s.front, day, fallback]);
  const deep = useDeepRows([0, 1, 2].map((slot) => fallback ? friends.filter((f) => f.shotsToday & (1 << slot)).map((f) => f.id) : []), fallback);
  const boards = deep.boards;
  if (!fallback) {
    const list = s.stories?.day === day ? s.stories.list : [];
    return {
      pretend: null, loading: !s.stories,
      of: (userId: string) => list.filter(x => x.row.userId === userId && !!x.row.entryId),
    };
  }
  const pretend = new Map<string, StoryFriend>();
  if (s.pretend) {
    boards.forEach((b, slot) =>
      b.rows.forEach((r) => {
        if (r.isMe || r.house) return;
        const f = pretend.get(r.userId) ?? { id: r.userId, username: r.username, color: r.color, shotsToday: 0, house: false, badges: r.badges };
        pretend.set(r.userId, { ...f, shotsToday: f.shotsToday | (1 << slot) });
      }),
    );
  }
  return {
    pretend: s.pretend ? [...pretend.values()] : null,
    of: (userId: string): StoryShot[] =>
      boards.flatMap((_, slot) => {
        const row = deep.row(slot, userId);
        return row?.entryId ? [{ slot: slot as Slot, row }] : [];
      }),
    loading: boards.some((b) => b.loading),
  };
}

// ---------- voting ----------

const sent = new Set<string>(); // entries voted on (or being) this session: a queue top-up never brings them back
const toCard = (r: QueueRow): VoteCard => ({
  key: r.b ? `${r.a}:${r.b}` : r.a, slot: r.slot, words: r.words, a: { id: r.a, uri: uriOf(r.a) }, b: r.b ? { id: r.b, uri: uriOf(r.b) } : null,
});
/** next_votes: tops the queue up when fewer than 3 are left. A new style starts it again. */
function loadQueue(style: VotingStyle): Promise<void> {
  if (state.votes.style !== style) set({ votes: { style, cards: [], loaded: false, blocked: null } });
  if (!state.who || (state.votes.loaded && state.votes.cards.length >= 3)) return Promise.resolve();
  return once(`votes:${style}`, async (g) => {
    try {
      const rows = (await rpc<QueueRow[]>('next_votes', { mode: style, lim: 10 })) ?? [];
      if (g !== gen || state.votes.style !== style) return;
      const have = new Set([...sent, ...reported, ...state.votes.cards.flatMap((c) => [c.a.id, c.b?.id ?? ''])]);
      const more = rows.filter((r) => !have.has(r.a) && !(r.b && have.has(r.b))).map(toCard);
      set({ votes: { style, cards: [...state.votes.cards, ...more], loaded: true, blocked: null } });
      failed(`votes:${style}`, null);
      await loadLinks(more.flatMap((c) => [c.a.id, c.b?.id ?? null]));
    } catch (e) {
      const code = codeOf(e);
      if (g !== gen || state.votes.style !== style) return;
      set({ votes: { ...state.votes, loaded: true, blocked: code === 'closed' ? code : null } });
      if (code !== 'closed') {
        failed(`votes:${style}`, code);
        if (__DEV__) console.warn('contest next_votes', e);
      }
    }
  });
}

async function send(choice: { stars: 1 | 2 | 3 | 4 | 5 } | { winner: string }, lookMs: number): Promise<boolean> {
  const card = state.votes.cards[0];
  if (!card) return false;
  sent.add(card.a.id);
  if (card.b) sent.add(card.b.id);
  set({ votes: { ...state.votes, cards: state.votes.cards.slice(1) } }); // the next photo at once
  if (state.votes.cards.length < 3) void loadQueue(state.votes.style);
  const look_ms = Math.max(0, Math.round(lookMs));
  try {
    if ('stars' in choice) await rpc('vote_stars', { entry: card.a.id, stars: choice.stars, look_ms });
    else {
      if (!card.b) return false;
      await rpc('vote_duel', { winner: choice.winner, loser: choice.winner === card.a.id ? card.b.id : card.a.id, look_ms });
    }
    void loadMine(); // your voting bonus moved
    soon();
    return true;
  } catch (e) {
    const code = codeOf(e);
    if (code === 'closed') set({ votes: { ...state.votes, blocked: code } });
    return false; // voted, own, not_found: that one is skipped
  }
}

/** The photos to vote on, one card at a time (`after`: the next, to load ahead). */
export function useVotes(style: VotingStyle) {
  const { s } = useLive();
  const open = openAt(s);
  useEffect(() => {
    if (s.who && !s.day) void loadMine();
  }, [s.who, s.day]);
  useEffect(() => {
    if (s.who && open) void loadQueue(style);
  }, [s.who, s.front, style, open]);
  const v = s.votes.style === style ? s.votes : null;
  const cards = v?.cards ?? [];
  // Your entries or the queue didn't load: say so rather than "all caught up".
  const trouble = s.failed.mine ?? s.failed[`votes:${style}`] ?? null;
  const closed = !open || v?.blocked === 'closed';
  const asking = !!s.busy[`votes:${style}`];
  const empty = !cards.length && !closed && (!!trouble || (!!v?.loaded && !asking));
  return {
    card: cards[0] ?? null,
    after: cards[1] ?? null,
    closed,
    empty,
    loading: !closed && !cards.length && !empty,
    /** Nothing to vote on because a load failed: its code, for troubleWords. */
    failed: cards.length ? null : trouble,
    send,
  };
}

/** Profile's "Voting style", kept on the phone until Konrad picks one. */
export function useVotingStyle(): [VotingStyle, (s: VotingStyle) => void] {
  const { me: you, setMe } = useStore();
  return [you.votingStyle ?? 'stars', (style) => void setMe({ votingStyle: style })];
}

/** Reports a photo (the reports table; the moderator is told). Gone for you at once; false when the server refused. */
export async function reportEntry(entryId: string, reason: string): Promise<boolean> {
  hide(entryId);
  try {
    await rpc('report', { entry_id: entryId, reason });
    return true;
  } catch (e) {
    if (__DEV__) console.warn('contest report', e);
    return false;
  }
}

// ---------- best shots ----------

export type BestShot = { id: string; day: string; slot: Slot; score: number; uri: string | null };
export type Trophies = { shots: BestShot[]; wins: number };
type BestRpcRow = { entry_id: string; day: string; slot: Slot; score: number; wins: number };

/**
 * Someone's six best judged photos, best first, and how many shots they won (best_shots, migration 20261210000800).
 * null while it loads; empty in pretend mode or when it fails, so the profile leaves the wall out. Loads again with
 * the contest's front (21:00, midnight, back to the app, an entry).
 */
export function useBestShots(userId: string): Trophies | null {
  const { s } = useLive();
  const [got, setGot] = useState<Trophies | null>(null);
  useEffect(() => {
    if (!userId || s.pretend) return setGot({ shots: [], wins: 0 });
    let live = true;
    (async () => {
      const { data, error } = await supabase.rpc('best_shots', { who: userId });
      const rows = (error ? [] : (data ?? [])) as BestRpcRow[];
      if (error && __DEV__) console.warn('best shots', error.message);
      await loadLinks(rows.map((r) => r.entry_id));
      if (!live) return;
      setGot({
        shots: rows.map((r) => ({ id: r.entry_id, day: r.day, slot: r.slot, score: r.score, uri: uriOf(r.entry_id) })),
        wins: rows[0]?.wins ?? 0,
      });
    })();
    return () => {
      live = false;
    };
  }, [userId, s.pretend, s.front]);
  return got;
}
