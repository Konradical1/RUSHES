// Entering a photo for one of today's three, the phone's side: the photo made from a clip of today (a photo as it is,
// or the frame picked from a video), about 1280 px; the face check before anything leaves the phone; and the send,
// which runs outside React so the card shows "sending." from wherever it was started (the frame picker, the camera).
import AsyncStorage from '@react-native-async-storage/async-storage';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { useEffect, useState, useSyncExternalStore } from 'react';

import { frameAt } from '@/components/ReelVideo';
import { enter, type Contest, type Entry, type EnterResult, type Slot } from '@/data/contest';
import type { RollItem } from '@/data/types';
import { fitLong, PX } from '@/lib/frames';
import Photos from '../../../modules/photos';

/** A face this share of the picture's height counts. The reel's judge counts 8%; a face far behind is still a face here. */
const FACE_MIN = 0.04;
const STALL_MS = 60_000; // an iCloud photo with no progress for this long is given up

/** An entry's photo: a JPEG in the cache, and the faces the phone found in it (null: this build can't look, the judge does). */
export type Still = { uri: string; width: number; height: number; faces: number | null };

/** The photo to enter from a clip: a photo itself (from iCloud if need be), or a video's frame at `seconds` (default its middle). */
export async function stillOf(item: RollItem, seconds?: number): Promise<Still> {
  let original: string | null = null;
  let source: Parameters<typeof ImageManipulator.manipulate>[0]; // a file, or the frame as a native image
  if (item.kind === 'video') {
    const frame = await frameAt(item.uri, seconds ?? (item.duration ?? 0) / 2000, PX);
    if (!frame) throw new Error('frame');
    source = frame;
  } else {
    // Not `previews`: that is Photos' fast format, which can be a small, soft picture.
    original = (await Photos.fetchPhoto(item.id, true, STALL_MS)).uri;
    source = original;
  }
  try {
    const full = await ImageManipulator.manipulate(source).renderAsync();
    const size = fitLong(full.width, full.height);
    const out = size ? await ImageManipulator.manipulate(full).resize(size).renderAsync() : full;
    const saved = await out.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
    return { uri: saved.uri, width: saved.width, height: saved.height, faces: await facesIn(saved.uri) };
  } finally {
    if (original) forget(original); // only our cache copy; the original stays in Photos
  }
}

async function facesIn(uri: string): Promise<number | null> {
  if (!Photos.faces) return null; // a build older than the contest
  try {
    return await Photos.faces(uri, FACE_MIN);
  } catch {
    return null;
  }
}

const forget = (uri: string) => {
  try {
    new File(uri).delete();
  } catch {
    // already gone
  }
};

// ---------- the send ----------

/** A photo on its way to a shot: being sent (and judged), or failed with the words why. `entry`: sent, the server's copy not read back yet. */
export type Sending = { uri: string; takenAt: number; state: 'sending' | 'failed'; code: string | null; words: string | null; entry: Entry | null };

let sending: (Sending | null)[] = [null, null, null];
const listeners = new Set<() => void>();
const subscribe = (fn: () => void) => (listeners.add(fn), () => void listeners.delete(fn));
const get = () => sending;
function set(slot: number, s: Sending | null) {
  sending = sending.map((x, i) => (i === slot ? s : x));
  listeners.forEach((fn) => fn());
}

/** Sends a checked photo in for a shot (a swap if one is in): uploaded, then judged. Resolves as data/contest's enter does. */
export async function send(slot: Slot, still: Pick<Still, 'uri'>, takenAt: number): Promise<EnterResult> {
  set(slot, { uri: still.uri, takenAt, state: 'sending', code: null, words: null, entry: null });
  const r = await enter(slot, { uri: still.uri, takenAt });
  set(slot, r.ok ? { ...sending[slot]!, entry: r.entry } : { ...sending[slot]!, state: 'failed', code: r.code, words: r.words });
  return r;
}

/** The same photo again, after a failure that trying again can mend. */
export const retry = (slot: Slot) => {
  const s = sending[slot];
  return s ? send(slot, s, s.takenAt) : null;
};
/** Leave a failed photo be: the card shows what was in before. */
export const drop = (slot: Slot) => set(slot, null);

/** Refusals another try of the same photo can't change: pick another instead. */
export const FINAL = new Set(['face', 'unsafe', 'not_a_photo', 'not_today', 'no_swaps', 'closed', 'no_consent']);

/** Uploaded: data/contest has it in, with the judge (its picture is this very file), so the card says "judging." now. */
const judged = (s: Sending, e: Entry | null) => s.state === 'sending' && e?.status === 'scoring' && e.uri === s.uri;

/**
 * Each shot's card: the photo on its way (`pending`), else the entry. One just sent stands in until the server's own
 * copy of it is read back, so the card never shows the old photo for a moment between.
 */
export function useEntered(mine: Contest['mine']) {
  const now = useSyncExternalStore(subscribe, get, get);
  useEffect(() => {
    now.forEach((s, i) => {
      if (s?.entry && mine[i]?.id === s.entry.id) set(i, null);
    });
  }, [now, mine]);
  return now.map((s, i) => ({
    pending: s && !s.entry && !judged(s, mine[i]) ? s : null,
    entry: s?.entry && mine[i]?.id !== s.entry.id ? s.entry : mine[i],
  }));
}
export type Entered = ReturnType<typeof useEntered>[number];

// ---------- the camera ----------

// "Film something red" opens the camera for that shot (as data/shots.ts filmFor does for the reel): the next capture
// comes back to Home, where it opens the frame picker for that shot.
let aim: { slot: Slot; since: number } | null = null;
const AIM_MS = 10 * 60_000;
export const aimAt = (slot: Slot) => void (aim = { slot, since: Date.now() });
/** The shot the camera is filming for, if any. */
export const aimed = () => (aim && Date.now() - aim.since < AIM_MS ? aim : null);
export const unaim = () => void (aim = null);

// ---------- told once ----------

const TOLD = 'rushes.contest.toldPublic';
let told: boolean | null = null;

/** Whether the phone has said, once, that entries are public: null while that is read. */
export function useToldPublic(): [boolean | null, () => void] {
  const [now, setNow] = useState(told);
  useEffect(() => {
    if (told !== null) return;
    AsyncStorage.getItem(TOLD).then((v) => setNow((told = !!v)), () => setNow((told = false)));
  }, []);
  const tell = () => {
    if (told) return;
    told = true;
    setNow(true);
    AsyncStorage.setItem(TOLD, '1').catch(() => {});
  };
  return [now, tell];
}
