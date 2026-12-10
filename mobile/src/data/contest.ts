// The photo contest on this phone: your three entries today, the boards, the photos to vote on. One copy outside
// React, as data/shots.ts, so Home, the Board tab and voting all see the same entries. The rules and the scores are the
// server's (supabase/migrations/20261210000200_contest.sql, read only through its functions); lib/contest.ts is the
// same maths, for a number to show before the server's arrives. With Profile > dev > pretend contest on, or a server
// without the contest, everything runs on made-up players (contest-dev.ts) in the same shapes, so every screen works
// in the simulator.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { useEffect, useSyncExternalStore } from 'react';
import { AppState } from 'react-native';

import { closesAt, contestDay, isOpen, voteScore, type AiParts } from '@/lib/contest';
import { call, configured, supabase } from '@/lib/supabase';
import { defaultChannel } from '@/theme';
import * as dev from './contest-dev';
import { shotsOn, useShotList } from './shots';
import { DEV_TOOLS, useStore } from './store';

export type Slot = 0 | 1 | 2;
export const KINDS = ['a thing', 'a place', 'a moment'] as const;
export type Refusal = 'face' | 'unsafe' | 'not_a_photo';
/** One of your entries today. `uri`: a signed link, or the JPEG on this phone you just entered, or a pretend picture. */
export type Entry = {
  id: string; slot: Slot; status: 'scoring' | 'scored' | 'refused'; refused: Refusal | null;
  parts: AiParts | null; ai: number; votes: number; bonus: number; score: number; line: string | null;
  swapsLeft: number; rank: number | null; hidden: boolean; uri: string | null;
};
export type Contest = {
  day: string; open: boolean; closesAt: number; words: [string, string, string];
  mine: [Entry | null, Entry | null, Entry | null]; unlocked: boolean; total: number; points: number;
  pretend: boolean; loading: boolean; refresh: () => Promise<void>;
};
export type EnterResult = { ok: true; entry: Entry } | { ok: false; code: string; words: string };
export type BoardRow = {
  rank: number; userId: string; username: string; color: string; score: number;
  entryId: string | null; uri: string | null; line: string | null; house: boolean; isMe: boolean;
};
export type VotingStyle = 'stars' | 'duel';
export type VoteCard = { key: string; slot: Slot; words: string; a: { id: string; uri: string | null }; b: { id: string; uri: string | null } | null };

const WORDS: Record<string, string> = {
  face: 'no faces in this one, try another.',
  unsafe: "we can't take that one. try another.",
  not_a_photo: 'that looks like a screenshot. one you took, please.',
  not_today: "that one's not from today.",
  no_swaps: 'three swaps is the limit. this one stays.',
  closed: "today's closed. new three at midnight, New York time.",
  no_consent: 'say yes to the AI judge first.',
  locked: 'enter one to unlock voting.',
  voted: 'you voted on that one.',
  own: "that one's yours.",
  not_found: "that photo's gone.",
  judge_failed: 'the judge blinked. try again.',
  no_photo: "the upload didn't finish. try again.",
};
/** A server refusal (or a judge's) in the app's words. */
export const codeWords = (code: string): string => WORDS[code] ?? "that didn't work. try again.";
const codeOf = (e: unknown) => (e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e)).trim();

// ---------- the rows the server's functions return ----------

type DayRow = {
  day: string; slot: Slot; entry_id: string; status: Entry['status']; refused: Refusal | null;
  fits: number | null; creative: number | null; funny: number | null; craft: number | null;
  ai: number; votes: number; bonus: number; score: number; line: string | null; swaps_left: number; rank: number | null; hidden: boolean;
};
type BoardRpcRow = { rank: number; user_id: string; username: string; color: string | null; score: number; entry_id: string | null; line: string | null; house: boolean; is_me: boolean };
type QueueRow = { slot: Slot; words: string; a: string; b: string | null };
type Upload = { entry_id: string; url: string; headers: Record<string, string>; swaps_left: number };
type Scored = { status: Entry['status']; refused: Refusal | null; ai: number; fits: number; creative: number; funny: number; craft: number; line: string | null };

// ---------- the one copy ----------

type Three = [Entry | null, Entry | null, Entry | null];
type Votes = { style: VotingStyle; cards: VoteCard[]; loaded: boolean; blocked: 'locked' | 'closed' | null };
type State = {
  who: string; // the signed-in user all this is of; '' signed out
  pretend: boolean;
  now: number; // the clock, moved at 21:00 and midnight New York and on return to the front, not every second
  front: number; // bumped with it: everything loads again
  day: string; // the day `mine` is of; '' until my_day first answers
  mine: Three;
  boards: Record<string, BoardRow[]>; // 'all', '0', '1', '2'
  votes: Votes;
  busy: Record<string, boolean>; // 'mine', 'votes' and the board keys, while a load is out
};
const NONE: Three = [null, null, null];
const NO_ROWS: BoardRow[] = [];
const blank = () => ({ day: '', mine: NONE, boards: {}, votes: { style: 'stars', cards: [], loaded: false, blocked: null } as Votes, busy: {} });
let state: State = { who: '', pretend: !configured, now: Date.now(), front: 0, ...blank() };
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const get = () => state;
function set(patch: Partial<State>) {
  state = { ...state, ...patch };
  listeners.forEach((fn) => fn());
}
const busy = (key: string, on: boolean) => set({ busy: { ...state.busy, [key]: on } });

let gen = 0; // bumped at every switch of account or of pretend: an answer for an older one is dropped
let missing = false; // this server has no contest (PGRST202, or the media routes 404): pretend from then on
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
function goPretend() {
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
    goPretend(); // no such function: a server without the contest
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

const LINK_AGE = 50 * 60_000; // signed links last an hour; ask again ten minutes early
const links = new Map<string, { url: string; at: number }>();
const local = new Map<string, string>(); // entry id -> the JPEG on this phone it was entered from: shown over any link
const uriOf = (id: string | null) => (id ? (local.get(id) ?? links.get(id)?.url ?? null) : null);

/** Links for these entries, then every row and card shows them. Ones you may not see (locked) come back without. */
async function loadLinks(ids: (string | null)[]) {
  const want = [...new Set(ids)].filter((id): id is string => !!id && !local.has(id) && !(Date.now() - (links.get(id)?.at ?? 0) < LINK_AGE));
  for (let i = 0; i < want.length; i += 100) {
    const got = await route<Record<string, string>>('media/entry-urls', { entry_ids: want.slice(i, i + 100) }).catch(() => ({}) as Record<string, string>);
    for (const [id, url] of Object.entries(got ?? {})) links.set(id, { url, at: Date.now() });
  }
  const pic = (x: { id: string; uri: string | null }) => ({ id: x.id, uri: uriOf(x.id) });
  set({
    mine: state.mine.map((e) => e && { ...e, uri: uriOf(e.id) }) as Three,
    boards: Object.fromEntries(Object.entries(state.boards).map(([k, rows]) => [k, rows.map((r) => ({ ...r, uri: uriOf(r.entryId) }))])),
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

const unlockedIn = (mine: Three) => mine.some((e) => e?.status === 'scored' && !e.hidden);
/** Open for entries and votes. A dev build is held open after 21:00 as the server holds a dev account (Konrad tests in
 * the SF evening); anyone else on a dev build gets "today's closed." from the server then. */
const openAt = (s: State) => s.pretend || DEV_TOOLS || isOpen(s.now);

// ---------- your entries ----------

const toEntry = (r: DayRow): Entry => ({
  id: r.entry_id, slot: r.slot, status: r.status, refused: r.refused,
  parts: r.fits == null ? null : { fits: r.fits, creative: r.creative ?? 0, funny: r.funny ?? 0, craft: r.craft ?? 0 },
  ai: r.ai ?? 0, votes: r.votes ?? 0, bonus: r.bonus ?? 0, score: r.score ?? 0, line: r.line, swapsLeft: r.swaps_left,
  rank: r.rank, hidden: !!r.hidden, uri: uriOf(r.entry_id),
});
function putMine(e: Entry) {
  const mine = [...state.mine] as Three;
  mine[e.slot] = e;
  set({ mine, day: state.day || contestDay(Date.now()) });
}

/** my_day: your 0 to 3 entries today. */
function loadMine(): Promise<void> {
  if (!state.who) return Promise.resolve();
  return once('mine', async (g) => {
    try {
      const rows = (await rpc<DayRow[]>('my_day')) ?? [];
      if (g !== gen) return;
      const mine = [...NONE] as Three;
      for (const r of rows) mine[r.slot] = toEntry(r);
      set({ day: rows[0]?.day ?? contestDay(Date.now()), mine });
      await loadLinks(mine.map((e) => e?.id ?? null));
    } catch (e) {
      if (__DEV__) console.warn('contest my_day', e);
    } finally {
      if (g === gen) watch();
    }
  });
}

// While an entry is with the judge: my_day every 5 s, and the judge asked again when its last answer failed (a 502, offline).
// ponytail: an entry still scoring at launch is sent to the judge once more even if the first call is still running on
// the server (a few tenths of a cent; score_entry ignores the second). TRIES caps a judge that keeps failing.
const TRIES = 4;
const judging = new Map<string, number>(); // entry id -> judge calls from this phone
const asking = new Set<string>(); // entry ids with the judge right now
let ticking: ReturnType<typeof setTimeout> | undefined;
function watch() {
  if (ticking || !state.mine.some((e) => e?.status === 'scoring')) return;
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
  judging.set(id, (judging.get(id) ?? 0) + 1);
  try {
    return { id, r: await route<Scored>('contest/score', { entry_id: id }) };
  } catch (e) {
    if (['no_photo', 'not_found', 'bad_entry'].includes(codeOf(e))) judging.set(id, TRIES); // asking again won't help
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
  const next: Entry = {
    ...e, status: r.status, refused: r.refused, ai: ok ? r.ai : 0, line: r.line,
    parts: ok ? { fits: r.fits, creative: r.creative, funny: r.funny, craft: r.craft } : null,
    score: ok && !e.hidden ? r.ai + e.bonus + e.votes : 0,
  };
  putMine(next);
  return next;
}

/** `uri`: a 1280 px JPEG file already face-checked by the caller. Uploads, then scores. */
export async function enter(slot: Slot, photo: { uri: string; takenAt: number }): Promise<EnterResult> {
  const failed = (code: string): EnterResult => ({ ok: false, code, words: codeWords(code) });
  const who = state.who;
  if (!who) return failed('not_signed_in');
  try {
    const pretend = state.pretend;
    const up = await route<Upload>('media/entry-upload', {
      slot, bytes: pretend ? 1 : new File(photo.uri).size, taken_at: new Date(photo.takenAt).toISOString(), ...(pretend ? { uri: photo.uri } : {}),
    });
    if (!state.pretend) {
      const res = await new File(photo.uri).upload(up.url, { httpMethod: 'PUT', headers: up.headers, sessionType: 'foreground' });
      if (res.status < 200 || res.status >= 300) return failed('no_photo');
    }
    if (state.who !== who) return failed('not_signed_in'); // signed out meanwhile
    local.set(up.entry_id, photo.uri);
    const votes = voteScore(0, 0); // a new photo starts from zero votes
    const entry: Entry = {
      id: up.entry_id, slot, status: 'scoring', refused: null, parts: null, ai: 0, votes, bonus: state.mine.find(Boolean)?.bonus ?? 0,
      score: 0, line: null, swapsLeft: up.swaps_left, rank: null, hidden: false, uri: photo.uri,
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

/** Your day: the three words, your entries, your total and lifetime points, and whether voting is open to you. */
export function useContest(): Contest {
  const { s, self } = useLive();
  const list = useShotList();
  useEffect(() => {
    if (s.who) void loadMine();
  }, [s.who, s.front]);
  const day = contestDay(s.now);
  const mine = s.day === day ? s.mine : NONE;
  return {
    day,
    open: openAt(s),
    closesAt: closesAt(day),
    words: shotsOn(day, list).shots.map((x) => x.words) as [string, string, string],
    mine,
    unlocked: unlockedIn(mine),
    total: mine.reduce((t, e) => t + (e?.score ?? 0), 0),
    points: s.pretend ? dev.POINTS : (self?.points ?? 0),
    pretend: s.pretend,
    loading: !!s.busy.mine && !s.day,
    refresh: loadMine,
  };
}

// ---------- boards ----------

const boardKey = (slot: Slot | null) => (slot === null ? 'all' : String(slot));
const toRow = (r: BoardRpcRow): BoardRow => {
  const gone = !!r.entry_id && reported.has(r.entry_id);
  return {
    rank: r.rank, userId: r.user_id, username: r.username, color: r.color ?? defaultChannel, score: r.score ?? 0,
    entryId: gone ? null : r.entry_id, uri: gone ? null : uriOf(r.entry_id), line: gone ? null : r.line, house: !!r.house, isMe: !!r.is_me,
  };
};
function loadBoard(slot: Slot | null): Promise<void> {
  const key = boardKey(slot);
  if (!state.who) return Promise.resolve();
  return once(key, async (g) => {
    try {
      const rows = ((await rpc<BoardRpcRow[]>('board', { slot })) ?? []).map(toRow);
      if (g !== gen) return;
      set({ boards: { ...state.boards, [key]: rows } });
      await loadLinks(rows.map((r) => r.entryId));
    } catch (e) {
      if (__DEV__) console.warn('contest board', e);
    }
  });
}

/** Today's board: overall (null) or one shot's. Locked: everyone's rows, but only your photo. */
export function useBoard(slot: Slot | null) {
  const { s } = useLive();
  const key = boardKey(slot);
  useEffect(() => {
    if (s.who) void loadBoard(slot);
  }, [s.who, s.front, slot]);
  useEffect(() => {
    if (s.who && !s.day) void loadMine(); // `locked` needs your entries
  }, [s.who, s.day]);
  const rows = s.boards[key] ?? NO_ROWS;
  return {
    rows,
    mine: rows.find((r) => r.isMe) ?? null,
    locked: !unlockedIn(s.mine),
    final: !s.pretend && !isOpen(s.now),
    loading: !!s.busy[key] && !s.boards[key],
    refresh: () => loadBoard(slot),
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
      await loadLinks(more.flatMap((c) => [c.a.id, c.b?.id ?? null]));
    } catch (e) {
      const code = codeOf(e);
      if (g !== gen || state.votes.style !== style) return;
      set({ votes: { ...state.votes, loaded: true, blocked: code === 'locked' || code === 'closed' ? code : null } });
      if (code === 'locked') void loadMine();
      else if (__DEV__ && code !== 'closed') console.warn('contest next_votes', e);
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
    if (code === 'locked' || code === 'closed') set({ votes: { ...state.votes, blocked: code } });
    return false; // voted, own, not_found: that one is skipped
  }
}

/** The photos to vote on, one card at a time (`after`: the next, to load ahead). */
export function useVotes(style: VotingStyle) {
  const { s } = useLive();
  const unlocked = unlockedIn(s.mine);
  const open = openAt(s);
  useEffect(() => {
    if (s.who && !s.day) void loadMine();
  }, [s.who, s.day]);
  useEffect(() => {
    if (s.who && unlocked && open) void loadQueue(style);
  }, [s.who, s.front, style, unlocked, open]);
  const v = s.votes.style === style ? s.votes : null;
  const cards = v?.cards ?? [];
  const locked = !unlocked || v?.blocked === 'locked';
  const closed = !open || v?.blocked === 'closed';
  const asking = !!s.busy[`votes:${style}`];
  return {
    card: cards[0] ?? null,
    after: cards[1] ?? null,
    locked,
    closed,
    empty: !!v?.loaded && !asking && !cards.length && !locked && !closed,
    loading: !locked && !closed && !cards.length && (!v?.loaded || asking),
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
