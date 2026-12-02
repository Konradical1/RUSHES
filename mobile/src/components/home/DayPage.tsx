import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { useEffect, useState, type ReactNode } from 'react';
import {
  AccessibilityInfo, ActionSheetIOS, Alert, Linking, Modal, Pressable, ScrollView, StyleSheet, useWindowDimensions, View,
} from 'react-native';
import Animated, {
  interpolate, LayoutAnimationConfig, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming,
} from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Caps, Glow, Grain, Poster, Shade, Streak, StyleTag } from '@/components/film';
import { Wordmark } from '@/components/brand';
import { Action, shareReel, type Insets } from '@/components/home/ReelPage';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, clockNow, Countdown, Press, setDevClock, Text, useNow } from '@/components/ui';
import { CONSENT, reelTime, useReels, useStore } from '@/data/store';
import type { Job, Reel, RollItem } from '@/data/types';
import { land, pop, stamp, tap } from '@/lib/feedback';
import { MAX_ITEMS } from '@/lib/make';
import { isoDate, pickItems } from '@/lib/rules';
import { defaultChannel, DISPLAY_MAX_SCALE, FIXED_MAX_SCALE, motion, OnVideo, radius, space, type, useTheme, videoChrome } from '@/theme';

type Props = {
  height: number;
  insets: Insets;
  near: boolean;
  active: boolean;
  muted: boolean;
  onToggleMute: () => void;
  friendsBelow: boolean;
};

const MAKING: Job['status'][] = ['uploading', 'queued', 'running'];

/** Your reel of today (the daily one), and whether a reel is being made. Home reads it too, for the status bar. */
export function useDay() {
  const { me, job } = useStore();
  const reels = useReels();
  const today = isoDate(new Date());
  useEffect(() => setDevClock(me.devHome ? DEV_CLOCK[me.devHome] : null), [me.devHome]);
  const reel = me.devHome ? undefined : reels.find((r) => r.userId === me.id && r.day === today && r.kind === 'daily');
  // A finished job whose reel the store is still fetching counts as making, so the make button doesn't flash back.
  const making = !!job && (MAKING.includes(job.status) || (job.status === 'done' && !!job.reelId && !reels.some((r) => r.id === job.reelId)));
  return { reel, making };
}

// Dev tools (Profile > dev > Home shows): the time of day each choice moves the clock to, in minutes.
const DEV_CLOCK = { countdown: 15 * 60, hour: 20 * 60 + 40, ready: 21 * 60 + 30 };

/** Page 1 of Home: your day (the roll, the countdown, Make my reel), the reel being made, or your reel once it exists. */
export function DayPage(props: Props) {
  const { reel, making } = useDay();
  return reel && !making ? <MyReel reel={reel} {...props} /> : <Day {...props} making={making} />;
}

// ---------- your day ----------

const TOP = 56;
const BUTTON = 56;
type Clock = { to: number; hour: boolean }; // the 9 pm being counted to, and whether it is under an hour away
const clockOf = (now: number): Clock => {
  const to = reelTime(now);
  // Rounded the way formatCountdown rounds, so the page changes mode on the tick the hours group leaves the text.
  return { to, hour: Math.ceil((to - now) / 1000) < 3600 };
};
/** Before 9 pm: the 9 pm being counted to is today's. */
const isEarly = (to: number) => new Date(to).getDate() === new Date(clockNow()).getDate();

/**
 * The countdown, glowing, over today's poster: today's photos and videos as a fanned stack with the newest in front,
 * then Make my reel. While a reel is being made, the countdown and the button give way to how far it has got. Every
 * height here is worked out from the window, so the page fits an iPhone SE and the stack grows with a taller phone.
 */
function Day({ height, insets, friendsBelow, making }: Props & { making: boolean }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { roll } = useStore();
  const reduced = useReducedMotion();
  // Told by the Hero, which ticks; this page re-renders only when one of the two changes.
  const [clock, setClock] = useState(() => clockOf(clockNow()));
  const [reviewing, setReviewing] = useState(false);

  const scale = Math.min(fontScale, FIXED_MAX_SCALE);
  const inner = width - 2 * space.side;
  const label = type.subhead.lineHeight * scale + space.xs;
  // The digits fill the width, so they are taller once the hours are gone. The page is laid out for the day; in the
  // last hour the digits grow down over the top of the stack's box and the stack gives way (see Stack).
  const digits = Countdown.height(inner / Countdown.width('00:00:00', 1));
  const squeeze = clock.hour && !making ? Countdown.height(inner / Countdown.width('00:00', 1)) - digits : 0;
  const cast = Math.max(44, 2 * type.subhead.lineHeight * scale);
  const stack = height - insets.top - TOP - label - digits - cast - BUTTON - insets.bottom - 5 * space.l;
  const glow = width * 1.5;
  const early = isEarly(clock.to);

  return (
    <View style={[s.page, { height, backgroundColor: colors.bg, paddingTop: insets.top }]}>
      {/* Behind everything, centred on the digits. In the last hour it breathes. */}
      <Animated.View
        pointerEvents="none"
        style={[s.glow, { left: (width - glow) / 2, top: insets.top + TOP + space.l + label + digits / 2 - glow / 2 }, clock.hour && !making && !reduced && breathe]}
      >
        <Glow size={glow} />
      </Animated.View>
      <TopBar />
      {making ? <Making height={label + digits} /> : <Hero width={inner} height={label + digits} onClock={setClock} />}
      <Stack box={stack} squeeze={squeeze} early={early} />
      {making ? <MakingNote height={cast} /> : <Friends height={cast} friendsBelow={friendsBelow} />}
      <View style={s.action}>
        {making ? (
          <Button title="Making your reel" onPress={() => {}} disabled />
        ) : roll.access === 'none' ? (
          <Button title="Open Settings" onPress={() => Linking.openSettings()} accessibilityHint="Lets RUSHES see your photos" />
        ) : roll.access === 'undetermined' ? (
          <Button title="Allow photos" onPress={roll.askAccess} accessibilityHint="Lets RUSHES see today's photos and videos" />
        ) : roll.access === 'limited' && !roll.items.length ? (
          // With limited access nothing new shows up until it is picked, so an empty day needs the picker, not the camera.
          <Button title="Pick today's photos" onPress={roll.pickMore} />
        ) : (
          <Button
            title={early ? 'Make it early' : 'Make my reel'}
            onPress={() => setReviewing(true)}
            disabled={!roll.items.length}
            accessibilityHint="Shows what goes into it first"
          />
        )}
      </View>
      <Grain />
      <Review open={reviewing} onClose={() => setReviewing(false)} />
    </View>
  );
}

// CSS, because nothing drives it: four seconds out, four back, for as long as the last hour lasts.
const breathe = {
  animationName: { from: { opacity: 0.7, transform: [{ scale: 0.94 }] }, to: { opacity: 1, transform: [{ scale: 1.1 }] } },
  animationDuration: 4000,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;

/** The wordmark (or, over your reel, what it is), the streak, and your avatar, which opens Profile. */
function TopBar({ words }: { words?: string[] }) {
  const { me, user } = useStore();
  // Your card arrives with your profile; until then your name and the default colour stand in.
  const you = user(me.id) ?? { username: me.username, color: defaultChannel, streak: 0 };
  return (
    <View style={s.top}>
      {words ? <BigWords words={words} variant="displaySmall" /> : <Wordmark width={124} launch />}
      <View style={s.topRight}>
        {you.streak > 0 && <Streak days={you.streak} />}
        <Press onPress={() => router.push('/profile')} accessibilityLabel="Profile" style={s.hit}>
          <Avatar user={you} size={36} />
        </Press>
      </View>
    </View>
  );
}

// When the hours group goes (or comes back) the digits change size. The new ones start at the old size and grow.
const RESIZE = { duration: motion.screenMs, easing: motion.ease };
const HOUR_TO_DAY = Countdown.width('00:00', 1) / Countdown.width('00:00:00', 1);
function grow() {
  'worklet';
  return { initialValues: { transform: [{ scale: HOUR_TO_DAY }] }, animations: { transform: [{ scale: withTiming(1, RESIZE) }] } };
}
function shrink() {
  'worklet';
  return { initialValues: { transform: [{ scale: 1 / HOUR_TO_DAY }] }, animations: { transform: [{ scale: withTiming(1, RESIZE) }] } };
}

/** The small line and the countdown to 9 pm. The one part of the page that follows the clock. */
function Hero({ width, height, onClock }: { width: number; height: number; onClock: (clock: Clock) => void }) {
  const now = useNow();
  const { roll } = useStore();
  const { to, hour } = clockOf(now);
  useEffect(() => onClock({ to, hour }), [to, hour]);

  return (
    // As tall as the day's digits: the last hour's bigger ones hang out of the bottom of it, over the stack's box.
    <View style={[s.hero, { height }]}>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {new Date(to).getDate() === new Date(now).getDate() ? 'your reel in' : roll.items.length ? "tonight's is ready. tomorrow's in" : "tomorrow's reel in"}
      </Text>
      <LayoutAnimationConfig skipEntering>
        <Animated.View key={hour ? 'hour' : 'day'} entering={hour ? grow : shrink} style={s.digits}>
          {/* The old digits leave with their view, at once: the seconds digit must not roll out on its own. */}
          <LayoutAnimationConfig skipExiting>
            <Countdown to={to} width={width} />
          </LayoutAnimationConfig>
        </Animated.View>
      </LayoutAnimationConfig>
    </View>
  );
}

// What the Dell is doing, in plain words. The worker's stages: download, ingest, the engine's (describe to render),
// then upload. An unknown one (a new engine step) reads as "working on it."
const STAGES: Record<string, string> = {
  download: 'looking at your day.', ingest: 'looking at your day.', describe: 'looking at your day.',
  story: 'writing it.', voice: 'recording the voice.', cut: 'cutting it together.', render: 'cutting it together.', upload: 'almost there.',
};
function stageWords(job: Job | null) {
  if (job?.status === 'uploading') return job.total ? `sending ${job.sent} of ${job.total}.` : 'getting your clips.';
  if (job?.status === 'queued') return 'waiting its turn.';
  if (job?.status === 'done') return 'almost there.';
  return STAGES[job?.stage ?? ''] ?? 'working on it.';
}

/** In the countdown's place while a reel is being made: how far it has got. */
function Making({ height }: { height: number }) {
  const { job } = useStore();
  const words = stageWords(job);
  useEffect(() => AccessibilityInfo.announceForAccessibility(`Making your reel: ${words}`), [words]);
  return (
    <View style={[s.hero, { height }]}>
      <Text variant="subhead" color="textMuted" maxFontSizeMultiplier={FIXED_MAX_SCALE}>making your reel</Text>
      <BigWords words={words.split(' ')} variant="displaySmall" />
    </View>
  );
}

/** Under the stack while a reel is being made: whether you can leave, and what was left out and why. */
function MakingNote({ height }: { height: number }) {
  const { job } = useStore();
  const { cloud, big } = job?.skipped ?? { cloud: 0, big: 0 };
  const why = [cloud && `${cloud} only in iCloud`, big && `${big} too big`].filter(Boolean).join(', ');
  return (
    <View style={[s.cast, { height }]}>
      <View style={s.grow}>
        <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {/* Uploads stop with the app; once queued the Dell works on it whether the app is open or not. */}
          {job?.status === 'uploading' ? 'keep RUSHES open while your clips send.' : 'this takes a few minutes. you can leave the app.'}
        </Text>
        {!!why && (
          <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {`${cloud + big} left out: ${why}.`}
          </Text>
        )}
      </View>
    </View>
  );
}

// Where a poster sits by depth in the stack: 0 is the front, -1 is a new clip on its way in. x is in poster widths.
const DEPTH = [-1, 0, 1, 2, 3];
const FAN_X = [0, 0, -0.3, 0.33, -0.54];
const FAN_TILT = [-6, 1.5, -5, 6, -7];
const FAN_SCALE = [1.14, 1, 0.94, 0.9, 0.86];
const LAND = motion.object;
// In the last hour the stack moves down and shrinks by what the bigger digits take, with its bottom edge staying put.
const giveWay = { transitionProperty: 'transform', transitionTimingFunction: motion.easeCss } as const;

/** Today's poster: the four newest photos and videos fanned out, the newest in front with the day and the count, and the camera button. */
function Stack({ box, squeeze, early }: { box: number; squeeze: number; early: boolean }) {
  const { width } = useWindowDimensions();
  const { me, roll } = useStore();
  const clips = roll.items;
  const reels = useReels();
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  // What is shown trails the store while Home is out of sight, so a clip shot in the camera lands when you are back to see it.
  const [shown, setShown] = useState(clips);
  const [old] = useState(() => new Set(clips.map((c) => c.id))); // here from the start: these make no entrance
  useEffect(() => {
    if (!focused || clips === shown) return;
    if (clips.length > shown.length) land();
    setShown(clips);
  }, [focused, clips]);

  const h = Math.min(box - 2 * space.m, (width * 0.7 * 16) / 9);
  const w = (h * 9) / 16;
  const left = (width - w) / 2;
  const top = (box - h) / 2;
  const front = shown.slice(-4).reverse();
  const today = isoDate(new Date());
  const past = reels.filter((r) => r.userId === me.id && r.day !== today && r.posterUrl).slice(0, 2);
  const waiting =
    roll.access === 'none' ? "RUSHES can't see your photos.\nturn it on in Settings."
    : roll.access === 'undetermined' ? "your reel is made from\ntoday's photos and videos."
    : "your day starts here.\nfilm what you're doing.";

  return (
    <Animated.View
      style={[
        s.stack,
        giveWay,
        { height: box, transform: [{ translateY: squeeze / 2 }, { scale: 1 - squeeze / box }], transitionDuration: reduced ? 0 : motion.screenMs },
      ]}
    >
      {front.map((clip, depth) => (
        <Card key={clip.id} clip={clip} depth={depth} enter={!old.has(clip.id)} w={w} style={{ left, top }}>
          {depth === 0 && <Printed w={w} count={shown.length} early={early} />}
        </Card>
      ))}
      {/* Nothing yet today: the poster is printed and waiting for its picture, on top of your last two reels. */}
      {front.length === 0 &&
        past.map((r, i) => (
          <Poster
            key={r.id}
            source={r.posterUrl}
            style={[s.card, s.past, { left, top, width: w, transform: [{ translateX: FAN_X[i + 2] * w }, { rotate: `${reduced ? 0 : FAN_TILT[i + 2]}deg` }, { scale: FAN_SCALE[i + 2] }] }]}
          />
        ))}
      {front.length === 0 && (
        <Poster tilt={1.5} style={[s.card, { left, top, width: w }]}>
          <Glow size={w * 2.2} style={s.art} />
          <Text variant="subhead" style={s.waiting} maxFontSizeMultiplier={1}>{waiting}</Text>
          <Printed w={w} count={0} early={early} />
        </Poster>
      )}
      <Press
        onPress={() => router.navigate('/camera')}
        accessibilityLabel="Open camera"
        accessibilityHint="Film something for today's reel"
        style={[s.add, { left: left + w - 38, top: top + h - 56 - h * 0.06 }]}
      >
        <SymbolView name="plus" size={26} weight="bold" tintColor={videoChrome.onAccent} />
      </Press>
    </Animated.View>
  );
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

/** One photo or video in the stack. It springs to wherever its depth puts it, so a new one pushes the others back. */
function Card({ clip, depth, enter, w, style, children }: { clip: RollItem; depth: number; enter: boolean; w: number; style: { left: number; top: number }; children: ReactNode }) {
  const reduced = useReducedMotion();
  const video = clip.kind === 'video';
  const frame = useFirstFrame(video ? clip.uri : null);
  const at = useSharedValue(enter ? -1 : depth);
  useEffect(() => {
    at.set(withSpring(depth, LAND));
  }, [at, depth]);
  const placed = useAnimatedStyle(() => ({
    opacity: interpolate(at.get(), [-1, -0.7], [0, 1], 'clamp'),
    transform: [
      { translateX: interpolate(at.get(), DEPTH, FAN_X) * w },
      { translateY: interpolate(at.get(), [-1, 0], [w * 0.4, 0], 'clamp') },
      { rotate: `${reduced ? 0 : interpolate(at.get(), DEPTH, FAN_TILT)}deg` },
      { scale: interpolate(at.get(), DEPTH, FAN_SCALE) },
    ],
  }));
  return (
    // Drawn once into a bitmap with a clear margin, so the tilted edges come out smooth and a moving card costs nothing.
    <Animated.View shouldRasterizeIOS style={[s.card, s.margin, style, { zIndex: 4 - depth }, placed]}>
      <Poster style={{ width: w }} accessibilityLabel={`${depth === 0 ? 'Newest today: ' : ''}${video ? 'video' : 'photo'}, ${timeOf(clip.at)}`}>
        <Image source={video ? (frame ?? null) : clip.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
        {children}
      </Poster>
    </Animated.View>
  );
}

/** What is printed on the front poster: when the reel is ready, the day as the title, and how many so far. */
function Printed({ w, count, early }: { w: number; count: number; early: boolean }) {
  const day = new Date().toLocaleDateString(undefined, { weekday: 'long' }).toLowerCase();
  const { fontScale } = useWindowDimensions();
  const pad = Math.round(w * 0.07);
  // As big as the poster allows, and a long day ("wednesday.") still fits on one line at any text size: the
  // title grows with Dynamic Type up to DISPLAY_MAX_SCALE, so it is set that much smaller to start with.
  const title = Math.min(w * 0.21, (w - 2 * pad) / (0.57 * (day.length + 0.6))) / Math.min(fontScale, DISPLAY_MAX_SCALE);
  return (
    <>
      <Shade from="top" height="20%" />
      <Shade />
      <View style={[s.topLine, { top: pad }]}>
        <Caps size={15} color="bulb">{early ? 'ready at 9' : 'ready to make'}</Caps>
      </View>
      <View style={[s.printed, { left: pad, right: pad, bottom: pad }]}>
        <BigWords words={[`${day}.`]} size={title} />
        {/* Clear of the camera button, which sits on the poster's bottom right corner. */}
        <Caps size={15} numberOfLines={2} maxFontSizeMultiplier={1} style={s.credits}>
          {count === 0 ? 'no clips yet' : `${count} ${count === 1 ? 'clip' : 'clips'} so far`}
        </Caps>
      </View>
    </>
  );
}

/** "maya", "maya and jun", "maya, jun and 3 more". */
const names = (list: string[]) => (list.length > 2 ? `${list[0]}, ${list[1]} and ${list.length - 2} more` : list.join(' and '));

/** Who else is filming today, and where friends' reels are. Opens Friends. */
function Friends({ height, friendsBelow }: { height: number; friendsBelow: boolean }) {
  const { colors } = useTheme();
  const { friends } = useStore();
  const filming = friends.filter((f) => f.clipsToday > 0);
  const line =
    filming.length ? `${names(filming.map((f) => f.username))} ${filming.length === 1 ? 'is' : 'are'} filming today.`
    : friends.length ? "your friends haven't filmed yet today."
    : 'add friends to see their days here.';
  const below = friendsBelow ? "friends' reels below" : friends.length ? 'no reels from friends yet.' : null;
  // The first line shrinks to fit a small phone at large text sizes. The second is shrunk as far (cap height against
  // cap height), so it never outweighs the first. iOS can't shrink two lines of one text together: it never counts
  // a line after a line break as cut off.
  const [firstCap, setFirstCap] = useState(1);
  const [secondCap, setSecondCap] = useState(1);
  return (
    <Press
      onPress={() => router.navigate('/friends')}
      accessibilityLabel={friendsBelow ? `${line} Swipe up for friends' reels.` : [line, below].filter(Boolean).join(' ')}
      accessibilityHint="Opens Friends"
      style={[s.cast, { height }]}
    >
      <View style={s.faces}>
        {filming.slice(0, 3).map((f, i) => (
          <View key={f.id} style={[s.face, i > 0 && s.overlap, { borderColor: colors.bg }]}>
            <Avatar user={f} size={28} />
          </View>
        ))}
      </View>
      <View style={s.grow}>
        <Text
          variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}
          onTextLayout={(e) => setFirstCap(e.nativeEvent.lines[0]?.capHeight || 1)}
        >
          {line}
        </Text>
        {below && (
          <Text
            variant="subhead" color="textMuted" numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}
            onTextLayout={(e) => setSecondCap(e.nativeEvent.lines[0]?.capHeight || 1)}
            style={[s.follow, { transform: [{ scale: Math.min(1, firstCap / secondCap) }] }]}
          >
            {below}
          </Text>
        )}
      </View>
    </Press>
  );
}

// ---------- the review sheet ----------

/**
 * Before anything uploads: what goes into the reel (up to MAX_ITEMS, picked the way make.ts picks them), each one
 * removable, and how many were left out and why. Make it closes the sheet and starts the make.
 */
function Review({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { roll, makeReel, me, setMe } = useStore();
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { bottom } = useSafeAreaInsets();
  const picked = pickItems(roll.items, MAX_ITEMS);
  const over = roll.items.length - picked.length;
  const w = (width - 2 * space.side - 2 * space.s) / 3;
  const make = () => {
    onClose();
    makeReel('daily');
  };
  // Consent skipped in onboarding is asked for here, in the same words, before anything leaves the phone.
  const ask = () =>
    Alert.alert('One thing first', CONSENT, [
      { text: 'Not now', style: 'cancel' },
      { text: 'I agree', onPress: async () => (await setMe({ aiConsentAt: new Date().toISOString() })) && make() },
    ]);
  return (
    <Modal visible={open} animationType="slide" presentationStyle="pageSheet" allowSwipeDismissal onRequestClose={onClose}>
      <View style={[s.grow, { backgroundColor: colors.bg }]}>
        <ScrollView contentContainerStyle={s.sheet}>
          <BigWords words={['your', 'day.']} variant="displayMedium" />
          <Text color="textMuted">
            {picked.length
              ? `${picked.length} ${picked.length === 1 ? 'goes' : 'go'} into your reel. tap × to leave one out. nothing is sent until you tap Make my reel.`
              : 'no photos or videos left in it. film something, then come back.'}
          </Text>
          <View style={s.grid}>
            {picked.map((item) => (
              <Thumb key={item.id} item={item} w={w} onRemove={() => roll.removeFromRoll(item.id)} />
            ))}
          </View>
          {over > 0 && <Text color="textMuted">{`${over} more left out: a reel takes ${MAX_ITEMS} at most, spread across your day.`}</Text>}
          <Text color="textMuted">photos only in iCloud and videos over 150 MB are skipped. a reel sends 1.5 GB at most.</Text>
          {roll.access === 'limited' && (
            <View style={s.limited}>
              <Text color="textMuted">RUSHES only sees the photos you picked.</Text>
              <Button variant="quiet" title="Pick more photos" onPress={roll.pickMore} style={s.quietStart} />
            </View>
          )}
        </ScrollView>
        <View style={[s.sheetFoot, { paddingBottom: bottom + space.s }]}>
          <Button title="Make my reel" onPress={me.aiConsentAt ? make : ask} disabled={!picked.length} />
          <Button variant="quiet" title="Not yet" onPress={onClose} />
        </View>
      </View>
    </Modal>
  );
}

/** One item in the review sheet, with its × in the corner. */
function Thumb({ item, w, onRemove }: { item: RollItem; w: number; onRemove: () => void }) {
  const video = item.kind === 'video';
  const frame = useFirstFrame(video ? item.uri : null);
  const what = `${video ? 'video' : 'photo'} from ${timeOf(item.at)}`;
  return (
    <View style={{ width: w }}>
      <Poster style={{ width: w }} accessibilityLabel={what}>
        <Image source={video ? (frame ?? null) : item.uri} style={StyleSheet.absoluteFill} contentFit="cover" />
      </Poster>
      <Press onPress={onRemove} accessibilityLabel={`Leave out the ${what}`} style={s.remove}>
        <View style={s.removeDot}>
          <SymbolView name="xmark" size={12} weight="bold" tintColor={videoChrome.text} />
        </View>
      </Press>
    </View>
  );
}

// ---------- your reel ----------

// The stamp is on the reel in the frame Post is pressed, a little large, and settles like something with weight.
const STAMP_FROM = 1.35;
function stampIn() {
  'worklet';
  return { initialValues: { transform: [{ scale: STAMP_FROM }] }, animations: { transform: [{ scale: withSpring(1, LAND) }] } };
}

/** Your reel of today, full screen, with Remake, Save or share, and Post. Posting stamps it at once. */
function MyReel({ reel, height, insets, near, active, muted, onToggleMute, friendsBelow }: Props & { reel: Reel }) {
  const { genres, makeReel, postReel } = useStore();
  const reduced = useReducedMotion();
  const posted = reel.postedAt !== null;

  const remake = () => {
    if (!genres.length) return Alert.alert('Styles are still loading', 'Try again in a moment.');
    ActionSheetIOS.showActionSheetWithOptions(
      { title: 'Remake in another style', message: 'You can remake it twice a day.', options: [...genres.map((g) => g.name), 'Cancel'], cancelButtonIndex: genres.length },
      (i) => {
        if (i >= genres.length) return;
        pop();
        makeReel('remake', genres[i].id);
      },
    );
  };
  const post = () => {
    stamp();
    AccessibilityInfo.announceForAccessibility('Posted');
    return postReel(reel.id); // shows at once; the store puts it back and says why if the server refuses
  };

  return (
    <OnVideo>
      <View style={[s.page, { height, backgroundColor: videoChrome.bg }]}>
        {!!reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {near && !!reel.videoUrl && <ReelVideo source={reel.videoUrl} poster={reel.posterUrl} active={active} muted={muted} />}
        {!reel.videoUrl && <Text variant="subhead" style={[s.onVideo, s.loading]}>loading your reel.</Text>}
        <Pressable
          style={StyleSheet.absoluteFill}
          onPress={() => {
            tap();
            onToggleMute();
          }}
          accessibilityRole="button"
          accessibilityLabel={`Your reel, sound ${muted ? 'off' : 'on'}`}
          accessibilityHint={`Turns sound ${muted ? 'on' : 'off'}`}
        />
        {/* Down past the style tag row, so the lines under it read over a bright sky. */}
        <Shade from="top" height={insets.top + TOP + 120} />
        <Shade height="42%" />
        <View pointerEvents="box-none" style={[s.overlay, { paddingTop: insets.top, paddingBottom: insets.bottom + space.l }]}>
          {/* Everything but the buttons rides at the top, so the bottom stays under the band where reels burn in
              their captions (down to about 76% of the frame), on an iPhone SE too. */}
          <TopBar words={['your', 'reel.']} />
          <View style={s.mineTop}>
            <View style={s.mineWords}>
              <View style={s.tagRow}>
                <StyleTag id={reel.style} />
                <Text variant="subhead" style={s.onVideo} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE}>today</Text>
              </View>
              {!!reel.title && <Text variant="subhead" style={s.onVideo} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{reel.title}</Text>}
              {/* The music licence asks for the credit wherever the reel plays. */}
              {!!reel.musicCredit && (
                <Text variant="caption" style={s.onVideo} numberOfLines={1} maxFontSizeMultiplier={FIXED_MAX_SCALE} accessibilityLabel={`Music: ${reel.musicCredit}`}>
                  ♪ {reel.musicCredit}
                </Text>
              )}
            </View>
            <View style={s.side}>
              <Action icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
              <Action icon="square.and.arrow.up" label="Save or share" onPress={() => shareReel(reel)} />
            </View>
          </View>
          <View pointerEvents="box-none" style={s.grow}>
            {/* Mounted with the page, so a stamp already there when you scroll back up does not land again. */}
            <LayoutAnimationConfig skipEntering>
              {posted && (
                <View pointerEvents="none" style={[s.stampAt, !reduced && s.stampTilt]} accessible accessibilityLabel="Posted">
                  <Animated.View entering={stampIn} style={s.stamp}>
                    <Caps size={44} color="accent">Posted</Caps>
                  </Animated.View>
                </View>
              )}
            </LayoutAnimationConfig>
          </View>
          <View style={s.mine}>
            <Button variant="quiet" title="Remake" onPress={remake} accessibilityHint="Makes it again in another style" style={s.remake} />
            {posted ? (
              <View style={s.posted}>
                <Text variant="subhead" style={[s.onVideo, s.right]} numberOfLines={2} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
                  {friendsBelow ? "posted. friends' reels are below" : 'posted. your friends can see it.'}
                </Text>
                {friendsBelow && <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={videoChrome.text} />}
              </View>
            ) : (
              <Button title="Post" onPress={post} accessibilityHint="Shows it to your friends" style={s.grow} />
            )}
          </View>
        </View>
      </View>
    </OnVideo>
  );
}

const s = StyleSheet.create({
  page: { paddingHorizontal: space.side, overflow: 'hidden' },
  overlay: { ...StyleSheet.absoluteFill, paddingHorizontal: space.side },
  grow: { flex: 1 },
  glow: { position: 'absolute' },
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: TOP },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  hero: { marginTop: space.l, gap: space.xs },
  digits: { alignSelf: 'flex-start', transformOrigin: 'left top' },
  stack: { marginTop: space.l, marginHorizontal: -space.side },
  card: { position: 'absolute' },
  margin: { padding: 2, margin: -2 },
  art: { position: 'absolute', alignSelf: 'center', top: '-12%' },
  past: { opacity: 0.5 },
  // In the band between the line across the top and the title block, on the smallest poster too.
  waiting: { position: 'absolute', left: space.m, right: space.m, top: '20%', textAlign: 'center', color: `${videoChrome.text}CC` },
  topLine: { position: 'absolute', left: 0, right: 0, alignItems: 'center' },
  printed: { position: 'absolute', gap: space.xs },
  credits: { paddingRight: 28 },
  follow: { transformOrigin: 'left' },
  add: {
    position: 'absolute', zIndex: 5, width: 56, height: 56, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: videoChrome.accent, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 },
  },
  cast: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l },
  faces: { flexDirection: 'row' },
  face: { borderRadius: radius.pill, borderWidth: 2 },
  overlap: { marginLeft: -12 },
  action: { marginTop: space.l, height: BUTTON },
  sheet: { paddingHorizontal: space.side, paddingTop: space.xxl, paddingBottom: space.l, gap: space.m },
  grid: { flexDirection: 'row', flexWrap: 'wrap', gap: space.s },
  remove: { position: 'absolute', top: 0, right: 0, width: 44, height: 44, alignItems: 'center', justifyContent: 'center' },
  removeDot: { width: 26, height: 26, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center', backgroundColor: `${videoChrome.bg}B3` },
  limited: { gap: space.xs },
  quietStart: { alignSelf: 'flex-start', marginLeft: -space.m },
  sheetFoot: { paddingHorizontal: space.side, paddingTop: space.s, gap: space.xs },
  loading: { position: 'absolute', top: '48%', left: 0, right: 0, textAlign: 'center' },
  side: { marginRight: -space.m },
  mineTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.s },
  mineWords: { flexShrink: 1, gap: space.xs, marginTop: space.m },
  stampAt: { position: 'absolute', right: space.xs, top: '26%' },
  stampTilt: { transform: [{ rotate: '-8deg' }] },
  stamp: { borderWidth: 3, borderColor: videoChrome.accent, borderRadius: radius.poster, paddingHorizontal: space.m, paddingTop: space.s, paddingBottom: space.m },
  mine: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 },
  // On video a second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  onVideo: { color: `${videoChrome.text}CC` },
  // The label, not its 44 pt tap area, sits on the left margin.
  remake: { marginLeft: -space.m },
  right: { textAlign: 'right', flexShrink: 1 },
  posted: { flex: 1, minHeight: 56, flexDirection: 'row', alignItems: 'center', justifyContent: 'flex-end', gap: space.s },
});
