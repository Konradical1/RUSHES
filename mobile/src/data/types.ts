/** A style id from the `genres` table ('nature', 'roast', 'quandale', ...). New engine styles arrive without a build. */
export type Style = string;
/** A style: its name, its colour, one line in its own voice, and (for the six bundled ones) an eight-second preview. */
export type Genre = {
  id: Style;
  name: string; // sentence case, e.g. 'Nature doc'
  line: string | null; // lowercase, ends in a full stop; null for a new engine style nobody has written one for
  color: string; // its colour from the table, else theme.channel, else theme.defaultChannel
  voiced: boolean;
  video?: number /* require() */; // no bundled preview: show a colour card
  poster?: number /* require() */;
};
import type { VotingStyle } from './contest';

/**
 * `shotsToday`: which of today's three shots they have, as bits (lib/shots.ts); 0 from a server without them.
 * `points`: the photo contest's lifetime points (closed days added up). `house`: one of the labelled house players.
 * `badges`: what they wear by their name (components/badges.tsx); absent from a server without them.
 */
export type User = {
  id: string; username: string; color: string; streak: number; clipsToday: number; shotsToday: number; points: number; house: boolean;
  badges?: BadgeId[];
};
/** dev: builds RUSHES. beta: joined in the test weeks. invite / crew: one / three friends joined with their code. */
export type BadgeId = 'dev' | 'beta' | 'invite' | 'crew';
const BADGE_ORDER: BadgeId[] = ['dev', 'beta', 'crew', 'invite'];
/** The server's list as the badges this build knows, in the order they are shown. */
export const toBadges = (list: unknown): BadgeId[] => (Array.isArray(list) ? BADGE_ORDER.filter((id) => list.includes(id)) : []);
/** `key`: a list key that outlives the draft id (set on one you just sent, kept when the server's id replaces it). */
export type Comment = { id: string; key?: string; userId: string; text: string; at: number };
export type Reel = {
  id: string;
  userId: string;
  day: string; // YYYY-MM-DD, the day it is of
  kind: 'daily' | 'first';
  style: Style;
  title: string | null;
  seconds: number | null;
  videoUrl: string | null; // presigned, good for an hour; null until the media function has answered
  posterUrl: string | null;
  postedAt: number | null; // epoch ms; null = only its author sees it
  musicCredit: string | null;
  likes: number;
  likedByMe: boolean;
  comments: Comment[]; // oldest first
  seenBy?: string[]; // your own reels: the friends who watched it, newest first; absent on others' and where the server can't say
  way?: Way; // where it was made; absent from a server without the three ways ('server')
  local?: boolean; // made on a phone and not uploaded: the video is only there (videoUrl is this phone's file), and Post uploads it first
};
/** An iOS library item (ph://) or an app-only camera picture (file://). */
export type RollItem = {
  id: string;
  uri: string;
  kind: 'photo' | 'video';
  at: number; // taken, epoch ms
  duration: number | null; // ms
  mod?: number | null; // when Photos last changed it (an edit), epoch ms
  screen?: boolean; // a screenshot or a screen recording
};

/** Where a reel is made: on our computer from your picks, on our computer from words about them, or on the phone. */
export type Way = 'server' | 'words' | 'phone';

/** You: what this phone keeps (onboarding) merged with your profile on the server. */
export type Me = {
  savePictures?: boolean; // This phone only. Existing installs default to saving stills to Photos.
  id: string; // '' when signed out
  onboarded: boolean; // phone; false again after sign out
  onboardingPage: number; // phone; 0-based, 0..8
  devHome?: 'countdown' | 'hour' | 'nine' | 'ready'; // phone; dev tools: Home's clock moved there, today's reel hidden
  devDay?: string; // phone; dev tools: a past day (YYYY-MM-DD, six days back at most) whose roll Home shows and whose reel is made
  tutorial?: 'due' | 'done'; // phone; the tutorial after onboarding: 'due' shows it (Profile sets it again), unset on a phone set up before it
  replay?: boolean; // phone; dev tools: walking onboarding again while signed in, so it does not skip to Home
  firstSeen?: boolean; // phone; onboarding page 8: the first reel was watched or skipped, so a relaunch shows the friends page
  spentDay?: string; // phone; the day (YYYY-MM-DD) whose daily reel you deleted: its done job still counts, so no new one
  way?: Way; // phone; where your reels are made (onboarding page 8, Profile); not chosen yet counts as 'server'
  under13Lock: boolean; // phone; an under-13 answer locks the app across relaunches
  username: string; // server; '' until createProfile
  birthday: string | null; // ISO date; the phone's answer until the profile exists, then the server's. Never stored for under 13
  style: Style | 'surprise';
  likedStyles: Style[];
  termsAt: string | null; // ISO; set at sign in
  aiConsentAt: string | null; // ISO; set on the consent page: photos may go to AI (best, the contest's judge)
  // server; ISO; the yes to words only alone (profile_private.words_consent_at): words about the photos may go to AI, not
  // the photos (store.tsx consented). Null or absent: none, or a server without the column
  wordsConsentAt?: string | null;
  prepareAt: string | null; // ISO; the yes to send as you go (rules.ts PREPARE_DAY), in Profile
  // server; the pushes turned off in Profile ('request', 'comment', 'nudge', 'reel'); null or absent until read, or on
  // a server without the column (its switches hide)
  pushOff?: string[] | null;
  votingStyle?: VotingStyle; // phone; Profile's "Voting style" until Konrad picks one; absent: 'stars'
  devContest?: boolean; // phone; dev tools: the photo contest runs on pretend players (data/contest-dev.ts), no server
};

/** A reel being made: gathered and uploaded by the phone, then rendered by the Dell worker; or, `local`, made on the phone. */
export type Job = {
  id: string | null; // null while the items are being read, before create_job answers; a made-up id for a local one
  kind: 'daily' | 'first' | 'remake';
  status: 'uploading' | 'queued' | 'running' | 'done' | 'failed' | 'canceled';
  stage: string | null; // what the engine is doing, while running
  ready?: { done: number; of: number }; // while the phone gets the items ready, before `total` is known: how many are, of how many
  sent: number; // items uploaded so far, of `total`
  total: number;
  // Left out: in iCloud and did not download (offline or too slow), too big (no room left in the reel's 1.5 GB), or
  // Photos failed to hand it over (failed; absent on a job this phone did not gather).
  skipped: { cloud: number; big: number; failed?: number };
  // Jobs ahead of it in the worker's line while queued (0: next); null otherwise. Absent on a job not polled yet.
  position?: number | null;
  error: string | null; // a plain reason when it failed
  noRetry?: boolean; // failed for a reason trying again today can't change (a daily limit): no Try again
  reelId: string | null; // when done
  // How long the part after the clips should take, said by the make itself: a scripted one (devMake) or a local one. Such
  // a run is not counted in the server's times.
  expectMs?: number;
  // Made on this phone (words only, on phone): it stops if the app leaves the screen, so the screens say keep RUSHES open.
  // 'uploading' is the picks being got ready, 'running' the phone making it, with the stages mapped onto the server's.
  local?: boolean;
  kept?: boolean; // local, failed only in saving (offline): the reel is kept on this phone and saves on a later refresh
};
