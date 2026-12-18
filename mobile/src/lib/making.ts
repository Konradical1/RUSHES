// The reel being made, as the making screen and the game show it. One pace for every screen that asks (they must
// agree on the step), fed from the store's job and ticked every 250 ms while one of them is up and the reel is on its
// way. The rules are in pace.ts; this only keeps the state and the history of how long the server took.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { router } from 'expo-router';
import { useEffect, useState, useSyncExternalStore } from 'react';
import { Platform } from 'react-native';

import { useStore } from '@/data/store';
import type { Job } from '@/data/types';
import { advance, expect, leftOut, note, slow, start, stepOf, STEPS, words, type Pace, type Scene } from './pace';
import { REAL_STAGE } from './rules';

const KEY = 'rushes.makeMs';
const TICK = 250;
const POLL_MS = 2000; // make.ts asks the server this often

type Shared = {
  job: Job;
  pace: Pace;
  left: boolean;
  ranAt: number | null; // when this app saw it start running
  queuedAt: number | null; // when this app first saw it waiting its turn (null when it is not)
  seen: number; // the last sync: a long gap means nothing was up to watch the job change
};
let shared: Shared | null = null; // replaced (and listeners told) only when what is shown changes
let history: number[] = [];
let mounted = 0;
let timer: ReturnType<typeof setInterval> | null = null;
const listeners = new Set<() => void>();

// How long the last runs took, read once. Unreadable: the default estimate.
AsyncStorage.getItem(KEY)
  .then((saved) => {
    const list: unknown = saved ? JSON.parse(saved) : [];
    if (Array.isArray(list)) history = list.filter((n): n is number => typeof n === 'number' && n > 0);
  })
  .catch(() => {});

function record(ms: number) {
  history = [...history, ms].slice(-5);
  AsyncStorage.setItem(KEY, JSON.stringify(history)).catch(() => {});
}

const emit = () => listeners.forEach((l) => l());
const subscribe = (l: () => void) => {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
};
const snapshot = () => shared;
const live = () => !!shared && shared.pace.scene !== 'ready' && shared.pace.scene !== 'failed';

/** Another make than the one being shown: it went back to uploading, or it is another job (a real one after a dev one). */
const isNew = (s: Shared, job: Job) => (job.status === 'uploading' && s.pace.scene !== 'sending') || (s.job.id !== null && job.id !== s.job.id);

function sync(job: Job | null, now = Date.now()) {
  if (!job) {
    if (shared) {
      shared = null; // signed out
      emit();
    }
  } else if (!shared || isNew(shared, job)) {
    shared = { job, pace: start(job, now, expect(history, job), REAL_STAGE).pace, left: false, ranAt: null, queuedAt: job.status === 'queued' ? now : null, seen: now };
    emit();
  } else {
    const was = shared.job.status;
    // Only a run this app saw both start and end measures the server fairly (a change seen after a gap may be long
    // past). A dev one measures nothing.
    const watched = now - shared.seen < 2 * POLL_MS;
    const ranAt = job.status === 'running' && (was === 'uploading' || was === 'queued') && watched ? now : shared.ranAt;
    if (job.status === 'done' && was !== 'done' && watched && ranAt !== null && !job.expectMs) record(now - ranAt);
    const pace = advance(shared.pace, job, now, expect(history, job), REAL_STAGE);
    shared.job = job; // the screens read the job from the store; this is only for the next tick
    shared.ranAt = ranAt;
    shared.queuedAt = job.status === 'queued' ? (shared.queuedAt ?? now) : null;
    shared.seen = now;
    if (pace !== shared.pace) {
      shared = { ...shared, pace };
      emit();
    }
  }
  schedule();
}

/** One timer for every screen, running only while one is up and there is a step still to show. */
function schedule() {
  const run = mounted > 0 && live();
  if (run && !timer) timer = setInterval(() => shared && sync(shared.job), TICK);
  else if (!run && timer) {
    clearInterval(timer);
    timer = null;
  }
}

/** Done with a finished make ("Watch it", or Back from a failed one): active goes false until the next make. */
export function leave() {
  if (!shared || live() || shared.left) return;
  shared = { ...shared, left: true };
  emit();
}

/** Watch it: the reel just made, full screen and out loud, with Home under it. A dev make has no reel: Home. */
export function watchReel(reelId: string | null) {
  router.dismissTo('/');
  if (reelId) router.push({ pathname: '/reel/[id]', params: { id: reelId, sound: '1' } });
}

export type Making = {
  active: boolean; // a reel is being made, or has just ended and not been left
  scene: Scene; // what to show now: paced, never skips a step, never ahead of the truth
  step: number; // 1 to 7
  of: number; // 7
  words: string; // the line for the scene, e.g. "sending 3 of 5.", "waiting its turn.", "your reel is ready."
  note: string; // the small line under it; '' once ready or failed
  leftOut: string; // what the phone left out and why, e.g. "1 left out: 1 didn't fit."; '' when nothing was
  fresh: boolean; // this screen saw the make start (play the hand-off); false when it opened part-way through
  ready: boolean;
  failed: boolean;
  error: string | null; // the job's plain reason when it failed
  reelId: string | null; // the reel, once made
  sent: number; // real uploads so far, of total
  total: number;
  leave: () => void;
};

export function useMaking(): Making {
  const { job } = useStore();
  const snap = useSyncExternalStore(subscribe, snapshot);
  const [fresh] = useState(() => !!job && start(job, Date.now(), expect(history, job), REAL_STAGE).fresh);

  useEffect(() => sync(job), [job]);
  useEffect(() => {
    mounted++;
    schedule();
    return () => {
      mounted--;
      schedule();
    };
  }, []);

  // Until the effect has caught up with a make that just started, show where that make begins, not the last one's end.
  const view = !job ? null : snap && !isNew(snap, job) ? snap : { pace: start(job, Date.now(), expect(history, job), REAL_STAGE).pace, left: false };
  const scene = view?.pace.scene ?? 'sending';
  // The poll changes the job every 2 s, so this is worked out again often enough to turn on time.
  const late = !!job && !!snap && view === snap && slow(job, snap.queuedAt, snap.pace.runAt, Date.now());
  return {
    active: !!view && !view.left,
    scene,
    step: stepOf(scene),
    of: STEPS.length,
    words: words(scene, job),
    note: note(scene, job, late, Platform.OS === 'android'),
    leftOut: leftOut(job),
    fresh,
    ready: scene === 'ready',
    failed: scene === 'failed',
    error: job?.error ?? null,
    reelId: job?.reelId ?? null,
    sent: job?.sent ?? 0,
    total: job?.total ?? 0,
    leave,
  };
}
