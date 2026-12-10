// The on-phone reel maker (mobile/native/LocalReelModule.swift over the LocalReel package): makes a reel from the picks
// on the phone, with the story written on our computer from words about them ('words') or on the phone ('phone').
// Null in a build without it. lib/local.ts drives a make; this is only its typed shape.
import { requireOptionalNativeModule } from 'expo';

import type { Way } from '@/data/types';

type Events = {
  /** A stage of the make began (sense, notes, story, voice, render, ...); `fraction` for the long ones. */
  stage: (e: { id: string; stage: string; fraction?: number }) => void;
  /** 'words' only: the words request (CONTRACT section 3, a JSON string), to be answered once with story(). */
  words: (e: { id: string; request: string }) => void;
};

export type LocalReelModule = {
  addListener<E extends keyof Events>(event: E, listener: Events[E]): { remove(): void };
  /** Null when this phone can make reels; else why not, in plain words ("needs iOS 26"). */
  supported(): string | null;
  /** `files`: the picks as file:// URIs in the app's order, each with when it was taken (epoch ms). Resolves with the
   * reel and its poster as file:// URIs in the app's caches, and the report as a JSON string. */
  make(
    id: string,
    files: { uri: string; taken: number }[],
    genre: string,
    way: 'words' | 'phone',
    opts: { owner: string; voiceUrl: string; token: string; apikey: string },
  ): Promise<{ reel: string; poster: string; report: string }>;
  /** The app's answer to a 'words' event: the story JSON from our computer, or null to have the phone write it. */
  story(id: string, json: string | null): void;
  cancel(id: string): void;
};

const LocalReel = requireOptionalNativeModule<LocalReelModule>('LocalReel');
export default LocalReel;

let support: string | null | undefined; // asked once: a phone does not change what it can do while the app runs

/** Why a reel can't be made `way` on this phone, in a few plain words; null when it can. Best always can. */
export function whyNot(way: Way): string | null {
  if (way === 'server') return null;
  if (!LocalReel) return 'not in this version yet';
  if (support === undefined) {
    try {
      support = LocalReel.supported();
    } catch {
      support = 'not on this phone';
    }
  }
  return support;
}

/** "needs iOS 26" as a button says it: "Needs iOS 26". */
export const capital = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
