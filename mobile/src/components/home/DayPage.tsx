import { Image } from 'expo-image';
import { router, useIsFocused } from 'expo-router';
import { SymbolView } from 'expo-symbols';
import { memo, useCallback, useEffect, useMemo, useRef, useState, type ComponentRef, type ReactNode } from 'react';
import {
  AccessibilityInfo, Alert, Linking, Pressable, ScrollView, StyleSheet, useWindowDimensions, View, type ScrollViewInstance,
} from 'react-native';
import Animated, {
  Easing, Extrapolation, FadeIn, FadeOutUp, interpolate, LayoutAnimationConfig, useAnimatedScrollHandler, useAnimatedStyle,
  useReducedMotion, useSharedValue, withDelay, withSpring, withTiming, type EntryAnimationsValues, type SharedValue,
} from 'react-native-reanimated';
import Svg, { Line } from 'react-native-svg';
import { scheduleOnRN } from 'react-native-worklets';

import { ClipImage } from '@/components/ClipImage';
import { Caps, Glow, Grain, Shade, Streak, StyleTag } from '@/components/film';
import { Wordmark } from '@/components/brand';
import { AddFriends, PostButton, PostStamp, usePost } from '@/components/home/Post';
import {
  Action, FirstComment, MusicCredit, NOT_LOADED, Pill, Reactions, SeenBy, useLoad, useNote, useOwnReel, type Insets,
} from '@/components/home/ReelPage';
import { ReelVideo, useFirstFrame } from '@/components/ReelVideo';
import { Avatar, BigWords, Button, clockNow, Countdown, Press, setDevClock, Text, useNow } from '@/components/ui';
import { DEV_TOOLS, reelTime, useReels, useStore } from '@/data/store';
import type { Job, Reel, RollItem } from '@/data/types';
import { land, select, success, tap } from '@/lib/feedback';
import { useMaking } from '@/lib/making';
import { dayStart } from '@/lib/rules';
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

/**
 * Your reel of today (of me.devDay when dev tools set one), and whether a reel is being made. Home reads it too, for
 * the status bar. The daily one; until there is one, a first reel made that day (onboarding's), which a remake
 * replaces in place just as it would the daily one.
 */
export function useDay() {
  const { me, job, roll } = useStore();
  const reels = useReels();
  // Dev tools only: a release build ignores a Home state a dev build left saved on this phone.
  const devHome = DEV_TOOLS ? me.devHome : undefined;
  useEffect(() => setDevClock(devHome ? DEV_CLOCK[devHome] : null), [devHome]);
  const mine = devHome ? [] : reels.filter((r) => r.userId === me.id && r.day === roll.day);
  const reel = mine.find((r) => r.kind === 'daily') ?? mine.find((r) => r.kind === 'first');
  // A finished job whose reel the store is still fetching counts as making, so the make button doesn't flash back.
  const making = !!job && (MAKING.includes(job.status) || (job.status === 'done' && !!job.reelId && !reels.some((r) => r.id === job.reelId)));
  return { reel, making };
}

// Dev tools (Profile > dev > Home shows): the time of day each choice moves the clock to, in minutes.
const DEV_CLOCK = { countdown: 15 * 60, hour: 20 * 60 + 40, nine: 20 * 60 + 59 + 50 / 60, ready: 21 * 60 + 30 };

/** Page 1 of Home: your day (the big picture, the timeline to 9 pm, Make my reel), the reel being made, or your reel once it exists. */
export function DayPage(props: Props) {
  const { reel, making } = useDay();
  return reel && !making ? <MyReel reel={reel} {...props} /> : <Day {...props} making={making} />;
}

// ---------- your day ----------

const TOP = 56;
const BUTTON = 56;
const FEW_CLIPS = 6; // fewer going in, and Make my reel first offers clips from other days
/** Before 9 pm: the 9 pm being counted to is today's. */
const isEarly = (to: number) => new Date(to).getDate() === new Date(clockNow()).getDate();

// The big picture is a deck of cards. The one in front is CARD of the window wide; its neighbours stand behind it,
// smaller and darker, each showing a strip beside it. A swipe of STEP of the window brings the next one forward:
// the two cards swing apart by SWING of that swipe on the way, so the one leaving follows the finger before it tucks in.
// A swipe moves one card however hard it is flicked; only a drag of more than STEP, most of the screen, carries a second.
const CARD = 0.72;
const STEP = 0.62;
const SWING = 0.22;
const SIDE_SCALE = 0.84;
const SIDE_DIM = 0.4;
/** Cards drawn either side of the one in front; the rest of the day keeps its place in the row, empty. */
const AROUND = 2;

// The strip: thumbnails 36 x 64 standing on the day's line, 44 pt apart so each is a whole touch target. The one in
// the big picture stands RAISE up in an orange outline RING out. The line runs along their feet to the dot at now.
const THUMB = { w: 36, h: 64 };
const PITCH = 44;
const EDGE = (PITCH - THUMB.w) / 2; // a thumbnail's own margin: the strip is moved out by it so the first lines up with the page
const RAISE = 6;
const RING = 3;
const DOT = 12;
const DIGITS = 28;
/** The strip's right side: the countdown at 28 pt with the hours showing, and a little air. */
const COLUMN = Math.ceil(Countdown.width('00:00:00', DIGITS)) + 4;
/** Tall enough for a thumbnail standing up in its outline, and for three lines of words and their gap over the dot (while making). */
const stripHeight = (scale: number) =>
  Math.max(RING + RAISE + THUMB.h + 1 + DOT / 2, Math.ceil(3 * type.subhead.lineHeight * scale) + space.xs + DOT + space.s);
/** 9 PM as this phone writes times ("21" where the day has 24 hours). */
const NINE = new Date(2000, 0, 1, 21).toLocaleTimeString(undefined, { hour: 'numeric' });

/**
 * Your day as a timeline: the big picture (today's photos and videos, one at a time), the strip of them under it
 * running up to the dot at now, a dashed line on to 9 pm with the countdown sitting on it, then Make my reel. While a
 * reel is being made, the countdown gives way to how far it has got. Every height is worked out from the window, and
 * the picture takes what the rest leaves, so the page fits an iPhone SE and the picture grows with a taller phone.
 */
function Day({ height, insets, active, friendsBelow, making }: Props & { making: boolean }) {
  const { colors } = useTheme();
  const { width, fontScale } = useWindowDimensions();
  const { me, roll, addFromRoll, loaded, error } = useStore();
  const focused = useIsFocused();
  // On screen: the page in front and Home not under another tab or screen. The slow loops pause otherwise.
  const awake = active && focused;
  // The 9 pm counted to. Told by the Hero, which ticks; this page re-renders only when it changes.
  const [to, setTo] = useState(() => reelTime(clockNow()));
  // Until your reels have arrived, Make my reel waits: your reel may be a second away.
  const waiting = !loaded && !error;

  const scale = Math.min(fontScale, FIXED_MAX_SCALE);
  const inner = width - 2 * space.side;
  const strip = stripHeight(scale);
  const cast = Math.max(44, 2 * type.subhead.lineHeight * scale);
  const viewer = height - insets.top - TOP - space.xs - strip - cast - BUTTON - insets.bottom - 4 * space.l;
  const early = isEarly(to);
  // You deleted this day's reel: its done job still counts on the server, so no other is made of it.
  const spent = !making && me.spentDay === roll.day;
  // Nothing filmed today: the main button is the camera.
  const filmFirst = !making && roll.access === 'all' && !roll.items.length;
  // Clips to make it from, and nothing in the way: after 9 the page lights up (see useLit).
  const primed = !making && !spent && roll.items.length > 0 && (roll.access === 'all' || roll.access === 'limited');
  const ready = primed && !early;
  const lit = useLit(ready, awake);
  const glow = width * 1.5;
  // The style pick opens by growing its button out of this one, so it is told where this one is on the screen.
  const action = useRef<ComponentRef<typeof View>>(null);
  const open = () => {
    const r = action.current?.getBoundingClientRect();
    const from = r && [r.x, r.y, r.width - BUTTON - space.m, r.height].map(Math.round).join(',');
    router.navigate({ pathname: '/style', params: from ? { from } : {} });
  };
  // A thin day is offered clips from any other day first.
  const pick = () => {
    const n = roll.picked.length;
    if (n >= FEW_CLIPS) return open();
    const add = async () => {
      if (await addFromRoll()) open();
    };
    Alert.alert(
      n ? `Only ${n} ${n === 1 ? 'clip' : 'clips'} today` : 'Nothing from today yet',
      'Add a few more from your camera roll?',
      [
        { text: 'Add from camera roll', onPress: add, isPreferred: true },
        ...(n ? [{ text: 'Make it anyway', onPress: open }] : []),
        { text: 'Cancel', style: 'cancel' as const },
      ],
    );
  };

  return (
    <View style={[s.page, { height, backgroundColor: colors.bg, paddingTop: insets.top }]}>
      {ready && <ReadyGlow lit={lit} size={glow} awake={awake} style={{ left: (width - glow) / 2, top: insets.top + TOP + space.xs + viewer / 2 - glow / 2 }} />}
      <TopBar />
      <Roll w={inner} h={viewer} strip={strip} awake={awake} lit={lit}>
        <Ahead empty={filmFirst} height={strip} making={making} spent={spent} primed={primed} ready={ready} lit={lit} awake={awake} onClock={setTo} />
      </Roll>
      {making ? <MakingNote height={cast} /> : <Friends height={cast} friendsBelow={friendsBelow} />}
      <View ref={action} style={s.action}>
        {/* navigate, not push: a second tap before the next screen is up finds it there instead of opening another. */}
        {making ? (
          <Button
            title="See how it's going"
            onPress={() => router.navigate('/making')}
            accessibilityHint="Shows how far your reel has got"
            style={s.grow}
          />
        ) : roll.access === 'none' ? (
          <Button title="Open Settings" onPress={() => Linking.openSettings()} accessibilityHint="Lets RUSHES see your photos" style={s.grow} />
        ) : roll.access === 'undetermined' ? (
          <Button title="Continue" onPress={roll.askAccess} accessibilityHint="Lets RUSHES see today's photos and videos" style={s.grow} />
        ) : roll.access === 'limited' && !roll.items.length ? (
          // With limited access nothing new shows up until it is picked, so an empty day needs the picker, not the camera.
          <Button title="Pick today's photos" onPress={roll.pickMore} style={s.grow} />
        ) : spent ? (
          <Button title="New reel tomorrow" onPress={() => {}} disabled style={s.grow} />
        ) : filmFirst ? (
          <Button title="Film something" onPress={() => router.navigate('/camera')} accessibilityHint="Opens the camera" style={s.grow} />
        ) : (
          <View style={s.grow}>
            {ready && <Halo lit={lit} awake={awake} />}
            <Button title={early ? 'Make it early' : 'Make my reel'} onPress={pick} disabled={waiting} accessibilityHint="Pick a style first" />
          </View>
        )}
        {!filmFirst && (
          <Press onPress={() => router.navigate('/camera')} accessibilityLabel="Open camera" accessibilityHint="Film something for today's reel" style={s.add}>
            <SymbolView name="plus" size={26} weight="bold" tintColor={videoChrome.onAccent} />
          </Press>
        )}
      </View>
      <Grain />
    </View>
  );
}

// ---------- 9 pm: the day is ready ----------

// The turn to 9 takes READY_MS. Each part of the page lights at its own stretch of it (0 to 1): the line to 9 PM fills,
// its end lights, the countdown gives way to "ready.", the glow rises behind the picture, the cards take their tag, and
// Make my reel starts to pulse. Opened after 9, all of it is simply there.
const READY_MS = 1800;
const LIT = { line: [0, 0.4], end: [0.32, 0.5], glow: [0.25, 1], tag: [0.45, 0.8] } as const;
const LINE_IN = LIT.line[1];
const END_IN = LIT.end;

/**
 * 0 before 9, 1 after. Turning to 9 on screen it runs up over READY_MS with the success haptic, and VoiceOver says it;
 * opened after 9 it is 1 from the start. Under Reduce Motion it jumps.
 */
function useLit(ready: boolean, awake: boolean) {
  const reduced = useReducedMotion();
  const lit = useSharedValue(ready ? 1 : 0);
  const was = useRef(ready);
  useEffect(() => {
    const turned = ready && !was.current;
    was.current = ready;
    lit.set(reduced || !ready ? +ready : withTiming(1, { duration: READY_MS, easing: Easing.inOut(Easing.quad) }));
    if (turned && awake) {
      success();
      AccessibilityInfo.announceForAccessibility("It's 9. Your day is ready to make.");
    }
  }, [ready]);
  return lit;
}

// The warm light behind the picture, breathing slowly (eight seconds a breath) once it is up.
const breatheGlow = {
  animationName: { from: { opacity: 0.7, transform: [{ scale: 0.94 }] }, to: { opacity: 1, transform: [{ scale: 1.04 }] } },
  animationDuration: 4000,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;

/** After 9: the warm light behind the big picture (Glow), rising in as the day turns ready. */
function ReadyGlow({ lit, size, awake, style }: { lit: SharedValue<number>; size: number; awake: boolean; style: { left: number; top: number } }) {
  const reduced = useReducedMotion();
  const rise = useAnimatedStyle(() => {
    const t = interpolate(lit.get(), LIT.glow, [0, 1], Extrapolation.CLAMP);
    return { opacity: t, transform: [{ scale: 0.6 + 0.4 * t }] };
  });
  return (
    <Animated.View pointerEvents="none" style={[s.glow, style, rise]}>
      <Animated.View style={[!reduced && breatheGlow, !awake && paused]}>
        <Glow size={size} keep />
      </Animated.View>
    </Animated.View>
  );
}

// A ring leaving Make my reel every 2.2 s, wider and fainter as it goes, so the one thing to do tonight is plain.
const pulse = {
  animationName: {
    from: { opacity: 0.75, transform: [{ scaleX: 1 }, { scaleY: 1 }] },
    to: { opacity: 0, transform: [{ scaleX: 1.06 }, { scaleY: 1.45 }] },
  },
  animationDuration: 2200,
  animationTimingFunction: 'ease-out',
  animationIterationCount: 'infinite',
} as const;

/** After 9: Make my reel's pulsing ring. Comes in last on the turn to 9; still under Reduce Motion (then a plain outline). */
function Halo({ lit, awake }: { lit: SharedValue<number>; awake: boolean }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const show = useAnimatedStyle(() => ({ opacity: interpolate(lit.get(), [0.7, 1], [0, 1], Extrapolation.CLAMP) }));
  return (
    <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, show]}>
      <Animated.View style={[s.halo, { borderColor: colors.accent }, reduced ? s.haloStill : pulse, !awake && paused]} />
    </Animated.View>
  );
}

// The dot at now: a slow breath, two seconds in and two out. CSS, because nothing drives it.
const breatheDot = {
  animationName: { from: { opacity: 0.75, transform: [{ scale: 0.82 }] }, to: { opacity: 1, transform: [{ scale: 1.12 }] } },
  animationDuration: 2000,
  animationTimingFunction: 'ease-in-out',
  animationDirection: 'alternate',
  animationIterationCount: 'infinite',
} as const;
// Out of sight (another tab, a screen over Home, friends' reels below) a loop holds where it is instead of running unseen.
const paused = { animationPlayState: 'paused' } as const;

/** The wordmark (or, over your reel, what it is), the streak, and your avatar, which opens Profile. */
function TopBar({ words }: { words?: string[] }) {
  const { me, user } = useStore();
  // Your card arrives with your profile; until then your name and the default colour stand in.
  const you = user(me.id) ?? { id: me.id, username: me.username, color: defaultChannel, streak: 0 };
  return (
    <View style={s.top}>
      {words ? <BigWords words={words} variant="displaySmall" /> : <Wordmark width={124} launch />}
      <View style={s.topRight}>
        {you.streak > 0 && <Streak days={you.streak} />}
        <Press onPress={() => router.navigate('/profile')} accessibilityLabel="Profile" style={s.hit}>
          <Avatar user={you} size={36} />
        </Press>
      </View>
    </View>
  );
}

const timeOf = (at: number) => new Date(at).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
const idOf = (clip: RollItem) => clip.id;
const what = (clip: RollItem) => `${clip.kind === 'video' ? 'video' : 'photo'}, ${timeOf(clip.at)}`;
// The day the roll is of: today, or the dev tools' Reel day.
const dayName = (day: string) => new Date(dayStart(day)).toLocaleDateString(undefined, { weekday: 'long' }).toLowerCase();

/**
 * Today's photos and videos twice over: the big picture, a row of cards swiped sideways across the whole screen and
 * opening on the newest, and the strip under it, oldest first, where a tap brings one up. The card in front plays if
 * it is a video. `children` is the strip's right side, which ticks on its own.
 */
function Roll({ w, h, strip, awake, lit, children }: { w: number; h: number; strip: number; awake: boolean; lit: SharedValue<number>; children: ReactNode }) {
  const { colors } = useTheme();
  const { width } = useWindowDimensions();
  const { roll } = useStore();
  const clips = roll.items;
  const focused = useIsFocused();
  const reduced = useReducedMotion();
  // What is shown trails the store while Home is out of sight, so a clip shot in the camera lands when you are back to see it.
  const [shown, setShown] = useState(clips);
  const [page, setPage] = useState(clips.length - 1);
  const deck = useRef<ScrollViewInstance>(null);
  const thumbs = useRef<ScrollViewInstance>(null);
  const card = Math.round(width * CARD);
  const step = Math.round(width * STEP);
  const rest = width / 2 - space.m - (card * SIDE_SCALE) / 2; // how far off centre a neighbour stands: its far edge a margin in from the screen's
  const x = useSharedValue(Math.max(0, page) * step); // how far the row is scrolled: every card places itself by it
  const seen = useSharedValue(page); // the page last told to JS, so a scroll crosses threads only when it changes
  const swiping = useSharedValue(false); // a finger moved the row (not a tap on the strip): each card passing ticks
  const count = useRef(shown.length);
  const placed = useRef(false);
  const last = shown.length - 1;
  const at = Math.max(0, Math.min(page, last));
  const current = shown[at];

  const show = useCallback((i: number, animated: boolean) => {
    swiping.set(false);
    deck.current?.scrollTo({ x: Math.max(0, Math.min(i, count.current - 1)) * step, animated });
  }, [step]);

  useEffect(() => {
    // The store hands out a new list with every change of its own (a poll, a like), so only other clips count.
    if (!focused || (clips.length === shown.length && clips.every((c, i) => c.id === shown[i].id))) return;
    if (clips.length > shown.length) land();
    setShown(clips);
  }, [focused, clips]);
  // A new clip: the row slides on to it. From none, the row is new and already opens on the newest. One left
  // out while you were away (the review sheet) can leave the row past the end: it cuts to the last.
  useEffect(() => {
    const was = count.current;
    count.current = shown.length;
    if (shown.length > was && was) show(last, !reduced);
    else if (shown.length > was) {
      seen.set(last);
      x.set(last * step);
      setPage(last);
    } else if (page > last && last >= 0) show(last, false);
  }, [shown.length]);

  const onScroll = useAnimatedScrollHandler({
    onBeginDrag: () => {
      swiping.set(true);
    },
    onMomentumEnd: () => {
      swiping.set(false);
    },
    onScroll: (e) => {
      x.set(e.contentOffset.x);
      const i = Math.max(0, Math.min(Math.round(e.contentOffset.x / step), last));
      if (i === seen.get()) return;
      seen.set(i);
      scheduleOnRN(setPage, i);
      if (swiping.get()) scheduleOnRN(select);
    },
  });
  // A tap on the strip: the row slides to a card that is already drawn, and cuts to one further off.
  const go = useCallback((i: number) => show(i, !reduced && Math.abs(i - seen.get()) <= AROUND), [show, reduced]);
  // A tap on a card behind brings it forward.
  const pick = useCallback((i: number) => {
    if (i === seen.get()) return;
    select();
    show(i, !reduced);
  }, [show, reduced]);
  // Where the row opens: on the newest. Worked out once per row, because a new value here would move it mid-swipe.
  const start = useMemo(() => ({ x: Math.max(0, count.current - 1, last) * step, y: 0 }), [!current, step]);

  // The strip keeps the current one in the middle, as far as its ends allow.
  const stripW = w - COLUMN - space.m + EDGE;
  const centre = (i: number) => Math.max(0, Math.min(i * PITCH + PITCH / 2 - stripW / 2, shown.length * PITCH - stripW));
  const [stripStart] = useState(() => centre(at));
  useEffect(() => {
    thumbs.current?.scrollTo({ x: centre(at), animated: placed.current && !reduced });
    placed.current = true;
  }, [at, shown.length]);

  // Missed days' clips are in here too (roll.items): then it says over how many days.
  const tally = `${shown.length} ${shown.length === 1 ? 'clip' : 'clips'} ${roll.days > 1 ? `over ${roll.days} days` : 'so far'}`;
  const line = strip - DOT / 2; // the middle of the day's line

  return (
    <>
      <View style={[s.deck, { height: h }]}>
        {current ? (
          // One element for VoiceOver: swipe up or down for the next or the last picture.
          <View
            accessible
            accessibilityRole="adjustable"
            accessibilityLabel={`Today, ${dayName(roll.day)}. ${tally}.`}
            accessibilityValue={{ text: `${what(current)}, ${at + 1} of ${shown.length}` }}
            accessibilityActions={[{ name: 'increment' }, { name: 'decrement' }]}
            onAccessibilityAction={(e) => go(at + (e.nativeEvent.actionName === 'increment' ? 1 : -1))}
            style={StyleSheet.absoluteFill}
          >
            <Animated.ScrollView
              ref={deck}
              horizontal
              contentOffset={start}
              snapToInterval={step}
              disableIntervalMomentum // a flick stops on the next card instead of flying on
              decelerationRate="fast"
              showsHorizontalScrollIndicator={false}
              onScroll={onScroll}
              style={s.row}
              contentContainerStyle={{ paddingHorizontal: (width - step) / 2 }}
            >
              {/* ponytail: one view per clip, the far ones empty; fine for a day's clips, a FlatList if days run to hundreds. */}
              {shown.map((clip, i) =>
                Math.abs(i - at) > AROUND ? (
                  <View key={clip.id} style={{ width: step }} />
                ) : (
                  <Card
                    key={clip.id} item={clip} index={i} x={x} step={step} rest={rest} w={card} h={h} tally={tally} lit={lit} onPick={pick}
                    // A video is loaded while it is still a neighbour and plays the moment it is more than half way to the front.
                    loaded={!reduced && Math.abs(i - at) <= 1}
                    playing={awake && i === at}
                  />
                ),
              )}
            </Animated.ScrollView>
          </View>
        ) : (
          <View style={[s.lift, s.lone, { width: card, height: h }]}>
            <View style={s.card}>
              <Waiting />
              <Printed w={card} />
              <View pointerEvents="none" style={s.edge} />
            </View>
          </View>
        )}
      </View>
      <View style={[s.strip, { height: strip }]}>
        <View style={[s.past, { top: line - 1, width: w - COLUMN + DOT / 2, backgroundColor: colors.textMuted }]} />
        {/* ponytail: every thumbnail is drawn (no windowing); fine for a day's clips, a FlatList if days run to hundreds. */}
        <ScrollView
          ref={thumbs}
          horizontal
          contentOffset={{ x: stripStart, y: 0 }}
          alwaysBounceHorizontal={false}
          showsHorizontalScrollIndicator={false}
          style={[s.thumbs, { width: stripW }]}
        >
          {shown.map((clip, i) => (
            <Thumb key={clip.id} item={clip} index={i} on={i === at} top={line - 1 - THUMB.h} onPick={go} />
          ))}
        </ScrollView>
        {children}
      </View>
    </>
  );
}

type CardProps = {
  item: RollItem; index: number; x: SharedValue<number>; step: number; rest: number; w: number; h: number; tally: string; loaded: boolean; playing: boolean;
  lit: SharedValue<number>; onPick: (i: number) => void;
};

/**
 * One card of the big picture. Its place in the deck (0 in front, 1 the neighbour on the right, -1 on the left) sets
 * where it stands, its size, its shade, which card is on top, and whether its words show. The row scrolls under the
 * finger and each card moves itself back to its place in the deck; from 2 on it waits unseen behind its neighbour.
 * In front, a video plays without sound; it is loaded and waiting on its first frame from when it is a neighbour.
 */
const Card = memo(function Card({ item, index, x, step, rest, w, h, tally, loaded, playing, lit, onPick }: CardProps) {
  const place = useAnimatedStyle(() => {
    const p = index - x.get() / step;
    const d = Math.abs(p);
    const out = d < 1 ? rest * d + SWING * step * Math.sin(Math.PI * d) : rest;
    return {
      zIndex: d < 0.5 ? 2 : d < 1.5 ? 1 : 0,
      transform: [
        { translateX: Math.sign(p) * out - p * step },
        { scale: interpolate(d, [0, 1, 2], [1, SIDE_SCALE, SIDE_SCALE * 0.9], Extrapolation.CLAMP) },
      ],
    };
  });
  const dim = useAnimatedStyle(() => ({ opacity: interpolate(Math.abs(index - x.get() / step), [0, 1], [0, SIDE_DIM], Extrapolation.CLAMP) }));
  const words = useAnimatedStyle(() => ({ opacity: interpolate(Math.abs(index - x.get() / step), [0, 0.5], [1, 0], Extrapolation.CLAMP) }));
  // After 9 the line across the poster's top: drops in on the turn to 9.
  const tag = useAnimatedStyle(() => {
    const t = interpolate(lit.get(), LIT.tag, [0, 1], Extrapolation.CLAMP);
    return { opacity: t, transform: [{ translateY: -10 * (1 - t) }] };
  });
  return (
    <Animated.View style={[{ width: step, height: h }, place]}>
      <Pressable onPress={() => onPick(index)} style={[s.lift, { width: w, height: h, marginHorizontal: (step - w) / 2 }]}>
        <View style={s.card}>
          <ClipImage item={item} style={StyleSheet.absoluteFill} />
          {loaded && item.kind === 'video' && <Playing uri={item.uri} active={playing} />}
          <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, words]}>
            <Printed w={w} time={timeOf(item.at)} count={tally} />
            <Animated.View style={[StyleSheet.absoluteFill, tag]}>
              <ReadyLine />
            </Animated.View>
          </Animated.View>
          <Animated.View pointerEvents="none" style={[s.dim, dim]} />
          <View pointerEvents="none" style={s.edge} />
        </View>
      </Pressable>
    </Animated.View>
  );
});

/** A card's video, looping without sound while `active`. Its first frame holds until it plays, and if it can't. */
function Playing({ uri, active }: { uri: string; active: boolean }) {
  const frame = useFirstFrame(uri);
  return <ReelVideo source={uri} poster={frame ?? undefined} active={active} failed={null} />;
}

/** No clips yet: the frame waits for its first picture, with what to do about it. */
function Waiting() {
  const { roll } = useStore();
  const words =
    roll.access === 'none' ? "RUSHES can't see your photos.\nturn it on in Settings."
    : roll.access === 'undetermined' ? "your reel is made from\ntoday's photos and videos."
    : "your day starts here.\nfilm what you're doing.";
  return (
    <OnVideo>
      <Text variant="subhead" style={s.waiting} maxFontSizeMultiplier={FIXED_MAX_SCALE}>{words}</Text>
    </OnVideo>
  );
}

/** What is printed along the bottom of the picture: the day as the title, and under it the picture's time and how many so far. */
function Printed({ w, time, count }: { w: number; time?: string; count?: string }) {
  const { fontScale } = useWindowDimensions();
  const day = dayName(useStore().roll.day);
  const pad = space.l;
  // As big as the picture allows, and a long day ("wednesday.") still fits on one line at any text size: the
  // title grows with Dynamic Type up to DISPLAY_MAX_SCALE, so it is set that much smaller to start with.
  const title = Math.min(w * 0.13, (w - 2 * pad) / (0.57 * (day.length + 0.6))) / Math.min(fontScale, DISPLAY_MAX_SCALE);
  return (
    <OnVideo>
      <Shade height="46%" />
      <View pointerEvents="none" style={[s.printed, { left: pad, right: pad, bottom: pad }]}>
        <BigWords words={[`${day}.`]} size={title} />
        {!!count && (
          <View style={s.credits}>
            <Caps size={16} maxFontSizeMultiplier={1}>{time}</Caps>
            <Caps size={16} maxFontSizeMultiplier={1}>{count}</Caps>
          </View>
        )}
      </View>
    </OnVideo>
  );
}

/** Across the top of a card after 9, as a poster bills its opening night. */
function ReadyLine() {
  return (
    <OnVideo>
      <Shade from="top" height="24%" />
      <View style={s.readyLine}>
        <View style={s.bulb} />
        <Caps size={16} color="bulb" maxFontSizeMultiplier={1}>tonight · ready to make</Caps>
      </View>
    </OnVideo>
  );
}

/** One clip in the strip, standing on the day's line. The one in the big picture springs up in an orange outline. */
const Thumb = memo(function Thumb({ item, index, on, top, onPick }: { item: RollItem; index: number; on: boolean; top: number; onPick: (i: number) => void }) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  const up = useSharedValue(on ? 1 : 0);
  useEffect(() => {
    up.set(reduced ? +on : withSpring(+on, motion.object));
  }, [up, on, reduced]);
  const lift = useAnimatedStyle(() => ({ transform: [{ translateY: -RAISE * up.get() }] }));
  const ring = useAnimatedStyle(() => ({ opacity: Math.min(1, Math.max(0, up.get())) }));
  return (
    <Press
      onPress={() => onPick(index)}
      accessibilityLabel={what(item)}
      accessibilityHint="Shows it in the big picture"
      accessibilityState={{ selected: on }}
      style={[s.thumbHit, { paddingTop: top }]}
    >
      <Animated.View style={lift}>
        <View style={s.thumb}>
          <ClipImage item={item} style={StyleSheet.absoluteFill} />
        </View>
        <Animated.View style={[s.ring, { borderColor: colors.accent }, ring]} />
      </Animated.View>
    </Press>
  );
});

/**
 * The strip's right side: the dot at now and the dashed line on to 9 pm, with the countdown sitting over it, so the
 * time left reads as the distance left. While a reel is being made, how far it has got sits there instead.
 */
function Ahead({ height, making, spent, empty, primed, ready, lit, awake, onClock }: {
  height: number; making: boolean; spent: boolean; empty: boolean; primed: boolean; ready: boolean; lit: SharedValue<number>; awake: boolean; onClock: (to: number) => void;
}) {
  const { colors } = useTheme();
  const reduced = useReducedMotion();
  // After 9 the dashed line fills orange from the dot to 9 PM, and the mark at 9 PM lights up as a second dot, which takes over the breathing.
  const fill = useAnimatedStyle(() => ({ transform: [{ scaleX: interpolate(lit.get(), [0, LINE_IN], [0, 1], Extrapolation.CLAMP) }] }));
  const end = useAnimatedStyle(() => {
    const t = interpolate(lit.get(), END_IN, [0, 1], Extrapolation.CLAMP);
    return { opacity: t, transform: [{ scale: t < 1 ? 0.3 + 1.1 * Math.sin((Math.PI / 2) * t) : 1 }] };
  });
  return (
    <View style={[s.column, { height }]}>
      <View style={s.over}>
        {making ? <Progress awake={awake} /> : <Hero spent={spent} empty={empty} primed={primed} onClock={onClock} />}
      </View>
      <View style={s.line} accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
        <Animated.View style={[s.now, { backgroundColor: colors.accent }, !reduced && !ready && breatheDot, !awake && paused]} />
        <View style={s.grow}>
          <Svg height={2}>
            <Line x1={1} y1={1} x2="100%" y2={1} stroke={colors.textMuted} strokeWidth={2} strokeLinecap="round" strokeDasharray="3 6" />
          </Svg>
          <Animated.View style={[s.fill, { backgroundColor: colors.accent }, fill]} />
        </View>
        <Caps size={15} color={ready ? 'accentText' : 'textMuted'} maxFontSizeMultiplier={1}>{NINE}</Caps>
        {/* The 2 pt mark at 9 PM; after 9 a dot as wide as the one at now, inside the column. */}
        <View style={[s.end, ready ? s.endLit : { backgroundColor: colors.text }]}>
          {ready && (
            <Animated.View style={[s.lit, end]}>
              <Animated.View style={[s.now, { backgroundColor: colors.accent }, !reduced && breatheDot, !awake && paused]} />
            </Animated.View>
          )}
        </View>
      </View>
    </View>
  );
}

/**
 * The small line and the countdown to 9 pm; after 9, that the day is ready (tonight's reel is there to make, so no
 * countdown to tomorrow's). `spent`: you deleted this day's reel, so neither. The one part of the page that follows the clock.
 */
function Hero({ spent, empty, primed, onClock }: { spent: boolean; empty: boolean; primed: boolean; onClock: (to: number) => void }) {
  const now = useNow();
  const to = reelTime(now);
  useEffect(() => onClock(to), [to]);
  const after = new Date(to).getDate() !== new Date(now).getDate();
  // From its own clock, not the page's `ready`, which hears of 9 pm a render later: no other line flashes between.
  const mode = primed && after ? 'ready' : spent || after ? 'note' : 'count';
  return (
    // Opened after 9 it is just there; on the turn to 9 the countdown lifts away and "ready." lands in its place.
    <LayoutAnimationConfig skipEntering>
      <Animated.View key={mode} entering={mode === 'ready' ? readyIn : FadeIn.duration(motion.screenMs)} exiting={FadeOutUp.duration(motion.screenMs)} style={s.hero}>
        {mode === 'ready' ? (
          <>
            <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              tonight's reel is
            </Text>
            <Ready />
          </>
        ) : mode === 'note' ? (
          <Text variant="subhead" color="textMuted" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {spent ? "you deleted today's reel. a new one tomorrow." : empty ? 'nothing filmed today.' : 'your day is ready.'}
          </Text>
        ) : (
          <>
            <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
              your reel in
            </Text>
            <Countdown to={to} width={COLUMN} size={DIGITS} />
          </>
        )}
      </Animated.View>
    </LayoutAnimationConfig>
  );
}

/** "ready." as big as the column allows, whatever the text size (BigWords grows with Dynamic Type, so it is set that much smaller). */
function Ready() {
  const { fontScale } = useWindowDimensions();
  return <BigWords words={['ready.']} size={COLUMN / 3.3 / Math.min(fontScale, DISPLAY_MAX_SCALE)} />;
}

// "ready." lands as an object does: up from small with one overshoot, a beat after the countdown has lifted away.
function readyIn(v: EntryAnimationsValues) {
  'worklet';
  return {
    initialValues: { opacity: 0, transform: [{ scale: 0.4 }, { translateY: 0.3 * v.targetHeight }] },
    animations: {
      opacity: withDelay(260, withTiming(1, { duration: 200 })),
      transform: [
        { scale: withDelay(260, withSpring(1, { stiffness: 260, damping: 14, mass: 1 })) },
        { translateY: withDelay(260, withSpring(0, { stiffness: 260, damping: 20, mass: 1 })) },
      ],
    },
  };
}

/** In the countdown's place while a reel is being made: the step it is on, paced as the making screen paces it. */
function Progress({ awake }: { awake: boolean }) {
  const { words } = useMaking();
  // Said only while this page is on screen: under the making screen that screen says each step itself, and nobody
  // wants it said over a friend's reel.
  useEffect(() => {
    if (awake) AccessibilityInfo.announceForAccessibility(`Making your reel: ${words}`);
  }, [words]);
  return (
    <>
      <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        making your reel
      </Text>
      <Text variant="subhead" numberOfLines={2} adjustsFontSizeToFit minimumFontScale={0.75} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
        {words}
      </Text>
    </>
  );
}

/** Under the strip while a reel is being made: whether you can leave, and what was left out and why. */
function MakingNote({ height }: { height: number }) {
  // The making screen's own words: keep the app open while sending, then you can leave; and what was left out.
  const { note, leftOut } = useMaking();
  return (
    <View style={[s.cast, { height }]}>
      <View style={s.grow}>
        <Text variant="subhead" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
          {note}
        </Text>
        {!!leftOut && (
          <Text variant="subhead" color="textMuted" numberOfLines={1} adjustsFontSizeToFit minimumFontScale={0.8} maxFontSizeMultiplier={FIXED_MAX_SCALE}>
            {leftOut}
          </Text>
        )}
      </View>
    </View>
  );
}

/** "maya", "maya and jun", "maya, jun and 3 more". */
const names = (list: string[]) => (list.length > 2 ? `${list[0]}, ${list[1]} and ${list.length - 2} more` : list.join(' and '));

/** Who else is filming today, and where friends' reels are. Opens Friends. */
function Friends({ height, friendsBelow }: { height: number; friendsBelow: boolean }) {
  const { colors } = useTheme();
  const { friends, loaded } = useStore();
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
  // Until your friends have arrived, no line: "add friends" would be said to people who have them.
  if (!loaded) return <View style={[s.cast, { height }]} />;
  return (
    <Press
      onPress={() => router.navigate('/friends')}
      accessibilityLabel={friendsBelow ? `${line} Swipe up for friends' reels.` : [line, below].filter(Boolean).join(' ')}
      accessibilityHint="Opens Friends"
      style={[s.cast, { height }]}
    >
      {/* Only when someone is filming: an empty row would push the words in off the page's margin. */}
      {filming.length > 0 && (
        <View style={s.faces}>
          {filming.slice(0, 3).map((f, i) => (
            <View key={f.id} style={[s.face, i > 0 && s.overlap, { borderColor: colors.bg }]}>
              <Avatar user={f} size={28} />
            </View>
          ))}
        </View>
      )}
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
      <SymbolView name="chevron.right" size={13} weight="semibold" tintColor={colors.textMuted} />
    </Press>
  );
}

// ---------- your reel ----------

/**
 * Your reel of today, full screen, with Remake, Share, the "…" sheet (Unpost, Edit caption, Save to Photos, Delete:
 * ReelPage useOwnReel) and Post (Post.tsx: the dot flies up into the stamp). Once posted, what friends made of it, as on
 * every reel (ReelPage Reactions, FirstComment) and who saw it (SeenBy).
 */
function MyReel({ reel, height, insets, near, active, muted, onToggleMute, friendsBelow }: Props & { reel: Reel }) {
  const p = usePost(reel);
  const [ended, setEnded] = useState(false); // played through once: Post's ring pulses
  const { video, note } = useNote(reel, true);
  const own = useOwnReel(reel, p.post, note);
  const load = useLoad(reel);

  return (
    <OnVideo>
      <View style={[s.page, { height, backgroundColor: videoChrome.bg }]}>
        {!!reel.posterUrl && <Image source={reel.posterUrl} style={StyleSheet.absoluteFill} contentFit="cover" />}
        {near && !!reel.videoUrl && (
          <ReelVideo
            ref={video} source={reel.videoUrl} poster={reel.posterUrl} active={active} muted={muted} failed={null}
            onError={load.onError} onEnd={() => setEnded(true)}
          />
        )}
        {!reel.videoUrl && !load.failed && <Text variant="subhead" style={[s.onVideo, s.loading]}>loading your reel.</Text>}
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
        {load.failed && <Pill text={NOT_LOADED} onPress={load.retry} />}
        {own.saved && <Pill text="saved to Photos." />}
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
              {!!reel.musicCredit && <MusicCredit credit={reel.musicCredit} />}
            </View>
            <View style={s.side}>
              <Action icon={muted ? 'speaker.slash.fill' : 'speaker.wave.2.fill'} label={muted ? 'Turn sound on' : 'Turn sound off'} onPress={onToggleMute} />
              <Action icon="square.and.arrow.up" label="Share" busy={own.busy === 'share'} onPress={own.share} />
              <Action icon="ellipsis" label="More for your reel" busy={own.busy === 'save' || own.busy === 'delete'} onPress={own.open} />
            </View>
          </View>
          {/* The stamp stands at a fixed height in here, and the reactions at its foot don't move it. On an iPhone SE at
              the largest text there is still about 30 pt between them. */}
          <View pointerEvents="box-none" style={s.lower}>
            <PostStamp p={p} style={s.stampAt} />
            {p.done && (
              // As on every reel: the first comment (and who saw it) on the left, the heart and comments on the right.
              <Animated.View entering={p.fresh ? FadeIn.duration(motion.screenMs) : undefined} pointerEvents="box-none" style={s.social}>
                <View pointerEvents="box-none" style={s.grow}>
                  <FirstComment reel={reel} />
                  <SeenBy reel={reel} />
                </View>
                <View style={s.side}>
                  <Reactions reel={reel} />
                </View>
              </Animated.View>
            )}
          </View>
          <View style={s.mine}>
            <Button
              variant="quiet"
              title="Remake"
              onPress={() => router.navigate({ pathname: '/style', params: { kind: 'remake' } })}
              accessibilityHint="Makes it again in another style"
              style={s.remake}
            />
            <PostButton
              p={p}
              ended={ended}
              line={friendsBelow ? "posted. friends' reels are below" : undefined}
              lineStyle={s.right}
              style={[s.grow, p.done && s.posted]}
            >
              {friendsBelow ? <SymbolView name="chevron.down" size={13} weight="semibold" tintColor={videoChrome.text} /> : p.alone && <AddFriends />}
            </PostButton>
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
  top: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', height: TOP },
  topRight: { flexDirection: 'row', alignItems: 'center', gap: space.s },
  hit: { minWidth: 44, minHeight: 44, alignItems: 'center', justifyContent: 'center' },
  // The big picture: a row of cards as wide as the screen, out past the page's margins.
  deck: { marginTop: space.xs, marginHorizontal: -space.side },
  row: { overflow: 'visible' }, // a card's shadow falls below the row
  lone: { alignSelf: 'center' },
  // A card: its shadow, then the picture clipped to its corners. The hairline is the poster's edge, drawn over the picture.
  lift: {
    borderRadius: radius.card, backgroundColor: videoChrome.surface,
    shadowColor: '#000', shadowOpacity: 0.35, shadowRadius: 14, shadowOffset: { width: 0, height: 8 },
  },
  card: { flex: 1, borderRadius: radius.card, overflow: 'hidden' },
  dim: { ...StyleSheet.absoluteFill, backgroundColor: '#000' },
  edge: { ...StyleSheet.absoluteFill, borderRadius: radius.card, borderWidth: StyleSheet.hairlineWidth, borderColor: 'rgba(246,239,228,0.32)' },
  // Clear of the printed day at the bottom, on the smallest picture too.
  waiting: { position: 'absolute', left: space.l, right: space.l, top: '24%', textAlign: 'center', color: `${videoChrome.text}CC` },
  printed: { position: 'absolute', gap: space.s },
  credits: { flexDirection: 'row', flexWrap: 'wrap', columnGap: space.m },
  strip: { marginTop: space.l, flexDirection: 'row' },
  // The day so far: a quiet line along the thumbnails' feet, up to the dot.
  past: { position: 'absolute', left: 0, height: 2, borderRadius: 1, opacity: 0.5 },
  thumbs: { marginLeft: -EDGE, marginRight: space.m },
  thumbHit: { width: PITCH, alignItems: 'center' },
  thumb: { width: THUMB.w, height: THUMB.h, borderRadius: radius.poster, overflow: 'hidden', backgroundColor: videoChrome.surface },
  ring: { position: 'absolute', top: -RING, left: -RING, right: -RING, bottom: -RING, borderRadius: radius.poster + RING, borderWidth: 2 },
  column: { width: COLUMN },
  over: { position: 'absolute', left: 0, right: 0, bottom: DOT + space.s },
  hero: { gap: space.xs, transformOrigin: 'left bottom' },
  fill: { position: 'absolute', left: 0, right: 0, top: 0, height: 2, borderRadius: 1, transformOrigin: 'left' },
  lit: { position: 'absolute', top: 0, left: 0 },
  endLit: { width: DOT, borderRadius: DOT / 2 },
  glow: { position: 'absolute' },
  halo: { ...StyleSheet.absoluteFill, borderRadius: radius.pill, borderWidth: 2 },
  haloStill: { opacity: 0.6, transform: [{ scaleX: 1.03 }, { scaleY: 1.2 }] },
  readyLine: { position: 'absolute', top: space.l, left: space.l, right: space.l, flexDirection: 'row', alignItems: 'center', gap: space.s },
  bulb: { width: 8, height: 8, borderRadius: 4, backgroundColor: videoChrome.bulb },
  line: { position: 'absolute', left: 0, right: 0, bottom: 0, height: DOT, flexDirection: 'row', alignItems: 'center', gap: space.xs },
  now: { width: DOT, height: DOT, borderRadius: DOT / 2 },
  end: { width: 2, height: DOT, borderRadius: 1 },
  follow: { transformOrigin: 'left' },
  add: {
    width: BUTTON, height: BUTTON, borderRadius: radius.pill, alignItems: 'center', justifyContent: 'center',
    backgroundColor: videoChrome.accent, shadowColor: '#000', shadowOpacity: 0.4, shadowRadius: 10, shadowOffset: { width: 0, height: 6 },
  },
  cast: { flexDirection: 'row', alignItems: 'center', gap: space.m, marginTop: space.l },
  faces: { flexDirection: 'row' },
  face: { borderRadius: radius.pill, borderWidth: 2 },
  overlap: { marginLeft: -12 },
  action: { marginTop: space.l, height: BUTTON, flexDirection: 'row', alignItems: 'center', gap: space.m },
  loading: { position: 'absolute', top: '48%', left: 0, right: 0, textAlign: 'center' },
  side: { marginRight: -space.m },
  mineTop: { flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: space.s },
  mineWords: { flexShrink: 1, gap: space.xs, marginTop: space.m },
  lower: { flex: 1, justifyContent: 'flex-end' },
  social: { flexDirection: 'row', alignItems: 'flex-end', gap: space.m, marginBottom: space.s },
  stampAt: { position: 'absolute', right: space.xs, top: '26%' },
  mine: { flexDirection: 'row', alignItems: 'center', gap: space.m },
  tagRow: { flexDirection: 'row', alignItems: 'center', gap: space.s, flexShrink: 1 },
  // On video a second line is cream at 80%, never the muted grey, which goes grey on grey over footage.
  onVideo: { color: `${videoChrome.text}CC` },
  // The label, not its 44 pt tap area, sits on the left margin.
  remake: { marginLeft: -space.m },
  right: { textAlign: 'right' },
  posted: { justifyContent: 'flex-end' },
});
