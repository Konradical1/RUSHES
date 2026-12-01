// The one app state: useStore() for everything but the reels, useReels() for those. Only `me` is persisted
// (AsyncStorage); clips, likes, comments, blocks and demo switches live in memory for this session.
import AsyncStorage from '@react-native-async-storage/async-storage';
import { createContext, useContext, useEffect, useState, type ReactNode } from 'react';

import { nextPremiere } from '@/lib/premiere';
import * as mock from './mock';
import type { Clip, Demo, Me, Reel, User } from './types';

const KEY = 'rushes.me.v1';
export const COMMENT_MAX = 300;
const MOMENT_MS = 2 * 60_000;
const PREMIERE_SOON_MS = 15_000;
/** The next whole second. The shared 1 Hz clock ticks on whole seconds, so countdown targets sit on them too. */
const wholeSecond = () => Math.ceil(Date.now() / 1000) * 1000;

const defaultMe: Me = { username: '', birthday: null, onboarded: false, onboardingPage: 0, likedStyles: [], style: 'surprise' };

type Store = {
  /** False until `me` has been read from storage. The root layout keeps the splash up until then. */
  ready: boolean;
  me: Me;
  /** Merges and persists. Never pass a birthday for someone under 13. */
  setMe: (patch: Partial<Me>) => void;
  /** Any user by id, including you (ME_ID) and people who sent requests. */
  user: (id: string) => User | undefined;
  friends: User[];
  requests: User[];
  acceptRequest: (userId: string) => void;
  ignoreRequest: (userId: string) => void;
  /** Today's clips, oldest first. */
  clips: Clip[];
  addClip: (clip: { uri: string; kind: Clip['kind'] }) => void;
  removeClip: (clipId: string) => void;
  toggleLike: (reelId: string) => void;
  /** Collapses whitespace, trims, caps at 300 characters, posts as you. Returns false (and posts nothing) when empty. */
  addComment: (reelId: string, text: string) => boolean;
  blocked: User[];
  block: (userId: string) => void;
  unblock: (userId: string) => void;
  demo: Demo;
  setDemo: (patch: Partial<Demo>) => void;
  /** Starts "the moment": two minutes from now. `demo.momentEndsAt` goes back to null when they are up. */
  startMoment: () => void;
  /** Demo: tonight's premiere is 15 seconds from now, so the last ten seconds can be seen. Sets `demo.premiereAt`. */
  premiereSoon: () => void;
};

const StoreContext = createContext<Store | null>(null);
const ReelsContext = createContext<Reel[]>([]);

/**
 * The time every countdown runs to, in epoch ms: 21:00 local, worked out from the clock passed in. With Demo >
 * "It's after the premiere" on, today's has happened, so it is tomorrow's. Demo > "Premiere in 15 seconds" wins
 * until that moment passes; after it this is the real 21:00 again.
 */
export function premiereTime(now: number, demo: Demo): number {
  if (demo.premiereAt !== null && now < demo.premiereAt) return demo.premiereAt;
  const today = new Date(now);
  const next = nextPremiere(today);
  return (demo.afterPremiere && next.getDate() === today.getDate() ? nextPremiere(next) : next).getTime();
}

export function StoreProvider({ children }: { children: ReactNode }) {
  const [ready, setReady] = useState(false);
  const [me, setMeState] = useState<Me>(defaultMe);
  const [friends, setFriends] = useState(mock.friends);
  const [requests, setRequests] = useState(mock.requests);
  const [clips, setClips] = useState(mock.todayClips);
  const [allReels, setReels] = useState(mock.reels);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [demo, setDemoState] = useState<Demo>({ hasReelTonight: false, afterPremiere: false, momentEndsAt: null, premiereAt: null });

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((saved) => {
        if (!saved) return;
        const m: Me = { ...defaultMe, ...JSON.parse(saved) };
        // Genres change between builds: drop a saved one this build no longer has.
        setMeState({ ...m, likedStyles: m.likedStyles.filter((st) => st in mock.genre), style: m.style in mock.genre ? m.style : 'surprise' });
      })
      .catch(() => {}) // unreadable storage: start fresh rather than crash
      .finally(() => setReady(true));
  }, []);

  useEffect(() => {
    if (ready) AsyncStorage.setItem(KEY, JSON.stringify(me)).catch(() => {});
  }, [me, ready]);

  const everyone = [...friends, ...mock.requests]; // ignored requests stay findable for their comments
  const user = (id: string): User | undefined =>
    id === mock.ME_ID
      ? { id, username: me.username || 'you', color: mock.myProfile.color, streak: mock.myProfile.streak, clipsToday: clips.length }
      : everyone.find((u) => u.id === id);

  const isBlocked = (id: string) => blockedIds.includes(id);

  const updateReel = (reelId: string, change: (r: Reel) => Reel) =>
    setReels((rs) => rs.map((r) => (r.id === reelId ? change(r) : r)));

  const store: Store = {
    ready,
    me,
    setMe: (patch) => setMeState((m) => ({ ...m, ...patch })),
    user,
    friends: friends.filter((f) => !isBlocked(f.id)),
    requests,
    acceptRequest: (userId) => {
      const u = requests.find((r) => r.id === userId);
      if (!u) return;
      setRequests((rs) => rs.filter((r) => r.id !== userId));
      setFriends((fs) => [...fs, u]);
    },
    ignoreRequest: (userId) => setRequests((rs) => rs.filter((r) => r.id !== userId)),
    clips,
    addClip: ({ uri, kind }) =>
      setClips((cs) => [...cs, { id: `clip-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, uri, kind, at: Date.now() }]),
    removeClip: (clipId) => setClips((cs) => cs.filter((c) => c.id !== clipId)),
    toggleLike: (reelId) =>
      updateReel(reelId, (r) => ({ ...r, likedByMe: !r.likedByMe, likes: r.likes + (r.likedByMe ? -1 : 1) })),
    addComment: (reelId, text) => {
      const clean = Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, COMMENT_MAX).join('').trim(); // Array.from keeps emoji whole
      if (!clean) return false;
      const comment = { id: `c-${Date.now()}`, userId: mock.ME_ID, text: clean, at: Date.now() };
      updateReel(reelId, (r) => ({ ...r, comments: [...r.comments, comment] }));
      return true;
    },
    blocked: blockedIds.map(user).filter((u): u is User => !!u),
    block: (userId) => setBlockedIds((ids) => (ids.includes(userId) ? ids : [...ids, userId])),
    unblock: (userId) => setBlockedIds((ids) => ids.filter((id) => id !== userId)),
    demo,
    setDemo: (patch) => setDemoState((d) => ({ ...d, ...patch })),
    startMoment: () => {
      const end = wholeSecond() + MOMENT_MS;
      setDemoState((d) => ({ ...d, momentEndsAt: end }));
      // A restart moves the end, so an earlier timer finds a different value and leaves it alone.
      setTimeout(() => setDemoState((d) => (d.momentEndsAt === end ? { ...d, momentEndsAt: null } : d)), end - Date.now());
    },
    premiereSoon: () => setDemoState((d) => ({ ...d, premiereAt: wholeSecond() + PREMIERE_SOON_MS })),
  };

  return (
    <StoreContext.Provider value={store}>
      <ReelsProvider all={allReels} blockedIds={blockedIds}>{children}</ReelsProvider>
    </StoreContext.Provider>
  );
}

// A component of its own, so that nothing in the store above is worked out again when a reel changes: a like then
// leaves `useStore()` untouched and reaches only what calls `useReels()`.
function ReelsProvider({ all, blockedIds, children }: { all: Reel[]; blockedIds: string[]; children: ReactNode }) {
  const isBlocked = (id: string) => blockedIds.includes(id);
  const reels = blockedIds.length
    ? all.filter((r) => !isBlocked(r.userId)).map((r) => ({ ...r, comments: r.comments.filter((c) => !isBlocked(c.userId)) }))
    : all;
  return <ReelsContext.Provider value={reels}>{children}</ReelsContext.Provider>;
}

/** Every reel, without blocked users' reels and comments. Changes on every like and comment. */
export const useReels = () => useContext(ReelsContext);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
