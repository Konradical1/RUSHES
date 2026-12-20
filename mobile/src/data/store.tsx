/**
 * The one app state, backed by Supabase: useStore() for everything but the reels, useReels() for those.
 *
 * Store members (useStore()), one line each:
 *   ready                    false until this phone's saved state, the session and (signed in, not yet onboarded here) your profile
 *                            are read; the splash waits on it
 *   error                    the last thing that failed, in plain words, for the one error banner; null when all is well
 *   clearError()             hides it
 *   session                  the Supabase session; null when signed out
 *   hasGoogle                false when this build has no Google client id: hide the Google button
 *   signInWithApple()        Sign in with Apple; resolves false when cancelled or refused. Signing in sets me.termsAt.
 *                            iPhone only: false on Android, which never loads expo-apple-authentication
 *   signInWithGoogle()       the same with Google (a phone without Google Play services is told)
 *   devSignIn?(email, pw)    __DEV__ builds only (undefined otherwise): password sign-in for a seeded test account
 *   signOut()                signs out; this phone forgets your onboarding and goes back to the age card (AGE_PAGE)
 *   deleteAccount()          deletes your account, rows and media on the server, then signs out; false when it failed
 *   setPhoto(uri | null)     your profile picture: a square photo from the picker (made 512 px and uploaded), or null to
 *                            remove it; false when it failed. Everyone's pictures: usePhoto(id), which <Avatar> reads
 *   me                       you (Me in types.ts): this phone's onboarding state merged with your server profile;
 *                            me.votingStyle and me.devContest are the photo contest's, phone only
 *   setMe(patch)             merges and saves; style, likedStyles, termsAt, aiConsentAt, wordsConsentAt, prepareAt, pushOff also go to the server. Resolves false
 *                            (and puts them back) when the server refused. Never pass a birthday for someone under 13
 *   hasProfile               signed in: whether you have a profile yet; null while that is being read
 *   loaded                   true once friends, reels and styles have arrived for this sign in (false: still loading)
 *   usernameAvailable(name)  the live check, lowercased first; null when it could not ask
 *   createProfile(username)  creates your profile (lowercased) with me.birthday and this phone's time zone; false when refused (true when it exists already)
 *   setUsername(name)        changes your username (lowercased; once a month); shows at once, put back if refused. Resolves
 *                            null when done, else why in plain words
 *   user(id)                 anyone the app has seen, by id; user(me.id) is you, with clipsToday from your roll; points and
 *                            house (a labelled house player) are the photo contest's
 *   friends                  your friends, minus blocked users
 *   requests                 people asking to be your friend
 *   sent                     ids of people you asked, still waiting
 *   acceptRequest(id)        becomes friends
 *   ignoreRequest(id)        turns it down
 *   suggestions              suggested friends, friends of friends first, then others: { id, username, color, mutuals };
 *                            someone you ask stays in it (sent says so) until the next load
 *   searchUsers(q)           usernames with q anywhere or a near miss (20 at most), likeliest-known first, each with how
 *                            they relate to you and mutual friends; null when the search failed
 *   sendRequest(id)          asks them; if they had already asked you, you are friends at once
 *   nudge(id)                a push to a friend to film; limited (supabase/functions/push, the nudge RPC)
 *   removeFriend(id)         unfriends, or takes back a request you sent
 *   muted, setMuted(id, on)  friends whose reels you don't see (this phone only); useReels() leaves them out
 *   likers(reelId)           who liked it, newest first (ids); null when it could not ask
 *   commentsSeenAt           comments on your reels after this (epoch ms) are new; seeComments() marks them all seen
 *   blocked                  people you blocked
 *   block(id)                hides them and their reels and comments both ways
 *   unblock(id)              undoes it
 *   report({ userId, reelId?, commentId?, reason })  sends a report; that reel or comment disappears for you at once
 *   genres                   the styles to pick from (genres table, its order), with bundled previews where there are any
 *   genre(id)                one style by id; an unknown id gets a stand-in (its id as name, the default colour)
 *   roll                     the camera roll: items (what the next reel is made from, oldest first: today's and those of
 *                            the missed days since your last reel, six back at most; with me.devDay that day's alone),
 *                            picked (the ones a reel takes, pickReel), day (the day that reel is of), days (how many days
 *                            items are from), weekCount, access, askAccess(), pickMore(), removeFromRoll(id),
 *                            saveReel(uri) (a reel's file to Photos, kept out of the roll, which then reloads);
 *                            first: the first reel's picks to review in onboarding (null until the week is looked at,
 *                            after AI consent), leaveOutOfFirst(id) (the next best takes its place while there are fewer
 *                            than 12), addToFirst() (iOS's photo picker, any day; resolves to how many were added)
 *   clips                    today's own, oldest first
 *   addClip({ uri, kind })   saves a capture to Photos, then refreshes the roll
 *   removeClip(id)           roll.removeFromRoll(id)
 *   addFromRoll()            iOS's photo picker, any day: the picks join today's reel (and clips) whatever day they were
 *                            taken; resolves to how many were added (0: all already in), null when cancelled, false
 *                            when it failed or none could be read (`error` says why)
 *   job                      the reel being made (Job in types.ts), or null; stays after it ends until the next make
 *   makeReel(kind, genre?, keep?)   where me.way says: best (make.ts make) or on the phone (local.ts makeLocal, words only
 *                            and on phone, recap and roast only); a saved way this build can't make fails, never best
 *                            instead. keep: share the clips (set_keep, best only); 'first' uses roll.first as reviewed, else the best 12 of the last 7 days (make.ts lookAt, rules.ts pickBest; on the phone its judge alone), 'daily' and 'remake' roll.picked for roll.day; genre defaults to me.style ('surprise' or a style no longer offered = 'auto')
 *   devMake(run)             dev tools: a pretend make on timers, no network ('normal', 'instant', 'slow', 'fail'); false while a real one runs
 *   postReel(id, sent?)      shows your reel to your friends; one made on the phone is uploaded first (local.ts
 *                            sendReel, its progress in uploadOf), then sent() right before it shows as posted; false
 *                            (and says why) when it did not go
 *   unpostReel(id)           only you see it again; put back (and says why) if the server refuses
 *   deleteReel(id)           your reel, for good (media/reel-delete), then gone from here with its files on this phone;
 *                            not shown before the server agrees; false when it failed
 *   setCaption(id, text)     your reel's caption (its title): tidied, CAPTION_MAX at most, empty for none; put back if refused
 *   markSeen(reelId)         a friend's reel watched: once per reel, quietly (reel_views); your reels' Reel.seenBy say who
 *   reloadReel(id)           forgets the reel's video link and loads everything again (a link that ran out, a failed load)
 *   toggleLike(reelId)       likes or unlikes
 *   addComment(reelId, text) collapses spaces (line breaks stay, two in a row at most), trims, caps at COMMENT_MAX; false
 *                            (and posts nothing) when empty
 *   deleteComment(reelId, id)  your own comment, or any on your own reel; put back (and says why) if the server refuses
 *   loadUser(id)             someone the app has not loaded (a stranger from search, a link): their card joins user(id);
 *                            false when there is nobody you may see
 *   refresh()                reloads everything (pull to refresh); also runs when the app comes back to the front
 *   loadGenres()             the styles alone, for a screen that has none (that load failed); false when they still didn't come
 *
 * useReels(): your reels and your friends' posted ones from the last 14 days, newest day first, minus blocked users'
 * and reported ones, and muted friends' (useReels(true) keeps those). A reel made on a phone plays from this phone's
 * file (local.ts onPhone); one only on another phone is left out. reelTime(now): the next 21:00 in epoch ms. COMMENT_MAX: 300.
 * CONSENT (entries are public and judged by AI; the reel's previews), CONSENT_WORDS, consentFor(way), consented(me, way),
 * yes(way): the AI consent words for each way and the yes to them. AGE_PAGE: onboarding's age page.
 * The photo contest is not in the store either: useContest(), enter(), useBoard(), useVotes() from '@/data/contest'.
 * Notifications are not in the store: askNotifications() from '@/lib/notify' asks and schedules (onboarding's permissions page);
 * the store reschedules the week on every launch and return to the front.
 * Reel, like, comment and friend actions show at once and are put back if the server refuses; every failure lands in
 * `error`. Load order on launch: session, profile, then genres, friends, requests, reels, then their video links.
 */
import AsyncStorage from '@react-native-async-storage/async-storage';
import type { Session } from '@supabase/supabase-js';
import { File } from 'expo-file-system';
import { ImageManipulator, SaveFormat } from 'expo-image-manipulator';
import { addListener } from 'expo-media-library';
import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { AppState, Platform } from 'react-native';

import { dropAll, dropFiles, dropGone, makeLocal, onPhone, savePending, sendReel, stopWords } from '@/lib/local';
import { capital, whyNot } from '@/lib/localreel';
import { bestOf, forget, judge, make, poll, sendDay } from '@/lib/make';
import { cancelWeek, dropPush, scheduleWeek } from '@/lib/notify';
import { closesAt, contestDay } from '@/lib/contest';
import * as roll from '@/lib/roll';
import { useShotSlots } from './shots';
import { DAY_ITEMS, dayStart, isoDate, localGenre, MAX_ITEMS, pickReel, PREPARE_DAY, reelFrom, reelGenre, shiftDay } from '@/lib/rules';
import { call, configured, google, hasGoogle, supabase } from '@/lib/supabase';
import { channel, defaultChannel } from '@/theme';
import Photos from '../../modules/photos';
import { previews } from './previews';
import { toBadges, type Comment, type Genre, type Job, type Me, type Reel, type RollItem, type Style, type User, type Way } from './types';

const KEY = 'rushes.me.v2';
export const COMMENT_MAX = 300;
export const CAPTION_MAX = 100; // the server's cap too (20261209000400_own_reel.sql)
/** What saying yes to AI consent agrees to: onboarding's permissions page, and Home for anyone who skipped it there. */
export const CONSENT =
  "Your entries are public: everyone on RUSHES can see and vote on them (one with a face in it, only your friends), and each one goes to Anthropic, whose AI judge scores it. To make your reel, small previews of this week's photos go to Anthropic to find your best moments, and the ones picked go to our server and to the AI services that write and voice it: Anthropic, ElevenLabs and Fish Audio. Your clips are deleted once the reel is made.";
/** When CONSENT last changed (the contest's words: entries public, sent to the AI judge). A yes from before it was to
 * the reel's previews only, so entering asks again. ponytail: one date; a consent version column if the words change often. */
export const CONSENT_SINCE = Date.parse('2026-12-10T00:00:00Z');
/** A yes to the AI consent as the words read now. */
export const consentCurrent = (at: string | null | undefined) => !!at && Date.parse(at) >= CONSENT_SINCE;
/** The same for words only: what the phone writes about each pick goes; the photos and videos stay. */
export const CONSENT_WORDS =
  "To make your reel, your phone writes a few words about each pick: what's in it, any words in it, what is said, and when and roughly where it was taken. Those words go to our server and to Anthropic, which writes the story, and are deleted once your reel is saved, when your phone stops waiting, or within a day. A roast's lines also go to Fish Audio to be voiced. Your photos and videos stay on your phone.";
/** The consent words for a reel made `way`; null for on phone, which asks for none (only the words the reel says go out, to be voiced). */
export const consentFor = (way: Way = 'server') => (way === 'phone' ? null : way === 'words' ? CONSENT_WORDS : CONSENT);
/** Whether your yes covers making a reel `way`: on phone needs none, words only takes either yes, and best only its own
 * (aiConsentAt: photos may go to AI; a yes to words only says nothing about sending photos). */
export const consented = (me: Pick<Me, 'aiConsentAt' | 'wordsConsentAt'>, way: Way) =>
  way === 'phone' || !!me.aiConsentAt || (way === 'words' && !!me.wordsConsentAt);
/** setMe's patch for a yes to consentFor(way): words only's sets only its own column; on phone asks with best's words,
 * so a yes there is best's. */
export const yes = (way: Way = 'server'): Partial<Me> =>
  way === 'words' ? { wordsConsentAt: new Date().toISOString() } : { aiConsentAt: new Date().toISOString() };
const REEL_DAYS = 14;
const URL_MAX_AGE = 50 * 60_000; // presigned links last an hour; ask again ten minutes early
/** Onboarding page 5, "how old are you": where a signed-out phone starts again. */
export const AGE_PAGE = 4;

export type Relation = 'none' | 'friend' | 'requested' | 'incoming';
type Person = Pick<User, 'id' | 'username' | 'color'>;
/** Dev tools (Profile > dev, the background upload page): dev builds, and a release built with EXPO_PUBLIC_DEV_TOOLS=1. */
export const DEV_TOOLS = __DEV__ || process.env.EXPO_PUBLIC_DEV_TOOLS === '1';

export type Store = {
  ready: boolean;
  error: string | null;
  clearError: () => void;
  session: Session | null;
  hasGoogle: boolean;
  signInWithApple: () => Promise<boolean>;
  signInWithGoogle: () => Promise<boolean>;
  reviewSignIn?: (password: string) => Promise<boolean>;
  devSignIn?: (email: string, password: string) => Promise<boolean>;
  signOut: () => Promise<void>;
  deleteAccount: () => Promise<boolean>;
  setPhoto: (uri: string | null) => Promise<boolean>;
  me: Me;
  setMe: (patch: Partial<Omit<Me, 'id'>>) => Promise<boolean>;
  hasProfile: boolean | null;
  loaded: boolean;
  usernameAvailable: (name: string) => Promise<boolean | null>;
  createProfile: (username: string) => Promise<boolean>;
  setUsername: (name: string) => Promise<string | null>;
  user: (id: string) => User | undefined;
  friends: User[];
  requests: User[];
  sent: string[];
  acceptRequest: (userId: string) => void;
  ignoreRequest: (userId: string) => void;
  suggestions: (Person & { mutuals: number })[];
  searchUsers: (q: string) => Promise<(Person & { relation: Relation; mutuals: number })[] | null>;
  sendRequest: (userId: string) => void;
  /** A push to a friend to film (at most once every few hours each, and a few a day). The number of their phones it reached, or null when refused. */
  nudge: (userId: string) => Promise<number | null>;
  removeFriend: (userId: string) => void;
  /** Friends whose reels you don't see on Home or Friends, on this phone only; they're never told. Their page still shows them. */
  muted: string[];
  setMuted: (userId: string, on: boolean) => void;
  /** Who liked a reel, newest first, as ids (blocked people left out); null when it could not ask. */
  likers: (reelId: string) => Promise<string[] | null>;
  /** Comments on your reels after this (epoch ms) are new: Friends' "new on your reels" and the tab's badge. */
  commentsSeenAt: number;
  /** Marks every comment on your reels seen. */
  seeComments: () => void;
  blocked: User[];
  block: (userId: string) => void;
  unblock: (userId: string) => void;
  report: (r: { userId: string; reelId?: string; commentId?: string; reason: string }) => void;
  genres: Genre[];
  genre: (id: Style) => Genre;
  roll: {
    items: RollItem[];
    picked: RollItem[];
    day: string;
    days: number;
    weekCount: number;
    access: roll.Access;
    askAccess: () => Promise<roll.Access>;
    pickMore: () => Promise<void>;
    removeFromRoll: (id: string) => void;
    /** In or out of today's reel, by hand: over the app's own pick, until the day is over. */
    choose: (id: string, inReel: boolean) => void;
    saveReel: (uri: string) => Promise<void>;
    first: RollItem[] | null;
    leaveOutOfFirst: (id: string) => void;
    /** Undo for leaveOutOfFirst: the picks as they were before (none of them left out any more). */
    restoreFirst: (items: RollItem[]) => void;
    addToFirst: () => Promise<number>;
  };
  clips: RollItem[];
  addFromRoll: () => Promise<number | null | false>;
  addClip: (clip: { uri: string; kind: RollItem['kind'] }) => Promise<void>;
  removeClip: (id: string) => void;
  job: Job | null;
  makeReel: (kind: Job['kind'], genre?: Style, keep?: boolean) => Promise<void>;
  /** A remake now would remake the weekly (first) reel from the week, not today's clips. */
  remakesWeek: boolean;
  devMake: (run: DevRun) => boolean;
  postReel: (reelId: string, sent?: () => void) => Promise<boolean>;
  unpostReel: (reelId: string) => Promise<boolean>;
  deleteReel: (reelId: string) => Promise<boolean>;
  setCaption: (reelId: string, text: string) => Promise<boolean>;
  markSeen: (reelId: string) => void;
  reloadReel: (reelId: string) => Promise<void>;
  toggleLike: (reelId: string) => void;
  addComment: (reelId: string, text: string) => boolean;
  deleteComment: (reelId: string, commentId: string) => void;
  loadUser: (userId: string) => Promise<boolean>;
  refresh: () => Promise<void>;
  loadGenres: () => Promise<boolean>;
};

/**
 * Dev tools: a pretend make, so the making screen can be seen and timed without the server. Each sends 5 clips 1.2 s
 * apart and waits its turn for 2 s. 'normal' then runs 40 s, as long as it says it will, with the stages in a burst at
 * the end as the worker reports them today; 'instant' is done 2 s into the run; 'slow' says 40 s and takes 100;
 * 'fail' fails 15 s in.
 */
export type DevRun = 'normal' | 'instant' | 'slow' | 'fail';
const DEV_RUNNING = 8000;
function devScript(run: DevRun): [at: number, patch: Partial<Job>][] {
  const start: [number, Partial<Job>][] = [
    ...[1, 2, 3, 4, 5].map((sent): [number, Partial<Job>] => [sent * 1200, { sent }]),
    [6000, { status: 'queued' }],
    [DEV_RUNNING, { status: 'running', stage: 'ingest' }],
  ];
  if (run === 'fail') return [...start, [15_000, { status: 'failed', error: 'this reel could not be made. try again.' }]];
  if (run === 'instant') return [...start, [10_000, { status: 'done' }]];
  const done = DEV_RUNNING + (run === 'slow' ? 100_000 : 40_000);
  return [
    ...start,
    ...['describe', 'story', 'voice', 'cut', 'render'].map((stage, i): [number, Partial<Job>] => [done - 5000 + i * 400, { stage }]),
    [done - 3000, { stage: 'upload' }],
    [done, { status: 'done' }],
  ];
}

/** The next 21:00 New York (the contest's close), in epoch ms: today's if still ahead, else tomorrow's. Every countdown runs to it. */
export function reelTime(now: number): number {
  const today = closesAt(contestDay(now));
  return now < today ? today : closesAt(contestDay(today + 4 * 3_600_000)); // 21:00 + 4 h is past midnight New York
}

// What this phone keeps: the onboarding state, a copy of your profile (so it shows offline), what you reported, and
// the names of people you blocked (from blocked_users() on every load, and the moment you block someone), who you
// muted, and when you last looked at comments on your reels (null: not yet, set once the reels are in).
type Local = Omit<Me, 'id'> & {
  reported: string[]; blockedCards: Record<string, Omit<Person, 'id'>>; muted: string[]; commentsSeenAt: number | null;
};
const fresh: Local = {
  onboarded: false, onboardingPage: 0, under13Lock: false, username: '', birthday: null, style: 'surprise', likedStyles: [],
  termsAt: null, aiConsentAt: null, prepareAt: null, reported: [], blockedCards: {}, muted: [], commentsSeenAt: null,
};
/** The Me fields that live in profile_private, and their columns. prepare_at is read only with PREPARE_DAY on: a server
 * without the inbox migration has no such column. push_off is read on its own (loadProfile) for the same reason. */
const COLUMNS = {
  style: 'style', likedStyles: 'liked_styles', termsAt: 'terms_at', aiConsentAt: 'ai_consent_at', wordsConsentAt: 'words_consent_at',
  prepareAt: 'prepare_at', pushOff: 'push_off',
} as const;
const OWN: string = `birthday, style, liked_styles, terms_at, ai_consent_at${PREPARE_DAY ? ', prepare_at' : ''}`;

const OFFLINE = "No connection. Try again when you're online.";
const OUR_SIDE = 'Something went wrong on our side. Try again in a minute.';
const PLAIN: Record<string, string> = {
  daily_cap: 'RUSHES is too busy today. Try again tomorrow.', // nothing is queued for tomorrow: say so
  user_limit: "That's all the reels for today. More tomorrow.",
  too_many_items: 'Too many clips for one reel.',
  no_consent: 'Say yes to sending to AI first.', // your photos, or with words only the words about them
  nothing_to_remake: 'There is no reel today to remake yet.',
  bad_day: 'That day is too far back to make a reel of.',
  username_taken: 'Someone has that username. Try another.',
  name_cooldown: 'You can change your username once a month.',
  bad_username: 'Only a to z, 0 to 9, dots and underscores, 3 to 20.',
  under_13: 'RUSHES is for people 13 and older.',
  blocked_word: "That has a word we don't allow. Try other words.", // a comment or a username
  too_long: 'A caption can be 100 characters at most.',
  bad_photo: 'That picture is too big. Try another.',
  bad_genre: 'That style is not available any more. Pick another in Profile.',
  too_soon: 'You nudged them a little while ago. Give it a few hours.',
  too_many: "That's all the nudges for today.",
  not_friends: 'You can only nudge friends.',
  not_found: "We couldn't find that. It may be gone.",
  not_signed_in: "You're signed out. Sign in again.",
  too_big: 'Those clips are too big together. Try fewer.',
  job_too_big: 'Those clips are too big together. Try fewer.',
  server_error: OUR_SIDE,
  'non-2xx': OUR_SIDE, // an Edge Function that failed without saying why
  'Relay Error': OUR_SIDE,
  'timed out': 'That took too long. Try again.',
  'Unable to grant permissions': 'Turn on Photos access in Settings, then try again.',
  'Network request failed': OFFLINE,
  'Failed to send a request': OFFLINE, // an Edge Function call that never got out
  'appears to be offline': OFFLINE,
};
/**
 * A failure in plain words: a server code (matched as a whole word, so too_many is not too_many_items) or a known
 * message mapped; a sentence already in plain words (the app's own, the worker's) as it is; anything else one line.
 * ponytail: "plain words" is a shape test (letters, spaces, , . ' - and a full stop), not a list, so an unknown error
 * shaped like a sentence shows as it is. Throw a code and map it here if one ever does.
 */
function plain(e: unknown): string {
  const text = e instanceof Error ? e.message : typeof e === 'object' && e && 'message' in e ? String(e.message) : String(e);
  const known = Object.entries(PLAIN).find(([key]) =>
    /^[a-z0-9_]+$/.test(key) ? new RegExp(`(^|[^a-z_])${key}([^a-z_]|$)`).test(text) : text.includes(key),
  );
  if (known) return known[1];
  return text.includes(' ') && /^[A-Za-z0-9 ,.'’-]+\.$/.test(text) ? text : 'Something went wrong. Try again.';
}

/** The Google sign-in module, set up. Loaded on first use: the native module only exists in builds made with a Google
 *  client id. Android uses the web client id alone (Google knows the app by its package and signing key). */
async function googleSignin() {
  const m = await import('@react-native-google-signin/google-signin');
  m.GoogleSignin.configure({ iosClientId: google.ios, webClientId: google.web });
  return m;
}

/** Android: Google forgets the account that signed in, or Google would pick it again without asking on the next sign
 *  in; revoke (a deleted account) also takes back RUSHES's access to it. Nothing on iPhone, nothing when it fails. */
function forgetGoogle(revoke: boolean) {
  if (Platform.OS !== 'android' || !hasGoogle) return;
  googleSignin().then(({ GoogleSignin }) => (revoke ? GoogleSignin.revokeAccess() : GoogleSignin.signOut())).catch(() => {});
}

// Presigned links by reel id, kept until they are 50 minutes old, so a reel's video URL (and its player) stays the same.
const links = new Map<string, { video: string; poster: string; at: number }>();
// Reels made on this phone, by id: their files (local.ts onPhone), played in place of a link. Read again on every load.
let here = new Map<string, { video: string; poster: string | null }>();
// Friends' reels already marked seen this session ("you:reel"), so watching one again sends nothing.
const viewed = new Set<string>();

// Rows arrive untyped (no generated database types); these turn them into the app's shapes.
const toUser = (r: any): User => ({
  id: r.id, username: r.username, color: r.color ?? defaultChannel, streak: r.streak ?? 0, clipsToday: r.clips_today ?? 0, shotsToday: r.shots_today ?? 0,
  points: r.points ?? 0, house: !!r.house, // 0 and false from a server without the contest
  badges: toBadges(r.badges),
});
const toGenre = (r: any): Genre => ({
  id: r.id, name: r.name ?? r.id, line: r.line ?? null, color: r.color ?? channel[r.id] ?? defaultChannel, voiced: !!r.voiced, ...previews[r.id],
});
const withLinks = (r: Reel): Reel => {
  const file = here.get(r.id);
  if (file) return { ...r, videoUrl: file.video, posterUrl: file.poster };
  return { ...r, videoUrl: links.get(r.id)?.video ?? null, posterUrl: links.get(r.id)?.poster ?? null };
};
const toReel = (r: any, comments: Comment[]): Reel =>
  withLinks({
    id: r.id, userId: r.user_id, day: r.day, kind: r.kind, style: r.genre, title: r.title ?? null, seconds: r.seconds ?? null,
    videoUrl: null, posterUrl: null, postedAt: r.posted_at ? Date.parse(r.posted_at) : null, musicCredit: r.music_credit ?? null,
    likes: r.like_count ?? 0, likedByMe: !!r.liked_by_me, comments, way: r.way ?? 'server', local: !!r.local,
  });

/** A profile picture: a link (presigned, or the local file just picked) and when it went up, which is its cache key. */
type Photo = { url: string; at: string };

const StoreContext = createContext<Store | null>(null);
const PhotosContext = createContext<Record<string, Photo>>({});
const ReelsContext = createContext<Reel[]>([]);
const WithMutedContext = createContext<Reel[]>([]);

export function StoreProvider({ children }: { children: ReactNode }) {
  const [booted, setBooted] = useState(false);
  const [ready, setReady] = useState(false);
  const [error, setError] = useState<string | null>(null); // with no mobile/.env the sign-in page says so itself
  const [session, setSession] = useState<Session | null>(null);
  const [local, setLocal] = useState<Local>(fresh);
  const [hasProfile, setHasProfile] = useState<boolean | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [people, setPeople] = useState<Record<string, User>>({});
  const [friendIds, setFriendIds] = useState<string[]>([]);
  const [requestIds, setRequestIds] = useState<string[]>([]);
  const [sentIds, setSentIds] = useState<string[]>([]);
  const [suggestions, setSuggestions] = useState<Store['suggestions']>([]);
  const [blockedIds, setBlockedIds] = useState<string[]>([]);
  const [genres, setGenres] = useState<Genre[]>([]);
  const [reels, setReels] = useState<Reel[]>([]);
  const [week, setWeek] = useState<RollItem[]>([]);
  const [first, setFirst] = useState<RollItem[] | null>(null); // the first reel's reviewed picks (roll.first)
  const leftOut = useRef(new Set<string>()); // left out of them by a tap
  const [added, setAdded] = useState<RollItem[]>([]); // picked by hand from any day for today's reel (roll.pickFromRoll)
  const [chosen, setChosen] = useState<Record<string, boolean>>({}); // tapped in or out on the style pick's choose sheet (roll.choose)
  const [access, setAccess] = useState<roll.Access>('undetermined');
  const [job, setJob] = useState<Job | null>(null);
  const [photos, setPhotos] = useState<Record<string, Photo>>({});
  const photosAsked = useRef(new Map<string, number>()); // when each person's picture was last asked for

  const uid = session?.user.id ?? '';
  const uidRef = useRef(''); // the signed-in user right now, for async work that outlives a sign out
  const making = useRef(false);
  const following = useRef<string | null>(null);
  const devTimers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const appleCode = useRef<string | null>(null); // a Sign in with Apple code waiting for the profile to exist (it lasts 5 minutes)
  // Names of people met in suggestions and search, who are not in `people`: blocking one keeps a name for the blocked list.
  const strangers = useRef<Record<string, Omit<Person, 'id'>>>({});
  const seen = (list: Person[]) => list.forEach((p) => (strangers.current[p.id] = { username: p.username, color: p.color }));

  const fail = (e: unknown) => {
    if (__DEV__) console.warn(e);
    setError(plain(e));
  };
  /** A sign-in that failed: no connection says so, and whatever Apple, Google or the server said is one line. */
  const signInFailed = (e: unknown) => {
    if (__DEV__) console.warn(e);
    setError(plain(e) === OFFLINE ? OFFLINE : "Couldn't sign in. Try again.");
  };
  /** Sends a write. On failure puts the screen back (`undo`) and says why. */
  const send = async (write: PromiseLike<{ error: unknown }>, undo?: () => void) => {
    try {
      const { error: refused } = await write;
      if (refused) throw refused;
      return true;
    } catch (e) {
      undo?.();
      fail(e);
      return false;
    }
  };
  const addPeople = (list: User[]) => setPeople((p) => ({ ...p, ...Object.fromEntries(list.map((u) => [u.id, u])) }));
  const updateReel = (reelId: string, change: (r: Reel) => Reel) => setReels((rs) => rs.map((r) => (r.id === reelId ? change(r) : r)));

  // ---------- loading ----------

  /** Picture links for these people, skipping anyone asked about in the last 50 minutes. A failure only leaves letters. */
  async function loadPhotos(ids: string[]) {
    const id = uidRef.current;
    const want = [...new Set(ids)].filter((u) => !(Date.now() - (photosAsked.current.get(u) ?? 0) < URL_MAX_AGE)).slice(0, 200);
    if (!id || !want.length) return;
    want.forEach((u) => photosAsked.current.set(u, Date.now()));
    try {
      const got = await call<Record<string, Photo>>('media/photo-urls', { user_ids: want });
      if (uidRef.current !== id) return;
      setPhotos((p) => {
        const next = { ...p };
        for (const u of want) {
          if (got?.[u]) next[u] = got[u];
          else delete next[u]; // they took theirs down, or blocked you
        }
        return next;
      });
    } catch (e) {
      want.forEach((u) => photosAsked.current.delete(u));
      if (__DEV__) console.warn(e);
    }
  }

  async function loadRoll() {
    const a = await roll.getAccess();
    setAccess(a);
    if (a === 'all' || a === 'limited') setWeek(await roll.load(7));
    setAdded(await roll.loadAdded(isoDate(new Date())));
    setChosen(await roll.loadChosen(isoDate(new Date())));
  }

  async function loadProfile(id: string) {
    const [card, own, off, words] = await Promise.all([
      supabase.from('profile_cards').select('*').eq('id', id).maybeSingle(),
      supabase.from('profile_private').select<string, any>(OWN).eq('id', id).maybeSingle(),
      // On its own: a server without 20261209000500_username_push.sql refuses it, and only the push switches hide.
      supabase.from('profile_private').select('push_off').eq('id', id).maybeSingle(),
      // The same for the yes to words only (the three ways' migration): without it, none, and words only asks.
      supabase.from('profile_private').select('words_consent_at').eq('id', id).maybeSingle(),
    ]);
    if (card.error ?? own.error) throw card.error ?? own.error;
    if (uidRef.current !== id) return;
    setHasProfile(!!card.data && !!own.data);
    if (!card.data || !own.data) {
      // Read fine, but no profile: a session that ended without signOut (refresh token refused, account deleted
      // elsewhere) left the last account's onboarding here, which would skip this one past the username page. A new
      // user before create_profile has these unset already. Birthday and terms stay for createProfile.
      setLocal((l) => ({ ...l, onboarded: false, username: '', aiConsentAt: null, wordsConsentAt: null, prepareAt: null }));
      return;
    }
    addPeople([toUser(card.data)]);
    const p = own.data;
    setLocal((l) => ({
      ...l, username: card.data.username, birthday: p.birthday, style: p.style ?? 'surprise', likedStyles: p.liked_styles ?? [],
      termsAt: p.terms_at, aiConsentAt: p.ai_consent_at, prepareAt: p.prepare_at ?? null,
      pushOff: off.error ? null : (off.data?.push_off ?? []),
      wordsConsentAt: words.error ? null : (words.data?.words_consent_at ?? null),
    }));
  }

  /** Everything after the profile, gathered first and applied together, so a failure leaves the screen as it was. */
  async function loadRest(id: string) {
    const since = isoDate(new Date(Date.now() - (REEL_DAYS - 1) * 86_400_000));
    // A reel made on this phone that didn't save (offline), first, so it is in this load (its upload, if any, goes on
    // after). One the server says no to for good is gone: said why.
    const no = await savePending(id);
    if (no) fail(no);
    const all = await Promise.all([
      supabase.from('genres').select('id, name, line, color, voiced').eq('public', true).order('sort'),
      supabase.from('friendships').select('user_a, user_b, status, requested_by'),
      supabase.rpc('incoming_requests'),
      supabase.rpc('suggest_friends', { max: 20 }),
      // With names, which the profiles policy hides from you. A server without 20261209000100_moderation.sql has no
      // blocked_users(): the ids alone, and the names saved on this phone stay.
      supabase.rpc('blocked_users').then((r) => (r.error ? supabase.from('blocks').select('id:blocked').eq('blocker', id) : r)),
      // RLS decides what is readable: your own reels, and friends' posted, unhidden, unblocked ones.
      supabase.from('reel_cards').select('*').gte('day', since).is('hidden_at', null)
        .order('day', { ascending: false }).order('created_at', { ascending: false }),
      // '*': a server without the three ways has no `way` column to name.
      supabase.from('jobs').select('*').in('status', ['queued', 'running'])
        .order('created_at', { ascending: false }).limit(1).maybeSingle(),
    ]);
    const refused = all.find((r) => r.error)?.error;
    if (refused) throw refused;
    const [g, f, inc, sug, blk, rc, running] = all.map((r) => r.data);

    type Pair = { user_a: string; user_b: string; status: string; requested_by: string };
    const other = (x: Pair) => (x.user_a === id ? x.user_b : x.user_a);
    const friends: string[] = (f ?? []).filter((x: Pair) => x.status === 'accepted').map(other);
    const sent: string[] = (f ?? []).filter((x: Pair) => x.status === 'pending' && x.requested_by === id).map(other);
    // The files of reels made on this phone. One gone from the server, or too old to show, goes. One remade on our
    // computer since has its video there: its old files go.
    dropGone(id, new Set((rc ?? []).map((r: { id: string }) => r.id)));
    const files = onPhone(id);
    for (const r of rc ?? []) {
      if (r.way === 'server' && files.has(r.id)) {
        dropFiles(id, r.id);
        files.delete(r.id);
      }
    }
    here = files;
    // A reel whose video is only on the phone that made it, which is not this one, can't be played here: left out.
    const reelRows: { id: string; user_id: string; local?: boolean }[] = (rc ?? []).filter((r: { id: string; local?: boolean }) => !r.local || files.has(r.id));
    const mine = reelRows.filter((r) => r.user_id === id).map((r) => r.id);
    const [cards, comments, views] = await Promise.all([
      friends.length ? supabase.from('profile_cards').select('*').in('id', friends) : { data: [], error: null },
      // ponytail: every comment of the 14 days in one query; page per reel when reels get busy
      reelRows.length
        ? supabase.from('comments').select('id, reel_id, user_id, text, created_at').in('reel_id', reelRows.map((r) => r.id)).order('created_at')
        : { data: [], error: null },
      // Who watched your reels. Its failure (a server without reel_views yet) only leaves "seen by" out.
      mine.length
        ? supabase.from('reel_views').select('reel_id, user_id').in('reel_id', mine).order('at', { ascending: false })
        : { data: [], error: null },
    ]);
    if (cards.error ?? comments.error) throw cards.error ?? comments.error;
    const seenBy = views.error ? null : new Map<string, string[]>(mine.map((r) => [r, []]));
    for (const v of views.data ?? []) seenBy?.get(v.reel_id)?.push(v.user_id);

    // Commenters who are not your friends: their cards too, so every comment has a name.
    const known = new Set([id, ...friends, ...(inc ?? []).map((u: User) => u.id)]);
    const strangers = [...new Set((comments.data ?? []).map((c: { user_id: string }) => c.user_id))].filter((u) => !known.has(u));
    const more = strangers.length ? await supabase.from('profile_cards').select('*').in('id', strangers) : { data: [], error: null };
    if (more.error) throw more.error;
    if (uidRef.current !== id) return;

    const byReel = new Map<string, Comment[]>();
    for (const c of comments.data ?? []) {
      byReel.set(c.reel_id, [...(byReel.get(c.reel_id) ?? []), { id: c.id, userId: c.user_id, text: c.text, at: Date.parse(c.created_at) }]);
    }
    addPeople([...(cards.data ?? []), ...(inc ?? []), ...(more.data ?? [])].map(toUser));
    seen(sug ?? []);
    setGenres((g ?? []).map(toGenre));
    setFriendIds(friends);
    setSentIds(sent);
    setRequestIds((inc ?? []).map((u: User) => u.id));
    setSuggestions(sug ?? []);
    setBlockedIds((blk ?? []).map((b: Person) => b.id));
    setLocal((l) => ({
      ...l,
      blockedCards: Object.fromEntries((blk ?? []).flatMap((b: Person) => {
        const card = b.username ? { username: b.username, color: b.color } : l.blockedCards[b.id]; // ids only: the saved name
        return card ? [[b.id, card]] : [];
      })),
    }));
    setReels(reelRows.map((r) => ({ ...toReel(r, byReel.get(r.id) ?? []), seenBy: seenBy?.get(r.id) })));
    setLoaded(true);
    // A words job is the phone's, which follows it while it makes the reel: never one to watch as if the Dell made it.
    if (running && running.way !== 'words') follow(running);
    loadPhotos([id, ...friends, ...(inc ?? []).map((u: User) => u.id), ...strangers, ...(sug ?? []).map((u: Person) => u.id)]);

    // Then the video links, in one batch, for reels without a fresh one (or a file here).
    const stale = reelRows.filter((r) => !r.local && !files.has(r.id)).map((r) => r.id).filter((r) => !(Date.now() - (links.get(r)?.at ?? 0) < URL_MAX_AGE));
    if (stale.length) {
      const got = await call<Record<string, { video: string; poster: string }>>('media/urls', { reel_ids: stale });
      for (const [reelId, l] of Object.entries(got ?? {})) links.set(reelId, { ...l, at: Date.now() });
      if (uidRef.current === id) setReels((rs) => rs.map(withLinks));
    }
  }

  async function refresh() {
    const id = uidRef.current;
    await Promise.all([
      loadRoll().catch(fail),
      id ? loadProfile(id).then(() => loadRest(id)).catch(fail) : null,
      id ? scheduleWeek().catch(fail) : null,
    ]);
  }

  /** The styles on their own: loadRest gives them only when all of it succeeds. Quiet: the caller says it in its own words. */
  async function loadGenres() {
    try {
      const { data, error: refused } = await supabase.from('genres').select('id, name, line, color, voiced').eq('public', true).order('sort');
      if (refused || !data?.length) return false;
      setGenres(data.map(toGenre));
      return true;
    } catch {
      return false;
    }
  }

  // ---------- making ----------

  /** A job ended: a done one brings its reel in (with a new link: a remake keeps the reel id), a failed one says why. */
  async function finish(end: Job) {
    if (end.status === 'done') {
      if (end.reelId) links.delete(end.reelId);
      await refresh();
    } else if (end.status === 'failed') {
      const why = end.error ?? 'The reel could not be made. Try again.';
      setJob((j) => (j && j.id === end.id ? { ...j, error: plain(why) } : j)); // the making screen says it in plain words too
      fail(why);
    }
  }

  /** Follows a job that was already queued or running at launch (the app was closed while the Dell worked on it). */
  function follow(row: { id: string; kind: Job['kind']; status: Job['status']; stage: string | null; error: string | null; reel_id: string | null }) {
    if (making.current || following.current === row.id) return;
    following.current = row.id;
    const mine = uidRef.current;
    const start: Job = { id: row.id, kind: row.kind, status: row.status, stage: row.stage, sent: 0, total: 0, skipped: { cloud: 0, big: 0 }, error: row.error, reelId: row.reel_id };
    setJob(start);
    poll(start, setJob, () => uidRef.current !== mine)
      .then(finish)
      .catch(fail)
      .finally(() => {
        following.current = null;
      });
  }

  // ---------- effects ----------

  // Launch: this phone's saved state, then the session (the first auth event carries the stored one).
  useEffect(() => {
    let unsubscribe = () => {};
    AsyncStorage.getItem(KEY)
      .then((saved) => saved && setLocal({ ...fresh, ...JSON.parse(saved) }))
      .catch(() => {}) // unreadable storage: start fresh rather than crash
      .finally(() => {
        if (!configured) return setBooted(true);
        let heard = false;
        const { data } = supabase.auth.onAuthStateChange((_event, s) => {
          // Nothing awaited in here: supabase-js holds a lock while this runs.
          heard = true;
          setSession(s);
          setBooted(true);
        });
        unsubscribe = () => data.subscription.unsubscribe();
        // The first auth event waits on a network refresh when the token is old (any open after an hour away), so the
        // app opens on the stored session meanwhile; the event replaces it, and a refused token signs out then.
        AsyncStorage.getItem(supabase.auth['storageKey'])
          .then((raw) => {
            const stored = raw ? (JSON.parse(raw) as Session) : null;
            if (!heard && stored?.user?.id) {
              setSession(stored);
              setBooted(true);
            }
          })
          .catch(() => {});
      });
    loadRoll().catch(fail);
    return () => unsubscribe();
  }, []);

  useEffect(() => {
    if (booted) AsyncStorage.setItem(KEY, JSON.stringify(local)).catch(() => {});
  }, [local, booted]);

  // Sign in, sign out, another account: session -> profile (then the splash goes) -> everything else.
  useEffect(() => {
    if (!booted) return;
    uidRef.current = uid;
    forget(); // the day inbox's ledger is the last account's
    setLoaded(false);
    setHasProfile(null);
    if (!uid) {
      links.clear();
      strangers.current = {};
      appleCode.current = null;
      photosAsked.current.clear();
      setPhotos({});
      setPeople({});
      setFriendIds([]);
      setSentIds([]);
      setRequestIds([]);
      setSuggestions([]);
      setBlockedIds([]);
      setReels([]);
      setJob(null);
      setReady(true);
      return;
    }
    // Through onboarding on this phone last time: the app shows now on what was saved, and the profile and the rest
    // load side by side. Otherwise the profile decides where onboarding goes first.
    const known = local.onboarded && !!local.username;
    if (known) {
      setReady(true);
      loadRest(uid).catch(fail);
    }
    loadProfile(uid)
      .catch((e) => {
        setHasProfile((h) => h ?? false); // unreadable (offline): the username page shows, and says why if it fails too
        fail(e);
      })
      .finally(() => setReady(true))
      .then(() => (known ? undefined : loadRest(uid)))
      .catch(fail);
    scheduleWeek().catch(fail);
  }, [uid, booted]);

  // Back to the front: everything again.
  const [front, setFront] = useState(0); // times the app came back, for the day inbox below
  useEffect(() => {
    let last = AppState.currentState;
    const app = AppState.addEventListener('change', (next) => {
      if (last === 'background' && next === 'active') {
        refresh();
        setFront((f) => f + 1);
      }
      last = next;
    });
    return () => app.remove();
  }, []);

  // Photos changed (a capture, a new pick with limited access, a photo taken elsewhere): the roll again. Only once
  // access is given: registering for changes before that would put up the Photos prompt on its own.
  const canRead = access === 'all' || access === 'limited';
  useEffect(() => {
    if (!canRead) return;
    const photos = addListener(() => loadRoll().catch(fail));
    return () => photos.remove();
  }, [canRead]);

  const way: Way = local.way ?? 'server';
  // The background upload spike (dev builds with its extension, background-upload.tsx) sends photos: never in words
  // only or on phone.
  useEffect(() => {
    if (way !== 'server' && Photos.syncStatus?.()?.on) Photos.syncSet(false, false);
  }, [way]);

  // Friends see "filming today" from your day's count.
  const startOfToday = new Date().setHours(0, 0, 0, 0);
  const today = week.filter((i) => i.at >= startOfToday);
  useEffect(() => {
    if (!uid || !hasProfile) return;
    supabase
      .from('days')
      .upsert({ user_id: uid, day: isoDate(new Date()), clip_count: today.length })
      .then(({ error: refused }) => refused && __DEV__ && console.warn('days', refused.message)); // a count, not worth a banner
  }, [uid, hasProfile, today.length]);

  // What the next reel is made from: everything since your last reel, so a missed day's clips join the next one. Only
  // today's until the reels are read, so a day already made never flashes back in.
  // Dev tools (Profile > dev > Reel day): one past day's roll alone, and its reel is of that day.
  const todayIso = isoDate(new Date());
  const slots = useShotSlots();
  const devDay = DEV_TOOLS && local.devDay && local.devDay < todayIso && local.devDay >= shiftDay(todayIso, -6) ? local.devDay : undefined;
  const reelDay = devDay ?? todayIso;
  // Today's reel is the weekly (first) one, with no daily to remake instead: a remake is made from the week again.
  const remakesWeek =
    !reels.some((r) => r.userId === uid && r.day === reelDay && r.kind === 'daily') &&
    reels.some((r) => r.userId === uid && r.day === todayIso && r.kind === 'first');
  const from = devDay ? dayStart(devDay) : loaded ? dayStart(reelFrom(todayIso, reels.filter((r) => r.userId === uid))) : startOfToday;
  const until = devDay ? dayStart(devDay, 1) : Infinity;
  const stack = week.filter((i) => i.at >= from && i.at < until);
  // Added by hand from other days: always in, before the roll's own pick, 24 at most in all.
  const extra = devDay ? [] : added.filter((a) => !stack.some((i) => i.id === a.id)).slice(0, MAX_ITEMS);
  const base = pickReel(stack, reelDay);
  // The clips you got for today's three are always in, whatever the even spread would have taken.
  const shot = stack.filter((i) => slots.includes(i.id));
  const rest = base.filter((i) => !shot.includes(i));
  const room = Math.max(0, Math.min(base.length, MAX_ITEMS - extra.length) - shot.length);
  const auto = [...extra, ...shot, ...rest.slice(rest.length - Math.min(rest.length, room))];
  const items = [...stack, ...extra].sort((a, b) => a.at - b.at);
  // Chosen by hand wins over the spread: tapped in goes in first, tapped out stays out, MAX_ITEMS in all.
  const picked = [...items.filter((i) => chosen[i.id]), ...auto.filter((i) => chosen[i.id] === undefined)]
    .slice(0, MAX_ITEMS)
    .sort((a, b) => a.at - b.at);

  // PREPARE_DAY, with both yeses: today's picked items go ahead of the tap (make.ts sendDay) whenever the roll changes
  // and when the app comes back; what left the roll or was edited is dropped on the server. Not for a dev's past day, and
  // not before the reels are read: until then the stack is today's alone, and a missed day's items would be dropped. Not
  // during onboarding either (someone back on a new phone with the yes on the server), which says you see them first.
  // Best only: words only and on phone send no photo.
  const sendAhead = PREPARE_DAY && way === 'server' && !!uid && !!hasProfile && loaded && local.onboarded && !!local.prepareAt && consented(local, 'server') && !devDay;
  const rollKey = stack.map((i) => `${i.id}@${i.mod}`).join();
  useEffect(() => {
    if (sendAhead) sendDay(uid, stack, picked, startOfToday);
  }, [sendAhead, uid, rollKey, front]);

  // The first time this phone counts comments on your reels (or after a sign out), the ones already there are not new.
  useEffect(() => {
    if (loaded && local.commentsSeenAt === null) setLocal((l) => ({ ...l, commentsSeenAt: Date.now() }));
  }, [loaded, local.commentsSeenAt]);

  // ---------- the store ----------

  const { reported: _reported, blockedCards, muted: _muted, commentsSeenAt: _seenAt, ...saved } = local;
  const me: Me = { ...saved, devDay, id: uid, onboarded: saved.onboarded && !!uid };

  const user = (id: string): User | undefined => (id === uid && people[id] ? { ...people[id], clipsToday: today.length } : people[id]);
  const visible = (ids: string[]) => ids.filter((id) => !blockedIds.includes(id) && people[id]).map((id) => people[id]);

  /** Hands a Sign in with Apple code to the server. No profile yet (409 no_profile, the code unspent): kept for createProfile. */
  const keepAppleToken = (code: string) =>
    call('account/apple-code', { code }).catch((e) => {
      if ((e as Error).message === 'no_profile') appleCode.current = code;
      else fail(e);
    });

  /** Signing in accepts the terms (create_profile records the same on the server). */
  const accepted = () => setLocal((l) => ({ ...l, termsAt: new Date().toISOString() }));

  const acceptRequest = (id: string) => {
    setRequestIds((ids) => ids.filter((x) => x !== id));
    setFriendIds((ids) => [...ids, id]);
    send(supabase.rpc('respond_friend', { other: id, accept: true }), () => {
      setFriendIds((ids) => ids.filter((x) => x !== id));
      setRequestIds((ids) => [...ids, id]);
    });
  };

  const removeFromRoll = (id: string) => {
    if (added.some((i) => i.id === id)) {
      const next = added.filter((i) => i.id !== id);
      setAdded(next);
      roll.saveAdded(todayIso, next).catch(fail);
      if (!week.some((i) => i.id === id)) return;
    }
    const item = week.find((i) => i.id === id);
    if (!item) return;
    setWeek((w) => w.filter((i) => i.id !== id));
    roll.remove(item).catch((e) => {
      setWeek((w) => [...w, item].sort((a, b) => a.at - b.at));
      fail(e);
    });
  };

  const store: Store = {
    ready,
    error,
    clearError: () => setError(null),
    session,
    hasGoogle,

    signInWithApple: async () => {
      if (Platform.OS !== 'ios') return false; // Android signs in with Google only
      try {
        // Loaded here, not at the top, so Android never loads it.
        const AppleAuthentication = await import('expo-apple-authentication');
        const cred = await AppleAuthentication.signInAsync({ requestedScopes: [AppleAuthentication.AppleAuthenticationScope.EMAIL] });
        if (!cred.identityToken) throw new Error('Apple sent no sign-in token. Try again.');
        const { error: refused } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: cred.identityToken });
        if (refused) throw refused;
        accepted();
        // The server keeps Apple's refresh token, so deleting the account can revoke the sign-in, as Apple requires.
        // It lives in profile_private, so a new user's code waits for createProfile.
        if (cred.authorizationCode) keepAppleToken(cred.authorizationCode);
        return true;
      } catch (e) {
        if ((e as { code?: string }).code !== 'ERR_REQUEST_CANCELED') signInFailed(e);
        return false;
      }
    },
    signInWithGoogle: async () => {
      try {
        const { GoogleSignin, isSuccessResponse } = await googleSignin();
        // Android signs in through Google Play services: Google offers to update an old copy, and a phone without them
        // throws PLAY_SERVICES_NOT_AVAILABLE (said below).
        if (Platform.OS === 'android') await GoogleSignin.hasPlayServices({ showPlayServicesUpdateDialog: true });
        const res = await GoogleSignin.signIn();
        if (!isSuccessResponse(res)) return false; // cancelled
        if (!res.data.idToken) throw new Error('Google sent no sign-in token. Try again.');
        const { error: refused } = await supabase.auth.signInWithIdToken({ provider: 'google', token: res.data.idToken });
        if (refused) throw refused;
        accepted();
        return true;
      } catch (e) {
        if ((e as { code?: string }).code === 'PLAY_SERVICES_NOT_AVAILABLE') setError('Signing in with Google needs Google Play services on this phone.');
        else signInFailed(e);
        return false;
      }
    },
    // Play reviewers cannot use a personal Google account. This is a normal player with no extra permissions.
    reviewSignIn: Platform.OS === 'android' && !__DEV__
      ? async (password) => {
          try {
            const { error: refused } = await supabase.auth.signInWithPassword({
              email: 'rushes-play-review@example.com', password,
            });
            if (refused) throw refused;
            accepted();
            return true;
          } catch (e) {
            signInFailed(e);
            return false;
          }
        }
      : undefined,
    devSignIn: __DEV__
      ? async (email, password) => {
          const { error: refused } = await supabase.auth.signInWithPassword({ email, password });
          if (refused) fail(refused);
          else accepted();
          return !refused;
        }
      : undefined,
    signOut: async () => {
      await dropPush();
      await stopWords(); // while there is still a session to cancel it with
      const { error: refused } = await supabase.auth.signOut({ scope: 'local' });
      if (refused) return fail(refused);
      forgetGoogle(false);
      setLocal((l) => ({ ...fresh, under13Lock: l.under13Lock, tutorial: l.tutorial, onboardingPage: AGE_PAGE })); // the tutorial is once per phone
    },
    deleteAccount: async () => {
      try {
        await call('account/delete', {});
      } catch (e) {
        fail(e);
        return false;
      }
      await cancelWeek(); // no reminders for an account that is gone
      await dropAll(uid).catch(() => {}); // nor reels made on this phone
      here.clear();
      await supabase.auth.signOut({ scope: 'local' }); // the user is gone on the server; this only clears the phone
      forgetGoogle(true);
      setLocal((l) => ({ ...fresh, under13Lock: l.under13Lock }));
      return true;
    },
    setPhoto: async (uri) => {
      if (!uid) return false;
      try {
        if (uri) {
          const small = await ImageManipulator.manipulate(uri).resize({ width: 512 }).renderAsync();
          const saved = await small.saveAsync({ format: SaveFormat.JPEG, compress: 0.8 });
          const file = new File(saved.uri);
          const { url, headers } = await call<{ url: string; headers: Record<string, string> }>('media/photo-upload', { bytes: file.size });
          const res = await file.upload(url, { httpMethod: 'PUT', headers, sessionType: 'foreground' });
          if (res.status < 200 || res.status >= 300) throw new Error("Your picture didn't upload. Try again.");
          const { data: at, error: refused } = await supabase.rpc('set_photo', { has: true });
          if (refused) throw refused;
          setPhotos((p) => ({ ...p, [uid]: { url: saved.uri, at } })); // the file on the phone until the next link
        } else {
          await call('media/photo-remove', {});
          setPhotos(({ [uid]: _, ...rest }) => rest);
        }
        photosAsked.current.set(uid, Date.now());
        return true;
      } catch (e) {
        fail(e);
        return false;
      }
    },

    me,
    setMe: (patch) => {
      const server = Object.keys(patch).filter((k): k is keyof typeof COLUMNS => k in COLUMNS);
      const before = Object.fromEntries(server.map((k) => [k, local[k]]));
      setLocal((l) => ({ ...l, ...patch }));
      if (!uid || !hasProfile || !server.length) return Promise.resolve(true); // no profile yet: kept on the phone
      return send(
        supabase.from('profile_private').update(Object.fromEntries(server.map((k) => [COLUMNS[k], patch[k]]))).eq('id', uid),
        () => setLocal((l) => ({ ...l, ...before })),
      );
    },
    hasProfile,
    loaded,
    usernameAvailable: async (name) => {
      const { data, error: refused } = await supabase.rpc('username_available', { name: name.toLowerCase() });
      return refused ? null : !!data;
    },
    createProfile: async (username) => {
      if (!uid) return false;
      const { error: refused } = await supabase.rpc('create_profile', {
        username: username.toLowerCase(),
        birthday: local.birthday,
        tz: Intl.DateTimeFormat().resolvedOptions().timeZone,
      });
      // profile_exists: made already (a read that failed offline sent this page); it loads below and onboarding goes on.
      if (refused && !refused.message.includes('profile_exists')) {
        fail(refused);
        return false;
      }
      if (appleCode.current) {
        keepAppleToken(appleCode.current);
        appleCode.current = null;
      }
      await loadProfile(uid).catch(fail);
      return true;
    },
    setUsername: async (name) => {
      const next = name.trim().toLowerCase();
      const was = local.username;
      if (!uid || next === was) return null;
      setLocal((l) => ({ ...l, username: next }));
      try {
        const { error: refused } = await supabase.rpc('change_username', { name: next });
        if (refused) throw refused;
      } catch (e) {
        if (__DEV__) console.warn(e);
        setLocal((l) => ({ ...l, username: was }));
        return plain(e);
      }
      await loadProfile(uid).catch(fail); // your card too, which comments and lists show
      return null;
    },

    user,
    friends: visible(friendIds),
    requests: visible(requestIds),
    sent: sentIds,
    acceptRequest,
    ignoreRequest: (id) => {
      setRequestIds((ids) => ids.filter((x) => x !== id));
      send(supabase.rpc('respond_friend', { other: id, accept: false }), () => setRequestIds((ids) => [...ids, id]));
    },
    // Friends of friends first, then others on RUSHES (0 mutuals) to fill the list.
    suggestions: suggestions.filter((s) => !blockedIds.includes(s.id)),
    searchUsers: async (q) => {
      const text = q.trim().toLowerCase();
      if (!text) return [];
      const { data, error: refused } = await supabase.rpc('search_users', { q: text });
      if (refused) {
        fail(refused);
        return null; // not "nobody is called that"
      }
      seen(data ?? []);
      loadPhotos((data ?? []).map((u: Person) => u.id));
      return data ?? [];
    },
    nudge: async (id) => {
      try {
        return (await call<{ sent: number }>('push/nudge', { friend: id })).sent;
      } catch (e) {
        fail(e);
        return null;
      }
    },
    sendRequest: (id) => {
      if (requestIds.includes(id)) return acceptRequest(id); // they asked first
      // They stay in suggestions, marked by `sent`, so the row says Requested instead of vanishing.
      setSentIds((ids) => [...ids, id]);
      send(supabase.rpc('request_friend', { target: id }), () => setSentIds((ids) => ids.filter((x) => x !== id)));
    },
    removeFriend: (id) => {
      // A failure puts them back where they were: a friend, or a request you sent.
      const was = sentIds.includes(id) ? setSentIds : friendIds.includes(id) ? setFriendIds : null;
      setFriendIds((ids) => ids.filter((x) => x !== id));
      setSentIds((ids) => ids.filter((x) => x !== id)); // it takes back a request too
      send(supabase.rpc('remove_friend', { other: id }), () => was?.((ids) => (ids.includes(id) ? ids : [...ids, id])));
    },
    muted: local.muted,
    setMuted: (id, on) => setLocal((l) => ({ ...l, muted: [...l.muted.filter((x) => x !== id), ...(on ? [id] : [])] })),
    likers: async (reelId) => {
      const { data, error: refused } = await supabase.from('likes').select('user_id').eq('reel_id', reelId).order('created_at', { ascending: false });
      if (refused) {
        if (__DEV__) console.warn('likers', refused.message); // a line under a heading, not worth a banner
        return null;
      }
      return (data ?? []).map((l: { user_id: string }) => l.user_id).filter((u) => !blockedIds.includes(u));
    },
    commentsSeenAt: local.commentsSeenAt ?? Infinity, // not set yet: nothing is new
    seeComments: () => {
      // The newest comment's time too, in case this phone's clock is behind the server's.
      const newest = reels.reduce((t, r) => (r.userId === uid ? r.comments.reduce((u, c) => Math.max(u, c.at), t) : t), Date.now());
      setLocal((l) => ({ ...l, commentsSeenAt: newest }));
    },
    blocked: blockedIds.map(
      (id) => people[id] ?? { id, username: blockedCards[id]?.username ?? 'someone', color: blockedCards[id]?.color ?? defaultChannel, streak: 0, clipsToday: 0, shotsToday: 0, points: 0, house: false },
    ),
    block: (id) => {
      if (!uid || blockedIds.includes(id)) return;
      const u = people[id] ?? strangers.current[id];
      if (u) setLocal((l) => ({ ...l, blockedCards: { ...l.blockedCards, [id]: { username: u.username, color: u.color } } }));
      // The server ends a friendship or request with them too (unfriend_on_block), so unblocking does not bring it back.
      const drop = (ids: string[]) => ids.filter((x) => x !== id);
      const back = (was: string[]) => (ids: string[]) => (was.includes(id) && !ids.includes(id) ? [...ids, id] : ids);
      const [f, r, s] = [friendIds, requestIds, sentIds];
      setBlockedIds((ids) => [...ids, id]);
      setFriendIds(drop);
      setRequestIds(drop);
      setSentIds(drop);
      send(supabase.from('blocks').insert({ blocker: uid, blocked: id }), () => {
        setBlockedIds(drop);
        setFriendIds(back(f));
        setRequestIds(back(r));
        setSentIds(back(s));
      });
    },
    unblock: (id) => {
      if (!uid) return;
      setBlockedIds((ids) => ids.filter((x) => x !== id));
      send(supabase.from('blocks').delete().eq('blocker', uid).eq('blocked', id), () => setBlockedIds((ids) => [...ids, id]));
    },
    report: ({ userId, reelId, commentId, reason }) => {
      // Hidden for you whatever the server says: you asked not to see it. Kept to the last 200 ids.
      const gone = [reelId, commentId].filter((x): x is string => !!x);
      setLocal((l) => ({ ...l, reported: [...l.reported, ...gone].slice(-200) }));
      send(supabase.rpc('report', { target_user: userId, reel_id: reelId ?? null, comment_id: commentId ?? null, reason }));
    },

    genres,
    genre: (id) => genres.find((g) => g.id === id) ?? toGenre({ id }),
    roll: {
      items,
      picked,
      day: reelDay,
      days: new Set(stack.map((i) => isoDate(new Date(i.at)))).size, // added ones are not a missed day
      weekCount: week.length,
      access,
      askAccess: async () => {
        const a = await roll.askAccess();
        await loadRoll().catch(fail);
        return a;
      },
      // Android's picker changes no library for the listener below to hear: the roll is loaded again here.
      pickMore: () => roll.pickMore().then(() => (Platform.OS === 'android' ? loadRoll() : undefined)).catch(fail),
      removeFromRoll,
      choose: (id, inReel) => {
        const next = { ...chosen, [id]: inReel };
        setChosen(next);
        roll.saveChosen(todayIso, next).catch(fail);
      },
      // Photos' own change listener may reload the roll before the reel is marked left out: so once more after.
      saveReel: (uri) => roll.saveReel(uri).then(() => void loadRoll().catch(fail)),
      first,
      leaveOutOfFirst: (id) => {
        leftOut.current.add(id);
        setFirst((p) => {
          if (!p) return p;
          const kept = p.filter((i) => i.id !== id);
          if (kept.length >= DAY_ITEMS) return kept;
          const rest = week.filter((i) => !leftOut.current.has(i.id) && !kept.some((k) => k.id === i.id));
          return [...kept, ...bestOf(rest, 1)].sort((a, b) => a.at - b.at);
        });
      },
      restoreFirst: (items) => {
        items.forEach((i) => leftOut.current.delete(i.id));
        setFirst(items);
      },
      addToFirst: async () => {
        try {
          const got = await roll.pickFromRoll();
          if (!got?.length) return 0;
          const now = first ?? [];
          const fresh = got.filter((g) => !now.some((i) => i.id === g.id));
          fresh.forEach((g) => leftOut.current.delete(g.id));
          const next = [...now, ...fresh].slice(0, MAX_ITEMS).sort((a, b) => a.at - b.at);
          setFirst(next);
          return next.length - now.length;
        } catch (e) {
          fail(e);
          return 0;
        }
      },
    },
    clips: [...today, ...extra],
    addFromRoll: async () => {
      try {
        const got = await roll.pickFromRoll();
        if (!got) return null;
        // Picked, but none readable: Photos is off, or Limited without these.
        if (!got.length) throw new Error("RUSHES can't open those. Let it see your photos in Settings.");
        const fresh = got.filter((g) => !added.some((a) => a.id === g.id) && !stack.some((i) => i.id === g.id));
        const next = [...added, ...fresh];
        setAdded(next);
        await roll.saveAdded(todayIso, next);
        return fresh.length;
      } catch (e) {
        fail(e);
        return false;
      }
    },
    addClip: ({ uri }) => roll.save(uri).then(loadRoll).catch(fail),
    removeClip: removeFromRoll,

    job,
    remakesWeek,
    makeReel: async (kind, genre, keep = false) => {
      if (!uid || making.current) return; // one at a time
      // A way this build or phone can't make (saved by another build, say) fails here, and never goes to best instead:
      // that would send the photos the user chose to keep.
      const cannot = whyNot(way);
      if (cannot) {
        const error = `${capital(cannot)}. Pick where it's made in Profile.`;
        setJob({ id: null, kind, status: 'failed', stage: null, sent: 0, total: 0, skipped: { cloud: 0, big: 0 }, error, noRetry: true, reelId: null });
        return fail(error);
      }
      making.current = true;
      const mine = uid;
      const stopped = () => uidRef.current !== mine;
      try {
        const style = reelGenre(me.style, genres.map((g) => g.id)); // a saved style that went private: 'auto', not bad_genre
        const reviewed = kind === 'first' && !!first?.length;
        // A remake of the weekly (first) reel, with no daily one that day to remake instead, is made from the week again.
        const weekly = kind === 'first' || (kind === 'remake' && remakesWeek);
        const items = kind === 'first' ? (reviewed ? first! : week) : weekly ? week : picked;
        const day = weekly ? todayIso : reelDay;
        // On the phone, the job shows at once: the week's best is picked first (below), and the making screen leaves a
        // screen with no job.
        if (way !== 'server') {
          setJob({ id: null, kind, status: 'uploading', stage: null, sent: 0, total: 0, skipped: { cloud: 0, big: 0, failed: 0 }, error: null, reelId: null, local: true });
        }
        // On the phone, called before anything is awaited (it takes what the style screen got ready), except for the
        // week's best, which the style screen does not get ready: those are picked by the phone's judge alone.
        const end = way === 'server'
          ? await make(kind, genre ?? style, items, day, setJob, stopped, keep, reviewed, weekly)
          : await makeLocal({
              way, kind, genre: localGenre(genre ?? style), day, owner: me.username, uid,
              items: weekly && !reviewed ? await judge(items).then(() => bestOf(items, DAY_ITEMS)) : items,
            }, setJob, stopped);
        await finish(end);
      } catch (e) {
        setJob((j) => j && { ...j, status: 'failed', error: plain(e) });
        fail(e);
      } finally {
        making.current = false;
      }
    },
    devMake: (run) => {
      if (making.current || following.current) return false; // a real reel is on its way: leave it be
      devTimers.current.forEach(clearTimeout);
      // Only ever the dev job: a real make started since has its own id (null at first) and is left alone.
      const dev = (patch: Partial<Job>) => setJob((j) => (j?.id === 'dev' ? { ...j, ...patch } : j));
      // reelId stays null, so the end fetches nothing.
      setJob({ id: 'dev', kind: 'daily', status: 'uploading', stage: null, sent: 0, total: 5, skipped: { cloud: 0, big: 0 }, error: null, reelId: null, expectMs: 40_000 });
      devTimers.current = devScript(run).map(([at, patch]) => setTimeout(() => dev(patch), at));
      return true;
    },
    postReel: async (id, sent) => {
      // Made on this phone: the finished reel goes up first, and it is posted only once it all went.
      if (reels.find((r) => r.id === id)?.local) {
        try {
          const files = here.get(id);
          if (!files) throw new Error("This reel's video isn't on this phone.");
          await sendReel(id, files);
        } catch (e) {
          fail(e);
          return false;
        }
        updateReel(id, (r) => ({ ...r, local: false }));
      }
      sent?.();
      const at = Date.now();
      updateReel(id, (r) => ({ ...r, postedAt: at }));
      return send(supabase.from('reels').update({ posted_at: new Date(at).toISOString() }).eq('id', id), () => updateReel(id, (r) => ({ ...r, postedAt: null })));
    },
    unpostReel: (id) => {
      const was = reels.find((r) => r.id === id)?.postedAt ?? null;
      updateReel(id, (r) => ({ ...r, postedAt: null }));
      return send(supabase.from('reels').update({ posted_at: null }).eq('id', id), () => updateReel(id, (r) => ({ ...r, postedAt: was })));
    },
    deleteReel: async (id) => {
      const was = reels.find((r) => r.id === id);
      try {
        await call('media/reel-delete', { reel_id: id }); // the video and poster first, then the row
      } catch (e) {
        fail(e);
        return false;
      }
      links.delete(id);
      if (uid) dropFiles(uid, id);
      here.delete(id);
      setReels((rs) => rs.filter((r) => r.id !== id));
      // The job that made it would otherwise keep Home and the reel screen waiting for it to arrive.
      setJob((j) => (j?.reelId === id ? null : j));
      // create_job still counts the day's done job: Home says so instead of offering a make it would refuse. A reel made
      // on phone had no job: another can be made.
      if (was?.kind === 'daily' && was.way !== 'phone') setLocal((l) => ({ ...l, spentDay: was.day }));
      return true;
    },
    setCaption: (id, text) => {
      const title = Array.from(text.replace(/\s+/g, ' ').trim()).slice(0, CAPTION_MAX).join('').trim() || null; // Array.from keeps emoji whole
      const was = reels.find((r) => r.id === id)?.title ?? null;
      if (title === was) return Promise.resolve(true);
      updateReel(id, (r) => ({ ...r, title }));
      return send(supabase.from('reels').update({ title }).eq('id', id), () => updateReel(id, (r) => ({ ...r, title: was })));
    },
    markSeen: (reelId) => {
      const key = `${uid}:${reelId}`;
      if (!uid || viewed.has(key)) return;
      viewed.add(key);
      // A count for the reel's author, never worth a banner (and a server without reel_views just says no).
      supabase
        .from('reel_views')
        .upsert({ reel_id: reelId, user_id: uid }, { onConflict: 'reel_id,user_id', ignoreDuplicates: true })
        .then(({ error: refused }) => refused && __DEV__ && console.warn('reel_views', refused.message));
    },
    reloadReel: (id) => {
      links.delete(id);
      setError(null); // this is the retry: the reel says how it went
      return refresh();
    },
    toggleLike: (reelId) => {
      const r = reels.find((x) => x.id === reelId);
      if (!r || !uid) return;
      const on = !r.likedByMe;
      const set = (liked: boolean) => updateReel(reelId, (x) => (x.likedByMe === liked ? x : { ...x, likedByMe: liked, likes: x.likes + (liked ? 1 : -1) }));
      set(on);
      send(
        on ? supabase.from('likes').insert({ reel_id: reelId, user_id: uid }) : supabase.from('likes').delete().eq('reel_id', reelId).eq('user_id', uid),
        () => set(!on),
      );
    },
    addComment: (reelId, text) => {
      // Spaces collapse; line breaks stay, with one empty line at most between two.
      const tidy = text.replace(/[^\S\n]+/g, ' ').replace(/ ?\n ?/g, '\n').replace(/\n{3,}/g, '\n\n');
      const clean = Array.from(tidy.trim()).slice(0, COMMENT_MAX).join('').trim(); // Array.from keeps emoji whole
      if (!clean || !uid) return false;
      // The key stays when the server's id comes back, so the row is not drawn (and animated in) a second time.
      const at = Date.now();
      const draft: Comment = { id: `draft-${at}`, key: `draft-${at}`, userId: uid, text: clean, at };
      updateReel(reelId, (r) => ({ ...r, comments: [...r.comments, draft] }));
      const write = supabase.from('comments').insert({ reel_id: reelId, user_id: uid, text: clean }).select('id').single();
      send(
        Promise.resolve(write).then((res) => {
          if (res.data) updateReel(reelId, (r) => ({ ...r, comments: r.comments.map((c) => (c.id === draft.id ? { ...c, id: res.data.id } : c)) }));
          return res;
        }),
        () => updateReel(reelId, (r) => ({ ...r, comments: r.comments.filter((c) => c.id !== draft.id) })),
      );
      return true;
    },
    deleteComment: (reelId, id) => {
      const gone = reels.find((r) => r.id === reelId)?.comments.find((c) => c.id === id);
      if (!uid || !gone || id.startsWith('draft-')) return; // a draft has no row to delete yet
      updateReel(reelId, (r) => ({ ...r, comments: r.comments.filter((c) => c.id !== id) }));
      // A delete the policies turn down is no error, only no rows: that is a refusal too.
      const write = supabase.from('comments').delete().eq('id', id).select('id');
      send(
        Promise.resolve(write).then((res) => (res.error || res.data?.length ? res : { error: new Error("You can't delete that comment.") })),
        () => updateReel(reelId, (r) => (r.comments.some((c) => c.id === id) ? r : { ...r, comments: [...r.comments, gone].sort((a, b) => a.at - b.at) })),
      );
    },
    loadUser: async (id) => {
      const { data, error: refused } = await supabase.from('profile_cards').select('*').eq('id', id).maybeSingle();
      if (refused) {
        fail(refused);
        return false;
      }
      if (data) {
        addPeople([toUser(data)]);
        loadPhotos([id]);
      }
      return !!data;
    },
    refresh,
    loadGenres,
  };

  return (
    <StoreContext.Provider value={store}>
      <PhotosContext.Provider value={photos}>
        <ReelsProvider all={reels} blockedIds={blockedIds} reported={local.reported} muted={local.muted}>{children}</ReelsProvider>
      </PhotosContext.Provider>
    </StoreContext.Provider>
  );
}

// A component of its own, so that nothing in the store above is worked out again when a reel changes: a like then
// leaves `useStore()` untouched and reaches only what calls `useReels()`.
function ReelsProvider({ all, blockedIds, reported, muted, children }: { all: Reel[]; blockedIds: string[]; reported: string[]; muted: string[]; children: ReactNode }) {
  const hide = (id: string) => blockedIds.includes(id) || reported.includes(id);
  const reels =
    blockedIds.length || reported.length
      ? all.filter((r) => !hide(r.userId) && !hide(r.id)).map((r) => ({ ...r, comments: r.comments.filter((c) => !hide(c.userId) && !hide(c.id)) }))
      : all;
  const unmuted = muted.length ? reels.filter((r) => !muted.includes(r.userId)) : reels;
  return (
    <WithMutedContext.Provider value={reels}>
      <ReelsContext.Provider value={unmuted}>{children}</ReelsContext.Provider>
    </WithMutedContext.Provider>
  );
}

/** Someone's profile picture, or undefined (no picture, not loaded yet, or blocked either way). */
export const usePhoto = (id: string): Photo | undefined => useContext(PhotosContext)[id];

/** Your reels and friends' posted ones, newest day first, without blocked users' or reported ones, and without muted
 * friends' unless `withMuted` (their page, and screens that find a reel by id). */
export const useReels = (withMuted = false) => useContext(withMuted ? WithMutedContext : ReelsContext);

export function useStore(): Store {
  const store = useContext(StoreContext);
  if (!store) throw new Error('useStore must be used inside <StoreProvider>');
  return store;
}
