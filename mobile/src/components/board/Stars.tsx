// Stars: one photo, as big as the screen allows. Hold it and a column of five stars stands up over your thumb; slide
// up and they light one by one, a tick in the hand for each; let go to send, and the photo flies off as the next one
// springs forward. Back down past where you held it is "let go to cancel": the photo stays. Everything that follows the finger runs on
// the UI thread; JavaScript only hears each new star (for the tick and the word) and the release.
import { useEffect, useState } from 'react';
import { StyleSheet, View } from 'react-native';
import { GestureDetector, usePanGesture } from 'react-native-gesture-handler';
import Animated, {
  useAnimatedReaction, useAnimatedStyle, useReducedMotion, useSharedValue, withSpring, withTiming, type SharedValue,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';

import { SymbolView } from '@/components/Symbol';
import { Text } from '@/components/ui';
import type { VoteCard } from '@/data/contest';
import { land, select, tap } from '@/lib/feedback';
import { FIXED_MAX_SCALE, motion, radius, space, useTheme, videoChrome } from '@/theme';
import { MIN_STEP, starsFor, stepFor } from './maths';
import { More, Photo, useArrive, useLook, type Role } from './parts';

const HOLD_MS = 140; // a finger held this long brings the stars up; moved sooner, it was a swipe, not a vote
const STAR = 40; // a star's box
const LIFT = 76; // the first star stands this far above the finger, clear of the thumb
const EDGE = space.side + STAR / 2; // the column keeps this far from either side
const ROOM = space.l + STAR / 2; // and leaves this much over the top star, when the hold leaves room for it
const LABEL_W = 140;
const LABEL_H = 30;
const WORDS = ['let go to cancel', 'not for me', 'okay', 'nice', 'great', 'love it'];
const KS = [1, 2, 3, 4, 5];
export const FLY_MS = 280;
// On their own: a worklet that reads `motion` copies all of it, and its CSS easing cannot be copied.
const OBJECT = motion.object;
const SNAP = motion.snap;
const QUICK = { duration: 120, easing: motion.ease };
const CHARGE = { duration: HOLD_MS, easing: motion.ease };
const FLY = { duration: FLY_MS, easing: motion.ease };
const RATE = KS.map((n) => ({ name: String(n), label: `${n} ${n === 1 ? 'star' : 'stars'}` }));

type Props = {
  card: VoteCard;
  role: Role;
  w: number;
  h: number;
  /** The store's current card is this one: a vote now goes to it. */
  ready: boolean;
  onCast: (card: VoteCard, stars: number, lookMs: number) => void;
  /** A tap or a quick swipe: nothing was sent. Say how it works. */
  onHint: () => void;
  onReport: (card: VoteCard, entryId: string) => void;
};

export function StarsCard({ card, role, w, h, ready, onCast, onHint, onReport }: Props) {
  const reduced = useReducedMotion();
  const arrive = useArrive(role);
  const look = useLook(role, card.a.uri ? 1 : 0);
  const fly = useSharedValue(0); // 0 here, 1 flown off the top
  const hold = useSharedValue(0); // the column: 0 gone, 1 up
  const stars = useSharedValue(0); // lit, 0 to 5
  const ax = useSharedValue(w / 2);
  const ay = useSharedValue(h * 0.7);
  const step = useSharedValue(MIN_STEP);
  const live = useSharedValue(false); // held long enough: a vote is under way
  const enabled = role === 'front' && ready;

  // A card that comes back to the front (its vote didn't go through) comes back whole.
  useEffect(() => {
    if (role === 'front') fly.set(0);
  }, [role]);

  // Only the haptic: nothing here re-renders while a finger is on the card (the label minds its own words).
  const tick = (n: number) => {
    if (n === 5) land();
    else if (n > 0) select();
    else tap();
  };
  const send = (n: number) => {
    tap();
    onCast(card, n, look.look());
  };
  // VoiceOver's way in: its actions are one to five stars.
  const rate = (n: number) => {
    if (!enabled || !(n >= 1 && n <= 5)) return;
    fly.set(reduced ? 1 : withTiming(1, FLY));
    send(n);
  };

  const gesture = usePanGesture({
    enabled,
    activateAfterLongPress: HOLD_MS,
    onBegin: (e) => {
      live.set(false);
      ax.set(Math.min(w - EDGE, Math.max(EDGE, e.x)));
      ay.set(e.y);
      step.set(stepFor(e.y - LIFT - ROOM));
      stars.set(0);
      hold.set(withTiming(0.45, CHARGE)); // the empty stars come up faintly while the finger waits
    },
    onActivate: () => {
      live.set(true);
      hold.set(withTiming(1, QUICK));
      stars.set(1);
      scheduleOnRN(tick, 1);
    },
    onUpdate: (e) => {
      if (!live.get()) return;
      const n = starsFor(-e.translationY, step.get());
      if (n === stars.get()) return;
      stars.set(n);
      scheduleOnRN(tick, n);
    },
    onDeactivate: (e) => {
      if (!live.get()) return;
      const n = e.canceled ? 0 : stars.get();
      hold.set(withTiming(0, QUICK));
      if (n > 0) {
        fly.set(reduced ? 1 : withTiming(1, FLY));
        scheduleOnRN(send, n);
      }
    },
    onFinalize: () => {
      if (live.get()) {
        live.set(false);
        return;
      }
      hold.set(withTiming(0, QUICK));
      scheduleOnRN(onHint);
    },
  });

  const place = useAnimatedStyle(() => {
    const a = arrive.get();
    const f = fly.get();
    return {
      opacity: 1 - 0.5 * f,
      transform: [{ translateY: (1 - a) * 22 - f * h }, { rotate: `${-5 * f}deg` }, { scale: 0.93 + 0.07 * a }],
    };
  });
  // Behind, it waits in the dark; held, the photo dims so the stars are what you see.
  const shade = useAnimatedStyle(() => ({ opacity: Math.max(0.55 * (1 - arrive.get()), 0.45 * hold.get()) }));

  const meter = { stars, hold, ax, ay, step };
  return (
    <Animated.View pointerEvents={role === 'front' ? 'box-none' : 'none'} style={[StyleSheet.absoluteFill, place]}>
      <GestureDetector gesture={gesture}>
        <View
          accessible
          accessibilityLabel={`a photo for “${card.words}”`}
          accessibilityHint="Hold, then slide up for one to five stars. Or swipe up or down for actions."
          accessibilityActions={RATE}
          onAccessibilityAction={(e) => rate(Number(e.nativeEvent.actionName))}
          style={StyleSheet.absoluteFill}
        >
          <Photo id={card.a.id} uri={card.a.uri} onDisplay={() => look.displayed(0)} style={s.photo}>
            <Animated.View pointerEvents="none" style={[StyleSheet.absoluteFill, s.black, shade]} />
          </Photo>
        </View>
      </GestureDetector>
      <View pointerEvents="none" style={StyleSheet.absoluteFill}>
        <Track {...meter} />
        {KS.map((k) => (
          <Star key={k} k={k} {...meter} />
        ))}
        <Label {...meter} w={w} />
      </View>
      {role === 'front' && <More onPress={() => onReport(card, card.a.id)} style={s.more} />}
    </Animated.View>
  );
}

type Meter = {
  stars: SharedValue<number>; hold: SharedValue<number>; ax: SharedValue<number>; ay: SharedValue<number>; step: SharedValue<number>;
};

/** Star k of the column: an outline until the finger reaches it, then lit in orange with a small pop. */
function Star({ k, stars, hold, ax, ay, step }: Meter & { k: number }) {
  const { colors } = useTheme();
  const at = useAnimatedStyle(() => ({
    opacity: hold.get(),
    transform: [
      { translateX: ax.get() - STAR / 2 },
      { translateY: ay.get() - LIFT - (k - 1) * step.get() - STAR / 2 },
      { scale: withSpring(stars.get() >= k ? 1.15 : 0.8, OBJECT) },
    ],
  }));
  const lit = useAnimatedStyle(() => ({ opacity: withTiming(stars.get() >= k ? 1 : 0, QUICK) }));
  return (
    <Animated.View style={[s.star, at]}>
      <SymbolView name="star" size={STAR * 0.8} weight="bold" tintColor={colors.text} />
      <Animated.View style={[StyleSheet.absoluteFill, s.centre, s.glow, { shadowColor: colors.accent }, lit]}>
        <SymbolView name="star.fill" size={STAR * 0.8} weight="bold" tintColor={colors.accent} />
      </Animated.View>
    </Animated.View>
  );
}

/** The rail the stars stand on, filling from the first star to the highest lit. */
function Track({ stars, hold, ax, ay, step }: Meter) {
  const { colors } = useTheme();
  const rail = useAnimatedStyle(() => ({
    opacity: 0.4 * hold.get(),
    height: 4 * step.get(),
    transform: [{ translateX: ax.get() - 1.5 }, { translateY: ay.get() - LIFT - 4 * step.get() }],
  }));
  const fill = useAnimatedStyle(() => ({
    opacity: hold.get(),
    height: 4 * step.get(),
    transform: [
      { translateX: ax.get() - 1.5 },
      { translateY: ay.get() - LIFT - 4 * step.get() },
      { scaleY: withSpring(Math.max(0, stars.get() - 1) / 4, SNAP) },
    ],
  }));
  return (
    <>
      <Animated.View style={[s.rail, { backgroundColor: colors.text }, rail]} />
      <Animated.View style={[s.rail, s.fromFoot, { backgroundColor: colors.accent }, fill]} />
    </>
  );
}

/** What the stars so far say ("great"), beside the highest lit one, on the side away from the screen's edge. */
function Label({ stars, hold, ax, ay, step, w }: Meter & { w: number }) {
  const [said, setSaid] = useState({ n: 1, left: false });
  useAnimatedReaction(
    () => stars.get() * 2 + (ax.get() > w / 2 ? 1 : 0),
    (now, was) => {
      if (now !== was) scheduleOnRN(setSaid, { n: Math.floor(now / 2), left: now % 2 === 1 });
    },
  );
  const words = WORDS[said.n];
  const at = useAnimatedStyle(() => {
    const n = Math.max(1, stars.get());
    const x = ax.get() > w / 2 ? ax.get() - STAR / 2 - space.s - LABEL_W : ax.get() + STAR / 2 + space.s;
    return {
      opacity: hold.get(),
      transform: [{ translateX: x }, { translateY: withSpring(ay.get() - LIFT - (n - 1) * step.get() - LABEL_H / 2, SNAP) }],
    };
  });
  return (
    <Animated.View style={[s.label, at]}>
      <Text
        variant="button"
        color={said.n ? 'accentText' : 'text'}
        numberOfLines={1}
        adjustsFontSizeToFit
        maxFontSizeMultiplier={FIXED_MAX_SCALE}
        style={[s.shadow, said.left && s.right]}
      >
        {words}
      </Text>
    </Animated.View>
  );
}

const s = StyleSheet.create({
  photo: { ...StyleSheet.absoluteFill, borderRadius: radius.card },
  black: { backgroundColor: videoChrome.bg },
  centre: { alignItems: 'center', justifyContent: 'center' },
  star: { position: 'absolute', left: 0, top: 0, width: STAR, height: STAR, alignItems: 'center', justifyContent: 'center' },
  glow: { shadowOpacity: 0.9, shadowRadius: 10, shadowOffset: { width: 0, height: 0 } },
  rail: { position: 'absolute', left: 0, top: 0, width: 3, borderRadius: 1.5 },
  fromFoot: { transformOrigin: 'bottom' },
  label: { position: 'absolute', left: 0, top: 0, width: LABEL_W, height: LABEL_H, justifyContent: 'center' },
  right: { textAlign: 'right' },
  shadow: { textShadowColor: 'rgba(0,0,0,0.6)', textShadowRadius: 6, textShadowOffset: { width: 0, height: 1 } },
  more: { position: 'absolute', top: space.m, right: space.m },
});
