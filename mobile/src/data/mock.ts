// Invented people and sample reels for the fake-data build. The footage is AI-generated: no real people, photos or places.
import { Image } from 'react-native';

import { isoDate } from '@/lib/rules';
import type { Clip, Comment, Reel, Style, User } from './types';

export const ME_ID = 'me';

export const styleNames: Record<Style, string> = {
  recap: 'Recap', oneline: 'One line', nature: 'Nature doc', story: 'Story',
  quandale: 'Quandale', familyguy: 'Family Guy', tiktokvoice: 'TikTok voice', roast: 'Roast',
};
export const styles = Object.keys(styleNames) as Style[];

/**
 * Six sample reels (540x960, 6.4 s, four shots each), cut from AI-generated stills.
 * Index 1 is the "at home" reel so your own tonight reel (the first one made below) matches today's clips.
 */
export const sampleVideos: number[] = [
  require('../../assets/reels/reel1.mp4'), // skatepark
  require('../../assets/reels/reel3.mp4'), // at home
  require('../../assets/reels/reel2.mp4'), // school
  require('../../assets/reels/reel4.mp4'), // city night
  require('../../assets/reels/reel5.mp4'), // beach
  require('../../assets/reels/reel6.mp4'), // basketball
];

/** Your avatar colour and streak (username lives in the store). */
export const myProfile = { color: '#FFB38A', streak: 12 };

// Avatar colours are light enough for ink letters at better than 4.5:1.
export const friends: User[] = [
  { id: 'u1', username: 'maya', color: '#9DB8FF', streak: 41, clipsToday: 6 },
  { id: 'u2', username: 'theo.k', color: '#7FD1AE', streak: 9, clipsToday: 3 },
  { id: 'u3', username: 'jun', color: '#F5A3C7', streak: 23, clipsToday: 11 },
  { id: 'u4', username: 'priya_s', color: '#C9B6FF', streak: 4, clipsToday: 2 },
  { id: 'u5', username: 'ollie', color: '#8ED1E6', streak: 0, clipsToday: 0 },
  { id: 'u6', username: 'sami', color: '#E6D28A', streak: 17, clipsToday: 5 },
  { id: 'u7', username: 'noor', color: '#B8E07A', streak: 2, clipsToday: 0 },
  { id: 'u8', username: 'felix.w', color: '#FFC9A8', streak: 0, clipsToday: 0 },
];

/** People who asked to be your friend. */
export const requests: User[] = [
  { id: 'r1', username: 'ada.l', color: '#A8E6CF', streak: 6, clipsToday: 1 },
  { id: 'r2', username: 'marco', color: '#FFD3B6', streak: 0, clipsToday: 0 },
];

const isoDaysAgo = (n: number) => {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return isoDate(d);
};
const minsAgo = (n: number) => Date.now() - n * 60_000;
const c = (id: string, userId: string, text: string, mins: number): Comment => ({ id, userId, text, at: minsAgo(mins) });

const lines = [
  'the part with the bus is criminal',
  'why is your cat in every single one',
  'narrator voice ate',
  'not the vending machine again',
  'i was there and it was somehow worse',
  'this is a crime scene',
  'ok the ending got me',
  'who let you near a camera',
];

let n = 0;
const reel = (userId: string, style: Style, premiere: Reel['premiere'], likes: number, comments: Comment[] = []): Reel => ({
  id: `reel${++n}`, userId, style, video: sampleVideos[n % sampleVideos.length], premiere, likes, likedByMe: false, comments,
});

export const reels: Reel[] = [
  // Yours: tonight's (shown when Demo > "I have a reel tonight" is on), last night's, and older ones for your grid.
  reel(ME_ID, 'nature', 'tonight', 3, [c('c1', 'u1', lines[2], 4)]),
  reel(ME_ID, 'roast', 'lastNight', 18, [c('c2', 'u3', lines[7], 600), c('c3', 'u2', lines[6], 590)]),
  ...[1, 2, 3, 4, 5, 6, 7].map((d, i) => reel(ME_ID, styles[i % styles.length], isoDaysAgo(d + 1), 5 + i * 3)),

  // Tonight's friend reels (after the premiere).
  reel('u1', 'familyguy', 'tonight', 12, [c('c4', 'u3', lines[0], 3), c('c5', 'u6', lines[5], 2)]),
  reel('u3', 'tiktokvoice', 'tonight', 7, [c('c6', 'u1', lines[1], 5)]),
  reel('u2', 'recap', 'tonight', 4),
  reel('u6', 'quandale', 'tonight', 9, [c('c7', 'u2', lines[3], 1)]),
  reel('u4', 'story', 'tonight', 2),

  // Last night's friend reels (before tonight's premiere).
  reel('u1', 'nature', 'lastNight', 31, [c('c8', 'u4', lines[4], 700), c('c9', ME_ID, lines[6], 690)]),
  reel('u3', 'roast', 'lastNight', 22, [c('c10', 'u5', lines[7], 720)]),
  reel('u2', 'oneline', 'lastNight', 8),
  reel('u6', 'story', 'lastNight', 15, [c('c11', 'u1', lines[0], 650)]),
  reel('u5', 'recap', 'lastNight', 6),
  reel('u7', 'quandale', 'lastNight', 11, [c('c12', 'u6', lines[3], 640)]),

  // Older reels for friends' grids.
  ...friends.flatMap((f, fi) =>
    [2, 3, 4, 6, 8].slice(0, 2 + (fi % 4)).map((d, i) => reel(f.id, styles[(fi + i) % styles.length], isoDaysAgo(d), 3 + ((fi * 7 + i * 5) % 30))),
  ),
];

const still = (m: number) => Image.resolveAssetSource(m)?.uri ?? '';

/** Today's clips so far, so the home page has something on the simulator (which has no camera). */
export const todayClips: Clip[] = [
  { id: 'clip1', uri: still(require('../../assets/clips/clip1.jpg')), kind: 'photo', at: minsAgo(400) },
  { id: 'clip2', uri: still(require('../../assets/clips/clip2.jpg')), kind: 'photo', at: minsAgo(260) },
  { id: 'clip3', uri: still(require('../../assets/clips/clip3.jpg')), kind: 'photo', at: minsAgo(120) },
  { id: 'clip4', uri: still(require('../../assets/clips/clip4.jpg')), kind: 'photo', at: minsAgo(35) },
];
